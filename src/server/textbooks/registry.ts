/** Versions of the official textbooks: which exist, which one is approved, which one the teachers use. */
import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, inArray, max, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema, type Tx } from "../db";
import { audit } from "../audit";
import type { CurrentUser } from "../auth";
import { sha256 } from "../crypto";
import { badRequest, conflict, notFound } from "../errors";
import { storage } from "../storage";
import { getSettings } from "../services/settings";
import { SCHOOL_SUBJECTS, validYear, type SchoolSubject } from "@/domain/book-identity";
import { chunkBook, diffOutlines, outlineIssues, settleOutline, type BookIssue, type BookPage, type EarlierTopic, type OutlineChapter } from "@/domain/book-outline";
import { REVIEW_ITEMS, REVIEW_KEYS } from "@/domain/book-review";
import { compactAnswer, normalizeAnswer } from "@/domain/text";

const { curriculumSources: sources, curriculumSourceVersions: versions, textbookOutlines: outlines, curriculumChapters: chapters, curriculumTopics: topics, curriculumTopicLinks: links, sourcePages: pages, sourceChunks: chunks, subjects, files, grades, topicMastery, learningPlans, users } = schema;

export const schoolSubject = (code: string): SchoolSubject | null => (SCHOOL_SUBJECTS as readonly string[]).includes(code) ? (code as SchoolSubject) : null;
export const currentYear = async () => (await getSettings()).academicYear;

// ---------- the book in use ----------
export type ActiveBook = { sourceId: string; title: string; academicYear: string; version: number; approvedAt: Date | null; firstPage: number; lastPage: number };
/** The one textbook version that lessons of this year may quote, or null. */
export async function activeBook(subjectId: string, gradeId: string, tx: Tx = db): Promise<ActiveBook | null> {
  const [b] = await tx.select({ sourceId: sources.id, title: sql<string>`coalesce(${sources.officialTitle}, ${sources.title})`, academicYear: versions.academicYear, version: versions.version, approvedAt: sources.approvedAt,
    firstPage: sql<number>`(select coalesce(min(p.page_number), 1)::int from source_pages p where p.source_id = ${sources.id})`, lastPage: sql<number>`(select coalesce(max(p.page_number), 0)::int from source_pages p where p.source_id = ${sources.id})` })
    .from(versions).innerJoin(sources, eq(sources.id, versions.sourceId))
    .where(and(eq(versions.subjectId, subjectId), eq(versions.gradeId, gradeId), sql`${versions.academicYear} = coalesce((select value->>'academicYear' from app_settings where key = 'general'), '1405-1406')`, eq(versions.state, "active"), eq(sources.approvalStatus, "approved")));
  return b ?? null;
}

