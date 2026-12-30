/**
 * Contents page → chapters and sections of a textbook, and the checks a person
 * sees before approving them. Every title and page number here is copied from
 * the book or typed by a manager. No model writes any of it.
 */
import { detectChapter, splitLong } from "./chunking";
import { bookKind, gradesIn, imprintOf, plainYears, schoolYears, subjectIn, type BookKind, type SchoolSubject } from "./book-identity";
import { blockKind, type BlockKind, type Line } from "./book-text";
import { compactAnswer, normalizeAnswer, toLatinDigits } from "./text";

export type BookPage = { page: number; pdfPage: number; text: string; lines?: Line[] };
export type TocEntry = { raw: string; title: string; page: number; pdfPage: number; chapter: number | null };
/** contents page, name of the lesson at the edge of its pages, printed heading, or typed by a manager */
export type Origin = "toc" | "header" | "heading" | "manual";
export type OutlineSection = { title: string; pageStart: number; pageEnd: number; origin: Origin; /** the title was found on the page where it should begin */ confirmed: boolean; previousTopicIds: string[] };
export type OutlineChapter = { number: number; title: string; pageStart: number; pageEnd: number; origin: Origin; confirmed: boolean; sections: OutlineSection[] };
export type BookIssue = { level: "block" | "warn"; code: string; message: string; chapter?: number; pages?: number[] };

