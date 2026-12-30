/**
 * Central path of every class message:
 *  1 identity and 2 permission  → checked by the API guard; the student id comes from the session, never from the request
 *  3 subject → 4 agent → 5 published prompt → 6 this student's memory → 7 approved sources → 8 model → 9 store → 10 update memory
 */
import { and, asc, count, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db, schema } from "../db";
import type { Grounding, MessageMeta } from "../db/schema";
import { AppError, conflict, notFound } from "../errors";
import { sha256 } from "../crypto";
import { storage } from "../storage";
import { extractPdfText } from "../documents";
import { createChatExercise, getAttempt } from "../services/assessments";
import { currentTopic, learningContext, lessonFrame, profileOf, recordMistake, refreshAchievements, syllabus, type Subject, type SyllabusTopic } from "../services/learning";
import { getSettings } from "../services/settings";
import { agentForSubject, AgentUnavailable, loadAgent, type LoadedAgent } from "./agents";
import { countStudentMessage, runModel } from "./gateway";
import { summarizeSession } from "./json-tasks";
import { dynamicSystem, stableSystem, studentTurn } from "./prompts";
import type { ChatTurn } from "./providers/types";
import { retrieve, type Found } from "./retrieval";
import { cleanPageClaims, PageClaimGuard, pagesNamed, wrongEqualities, type PageRange } from "@/domain/grounding";
import { MODES, type Mode } from "@/domain/capabilities";
import { CRITICAL, detectRisk, fenceUntrusted, redactPersonalData, type SafetyCategory } from "@/domain/safety";
import { citedSources, parseModelExercise, TeacherStreamParser } from "@/domain/teacher-protocol";

const { conversations, messages, messageAttachments, files, safetyEvents, topicMedia, topicMastery, learningProfiles, aiResponseCache } = schema;
const HISTORY = 12, MEMORY_EVERY = 8, BUSY_MS = 5 * 60_000;

export type Learner = { studentId: string; gradeId: string; userId: string };
export type ChatInput = { conversationId?: string; subject: Subject; mode: Mode; topicId?: string; text: string; fileIds: string[]; clientMessageId: string };
export type ChatEvent =
  | { type: "meta"; conversationId: string; messageId: string; topic: { id: string; title: string } | null }
  | { type: "waiting"; position: number }
  | { type: "delta"; text: string }
  | { type: "exercise"; exerciseId: string; attemptId: string }
  | { type: "done"; messageId: string; metadata: MessageMeta }
  | { type: "error"; code: string; message: string };

export async function ownConversation(studentId: string, id: string) {
  const [c] = await db.select().from(conversations).where(and(eq(conversations.id, id), eq(conversations.studentId, studentId)));
  if (!c) throw notFound("گفت‌وگو");
  return c;
}

/** Finds or opens the conversation. Ownership is part of the query, so a foreign id looks like a missing one. */
async function openConversation(learner: Learner, input: ChatInput, topic: SyllabusTopic | null, agentId: string) {
  if (input.conversationId) {
    const c = await ownConversation(learner.studentId, input.conversationId);
    if (c.subjectId !== input.subject.id) throw notFound("گفت‌وگو");
    return c;
  }
  const [c] = await db.insert(conversations).values({ studentId: learner.studentId, subjectId: input.subject.id, agentId, topicId: topic?.id ?? null, mode: input.mode, title: `${MODES[input.mode].label}${topic ? `: ${topic.title}` : ""}` }).returning();
  return c;
}

