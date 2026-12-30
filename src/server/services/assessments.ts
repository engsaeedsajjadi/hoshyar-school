import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { db, schema, type Tx } from "../db";
import type { AnswerDetail, AttemptReport } from "../db/schema";
import { AppError, badRequest, conflict, notFound } from "../errors";
import { agentForSubject, loadAgent } from "../ai/agents";
import { gradeWithAi } from "../ai/json-tasks";
import { DEFAULT_RUBRIC, attemptScore, gradeWithEngine, round2 } from "@/domain/grading";
import { placementResult, placementShouldStop } from "@/domain/mastery";
import { describeExpected, type PublicQuestion, type QuestionInput } from "@/domain/questions";
import { localDay, dayStart, addDays } from "@/domain/calendar";
import { closeTopics, questionTopics, recordOutcomes, subjectByCode, syllabus, toCurrent, type Outcome, type Subject } from "./learning";

const { assessments, assessmentQuestions: aq, assessmentAttempts: attempts, assessmentAnswers: answers, questions, learningProfiles, students, assignments, subjects, curriculumTopics, topicMastery } = schema;

export type Kind = (typeof schema.assessmentKindEnum.enumValues)[number];
export const KIND_LABELS: Record<Kind, string> = {
  placement: "تعیین سطح", practice: "تمرین", chat_exercise: "تمرین کلاس", session_quiz: "آزمون کوتاه پایان جلسه", chapter: "آزمون پایان فصل",
  weekly: "آزمون هفتگی", monthly: "آزمون ماهانه", school_mock: "شبیه امتحان مدرسه", comprehensive: "آزمون جامع",
};
/** Feedback after every answer, with a hint and a second try. Exams give feedback only at the end. */
export const isGuided = (k: Kind) => k === "practice" || k === "chat_exercise";
const MAX_TRIES = 2;
type Question = typeof aq.$inferSelect;
type Actor = { studentId: string; gradeId: string };

// ---------- building ----------
/** Picks bank questions: unseen first, then those answered longest ago; difficulty near the student's mastery. */
async function pickQuestions(studentId: string, topicIds: string[], count: number, opts: { maxPerTopic?: number } = {}) {
  if (!topicIds.length) return [];
  const from = await questionTopics(topicIds);
  const { rows } = await db.execute<{ id: string; topic_id: string }>(sql`
    select q.id, w.to_id as topic_id from (values ${sql.join([...from].map(([a, b]) => sql`(${a}::uuid, ${b}::uuid)`), sql`, `)}) w(from_id, to_id) join ${questions} q on q.topic_id = w.from_id
    left join lateral (select max(a.answered_at) as at from ${answers} a join ${attempts} t on t.id = a.attempt_id join ${aq} x on x.id = a.question_id where t.student_id = ${studentId} and x.bank_question_id = q.id) seen on true
    left join ${topicMastery} m on m.topic_id = w.to_id and m.student_id = ${studentId}
    where q.status = 'active'
    order by seen.at asc nulls first, abs(q.difficulty - (case when coalesce(m.mastery_score, 0) < 40 then 1 when m.mastery_score < 75 then 2 else 3 end)), random()`);
  // Spread over topics instead of filling up from the first one.
  const byTopic = new Map<string, string[]>();
  for (const r of rows) byTopic.set(r.topic_id, [...(byTopic.get(r.topic_id) ?? []), r.id]);
  const picked: string[] = [];
  for (let round = 0; picked.length < count && round < (opts.maxPerTopic ?? count); round++)
    for (const t of topicIds) { const id = byTopic.get(t)?.[round]; if (id && picked.length < count) picked.push(id); }
  const found = picked.length ? await db.select().from(questions).where(inArray(questions.id, picked)) : [];
  return picked.map((id) => { const q = found.find((x) => x.id === id)!; return { ...q, topicId: from.get(q.topicId)! }; });
}

