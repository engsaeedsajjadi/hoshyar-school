import { asc, count, eq, inArray, max, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../db";
import { audit } from "../audit";
import type { CurrentUser } from "../auth";
import { badRequest, conflict, notFound } from "../errors";
import { deleteStoredFiles } from "../storage";
import { formFile, saveUpload } from "./files";
import { gradeSeven } from "./students";
import { activeSource, questionTopics } from "./learning";

const { subjects, curriculumChapters: chapters, curriculumTopics: topics, topicMedia, files, questions, topicMastery } = schema;

export const subjectSchema = z.object({
  code: z.string().trim().regex(/^[a-z][a-z0-9-]{1,30}$/, "کد درس با حرف کوچک انگلیسی نوشته می‌شود."), name: z.string().trim().min(2, "نام درس را بنویسید.").max(80),
  description: z.string().trim().max(300).default(""), contentLang: z.enum(["fa", "en", "ar", "math"]).default("fa"), color: z.enum(["blue", "teal", "violet", "amber"]).default("amber"),
});
export const subjectPatchSchema = z.object({ name: subjectSchema.shape.name.optional(), description: z.string().trim().max(300).optional(), status: z.enum(["active", "disabled"]).optional() });
export async function createSubject(user: CurrentUser, input: z.output<typeof subjectSchema>, ip: string) {
  const [{ n }] = await db.select({ n: max(subjects.sequence) }).from(subjects);
  const [s] = await db.insert(subjects).values({ ...input, sequence: (n ?? 0) + 1 }).onConflictDoNothing().returning({ id: subjects.id });
  if (!s) throw conflict("درسی با این کد هست.");
  await audit({ actorId: user.id, action: "subject.created", resourceType: "subject", resourceId: s.id, metadata: { code: input.code }, ip });
  return s;
}
export async function updateSubject(user: CurrentUser, id: string, input: z.output<typeof subjectPatchSchema>, ip: string) {
  const [s] = await db.update(subjects).set(input).where(eq(subjects.id, id)).returning({ id: subjects.id });
  if (!s) throw notFound("درس");
  await audit({ actorId: user.id, action: input.status ? `subject.${input.status}` : "subject.updated", resourceType: "subject", resourceId: id, ip });
}

/** Everything a manager sees on the curriculum page. "current" is what students are taught now; "all" adds earlier outlines, for the question bank. */
export async function outline(scope: "current" | "all" = "current") {
  const grade = await gradeSeven();
  const [s, c, t, q, media] = await Promise.all([
    db.select().from(subjects).orderBy(asc(subjects.sequence)),
    db.select().from(chapters).where(eq(chapters.gradeId, grade.id)).orderBy(asc(chapters.chapterNumber)),
    db.select().from(topics).orderBy(asc(topics.sequence)),
    db.select({ topicId: questions.topicId, n: count() }).from(questions).where(eq(questions.status, "active")).groupBy(questions.topicId),
    db.select({ id: topicMedia.id, topicId: topicMedia.topicId, fileId: topicMedia.fileId, caption: topicMedia.caption }).from(topicMedia),
  ]);
  const own = new Map(q.map((x) => [x.topicId, x.n])), active = new Map(await Promise.all(s.map(async (x) => [x.id, (await db.execute<{ id: string | null }>(sql`select ${activeSource(x.id, grade.id)} as id`)).rows[0].id] as const)));
  const shown = c.filter((y) => scope === "all" || y.sourceId === active.get(y.subjectId));
  // Questions of the earlier topics that a textbook section continues are used for it too.
  const n = new Map(own), ids = new Set(shown.filter((y) => y.sourceId).map((y) => y.id));
  if (ids.size) for (const [from, to] of await questionTopics(t.filter((z) => ids.has(z.chapterId)).map((z) => z.id))) if (from !== to) n.set(to, (n.get(to) ?? 0) + (own.get(from) ?? 0));
  return s.map((x) => ({ ...x, chapters: shown.filter((y) => y.subjectId === x.id).sort((a, b) => Number(!!a.sourceId) - Number(!!b.sourceId) || a.chapterNumber - b.chapterNumber).map((y) => ({ ...y, topics: t.filter((z) => z.chapterId === y.id).map((z) => ({ ...z, questionCount: n.get(z.id) ?? 0, media: media.filter((m) => m.topicId === z.id) })) })) }));
}
export type Outline = Awaited<ReturnType<typeof outline>>;

export const chapterSchema = z.object({ subjectId: z.uuid(), chapterNumber: z.number().int().min(0).max(60), title: z.string().trim().min(2, "عنوان فصل را بنویسید.").max(160) });
export const chapterPatchSchema = z.object({ title: chapterSchema.shape.title.optional(), chapterNumber: chapterSchema.shape.chapterNumber.optional(), outlineVerified: z.boolean().optional() });
export async function createChapter(user: CurrentUser, input: z.output<typeof chapterSchema>, ip: string) {
  const grade = await gradeSeven();
  const [c] = await db.insert(chapters).values({ ...input, gradeId: grade.id }).onConflictDoNothing().returning({ id: chapters.id });
  if (!c) throw conflict("این درس فصلی با این شماره دارد.");
  await audit({ actorId: user.id, action: "chapter.created", resourceType: "chapter", resourceId: c.id, ip });
  return c;
}
/** Chapters and topics of a textbook change only through its review page, where they are compared with the book again. */
async function assertByHand(chapterId: string | undefined) {
  if (!chapterId) return;
  const [c] = await db.select({ sourceId: chapters.sourceId }).from(chapters).where(eq(chapters.id, chapterId));
  if (c?.sourceId) throw conflict("این فصل از کتاب رسمی آمده است. ساختار آن فقط در صفحه بررسی کتاب عوض می‌شود.", "book_outline");
}
const chapterOfTopic = async (id: string) => (await db.select({ c: topics.chapterId }).from(topics).where(eq(topics.id, id)))[0]?.c;
export async function updateChapter(user: CurrentUser, id: string, input: z.output<typeof chapterPatchSchema>, ip: string) {
  await assertByHand(id);
  const [c] = await db.update(chapters).set(input).where(eq(chapters.id, id)).returning({ id: chapters.id });
  if (!c) throw notFound("فصل");
  await audit({ actorId: user.id, action: "chapter.updated", resourceType: "chapter", resourceId: id, metadata: input, ip });
}
export async function deleteChapter(user: CurrentUser, id: string, ip: string) {
  await assertByHand(id);
  const [{ n }] = await db.select({ n: count() }).from(topics).where(eq(topics.chapterId, id));
  if (n) throw conflict("این فصل مبحث دارد. اول مبحث‌ها را جابه‌جا یا حذف کنید.", "chapter_not_empty");
  const r = await db.delete(chapters).where(eq(chapters.id, id)).returning({ id: chapters.id });
  if (!r.length) throw notFound("فصل");
  await audit({ actorId: user.id, action: "chapter.deleted", resourceType: "chapter", resourceId: id, ip });
}

export const topicSchema = z.object({ chapterId: z.uuid(), title: z.string().trim().min(2, "عنوان مبحث را بنویسید.").max(160), description: z.string().trim().max(400).default(""), learningObjectives: z.array(z.string().trim().min(2).max(200)).max(12).default([]) });
export const topicPatchSchema = z.object({ title: topicSchema.shape.title.optional(), description: z.string().trim().max(400).optional(), learningObjectives: z.array(z.string().trim().min(2).max(200)).max(12).optional(), status: z.enum(["active", "disabled"]).optional(), chapterId: z.uuid().optional() });
export async function createTopic(user: CurrentUser, input: z.output<typeof topicSchema>, ip: string) {
  await assertByHand(input.chapterId);
  const [{ n }] = await db.select({ n: max(topics.sequence) }).from(topics).where(eq(topics.chapterId, input.chapterId));
  const [t] = await db.insert(topics).values({ ...input, sequence: (n ?? 0) + 1, code: sql`'t-' || substr(gen_random_uuid()::text, 1, 8)` as never }).returning({ id: topics.id });
  await audit({ actorId: user.id, action: "topic.created", resourceType: "topic", resourceId: t.id, ip });
  return t;
}
export async function updateTopic(user: CurrentUser, id: string, input: z.output<typeof topicPatchSchema>, ip: string) {
  // Goals and description may be written for a textbook section; its title, place and state follow the book.
  if (input.title !== undefined || input.status !== undefined || input.chapterId !== undefined) { await assertByHand(await chapterOfTopic(id)); await assertByHand(input.chapterId); }
  const [t] = await db.update(topics).set(input).where(eq(topics.id, id)).returning({ id: topics.id });
  if (!t) throw notFound("مبحث");
  await audit({ actorId: user.id, action: "topic.updated", resourceType: "topic", resourceId: id, metadata: { fields: Object.keys(input) }, ip });
}
export async function deleteTopic(user: CurrentUser, id: string, ip: string) {
  await assertByHand(await chapterOfTopic(id));
  const [[q], [m]] = await Promise.all([db.select({ n: count() }).from(questions).where(eq(questions.topicId, id)), db.select({ n: count() }).from(topicMastery).where(eq(topicMastery.topicId, id))]);
  if (q.n || m.n) throw conflict("این مبحث سؤال یا سابقه یادگیری دارد. به‌جای حذف آن را غیرفعال کنید.", "topic_in_use");
  const r = await db.delete(topics).where(eq(topics.id, id)).returning({ id: topics.id });
  if (!r.length) throw notFound("مبحث");
  await audit({ actorId: user.id, action: "topic.deleted", resourceType: "topic", resourceId: id, ip });
}
/** Teaching order inside a chapter */
export async function orderTopics(user: CurrentUser, chapterId: string, ids: string[], ip: string) {
  await assertByHand(chapterId);
  await db.transaction(async (tx) => {
    const own = await tx.select({ id: topics.id }).from(topics).where(eq(topics.chapterId, chapterId)).for("update");
    if (own.length !== ids.length || !own.every((o) => ids.includes(o.id))) throw badRequest("فهرست مبحث‌ها کامل نیست. صفحه را دوباره باز کنید.");
    for (const [i, id] of ids.entries()) await tx.update(topics).set({ sequence: i + 1 }).where(eq(topics.id, id));
    await audit({ actorId: user.id, action: "chapter.reordered", resourceType: "chapter", resourceId: chapterId, ip }, tx);
  });
}
export async function addMedia(user: CurrentUser, topicId: string, req: Request, ip: string) {
  const [t] = await db.select({ id: topics.id }).from(topics).where(eq(topics.id, topicId));
  if (!t) throw notFound("مبحث");
  const { file, form } = await formFile(req);
  const caption = String(form.get("caption") ?? "").trim();
  if (caption.length < 3) throw badRequest("توضیح تصویر را بنویسید؛ معلم هوشمند با همین توضیح آن را انتخاب می‌کند.");
  const f = await saveUpload(user, file, "topic_media", ["png", "jpeg", "webp"]);
  const [m] = await db.insert(topicMedia).values({ topicId, fileId: f.id, caption: caption.slice(0, 200) }).returning({ id: topicMedia.id });
  await audit({ actorId: user.id, action: "topic.media_added", resourceType: "topic", resourceId: topicId, ip });
  return m;
}
export async function deleteMedia(user: CurrentUser, id: string, ip: string) {
  const [m] = await db.select({ fileId: topicMedia.fileId, key: files.storageKey, topicId: topicMedia.topicId }).from(topicMedia).innerJoin(files, eq(files.id, topicMedia.fileId)).where(eq(topicMedia.id, id));
  if (!m) throw notFound("تصویر");
  await db.delete(files).where(eq(files.id, m.fileId));
  await deleteStoredFiles([m.key]);
  await audit({ actorId: user.id, action: "topic.media_deleted", resourceType: "topic", resourceId: m.topicId, ip });
}
/** Images that a message refers to */
export const mediaByIds = (ids: string[]) => (ids.length ? db.select({ id: topicMedia.id, fileId: topicMedia.fileId, caption: topicMedia.caption }).from(topicMedia).where(inArray(topicMedia.id, ids)) : Promise.resolve([]));
