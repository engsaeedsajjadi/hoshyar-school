/** The student's learning memory: mastery, mistakes, reviews, plans, achievements. Always scoped by student AND subject. */
import { and, asc, desc, eq, gte, inArray, isNotNull, lte, sql } from "drizzle-orm";
import { db, schema, type Tx } from "../db";
import { notFound } from "../errors";
import { getSettings } from "./settings";
import { earnedCodes, streakOf, totalPoints, ACHIEVEMENTS, type AchievementStats } from "@/domain/achievements";
import { dayStart, localDay, weekStart } from "@/domain/calendar";
import { levelFromShare, masteryStatus, scheduleReview, subjectProgress, updateMastery, type Level } from "@/domain/mastery";
import { buildWeeklyPlan, type PlanData } from "@/domain/plan";
import type { LearningContext, LessonFrame } from "../ai/prompts";

const { subjects, curriculumChapters: chapters, curriculumTopics: topics, topicMastery, learningProfiles, mistakeRecords, masterySnapshots, learningPlans, studentAchievements, curriculumTopicLinks: links, assessmentAnswers, assessmentAttempts, assessmentQuestions, assessments, conversations, messages, students } = schema;

export const listSubjects = () => db.select().from(subjects).where(eq(subjects.status, "active")).orderBy(asc(subjects.sequence));
export async function subjectByCode(code: string) {
  const [s] = await db.select().from(subjects).where(and(eq(subjects.code, code), eq(subjects.status, "active")));
  if (!s) throw notFound("درس");
  return s;
}
export type Subject = Awaited<ReturnType<typeof subjectByCode>>;

/** The textbook version that is active for the school year in the settings. Asked inside the same statement, so an open transaction needs no second connection. */
export const activeSource = (subjectId: string, gradeId: string) => sql`(select v.source_id from curriculum_source_versions v join curriculum_sources s on s.id = v.source_id where v.subject_id = ${subjectId} and v.grade_id = ${gradeId} and v.state = 'active' and s.approval_status = 'approved' and v.academic_year = coalesce((select value->>'academicYear' from app_settings where key = 'general'), '1405-1406'))`;
/** Active topics of a subject in teaching order: the verified outline of the active textbook, or the suggested outline while no textbook is active */
export const syllabus = (subjectId: string, gradeId: string, tx: Tx = db) =>
  tx.select({ id: topics.id, code: topics.code, title: topics.title, description: topics.description, objectives: topics.learningObjectives, chapterId: chapters.id, chapterNumber: chapters.chapterNumber, chapterTitle: chapters.title, sourceId: chapters.sourceId, pageStart: topics.pageStart, pageEnd: topics.pageEnd })
    .from(topics).innerJoin(chapters, eq(chapters.id, topics.chapterId))
    .where(and(eq(chapters.subjectId, subjectId), eq(chapters.gradeId, gradeId), eq(topics.status, "active"), sql`${chapters.sourceId} is not distinct from ${activeSource(subjectId, gradeId)}`)).orderBy(asc(chapters.chapterNumber), asc(topics.sequence));
export type SyllabusTopic = Awaited<ReturnType<typeof syllabus>>[number];