type NewQuestion = { bankQuestionId: string | null; topicId: string | null } & QuestionInput;
async function createAttempt(tx: Tx, input: { studentId: string; subjectId: string; kind: Kind; title: string; topicId?: string | null; chapterId?: string | null; assignmentId?: string | null; questions: NewQuestion[] }) {
  const total = input.questions.length;
  const [a] = await tx.insert(assessments).values({ studentId: input.studentId, subjectId: input.subjectId, kind: input.kind, title: input.title, topicId: input.topicId ?? null, chapterId: input.chapterId ?? null, assignmentId: input.assignmentId ?? null, totalScore: total,
    difficulty: Math.round(input.questions.reduce((s, q) => s + q.difficulty, 0) / total) }).returning({ id: assessments.id });
  const rows = await tx.insert(aq).values(input.questions.map((q, i) => ({ assessmentId: a.id, bankQuestionId: q.bankQuestionId, topicId: q.topicId, sequence: i + 1, questionType: q.type, difficulty: q.difficulty, questionContent: q.content, expectedAnswer: q.expected, gradingRubric: q.rubric ?? null, hint: q.hint, explanation: q.explanation, score: 1 }))).returning({ id: aq.id });
  const [t] = await tx.insert(attempts).values({ studentId: input.studentId, assessmentId: a.id }).returning({ id: attempts.id });
  return { attemptId: t.id, questionIds: rows.map((r) => r.id) };
}
const fromBank = (q: typeof questions.$inferSelect): NewQuestion => ({ bankQuestionId: q.id, topicId: q.topicId, type: q.type, difficulty: q.difficulty, content: q.content as QuestionInput["content"], expected: q.expected, rubric: q.rubric, hint: q.hint, explanation: q.explanation });