export async function* teach(learner: Learner, input: ChatInput, signal: AbortSignal): AsyncGenerator<ChatEvent> {
  // 4–5. Agent and published prompt
  const ref = await agentForSubject(input.subject.id, learner.gradeId);
  if (!ref) throw new AgentUnavailable("disabled");
  const agent = await loadAgent(ref.id);
  const existing = input.conversationId ? await ownConversation(learner.studentId, input.conversationId) : null;
  const topic = await currentTopic(learner.studentId, input.subject.id, learner.gradeId, input.topicId ?? existing?.topicId);
  if (input.topicId && !topic) throw notFound("مبحث");
  const attachments = await loadAttachments(learner, agent, input.fileIds);
  const conversation = await openConversation(learner, input, topic, agent.id);

  // One reply at a time per class. The condition and the write are one statement.
  const [locked] = await db.update(conversations).set({ busyUntil: new Date(Date.now() + BUSY_MS), mode: input.mode, topicId: topic?.id ?? null, updatedAt: new Date() })
    .where(and(eq(conversations.id, conversation.id), or(isNull(conversations.busyUntil), lt(conversations.busyUntil, new Date())))).returning({ id: conversations.id });
  if (!locked) throw conflict("معلم هنوز دارد به پیام قبلی جواب می‌دهد.", "busy");

  try {
    const { text: safeText, redacted } = redactPersonalData(input.text);
    const [added] = await db.insert(messages).values({ conversationId: conversation.id, role: "student", content: input.text, clientMessageId: input.clientMessageId, metadata: redacted ? { redacted } : {} }).onConflictDoNothing().returning({ id: messages.id });
    if (added && input.fileIds.length) await db.insert(messageAttachments).values(input.fileIds.map((fileId) => ({ messageId: added.id, fileId })));
    const mine = added ?? (await unanswered(conversation.id, input.clientMessageId));
    if (!mine) throw conflict("این پیام قبلاً فرستاده شده است.", "duplicate");
    yield { type: "meta", conversationId: conversation.id, messageId: mine.id, topic: topic && { id: topic.id, title: topic.title } };

    const risk = detectRisk(input.text);
    if (risk) {
      await logSafety(learner.studentId, conversation.id, mine.id, risk, "rule");
      await db.update(messages).set({ metadata: { ...(redacted ? { redacted } : {}), safety: risk } }).where(eq(messages.id, mine.id));
    }
    if (risk && CRITICAL.includes(risk)) {
      const { safetyMessage } = await getSettings();
      yield { type: "delta", text: safetyMessage };
      const metadata: MessageMeta = { safety: risk };
      const [m] = await db.insert(messages).values({ conversationId: conversation.id, role: "teacher", content: safetyMessage, metadata }).returning({ id: messages.id });
      yield { type: "done", messageId: m.id, metadata };
      return;
    }
    await countStudentMessage(learner.studentId, agent);

    // 6–7. Memory of this student and this subject; approved sources of this subject
    const [learning, found, media] = await Promise.all([
      learningContext(learner.studentId, input.subject.id, learner.gradeId, topic),
      retrieve({ subjectId: input.subject.id, gradeId: learner.gradeId, query: `${topic?.title ?? ""} ${safeText}`, topicId: topic?.id ?? null, chapterId: topic?.chapterId ?? null, agentId: agent.id, useAllSources: agent.config.useAllSources, support: ["practice", "exam", "exam_prep", "from_zero"].includes(input.mode) }),
      topic && agent.can("media") ? db.select({ id: topicMedia.id, caption: topicMedia.caption }).from(topicMedia).where(eq(topicMedia.topicId, topic.id)).limit(5) : [],
    ]);
    const { turns, pages } = await history(learner, conversation.id, mine.id, found.book?.sourceId ?? null);
    pages.push(...pagesNamed(input.text).map((n) => ({ from: n, to: n })));
    turns.push({ role: "user", text: [studentTurn(safeText), ...attachments.texts].join("\n"), images: attachments.images });
    yield* reply({ learner, agent, conversationId: conversation.id, subject: input.subject, topic, mode: input.mode, learning, found, pages, media, turns, signal });
  } finally {
    await db.update(conversations).set({ busyUntil: null, updatedAt: new Date() }).where(eq(conversations.id, conversation.id));
  }
}

