/**
 * Durable synchronisation. A job is a row; its status says which stage comes
 * next. Any server takes a due job, holds it with a lease that it renews, and
 * works for a limited time. If the server stops, the lease runs out and another
 * run goes on with the same stage.
 */
import { randomUUID } from "node:crypto";
import { and, desc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { audit } from "../audit";
import type { CurrentUser } from "../auth";
import { sha256 } from "../crypto";
import { badRequest, conflict, isUniqueViolation, notFound } from "../errors";
import { MAX_SOURCE_BYTES } from "../services/files";
import { getSettings } from "../services/settings";
import { SCHOOL_SUBJECTS, validYear } from "@/domain/book-identity";
import { OfficialTextbookSourceAdapter, wholeBook } from "./catalog";
import { checkAddress, downloadBook, OFFICIAL_HOSTS, OfficialFetchError, type OfficialRequest } from "./official-http";
import { BookError, extractBook, indexBook, ocrBook, validateBook, type Beat } from "./pipeline";
import { registerVersion, sameFile } from "./registry";

const { curriculumSyncJobs: jobs, curriculumSyncLogs: logs, textbookCatalog: catalog, officialDownloadHosts: hosts, curriculumSources: sources, subjects, grades, files, appSettings, sourcePages } = schema;
export type Job = typeof jobs.$inferSelect;
export type JobStatus = Job["status"];
export const OPEN: JobStatus[] = ["pending", "discovering", "downloading", "validating", "extracting", "indexing"];
const LEASE = "4 minutes", MAX_TRIES = 6;
/** 1 minute, 5 minutes, half an hour, 2 hours, 12 hours */
const RETRY_MS = [60_000, 300_000, 1_800_000, 7_200_000, 43_200_000];

class LostLease extends Error {}
type Next = { to: JobStatus; set?: Partial<typeof jobs.$inferInsert> } | { wait: Date; note: string; message: string } | "again";

const log = (job: Pick<Job, "id" | "status">, level: "info" | "warn" | "error", code: string, message: string, detail: Record<string, unknown> = {}) =>
  db.insert(logs).values({ jobId: job.id, stage: job.status, level, code, message, detail });

// ---------- official hosts ----------
export async function allowedHosts(): Promise<Set<string>> {
  return new Set([...OFFICIAL_HOSTS, ...(await db.select({ h: hosts.host }).from(hosts).where(isNotNull(hosts.approvedAt))).map((r) => r.h)]);
}
const noteHost = (host: string, seenOn: string) => db.insert(hosts).values({ host, seenOn: seenOn.slice(0, 500) }).onConflictDoNothing();
export async function decideHost(user: CurrentUser, host: string, approve: boolean, ip: string) {
  // Only a host that the official catalog itself led to can be approved: it must already be in the table.
  const [row] = await db.update(hosts).set(approve ? { approvedAt: new Date(), approvedBy: user.id } : { approvedAt: null, approvedBy: null }).where(eq(hosts.host, host)).returning({ host: hosts.host });
  if (!row) throw notFound("دامنه");
  await audit({ actorId: user.id, action: approve ? "book_host.approved" : "book_host.revoked", resourceType: "book_host", resourceId: host, ip });
}
const requestOptions = async (onProgress?: OfficialRequest["onProgress"]): Promise<OfficialRequest> => ({ hosts: await allowedHosts(), maxBytes: MAX_SOURCE_BYTES, timeoutMs: 30_000, onProgress });

// ---------- stages ----------
const crawlKey = (grade: number, year: string) => `book_catalog_${grade}_${year}`;
async function discover(job: Job, beat: Beat): Promise<Next> {
  const [grade] = await db.select().from(grades).where(eq(grades.id, job.gradeId)), key = crawlKey(grade.number, job.academicYear);
  const [last] = await db.select().from(appSettings).where(eq(appSettings.key, key));
  // The three subjects share one visit to the catalog.
  if (!last || Date.now() - last.updatedAt.getTime() > 20 * 60_000) {
    const found = await new OfficialTextbookSourceAdapter().discover({ grade: grade.number, academicYear: job.academicYear }, { request: await requestOptions(), onPage: (n) => beat({ done: n, note: "catalog" }) });
    const rows = await db.select({ id: subjects.id, code: subjects.code }).from(subjects), idOf = new Map(rows.map((r) => [r.code, r.id]));
    for (const b of found.books) {
      const subjectId = idOf.get(b.subject);
      if (!subjectId) continue;
      const v = { gradeId: grade.id, subjectId, academicYear: b.academicYear, level: b.level, bookCode: b.bookCode, title: b.title, publisher: b.publisher, edition: b.edition, bookKind: b.kind, downloads: b.downloads, lastSeenAt: new Date() };
      await db.insert(catalog).values({ ...v, pageUrl: b.pageUrl }).onConflictDoUpdate({ target: catalog.pageUrl, set: v });
    }
    const value = { pagesRead: found.pagesRead, books: found.books.length, stoppedEarly: found.stoppedEarly };
    await db.insert(appSettings).values({ key, value }).onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } });
    await log(job, "info", "catalog_read", `${found.pagesRead} صفحه از فهرست رسمی خوانده شد و ${found.books.length} کتاب پایه پیدا شد.`, value);
  }
  const rows = await db.select().from(catalog).where(and(eq(catalog.gradeId, job.gradeId), eq(catalog.subjectId, job.subjectId), eq(catalog.bookKind, "student_book"))), match = rows.filter((r) => r.academicYear === job.academicYear);
  if (!match.length) {
    const years = [...new Set(rows.flatMap((r) => (r.academicYear ? [r.academicYear] : [])))];
    if (rows.some((r) => !r.academicYear)) throw new BookError("year_not_shown", "کتاب در فهرست هست ولی صفحه آن سال تحصیلی را روشن نمی‌گوید. از فهرست پایین خودتان انتخاب کنید.");
    throw new BookError(years.length ? "year_not_listed" : "not_in_catalog", years.length ? `کتاب سال ${job.academicYear} در فهرست رسمی نیست. سال‌های موجود: ${years.join("، ")}.` : "این کتاب در فهرست رسمی پیدا نشد.", { years });
  }
  if (match.length > 1) throw new BookError("several_books", "چند کتاب با همین مشخصات در فهرست است. از فهرست پایین یکی را انتخاب کنید.", { titles: match.map((m) => m.title) });
  const file = wholeBook(match[0].downloads);
  if (!file) throw new BookError(match[0].downloads.length ? "choose_file" : "no_download", match[0].downloads.length ? "صفحه کتاب چند فایل دارد و معلوم نیست کدام کل کتاب است. از فهرست پایین انتخاب کنید." : "صفحه رسمی کتاب پیوند دانلود ندارد.");
  return { to: "downloading", set: { catalogId: match[0].id, downloadUrl: file.url } };
}