export type StartInput = { subjectCode?: string; kind: Exclude<Kind, "chat_exercise">; topicId?: string; chapterId?: string; assignmentId?: string; count?: number };
export async function startAssessment(actor: Actor, input: StartInput): Promise<{ attemptId: string; resumed: boolean }> {
  let { kind, topicId, chapterId, count } = input;
  let subject: Subject, title: string, assignmentId: string | null = null;
  if (input.assignmentId) {
    const [as] = await db.select({ a: assignments, code: subjects.code }).from(assignments).innerJoin(students, eq(students.classId, assignments.classId)).innerJoin(subjects, eq(subjects.id, assignments.subjectId))
      .where(and(eq(assignments.id, input.assignmentId), eq(students.id, actor.studentId)));
    if (!as) throw notFound("تکلیف");
    kind = as.a.kind as typeof kind; topicId = as.a.topicId ?? undefined; chapterId = as.a.chapterId ?? undefined; count = as.a.questionCount; title = as.a.title; assignmentId = as.a.id;
    subject = await subjectByCode(as.code);
    const [prev] = await db.select({ id: attempts.id, status: attempts.status }).from(attempts).innerJoin(assessments, eq(assessments.id, attempts.assessmentId)).where(and(eq(assessments.assignmentId, as.a.id), eq(attempts.studentId, actor.studentId)));
    if (prev) { if (prev.status === "in_progress") return { attemptId: prev.id, resumed: true }; throw conflict("این تکلیف را قبلاً انجام داده‌ای.", "already_done"); }
  } else {
    if (!input.subjectCode) throw badRequest("درس را مشخص کن.");
    subject = await subjectByCode(input.subjectCode);
    title = `${KIND_LABELS[kind]} ${subject.name}`;
  }

  const list = await syllabus(subject.id, actor.gradeId);
  // An assignment or a link may still name a topic of the outline before the textbook.
  if (topicId && !list.some((t) => t.id === topicId)) topicId = (await toCurrent([topicId], list)).get(topicId) ?? topicId;
  if (chapterId && !list.some((t) => t.chapterId === chapterId)) {
    const old = await db.select({ id: curriculumTopics.id }).from(curriculumTopics).where(eq(curriculumTopics.chapterId, chapterId)), now = new Set((await toCurrent(old.map((o) => o.id), list)).values());
    chapterId = list.find((t) => now.has(t.id))?.chapterId ?? chapterId;
  }
  const [profile] = await db.select().from(learningProfiles).where(and(eq(learningProfiles.studentId, actor.studentId), eq(learningProfiles.subjectId, subject.id)));
  if (kind === "placement" && profile?.placementCompletedAt) throw conflict("آزمون تعیین سطح این درس را داده‌ای.", "already_done");

  // One open attempt of a kind at a time: going back to an exam continues it.
  if (kind !== "practice" && !assignmentId) {
    const [open] = await db.select({ id: attempts.id }).from(attempts).innerJoin(assessments, eq(assessments.id, attempts.assessmentId))
      .where(and(eq(attempts.studentId, actor.studentId), eq(attempts.status, "in_progress"), eq(assessments.kind, kind), eq(assessments.subjectId, subject.id), chapterId ? eq(assessments.chapterId, chapterId) : undefined, topicId ? eq(assessments.topicId, topicId) : undefined)).orderBy(desc(attempts.startedAt)).limit(1);
    if (open) return { attemptId: open.id, resumed: true };
  }

  let topicIds: string[] = [], n = Math.min(30, count ?? 10);
  const studied = async (days: number | null) => {
    const since = days === null ? null : dayStart(addDays(localDay(new Date()), -days));
    const rows = await db.select({ id: topicMastery.topicId }).from(topicMastery).where(and(eq(topicMastery.studentId, actor.studentId), inArray(topicMastery.topicId, list.map((t) => t.id)), since ? sql`greatest(${topicMastery.lastAssessedAt}, ${topicMastery.taughtAt}) >= ${since}` : sql`(${topicMastery.attempts} > 0 or ${topicMastery.taughtAt} is not null)`));
    const set = new Set(rows.map((r) => r.id));
    return list.filter((t) => set.has(t.id)).map((t) => t.id);
  };
  switch (kind) {
    case "placement": break;
    case "practice": case "session_quiz": {
      const t = list.find((x) => x.id === topicId);
      if (!t) throw badRequest("مبحث را انتخاب کن.");
      topicIds = [t.id]; n = Math.min(30, count ?? 5);
      if (!assignmentId) title = `${KIND_LABELS[kind]}: ${t.title}`;
      break;
    }
    case "chapter": {
      topicIds = list.filter((t) => t.chapterId === chapterId).map((t) => t.id);
      if (!topicIds.length) throw badRequest("فصل را انتخاب کن.");
      if (!assignmentId) title = `${KIND_LABELS[kind]}: ${list.find((t) => t.chapterId === chapterId)!.chapterTitle}`;
      break;
    }
    case "weekly": topicIds = await studied(7); break;
    case "monthly": topicIds = await studied(31); n = Math.min(30, count ?? 15); break;
    case "comprehensive": topicIds = list.filter((t) => t.chapterNumber > 0).map((t) => t.id); n = Math.min(30, count ?? 20); break;
    case "school_mock": {
      // Like a school exam: every chapter up to the furthest one studied.
      const done = new Set(await studied(null));
      const furthest = Math.max(0, ...list.filter((t) => done.has(t.id)).map((t) => t.chapterNumber));
      topicIds = list.filter((t) => t.chapterNumber > 0 && t.chapterNumber <= furthest).map((t) => t.id); n = Math.min(30, count ?? 20);
      break;
    }
  }
  let chosen: NewQuestion[];
  if (kind === "placement") {
    const chapterIds = [...new Set(list.map((t) => t.chapterId))], per = chapterIds.length > 10 ? 1 : 2;
    chosen = [];
    for (const c of chapterIds) chosen.push(...(await placementQuestions(list.filter((t) => t.chapterId === c).map((t) => t.id), per)).map(fromBank));
  } else {
    if (!topicIds.length) throw new AppError(409, "nothing_studied", kind === "weekly" ? "این هفته هنوز درسی نخوانده‌ای. اول یک کلاس یا تمرین را شروع کن." : "هنوز درسی برای این آزمون نخوانده‌ای.");
    // Exams start from a different topic each time when there are more topics than questions.
    if (topicIds.length > n) topicIds = [...topicIds].sort(() => Math.random() - 0.5);
    chosen = (await pickQuestions(actor.studentId, topicIds, n)).map(fromBank);
  }
  if (!chosen.length) throw new AppError(409, "no_questions", "برای این بخش هنوز سؤالی در بانک نیست.");
  const created = await db.transaction(async (tx) => {
    if (kind === "placement") await tx.update(students).set({ initialAssessmentStatus: "in_progress" }).where(and(eq(students.id, actor.studentId), eq(students.initialAssessmentStatus, "not_started")));
    return createAttempt(tx, { studentId: actor.studentId, subjectId: subject.id, kind, title, topicId, chapterId, assignmentId, questions: chosen });
  });
  return { attemptId: created.attemptId, resumed: false };
}