/** "Try again" sends the same message id. It is accepted only while that message is still the last one without an answer. */
async function unanswered(conversationId: string, clientMessageId: string) {
  const [last] = await db.select({ id: messages.id, client: messages.clientMessageId }).from(messages).where(eq(messages.conversationId, conversationId)).orderBy(desc(messages.createdAt)).limit(1);
  return last?.client === clientMessageId ? { id: last.id } : null;
}

type ReplyInput = {
  learner: Learner; agent: LoadedAgent; conversationId: string; subject: Subject; topic: SyllabusTopic | null; mode: Mode;
  learning: Awaited<ReturnType<typeof learningContext>>; found: Found; /** pages that may be named besides those of the passages */ pages: PageRange[]; media: { id: string; caption: string }[]; turns: ChatTurn[]; signal: AbortSignal; kind?: MessageMeta["kind"];
};

/** 8–10. Streams the model's answer, turns exercise blocks into gradable questions, stores the message. */
async function* reply(r: ReplyInput): AsyncGenerator<ChatEvent> {
  const parser = new TeacherStreamParser(), sources = r.found.passages, frame = r.learning.lesson;
  const allowed: PageRange[] = [...sources.filter((s) => s.official).map((s) => ({ from: s.pageStart, to: s.pageEnd })), ...(r.found.book && frame?.pageStart ? [{ from: frame.pageStart, to: frame.pageEnd ?? frame.pageStart }] : []), ...sources.filter((s) => !s.official).map((s) => ({ from: s.pageStart, to: s.pageEnd })), ...r.pages], guard = new PageClaimGuard(allowed);
  const meta: MessageMeta = { mode: r.mode, promptVersion: r.agent.prompt.version, ...(r.kind ? { kind: r.kind } : {}) };
  let content = "", storedId = "", failure: unknown = null, stopped = false;
  const handle = async function* (events: ReturnType<TeacherStreamParser["push"]>): AsyncGenerator<ChatEvent> {
    for (const e of events) {
      if (e.type === "text") { const text = guard.push(e.text); if (text) { content += text; yield { type: "delta", text }; } continue; }
      const held = guard.flush();
      if (held) { content += held; yield { type: "delta", text: held }; }
      if (e.type === "media") {
        const m = r.media[e.n - 1];
        if (m) { meta.mediaIds = [...new Set([...(meta.mediaIds ?? []), m.id])]; const mark = `\n\n[[media:${m.id}]]\n\n`; content += mark; yield { type: "delta", text: mark }; }
      } else if (e.type === "safety") {
        const category = (["self_harm", "abuse", "sexual", "violence"].includes(e.category) ? e.category : "abuse") as SafetyCategory;
        meta.safety = category;
        await logSafety(r.learner.studentId, r.conversationId, null, category, "model");
      } else if (r.agent.can("exercises")) {
        const lang = r.subject.contentLang as "en" | "ar" | "math";
        // Page numbers in an exercise are checked like those in the text.
        const checked = cleanPageClaims(e.raw, allowed), p = parseModelExercise(checked.text, lang);
        guard.removed += checked.removed;
        if (p.ok) {
          const ex = await db.transaction((tx) => createChatExercise(tx, { studentId: r.learner.studentId, subjectId: r.subject.id, topicId: r.topic?.id ?? null, question: p.question }));
          meta.exerciseIds = [...(meta.exerciseIds ?? []), ex.attemptId];
          content += `\n\n[[exercise:${ex.attemptId}]]\n\n`;
          yield { type: "exercise", ...ex };
        } else {
          // A broken or self-contradicting exercise is never shown; the student is told, not left waiting.
          console.warn("[teach] exercise rejected:", p.reason);
          const note = "\n\n_(تمرینی که ساختم ایراد داشت و کنار گذاشته شد. بنویس «یک تمرین دیگر» تا یکی تازه بدهم.)_\n\n";
          content += note; yield { type: "delta", text: note };
        }
      }
    }
  };
  try {
    for await (const e of runModel({
      agent: r.agent, tier: MODES[r.mode].tier, purpose: "chat", studentId: r.learner.studentId, subjectId: r.subject.id, signal: r.signal, turns: r.turns,
      system: { stable: stableSystem(r.agent), dynamic: dynamicSystem({ mode: r.mode, learning: r.learning, sources, book: r.found.book, missingPages: r.found.missingPages, media: r.media.map((m, i) => ({ n: i + 1, caption: m.caption })) }) },
    })) {
      if (e.type === "waiting") yield e;
      else if (e.type === "text") yield* handle(parser.push(e.text));
      else { meta.model = e.model; if (e.stop === "length") meta.partial = true; if (e.stop === "refusal") meta.error = "refusal"; }
    }
    yield* handle(parser.flush());
    const rest = guard.flush();
    if (rest) { content += rest; yield { type: "delta", text: rest }; }
    // Arithmetic is recomputed by the program; the model's own check is not enough.
    if (r.subject.contentLang === "math") { const wrong = wrongEqualities(content, r.turns.filter((t) => t.role === "user").map((t) => t.text).join("\n")); if (wrong.length) { meta.mathNotes = wrong; const note = `\n\n**بررسی خودکار محاسبه:** ${wrong.join(" ")}`; content += note; yield { type: "delta", text: note }; } }
    if (!content.trim()) { content = "نتوانستم به این پیام جواب بدهم. می‌شود آن را جور دیگری بپرسی یا به درس برگردیم؟"; yield { type: "delta", text: content }; }
    stopped = true;
  } catch (e) { failure = e; }
  finally {
    // Also reached when the browser closes the stream: what was shown is what is stored.
    if (!stopped && !failure) meta.partial = true;
    if (failure && content.trim()) meta.partial = true;
    if (content.trim()) await store();
  }
  async function store() {
    const cited = citedSources(content, sources.map((s) => s.n)), used = sources.filter((s) => cited.includes(s.n));
    if (used.length) meta.sources = used.map(({ content: _c, ...ref }) => ref);
    meta.grounding = groundingOf(r.found, used.some((s) => s.official), used.length > 0);
    if (guard.removed) meta.removedPageClaims = guard.removed;
    const [m] = await db.insert(messages).values({ conversationId: r.conversationId, role: "teacher", content, metadata: meta }).returning({ id: messages.id });
    storedId = m.id;
    // Where in the book this lesson has got to, so that the next one goes on from there.
    const page = r.topic?.pageEnd ? Math.max(0, ...used.filter((s) => s.official && s.pageStart >= r.topic!.pageStart! && s.pageEnd <= r.topic!.pageEnd!).map((s) => s.pageEnd)) : 0;
    if (page) await db.update(learningProfiles).set({ lastPage: sql`case when ${learningProfiles.lastTopicId} = ${r.topic!.id}::uuid then greatest(coalesce(${learningProfiles.lastPage}, 0), ${page}::int) else ${page}::int end`, lastTopicId: r.topic!.id }).where(and(eq(learningProfiles.studentId, r.learner.studentId), eq(learningProfiles.subjectId, r.subject.id)));
  }
  if (failure) {
    if (r.signal.aborted) return;
    const e = failure instanceof AppError ? failure : null;
    if (!e) console.error("[teach]", (failure as Error)?.message);
    yield { type: "error", code: e?.code ?? "internal", message: e?.message ?? "خطایی رخ داد. دوباره امتحان کن." };
    return;
  }
  yield { type: "done", messageId: storedId, metadata: meta };
}
const groundingOf = (found: Found, official: boolean, any: boolean): Grounding => (official ? "book" : any ? "supplement" : found.passages.some((p) => p.official) ? "offered" : found.book ? "none" : "no_book");
async function history(learner: Learner, conversationId: string, exceptId: string, bookId: string | null): Promise<{ turns: ChatTurn[]; pages: PageRange[] }> {
  const rows = (await db.select().from(messages).where(eq(messages.conversationId, conversationId)).orderBy(desc(messages.createdAt)).limit(HISTORY + 1)).filter((m) => m.id !== exceptId).reverse();
  const turns: ChatTurn[] = [];
  for (const m of rows) {
    // Messages that raised a safety concern stay out of later prompts.
    if (m.metadata.safety) { if (m.role === "teacher" && turns[turns.length - 1]?.role === "user") turns.pop(); continue; }
    const text = m.role === "teacher" ? await describeExercises(learner, m.content) : studentTurn(redactPersonalData(m.content).text.slice(0, 3000));
    const role = m.role === "teacher" ? "assistant" as const : "user" as const;
    const last = turns[turns.length - 1];
    if (last?.role === role) last.text += "\n\n" + text; else turns.push({ role, text });
  }
  while (turns.length && turns[0].role === "assistant") turns.shift();
  if (turns.length && turns[turns.length - 1].role === "user") turns.push({ role: "assistant", text: "(پاسخ کامل نشد)" });
  // A page that was cited earlier in this class from the same book may be named again.
  return { turns, pages: rows.flatMap((m) => (m.metadata.sources ?? []).filter((s) => s.official && s.sourceId === bookId).map((s) => ({ from: s.pageStart, to: s.pageEnd }))) };
}

