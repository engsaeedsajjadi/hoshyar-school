import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db, pool, schema } from "../db";
import { hasVector } from "../db/vector";
import { audit } from "../audit";
import type { CurrentUser } from "../auth";
import { sha256 } from "../crypto";
import { extractDocx, extractPdfText, hasTesseract, ocr, paginate, renderPdfPage, type PageText } from "../documents";
import { AppError, badRequest, conflict, notFound } from "../errors";
import { deleteStoredFiles, storage } from "../storage";
import { agentForSubject, loadAgent } from "../ai/agents";
import { embedTexts } from "../ai/gateway";
import { readPageImage } from "../ai/json-tasks";
import { embeddingModel, vectorLiteral } from "../ai/retrieval";
import { MAX_SOURCE_BYTES, MIME, sniff } from "./files";
import { gradeSeven } from "./students";
import { recheckOutline } from "../textbooks/pipeline";
import { assertDeletable, currentYear, registerVersion, sameFile } from "../textbooks/registry";
import { validYear } from "@/domain/book-identity";
import { assignChapters, chunkPages } from "@/domain/chunking";
import { normalizeAnswer } from "@/domain/text";

const { curriculumSources: sources, sourcePages: pages, sourceChunks: chunks, curriculumChapters: chapters, curriculumTopics: topics, subjects, files, uploads } = schema;

export const SOURCE_TYPES = { official_book: "کتاب رسمی", supplementary: "محتوای تکمیلی", handout: "جزوه", sample_questions: "نمونه سؤال" } as const;
export const PART_BYTES = 3 * 1024 * 1024;
const partKey = (uploadId: string, n: number) => `upload_parts/${uploadId.slice(0, 24)}${n.toString(16).padStart(12, "0")}`;

// ---------- upload in parts ----------
export const uploadInitSchema = z.object({ name: z.string().trim().min(1).max(200), size: z.number().int().positive().max(MAX_SOURCE_BYTES, "حجم فایل باید کمتر از ۸۰ مگابایت باشد.") });
export async function beginUpload(user: CurrentUser, input: z.output<typeof uploadInitSchema>) {
  const partCount = Math.ceil(input.size / PART_BYTES);
  const [u] = await db.insert(uploads).values({ ownerId: user.id, originalName: input.name, sizeBytes: input.size, partCount }).returning({ id: uploads.id });
  return { uploadId: u.id, partSize: PART_BYTES, partCount };
}
async function ownUpload(user: CurrentUser, id: string) {
  const [u] = await db.select().from(uploads).where(and(eq(uploads.id, id), eq(uploads.ownerId, user.id)));
  if (!u) throw notFound("بارگذاری");
  return u;
}
export async function putPart(user: CurrentUser, id: string, n: number, body: Buffer) {
  const u = await ownUpload(user, id);
  const expected = n === u.partCount - 1 ? u.sizeBytes - PART_BYTES * (u.partCount - 1) : PART_BYTES;
  if (!Number.isInteger(n) || n < 0 || n >= u.partCount || body.length !== expected) throw badRequest("این بخش از فایل درست نیست.", "bad_part");
  if (u.received.includes(n)) return;
  await storage().put(partKey(id, n), body, "application/octet-stream");
  await db.update(uploads).set({ received: sql`${uploads.received} || ${JSON.stringify([n])}::jsonb` }).where(eq(uploads.id, id));
}
const dropParts = (id: string, n: number) => deleteStoredFiles(Array.from({ length: n }, (_, i) => partKey(id, i)));