/** Placement uses only question types that the engine can grade alone, so a result never waits for anyone. */
async function placementQuestions(topicIds: string[], count: number) {
  const from = await questionTopics(topicIds);
  const rows = (await db.select().from(questions).where(and(inArray(questions.topicId, [...from.keys()]), eq(questions.status, "active"), sql`${questions.expected}->>'kind' <> 'open'`, sql`coalesce(${questions.expected}->>'open', 'false') <> 'true'`, sql`${questions.content}->>'audioText' is null`, ne(questions.type, "true_false")))
    .orderBy(sql`${questions.difficulty} = 3`, sql`random()`)).map((q) => ({ ...q, topicId: from.get(q.topicId)! }));
  const out: typeof rows = [];
  for (const level of [1, 2]) { const q = rows.find((r) => r.difficulty === level && !out.some((o) => o.topicId === r.topicId && topicIds.length > 1)) ?? rows.find((r) => !out.includes(r)); if (q && out.length < count) out.push(q); }
  return out;
}

/** An exercise that the teacher wrote during a class. The key stays here; the browser gets only the question. */
export async function createChatExercise(tx: Tx, input: { studentId: string; subjectId: string; topicId: string | null; question: QuestionInput }) {
  const { questionIds, attemptId } = await createAttempt(tx, { studentId: input.studentId, subjectId: input.subjectId, kind: "chat_exercise", title: KIND_LABELS.chat_exercise, topicId: input.topicId, questions: [{ ...input.question, bankQuestionId: null, topicId: input.topicId }] });
  return { exerciseId: questionIds[0], attemptId };
}

// ---------- answering ----------
export type AnswerView = {
  questionId: string; status: "correct" | "partial" | "wrong" | "pending"; score: number | null; maxScore: number; feedback: string; canRetry: boolean;
  hint?: string; correctAnswer?: string; explanation?: string; criteria?: AnswerDetail["criteria"]; gradedBy: string | null; answer: string; tries: number; answerId: string; objection?: string;
};

function view(q: Question, a: typeof answers.$inferSelect, reveal: boolean, canRetry: boolean): AnswerView {
  const ratio = a.score === null ? null : a.score / q.score;
  return {
    questionId: q.id, answerId: a.id, answer: a.studentAnswer, tries: a.tries, maxScore: q.score, score: a.score, gradedBy: a.gradedBy, feedback: a.feedback, canRetry,
    status: a.gradingStatus === "pending_review" ? "pending" : ratio! >= 0.99 ? "correct" : ratio! > 0 ? "partial" : "wrong",
    ...(canRetry ? { hint: q.hint } : {}), ...(reveal ? { correctAnswer: describeExpected(q.expectedAnswer, q.questionContent), explanation: q.explanation, criteria: a.detail.criteria } : {}), objection: a.detail.objection,
  };
}

async function openAttempt(tx: Tx, studentId: string, attemptId: string) {
  const [row] = await tx.select({ t: attempts, e: assessments }).from(attempts).innerJoin(assessments, eq(assessments.id, attempts.assessmentId)).where(and(eq(attempts.id, attemptId), eq(attempts.studentId, studentId))).for("update", { of: attempts });
  if (!row) throw notFound("آزمون");
  return row;
}

/** Grades one answer. Engine first; rubric grading by AI only where a human reading is needed; a person when neither can. */
async function gradeAnswer(q: Question, answer: string, ctx: { studentId: string; subjectId: string; gradeId: string }) {
  const r = gradeWithEngine(q.expectedAnswer, q.questionContent, answer);
  if (r.decided) return { ratio: r.ratio, note: r.note, mistakeType: r.mistakeType, by: "engine" as const, detail: {} as AnswerDetail };
  const rubric = q.gradingRubric ?? DEFAULT_RUBRIC;
  try {
    const ref = await agentForSubject(ctx.subjectId, ctx.gradeId);
    if (!ref) throw new Error("no agent");
    const agent = await loadAgent(ref.id);
    if (!agent.can("grading")) throw new Error("grading is off");
    const g = await gradeWithAi({ agent, studentId: ctx.studentId, subjectId: ctx.subjectId }, { content: q.questionContent, model: describeExpected(q.expectedAnswer, q.questionContent), rubric, answer });
    if (g.confidence < 0.4) return { ratio: null, note: g.feedback, mistakeType: null, by: null, detail: { criteria: g.criteria, confidence: g.confidence } };
    return { ratio: g.ratio, note: g.feedback, mistakeType: g.ratio < 0.5 ? g.mistakeType ?? "پاسخ ناقص" : null, by: "ai" as const, detail: { criteria: g.criteria, confidence: g.confidence, ...(g.mistakeType ? { mistakeType: g.mistakeType } : {}) } };
  } catch {
    return { ratio: null, note: "پاسخت ثبت شد. تصحیح خودکار الان ممکن نیست؛ یک نفر از مدرسه آن را می‌بیند.", mistakeType: null, by: null, detail: {} as AnswerDetail };
  }
}