/** Finds each topic of an earlier outline in the current one, through the links that a manager confirmed. Topics without a link are left out. */
export async function toCurrent(topicIds: string[], list: { id: string }[], tx: Tx = db): Promise<Map<string, string>> {
  const order = new Map(list.map((t, i) => [t.id, i])), out = new Map(topicIds.filter((t) => order.has(t)).map((t) => [t, t])), lost = [...new Set(topicIds)].filter((t) => !order.has(t));
  if (!lost.length || !list.length) return out;
  const { rows } = await tx.execute<{ origin: string; topic_id: string; depth: number }>(sql`
    with recursive walk(origin, topic_id, depth) as (
      select t, t, 0 from unnest(${sql`array[${sql.join(lost.map((t) => sql`${t}::uuid`), sql`, `)}]`}) t
      union select w.origin, case when l.topic_id = w.topic_id then l.previous_topic_id else l.topic_id end, w.depth + 1 from walk w join ${links} l on l.topic_id = w.topic_id or l.previous_topic_id = w.topic_id where w.depth < 4)
    select origin, topic_id, depth from walk where depth > 0`);
  // The nearest link wins; of several sections, the one that comes first in the book.
  for (const r of rows.filter((x) => order.has(x.topic_id)).sort((a, b) => a.depth - b.depth || order.get(a.topic_id)! - order.get(b.topic_id)!)) if (!out.has(r.origin)) out.set(r.origin, r.topic_id);
  return out;
}
/** Bank questions of earlier topics serve the section that continues them. Returns question topic → current topic. */
export async function questionTopics(topicIds: string[], tx: Tx = db): Promise<Map<string, string>> {
  const out = new Map(topicIds.map((t) => [t, t]));
  if (!topicIds.length) return out;
  const { rows } = await tx.execute<{ topic_id: string; origin: string }>(sql`
    with recursive walk(origin, topic_id, depth) as (
      select t, t, 0 from unnest(${sql`array[${sql.join(topicIds.map((t) => sql`${t}::uuid`), sql`, `)}]`}) t
      union select w.origin, l.previous_topic_id, w.depth + 1 from walk w join ${links} l on l.topic_id = w.topic_id where w.depth < 6)
    select topic_id, origin from walk where depth > 0 order by depth`);
  for (const r of rows) if (!out.has(r.topic_id)) out.set(r.topic_id, r.origin);
  return out;
}

export async function profileOf(studentId: string, subjectId: string, tx: Tx = db) {
  await tx.insert(learningProfiles).values({ studentId, subjectId }).onConflictDoNothing();
  const [p] = await tx.select().from(learningProfiles).where(and(eq(learningProfiles.studentId, studentId), eq(learningProfiles.subjectId, subjectId)));
  return p;
}
export async function masteryMap(studentId: string, topicIds: string[], tx: Tx = db) {
  const rows = topicIds.length ? await tx.select().from(topicMastery).where(and(eq(topicMastery.studentId, studentId), inArray(topicMastery.topicId, topicIds))) : [];
  return new Map(rows.map((r) => [r.topicId, r]));
}

export type Outcome = { topicId: string | null; difficulty: number; ratio: number; mistakeType: string | null; description: string };

/** Counts graded answers in the learning memory: mastery, mistakes, today's snapshot, achievements. */
export async function recordOutcomes(tx: Tx, studentId: string, subjectId: string, given: Outcome[]) {
  const now = new Date(), [who] = await tx.select({ gradeId: students.gradeId }).from(students).where(eq(students.id, studentId));
  // An exam that was started before a new textbook became active still counts for the section that continues its topic.
  const current = await toCurrent(given.flatMap((o) => (o.topicId ? [o.topicId] : [])), await syllabus(subjectId, who.gradeId, tx), tx), outcomes = given.map((o) => ({ ...o, topicId: o.topicId && (current.get(o.topicId) ?? o.topicId) }));
  await profileOf(studentId, subjectId, tx);
  const byTopic = new Map<string, Outcome[]>();
  for (const o of outcomes) if (o.topicId) byTopic.set(o.topicId, [...(byTopic.get(o.topicId) ?? []), o]);

  // Fixed order, so that two parallel submissions cannot deadlock.
  for (const topicId of [...byTopic.keys()].sort()) {
    const list = byTopic.get(topicId)!;
    await tx.insert(topicMastery).values({ studentId, topicId }).onConflictDoNothing();
    const [m] = await tx.select().from(topicMastery).where(and(eq(topicMastery.studentId, studentId), eq(topicMastery.topicId, topicId))).for("update");
    let score = m.masteryScore;
    for (const o of list) score = updateMastery(score, o.ratio, o.difficulty);
    await tx.update(topicMastery).set({ masteryScore: score, attempts: m.attempts + list.length, lastAssessedAt: now }).where(eq(topicMastery.id, m.id));
    for (const o of list) if (o.ratio < 0.5 && o.mistakeType && o.mistakeType !== "بی‌پاسخ") await recordMistake(tx, { studentId, subjectId, topicId, type: o.mistakeType, description: o.description });
    if (score >= 70 && list[list.length - 1].ratio === 1)
      await tx.update(mistakeRecords).set({ correctionStatus: "corrected" }).where(and(eq(mistakeRecords.studentId, studentId), eq(mistakeRecords.topicId, topicId), eq(mistakeRecords.correctionStatus, "open")));
  }
  await refreshProgress(tx, studentId, subjectId);
  await refreshAchievements(tx, studentId);
}