export const sourceMetaSchema = z.object({
  uploadId: z.uuid(), subjectId: z.uuid("درس را انتخاب کنید."), title: z.string().trim().min(2, "عنوان را بنویسید.").max(200),
  sourceType: z.enum(["official_book", "supplementary", "handout", "sample_questions"]), topicId: z.uuid().nullable().default(null),
  publisher: z.string().trim().max(200).default(""), edition: z.string().trim().max(60).default(""),
  /** printed number of the file's first page, so that citations match the book in the student's hand */
  firstPageNumber: z.number().int().min(-20).max(2000).default(1),
  /** official books only: the school year of this edition; empty means the year in the settings */
  academicYear: z.string().trim().default("").refine((y) => !y || validYear(y), "سال تحصیلی را مثل 1405-1406 بنویسید."), bookCode: z.string().trim().max(40).default(""),
});
export async function completeUpload(user: CurrentUser, input: z.output<typeof sourceMetaSchema>, ip: string) {
  const u = await ownUpload(user, input.uploadId);
  if (new Set(u.received).size !== u.partCount) throw conflict("همه بخش‌های فایل نرسیده است.", "incomplete_upload");
  const [subject] = await db.select().from(subjects).where(eq(subjects.id, input.subjectId));
  if (!subject) throw notFound("درس");
  const parts = [];
  for (let i = 0; i < u.partCount; i++) parts.push(await storage().get(partKey(u.id, i)));
  const body = Buffer.concat(parts), kind = sniff(body);
  if (!kind) { await dropParts(u.id, u.partCount); await db.delete(uploads).where(eq(uploads.id, u.id)); throw new AppError(415, "bad_type", "فقط PDF، DOCX، TXT و تصویر پذیرفته می‌شود."); }
  const hash = sha256(body), grade = await gradeSeven();
  const year = input.academicYear || (await currentYear());
  // The same file may be the official book of two years; within one year it is a duplicate.
  const [same] = input.sourceType === "official_book" ? [await sameFile(subject.id, grade.id, year, hash)] : await db.select({ title: sources.title }).from(sources).innerJoin(files, eq(files.id, sources.fileId)).where(and(eq(files.sha256, hash), eq(sources.subjectId, subject.id)));
  if (same) throw conflict(`این فایل قبلاً با عنوان «${same.title}» بارگذاری شده است.`, "duplicate_file");
  if (input.sourceType === "official_book") {
    if (kind !== "pdf") throw new AppError(415, "bad_type", "کتاب رسمی باید فایل PDF باشد.");
    const v = await registerVersion({ subjectId: subject.id, gradeId: grade.id, academicYear: year, title: input.title, body, ownerId: user.id, originalName: u.originalName, publicationStatus: "uploaded", bookCode: input.bookCode, publisher: input.publisher, edition: input.edition, pageOffset: input.firstPageNumber - 1, offsetBasis: input.firstPageNumber === 1 ? "assumed" : "manual" });
    await db.delete(uploads).where(eq(uploads.id, u.id));
    await dropParts(u.id, u.partCount);
    await audit({ actorId: user.id, action: "source.uploaded", resourceType: "source", resourceId: v.id, metadata: { type: input.sourceType, bytes: body.length, year, version: v.version }, ip });
    return { id: v.id, book: { subjectId: subject.id, gradeId: grade.id, academicYear: year } };
  }
  const storageKey = `curriculum_source/${randomUUID()}`;
  await storage().put(storageKey, body, MIME[kind]);
  const id = await db.transaction(async (tx) => {
    const [f] = await tx.insert(files).values({ ownerId: user.id, purpose: "curriculum_source", storageKey, originalName: u.originalName, mimeType: MIME[kind], sizeBytes: body.length, sha256: hash }).returning({ id: files.id });
    const [s] = await tx.insert(sources).values({ subjectId: subject.id, gradeId: grade.id, topicId: input.topicId, fileId: f.id, title: input.title, sourceType: input.sourceType, uploadedBy: user.id, pageMetadata: { publisher: input.publisher, edition: input.edition, bookTitle: input.title, pageOffset: input.firstPageNumber - 1 } }).returning({ id: sources.id });
    await tx.delete(uploads).where(eq(uploads.id, u.id));
    await audit({ actorId: user.id, action: "source.uploaded", resourceType: "source", resourceId: s.id, metadata: { type: input.sourceType, bytes: body.length }, ip }, tx);
    return s.id;
  });
  await dropParts(u.id, u.partCount);
  return { id, book: null };
}

async function load(id: string) {
  const [row] = await db.select({ s: sources, f: files, subject: subjects }).from(sources).innerJoin(files, eq(files.id, sources.fileId)).innerJoin(subjects, eq(subjects.id, sources.subjectId)).where(eq(sources.id, id));
  if (!row) throw notFound("منبع");
  return row;
}