export async function answerQuestion(actor: Actor, input: { attemptId: string; questionId: string; answer: string }) {
  const { t, e } = await openAttempt(db, actor.studentId, input.attemptId);
  if (t.status !== "in_progress") throw conflict("این آزمون بسته شده است.", "closed");
  const [q] = await db.select().from(aq).where(and(eq(aq.id, input.questionId), eq(aq.assessmentId, e.id)));
  if (!q) throw notFound("سؤال");
  const guided = isGuided(e.kind), placement = e.kind === "placement";
  const [prev] = await db.select().from(answers).where(and(eq(answers.attemptId, t.id), eq(answers.questionId, q.id)));
  if (guided && prev && (prev.gradingStatus === "pending_review" || prev.tries >= MAX_TRIES || prev.score === q.score)) throw conflict("این سؤال را پاسخ داده‌ای.", "already_answered");
  if (placement && prev) throw conflict("این سؤال را پاسخ داده‌ای.", "already_answered");

  // Exams keep the answer and grade everything at submission; practice and placement grade now.
  const g = guided || placement ? await gradeAnswer(q, input.answer, { ...actor, subjectId: e.subjectId }) : null;
  const tries = guided ? (prev?.tries ?? 0) + 1 : 1;
  // The second try can earn at most half: the first answer shows what was already known.
  const ratio = g?.ratio === null || !g ? null : tries > 1 ? g.ratio * 0.5 : g.ratio;
  const final = !guided || g?.ratio === null || g!.ratio! >= 0.99 || tries >= MAX_TRIES;
  const values = {
    studentAnswer: input.answer, tries, score: ratio === null ? null : round2(ratio * q.score), feedback: g?.note ?? "", detail: g ? { ...g.detail, ...(g.mistakeType ? { mistakeType: g.mistakeType } : {}) } : {},
    gradingStatus: (g ? (g.ratio === null ? "pending_review" : "graded") : "unanswered") as "graded", gradedBy: g?.by ?? null, answeredAt: new Date(),
  };
  return db.transaction(async (tx) => {
    const again = await openAttempt(tx, actor.studentId, t.id);
    if (again.t.status !== "in_progress") throw conflict("این آزمون بسته شده است.", "closed");
    // `tries` in the condition makes a double click lose instead of counting twice.
    const [saved] = await tx.insert(answers).values({ attemptId: t.id, questionId: q.id, ...values })
      .onConflictDoUpdate({ target: [answers.attemptId, answers.questionId], set: values, setWhere: guided ? sql`${answers.tries} = ${tries - 1}` : placement ? sql`false` : sql`true` }).returning();
    if (!saved) throw conflict("این سؤال را پاسخ داده‌ای.", "already_answered");
    let done = false;
    if (guided && final) {
      if (saved.gradingStatus === "graded") await count(tx, actor.studentId, e.subjectId, [{ q, a: saved }]);
      const [{ left }] = (await tx.execute<{ left: number }>(sql`select count(*)::int as left from ${aq} q left join ${answers} a on a.question_id = q.id and a.attempt_id = ${t.id} where q.assessment_id = ${e.id} and (a.id is null or (a.grading_status = 'graded' and a.score < q.score * 0.99 and a.tries < ${MAX_TRIES}))`)).rows;
      if (left === 0) { await finalize(tx, actor, t.id); done = true; }
    }
    if (placement) {
      const rows = await placementRows(tx, e.id, t.id, actor.gradeId, e.subjectId);
      if (rows.unanswered === 0 || placementShouldStop(rows.answers)) { await finalize(tx, actor, t.id); done = true; }
    }
    return { saved: true, done, ...(guided ? { result: view(q, saved, final, !final) } : {}) };
  });
}

type Graded = { q: Question; a: typeof answers.$inferSelect };
async function count(tx: Tx, studentId: string, subjectId: string, items: Graded[]) {
  const fresh = items.filter((i) => !i.a.counted && i.a.score !== null);
  const outcomes: Outcome[] = fresh.map(({ q, a }) => ({ topicId: q.topicId, difficulty: q.difficulty, ratio: a.score! / q.score, mistakeType: a.detail.mistakeType ?? null, description: `${plain(q.questionContent.stem)} ← ${plain(a.studentAnswer)}`.slice(0, 240) }));
  if (fresh.length) await tx.update(answers).set({ counted: true }).where(inArray(answers.id, fresh.map((f) => f.a.id)));
  if (outcomes.length) await recordOutcomes(tx, studentId, subjectId, outcomes);
}
const plain = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 120);