/** Puts topics on the spaced-review ladder after a session. */
export async function closeTopics(tx: Tx, studentId: string, results: { topicId: string; percent: number }[]) {
  const { reviewIntervals } = await getSettings(), now = new Date();
  for (const r of results) {
    const [m] = await tx.select().from(topicMastery).where(and(eq(topicMastery.studentId, studentId), eq(topicMastery.topicId, r.topicId)));
    if (!m) continue;
    const next = scheduleReview({ stage: m.reviewStage, nextReviewAt: m.nextReviewAt, percent: r.percent, mastery: m.masteryScore, now, intervals: reviewIntervals });
    await tx.update(topicMastery).set({ reviewStage: next.stage, nextReviewAt: next.nextReviewAt }).where(eq(topicMastery.id, m.id));
  }
}

export async function recordMistake(tx: Tx, m: { studentId: string; subjectId: string; topicId: string | null; type: string; description: string }) {
  const [open] = await tx.select({ id: mistakeRecords.id }).from(mistakeRecords).where(and(
    eq(mistakeRecords.studentId, m.studentId), eq(mistakeRecords.subjectId, m.subjectId), m.topicId ? eq(mistakeRecords.topicId, m.topicId) : sql`${mistakeRecords.topicId} is null`,
    eq(mistakeRecords.mistakeType, m.type), eq(mistakeRecords.correctionStatus, "open"))).limit(1);
  if (open) await tx.update(mistakeRecords).set({ occurrences: sql`${mistakeRecords.occurrences} + 1`, description: m.description }).where(eq(mistakeRecords.id, open.id));
  else await tx.insert(mistakeRecords).values({ studentId: m.studentId, subjectId: m.subjectId, topicId: m.topicId, mistakeType: m.type, description: m.description });
}

const LEVEL_ORDER: Level[] = ["unknown", "zero", "beginner", "intermediate", "advanced"];
export async function refreshProgress(tx: Tx, studentId: string, subjectId: string) {
  const [s] = await tx.select({ gradeId: students.gradeId }).from(students).where(eq(students.id, studentId));
  const list = await syllabus(subjectId, s.gradeId, tx);
  const rows = [...(await masteryMap(studentId, list.map((t) => t.id), tx)).values()];
  const p = subjectProgress(list.length, rows);
  await tx.insert(masterySnapshots).values({ studentId, subjectId, day: localDay(new Date()), progress: p.progress, mastery: p.mastery })
    .onConflictDoUpdate({ target: [masterySnapshots.studentId, masterySnapshots.subjectId, masterySnapshots.day], set: { progress: p.progress, mastery: p.mastery } });
  const profile = await profileOf(studentId, subjectId, tx);
  if (profile.initialLevel !== "unknown") {
    const reached = levelFromShare(rows.filter((r) => masteryStatus(r) === "mastered").length / Math.max(1, list.length));
    const level = LEVEL_ORDER[Math.max(LEVEL_ORDER.indexOf(profile.initialLevel), LEVEL_ORDER.indexOf(reached))];
    if (level !== profile.currentLevel) await tx.update(learningProfiles).set({ currentLevel: level }).where(eq(learningProfiles.id, profile.id));
  }
}