/** The model sees its own exercises as plain text together with how the student did. */
async function describeExercises(learner: Learner, content: string): Promise<string> {
  let out = content;
  for (const [mark, id] of [...content.matchAll(/\[\[exercise:([0-9a-f-]{36})\]\]/g)]) {
    const a = await getAttempt(learner, id).catch(() => null);
    const item = a?.items[0];
    const res = item?.result;
    out = out.replace(mark, item ? `(exercise given: ${item.question.content.stem} | ${res ? `student answered "${res.answer.slice(0, 200)}": ${res.status}` : "not answered yet"})` : "");
  }
  return out;
}

async function loadAttachments(learner: Learner, agent: LoadedAgent, ids: string[]) {
  const out = { images: [] as { mime: string; base64: string }[], texts: [] as string[] };
  if (!ids.length) return out;
  const rows = await db.select().from(files).where(and(inArray(files.id, ids), eq(files.ownerId, learner.userId), eq(files.purpose, "chat_attachment")));
  if (rows.length !== ids.length) throw notFound("فایل");
  for (const f of rows) {
    const body = await storage().get(f.storageKey);
    if (f.mimeType.startsWith("image/")) {
      if (!agent.can("images")) throw new AppError(422, "no_images", "این معلم تصویر نمی‌بیند. سؤال را بنویس.");
      out.images.push({ mime: f.mimeType, base64: body.toString("base64") });
    } else {
      if (!agent.can("files")) throw new AppError(422, "no_files", "این معلم فایل نمی‌خواند. سؤال را بنویس.");
      const text = f.mimeType === "application/pdf" ? (await extractPdfText(body, 5)).map((p) => p.text).join("\n") : body.toString("utf8");
      if (!text.trim()) throw new AppError(422, "empty_file", "متنی در این فایل پیدا نشد. از صفحه عکس بگیر و بفرست.");
      out.texts.push(fenceUntrusted("attachment", redactPersonalData(text).text.slice(0, 5000)));
    }
  }
  return out;
}