async function download(job: Job, beat: Beat): Promise<Next> {
  const [entry] = job.catalogId ? await db.select().from(catalog).where(eq(catalog.id, job.catalogId)) : [];
  const [subject] = await db.select().from(subjects).where(eq(subjects.id, job.subjectId)), [grade] = await db.select().from(grades).where(eq(grades.id, job.gradeId)), url = job.downloadUrl!;
  const [known] = await db.select({ id: sources.id, etag: sources.httpEtag, lastModified: sources.httpLastModified, url: sources.actualDownloadUrl }).from(sources).where(and(eq(sources.subjectId, job.subjectId), eq(sources.gradeId, job.gradeId), eq(sources.academicYear, job.academicYear), isNotNull(sources.actualDownloadUrl))).orderBy(desc(sources.sourceVersion)).limit(1);
  let file;
  try {
    const o = await requestOptions((done, total) => beat({ done, total: total ?? undefined, note: "bytes" }));
    file = await downloadBook(url, { ...o, timeoutMs: 200_000, known: known?.url === url ? { etag: known.etag, lastModified: known.lastModified } : undefined });
  } catch (e) {
    // A new download host becomes visible to the manager only when the catalog or an official address led to it.
    if (e instanceof OfficialFetchError && (e.code === "redirect_blocked" || e.code === "host_not_allowed") && typeof e.detail.host === "string" && (entry || e.code === "redirect_blocked")) await noteHost(e.detail.host, entry?.pageUrl ?? url);
    throw e;
  }
  const seen = { lastCheckedAt: new Date(), lastSyncError: null };
  if (!file) { await db.update(sources).set(seen).where(eq(sources.id, known!.id)); await log(job, "info", "unchanged", "سایت رسمی گفت فایل تغییری نکرده است، پس دوباره دریافت نشد."); return { to: "unchanged", set: { sourceId: known!.id } }; }
  const checksum = sha256(file.body), same = await sameFile(job.subjectId, job.gradeId, job.academicYear, checksum);
  if (same) {
    await db.update(sources).set({ ...seen, httpEtag: file.etag, httpLastModified: file.lastModified }).where(eq(sources.id, same.id));
    await log(job, "info", "unchanged", `فایل همان نسخه ${same.version} است و نسخه تازه‌ای ساخته نشد.`, { sha256: checksum });
    return { to: "unchanged", set: { sourceId: same.id } };
  }
  const v = await registerVersion({
    subjectId: job.subjectId, gradeId: job.gradeId, academicYear: job.academicYear, title: entry?.title ?? `کتاب ${subject.name} ${grade.title}`, body: file.body, ownerId: job.requestedBy, originalName: decodeURIComponent(new URL(file.url).pathname.split("/").pop() || "book.pdf"), publicationStatus: entry && !entry.enteredBy ? "listed" : "manual_url",
    bookCode: entry?.bookCode, publisher: entry?.publisher, edition: entry?.edition, officialSourceUrl: entry?.pageUrl ?? url, actualDownloadUrl: file.url, etag: file.etag, lastModified: file.lastModified,
  });
  await log(job, file.genericType ? "warn" : "info", "stored", `فایل دریافت، ذخیره و بررسی شد و نسخه ${v.version} ساخته شد.`, { sha256: checksum, bytes: file.body.length, hops: file.hops, genericType: file.genericType });
  return { to: "validating", set: { sourceId: v.id } };
}