// ---------- contents page ----------
const LEADER = String.raw`[\s.…·•_ـ\-–—:|]*`;
const TOP = /(?:^|\s)(?:فصل|بخش)\s*[:‌ـ-]?\s*(?:\d|[آ-ی])/, LOWER = /(?:^|\s)(?:درس|الدرس|lesson|unit|chapter)(?=[\s:.\-–]|$)/i;
const bare = (s: string) => s.replace(/[\u064B-\u0652\u0670\u0640]/g, "").replace(/\u200c/g, " ");
/** «فصل ۳: اعداد» → «اعداد». The number itself is kept separately. */
export function withoutMarker(title: string): string {
  const t = title.replace(/^\s*(?:فصل|بخش|درس|الدرس|(?:ا[\u064B-\u0652]*ل[\u064B-\u0652]*د[\u064B-\u0652]*ر[\u064B-\u0652]*س[\u064B-\u0652]*)|lesson|unit|chapter)\s*[:‌ـ-]?\s*(?:[0-9۰-۹٠-٩]{1,2}|(?:ال|اَل|اَلْ)?[آ-ی\u0600-\u06FF]+)?\s*[:：.\-–—ـ|]*\s*/i, "").trim();
  // «الدرس الحادي عشر (…)»: the second word of the number, and brackets that only set the name apart
  const rest = t.replace(/^(?:ع[\u064B-\u0652]*ش[\u064B-\u0652]*ر[\u064B-\u0652]*)(?=[\s(])/, "").trim(), name = /^\(([^()]{2,})\)$/.exec(rest)?.[1].trim() ?? rest;
  return name || title.trim();
}
function readEntry(line: string): { title: string; page: number } | null {
  const s = toLatinDigits(line).trim();
  const end = new RegExp(`^(.*?[^\\d\\s.…·•_ـ\\-–—:|])${LEADER}\\s(\\d{1,3})$|^(.*?[^\\d\\s.…·•_ـ\\-–—:|])[.…·•_ـ]{2,}\\s*(\\d{1,3})$`).exec(s);
  const own = end ? null : /^(.*(?:فصل|درس|بخش|lesson|unit|chapter|review|مرور)\s*\d{1,2})[\s.…·•_ـ]+(\d{1,3})$/i.exec(s), start = end || own ? null : new RegExp(`^(\\d{1,3})(?:\\s*[.…·•_ـ]{2,}\\s*|\\s+)(\\D.*)$`).exec(s);
  const title = (end ? end[1] ?? end[3] : own?.[1] ?? start?.[2])?.trim(), page = Number(end ? end[2] ?? end[4] : own?.[2] ?? start?.[1]);
  return title && /\p{L}{2}/u.test(title) && title.length <= 120 && page > 0 ? { title, page } : null;
}
const joinable = (lines: string[]) => {
  const out: string[] = [];
  for (const l of lines.map((x) => x.replace(/\s*\|\s*/g, " ").trim()).filter(Boolean)) {
    const prev = out[out.length - 1];
    // «Lesson 1» on one line and its name and page on the next, or a page number that slipped to its own line
    if (prev && !readEntry(prev) && (/^[.…·\s]*[0-9۰-۹٠-٩]{1,3}$/.test(l) || (detectChapter(prev) !== null && bare(prev).length < 22))) out[out.length - 1] = `${prev} ${l}`;
    else out.push(l);
  }
  return out;
};
export function readToc(pages: BookPage[], bookPages: number, within = 24): { entries: TocEntry[]; pdfPages: number[] } {
  const entries: TocEntry[] = [], pdfPages: number[] = [];
  let last = 0;
  for (const p of pages.slice(0, within)) {
    const named = /فهرست|الفهرس|محتویات|table of contents|\bcontents\b|(?:^|\n)map of /i.test(bare(p.text).slice(0, 400));
    // The contents of a language book can be a table without page numbers. It is remembered, so that titles can be compared with it.
    const table = (named && /(?:^|\n)map of /i.test(p.text)) || (p.pdfPage - 1 === last && !entries.length && /key language|vocabulary\s*:/i.test(p.text));
    if (table) { pdfPages.push(p.pdfPage); last = p.pdfPage; continue; }
    // A book has one contents list, on pages that follow each other.
    if (entries.length ? last !== p.pdfPage - 1 : !named) continue;
    const found = joinable(p.text.split("\n")).flatMap((raw) => { const e = readEntry(raw); return e && e.page <= bookPages ? [{ raw, title: e.title.replace(/[\s.…·•_ـ]+$/, ""), page: e.page, pdfPage: p.pdfPage, chapter: null as number | null }] : []; });
    // Page numbers of a real contents page rise; body text with stray numbers does not.
    const rising = found.filter((e, i) => i === 0 || e.page >= found[i - 1].page).length;
    if (found.length < (named ? 2 : 4) || rising < found.length * 0.75) continue;
    entries.push(...found); pdfPages.push(p.pdfPage); last = p.pdfPage;
  }
  const top = entries.filter((e) => TOP.test(bare(e.title))).length >= 2;
  for (const e of entries) if (!/^(?:مرور|دوره|خلاصه|review)/i.test(bare(e.title)) && (top ? TOP : LOWER).test(bare(e.title))) e.chapter = detectChapter(e.title);
  return { entries, pdfPages };
}

// ---------- chapters and sections ----------
/** Is this title printed on the page? Tolerates spacing, vowel marks and one lost word. */
export function titleOnPage(title: string, text: string): boolean {
  const want = compactAnswer(withoutMarker(title)), have = compactAnswer(text);
  if (want.length >= 3 && have.includes(want)) return true;
  const words = normalizeAnswer(withoutMarker(title)).split(" ").filter((w) => w.length > 2);
  return words.length >= 3 && words.filter((w) => have.includes(w)).length >= words.length - 1;
}
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
/** Large short lines inside a chapter: printed headings of its sections. Running headers, labels and the chapter's own title are left out. */
function headings(pages: BookPage[], chapterTitle: string, common: Map<string, number>, usual: number): { title: string; page: number }[] {
  const lines = pages.flatMap((p) => (p.lines ?? []).filter((l) => !l.side).map((l) => ({ ...l, page: p.page }))).sort((a, b) => a.page - b.page || (a.y ?? 0) - (b.y ?? 0)), body = median(lines.flatMap((l) => (l.text.length > 25 ? [l.size] : [])));
  if (!body) return [];
  // Arabic lessons set the name of the text, the grammar point and the exercises only a little larger than the text.
  const arabic = /[\u064B-\u0652]/.test(chapterTitle), big = arabic ? Math.max(body, usual) * 1.05 : body * 1.2;
  const own = compactAnswer(chapterTitle), opening = Math.min(...pages.map((p) => p.page)), out: { title: string; page: number }[] = [];
  for (const l of lines) {
    const kind = blockKind(l.text), t = (arabic && kind === "exercise" ? l.text.replace(/^\d+\s*/, "") : l.text).trim(), c = compactAnswer(t);
    // «Conversation» or «المعجم» returns in every lesson and is one of its parts; «Practice 1» or «تمرین» is an exercise inside a part.
    const drill = arabic && kind === "exercise" && !out.some((o) => blockKind(o.title) === "exercise"), again = arabic && c === own && l.page > opening && out.length > 0, part = kind === "conversation" || kind === "vocabulary" || drill || again;
    if (l.size < big || t.length < 4 || t.length > 70 || !/\p{L}{3}/u.test(t) || !/^[\p{Lu}\u0621-\u063A\u0641-\u064A\u0671-\u06D3]/u.test(t) || (!drill && /[.؟?!:،]$/.test(t)) || (!again && (c === own || own.includes(c))) || detectChapter(t) !== null || (!part && (kind || common.get(c)! > 2))) continue;
    if (!out.some((o) => compactAnswer(o.title) === c)) out.push({ title: t.replace(/\s*\|\s*/g, "، ").replace(/\s*:$/, "").replace(/\u0640+/g, ""), page: l.page });
  }
  return out.slice(0, 30);
}
/** Some chapters open with a list of their parts, and each name stands again where the part begins. */
function openingList(pages: BookPage[]): { title: string; page: number }[] {
  const sorted = [...pages].sort((a, b) => a.page - b.page), out: { title: string; page: number }[] = [];
  for (const l of sorted[0]?.lines ?? []) {
    const c = compactAnswer(l.text);
    if (l.side || c.length < 6 || l.text.length > 60) continue;
    const at = sorted.slice(1).find((p) => (p.lines ?? []).some((x) => !x.side && compactAnswer(x.text) === c));
    if (at) out.push({ title: l.text.trim(), page: at.page });
  }
  return out.length >= 3 && out.every((x, i) => i === 0 || x.page >= out[i - 1].page) ? out : [];
}
/** Names printed at the edge of the pages, on every page of a lesson */
export type HeaderRun = { number: number | null; title: string; from: number; to: number };
const FRONT = /مقدمه|پیشگفتار|سخن|فهرست|contents|preface|introduction/i, REVIEW = /^review|مرور|دوره/i;
export function headerRuns(pages: BookPage[]): HeaderRun[] {
  const edge = (l: Line) => l.side || (l.y !== undefined && (l.y < 0.1 || l.y > 0.93)), seen = new Map<string, Set<number>>(), size = new Map<string, number>();
  for (const p of pages) for (const l of p.lines ?? []) if (edge(l) && /\p{L}{3}/u.test(l.text) && l.text.length <= 70) { const k = compactAnswer(l.text).replace(/^\d+|(?<=\D{4})\d{2,3}$/g, ""); seen.set(k, (seen.get(k) ?? new Set()).add(p.page)); size.set(l.text, l.size); }
  const marks = pages.map((p) => {
    // A lone «Lesson» whose number stands elsewhere says nothing.
    const own = (p.lines ?? []).filter((l) => edge(l) && /\p{L}{3}/u.test(l.text) && l.text.length <= 70 && !/^(?:lesson|unit|درس|فصل|الدرس)$/i.test(l.text.trim())), number = own.map((l) => detectChapter(l.text)).find((n) => n !== null) ?? null;
    const strip = (t: string) => t.replace(/^\s*[0-9۰-۹٠-٩]{1,3}\s+|\s+[0-9۰-۹٠-٩]{2,3}\s*$/g, "").trim();
    // Its name stands beside the number («Lesson 1» / «My Name») or in the same line («فصل ۱: راهبردها»).
    const inline = own.filter((l) => detectChapter(l.text) !== null).map((l) => withoutMarker(strip(l.text))).find((t) => detectChapter(t) === null && /\p{L}{3}/u.test(t));
    const beside = own.filter((l) => l.side && detectChapter(l.text) === null).sort((a, b) => b.size - a.size)[0]?.text;
    return { page: p.page, number, title: number !== null ? inline ?? beside ?? "" : beside ?? "" };
  });
  // A name that nearly always stands without a number («Photo Dictionary») does not get one from a stray word.
  const alone = new Map<string, number>();
  for (const m of marks) if (m.title) { const k = compactAnswer(m.title); alone.set(k, (alone.get(k) ?? 0) + (m.number === null ? 1 : -1)); }
  for (const m of marks) if (m.number !== null && m.title && alone.get(compactAnswer(m.title))! > 1) m.number = null;
  // One page whose number could not be read, or whose name is misspelt, between pages of the same lesson belongs to it.
  marks.forEach((m, i) => { const before = marks[i - 1], after = marks[i + 1]; if (m.number === null && before && after && before.number !== null && before.number === after.number) m.number = before.number; else if (m.number === null && before?.number != null && m.title && compactAnswer(m.title) === compactAnswer(before.title)) m.number = before.number; else if (m.number === null && after?.number != null && m.title && compactAnswer(m.title) === compactAnswer(after.title)) m.number = after.number; });
  const runs: (HeaderRun & { names: Map<string, number> })[] = [];
  for (const m of marks) {
    if (m.number === null && !m.title) continue;
    const last = runs[runs.length - 1], same = last && last.number === m.number && (m.number !== null || compactAnswer(last.title) === compactAnswer(m.title) || !m.title);
    if (same) { last.to = m.page; if (m.title) last.names.set(m.title, (last.names.get(m.title) ?? 0) + 1); }
    else runs.push({ number: m.number, title: m.title, from: m.page, to: m.page, names: new Map(m.title ? [[m.title, 1]] : []) });
  }
  return runs.map(({ names, ...r }) => ({ ...r, title: [...names].sort((a, b) => b[1] - a[1])[0]?.[0] ?? r.title }));
}
type Start = { number: number; title: string; page: number; end?: number; origin: Origin; extra?: HeaderRun[] };
function fromHeaders(pages: BookPage[]): Start[] {
  const runs = headerRuns(pages), numbered = runs.filter((r) => r.number !== null && r.title), out: Start[] = [];
  if (numbered.length < 2 || numbered.some((r, i) => i > 0 && r.number !== numbered[i - 1].number! + 1) || numbered.filter((r) => r.to > r.from).length < numbered.length / 2) return [];
  for (const r of runs) {
    const last = out[out.length - 1];
    if (r.number !== null) { if (r.title) out.push({ number: r.number, title: r.title, page: r.from, end: r.to, origin: "header", extra: [] }); }
    // An unnumbered opening unit such as «Welcome» is taught first. A review belongs to the lessons before it. Lists at the end are not lessons.
    else if (!last) { if (!FRONT.test(r.title) && r.to > r.from && r.from >= 1) out.push({ number: 0, title: r.title, page: r.from, end: r.to, origin: "header", extra: [] }); }
    else if (REVIEW.test(r.title) || r.from < numbered[numbered.length - 1].from) { last.extra!.push(r); last.end = r.to; }
  }
  return out;
}
export function buildOutline(pages: BookPage[], toc: TocEntry[]): OutlineChapter[] {
  const at = new Map(pages.map((p) => [p.page, p])), lastPage = Math.max(0, ...pages.map((p) => p.page));
  let starts: Start[] = [];
  for (const e of toc) if (e.chapter !== null && !starts.some((s) => s.number === e.chapter)) starts.push({ number: e.chapter, title: withoutMarker(e.title).replace(/\u0640+/g, ""), page: e.page, origin: "toc" });
  if (!starts.length) starts = fromHeaders(pages);
  if (!starts.length) {
    // No usable contents page: chapter openings found in the body, never a list from outside the book.
    for (const p of pages) {
      const n = toc.some((e) => e.pdfPage === p.pdfPage) ? null : detectChapter(p.text), prev = starts[starts.length - 1];
      if (n === null || (prev && n !== prev.number + 1) || starts.some((s) => s.number === n)) continue;
      const lines = p.text.split("\n").map((l) => l.trim()).filter(Boolean), i = lines.findIndex((l) => detectChapter(l) === n), here = i === -1 ? "" : withoutMarker(lines[i]);
      const title = here && here !== lines[i]?.trim() ? here : lines.slice(i + 1).find((l) => /\p{L}{3}/u.test(l) && l.length <= 70) ?? lines[Math.max(0, i)] ?? "";
      starts.push({ number: n, title, page: p.page, origin: "heading" });
    }
  }
  starts = starts.sort((a, b) => a.page - b.page);
  const common = new Map<string, number>();
  for (const p of pages) for (const l of p.lines ?? []) if (!l.side) common.set(compactAnswer(l.text), (common.get(compactAnswer(l.text)) ?? 0) + 1);
  // The larger of the sizes that running text really uses in this book
  const sizes = new Map<number, number>();
  let letters = 0;
  for (const p of pages) for (const l of p.lines ?? []) if (l.text.length > 25) { sizes.set(l.size, (sizes.get(l.size) ?? 0) + l.text.length); letters += l.text.length; }
  const usual = Math.max(0, ...[...sizes].filter(([, n]) => n > letters * 0.15).map(([z]) => z));
  return starts.map((s, i) => {
    const pageEnd = Math.max(s.page, Math.min(s.end ?? lastPage, (starts[i + 1]?.page ?? lastPage + 1) - 1)), extra = s.extra ?? [];
    const own = pages.filter((p) => p.page >= s.page && p.page <= pageEnd && !extra.some((r) => p.page >= r.from && p.page <= r.to)), head = at.get(s.page)?.text ?? "";
    const listed = toc.filter((e) => e.chapter === null && e.page >= s.page && e.page <= pageEnd).map((e) => ({ title: e.title.replace(/\u0640+/g, ""), page: e.page, origin: "toc" as Origin }));
    const small = listed.length && listed.some((e) => e.page - s.page <= 2) ? [] : openingList(own), printed = (small.length ? small : headings(own, s.title, common, usual)).map((h) => ({ ...h, origin: "heading" as Origin }));
    // A contents page that names only the review of a chapter leaves its beginning to the headings.
    const parts = listed.length && listed[0].page - s.page <= 2 ? listed : [...printed.filter((h) => !listed.length || h.page < listed[0].page), ...listed];
    const list = [...(parts.length && (parts[0].origin !== "toc" || parts[0].page - s.page <= 2) ? parts : [{ title: s.title, page: s.page, origin: s.origin }, ...parts]), ...extra.map((r) => ({ title: r.title, page: r.from, origin: "header" as Origin }))];
    return {
      number: s.number, title: s.title, pageStart: s.page, pageEnd, origin: s.origin, confirmed: titleOnPage(s.title, head) || (at.has(s.page) && detectChapter(head) === s.number),
      sections: list.map((x, j) => ({ title: x.title, pageStart: j === 0 ? s.page : x.page, pageEnd: Math.max(x.page, (list[j + 1]?.page ?? pageEnd + 1) - 1), origin: x.origin, confirmed: titleOnPage(x.title, at.get(x.page)?.text ?? ""), previousTopicIds: [] })),
    };
  });
}
/** After a manager's edit: ends follow from the next start, and every title is looked up on its page again. */
export function settleOutline(chapters: OutlineChapter[], pages: BookPage[]): OutlineChapter[] {
  const at = new Map(pages.map((p) => [p.page, p.text])), lastPage = Math.max(0, ...pages.map((p) => p.page)), list = [...chapters].sort((a, b) => a.number - b.number);
  return list.map((c, i) => {
    const pageEnd = Math.max(c.pageStart, Math.min(c.pageEnd, (list[i + 1]?.pageStart ?? lastPage + 1) - 1)), head = at.get(c.pageStart) ?? "";
    return { ...c, pageEnd, // The number alone is enough for a title read from the book, not for one that a person typed.
      confirmed: titleOnPage(c.title, head) || (c.origin !== "manual" && !!head && detectChapter(head) === c.number), sections: c.sections.map((s, j) => ({ ...s, pageEnd: Math.max(s.pageStart, (c.sections[j + 1]?.pageStart ?? pageEnd + 1) - 1), confirmed: titleOnPage(s.title, at.get(s.pageStart) ?? "") })) };
  });
}
export function outlineIssues(chapters: OutlineChapter[], pages: { page: number; text?: string }[], contents = ""): BookIssue[] {
  const out: BookIssue[] = [], first = Math.min(...pages.map((p) => p.page)), last = Math.max(...pages.map((p) => p.page));
  if (!chapters.length) return [{ level: "block", code: "no_outline", message: "هیچ فصلی در فایل پیدا نشد. فصل‌ها را از روی فهرست کتاب وارد کنید." }];
  if (chapters[0].origin === "header") out.push({ level: "warn", code: "from_headers", message: "فهرست این کتاب شماره صفحه ندارد. فصل‌ها و صفحه‌ها از نام درس در کنار هر صفحه خوانده شده‌اند." });
  if (chapters[0].origin === "heading") out.push({ level: "warn", code: "no_toc", message: "صفحه فهرست خوانده نشد و فصل‌ها از سرفصل صفحه‌ها پیدا شده‌اند. آن‌ها را با فهرست چاپی مقایسه کنید." });
  const missing = contents ? chapters.filter((c) => !titleOnPage(c.title, contents)) : [];
  if (missing.length) out.push({ level: "warn", code: "not_in_contents", message: `عنوان ${missing.length} فصل در صفحه فهرست پیدا نشد: ${missing.map((c) => c.title).join("، ").slice(0, 160)}` });
  // Pages with text that belong to no chapter are not taught from; a person should know which they are.
  const outside = pages.filter((p) => (p.text?.length ?? 0) > 40 && p.page > chapters[0].pageStart && !chapters.some((c) => p.page >= c.pageStart && p.page <= c.pageEnd)).map((p) => p.page).sort((a, b) => a - b);
  if (outside.length) out.push({ level: "warn", code: "pages_outside", message: `صفحه‌های ${outside[0]} تا ${outside[outside.length - 1]} (${outside.length} صفحه) جزو هیچ فصلی نیستند و معلم از آن‌ها درس نمی‌دهد.`, pages: outside.slice(0, 60) });
  chapters.forEach((c, i) => {
    const prev = chapters[i - 1], at = { chapter: c.number };
    if (prev && c.number !== prev.number + 1) out.push({ level: "block", code: "chapter_gap", message: `بعد از فصل ${prev.number} فصل ${c.number} آمده است.`, ...at });
    if (prev && c.pageStart <= prev.pageStart) out.push({ level: "block", code: "page_order", message: `شروع فصل ${c.number} بعد از فصل ${prev.number} نیست.`, ...at });
    if (c.pageStart < Math.max(1, first) || c.pageStart > last) out.push({ level: "block", code: "page_outside", message: `صفحه شروع فصل ${c.number} در فایل نیست.`, ...at });
    else if (!c.confirmed) out.push({ level: "warn", code: "chapter_unconfirmed", message: `عنوان فصل ${c.number} در صفحه ${c.pageStart} پیدا نشد. صفحه را ببینید.`, ...at });
    if (!c.sections.length) out.push({ level: "block", code: "no_sections", message: `فصل ${c.number} هیچ بخشی ندارد.`, ...at });
    if (c.sections.some((s, j) => s.pageStart < c.pageStart || s.pageStart > c.pageEnd || (j > 0 && s.pageStart < c.sections[j - 1].pageStart))) out.push({ level: "block", code: "section_order", message: `صفحه یکی از بخش‌های فصل ${c.number} بیرون از فصل است یا ترتیب ندارد.`, ...at });
    const lost = c.sections.filter((s) => !s.confirmed).length;
    if (lost) out.push({ level: "warn", code: "section_unconfirmed", message: `عنوان ${lost} بخش از فصل ${c.number} در صفحه خودش پیدا نشد.`, ...at });
  });
  return out;
}

// ---------- does the file say what the manager says? ----------
const SUBJECT_FA: Record<SchoolSubject, string> = { math: "ریاضی", arabic: "عربی", english: "انگلیسی" };
export function identityIssues(pages: BookPage[], want: { academicYear: string; grade: number; subject: SchoolSubject | null }): { issues: BookIssue[]; evidence: { years: string[]; printYears: number[]; grades: number[]; subject: SchoolSubject | null; kind: BookKind; title: string | null; code: string | null } } {
  const front = [...pages.slice(0, 8), ...pages.slice(-2)].map((p) => p.text).join("\n"), years = schoolYears(front), printYears = plainYears(front), grades = gradesIn(pages.slice(0, 5).map((p) => p.text).join("\n")), subject = subjectIn(pages.slice(0, 5).map((p) => p.text).join("\n"));
  // Only the cover and the imprint line say what the book is: a pupil's book also mentions its workbook and its teacher's guide.
  const imprint = imprintOf(front), kind = imprint?.kind !== undefined && imprint.kind !== "student_book" ? imprint.kind : bookKind((pages[0]?.text ?? "").slice(0, 300));
  const issues: BookIssue[] = [], start = Number(want.academicYear.slice(0, 4));
  if (kind !== "student_book") issues.push({ level: "block", code: "not_student_book", message: `این فایل ${kind === "workbook" ? "کتاب کار" : "راهنمای معلم"} است، نه کتاب درسی. آن را به‌عنوان منبع کمکی ثبت کنید.` });
  if (years.length && !years.includes(want.academicYear)) issues.push({ level: "block", code: "wrong_year", message: `در فایل سال تحصیلی ${years.join("، ")} نوشته شده است، نه ${want.academicYear}.` });
  else if (!years.length && !printYears.some((y) => y === start || y === start - 1)) issues.push({ level: "warn", code: "year_not_shown", message: printYears.length ? `سال تحصیلی در صفحه‌های اول پیدا نشد. سال‌های نوشته‌شده: ${printYears.join("، ")}.` : "سال تحصیلی یا سال چاپ در صفحه‌های اول پیدا نشد. از روی کتاب بررسی کنید." });
  if (grades.length && !grades.includes(want.grade)) issues.push({ level: "block", code: "wrong_grade", message: `در صفحه‌های اول پایه ${grades.join("، ")} نوشته شده است، نه ${want.grade}.` });
  else if (!grades.length) issues.push({ level: "warn", code: "grade_not_shown", message: "نام پایه در صفحه‌های اول پیدا نشد." });
  if (want.subject && subject && subject !== want.subject) issues.push({ level: "block", code: "wrong_subject", message: `این فایل به کتاب ${SUBJECT_FA[subject]} شبیه است، نه ${SUBJECT_FA[want.subject]}.` });
  else if (want.subject && !subject) issues.push({ level: "warn", code: "subject_not_shown", message: "نام درس در صفحه‌های اول پیدا نشد." });
  return { issues, evidence: { years, printYears, grades, subject, kind, title: imprint?.title ?? null, code: imprint?.code ?? null } };
}

// ---------- passages ----------
export type BookChunk = { content: string; pageStart: number; pageEnd: number; chapter: number; section: number; kind: BlockKind };
const ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"], TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
/** The page's own number, in digits or in words, is not part of a passage. */
export const isPageNumber = (line: string, page: number) => { const s = toLatinDigits(line).toLowerCase().replace(/[^a-z\d]+/g, " ").trim(), w = page < 20 ? ONES[Math.max(0, page)] : page < 100 ? `${TENS[Math.floor(page / 10)]} ${ONES[page % 10]}`.trim() : ""; return s !== "" && !/\p{L}/u.test(line.replace(/[a-z]/gi, "")) && (s === String(page) || (w !== "" && (s === w || s === `${page} ${w}`))); };
/** Passages of a book. One never crosses a page, so its page number is exact, and each knows its section and what kind of block it is. */
export function chunkBook(pages: BookPage[], chapters: OutlineChapter[], size = 900): BookChunk[] {
  const out: BookChunk[] = [];
  let ch: OutlineChapter | null = null, sec = 0, kind: BlockKind = "text", used = 0;
  for (const p of [...pages].sort((a, b) => a.page - b.page)) {
    const c = chapters.find((x) => p.page >= x.pageStart && p.page <= x.pageEnd) ?? null;
    if (c !== ch) { ch = c; sec = 0; kind = "text"; used = 0; }
    if (!ch) continue;
    const cur = ch;
    while (sec + 1 < cur.sections.length && cur.sections[sec + 1].pageStart < p.page) { sec++; kind = "text"; }
    // Exercises go on over the page; an example or a definition ends with it.
    if (kind !== "exercise") kind = "text";
    let buf = "";
    const first = out.length;
    const flush = () => {
      const t = buf.trim(); buf = "";
      if (!t) return;
      const last = out[out.length - 1];
      if (t.length < 60 && out.length > first && last.section === sec && last.kind === kind) last.content += `\n${t}`;
      else if (t.length >= 20) out.push({ content: t, pageStart: p.page, pageEnd: p.page, chapter: cur.number, section: sec, kind });
    };
    const starting = () => cur.sections.findIndex((s, i) => i > sec && s.pageStart === p.page);
    for (const line of p.text.split("\n").flatMap((l) => splitLong(l.trim(), size)).filter((l) => l && !isPageNumber(l, p.page))) {
      const next = starting(), c2 = compactAnswer(line);
      if (next !== -1 && c2.length >= 3 && c2.length < 90 && c2.includes(compactAnswer(cur.sections[next].title))) { flush(); sec = next; kind = "text"; used = 0; }
      const label = blockKind(line);
      if (label) { flush(); kind = label; used = 0; }
      else if ((kind === "example" || kind === "definition") && used > size) { flush(); kind = "text"; }
      if (buf && buf.length + line.length > size) flush();
      buf += (buf ? "\n" : "") + line; used += line.length;
    }
    flush();
    // A heading that could not be found in the text still begins on this page.
    while (sec + 1 < cur.sections.length && cur.sections[sec + 1].pageStart <= p.page) { sec++; kind = "text"; }
  }
  return out;
}

// ---------- earlier topics and earlier editions ----------
const words = (s: string) => new Set(normalizeAnswer(s).split(" ").filter((w) => w.length > 2 && !["درس", "فصل", "lesson", "های", "the", "and", "my"].includes(w)));
const overlap = (a: Set<string>, b: Set<string>) => (a.size && b.size ? [...a].filter((w) => b.has(w)).length / Math.min(a.size, b.size) : 0);
export type EarlierTopic = { id: string; title: string; description: string; chapterNumber: number; chapterTitle: string };
/** Proposes which earlier topics a section continues. A person confirms; an unlinked topic only means that its questions are not reused. */
export function suggestLinks(chapters: OutlineChapter[], earlier: EarlierTopic[]): OutlineChapter[] {
  const best = new Map<string, { c: number; s: number; v: number }>();
  chapters.forEach((c, ci) => c.sections.forEach((s, si) => {
    const mine = words(s.title), chapter = words(c.title);
    for (const t of earlier) {
      const same = overlap(chapter, words(t.chapterTitle)) >= 0.5, v = overlap(mine, words(`${t.title} ${t.description}`)) + (same ? 0.4 : 0) + (same && c.sections.length === 1 ? 0.3 : 0);
      if (v >= 0.65 && v > (best.get(t.id)?.v ?? 0)) best.set(t.id, { c: ci, s: si, v });
    }
  }));
  // The same chapter with parts named differently: what was learned there belongs at least to the beginning of that chapter.
  for (const t of earlier) { if (best.has(t.id)) continue; const ci = chapters.findIndex((c) => words(c.title).size > 0 && words(t.chapterTitle).size > 0 && Math.min(overlap(words(c.title), words(t.chapterTitle)), overlap(words(t.chapterTitle.replace(/^.*?:/, "")), words(c.title))) >= 0.8); if (ci !== -1 && t.chapterNumber === chapters[ci].number) best.set(t.id, { c: ci, s: 0, v: 0 }); }
  return chapters.map((c, ci) => ({ ...c, sections: c.sections.map((s, si) => ({ ...s, previousTopicIds: s.previousTopicIds.length ? s.previousTopicIds : [...best].filter(([, b]) => b.c === ci && b.s === si).map(([id]) => id) })) }));
}
export type EditionDiff = { kind: "added" | "removed" | "renamed" | "moved"; number: number; before: string | null; after: string | null }[];
export function diffOutlines(before: OutlineChapter[], after: OutlineChapter[]): EditionDiff {
  const out: EditionDiff = [], show = (c: OutlineChapter) => `${c.title} (${c.pageStart} تا ${c.pageEnd})`;
  for (const n of [...new Set([...before, ...after].map((c) => c.number))].sort((a, b) => a - b)) {
    const a = before.find((c) => c.number === n), b = after.find((c) => c.number === n);
    if (!a || !b) out.push({ kind: a ? "removed" : "added", number: n, before: a ? show(a) : null, after: b ? show(b) : null });
    else if (compactAnswer(a.title) !== compactAnswer(b.title)) out.push({ kind: "renamed", number: n, before: show(a), after: show(b) });
    else if (a.pageStart !== b.pageStart || a.pageEnd !== b.pageEnd) out.push({ kind: "moved", number: n, before: show(a), after: show(b) });
  }
  return out;
}