export async function logSafety(studentId: string, conversationId: string, messageId: string | null, category: SafetyCategory, detectedBy: "rule" | "model") {
  await db.insert(safetyEvents).values({ studentId, conversationId, messageId, category, detectedBy });
}

// ---------- opening of a lesson ----------
/**
 * The teacher speaks first when a class starts. For "teach from zero" the
 * opening depends only on the topic, so it is cached and shared; it is built
 * without any student data.
 */
export async function* openLesson(learner: Learner, input: { subject: Subject; mode: Mode; topicId?: string }, signal: AbortSignal): AsyncGenerator<ChatEvent> {
  const ref = await agentForSubject(input.subject.id, learner.gradeId);
  if (!ref) throw new AgentUnavailable("disabled");
  const agent = await loadAgent(ref.id);
  const topic = await currentTopic(learner.studentId, input.subject.id, learner.gradeId, input.topicId);
  if (!topic) throw notFound("مبحث");
  await countStudentMessage(learner.studentId, agent);
  const [c] = await db.insert(conversations).values({ studentId: learner.studentId, subjectId: input.subject.id, agentId: agent.id, topicId: topic.id, mode: input.mode, title: `${MODES[input.mode].label}: ${topic.title}`, busyUntil: new Date(Date.now() + BUSY_MS) }).returning();
  try {
    yield { type: "meta", conversationId: c.id, messageId: "", topic: { id: topic.id, title: topic.title } };
    const shared = input.mode === "from_zero", learning: ReplyInput["learning"] = shared
      ? { level: "zero", topic: { title: topic.title, chapter: topic.chapterTitle, objectives: topic.objectives, mastery: 0, status: "not_started" }, weak: [], due: [], mistakes: [], summary: "", nextPlan: "", lastPage: null, ...(topic.sourceId ? { lesson: lessonFrame(await syllabus(input.subject.id, learner.gradeId), topic, () => "learning") } : {}) }
      : await learningContext(learner.studentId, input.subject.id, learner.gradeId, topic);
    const found = await retrieve({ subjectId: input.subject.id, gradeId: learner.gradeId, query: topic.title, topicId: topic.id, chapterId: topic.chapterId, agentId: agent.id, useAllSources: agent.config.useAllSources, lesson: { fromPage: input.mode === "continue" ? learning.lastPage ?? null : null }, support: true });
    // The passages are part of the key: another edition, or a corrected page, makes a new opening.
    const key = sha256([agent.id, agent.prompt.version, agent.model("standard"), topic.id, "opening-v2", agent.config.updatedAt.toISOString(), found.book?.sourceId ?? "", ...found.passages.map((p) => `${p.sourceId}:${p.pageStart}:${sha256(p.content)}`)].join("|"));
    if (shared) {
      const [hit] = await db.update(aiResponseCache).set({ hits: sql`${aiResponseCache.hits} + 1` }).where(eq(aiResponseCache.key, key)).returning();
      if (hit) {
        const metadata: MessageMeta = { ...hit.metadata, cached: true };
        const [m] = await db.insert(messages).values({ conversationId: c.id, role: "teacher", content: hit.content, metadata }).returning({ id: messages.id });
        yield { type: "delta", text: hit.content };
        yield { type: "done", messageId: m.id, metadata };
        return;
      }
    }
    const ask = `(The student has just entered the class. Open the session for the topic «${topic.title}» in this mode. Greet in at most five words.${shared ? " Do not output an exercise block yet; end with one short question." : ""})`;
    yield* reply({ learner, agent, conversationId: c.id, subject: input.subject, topic, mode: input.mode, learning, found, pages: [], media: [], turns: [{ role: "user", text: ask }], signal, kind: "opening" });
    if (shared) {
      const [m] = await db.select().from(messages).where(and(eq(messages.conversationId, c.id), eq(messages.role, "teacher"))).limit(1);
      if (m && !m.metadata.partial && !m.metadata.error && !m.metadata.exerciseIds && !m.metadata.safety) await db.insert(aiResponseCache).values({ key, agentId: agent.id, content: m.content, metadata: m.metadata }).onConflictDoNothing();
    }
  } finally {
    await db.update(conversations).set({ busyUntil: null }).where(eq(conversations.id, c.id));
  }
}