async function step(job: Job, deadline: number, beat: Beat): Promise<Next> {
  switch (job.status) {
    case "pending": return { to: job.kind === "import" ? "validating" : job.downloadUrl ? "downloading" : "discovering" };
    case "discovering": return discover(job, beat);
    case "downloading": return download(job, beat);
    case "validating": { const r = await validateBook(job.sourceId!); await log(job, "info", "validated", `فایل سالم است: ${r.pages} صفحه.`, r); return { to: "extracting" }; }
    case "extracting": {
      const r = await extractBook(job.sourceId!, beat);
      if (!r.resumed) await log(job, "info", "text_read", `متن ${r.pages} صفحه بررسی شد؛ ${r.withoutText} صفحه باید از تصویر خوانده شود.`, r);
      const o = await ocrBook(job.sourceId!, deadline, beat);
      if (o.state === "more") return "again";
      if (o.state === "wait") return { wait: o.until, note: o.why === "quota" ? "waiting_quota" : "waiting_daily_pages", message: o.why === "quota" ? "سهمیه رایگان امروز برای کلاس‌ها نگه داشته شد. خواندن صفحه‌های اسکن‌شده فردا ادامه پیدا می‌کند." : "سقف روزانه خواندن صفحه با هوش مصنوعی پر شد. فردا ادامه پیدا می‌کند." };
      if (o.state === "unavailable") await log(job, "warn", "ocr_unavailable", "روی این سرور نه OCR داخلی هست و نه مدل بینایی. صفحه‌های بدون متن را دستی بنویسید.");
      return { to: "indexing" };
    }
    case "indexing": { const r = await indexBook(job.sourceId!); await log(job, "info", "outlined", `${r.chapters} فصل و ${r.sections} بخش پیشنهاد شد. حالا نوبت بررسی مدیر است.`, r); return { to: "awaiting_review", set: { finishedAt: new Date() } }; }
    default: throw new Error(`no step for ${job.status}`);
  }
}