// ---------- achievements ----------
export async function achievementStats(studentId: string, tx: Tx = db): Promise<AchievementStats> {
  const one = async (q: ReturnType<typeof sql>) => Number((await tx.execute<{ n: number }>(q)).rows[0]?.n ?? 0);
  const days = (await tx.execute<{ d: string }>(sql`
    select distinct to_char(x at time zone 'Asia/Tehran', 'YYYY-MM-DD') as d from (
      select a.answered_at as x from ${assessmentAnswers} a join ${assessmentAttempts} t on t.id = a.attempt_id where t.student_id = ${studentId}
      union all select m.created_at from ${messages} m join ${conversations} c on c.id = m.conversation_id where c.student_id = ${studentId} and m.role = 'student') q`)).rows.map((r) => r.d);
  // Progress that moved on into a textbook section is counted there, not twice.
  const mastery = await tx.select().from(topicMastery).where(and(eq(topicMastery.studentId, studentId), sql`not exists (select 1 from ${links} l join ${topicMastery} n on n.topic_id = l.topic_id and n.student_id = ${studentId} where l.previous_topic_id = ${topicMastery.topicId})`));
  return {
    subjectCount: await one(sql`select count(*) n from ${subjects} where status = 'active'`),
    placements: await one(sql`select count(*) n from ${learningProfiles} where student_id = ${studentId} and placement_completed_at is not null`),
    correctAnswers: await one(sql`select count(*) n from ${assessmentAnswers} a join ${assessmentAttempts} t on t.id = a.attempt_id join ${assessmentQuestions} q on q.id = a.question_id where t.student_id = ${studentId} and a.score >= q.score`),
    perfectExams: await one(sql`select count(*) n from ${assessmentAttempts} t join ${assessments} e on e.id = t.assessment_id where t.student_id = ${studentId} and t.status = 'graded' and e.kind not in ('practice','chat_exercise','placement') and t.score >= e.total_score`),
    examsDone: await one(sql`select count(*) n from ${assessmentAttempts} t join ${assessments} e on e.id = t.assessment_id where t.student_id = ${studentId} and t.status = 'graded' and e.kind not in ('practice','chat_exercise','placement')`),
    correctedMistakes: await one(sql`select count(*) n from ${mistakeRecords} where student_id = ${studentId} and correction_status = 'corrected'`),
    classMessages: await one(sql`select count(*) n from ${messages} m join ${conversations} c on c.id = m.conversation_id where c.student_id = ${studentId} and m.role = 'student'`),
    masteredTopics: mastery.filter((m) => masteryStatus(m) === "mastered").length,
    studyDays: days.length, streak: streakOf(days, localDay(new Date())),
  };
}
export async function refreshAchievements(tx: Tx, studentId: string) {
  const codes = earnedCodes(await achievementStats(studentId, tx));
  if (codes.length) await tx.insert(studentAchievements).values(codes.map((code) => ({ studentId, code }))).onConflictDoNothing();
}
export async function achievementsOf(studentId: string) {
  const [earned, stats] = [await db.select().from(studentAchievements).where(eq(studentAchievements.studentId, studentId)), await achievementStats(studentId)];
  const at = new Map(earned.map((e) => [e.code, e.earnedAt]));
  return { points: totalPoints([...at.keys()], stats.correctAnswers, stats.masteredTopics), streak: stats.streak, correctAnswers: stats.correctAnswers,
    badges: ACHIEVEMENTS.map(({ code, title, description, points }) => ({ code, title, description, points, earnedAt: at.get(code)?.toISOString() ?? null })) };
}