async function placementRows(tx: Tx, assessmentId: string, attemptId: string, gradeId: string, subjectId: string) {
  const list = await syllabus(subjectId, gradeId, tx), chapterIds = [...new Set(list.map((t) => t.chapterId))];
  const rows = await tx.select({ q: aq, a: answers }).from(aq).leftJoin(answers, and(eq(answers.questionId, aq.id), eq(answers.attemptId, attemptId))).where(eq(aq.assessmentId, assessmentId)).orderBy(asc(aq.sequence));
  const now = await toCurrent(rows.flatMap((r) => (r.q.topicId ? [r.q.topicId] : [])), list, tx);
  return {
    list, chapterIds, unanswered: rows.filter((r) => !r.a).length,
    answers: rows.filter((r) => r.a).map((r) => ({ chapterIndex: chapterIds.indexOf(list.find((t) => t.id === now.get(r.q.topicId ?? ""))?.chapterId ?? ""), ratio: (r.a!.score ?? 0) / r.q.score })),
  };
}

/** Exams: grade what is ungraded, then close. AI grading happens before the transaction, so no lock is held while waiting. */
export async function submitAttempt(actor: Actor, attemptId: string) {
  const { t, e } = await openAttempt(db, actor.studentId, attemptId);
  if (t.status !== "in_progress") return getAttempt(actor, attemptId);
  const rows = await db.select({ q: aq, a: answers }).from(aq).leftJoin(answers, and(eq(answers.questionId, aq.id), eq(answers.attemptId, t.id))).where(eq(aq.assessmentId, e.id));
  if (!rows.some((r) => r.a)) throw badRequest("هنوز به هیچ سؤالی پاسخ نداده‌ای.", "empty_attempt");
  if (e.kind === "placement") throw badRequest("آزمون تعیین سطح با پاسخ آخرین سؤال تمام می‌شود.");
  const graded = await Promise.all(rows.filter((r) => r.a && r.a.gradingStatus === "unanswered").map(async (r) => ({ id: r.a!.id, q: r.q, g: await gradeAnswer(r.q, r.a!.studentAnswer, { ...actor, subjectId: e.subjectId }) })));
  await db.transaction(async (tx) => {
    const again = await openAttempt(tx, actor.studentId, attemptId);
    if (again.t.status !== "in_progress") return;
    for (const { id, q, g } of graded)
      await tx.update(answers).set({ score: g.ratio === null ? null : round2(g.ratio * q.score), feedback: g.note, detail: { ...g.detail, ...(g.mistakeType ? { mistakeType: g.mistakeType } : {}) }, gradingStatus: g.ratio === null ? "pending_review" : "graded", gradedBy: g.by }).where(eq(answers.id, id));
    const blank = rows.filter((r) => !r.a);
    if (blank.length) await tx.insert(answers).values(blank.map((r) => ({ attemptId: t.id, questionId: r.q.id, studentAnswer: "", score: 0, feedback: "پاسخی ثبت نشده است.", detail: { mistakeType: "بی‌پاسخ" }, gradingStatus: "graded" as const, gradedBy: "engine" as const }))).onConflictDoNothing();
    await finalize(tx, actor, attemptId);
  });
  return getAttempt(actor, attemptId);
}