// ---------- processing ----------
/** Extracts text and proposes a chapter for every page. The result always waits for a person's review. Official textbooks take the longer way in ../textbooks. */
export async function processSource(id: string) {
  const [claimed] = await db.update(sources).set({ processingStatus: "processing", processingError: null, heartbeatAt: new Date() }).where(and(eq(sources.id, id), isNull(sources.sourceVersion), inArray(sources.processingStatus, ["queued", "failed", "ready_for_review"]))).returning({ id: sources.id });
  if (!claimed) return;
  try {
    const { s, f, subject } = await load(id);
    const body = await storage().get(f.storageKey);
    const kind = sniff(body)!;
    let list: (PageText & { extraction: string })[];
    if (kind === "pdf") list = (await extractPdfText(body)).map((p) => ({ ...p, extraction: p.text.length < 15 ? "needs_reading" : "text" }));
    else if (kind === "docx") list = (await extractDocx(body)).map((p) => ({ ...p, extraction: "text" }));
    else if (kind === "txt") list = paginate(body.toString("utf8")).map((p) => ({ ...p, extraction: "text" }));
    else list = [{ page: 1, text: "", extraction: "needs_reading" }];
    if (!list.length) throw new AppError(422, "empty_file", "متنی در این فایل پیدا نشد.");

    if (await hasTesseract()) {
      const lang = subject.code === "english" ? "eng" : subject.code === "arabic" ? "ara" : "fas";
      for (const p of list) if (p.extraction === "needs_reading") { await db.update(sources).set({ heartbeatAt: new Date() }).where(eq(sources.id, id)); p.text = await ocr(kind === "pdf" ? await renderPdfPage(body, p.page) : body, lang); p.extraction = p.text ? "ocr" : "needs_reading"; }
    }
    const chapterRows = await db.select().from(chapters).where(and(eq(chapters.subjectId, s.subjectId), eq(chapters.gradeId, s.gradeId)));
    const byNumber = new Map(chapterRows.map((c) => [c.chapterNumber, c.id]));
    const guess = assignChapters(list, new Set(byNumber.keys()));
    const topicChapter = s.topicId ? (await db.select({ c: topics.chapterId }).from(topics).where(eq(topics.id, s.topicId)))[0]?.c ?? null : null;
    const offset = s.pageMetadata.pageOffset ?? 0;
    await db.transaction(async (tx) => {
      await tx.delete(pages).where(eq(pages.sourceId, id));
      for (let i = 0; i < list.length; i += 200)
        await tx.insert(pages).values(list.slice(i, i + 200).map((p, j) => ({ sourceId: id, pageNumber: p.page + offset, pdfPage: p.page, text: p.text, extraction: p.extraction, topicId: s.topicId, chapterId: topicChapter ?? (guess[i + j] === null ? null : byNumber.get(guess[i + j]!) ?? null) })));
      await tx.update(sources).set({ processingStatus: "ready_for_review", pageMetadata: { ...s.pageMetadata, pageCount: list.length } }).where(eq(sources.id, id));
    });
  } catch (e) {
    const message = e instanceof AppError ? e.message : "پردازش فایل ناموفق بود.";
    if (!(e instanceof AppError)) console.error("[source]", id, (e as Error).message);
    await db.update(sources).set({ processingStatus: "failed", processingError: message }).where(eq(sources.id, id));
  }
}

/** A person asks the model to read one scanned page. Uses the daily allowance, so it is never done in bulk by itself. */
export async function readPageWithAi(sourceId: string, pageId: string) {
  const { s, f } = await load(sourceId);
  const [p] = await db.select().from(pages).where(and(eq(pages.id, pageId), eq(pages.sourceId, sourceId)));
  if (!p) throw notFound("صفحه");
  const body = await storage().get(f.storageKey), pdf = sniff(body) === "pdf";
  const ref = await agentForSubject(s.subjectId, s.gradeId);
  if (!ref) throw badRequest("برای این درس معلم هوشمندی تعریف نشده است.");
  const agent = await loadAgent(ref.id, { allowDisabled: true });
  const image = pdf ? await renderPdfPage(body, p.pdfPage ?? p.pageNumber - (s.pageMetadata.pageOffset ?? 0)) : body;
  const text = await readPageImage({ agent, subjectId: s.subjectId }, { mime: pdf ? "image/jpeg" : f.mimeType, base64: image.toString("base64") });
  if (s.approvalStatus === "approved") throw conflict("این منبع تأیید شده است. برای ویرایش اول آن را از تأیید خارج کنید.");
  await db.update(pages).set({ text, extraction: "ai", edited: false, confidence: null, ocrError: null, review: "needs_review" }).where(eq(pages.id, pageId));
  if (s.sourceVersion !== null) await recheckOutline(sourceId);
  return { text };
}
export async function pageImage(sourceId: string, pageId: string): Promise<{ body: Buffer; mime: string }> {
  const { s, f } = await load(sourceId);
  const [p] = await db.select().from(pages).where(and(eq(pages.id, pageId), eq(pages.sourceId, sourceId)));
  if (!p) throw notFound("صفحه");
  const body = await storage().get(f.storageKey), kind = sniff(body);
  if (kind === "pdf") return { body: await renderPdfPage(body, p.pdfPage ?? p.pageNumber - (s.pageMetadata.pageOffset ?? 0)), mime: "image/jpeg" };
  if (kind === "docx" || kind === "txt") throw notFound("تصویر صفحه");
  return { body, mime: f.mimeType };
}