// ---------- registering a file as a version ----------
export type NewBook = {
  subjectId: string; gradeId: string; academicYear: string; title: string; body: Buffer; ownerId: string | null; originalName: string; publicationStatus: "listed" | "manual_url" | "uploaded";
  bookCode?: string | null; publisher?: string | null; edition?: string | null; officialSourceUrl?: string | null; actualDownloadUrl?: string | null; etag?: string | null; lastModified?: string | null; pageOffset?: number; offsetBasis?: "manual" | "assumed";
};
/** The stored version of this year with exactly this file, if any */
export async function sameFile(subjectId: string, gradeId: string, academicYear: string, checksum: string) {
  const [s] = await db.select({ id: sources.id, title: sources.title, version: sources.sourceVersion }).from(sources).where(and(eq(sources.subjectId, subjectId), eq(sources.gradeId, gradeId), eq(sources.academicYear, academicYear), eq(sources.checksumSha256, checksum)));
  return s ?? null;
}
/** Stores the file, reads it back and compares, then records a new version. Older versions are never touched. */
export async function registerVersion(b: NewBook): Promise<{ id: string; version: number }> {
  if (!validYear(b.academicYear)) throw badRequest("سال تحصیلی درست نیست.", "bad_year");
  const checksum = sha256(b.body), storageKey = `curriculum_source/${randomUUID()}`, now = new Date();
  await storage().put(storageKey, b.body, "application/pdf");
  if (sha256(await storage().get(storageKey)) !== checksum) { await storage().delete(storageKey).catch(() => {}); throw new Error("stored textbook does not match its checksum"); }
  try {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(7140702, hashtext(${`${b.subjectId}${b.gradeId}${b.academicYear}`}))`);
      const [{ v }] = await tx.select({ v: max(sources.sourceVersion) }).from(sources).where(and(eq(sources.subjectId, b.subjectId), eq(sources.gradeId, b.gradeId), eq(sources.academicYear, b.academicYear)));
      const version = (v ?? 0) + 1, uploaded = b.publicationStatus === "uploaded";
      const [f] = await tx.insert(files).values({ ownerId: b.ownerId, purpose: "curriculum_source", storageKey, originalName: b.originalName.replace(/[\u0000-\u001f\\/]/g, "_").slice(-150) || "book.pdf", mimeType: "application/pdf", sizeBytes: b.body.length, sha256: checksum }).returning({ id: files.id });
      const [s] = await tx.insert(sources).values({
        subjectId: b.subjectId, gradeId: b.gradeId, fileId: f.id, title: b.title, officialTitle: b.title, sourceType: "official_book", uploadedBy: b.ownerId, academicYear: b.academicYear, sourceVersion: version, checksumSha256: checksum, bookCode: b.bookCode ?? null, publisher: b.publisher || null, edition: b.edition || null,
        officialSourceUrl: b.officialSourceUrl ?? null, actualDownloadUrl: b.actualDownloadUrl ?? null, downloadedAt: uploaded ? null : now, lastCheckedAt: uploaded ? null : now, publicationStatus: b.publicationStatus, httpEtag: b.etag ?? null, httpLastModified: b.lastModified ?? null, syncStatus: "validating",
        pageMetadata: { bookTitle: b.title, publisher: b.publisher ?? "", edition: b.edition ?? "", pageOffset: b.pageOffset ?? 0, offsetBasis: b.offsetBasis ?? "assumed" },
      }).returning({ id: sources.id });
      await tx.insert(versions).values({ sourceId: s.id, subjectId: b.subjectId, gradeId: b.gradeId, academicYear: b.academicYear, version });
      return { id: s.id, version };
    });
  } catch (e) { await storage().delete(storageKey).catch(() => {}); throw e; }
}

async function loadBook(id: string, tx: Tx = db) {
  const [row] = await tx.select({ s: sources, v: versions, o: outlines, subject: subjects, grade: grades, file: { id: files.id, name: files.originalName, size: files.sizeBytes, sha256: files.sha256, key: files.storageKey } }).from(sources)
    .innerJoin(versions, eq(versions.sourceId, sources.id)).innerJoin(subjects, eq(subjects.id, sources.subjectId)).innerJoin(grades, eq(grades.id, sources.gradeId)).innerJoin(files, eq(files.id, sources.fileId)).leftJoin(outlines, eq(outlines.sourceId, sources.id)).where(eq(sources.id, id));
  if (!row) throw notFound("کتاب");
  return row;
}
export type Book = Awaited<ReturnType<typeof loadBook>>;
export const bookPages = async (sourceId: string, tx: Tx = db): Promise<BookPage[]> =>
  (await tx.select({ page: pages.pageNumber, pdfPage: pages.pdfPage, text: pages.text }).from(pages).where(eq(pages.sourceId, sourceId)).orderBy(asc(pages.pageNumber))).map((p, i) => ({ ...p, pdfPage: p.pdfPage ?? i + 1 }));

/** Earlier topics that a new outline may continue: the suggested outline and the topics of other versions of this subject. */
export async function earlierTopics(subjectId: string, gradeId: string, exceptSource: string): Promise<EarlierTopic[]> {
  return db.select({ id: topics.id, title: topics.title, description: topics.description, chapterNumber: chapters.chapterNumber, chapterTitle: chapters.title }).from(topics).innerJoin(chapters, eq(chapters.id, topics.chapterId))
    .where(and(eq(chapters.subjectId, subjectId), eq(chapters.gradeId, gradeId), eq(topics.status, "active"), sql`${chapters.sourceId} is distinct from ${exceptSource}::uuid`)).orderBy(asc(chapters.chapterNumber), asc(topics.sequence));
}

// ---------- review ----------
const pageStats = async (id: string, tx: Tx = db) => {
  const [r] = await tx.select({
    total: count(), reading: sql<number>`count(*) filter (where ${pages.extraction} = 'needs_reading' and ${pages.review} not in ('reviewed','no_text'))::int`, review: sql<number>`count(*) filter (where ${pages.review} = 'needs_review' and ${pages.extraction} <> 'needs_reading')::int`,
    ocr: sql<number>`count(*) filter (where ${pages.extraction} in ('ocr','ai'))::int`, text: sql<number>`count(*) filter (where ${pages.extraction} = 'text')::int`, blank: sql<number>`count(*) filter (where ${pages.review} = 'no_text')::int`, first: sql<number | null>`min(${pages.pageNumber})::int`, last: sql<number | null>`max(${pages.pageNumber})::int`,
  }).from(pages).where(eq(pages.sourceId, id));
  return r;
};
export async function bookDetail(id: string) {
  const b = await loadBook(id), [stats, [{ n: chunkCount }], open, others, earlier] = await Promise.all([
    pageStats(id), db.select({ n: count() }).from(chunks).where(eq(chunks.sourceId, id)),
    db.select({ page: pages.pageNumber, pdfPage: pages.pdfPage, extraction: pages.extraction, issues: pages.issues, confidence: pages.confidence, error: pages.ocrError }).from(pages).where(and(eq(pages.sourceId, id), sql`(${pages.review} = 'needs_review' or (${pages.extraction} = 'needs_reading' and ${pages.review} not in ('reviewed','no_text')))`)).orderBy(asc(pages.pageNumber)).limit(400),
    listVersions(b.s.subjectId, b.s.gradeId), earlierTopics(b.s.subjectId, b.s.gradeId, id),
  ]);
  const { key: _k, ...file } = b.file;
  return { source: b.s, version: b.v, outline: b.o, subject: b.subject, grade: b.grade, file, stats, chunks: chunkCount, openPages: open, others: others.filter((o) => o.id !== id), earlier };
}
export type BookDetail = Awaited<ReturnType<typeof bookDetail>>;

const sectionSchema = z.object({ title: z.string().trim().min(2, "عنوان بخش را بنویسید.").max(160), pageStart: z.number().int().min(1).max(2000), previousTopicIds: z.array(z.uuid()).max(30).default([]) });
export const outlineSchema = z.object({ chapters: z.array(z.object({ number: z.number().int().min(0).max(60), title: z.string().trim().min(2, "عنوان فصل را بنویسید.").max(160), pageStart: z.number().int().min(1).max(2000), pageEnd: z.number().int().min(1).max(2000), sections: z.array(sectionSchema).min(1, "هر فصل دست‌کم یک بخش می‌خواهد.").max(60) })).min(1, "دست‌کم یک فصل لازم است.").max(60) });
const locked = (b: Book) => { if (b.s.approvalStatus === "approved") throw conflict("این کتاب تأیید شده است. برای ویرایش اول آن را از تأیید خارج کنید.", "approved_locked"); };
export const contentsText = (list: BookPage[], pdfPages: number[]) => list.filter((p) => pdfPages.includes(p.pdfPage)).map((p) => p.text).join("\n");
/** Issues that come from reading the file (year, grade, subject) stay; those about chapters are worked out again. */
const FILE_ISSUES = new Set(["wrong_year", "year_not_shown", "wrong_grade", "grade_not_shown", "wrong_subject", "subject_not_shown", "page_numbers_assumed", "page_numbers_differ", "few_pages", "same_file_other_year", "generic_type", "not_student_book", "code_differs"]);
export async function refreshIssues(id: string, chaptersNow: OutlineChapter[], keep: BookIssue[], tx: Tx = db) {
  const list = await bookPages(id, tx), [o] = await tx.select({ toc: outlines.tocPdfPages }).from(outlines).where(eq(outlines.sourceId, id));
  return [...keep.filter((i) => FILE_ISSUES.has(i.code)), ...outlineIssues(chaptersNow, list.length ? list : [{ page: 1 }], contentsText(list, o?.toc ?? []))];
}
export async function saveOutline(user: CurrentUser, id: string, input: z.output<typeof outlineSchema>, ip: string) {
  const b = await loadBook(id);
  locked(b);
  if (!b.o) throw conflict("پردازش این کتاب هنوز تمام نشده است.");
  const old = b.o.chapters, list = await bookPages(id), known = new Set((await earlierTopics(b.s.subjectId, b.s.gradeId, id)).map((t) => t.id));
  if (input.chapters.some((c) => c.sections.some((s) => s.previousTopicIds.some((t) => !known.has(t))))) throw badRequest("یکی از مبحث‌های پیوندخورده پیدا نشد.", "bad_link");
  const next = settleOutline(input.chapters.map((c) => {
    const was = old.find((o) => o.number === c.number), same = !!was && was.title === c.title && was.pageStart === c.pageStart;
    return { ...c, origin: same ? was.origin : "manual" as const, confirmed: false, sections: c.sections.map((s) => { const ws = was?.sections.find((x) => x.title === s.title && x.pageStart === s.pageStart); return { ...s, pageEnd: s.pageStart, origin: ws?.origin ?? "manual" as const, confirmed: false }; }) };
  }), list);
  await db.transaction(async (tx) => {
    await tx.update(outlines).set({ chapters: next, issues: await refreshIssues(id, next, b.o!.issues, tx), edited: true, status: "extracted", verifiedAt: null, verifiedBy: null }).where(eq(outlines.sourceId, id));
    await audit({ actorId: user.id, action: "book.outline_edited", resourceType: "source", resourceId: id, metadata: { chapters: next.length }, ip }, tx);
  });
}
export const bookMetaSchema = z.object({ title: z.string().trim().min(2).max(200).optional(), bookCode: z.string().trim().max(40).nullable().optional(), publisher: z.string().trim().max(200).nullable().optional(), edition: z.string().trim().max(120).nullable().optional(), firstPageNumber: z.number().int().min(-60).max(2000).optional() });
/** Moves all printed numbers together; the position in the file stays. */
export async function setOffset(tx: Tx, id: string, offset: number) {
  // Two steps, so that no two pages share a number in between.
  await tx.execute(sql`update source_pages set page_number = pdf_page + 1000000 where source_id = ${id} and pdf_page is not null`);
  await tx.execute(sql`update source_pages set page_number = pdf_page + ${offset}::int where source_id = ${id} and pdf_page is not null`);
}
export async function saveBookMeta(user: CurrentUser, id: string, input: z.output<typeof bookMetaSchema>, ip: string) {
  const b = await loadBook(id);
  locked(b);
  await db.transaction(async (tx) => {
    const { firstPageNumber, title, ...rest } = input, set: Partial<typeof sources.$inferInsert> = { ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined).map(([k, v]) => [k, v || null])), ...(title ? { title, officialTitle: title } : {}) };
    if (firstPageNumber !== undefined) {
      await setOffset(tx, id, firstPageNumber - 1);
      set.pageMetadata = { ...b.s.pageMetadata, pageOffset: firstPageNumber - 1, offsetBasis: "manual" };
    }
    if (Object.keys(set).length) await tx.update(sources).set(set).where(eq(sources.id, id));
    if (firstPageNumber !== undefined && b.o) {
      const next = settleOutline(b.o.chapters, await bookPages(id, tx));
      await tx.update(outlines).set({ chapters: next, status: "extracted", issues: await refreshIssues(id, next, b.o.issues.filter((i) => !i.code.startsWith("page_numbers")), tx) }).where(eq(outlines.sourceId, id));
    }
    await audit({ actorId: user.id, action: "book.meta_edited", resourceType: "source", resourceId: id, metadata: { fields: Object.keys(input) }, ip }, tx);
  });
}
/** A person has looked at these pages: either the text is right, or there is nothing on the page to read. */
export const pageReviewSchema = z.object({ pages: z.array(z.number().int()).min(1).max(100), result: z.enum(["reviewed", "no_text"]) });
export async function reviewPages(user: CurrentUser, id: string, input: z.output<typeof pageReviewSchema>, ip: string) {
  locked(await loadBook(id));
  const done = await db.update(pages).set({ review: input.result }).where(and(eq(pages.sourceId, id), inArray(pages.pageNumber, input.pages), input.result === "reviewed" ? sql`length(${pages.text}) > 0` : undefined)).returning({ n: pages.pageNumber });
  if (!done.length) throw badRequest("این صفحه‌ها متن ندارند. اول متن را بنویسید، یا «بدون متن» را بزنید.", "no_text");
  await audit({ actorId: user.id, action: `book.pages_${input.result}`, resourceType: "source", resourceId: id, metadata: { pages: done.map((d) => d.n) }, ip });
  return { count: done.length };
}

export type Obstacle = { code: string; message: string };
/** Everything that still stands between this version and its approval */
export async function approvalObstacles(id: string, checklist: Partial<Record<string, boolean>>): Promise<Obstacle[]> {
  const b = await loadBook(id), st = await pageStats(id), out: Obstacle[] = [];
  if (b.s.processingStatus !== "ready_for_review" && b.s.processingStatus !== "indexed") out.push({ code: "not_ready", message: "پردازش کتاب هنوز تمام نشده است." });
  if (b.file.sha256 !== b.s.checksumSha256) out.push({ code: "checksum", message: "اثر انگشت فایل با ثبت‌شده یکی نیست." });
  if (st.reading) out.push({ code: "pages_unread", message: `${st.reading} صفحه هنوز خوانده نشده است.` });
  if (st.review) out.push({ code: "pages_unreviewed", message: `${st.review} صفحه به بازبینی نیاز دارد.` });
  for (const i of b.o?.issues ?? []) if (i.level === "block") out.push({ code: i.code, message: i.message });
  if (!b.o) out.push({ code: "no_outline", message: "ساختار فصل‌ها ساخته نشده است." });
  for (const k of REVIEW_KEYS) if (!checklist[k]) out.push({ code: `check_${k}`, message: `تأیید نشده: ${REVIEW_ITEMS[k]}` });
  return out;
}

const PREFIX: Record<string, string> = { math: "m", arabic: "a", english: "e" };
/** Writes the verified outline as chapters and topics of this version. Topics that a student has used keep their identity; a section that is gone is switched off, never deleted. */
async function writeOutline(tx: Tx, b: Book, list: OutlineChapter[]) {
  const had = await tx.select({ c: chapters, t: topics }).from(chapters).leftJoin(topics, eq(topics.chapterId, chapters.id)).where(eq(chapters.sourceId, b.s.id));
  const base = `${PREFIX[b.subject.code] ?? b.subject.code}${b.s.academicYear!.slice(2, 4)}v${b.s.sourceVersion}`, used = new Set(had.flatMap((h) => (h.t ? [h.t.code] : []))), keep = new Set<string>(), ids = new Map<string, { chapterId: string; topicIds: string[] }>();
  for (const c of list) {
    const old = had.find((h) => h.c.chapterNumber === c.number)?.c;
    const values = { title: c.title, outlineVerified: true, pageStart: c.pageStart, pageEnd: c.pageEnd };
    const chapterId = old ? (await tx.update(chapters).set(values).where(eq(chapters.id, old.id)), old.id) : (await tx.insert(chapters).values({ ...values, subjectId: b.s.subjectId, gradeId: b.s.gradeId, chapterNumber: c.number, sourceId: b.s.id }).returning({ id: chapters.id }))[0].id;
    const topicIds: string[] = [];
    for (const [i, s] of c.sections.entries()) {
      const same = had.find((h) => h.c.chapterNumber === c.number && h.t && !keep.has(h.t.id) && compactAnswer(h.t.title) === compactAnswer(s.title))?.t;
      const v = { title: s.title, sequence: i + 1, status: "active" as const, pageStart: s.pageStart, pageEnd: s.pageEnd, chapterId };
      let topicId: string;
      if (same) { await tx.update(topics).set(v).where(eq(topics.id, same.id)); topicId = same.id; }
      else { let n = i + 1; while (used.has(`${base}-${c.number}-${n}`)) n++; const code = `${base}-${c.number}-${n}`; used.add(code); [{ id: topicId }] = await tx.insert(topics).values({ ...v, code }).returning({ id: topics.id }); }
      keep.add(topicId); topicIds.push(topicId);
      await tx.delete(links).where(eq(links.topicId, topicId));
      if (s.previousTopicIds.length) await tx.insert(links).values(s.previousTopicIds.map((previousTopicId) => ({ topicId, previousTopicId }))).onConflictDoNothing();
    }
    ids.set(String(c.number), { chapterId, topicIds });
  }
  const gone = had.flatMap((h) => (h.t && !keep.has(h.t.id) ? [h.t.id] : []));
  if (gone.length) await tx.update(topics).set({ status: "disabled" }).where(inArray(topics.id, gone));
  return ids;
}
export const approveSchema = z.object({ checklist: z.object(Object.fromEntries(REVIEW_KEYS.map((k) => [k, z.boolean().default(false)])) as Record<(typeof REVIEW_KEYS)[number], z.ZodDefault<z.ZodBoolean>>) });
/** Stage B. Builds the chapters and the search index of this version. Students see nothing of it until it is activated. */
export async function approveBook(user: CurrentUser, id: string, input: z.output<typeof approveSchema>, ip: string) {
  const obstacles = await approvalObstacles(id, input.checklist);
  if (obstacles.length) throw conflict(`هنوز نمی‌شود تأیید کرد: ${obstacles.slice(0, 3).map((o) => o.message).join(" ")}`, "not_ready_for_approval");
  await db.transaction(async (tx) => {
    const b = await loadBook(id, tx), list = b.o!.chapters, ids = await writeOutline(tx, b, list);
    const passages = chunkBook(await bookPages(id, tx), list);
    if (!passages.length) throw badRequest("متنی برای آموزش پیدا نشد.", "no_text");
    await tx.delete(chunks).where(eq(chunks.sourceId, id));
    for (let i = 0; i < passages.length; i += 100)
      await tx.insert(chunks).values(passages.slice(i, i + 100).map((p, j) => { const at = ids.get(String(p.chapter))!; return { sourceId: id, subjectId: b.s.subjectId, chapterId: at.chapterId, topicId: at.topicIds[p.section], pageStart: p.pageStart, pageEnd: p.pageEnd, chunkIndex: i + j, content: p.content, kind: p.kind, contentNorm: normalizeAnswer(p.content) }; }));
    for (const c of list) for (const [i, s] of c.sections.entries()) { const at = ids.get(String(c.number))!; await tx.update(pages).set({ chapterId: at.chapterId, topicId: at.topicIds[i] }).where(and(eq(pages.sourceId, id), sql`${pages.pageNumber} between ${s.pageStart} and ${s.pageEnd}`)); }
    const now = new Date();
    await tx.update(outlines).set({ status: "verified", verifiedBy: user.id, verifiedAt: now }).where(eq(outlines.sourceId, id));
    await tx.update(sources).set({ approvalStatus: "approved", processingStatus: "indexed", syncStatus: "approved", approvedBy: user.id, approvedAt: now, reviewChecklist: input.checklist }).where(eq(sources.id, id));
    await tx.update(versions).set({ state: "approved" }).where(eq(versions.sourceId, id));
    await tx.update(schema.curriculumSyncJobs).set({ status: "approved", finishedAt: now }).where(and(eq(schema.curriculumSyncJobs.sourceId, id), eq(schema.curriculumSyncJobs.status, "awaiting_review")));
    await audit({ actorId: user.id, action: "book.approved", resourceType: "source", resourceId: id, metadata: { chunks: passages.length, chapters: list.length, year: b.s.academicYear, version: b.s.sourceVersion }, ip }, tx);
  });
}
/** Takes a version back, for correction or for good. An active one stops being used at once. */
export async function withdrawBook(user: CurrentUser, id: string, decision: "pending" | "rejected", ip: string) {
  await db.transaction(async (tx) => {
    const b = await loadBook(id, tx), now = new Date();
    await tx.delete(chunks).where(eq(chunks.sourceId, id));
    await tx.update(sources).set({ approvalStatus: decision, processingStatus: b.s.processingStatus === "indexed" ? "ready_for_review" : b.s.processingStatus, syncStatus: "awaiting_review", approvedBy: null, approvedAt: null, reviewChecklist: {} }).where(eq(sources.id, id));
    await tx.update(outlines).set({ status: "extracted", verifiedAt: null, verifiedBy: null }).where(eq(outlines.sourceId, id));
    await tx.update(versions).set({ state: decision === "rejected" ? "rejected" : "candidate", ...(b.v.state === "active" ? { deactivatedAt: now } : {}) }).where(eq(versions.sourceId, id));
    if (b.v.state === "active") await afterSwitch(tx, b.s.subjectId, b.s.gradeId, null);
    await audit({ actorId: user.id, action: decision === "rejected" ? "book.rejected" : "book.withdrawn", resourceType: "source", resourceId: id, metadata: { wasActive: b.v.state === "active" }, ip }, tx);
  });
}
/** Makes an approved version the one that the teachers use. The version before it becomes history and can be chosen again. */
export async function activateBook(user: CurrentUser, id: string, ip: string) {
  await db.transaction(async (tx) => {
    const b = await loadBook(id, tx);
    await tx.execute(sql`select pg_advisory_xact_lock(7140703, hashtext(${`${b.s.subjectId}${b.s.gradeId}${b.v.academicYear}`}))`);
    if (b.s.approvalStatus !== "approved" || b.o?.status !== "verified") throw conflict("فقط نسخه‌ای که بررسی و تأیید شده فعال می‌شود.", "not_approved");
    if (b.v.state === "active") return;
    const now = new Date(), [before] = await tx.update(versions).set({ state: "historical", deactivatedAt: now }).where(and(eq(versions.subjectId, b.s.subjectId), eq(versions.gradeId, b.s.gradeId), eq(versions.academicYear, b.v.academicYear), eq(versions.state, "active"))).returning({ id: versions.sourceId });
    await tx.update(versions).set({ state: "active", activatedAt: now, activatedBy: user.id, deactivatedAt: null }).where(eq(versions.sourceId, id));
    // A teacher that was limited to certain sources keeps its textbook when the edition changes.
    if (before) await tx.execute(sql`insert into ai_agent_sources (agent_id, source_id) select agent_id, ${id}::uuid from ai_agent_sources where source_id = ${before.id} on conflict do nothing`);
    await afterSwitch(tx, b.s.subjectId, b.s.gradeId, id);
    await audit({ actorId: user.id, action: "book.activated", resourceType: "source", resourceId: id, metadata: { year: b.v.academicYear, version: b.v.version, replaced: before?.id ?? null }, ip }, tx);
  });
}
/**
 * Progress follows the student into the new outline: a section that continues
 * an earlier topic starts with what was reached there. The earlier rows stay.
 * Weekly plans are made again, because they name topics.
 */
async function afterSwitch(tx: Tx, subjectId: string, gradeId: string, sourceId: string | null) {
  await tx.execute(sql`
    insert into ${topicMastery} (student_id, topic_id, mastery_score, attempts, taught_at, last_assessed_at, review_stage, next_review_at)
    select distinct on (m.student_id, p.to_id) m.student_id, p.to_id, m.mastery_score, m.attempts, m.taught_at, m.last_assessed_at, m.review_stage, m.next_review_at
    from (select l.topic_id as to_id, l.previous_topic_id as from_id from ${links} l union select l.previous_topic_id, l.topic_id from ${links} l) p
    join ${topics} t on t.id = p.to_id and t.status = 'active' join ${chapters} c on c.id = t.chapter_id and c.subject_id = ${subjectId} and c.grade_id = ${gradeId} and c.source_id is not distinct from ${sourceId}::uuid
    join ${topicMastery} m on m.topic_id = p.from_id
    order by m.student_id, p.to_id, greatest(m.last_assessed_at, m.taught_at) desc nulls last
    on conflict (student_id, topic_id) do update set mastery_score = excluded.mastery_score, attempts = excluded.attempts, taught_at = excluded.taught_at, last_assessed_at = excluded.last_assessed_at, review_stage = excluded.review_stage, next_review_at = excluded.next_review_at
      where greatest(excluded.last_assessed_at, excluded.taught_at) > coalesce(greatest(${topicMastery}.last_assessed_at, ${topicMastery}.taught_at), '-infinity')`);
  await tx.update(learningPlans).set({ status: "replaced" }).where(and(eq(learningPlans.subjectId, subjectId), eq(learningPlans.status, "active")));
}

// ---------- lists for the admin page ----------
export const listVersions = (subjectId: string, gradeId: string) =>
  db.select({ id: sources.id, title: sources.title, academicYear: versions.academicYear, version: versions.version, state: versions.state, edition: sources.edition, bookCode: sources.bookCode, publicationStatus: sources.publicationStatus, createdAt: sources.createdAt, activatedAt: versions.activatedAt, deactivatedAt: versions.deactivatedAt, approvedAt: sources.approvedAt, approvedBy: users.fullName, checksum: sources.checksumSha256, pageCount: sql<number | null>`(${sources.pageMetadata}->>'pageCount')::int` })
    .from(versions).innerJoin(sources, eq(sources.id, versions.sourceId)).leftJoin(users, eq(users.id, sources.approvedBy)).where(and(eq(versions.subjectId, subjectId), eq(versions.gradeId, gradeId))).orderBy(desc(versions.academicYear), desc(versions.version));

export async function compareBooks(a: string, b: string) {
  const [x, y] = await Promise.all([loadBook(a), loadBook(b)]);
  if (x.s.subjectId !== y.s.subjectId || x.s.gradeId !== y.s.gradeId) throw badRequest("دو نسخه باید از یک درس و پایه باشند.");
  const [px, py] = await Promise.all([bookPages(a), bookPages(b)]), text = new Map(py.map((p) => [p.page, compactAnswer(p.text)]));
  const changed = px.filter((p) => text.has(p.page) && text.get(p.page) !== compactAnswer(p.text)).map((p) => p.page);
  const info = (k: Book, n: number) => ({ id: k.s.id, title: k.s.title, academicYear: k.v.academicYear, version: k.v.version, edition: k.s.edition, bookCode: k.s.bookCode, checksum: k.s.checksumSha256, pages: n });
  return { before: info(x, px.length), after: info(y, py.length), sameFile: x.s.checksumSha256 === y.s.checksumSha256, chapters: diffOutlines(x.o?.chapters ?? [], y.o?.chapters ?? []), changedPages: changed.slice(0, 300), changedCount: changed.length };
}
/** A version that was ever used stays: lessons, answers and reports refer to it. */
export async function assertDeletable(id: string) {
  const [v] = await db.select().from(versions).where(eq(versions.sourceId, id));
  if (!v) return;
  if (v.activatedAt) throw conflict("این نسخه قبلاً در کلاس‌ها استفاده شده است و برای سابقه نگه داشته می‌شود. می‌توانید آن را رد کنید.", "book_in_history");
  const own = await db.select({ id: topics.id, chapterId: chapters.id }).from(chapters).leftJoin(topics, eq(topics.chapterId, chapters.id)).where(eq(chapters.sourceId, id));
  if (!own.length) return;
  await db.transaction(async (tx) => { const t = own.flatMap((o) => (o.id ? [o.id] : [])); if (t.length) await tx.delete(topics).where(inArray(topics.id, t)); await tx.delete(chapters).where(eq(chapters.sourceId, id)); });
}
