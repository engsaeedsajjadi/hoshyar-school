/** File → pages → readable text → chapters. Every step can be repeated, and goes on from where a stopped server left it. */
import { and, asc, count, eq, gte, lt, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { sha256 } from "../crypto";
import { extractPdfText, hasTesseract, ocrPage, pdfPageCount, renderPdfPage } from "../documents";
import { AppError } from "../errors";
import { storage } from "../storage";
import { AgentUnavailable, agentForSubject, loadAgent } from "../ai/agents";
import { readPageImage } from "../ai/json-tasks";
import { sniff } from "../services/files";
import { getSettings } from "../services/settings";
import { buildOutline, identityIssues, outlineIssues, readToc, settleOutline, suggestLinks, type BookIssue, type BookPage } from "@/domain/book-outline";
import { cleanBookText, detectPageOffset, textQuality, type BookLang } from "@/domain/book-text";
import { editionIn } from "@/domain/book-identity";
import { contentsText, earlierTopics, refreshIssues, schoolSubject, setOffset } from "./registry";

const { curriculumSources: sources, sourcePages: pages, files, subjects, grades, textbookOutlines: outlines, aiAgentUsage: usage } = schema;
/** Told to the admin page while work goes on; also proves that this server is still alive. */
export type Beat = (progress?: { done?: number; total?: number; note?: string }) => Promise<void>;
/** A final problem of the file itself */
export class BookError extends Error { constructor(public code: string, message: string, public detail: Record<string, unknown> = {}) { super(message); } }

async function load(id: string) {
  const [r] = await db.select({ s: sources, key: files.storageKey, sha: files.sha256, subject: subjects.code, grade: grades.number }).from(sources).innerJoin(files, eq(files.id, sources.fileId)).innerJoin(subjects, eq(subjects.id, sources.subjectId)).innerJoin(grades, eq(grades.id, sources.gradeId)).where(eq(sources.id, id));
  if (!r) throw new BookError("source_gone", "این منبع پاک شده است.");
  return r;
}
const langOf = (code: string): BookLang => (code === "english" ? "en" : code === "arabic" ? "ar" : "fa");

/** Reads the stored file back and checks it again: only this makes a download count as done. */
export async function validateBook(id: string) {
  const b = await load(id);
  let body: Buffer;
  try { body = await storage().get(b.key); } catch { throw new BookError("file_missing", "فایل کتاب در فضای ذخیره‌سازی پیدا نشد."); }
  if (sha256(body) !== b.sha) throw new BookError("checksum_mismatch", "فایل ذخیره‌شده با اثر انگشت ثبت‌شده یکی نیست.");
  if (sniff(body) !== "pdf") throw new BookError("not_pdf", "فایل ذخیره‌شده PDF نیست.");
  let n: number;
  try { n = await pdfPageCount(body); } catch (e) { throw new BookError("bad_pdf", e instanceof AppError ? e.message : "این PDF باز نمی‌شود."); }
  if (n > 600) throw new BookError("too_many_pages", "این فایل بیش از ۶۰۰ صفحه دارد.");
  await db.update(sources).set({ pageMetadata: { ...b.s.pageMetadata, pageCount: n } }).where(eq(sources.id, id));
  return { pages: n, bytes: body.length, sha256: b.sha };
}

/** Takes the text layer page by page. A page whose text is missing or damaged is marked for reading from its picture. */
export async function extractBook(id: string, beat: Beat) {
  const [{ n }] = await db.select({ n: count() }).from(pages).where(eq(pages.sourceId, id));
  if (n) return { pages: n, resumed: true };
  const b = await load(id), lang = langOf(b.subject), offset = b.s.pageMetadata.pageOffset ?? 0;
  await db.update(sources).set({ processingStatus: "processing", processingError: null, heartbeatAt: new Date() }).where(eq(sources.id, id));
  const timer = setInterval(() => void beat().catch(() => {}), 20_000);
  let list;
  try { list = await extractPdfText(await storage().get(b.key)); } catch (e) { throw e instanceof AppError ? new BookError(e.code, e.message) : e; } finally { clearInterval(timer); }
  if (!list.length) throw new BookError("empty_file", "این فایل صفحه‌ای ندارد.");
  const rows = list.map((p) => { const q = textQuality(p.text, lang); return { sourceId: id, pdfPage: p.page, pageNumber: p.page + offset, text: q.ok ? p.text : "", extraction: q.ok ? "text" : "needs_reading", review: q.ok ? "ok" : "needs_review", issues: q.reason ? [q.reason] : [] }; });
  await db.transaction(async (tx) => { for (let i = 0; i < rows.length; i += 200) await tx.insert(pages).values(rows.slice(i, i + 200)); });
  return { pages: rows.length, withoutText: rows.filter((r) => r.extraction !== "text").length, resumed: false };
}

export type OcrResult = { state: "done" | "more" | "unavailable" } | { state: "wait"; until: Date; why: "quota" | "daily_pages" };
const nextUtcDay = () => new Date(new Date(Date.now() + 86_400_000).toISOString().slice(0, 10) + "T00:05:00Z");
const SURE = 80;
/**
 * Reads pages that have no usable text. The Docker image has a local reader
 * and uses it. A serverless host has none, so there the cloud model reads
 * them, as background work inside the free daily allowance: a few at a time,
 * at most so many a day, and never from the share that is kept for lessons.
 */
export async function ocrBook(id: string, deadline: number, beat: Beat): Promise<OcrResult> {
  const b = await load(id), local = await hasTesseract(), waiting = and(eq(pages.sourceId, id), eq(pages.extraction, "needs_reading"), lt(pages.ocrAttempts, 3), sql`${pages.review} not in ('reviewed','no_text')`);
  const left = async () => (await db.select({ n: count() }).from(pages).where(waiting))[0].n;
  let todo = await left();
  if (!todo) return { state: "done" };
  let agent: Awaited<ReturnType<typeof loadAgent>> | null = null;
  if (!local) {
    const ref = await agentForSubject(b.s.subjectId, b.s.gradeId);
    try { agent = ref ? await loadAgent(ref.id, { allowDisabled: true }) : null; } catch (e) { if (!(e instanceof AgentUnavailable)) throw e; }
    if (!agent) return { state: "unavailable" };
  }
  const body = await storage().get(b.key), lang = b.subject === "english" ? "eng" : b.subject === "arabic" ? "ara" : "fas", total = todo, limit = (await getSettings()).cloudOcrPagesPerDay;
  while (todo) {
    if (Date.now() > deadline) return { state: "more" };
    let size = local ? 3 : 2;
    if (!local && limit !== null) {
      const [{ n }] = await db.select({ n: count() }).from(usage).where(and(eq(usage.purpose, "page_reading"), eq(usage.requestStatus, "ok"), gte(usage.createdAt, new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z"))));
      if (n >= limit) return { state: "wait", until: nextUtcDay(), why: "daily_pages" };
      size = Math.min(size, limit - n);
    }
    const batch = await db.select().from(pages).where(waiting).orderBy(asc(pages.ocrAttempts), asc(pages.pdfPage)).limit(size);
    const results = await Promise.allSettled(batch.map(async (p) => {
      const image = await renderPdfPage(body, p.pdfPage!);
      const r = local ? await ocrPage(image, lang) : { text: cleanBookText(await readPageImage({ agent: agent!, subjectId: b.s.subjectId }, { mime: "image/jpeg", base64: image.toString("base64") })), confidence: null };
      const q = textQuality(r.text, langOf(b.subject)), issues = [...p.issues.filter((i) => i !== "empty"), ...(q.ok ? [] : [q.reason === "empty" ? "little_text" : q.reason!]), ...(r.confidence !== null && r.confidence < SURE ? ["low_confidence"] : [])];
      // The cloud model reports no confidence, so a person looks at each of its pages.
      await db.update(pages).set({ text: r.text, extraction: local ? "ocr" : "ai", confidence: r.confidence, ocrAttempts: p.ocrAttempts + 1, ocrError: null, issues: [...new Set(issues)], review: local && q.ok && r.confidence! >= SURE ? "ok" : "needs_review" }).where(eq(pages.id, p.id));
    }));
    for (const [i, r] of results.entries()) {
      if (r.status === "fulfilled") continue;
      const e = r.reason as Error;
      if (e instanceof AppError && e.code === "quota_exhausted") return { state: "wait", until: nextUtcDay(), why: "quota" };
      if (e instanceof AppError && e.code === "no_images") return { state: "unavailable" };
      await db.update(pages).set({ ocrAttempts: batch[i].ocrAttempts + 1, ocrError: (e instanceof AppError ? e.message : "خواندن تصویر صفحه ناموفق بود.").slice(0, 300) }).where(eq(pages.id, batch[i].id));
    }
    todo = await left();
    await beat({ done: total - todo, total, note: local ? "ocr_local" : "ocr_cloud" });
  }
  return { state: "done" };
}

/** Page numbers, contents page, chapters, and the list of things a person should look at. */
export async function indexBook(id: string) {
  const b = await load(id), layout = new Map((await extractPdfText(await storage().get(b.key))).map((p) => [p.page, p.lines ?? []]));
  const rows = await db.select().from(pages).where(eq(pages.sourceId, id)).orderBy(asc(pages.pdfPage)), found = detectPageOffset(rows.map((r) => ({ page: r.pdfPage!, text: r.text })));
  const meta = b.s.pageMetadata, issues: BookIssue[] = [], basis = meta.offsetBasis === "manual" ? "manual" as const : found.confident ? "detected" as const : "assumed" as const, offset = basis === "detected" ? found.offset : meta.pageOffset ?? 0;
  if (basis === "assumed") issues.push({ level: "warn", code: "page_numbers_assumed", message: "شماره چاپی صفحه‌ها در متن پیدا نشد. شماره صفحه اول فایل را از روی کتاب وارد کنید." });
  const differ = basis === "manual" && found.confident && found.offset !== offset ? found.votes : 0;
  if (differ) issues.push({ level: "warn", code: "page_numbers_differ", message: `شماره‌ای که وارد شده با شماره چاپی ${differ} صفحه یکی نیست.` });
  if (basis === "detected" && found.disagree.length) issues.push({ level: "warn", code: "page_numbers_differ", message: `شماره چاپی ${found.disagree.length} صفحه با بقیه جور نیست.`, pages: found.disagree.map((p) => p + offset).slice(0, 40) });
  const list: BookPage[] = rows.map((r) => ({ page: r.pdfPage! + offset, pdfPage: r.pdfPage!, text: r.text, lines: r.extraction === "text" ? layout.get(r.pdfPage!) : undefined }));
  const last = Math.max(...list.map((p) => p.page)), toc = readToc(list, last), who = identityIssues(list, { academicYear: b.s.academicYear!, grade: b.grade, subject: schoolSubject(b.subject) });
  issues.push(...who.issues);
  const { code, title: printed } = who.evidence, edition = editionIn(list.slice(0, 6).map((p) => p.text.split("\n").filter((l) => /نوبت چاپ|سال انتشار|^چاپ\s/.test(l)).join("\n")).join("\n"));
  if (code && b.s.bookCode && b.s.bookCode !== code) issues.push({ level: "warn", code: "code_differs", message: `کد نوشته‌شده در شناسنامه کتاب ${code} است، نه ${b.s.bookCode}.` });
  if (rows.length < 30) issues.push({ level: "warn", code: "few_pages", message: `این فایل فقط ${rows.length} صفحه دارد. مطمئن شوید همه کتاب است.` });
  const [other] = await db.select({ year: sources.academicYear }).from(sources).where(and(eq(sources.subjectId, b.s.subjectId), eq(sources.checksumSha256, b.s.checksumSha256!), sql`${sources.academicYear} <> ${b.s.academicYear}`)).limit(1);
  if (other) issues.push({ level: "warn", code: "same_file_other_year", message: `همین فایل برای سال ${other.year} هم ثبت شده است.` });
  const [had] = await db.select().from(outlines).where(eq(outlines.sourceId, id));
  // What a person corrected is not thrown away when the file is read again.
  const chapters = had?.edited ? settleOutline(had.chapters, list) : suggestLinks(buildOutline(list, toc.entries), await earlierTopics(b.s.subjectId, b.s.gradeId, id));
  issues.push(...outlineIssues(chapters, list, contentsText(list, toc.pdfPages)));
  await db.transaction(async (tx) => {
    await setOffset(tx, id, offset);
    const values = { toc: toc.entries, tocPdfPages: toc.pdfPages, chapters, issues, status: "extracted" as const };
    await tx.insert(outlines).values({ sourceId: id, ...values }).onConflictDoUpdate({ target: outlines.sourceId, set: { ...values, updatedAt: new Date() } });
    await tx.update(sources).set({ processingStatus: "ready_for_review", processingError: null, bookCode: b.s.bookCode ?? code, edition: b.s.edition ?? edition, pageMetadata: { ...meta, ...(printed ? { printedTitle: printed } : {}), pageCount: rows.length, pageOffset: offset, offsetBasis: basis } }).where(eq(sources.id, id));
  });
  return { chapters: chapters.length, sections: chapters.reduce((s, c) => s + c.sections.length, 0), tocEntries: toc.entries.length, offset, basis, issues: issues.length, evidence: who.evidence };
}
/** After a page was typed or read again, the outline is checked against the new text. */
export async function recheckOutline(id: string) {
  const [o] = await db.select().from(outlines).where(eq(outlines.sourceId, id));
  if (!o || o.status === "verified") return;
  const list = (await db.select({ page: pages.pageNumber, pdfPage: pages.pdfPage, text: pages.text }).from(pages).where(eq(pages.sourceId, id))).map((p) => ({ ...p, pdfPage: p.pdfPage ?? p.page }));
  const chapters = settleOutline(o.chapters, list);
  await db.update(outlines).set({ chapters, issues: await refreshIssues(id, chapters, o.issues) }).where(eq(outlines.sourceId, id));
}