// ---------- weekly plan ----------
export async function weeklyPlan(studentId: string, gradeId: string, subject: Subject, opts: { rebuild?: boolean } = {}): Promise<PlanData> {
  const today = localDay(new Date()), start = weekStart(today);
  const where = and(eq(learningPlans.studentId, studentId), eq(learningPlans.subjectId, subject.id), eq(learningPlans.weekStart, start), eq(learningPlans.status, "active"));
  const [existing] = await db.select().from(learningPlans).where(where);
  if (existing && !opts.rebuild) return existing.planData;
  const [list, profile] = [await syllabus(subject.id, gradeId), await profileOf(studentId, subject.id)];
  const m = await masteryMap(studentId, list.map((t) => t.id));
  const planData = buildWeeklyPlan({
    weekStart: start, today, subjectIndex: subject.sequence - 1, startTopicId: list[0]?.sourceId ? null : profile.startTopicId,
    topics: list.map((t) => { const r = m.get(t.id); return { id: t.id, title: t.title, masteryScore: r?.masteryScore ?? 0, attempts: r?.attempts ?? 0, taughtAt: r?.taughtAt ?? null, nextReviewDay: r?.nextReviewAt ? localDay(r.nextReviewAt) : null }; }),
  });
  await db.transaction(async (tx) => {
    await tx.update(learningPlans).set({ status: "replaced" }).where(where);
    await tx.insert(learningPlans).values({ studentId, subjectId: subject.id, weekStart: start, planData }).onConflictDoNothing();
  });
  return planData;
}

/** Marks plan items as done from what the student really did that week, never by hand. */
export async function planWithProgress(studentId: string, gradeId: string) {
  const start = weekStart(localDay(new Date())), since = dayStart(start);
  const list = await listSubjects();
  const [acts, chats] = await Promise.all([
    db.select({ kind: assessments.kind, subjectId: assessments.subjectId, topicId: assessmentQuestions.topicId, at: assessmentAttempts.completedAt }).from(assessmentAttempts)
      .innerJoin(assessments, eq(assessments.id, assessmentAttempts.assessmentId)).innerJoin(assessmentQuestions, eq(assessmentQuestions.assessmentId, assessments.id))
      .where(and(eq(assessmentAttempts.studentId, studentId), isNotNull(assessmentAttempts.completedAt), gte(assessmentAttempts.completedAt, since))),
    db.select({ topicId: topicMastery.topicId }).from(topicMastery).where(and(eq(topicMastery.studentId, studentId), gte(topicMastery.taughtAt, since))),
  ]);
  const plans = await Promise.all(list.map(async (s) => ({ subject: s, plan: await weeklyPlan(studentId, gradeId, s) })));
  const practised = new Set(acts.filter((a) => a.kind !== "placement").map((a) => a.topicId)), taught = new Set(chats.map((c) => c.topicId));
  const quizzes = new Set(acts.filter((a) => a.kind === "weekly").map((a) => a.subjectId));
  return plans.flatMap(({ subject, plan }) => plan.items.map((i) => ({
    ...i, subjectCode: subject.code, subjectName: subject.name, color: subject.color,
    done: i.type === "lesson" ? taught.has(i.topicId!) : i.type === "quiz" ? quizzes.has(subject.id) : practised.has(i.topicId),
  }))).sort((a, b) => a.date.localeCompare(b.date));
}
export type PlanRow = Awaited<ReturnType<typeof planWithProgress>>[number];

// ---------- what the teacher is told ----------
export async function currentTopic(studentId: string, subjectId: string, gradeId: string, wanted?: string | null): Promise<SyllabusTopic | null> {
  const list = await syllabus(subjectId, gradeId);
  if (!list.length) return null;
  if (wanted) { const id = (await toCurrent([wanted], list)).get(wanted); return list.find((t) => t.id === id) ?? null; }
  const p = await profileOf(studentId, subjectId), m = await masteryMap(studentId, list.map((t) => t.id));
  const mastered = (id: string) => masteryStatus(m.get(id)) === "mastered";
  const place = p.lastTopicId ? (await toCurrent([p.lastTopicId], list)).get(p.lastTopicId) : undefined, last = list.findIndex((t) => t.id === place);
  if (last !== -1) return !mastered(list[last].id) ? list[last] : (list.slice(last + 1).find((t) => !mastered(t.id)) ?? list[last]);
  // The textbook is taught in its own order: the placement test sets the pace, it does not skip chapters.
  if (list[0].sourceId) return list.find((t) => !mastered(t.id)) ?? list[list.length - 1];
  return list.find((t) => t.id === p.startTopicId) ?? list[0];
}

