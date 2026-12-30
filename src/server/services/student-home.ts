import { and, asc, count, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { agentForSubject, agentProblem, AGENT_PROBLEMS } from "../ai/agents";
import { ownConversation } from "../ai/orchestrator";
import type { CurrentUser } from "../auth";
import { notFound } from "../errors";
import { getAttempt, pendingWork } from "./assessments";
import { mediaByIds } from "./curriculum";
import { achievementsOf, currentTopic, dueReviews, listSubjects, masteryMap, planWithProgress, profileOf, syllabus } from "./learning";
import { localDay } from "@/domain/calendar";
import { masteryStatus, subjectProgress } from "@/domain/mastery";

const { conversations, messages, messageAttachments, files, assessmentAnswers: answers, assessmentAttempts: attempts, assessments, masterySnapshots, students, users, classes, curriculumTopics } = schema;
export type Learner = CurrentUser & { studentId: string; gradeId: string };

/** One card per subject: who teaches it, how far the student is, and where to go on. */
export async function teacherCards(l: { studentId: string; gradeId: string }) {
  const list = await listSubjects();
  return Promise.all(list.map(async (s) => {
    const [agent, topics, profile, topic, [last], [done], [conv]] = await Promise.all([
      agentForSubject(s.id, l.gradeId), syllabus(s.id, l.gradeId), profileOf(l.studentId, s.id), currentTopic(l.studentId, s.id, l.gradeId),
      db.select({ at: sql<Date | null>`max(${conversations.updatedAt})` }).from(conversations).where(and(eq(conversations.studentId, l.studentId), eq(conversations.subjectId, s.id))),
      db.select({ n: count() }).from(answers).innerJoin(attempts, eq(attempts.id, answers.attemptId)).innerJoin(assessments, eq(assessments.id, attempts.assessmentId)).where(and(eq(attempts.studentId, l.studentId), eq(assessments.subjectId, s.id), sql`${assessments.kind} in ('practice','chat_exercise')`)),
      db.select({ id: conversations.id }).from(conversations).where(and(eq(conversations.studentId, l.studentId), eq(conversations.subjectId, s.id), sql`exists (select 1 from ${messages} m where m.conversation_id = ${conversations.id})`)).orderBy(desc(conversations.updatedAt)).limit(1),
    ]);
    const m = await masteryMap(l.studentId, topics.map((t) => t.id)), rows = [...m.values()], p = subjectProgress(topics.length, rows);
    const problem = agent ? await agentProblem(agent.id) : ("disabled" as const);
    const weak = topics.filter((t) => masteryStatus(m.get(t.id)) === "weak").length, mastered = topics.filter((t) => masteryStatus(m.get(t.id)) === "mastered").length;
    return {
      subject: { id: s.id, code: s.code, name: s.name, color: s.color, contentLang: s.contentLang }, teacher: agent ? { name: agent.name, avatar: agent.avatar, description: agent.description } : null, problem, problemText: problem && AGENT_PROBLEMS[problem],
      progress: p.progress, lastSession: last.at ? new Date(last.at).toISOString() : null, exercises: done.n, level: profile.currentLevel, placementDone: !!profile.placementCompletedAt,
      topic: topic && { id: topic.id, title: topic.title }, conversationId: conv?.id ?? null, mastered, weak, topicCount: topics.length,
      status: !profile.placementCompletedAt ? "placement" as const : weak ? "needs_work" as const : rows.some((r) => r.attempts || r.taughtAt) ? "on_track" as const : "ready" as const,
    };
  }));
}
export type TeacherCard = Awaited<ReturnType<typeof teacherCards>>[number];

export async function dashboard(l: Learner) {
  const [cards, plan, pending, achievements, reviews, history] = await Promise.all([
    teacherCards(l), planWithProgress(l.studentId, l.gradeId), pendingWork(l.studentId), achievementsOf(l.studentId), dueReviews(l.studentId),
    db.select({ subjectId: masterySnapshots.subjectId, day: masterySnapshots.day, progress: masterySnapshots.progress }).from(masterySnapshots).where(eq(masterySnapshots.studentId, l.studentId)).orderBy(asc(masterySnapshots.day)).limit(600),
  ]);
  const last = [...cards].filter((c) => c.lastSession).sort((a, b) => b.lastSession!.localeCompare(a.lastSession!))[0] ?? null;
  const today = localDay(new Date()), missing = cards.filter((c) => !c.placementDone);
  const first = l.fullName.split(" ")[0];
  // One line that follows from the data, most pressing first.
  const message = missing.length ? `برای ${missing.map((c) => c.subject.name).join(" و ")} آزمون تعیین سطح بده تا معلمت بداند از کجا شروع کند.`
    : reviews.length ? `امروز وقت مرور «${reviews[0].title}» است.`
    : last?.weak ? `در ${last.subject.name} چند مبحث به تمرین بیشتر نیاز دارد.`
    : last?.topic ? `آخرین بار ${last.subject.name} خواندی. آماده‌ای «${last.topic.title}» را ادامه بدهیم؟`
    : "سطحت مشخص شد. وقت اولین کلاس است.";
  return { firstName: first, message, cards, continueWith: last && last.topic ? { code: last.subject.code, name: last.subject.name, topic: last.topic.title, conversationId: last.conversationId, color: last.subject.color } : null,
    today: plan.filter((p) => p.date === today), week: plan, pending, achievements, reviews: reviews.map((r) => ({ ...r, nextReviewAt: r.nextReviewAt!.toISOString() })),
    history: cards.map((c) => ({ code: c.subject.code, name: c.subject.name, color: c.subject.color, points: history.filter((h) => h.subjectId === c.subject.id).slice(-60).map(({ day, progress }) => ({ day, value: progress })) })) };
}
export type Dashboard = Awaited<ReturnType<typeof dashboard>>;

export async function studentSelf(l: Learner) {
  const [row] = await db.select({ fullName: users.fullName, username: users.username, studentNumber: students.studentNumber, className: classes.name, initialAssessmentStatus: students.initialAssessmentStatus, lastLoginAt: users.lastLoginAt }).from(students).innerJoin(users, eq(users.id, students.userId)).leftJoin(classes, eq(classes.id, students.classId)).where(eq(students.id, l.studentId));
  return { ...row, gradeTitle: l.gradeTitle };
}

/** The syllabus with this student's own state on every topic */
export async function subjectMap(studentId: string, gradeId: string, subjectId: string) {
  const list = await syllabus(subjectId, gradeId), m = await masteryMap(studentId, list.map((t) => t.id));
  const chapters: { id: string; number: number; title: string; fromBook?: boolean; topics: { id: string; title: string; description: string; pageStart?: number | null; pageEnd?: number | null; status: ReturnType<typeof masteryStatus>; mastery: number }[] }[] = [];
  for (const t of list) {
    let c = chapters.find((x) => x.id === t.chapterId);
    if (!c) chapters.push((c = { id: t.chapterId, number: t.chapterNumber, title: t.chapterTitle, fromBook: !!t.sourceId, topics: [] }));
    c.topics.push({ id: t.id, title: t.title, description: t.description, pageStart: t.pageStart, pageEnd: t.pageEnd, status: masteryStatus(m.get(t.id)), mastery: Math.round(m.get(t.id)?.masteryScore ?? 0) });
  }
  return chapters;
}
export type SubjectMap = Awaited<ReturnType<typeof subjectMap>>;

// ---------- conversations ----------
export const listConversations = (studentId: string, subjectId?: string) =>
  db.select({ id: conversations.id, title: conversations.title, mode: conversations.mode, updatedAt: conversations.updatedAt, topic: curriculumTopics.title }).from(conversations).leftJoin(curriculumTopics, eq(curriculumTopics.id, conversations.topicId))
    .where(and(eq(conversations.studentId, studentId), subjectId ? eq(conversations.subjectId, subjectId) : undefined, sql`exists (select 1 from ${messages} m where m.conversation_id = ${conversations.id})`)).orderBy(desc(conversations.updatedAt)).limit(50);

export async function conversationView(studentId: string, id: string) {
  const c = await ownConversation(studentId, id);
  const rows = (await db.select().from(messages).where(eq(messages.conversationId, id)).orderBy(desc(messages.createdAt)).limit(200)).reverse();
  const attached = await db.select({ messageId: messageAttachments.messageId, id: files.id, name: files.originalName, mime: files.mimeType }).from(messageAttachments).innerJoin(files, eq(files.id, messageAttachments.fileId)).innerJoin(messages, eq(messages.id, messageAttachments.messageId)).where(eq(messages.conversationId, id));
  const exerciseIds = rows.flatMap((m) => m.metadata.exerciseIds ?? []), mediaIds = rows.flatMap((m) => m.metadata.mediaIds ?? []);
  const [exercises, media] = await Promise.all([Promise.all(exerciseIds.map((x) => getAttempt({ studentId }, x).catch(() => null))), mediaByIds(mediaIds)]);
  return {
    id: c.id, title: c.title, mode: c.mode, topicId: c.topicId, busy: !!c.busyUntil && c.busyUntil > new Date(),
    messages: rows.map((m) => ({ id: m.id, role: m.role, content: m.content, metadata: { sources: m.metadata.sources, partial: m.metadata.partial, safety: m.metadata.safety, kind: m.metadata.kind, grounding: m.metadata.grounding }, createdAt: m.createdAt.toISOString(), attachments: attached.filter((a) => a.messageId === m.id).map(({ id, name, mime }) => ({ id, name, mime })) })),
    exercises: exercises.filter((x) => x !== null), media,
  };
}
export type ConversationView = Awaited<ReturnType<typeof conversationView>>;
export async function deleteConversation(studentId: string, id: string) {
  const r = await db.delete(conversations).where(and(eq(conversations.id, id), eq(conversations.studentId, studentId), sql`not exists (select 1 from safety_events e where e.conversation_id = ${conversations.id} and e.status = 'open')`)).returning({ id: conversations.id });
  if (!r.length) throw notFound("گفت‌وگو");
}