// ---------- runner ----------
async function claim(me: string, only?: string): Promise<Job | null> {
  const looking = sql`j0.kind = 'sync' and j0.download_url is null and j0.status in ('pending','discovering')`;
  const { rows } = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(7140704)`);
    // While one job reads the catalog, the others of that grade and year wait and then use what it found.
    return tx.execute<{ id: string; stale: boolean; holder: string | null }>(sql`
      with due as (select j0.id, j0.locked_by, j0.lease_until < now() as stale from ${jobs} j0 where j0.status in ('pending','discovering','downloading','validating','extracting','indexing') and j0.next_run_at <= now() and (j0.lease_until is null or j0.lease_until < now()) ${only ? sql`and j0.id = ${only}` : sql``}
        and not (${looking} and exists (select 1 from ${jobs} o where o.id <> j0.id and o.grade_id = j0.grade_id and o.academic_year = j0.academic_year and o.kind = 'sync' and o.download_url is null and o.status in ('pending','discovering') and o.lease_until > now()))
        order by j0.next_run_at, j0.created_at limit 1 for update skip locked)
      update ${jobs} j set locked_by = ${me}, lease_until = now() + ${sql.raw(`interval '${LEASE}'`)}, heartbeat_at = now(), attempts = j.attempts + case when due.stale then 1 else 0 end from due where j.id = due.id returning j.id, coalesce(due.stale, false) as stale, due.locked_by as holder`);
  });
  if (!rows.length) return null;
  const [job] = await db.select().from(jobs).where(eq(jobs.id, rows[0].id));
  if (rows[0].stale) await log(job, "warn", "recovered", "اجرای قبلی نیمه‌کاره مانده بود؛ کار از همان مرحله ادامه پیدا کرد.");
  return job;
}
async function setSource(job: Job, status: JobStatus, error: string | null = null) {
  if (job.sourceId) await db.update(sources).set({ syncStatus: status, lastSyncError: error, ...(error ? { processingStatus: "failed" as const, processingError: error } : {}) }).where(and(eq(sources.id, job.sourceId), sql`${sources.approvalStatus} <> 'approved'`));
}
async function runOne(first: Job, me: string, deadline: number) {
  let job = first;
  const mine = and(eq(jobs.id, job.id), eq(jobs.lockedBy, me));
  const beat: Beat = async (progress) => {
    const [r] = await db.update(jobs).set({ heartbeatAt: new Date(), leaseUntil: sql`now() + ${sql.raw(`interval '${LEASE}'`)}` as never, ...(progress ? { progress } : {}) }).where(mine).returning({ id: jobs.id });
    if (!r) throw new LostLease();
  };
  const save = async (set: Partial<typeof jobs.$inferInsert>) => { const [r] = await db.update(jobs).set(set).where(mine).returning(); if (!r) throw new LostLease(); job = r; };
  const release = { lockedBy: null, leaseUntil: null };
  try {
    if (job.attempts >= MAX_TRIES) throw new BookError("stalled", "این کار چند بار نیمه‌کاره ماند و متوقف شد.");
    while (OPEN.includes(job.status)) {
      if (Date.now() > deadline) { await save(release); return; }
      await beat();
      const next = await step(job, deadline, beat);
      if (next === "again") { await save(release); return; }
      if ("wait" in next) { await log(job, "info", next.note, next.message); await save({ ...release, nextRunAt: next.wait, progress: { ...job.progress, note: next.note } }); return; }
      const done = !OPEN.includes(next.to);
      await save({ ...next.set, status: next.to, attempts: 0, errorCode: null, errorMessage: null, failedStage: null, progress: {}, ...(done ? { ...release, finishedAt: new Date() } : {}) });
      if (next.to !== "unchanged") await setSource(job, next.to);
    }
  } catch (e) {
    if (e instanceof LostLease) return;
    const known = e instanceof OfficialFetchError || e instanceof BookError, code = known ? e.code : "internal", detail = known ? e.detail : {};
    const message = e instanceof OfficialFetchError ? `${e.message}${typeof e.detail.names === "string" && e.detail.names ? ` گواهی برای این نام‌هاست: ${e.detail.names}` : ""}${typeof e.detail.status === "number" ? ` (HTTP ${e.detail.status})` : ""}${e.code.startsWith("redirect") || e.code === "host_not_allowed" ? ` ${String(e.detail.host ?? e.detail.to ?? "")}` : ""}` : known ? e.message : "خطای داخلی هنگام پردازش کتاب.";
    if (!known) console.error("[books]", job.id, job.status, (e as Error).message);
    const again = e instanceof OfficialFetchError ? e.temporary : !known;
    try {
      if (again && job.attempts < RETRY_MS.length) {
        const asked = e instanceof OfficialFetchError && typeof e.detail.retryAfter === "number" ? Math.min(86_400_000, e.detail.retryAfter * 1000) : 0, at = new Date(Date.now() + Math.max(asked, RETRY_MS[job.attempts]));
        await log(job, "warn", code, `${message} دوباره امتحان می‌شود.`, { ...detail, attempt: job.attempts + 1, nextRunAt: at.toISOString() });
        await save({ ...release, attempts: job.attempts + 1, nextRunAt: at, errorCode: code, errorMessage: message });
      } else {
        await log(job, "error", code, message, detail);
        await save({ ...release, status: "failed", failedStage: job.status, errorCode: code, errorMessage: message, finishedAt: new Date() });
        await setSource(job, "failed", message);
      }
    } catch (x) { if (!(x instanceof LostLease)) throw x; }
  }
}
/** Works on due jobs until the time is used up. Safe to call from anywhere and at the same time. */
export async function runJobs(opts: { budgetMs?: number; only?: string } = {}): Promise<number> {
  const deadline = Date.now() + (opts.budgetMs ?? 200_000), me = randomUUID();
  let n = 0;
  while (Date.now() < deadline) { const job = await claim(me, opts.only); if (!job) break; n++; await runOne(job, me, deadline); if (opts.only) break; }
  return n;
}

// ---------- requests ----------
const createJob = async (v: typeof jobs.$inferInsert) => { try { return (await db.insert(jobs).values(v).returning({ id: jobs.id }))[0]; } catch (e) { if (isUniqueViolation(e)) return null; throw e; } };
export async function requestSync(user: CurrentUser, input: { academicYear: string; gradeId: string; subjectIds: string[] }, ip: string) {
  const rows = await db.select({ id: subjects.id, code: subjects.code }).from(subjects).where(inArray(subjects.id, input.subjectIds));
  if (rows.length !== new Set(input.subjectIds).size || rows.some((r) => !(SCHOOL_SUBJECTS as readonly string[]).includes(r.code))) throw badRequest("برای این درس کتاب رسمی تعریف نشده است.", "bad_subject");
  if (!validYear(input.academicYear)) throw badRequest("سال تحصیلی درست نیست.", "bad_year");
  // "Now" means now: the catalog is read again.
  const [g] = await db.select().from(grades).where(eq(grades.id, input.gradeId));
  if (!g) throw notFound("پایه");
  await db.delete(appSettings).where(eq(appSettings.key, crawlKey(g.number, input.academicYear)));
  const started: string[] = [];
  for (const r of rows) { const j = await createJob({ kind: "sync", academicYear: input.academicYear, gradeId: input.gradeId, subjectId: r.id, trigger: "admin", requestedBy: user.id }); if (j) started.push(j.id); }
  await audit({ actorId: user.id, action: "books.sync_requested", resourceType: "book_sync", metadata: { year: input.academicYear, started: started.length }, ip });
  return { started: started.length, alreadyRunning: rows.length - started.length };
}
/** An address chosen from the catalog or typed by a manager. It must be on an official host, or on one that the catalog led to and a manager approved. */
export async function requestDownload(user: CurrentUser, input: { academicYear: string; gradeId: string; subjectId: string; url: string; catalogId?: string | null; title?: string; bookCode?: string; edition?: string }, ip: string) {
  if (!validYear(input.academicYear)) throw badRequest("سال تحصیلی درست نیست.", "bad_year");
  const allowed = await allowedHosts();
  let url: string, catalogId = input.catalogId ?? null;
  if (catalogId) {
    const [c] = await db.select().from(catalog).where(and(eq(catalog.id, catalogId), eq(catalog.subjectId, input.subjectId), eq(catalog.gradeId, input.gradeId)));
    if (!c || !c.downloads.some((d) => d.url === input.url)) throw notFound("پیوند دانلود");
    if (c.academicYear && c.academicYear !== input.academicYear) throw conflict(`این کتاب برای سال ${c.academicYear} است، نه ${input.academicYear}.`, "wrong_year");
    if (c.bookKind !== "student_book") throw conflict("این فایل کتاب دانش‌آموز نیست.", "wrong_kind");
    url = input.url;
    const host = URL.canParse(url) ? new URL(url).hostname : "";
    if (host && !allowed.has(host)) { await noteHost(host, c.pageUrl); throw conflict(`دامنه ${host} هنوز تأیید نشده است. فهرست رسمی به آن پیوند داده؛ اول در همین صفحه تأییدش کنید.`, "host_not_approved"); }
  } else {
    try { url = checkAddress(input.url, allowed).href; } catch (e) { throw badRequest(e instanceof OfficialFetchError ? `${e.message} دامنه‌های پذیرفته: ${[...allowed].join("، ")}` : "نشانی درست نیست.", e instanceof OfficialFetchError ? e.code : "bad_url"); }
    const [c] = await db.insert(catalog).values({ gradeId: input.gradeId, subjectId: input.subjectId, academicYear: input.academicYear, title: input.title || "نشانی واردشده توسط مدیر", bookCode: input.bookCode || null, edition: input.edition || null, pageUrl: url, downloads: [{ url, label: "نشانی واردشده" }], enteredBy: user.id })
      .onConflictDoUpdate({ target: catalog.pageUrl, set: { lastSeenAt: new Date(), enteredBy: user.id, academicYear: input.academicYear, subjectId: input.subjectId } }).returning({ id: catalog.id });
    catalogId = c.id;
  }
  const job = await createJob({ kind: "sync", academicYear: input.academicYear, gradeId: input.gradeId, subjectId: input.subjectId, trigger: "admin", requestedBy: user.id, downloadUrl: url, catalogId });
  if (!job) throw conflict("برای این کتاب کاری در حال اجراست. صبر کنید تمام شود.", "job_running");
  await audit({ actorId: user.id, action: "books.download_requested", resourceType: "book_sync", resourceId: job.id, metadata: { host: new URL(url).hostname }, ip });
  return job;
}
/** A file that a manager handed in goes through the same checks from the validation stage on. */
export async function importBook(v: { sourceId: string; subjectId: string; gradeId: string; academicYear: string; userId: string | null; fresh?: boolean }) {
  if (v.fresh) await db.delete(sourcePages).where(eq(sourcePages.sourceId, v.sourceId));
  const job = await createJob({ kind: "import", academicYear: v.academicYear, gradeId: v.gradeId, subjectId: v.subjectId, sourceId: v.sourceId, trigger: "upload", requestedBy: v.userId });
  if (!job) throw conflict("برای این کتاب کار دیگری در حال اجراست. صبر کنید تمام شود.", "job_running");
  await db.update(sources).set({ syncStatus: "pending", processingStatus: "queued", processingError: null, lastSyncError: null }).where(eq(sources.id, v.sourceId));
  return job;
}
export async function retryJob(user: CurrentUser, id: string, ip: string) {
  const [job] = await db.select().from(jobs).where(eq(jobs.id, id));
  if (!job) throw notFound("کار");
  if (job.status !== "failed") throw conflict("فقط کار ناموفق را می‌شود دوباره امتحان کرد.");
  if (job.failedStage === "extracting" || job.failedStage === "indexing") await db.update(sourcePages).set({ ocrAttempts: 0 }).where(and(eq(sourcePages.sourceId, job.sourceId!), eq(sourcePages.extraction, "needs_reading")));
  if (job.failedStage === "discovering") await db.execute(sql`delete from ${appSettings} where key like ${"book_catalog_%"}`);
  try { await db.update(jobs).set({ status: job.failedStage ?? "pending", failedStage: null, attempts: 0, nextRunAt: new Date(), errorCode: null, errorMessage: null, finishedAt: null, lockedBy: null, leaseUntil: null }).where(eq(jobs.id, id)); }
  catch (e) { if (isUniqueViolation(e)) throw conflict("برای این کتاب کار دیگری در حال اجراست.", "job_running"); throw e; }
  if (job.sourceId) await db.update(sources).set({ processingStatus: "queued", processingError: null }).where(and(eq(sources.id, job.sourceId), eq(sources.processingStatus, "failed")));
  await audit({ actorId: user.id, action: "books.job_retried", resourceType: "book_sync", resourceId: id, metadata: { stage: job.failedStage }, ip });
}
/** The periodic look at the official catalog: one job per subject when the last one is older than the interval in the settings. */
export async function scheduleChecks(): Promise<number> {
  const s = await getSettings();
  if (s.bookCheckDays === null) return 0;
  const [grade] = await db.select().from(grades).where(eq(grades.number, 7)), list = await db.select().from(subjects).where(and(inArray(subjects.code, [...SCHOOL_SUBJECTS]), eq(subjects.status, "active")));
  if (!grade) return 0;
  let n = 0;
  for (const subject of list) {
    const [recent] = await db.select({ id: jobs.id }).from(jobs).where(and(eq(jobs.kind, "sync"), eq(jobs.subjectId, subject.id), eq(jobs.gradeId, grade.id), eq(jobs.academicYear, s.academicYear), gte(jobs.createdAt, new Date(Date.now() - s.bookCheckDays * 86_400_000)))).limit(1);
    if (!recent && (await createJob({ kind: "sync", academicYear: s.academicYear, gradeId: grade.id, subjectId: subject.id, trigger: "schedule" }))) n++;
  }
  return n;
}

// ---------- what the admin page shows ----------
export async function syncOverview(gradeId: string, academicYear: string) {
  const list = await db.select().from(subjects).where(inArray(subjects.code, [...SCHOOL_SUBJECTS])).orderBy(subjects.sequence);
  const cards = await Promise.all(list.map(async (subject) => {
    const [[job], [active], [latest], [ok]] = await Promise.all([
      db.select().from(jobs).where(and(eq(jobs.subjectId, subject.id), eq(jobs.gradeId, gradeId), eq(jobs.academicYear, academicYear))).orderBy(desc(jobs.createdAt)).limit(1),
      bookRow(sql`v.state = 'active'`, subject.id, gradeId, academicYear), bookRow(sql`v.state <> 'rejected'`, subject.id, gradeId, academicYear),
      db.select({ at: sql<string | null>`max(${jobs.finishedAt})` }).from(jobs).where(and(eq(jobs.subjectId, subject.id), eq(jobs.gradeId, gradeId), eq(jobs.academicYear, academicYear), inArray(jobs.status, ["awaiting_review", "approved", "unchanged"]))),
    ]);
    return { subject: { id: subject.id, code: subject.code, name: subject.name, color: subject.color }, job: job ? publicJob(job) : null, active: active ?? null, latest: latest ?? null, lastSuccess: ok?.at ? new Date(ok.at).toISOString() : null };
  }));
  const [books, hostRows, [crawl]] = await Promise.all([
    db.select({ id: catalog.id, subjectId: catalog.subjectId, academicYear: catalog.academicYear, bookCode: catalog.bookCode, title: catalog.title, publisher: catalog.publisher, edition: catalog.edition, bookKind: catalog.bookKind, pageUrl: catalog.pageUrl, downloads: catalog.downloads, manual: sql<boolean>`${catalog.enteredBy} is not null`, lastSeenAt: catalog.lastSeenAt }).from(catalog).where(eq(catalog.gradeId, gradeId)).orderBy(desc(catalog.academicYear), catalog.title).limit(100),
    db.select({ host: hosts.host, seenOn: hosts.seenOn, approved: sql<boolean>`${hosts.approvedAt} is not null` }).from(hosts),
    db.select({ value: appSettings.value, at: appSettings.updatedAt }).from(appSettings).where(sql`${appSettings.key} like ${`book_catalog_%_${academicYear}`}`),
  ]);
  return { cards, catalog: books, hosts: hostRows, officialHosts: OFFICIAL_HOSTS, catalogReadAt: crawl?.at.toISOString() ?? null, busy: cards.some((c) => c.job && OPEN.includes(c.job.status)) };
}
export type SyncOverview = Awaited<ReturnType<typeof syncOverview>>;
const bookRow = async (state: ReturnType<typeof sql>, subjectId: string, gradeId: string, year: string) =>
  (await db.execute<{ id: string; title: string; version: number; state: string; edition: string | null; bookCode: string | null; publicationStatus: string | null; processing: string; approval: string; pages: number; unread: number; ocr: number; chunks: number; downloaded: boolean; bytes: number; checksum: string | null }>(sql`
    select s.id, coalesce(s.official_title, s.title) as title, v.version, v.state, s.edition, s.book_code as "bookCode", s.publication_status as "publicationStatus", s.processing_status as processing, s.approval_status as approval, f.size_bytes as bytes, s.checksum_sha256 as checksum, s.downloaded_at is not null as downloaded,
      coalesce((select count(*) from ${sourcePages} p where p.source_id = s.id), 0)::int as pages, (select count(*) from ${sourcePages} p where p.source_id = s.id and (p.review = 'needs_review' or (p.extraction = 'needs_reading' and p.review not in ('reviewed','no_text'))))::int as unread,
      (select count(*) from ${sourcePages} p where p.source_id = s.id and p.extraction in ('ocr','ai'))::int as ocr, (select count(*) from source_chunks c where c.source_id = s.id)::int as chunks
    from curriculum_source_versions v join ${sources} s on s.id = v.source_id join ${files} f on f.id = s.file_id where v.subject_id = ${subjectId} and v.grade_id = ${gradeId} and v.academic_year = ${year} and ${state} order by v.version desc limit 1`)).rows;
const publicJob = (j: Job) => ({ id: j.id, kind: j.kind, status: j.status, trigger: j.trigger, sourceId: j.sourceId, attempts: j.attempts, progress: j.progress, errorCode: j.errorCode, errorMessage: j.errorMessage, failedStage: j.failedStage, createdAt: j.createdAt.toISOString(), finishedAt: j.finishedAt?.toISOString() ?? null, nextRunAt: j.nextRunAt.toISOString(), waiting: OPEN.includes(j.status) && j.nextRunAt > new Date() });
export async function jobHistory(gradeId: string, academicYear: string) {
  const list = await db.select({ j: jobs, subject: subjects.name }).from(jobs).innerJoin(subjects, eq(subjects.id, jobs.subjectId)).where(and(eq(jobs.gradeId, gradeId), eq(jobs.academicYear, academicYear))).orderBy(desc(jobs.createdAt)).limit(12);
  const entries = list.length ? await db.select().from(logs).where(inArray(logs.jobId, list.map((l) => l.j.id))).orderBy(logs.createdAt) : [];
  return list.map(({ j, subject }) => ({ ...publicJob(j), subject, logs: entries.filter((e) => e.jobId === j.id).map((e) => ({ at: e.createdAt.toISOString(), level: e.level, stage: e.stage, code: e.code, message: e.message, detail: e.detail })) }));
}
export type JobHistory = Awaited<ReturnType<typeof jobHistory>>;