// ---------- after the answer ----------
/** Folds new messages into the learning memory. Runs after the response has been sent; a failure never reaches the student. */
export async function updateMemory(learner: Learner, conversationId: string, opts: { force?: boolean } = {}) {
  try {
    const c = await ownConversation(learner.studentId, conversationId);
    const [{ n }] = await db.select({ n: count() }).from(messages).where(eq(messages.conversationId, conversationId));
    if (n - c.memorizedCount < (opts.force ? 2 : MEMORY_EVERY)) return;
    const agent = await loadAgent(c.agentId);
    if (!agent.can("memory")) return;
    // Claim the batch first, so two instances do not summarise the same messages.
    const [claimed] = await db.update(conversations).set({ memorizedCount: n }).where(and(eq(conversations.id, c.id), eq(conversations.memorizedCount, c.memorizedCount))).returning({ id: conversations.id });
    if (!claimed) return;
    const rows = await db.select().from(messages).where(eq(messages.conversationId, conversationId)).orderBy(asc(messages.createdAt)).offset(c.memorizedCount).limit(30);
    const transcript: string[] = [];
    // What raised a safety concern belongs to the school, not to the learning notes or the model.
    const calm = rows.filter((m, i) => !m.metadata.safety && !(m.role === "student" && rows[i + 1]?.metadata.safety));
    for (const m of calm) transcript.push(`${m.role === "teacher" ? "معلم" : "دانش‌آموز"}: ${(m.role === "teacher" ? await describeExercises(learner, m.content) : redactPersonalData(m.content).text).slice(0, 700)}`);
    const list = await syllabus(c.subjectId, learner.gradeId), profile = await profileOf(learner.studentId, c.subjectId);
    const here = list.find((t) => t.id === c.topicId), near = here ? list.filter((t) => Math.abs(t.chapterNumber - here.chapterNumber) <= 1) : list.slice(0, 8);
    try {
      const r = await summarizeSession({ agent, studentId: learner.studentId, subjectId: c.subjectId }, { oldSummary: profile.learningSummary, topics: near.map((t) => ({ code: t.code, title: t.title })), transcript: transcript.join("\n").slice(0, 9000) });
      const byCode = new Map(near.map((t) => [t.code, t.id]));
      await db.transaction(async (tx) => {
        await tx.update(learningProfiles).set({ learningSummary: redactPersonalData(r.summary).text, nextSessionPlan: r.next }).where(eq(learningProfiles.id, profile.id));
        for (const x of r.mistakes) { const topicId = byCode.get(x.topic); if (topicId) await recordMistake(tx, { studentId: learner.studentId, subjectId: c.subjectId, topicId, type: x.type, description: x.description }); }
        for (const code of r.taught) { const topicId = byCode.get(code); if (topicId) await markTaught(tx, learner.studentId, topicId); }
      });
    } catch (e) {
      await db.update(conversations).set({ memorizedCount: c.memorizedCount }).where(eq(conversations.id, c.id));
      throw e;
    }
  } catch (e) { if (!(e instanceof AppError)) console.error("[memory]", (e as Error).message); }
}

