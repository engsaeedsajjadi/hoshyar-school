/**
 * Reads the official textbook catalog. The site was not reachable over a valid
 * HTTPS connection while this was written, so nothing here depends on one exact
 * page layout: links and labelled fields are recognised by their words, and
 * whatever is not written on a page stays unknown instead of being filled in.
 */
import { bookCodeIn, bookKind, editionIn, gradesIn, levelIn, schoolYears, SCHOOL_SUBJECTS, subjectIn, type BookKind, type SchoolSubject } from "@/domain/book-identity";
import { normalizeScript } from "@/domain/text";
import type { CatalogDownload } from "../db/schema";
import { OFFICIAL_HOSTS, OfficialFetchError, officialGet, robotsOf, type OfficialRequest } from "./official-http";

export type FoundBook = { pageUrl: string; title: string; subject: SchoolSubject; grade: number; academicYear: string | null; level: string | null; bookCode: string | null; publisher: string | null; edition: string | null; kind: BookKind; downloads: CatalogDownload[] };
export type Discovery = { books: FoundBook[]; pagesRead: number; stoppedEarly: boolean };
export interface TextbookSourceAdapter {
  readonly name: string;
  discover(want: { grade: number; academicYear: string }, ctx: { request: OfficialRequest; onPage?: (n: number, url: string) => Promise<void> }): Promise<Discovery>;
}

