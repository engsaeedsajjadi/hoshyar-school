import { and, asc, count, desc, eq, gte, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../db";
import { audit } from "../audit";
import type { CurrentUser } from "../auth";
import { notFound } from "../errors";
import { agentForSubject, AgentUnavailable, loadAgent } from "../ai/agents";
import { narrateReport } from "../ai/json-tasks";
import { quotaDay, quotaStatus } from "../ai/quota";
import { queueStatus } from "../ai/queue";
import { addDays, localDay } from "@/domain/calendar";
import { subjectInsights } from "@/domain/insights";
import { masteryStatus, subjectProgress } from "@/domain/mastery";
import { achievementsOf, listSubjects, masteryMap, profileOf, syllabus } from "./learning";
import { assertClass, assertStudent, visibleStudents } from "./scope";

const { students, users, conversations, messages, assessments, assessmentAttempts: attempts, assessmentAnswers: answers, masterySnapshots, mistakeRecords, safetyEvents, aiAgentUsage: usage, aiAgents, subjects, auditLogs, reportNarratives, classes, aiDailyQuota } = schema;

/** Digital report card. Every number is counted from stored records; no model takes part. */
export async function reportCard(studentId: string, gradeId: string) {
  const list = await listSubjects(), now = new Date();
  const cards = await Promise.all(list.map(async (s) => {
    const [profile, topicsList, [sessions], [exercises], exams, history, mistakes] = await Promise.all([
      profileOf(studentId, s.id), syllabus(s.id, gradeId),
      db.select({ n: count(), last: sql<Date | null>`max(${conversations.updatedAt})` }).from(conversations).where(and(eq(conversations.studentId, studentId), eq(conversations.subjectId, s.id), sql`exists (select 1 from ${messages} m where m.conversation_id = ${conversations.id} and m.role = 'student')`)),
      db.select({ n: count() }).from(answers).innerJoin(attempts, eq(attempts.id, answers.attemptId)).innerJoin(assessments, eq(assessments.id, attempts.assessmentId)).where(and(eq(attempts.studentId, studentId), eq(assessments.subjectId, s.id), inArray(assessments.kind, ["practice", "chat_exercise"]))),
      db.select({ id: attempts.id, title: assessments.title, score: attempts.score, total: assessments.totalScore, at: attempts.completedAt }).from(attempts).innerJoin(assessments, eq(assessments.id, attempts.assessmentId)).where(and(eq(attempts.studentId, studentId), eq(assessments.subjectId, s.id), eq(attempts.status, "graded"), sql`${assessments.kind} not in ('practice','chat_exercise','placement')`)).orderBy(asc(attempts.completedAt)),
      db.select({ day: masterySnapshots.day, progress: masterySnapshots.progress, mastery: masterySnapshots.mastery }).from(masterySnapshots).where(and(eq(masterySnapshots.studentId, studentId), eq(masterySnapshots.subjectId, s.id))).orderBy(asc(masterySnapshots.day)).limit(400),
      db.select({ type: mistakeRecords.mistakeType, description: mistakeRecords.description, occurrences: mistakeRecords.occurrences, status: mistakeRecords.correctionStatus }).from(mistakeRecords).where(and(eq(mistakeRecords.studentId, studentId), eq(mistakeRecords.subjectId, s.id))).orderBy(desc(mistakeRecords.occurrences), desc(mistakeRecords.updatedAt)).limit(8),
    ]);
    const m = await masteryMap(studentId, topicsList.map((t) => t.id));
    const stats = topicsList.map((t) => { const r = m.get(t.id); return { topicId: t.id, title: t.title, chapterTitle: t.chapterTitle, masteryScore: r?.masteryScore ?? 0, attempts: r?.attempts ?? 0, taughtAt: r?.taughtAt ?? null, nextReviewAt: r?.nextReviewAt ?? null, status: masteryStatus(r) }; });
    const p = subjectProgress(topicsList.length, [...m.values()]);
    const examAverage = exams.length ? exams.reduce((x, e) => x + (e.score! / e.total) * 100, 0) / exams.length : null;
    return {
      id: s.id, code: s.code, name: s.name, color: s.color, initialLevel: profile.initialLevel, currentLevel: profile.currentLevel, placementDone: !!profile.placementCompletedAt, learningSummary: profile.learningSummary, nextSessionPlan: profile.nextSessionPlan,
      sessions: sessions.n, lastSession: sessions.last ? new Date(sessions.last).toISOString() : null, exercises: exercises.n, examAverage, examCount: exams.length, progress: p.progress, mastery: p.mastery,
      strong: stats.filter((t) => t.status === "mastered").map((t) => t.title), weak: stats.filter((t) => t.status === "weak").map((t) => t.title), topics: stats, history, mistakes,
      exams: exams.map((e) => ({ id: e.id, title: e.title, percent: Math.round((e.score! / e.total) * 100), at: e.at?.toISOString() ?? null })),
      insights: subjectInsights({ code: s.code, name: s.name, topics: stats, history, examAverage }, now),
    };
  }));
  return { subjects: cards, achievements: await achievementsOf(studentId) };
}
export type ReportCard = Awaited<ReturnType<typeof reportCard>>;

/** What staff see of one student. Chat text is deliberately absent. */
export async function studentProfile(user: CurrentUser, id: string) {
  const student = await assertStudent(user, id);
  const [report, activity, [narrative], [safety]] = await Promise.all([
    reportCard(id, student.gradeId),
    db.execute<{ kind: string; title: string; subject: string; at: Date }>(sql`
      select * from (
        select 'class' as kind, c.title, s.name as subject, c.updated_at as at from ${conversations} c join ${subjects} s on s.id = c.subject_id where c.student_id = ${id}
        union all select e.kind::text, e.title, s.name, coalesce(t.completed_at, t.started_at) from ${attempts} t join ${assessments} e on e.id = t.assessment_id join ${subjects} s on s.id = e.subject_id where t.student_id = ${id} and e.kind <> 'chat_exercise'
      ) x order by at desc limit 40`),
    db.select().from(reportNarratives).where(eq(reportNarratives.studentId, id)).orderBy(desc(reportNarratives.createdAt)).limit(1),
    db.select({ n: count() }).from(safetyEvents).where(and(eq(safetyEvents.studentId, id), eq(safetyEvents.status, "open"))),
  ]);
  return { student, report, activity: activity.rows.map((r) => ({ ...r, at: new Date(r.at).toISOString() })), narrative: narrative ?? null, openSafety: safety.n };
}

/** AI wording of the counted data. The data it was given is stored beside it, so every sentence can be checked. */
export async function writeNarrative(user: CurrentUser, id: string, ip: string) {
  const student = await assertStudent(user, id);
  const report = await reportCard(id, student.gradeId);
  const data = report.subjects.map((s) => ({ subject: s.name, start_level: s.initialLevel, level: s.currentLevel, sessions: s.sessions, exercises: s.exercises, exam_average_percent: s.examAverage === null ? null : Math.round(s.examAverage), progress_percent: Math.round(s.progress), mastered: s.strong.slice(0, 8), weak: s.weak.slice(0, 8), due_for_review: s.topics.filter((t) => t.nextReviewAt && t.nextReviewAt <= new Date()).map((t) => t.title).slice(0, 6), progress_history: s.history.slice(-8).map((h) => [h.day, Math.round(h.progress)]) }));
  let agentId: string | null = null, subjectId: string | null = null;
  for (const s of report.subjects) { const a = await agentForSubject(s.id, student.gradeId); if (a?.status === "active") { agentId = a.id; subjectId = s.id; break; } }
  if (!agentId) throw new AgentUnavailable("disabled");
  const r = await narrateReport({ agent: await loadAgent(agentId), subjectId }, data);
  const [row] = await db.insert(reportNarratives).values({ studentId: id, content: r.text, model: r.model, dataSnapshot: data }).returning();
  await audit({ actorId: user.id, action: "report.narrated", resourceType: "student", resourceId: id, ip });
  return row;
}

/** Members of a class side by side */
export async function classReport(user: CurrentUser, classId: string) {
  const cls = await assertClass(user, classId);
  const members = await db.select({ id: students.id, fullName: users.fullName, status: users.status, lastLoginAt: users.lastLoginAt, gradeId: students.gradeId }).from(students).innerJoin(users, eq(users.id, students.userId)).where(eq(students.classId, classId)).orderBy(asc(users.fullName));
  const list = await listSubjects();
  const ids = members.map((m) => m.id);
  const latest = ids.length ? await db.selectDistinctOn([masterySnapshots.studentId, masterySnapshots.subjectId]).from(masterySnapshots).where(inArray(masterySnapshots.studentId, ids)).orderBy(masterySnapshots.studentId, masterySnapshots.subjectId, desc(masterySnapshots.day)) : [];
  const exams = ids.length ? await db.select({ studentId: attempts.studentId, avg: sql<number>`avg(${attempts.score} / nullif(${assessments.totalScore}, 0) * 100)::float8` }).from(attempts).innerJoin(assessments, eq(assessments.id, attempts.assessmentId)).where(and(inArray(attempts.studentId, ids), eq(attempts.status, "graded"), sql`${assessments.kind} not in ('practice','chat_exercise','placement')`)).groupBy(attempts.studentId) : [];
  const rows = members.map((m) => {
    const progress = Object.fromEntries(list.map((s) => [s.code, latest.find((l) => l.studentId === m.id && l.subjectId === s.id)?.progress ?? 0]));
    return { ...m, progress, average: list.length ? Object.values(progress).reduce((a, b) => a + b, 0) / list.length : 0, examAverage: exams.find((e) => e.studentId === m.id)?.avg ?? null };
  });
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  return { cls, subjects: list.map((s) => ({ code: s.code, name: s.name, color: s.color, average: mean(rows.map((r) => r.progress[s.code])) })), rows, average: mean(rows.map((r) => r.average)) };
}

export async function overview(user: CurrentUser) {
  const scope = visibleStudents(user), since = new Date(Date.now() - 7 * 86_400_000);
  const list = await listSubjects();
  const ids = db.select({ id: students.id }).from(students).where(scope);
  const [[total], [active], [messagesWeek], [examsWeek], progress, attention, daily] = await Promise.all([
    db.select({ n: count() }).from(students).where(scope),
    db.select({ n: sql<number>`count(distinct ${students.id})::int` }).from(students).innerJoin(users, eq(users.id, students.userId)).where(and(scope, gte(users.lastLoginAt, since))),
    db.select({ n: count() }).from(messages).innerJoin(conversations, eq(conversations.id, messages.conversationId)).where(and(eq(messages.role, "student"), gte(messages.createdAt, since), inArray(conversations.studentId, ids))),
    db.select({ n: count() }).from(attempts).innerJoin(assessments, eq(assessments.id, attempts.assessmentId)).where(and(isNotNull(attempts.completedAt), gte(attempts.completedAt, since), ne(assessments.kind, "chat_exercise"), inArray(attempts.studentId, ids))),
    Promise.all(list.map(async (s) => {
      const { rows } = await db.execute<{ avg: number | null }>(sql`select avg(x.progress)::float8 as avg from (select distinct on (student_id) progress from ${masterySnapshots} where subject_id = ${s.id} and student_id in (${ids}) order by student_id, day desc) x`);
      return { code: s.code, name: s.name, color: s.color, average: rows[0].avg };
    })),
    db.select({ id: students.id, fullName: users.fullName, className: classes.name, weak: sql<number>`(select count(*)::int from topic_mastery m where m.student_id = ${students.id} and m.attempts >= 4 and m.mastery_score < 50)` }).from(students).innerJoin(users, eq(users.id, students.userId)).leftJoin(classes, eq(classes.id, students.classId)).where(and(scope, eq(users.status, "active"))).orderBy(desc(sql`4`)).limit(6),
    db.execute<{ day: string; n: number }>(sql`select to_char(a.answered_at at time zone 'Asia/Tehran', 'YYYY-MM-DD') as day, count(distinct t.student_id)::int as n from ${answers} a join ${attempts} t on t.id = a.attempt_id where a.answered_at >= ${new Date(Date.now() - 13 * 86_400_000)} and t.student_id in (${ids}) group by 1`),
  ]);
  const today = localDay(new Date());
  return { students: total.n, activeWeek: active.n, messagesWeek: messagesWeek.n, examsWeek: examsWeek.n, progress, attention: attention.filter((a) => a.weak > 0), daily: Array.from({ length: 14 }, (_, i) => { const day = addDays(today, i - 13); return { day, n: daily.rows.find((d) => d.day === day)?.n ?? 0 }; }) };
}

// ---------- AI usage ----------
export const usageQuery = z.object({ days: z.coerce.number().int().min(1).max(366).default(30) });
export async function usageReport(user: CurrentUser, days: number) {
  const since = new Date(quotaDay(new Date(Date.now() - (days - 1) * 86_400_000)) + "T00:00:00Z");
  const sums = { requests: sql<number>`count(*)::int`, errors: sql<number>`count(*) filter (where ${usage.requestStatus} = 'error')::int`, input: sql<number>`coalesce(sum(${usage.inputTokens}),0)::float8`, output: sql<number>`coalesce(sum(${usage.outputTokens}),0)::float8`, neurons: sql<number>`coalesce(sum(${usage.neurons}),0)::float8`, neuronsReported: sql<number>`coalesce(sum(${usage.neurons}) filter (where ${usage.neuronsBasis} = 'provider'),0)::float8`, cost: sql<number | null>`sum(${usage.cost})::float8`, unreported: sql<number>`count(*) filter (where ${usage.inputTokens} is null and ${usage.requestStatus} <> 'error')::int` };
  const where = gte(usage.createdAt, since), day = sql<string>`to_char(${usage.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`, month = sql<string>`to_char(${usage.createdAt} at time zone 'UTC', 'YYYY-MM')`;
  const [[total], daily, monthly, byAgent, bySubject, byModel, topStudents, errors, quota, queue, ledger] = await Promise.all([
    db.select(sums).from(usage).where(where),
    db.select({ day, ...sums }).from(usage).where(where).groupBy(sql`1`).orderBy(sql`1`),
    db.select({ month, ...sums }).from(usage).where(gte(usage.createdAt, new Date(Date.now() - 365 * 86_400_000))).groupBy(sql`1`).orderBy(sql`1 desc`).limit(12),
    db.select({ name: aiAgents.name, ...sums }).from(usage).leftJoin(aiAgents, eq(aiAgents.id, usage.agentId)).where(where).groupBy(aiAgents.name).orderBy(desc(sql`2`)),
    db.select({ name: subjects.name, ...sums }).from(usage).leftJoin(subjects, eq(subjects.id, usage.subjectId)).where(where).groupBy(subjects.name).orderBy(desc(sql`2`)),
    db.select({ name: usage.model, purpose: usage.purpose, latency: sql<number>`avg(${usage.latencyMs})::float8`, ...sums }).from(usage).where(where).groupBy(usage.model, usage.purpose).orderBy(desc(sql`4`)),
    db.select({ id: students.id, name: users.fullName, ...sums }).from(usage).innerJoin(students, eq(students.id, usage.studentId)).innerJoin(users, eq(users.id, students.userId)).where(and(where, visibleStudents(user))).groupBy(students.id, users.fullName).orderBy(desc(sql`5`)).limit(10),
    db.select({ id: usage.id, code: usage.errorCode, message: usage.errorMessage, model: usage.model, purpose: usage.purpose, at: usage.createdAt }).from(usage).where(and(where, eq(usage.requestStatus, "error"))).orderBy(desc(usage.createdAt)).limit(20),
    quotaStatus(), queueStatus(), db.select().from(aiDailyQuota).orderBy(desc(aiDailyQuota.day)).limit(14),
  ]);
  return { days, total, daily, monthly, byAgent, bySubject, byModel, topStudents, errors, quota, queue, ledger };
}
export type UsageReport = Awaited<ReturnType<typeof usageReport>>;

// ---------- safety ----------
export async function safetyList(user: CurrentUser, status: "open" | "reviewed") {
  return db.select({ id: safetyEvents.id, category: safetyEvents.category, detectedBy: safetyEvents.detectedBy, status: safetyEvents.status, note: safetyEvents.note, createdAt: safetyEvents.createdAt, reviewedAt: safetyEvents.reviewedAt, hasMessage: sql<boolean>`${safetyEvents.messageId} is not null`, student: users.fullName, studentId: students.id, className: classes.name })
    .from(safetyEvents).innerJoin(students, eq(students.id, safetyEvents.studentId)).innerJoin(users, eq(users.id, students.userId)).leftJoin(classes, eq(classes.id, students.classId)).where(and(visibleStudents(user), eq(safetyEvents.status, status))).orderBy(desc(safetyEvents.createdAt)).limit(100);
}
async function ownEvent(user: CurrentUser, id: string) {
  const [e] = await db.select({ e: safetyEvents }).from(safetyEvents).innerJoin(students, eq(students.id, safetyEvents.studentId)).where(and(eq(safetyEvents.id, id), visibleStudents(user)));
  if (!e) throw notFound("گزارش");
  return e.e;
}
export async function reviewSafety(user: CurrentUser, id: string, note: string, ip: string) {
  await ownEvent(user, id);
  await db.update(safetyEvents).set({ status: "reviewed", note, reviewedBy: user.id, reviewedAt: new Date() }).where(eq(safetyEvents.id, id));
  await audit({ actorId: user.id, action: "safety.reviewed", resourceType: "safety_event", resourceId: id, ip });
}
/** Only the one message that raised the alarm, only for the senior manager, and every look is recorded. */
export async function readSafetyMessage(user: CurrentUser, id: string, ip: string) {
  const e = await ownEvent(user, id);
  if (!e.messageId) throw notFound("پیام");
  const [m] = await db.select({ content: messages.content }).from(messages).where(eq(messages.id, e.messageId));
  if (!m) throw notFound("پیام");
  await audit({ actorId: user.id, action: "safety.message_read", resourceType: "safety_event", resourceId: id, ip });
  return m;
}

export const auditQuery = z.object({ page: z.coerce.number().int().min(1).default(1), action: z.string().max(60).optional() });
export async function auditList(f: z.output<typeof auditQuery>) {
  const size = 50, where = f.action ? sql`${auditLogs.action} like ${f.action.replace(/[\\%_]/g, "\\$&") + "%"}` : undefined;
  const [rows, [{ total }]] = await Promise.all([
    db.select({ id: auditLogs.id, action: auditLogs.action, resourceType: auditLogs.resourceType, resourceId: auditLogs.resourceId, metadata: auditLogs.metadata, ip: auditLogs.ip, createdAt: auditLogs.createdAt, actor: users.fullName }).from(auditLogs).leftJoin(users, eq(users.id, auditLogs.actorId)).where(where).orderBy(desc(auditLogs.createdAt)).limit(size).offset((f.page - 1) * size),
    db.select({ total: count() }).from(auditLogs).where(where),
  ]);
  return { rows, page: f.page, pages: Math.max(1, Math.ceil(total / size)) };
}