// ---------- review ----------
export const pagePatchSchema = z.object({
  text: z.string().max(20_000).optional(), chapterId: z.uuid().nullable().optional(), topicId: z.uuid().nullable().optional(),
  /** also give the chapter to every following page up to the next page that already has another one */
  applyToFollowing: z.boolean().default(false),
});
export async function patchPage(sourceId: string, pageId: string, input: z.output<typeof pagePatchSchema>) {
  const { s } = await load(sourceId);
  if (s.approvalStatus === "approved") throw conflict("این منبع تأیید شده است. برای ویرایش اول آن را از تأیید خارج کنید.");
  const [p] = await db.select().from(pages).where(and(eq(pages.id, pageId), eq(pages.sourceId, sourceId)));
  if (!p) throw notFound("صفحه");
  const book = s.sourceVersion !== null;
  if (book && (input.chapterId !== undefined || input.topicId !== undefined)) throw conflict("فصل صفحه‌های کتاب رسمی از ساختار همان کتاب می‌آید و در صفحه بررسی کتاب عوض می‌شود.", "book_outline");
  await db.update(pages).set({ text: input.text, chapterId: input.chapterId, topicId: input.topicId, ...(input.text !== undefined ? { edited: true, review: "reviewed", extraction: p.extraction === "needs_reading" ? "typed" : p.extraction } : {}) }).where(eq(pages.id, pageId));
  if (book && input.text !== undefined) await recheckOutline(sourceId);
  if (input.applyToFollowing && input.chapterId !== undefined)
    await db.update(pages).set({ chapterId: input.chapterId }).where(and(eq(pages.sourceId, sourceId), sql`${pages.pageNumber} > ${p.pageNumber}`, sql`${pages.chapterId} is not distinct from ${p.chapterId}::uuid`,
      sql`not exists (select 1 from ${pages} x where x.source_id = ${sourceId} and x.page_number > ${p.pageNumber} and x.page_number < ${pages.pageNumber} and x.chapter_id is distinct from ${p.chapterId}::uuid)`));
}

/** Approval builds the search index. Until then no teacher sees a word of the source. */
export async function setApproval(user: CurrentUser, id: string, decision: "approved" | "rejected" | "pending", ip: string) {
  const { s } = await load(id);
  if (s.sourceVersion !== null) throw conflict("کتاب رسمی در صفحه بررسی کتاب و با چک‌لیست تأیید می‌شود.", "use_book_review");
  if (decision === "approved") {
    if (s.sourceType === "official_book") throw conflict("این کتاب پیش از افزوده شدن سال تحصیلی و نسخه بارگذاری شده است. فایل آن را دوباره بارگذاری کنید تا بررسی کامل شود.", "old_book");
    if (!["ready_for_review", "indexed"].includes(s.processingStatus)) throw conflict("پردازش این منبع هنوز تمام نشده است.");
    const rows = await db.select().from(pages).where(eq(pages.sourceId, id)).orderBy(asc(pages.pageNumber));
    const list = chunkPages(rows.map((r) => ({ page: r.pageNumber, text: r.text, chapterId: r.chapterId, topicId: r.topicId })));
    if (!list.length) throw badRequest("هیچ صفحه‌ای متن ندارد. اول متن صفحه‌ها را بخوانید یا بنویسید.", "no_text");
    await db.transaction(async (tx) => {
      await tx.delete(chunks).where(eq(chunks.sourceId, id));
      for (let i = 0; i < list.length; i += 100)
        await tx.insert(chunks).values(list.slice(i, i + 100).map((c, j) => ({ ...c, sourceId: id, subjectId: s.subjectId, chunkIndex: i + j, contentNorm: normalizeAnswer(c.content) })));
      await tx.update(sources).set({ approvalStatus: "approved", processingStatus: "indexed", approvedBy: user.id, approvedAt: new Date() }).where(eq(sources.id, id));
      await audit({ actorId: user.id, action: "source.approved", resourceType: "source", resourceId: id, metadata: { chunks: list.length }, ip }, tx);
    });
  } else {
    await db.transaction(async (tx) => {
      await tx.delete(chunks).where(eq(chunks.sourceId, id));
      await tx.update(sources).set({ approvalStatus: decision, processingStatus: s.processingStatus === "indexed" ? "ready_for_review" : s.processingStatus, approvedBy: null, approvedAt: null }).where(eq(sources.id, id));
      await audit({ actorId: user.id, action: `source.${decision}`, resourceType: "source", resourceId: id, ip }, tx);
    });
  }
}