export async function learningContext(studentId: string, subjectId: string, gradeId: string, topic: SyllabusTopic | null): Promise<LearningContext> {
  const [profile, list, mistakes] = await Promise.all([
    profileOf(studentId, subjectId), syllabus(subjectId, gradeId),
    db.select({ type: mistakeRecords.mistakeType, description: mistakeRecords.description, n: mistakeRecords.occurrences }).from(mistakeRecords)
      .where(and(eq(mistakeRecords.studentId, studentId), eq(mistakeRecords.subjectId, subjectId), eq(mistakeRecords.correctionStatus, "open"))).orderBy(desc(mistakeRecords.updatedAt)).limit(4),
  ]);
  const m = await masteryMap(studentId, list.map((t) => t.id)), now = new Date();
  const t = topic ? m.get(topic.id) : undefined;
  return {
    level: profile.currentLevel,
    topic: topic && { title: topic.title, chapter: topic.chapterTitle, objectives: topic.objectives, mastery: t?.masteryScore ?? 0, status: masteryStatus(t) },
    weak: list.filter((x) => masteryStatus(m.get(x.id)) === "weak").slice(0, 4).map((x) => x.title),
    due: list.filter((x) => { const r = m.get(x.id); return r?.nextReviewAt && r.nextReviewAt <= now; }).slice(0, 4).map((x) => x.title),
    mistakes: mistakes.map((x) => `${x.type}${x.n > 1 ? ` ×${x.n}` : ""}: ${x.description.slice(0, 100)}`),
    summary: profile.learningSummary, nextPlan: profile.nextSessionPlan, lastPage: topic && profile.lastTopicId === topic.id ? profile.lastPage : null,
    ...(topic?.sourceId ? { lesson: lessonFrame(list, topic, (id) => masteryStatus(m.get(id))) } : {}),
  };
}
/** Where this lesson stands in the book, and whether the section before it is ready to build on */
export function lessonFrame(list: SyllabusTopic[], topic: SyllabusTopic, status: (id: string) => ReturnType<typeof masteryStatus>): LessonFrame {
  const i = list.findIndex((t) => t.id === topic.id), before = list[i - 1], after = list[i + 1], own = list.filter((t) => t.chapterId === topic.chapterId);
  return {
    chapterNumber: topic.chapterNumber, chapter: topic.chapterTitle, section: topic.title, position: own.findIndex((t) => t.id === topic.id) + 1, of: own.length, pageStart: topic.pageStart, pageEnd: topic.pageEnd,
    prerequisite: before ? { title: before.title, ready: ["mastered", "learning"].includes(status(before.id)) } : null, next: after?.title ?? null,
  };
}
const activeSourceOf = sql`(select v.source_id from curriculum_source_versions v join curriculum_sources s on s.id = v.source_id where v.subject_id = ${chapters.subjectId} and v.grade_id = ${chapters.gradeId} and v.state = 'active' and s.approval_status = 'approved' and v.academic_year = coalesce((select value->>'academicYear' from app_settings where key = 'general'), '1405-1406'))`;
export const dueReviews = (studentId: string) =>
  db.select({ topicId: topics.id, title: topics.title, subjectCode: subjects.code, subjectName: subjects.name, nextReviewAt: topicMastery.nextReviewAt }).from(topicMastery)
    .innerJoin(topics, eq(topics.id, topicMastery.topicId)).innerJoin(chapters, eq(chapters.id, topics.chapterId)).innerJoin(subjects, eq(subjects.id, chapters.subjectId))
    .where(and(eq(topicMastery.studentId, studentId), lte(topicMastery.nextReviewAt, new Date()), eq(topics.status, "active"), sql`${chapters.sourceId} is not distinct from ${activeSourceOf}`)).orderBy(asc(topicMastery.nextReviewAt)).limit(10);