type TxLike = Parameters<Parameters<typeof db.transaction>[0]>[0];
async function markTaught(tx: TxLike, studentId: string, topicId: string) {
  await tx.insert(topicMastery).values({ studentId, topicId, taughtAt: new Date() }).onConflictDoUpdate({ target: [topicMastery.studentId, topicMastery.topicId], set: { taughtAt: new Date() } });
}

/** Facts that need no model: the topic was visited and this is where to continue next time. */
export async function noteVisit(learner: Learner, conversationId: string) {
  const c = await ownConversation(learner.studentId, conversationId);
  if (!c.topicId) return;
  const [{ n }] = await db.select({ n: count() }).from(messages).where(and(eq(messages.conversationId, c.id), eq(messages.role, "student")));
  await db.transaction(async (tx) => {
    await profileOf(learner.studentId, c.subjectId, tx);
    await tx.update(learningProfiles).set({ lastTopicId: c.topicId, lastPage: sql`case when ${learningProfiles.lastTopicId} = ${c.topicId}::uuid then ${learningProfiles.lastPage} end` }).where(and(eq(learningProfiles.studentId, learner.studentId), eq(learningProfiles.subjectId, c.subjectId)));
    if (n >= 2) await markTaught(tx, learner.studentId, c.topicId!);
    await refreshAchievements(tx, learner.studentId);
  });
}