/** Adds embeddings to chunks that lack them for the configured model. Safe to repeat; stops quietly when the quota is low. */
export async function embedMissing(maxBatches = 10): Promise<number> {
  const e = await embeddingModel();
  if (!e) return 0;
  let done = 0;
  for (let b = 0; b < maxBatches; b++) {
    const rows = await db.select({ id: chunks.id, content: chunks.content }).from(chunks).where(sql`${chunks.embeddingModel} is distinct from ${e.model}`).limit(24);
    if (!rows.length) break;
    const vectors = await embedTexts(e.provider, e.model, rows.map((r) => r.content));
    await db.transaction(async (tx) => { for (let i = 0; i < rows.length; i++) await tx.execute(sql`update source_chunks set embedding = ${vectorLiteral(vectors[i])}::vector, embedding_model = ${e.model} where id = ${rows[i].id}`); });
    done += rows.length;
  }
  return done;
}

export async function deleteSource(user: CurrentUser, id: string, ip: string) {
  const { f } = await load(id);
  await assertDeletable(id);
  await db.transaction(async (tx) => {
    await tx.delete(sources).where(eq(sources.id, id));
    await tx.delete(files).where(eq(files.id, f.id));
    await audit({ actorId: user.id, action: "source.deleted", resourceType: "source", resourceId: id, ip }, tx);
  });
  await deleteStoredFiles([f.storageKey]);
}

export async function listSources() {
  return db.select({ id: sources.id, title: sources.title, sourceType: sources.sourceType, processingStatus: sources.processingStatus, processingError: sources.processingError, approvalStatus: sources.approvalStatus, academicYear: sources.academicYear, sourceVersion: sources.sourceVersion, pageMetadata: sources.pageMetadata, createdAt: sources.createdAt, subjectName: subjects.name, subjectId: subjects.id, sizeBytes: files.sizeBytes, fileName: files.originalName })
    .from(sources).innerJoin(subjects, eq(subjects.id, sources.subjectId)).innerJoin(files, eq(files.id, sources.fileId)).orderBy(desc(sources.createdAt));
}
export async function sourceDetail(id: string, page = 1) {
  const size = 10, { s, f, subject } = await load(id);
  const [list, [{ total }], [{ missing }], chapterRows, [{ n }]] = await Promise.all([
    db.select().from(pages).where(eq(pages.sourceId, id)).orderBy(asc(pages.pageNumber)).limit(size).offset((page - 1) * size),
    db.select({ total: count() }).from(pages).where(eq(pages.sourceId, id)),
    db.select({ missing: sql<number>`count(*) filter (where ${pages.extraction} = 'needs_reading')::int` }).from(pages).where(eq(pages.sourceId, id)),
    db.select({ id: chapters.id, number: chapters.chapterNumber, title: chapters.title }).from(chapters).where(and(eq(chapters.subjectId, s.subjectId), eq(chapters.gradeId, s.gradeId), sql`${chapters.sourceId} is not distinct from ${s.sourceVersion !== null ? s.id : null}::uuid`)).orderBy(asc(chapters.chapterNumber)),
    db.select({ n: count() }).from(chunks).where(eq(chunks.sourceId, id)),
  ]);
  return { source: s, file: { name: f.originalName, mime: f.mimeType, size: f.sizeBytes, id: f.id }, subject, pages: list, total, missing, chunks: n, page, pageCount: Math.max(1, Math.ceil(total / size)), chapters: chapterRows, semantic: await hasVector(pool()) };
}
/** Work left behind by a server that stopped in the middle. */
export async function resumeProcessing(limit = 3) {
  const stuck = await db.select({ id: sources.id }).from(sources).where(sql`${sources.sourceVersion} is null and (${sources.processingStatus} = 'queued' or (${sources.processingStatus} = 'processing' and coalesce(${sources.heartbeatAt}, ${sources.createdAt}) < now() - interval '15 minutes'))`).limit(limit);
  for (const { id } of stuck) { await db.update(sources).set({ processingStatus: "queued" }).where(eq(sources.id, id)); await processSource(id); }
  return stuck.length;
}