/** Closes an attempt, or updates its score after a late grading. */
async function finalize(tx: Tx, actor: Actor, attemptId: string) {
  const { t, e } = await openAttempt(tx, actor.studentId, attemptId);
  const rows = await tx.select({ q: aq, a: answers }).from(aq).innerJoin(answers, and(eq(answers.questionId, aq.id), eq(answers.attemptId, attemptId))).where(eq(aq.assessmentId, e.id));
  const pending = rows.some((r) => r.a.gradingStatus !== "graded");
  const names = new Map((await tx.select({ id: curriculumTopics.id, title: curriculumTopics.title }).from(curriculumTopics).where(inArray(curriculumTopics.id, rows.flatMap((r) => (r.q.topicId ? [r.q.topicId] : []))))).map((x) => [x.id, x.title]));
  const byTopic = [...names].map(([topicId, title]) => { const xs = rows.filter((r) => r.q.topicId === topicId && r.a.score !== null); return { topicId, title, percent: xs.length ? Math.round((xs.reduce((s, r) => s + r.a.score! / r.q.score, 0) / xs.length) * 100) : 0 }; });
  const report: AttemptReport = { byTopic };
  await tx.update(attempts).set({ status: pending ? "pending_review" : "graded", score: attemptScore(rows.map((r) => r.a), e.totalScore).score, completedAt: t.completedAt ?? new Date(), report }).where(eq(attempts.id, attemptId));
  await count(tx, actor.studentId, e.subjectId, rows);
  if (!t.completedAt && e.kind !== "placement") await closeTopics(tx, actor.studentId, byTopic);

  if (e.kind === "placement" && !t.completedAt) {
    const p = await placementRows(tx, e.id, attemptId, actor.gradeId, e.subjectId);
    const { startChapterIndex, level } = placementResult(p.chapterIds.length, p.answers);
    // With an active textbook every student begins at its beginning; the level then sets the pace.
    const start = p.list[0]?.sourceId ? p.list[0] : p.list.find((x) => x.chapterId === p.chapterIds[startChapterIndex]);
    await tx.update(learningProfiles).set({ initialLevel: level, currentLevel: level, startTopicId: start?.id ?? null, placementCompletedAt: new Date() }).where(and(eq(learningProfiles.studentId, actor.studentId), eq(learningProfiles.subjectId, e.subjectId)));
    const { rows: [{ open }] } = await tx.execute<{ open: number }>(sql`select count(*)::int as open from ${subjects} s where s.status = 'active' and not exists (select 1 from ${learningProfiles} p where p.subject_id = s.id and p.student_id = ${actor.studentId} and p.placement_completed_at is not null)`);
    if (open === 0) await tx.update(students).set({ initialAssessmentStatus: "completed" }).where(eq(students.id, actor.studentId));
  }
}

// ---------- reading ----------
export async function getAttempt(actor: Pick<Actor, "studentId">, attemptId: string) {
  const [row] = await db.select({ t: attempts, e: assessments, subject: { code: subjects.code, name: subjects.name, color: subjects.color, contentLang: subjects.contentLang } }).from(attempts).innerJoin(assessments, eq(assessments.id, attempts.assessmentId)).innerJoin(subjects, eq(subjects.id, assessments.subjectId))
    .where(and(eq(attempts.id, attemptId), eq(attempts.studentId, actor.studentId)));
  if (!row) throw notFound("آزمون");
  const rows = await db.select({ q: aq, a: answers }).from(aq).leftJoin(answers, and(eq(answers.questionId, aq.id), eq(answers.attemptId, attemptId))).where(eq(aq.assessmentId, row.e.id)).orderBy(asc(aq.sequence));
  const closed = row.t.status !== "in_progress", guided = isGuided(row.e.kind), placement = row.e.kind === "placement";
  const publicQ = (q: Question): PublicQuestion => ({ id: q.id, sequence: q.sequence, type: q.questionType, difficulty: q.difficulty, content: q.questionContent, maxScore: q.score });
  const shown = placement && !closed ? rows.filter((r) => !r.a).slice(0, 1) : rows;
  const [profile] = placement && closed ? await db.select({ level: learningProfiles.currentLevel, start: curriculumTopics.title }).from(learningProfiles).leftJoin(curriculumTopics, eq(curriculumTopics.id, learningProfiles.startTopicId)).where(and(eq(learningProfiles.studentId, actor.studentId), eq(learningProfiles.subjectId, row.e.subjectId))) : [];
  return {
    id: row.t.id, kind: row.e.kind, title: row.e.title, status: row.t.status, guided, subject: row.subject, topicId: row.e.topicId, totalQuestions: rows.length, answeredCount: rows.filter((r) => r.a).length,
    score: closed ? row.t.score : null, totalScore: row.e.totalScore, percent: closed ? attemptScore([{ score: row.t.score }], row.e.totalScore).percent : null, completedAt: row.t.completedAt?.toISOString() ?? null, report: closed ? row.t.report : null,
    placement: profile ?? null,
    items: shown.map(({ q, a }) => {
      const final = closed || (guided && !!a && (a.gradingStatus === "pending_review" || a.tries >= MAX_TRIES || a.score === q.score));
      return { question: publicQ(q), draft: !closed && !guided && a ? a.studentAnswer : null, result: a && (closed || guided) ? view(q, a, final, !final) : null };
    }),
  };
}
export type AttemptView = Awaited<ReturnType<typeof getAttempt>>;