// ---------- small HTML reader ----------
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", zwnj: "\u200c", laquo: "«", raquo: "»" };
const decode = (s: string) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (all, d, x, n) => { const c = d ? Number(d) : x ? parseInt(x, 16) : 0; return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ENTITIES[(n ?? "").toLowerCase()] ?? all; });
const visible = (html: string) => decode(html.replace(/<!--[\s\S]*?-->|<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, " ").replace(/<(?:br|\/?(?:p|div|li|tr|td|th|h[1-6]|section|article|dd|dt|dl|ul|ol|table|header|footer|nav))\b[^>]*>/gi, "\n").replace(/<[^>]+>/g, " ")).replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
export type Link = { url: string; text: string };
export function readPage(html: string, base: string): { title: string; text: string; links: Link[] } {
  const attr = (s: string, n: string) => decode(new RegExp(`\\b${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(s)?.slice(1).find((x) => x !== undefined) ?? "");
  const links: Link[] = [];
  for (const m of html.replace(/<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1>/gi, " ").matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = attr(m[1], "href").trim();
    if (!href || /^(?:#|javascript:|mailto:|tel:|data:)/i.test(href)) continue;
    try { const u = new URL(href, base); u.hash = ""; links.push({ url: u.href, text: (visible(m[2]) || attr(m[1], "title") || attr(m[2], "alt")).replace(/\n/g, " ") }); } catch { /* not an address */ }
  }
  const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1] ?? "", title = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "";
  return { title: visible(h1).replace(/\n/g, " ") || visible(title).replace(/\n/g, " ").split(/\s[|»-]\s/)[0].trim(), text: visible(html), links };
}

const field = (text: string, names: string) => new RegExp(`(?:^|\\n)\\s*(?:${names})\\s*[:：]\\s*\\n?\\s*([^\\n]{2,160})`).exec(text)?.[1].trim() ?? null;
const isPdf = (l: Link) => /\.pdf(?:$|\?)/i.test(l.url) || (/دانلود|دریافت|download/i.test(l.text) && /pdf|پی\s*دی\s*اف|فایل/i.test(l.text));
/** One book page. Null when it does not show a grade and one of the three subjects. */
export function readBook(html: string, url: string): FoundBook | null {
  const p = readPage(html, url), subject = subjectIn(p.title), grades = gradesIn(p.title), grade = grades.length === 1 ? grades[0] : gradesIn(field(p.text, "پایه(?: تحصیلی)?|مقطع|دوره و پایه") ?? "")[0];
  if (!subject || !grade) return null;
  const years = schoolYears(`${field(p.text, "سال تحصیلی|سال چاپ|سال") ?? ""}\n${p.title}`), all = years.length ? years : schoolYears(p.text);
  const downloads = p.links.filter(isPdf).filter((l, i, a) => a.findIndex((x) => x.url === l.url) === i).map((l) => ({ url: l.url, label: l.text.slice(0, 160) }));
  // Several different years on one page prove nothing about this book.
  return { pageUrl: url, title: p.title.slice(0, 200), subject, grade, academicYear: all.length === 1 ? all[0] : null, level: levelIn(p.text), bookCode: bookCodeIn(field(p.text, "کد(?: کتاب| درسی)?") ? `کد: ${field(p.text, "کد(?: کتاب| درسی)?")}` : p.text), publisher: field(p.text, "ناشر|انتشارات"), edition: field(p.text, "نوبت چاپ|چاپ|ویرایش") ?? editionIn(p.text), kind: bookKind(p.title), downloads };
}
/** The file of the whole book. When the page offers several files and does not say which one is whole, a person must choose. */
export function wholeBook(downloads: CatalogDownload[]): CatalogDownload | null {
  if (downloads.length === 1) return downloads[0];
  const whole = downloads.filter((d) => /کامل|کل\s*کتاب|تمام\s*کتاب|یکجا|full|complete/i.test(normalizeScript(d.label)));
  return whole.length === 1 ? whole[0] : null;
}

const START = ["/", "/advanced-search2"];
const MAX_PAGES = 40;
export class OfficialTextbookSourceAdapter implements TextbookSourceAdapter {
  readonly name = "chap.sch.ir";
  constructor(private host = OFFICIAL_HOSTS[0], private pause = 1000) {}
  /** 0: the page of a wanted book. 1: a list for this grade or year. 2: other list pages. null: not worth opening. */
  private rank(l: Link, grade: number, year: string): number | null {
    const u = new URL(l.url);
    if (!OFFICIAL_HOSTS.includes(u.hostname) || u.protocol !== "https:" || /\.(?:pdf|zip|rar|jpe?g|png|gif|docx?|mp[34]|exe)$/i.test(u.pathname) || /log(?:in|out)|register|user|cart|print|feed|rss/i.test(u.pathname)) return null;
    const g = gradesIn(l.text), y = schoolYears(l.text), subject = subjectIn(l.text);
    if (y.length && !y.includes(year)) return null;
    if (g.length && !g.includes(grade)) return null;
    if (subject && g.includes(grade)) return 0;
    if (g.includes(grade) || y.includes(year)) return 1;
    if (/advanced-search/i.test(u.pathname) || /کتاب\s*های?\s*درسی|جستجوی?\s*کتاب|متوسطه\s*اول|دوره\s*اول/.test(normalizeScript(l.text))) return 2;
    return null;
  }
  async discover(want: { grade: number; academicYear: string }, ctx: { request: OfficialRequest; onPage?: (n: number, url: string) => Promise<void> }): Promise<Discovery> {
    const robots = await robotsOf(this.host, ctx.request), wait = Math.max(this.pause, robots.delayMs), key = (u: string) => u.replace(/^https:\/\/www\./, "https://"), seen = new Set<string>(), queue: { url: string; rank: number }[] = START.map((p) => ({ url: `https://${this.host}${p}`, rank: 1 })), books: FoundBook[] = [];
    let n = 0, refused = 0;
    while (queue.length && n < MAX_PAGES) {
      queue.sort((a, b) => a.rank - b.rank);
      const { url } = queue.shift()!;
      if (seen.has(key(url))) continue;
      seen.add(key(url));
      const u = new URL(url);
      if (!robots.allows(u.pathname + u.search)) { refused++; continue; }
      if (n) await new Promise((r) => setTimeout(r, wait));
      n++;
      await ctx.onPage?.(n, url);
      let r;
      try { r = await officialGet(url, { ...ctx.request, maxBytes: 3_000_000, headers: { Accept: "text/html" } }); }
      // One missing page does not end the search; a closed door or a broken connection does.
      catch (e) { if (e instanceof OfficialFetchError && e.code === "http_status") continue; throw e; }
      if (!/html/i.test(r.headers["content-type"] ?? "")) continue;
      const html = r.body.toString("utf8"), book = readBook(html, r.url);
      if (book && book.grade === want.grade) { books.push(book); continue; }
      for (const l of readPage(html, r.url).links) { const rank = this.rank(l, want.grade, want.academicYear); if (rank !== null && !seen.has(key(l.url))) queue.push({ url: l.url, rank }); }
    }
    if (!n && refused) throw new OfficialFetchError("robots_disallowed", { path: START.join(" ") });
    return { books: books.filter((b) => SCHOOL_SUBJECTS.includes(b.subject)), pagesRead: n, stoppedEarly: queue.some((q) => !seen.has(key(q.url))) };
  }
}