export async function listResults(studentId: string, opts: { limit?: number; subjectId?: string } = {}) {
  const rows = await db.select({ id: attempts.id, title: assessments.title, kind: assessments.kind, status: attempts.status, score: attempts.score, total: assessments.totalScore, startedAt: attempts.startedAt, completedAt: attempts.completedAt, subjectCode: subjects.code, subjectName: subjects.name })
    .from(attempts).innerJoin(assessments, eq(assessments.id, attempts.assessmentId)).innerJoin(subjects, eq(subjects.id, assessments.subjectId))
    .where(and(eq(attempts.studentId, studentId), ne(assessments.kind, "chat_exercise"), opts.subjectId ? eq(assessments.subjectId, opts.subjectId) : undefined)).orderBy(desc(attempts.startedAt)).limit(opts.limit ?? 50);
  return rows.map((r) => ({ ...r, percent: r.status === "in_progress" ? null : attemptScore([{ score: r.score }], r.total).percent }));
}

/** Work that is waiting for the student: open attempts and class assignments not done yet. */
export async function pendingWork(studentId: string) {
  const [open, given] = await Promise.all([
    db.select({ attemptId: attempts.id, title: assessments.title, kind: assessments.kind, subjectCode: subjects.code, subjectName: subjects.name }).from(attempts).innerJoin(assessments, eq(assessments.id, attempts.assessmentId)).innerJoin(subjects, eq(subjects.id, assessments.subjectId))
      .where(and(eq(attempts.studentId, studentId), eq(attempts.status, "in_progress"), ne(assessments.kind, "chat_exercise"))).orderBy(desc(attempts.startedAt)).limit(10),
    db.select({ assignmentId: assignments.id, title: assignments.title, kind: assignments.kind, dueAt: assignments.dueAt, subjectCode: subjects.code, subjectName: subjects.name }).from(assignments).innerJoin(students, eq(students.classId, assignments.classId)).innerJoin(subjects, eq(subjects.id, assignments.subjectId))
      .where(and(eq(students.id, studentId), sql`not exists (select 1 from ${assessments} e where e.assignment_id = ${assignments.id} and e.student_id = ${studentId})`)).orderBy(sql`${assignments.dueAt} asc nulls last`),
  ]);
  return { open, assignments: given.map((g) => ({ ...g, dueAt: g.dueAt?.toISOString() ?? null })) };
}

export async function objectToGrade(actor: Pick<Actor, "studentId">, answerId: string, reason: string) {
  const [row] = await db.select({ a: answers }).from(answers).innerJoin(attempts, eq(attempts.id, answers.attemptId)).where(and(eq(answers.id, answerId), eq(attempts.studentId, actor.studentId)));
  if (!row) throw notFound("پاسخ");
  if (row.a.gradingStatus !== "graded") throw conflict("این پاسخ هنوز نمره نگرفته است.");
  if (row.a.detail.objection) throw conflict("برای این پاسخ قبلاً درخواست بازبینی داده‌ای.");
  await db.update(answers).set({ detail: { ...row.a.detail, objection: reason } }).where(eq(answers.id, answerId));
}

// ---------- grading by a person ----------
export async function gradeByHand(answerId: string, input: { points: number; feedback: string }) {
  const [row] = await db.select({ a: answers, q: aq, studentId: attempts.studentId, gradeId: students.gradeId, subjectId: assessments.subjectId, kind: assessments.kind }).from(answers).innerJoin(aq, eq(aq.id, answers.questionId)).innerJoin(attempts, eq(attempts.id, answers.attemptId)).innerJoin(assessments, eq(assessments.id, attempts.assessmentId)).innerJoin(students, eq(students.id, attempts.studentId)).where(eq(answers.id, answerId));
  if (!row) throw notFound("پاسخ");
  if (input.points > row.q.score) throw badRequest("نمره از سقف این سؤال بیشتر است.");
  await db.transaction(async (tx) => {
    const { objection: _o, ...detail } = row.a.detail;
    await tx.update(answers).set({ score: round2(input.points), feedback: input.feedback || row.a.feedback, gradingStatus: "graded", gradedBy: "human", detail: { ...detail, reviewNote: input.feedback } }).where(eq(answers.id, answerId));
    const [t] = await tx.select({ status: attempts.status }).from(attempts).where(eq(attempts.id, row.a.attemptId));
    if (t.status !== "in_progress") await finalize(tx, { studentId: row.studentId, gradeId: row.gradeId }, row.a.attemptId);
  });
}
