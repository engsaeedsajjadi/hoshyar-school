import { toLatinDigits } from "./text";

export type PageInput = { page: number; text: string; chapterId: string | null; topicId: string | null };
export type Chunk = { content: string; pageStart: number; pageEnd: number; chapterId: string | null; topicId: string | null };

/** Cuts pages into passages of about `size` characters at paragraph or sentence ends. A passage never crosses a chapter or topic. */
export function chunkPages(pages: PageInput[], size = 900): Chunk[] {
  const out: Chunk[] = [];
  let cur: Chunk | null = null;
  const flush = () => { if (cur && cur.content.trim().length >= 20) out.push({ ...cur, content: cur.content.trim() }); cur = null; };
  for (const p of pages) {
    if (cur && ((cur as Chunk).chapterId !== p.chapterId || (cur as Chunk).topicId !== p.topicId)) flush();
    for (const para of p.text.split(/\n\s*\n/).flatMap((x) => splitLong(x.trim(), size)).filter(Boolean)) {
      if (cur && (cur as Chunk).content.length + para.length > size) flush();
      if (!cur) cur = { content: "", pageStart: p.page, pageEnd: p.page, chapterId: p.chapterId, topicId: p.topicId };
      const c: Chunk = cur;
      c.content += (c.content ? "\n" : "") + para;
      c.pageEnd = p.page;
    }
  }
  flush();
  return out;
}
export function splitLong(s: string, size: number): string[] {
  if (s.length <= size) return [s];
  const out: string[] = [];
  let cur = "";
  for (const part of s.split(/(?<=[.!?؟\n])\s*/)) {
    if (cur && cur.length + part.length > size) { out.push(cur); cur = ""; }
    cur += (cur ? " " : "") + part;
    while (cur.length > size) { out.push(cur.slice(0, size)); cur = cur.slice(size); }
  }
  if (cur) out.push(cur);
  return out;
}

const ORDINALS: Record<string, number> = { اول: 1, یکم: 1, دوم: 2, سوم: 3, چهارم: 4, پنجم: 5, ششم: 6, هفتم: 7, هشتم: 8, نهم: 9, دهم: 10, یازدهم: 11, دوازدهم: 12 };
const ARABIC: [RegExp, number][] = [[/الحادی ?عشر/, 11], [/الثانی ?عشر/, 12], [/الثالث ?عشر/, 13], [/الرابع ?عشر/, 14], [/الخامس ?عشر/, 15], [/السادس ?عشر/, 16], [/السابع ?عشر/, 17], [/الثامن ?عشر/, 18], [/التاسع ?عشر/, 19], [/الاول/, 1], [/الثانی/, 2], [/الثالث/, 3], [/الرابع/, 4], [/الخامس/, 5], [/السادس/, 6], [/السابع/, 7], [/الثامن/, 8], [/التاسع/, 9], [/العاشر/, 10]];

/** Chapter number announced in the first lines of a page: «فصل ۳», «درس پنجم», "Lesson 4", «الدرس الثالث» */
export function detectChapter(pageText: string): number | null {
  const head = toLatinDigits(pageText.slice(0, 220)).replace(/[\u064B-\u0652\u0670\u0640]/g, "").replace(/[يى]/g, "ی").replace(/[أإآ]/g, "ا").replace(/\u200c/g, " ");
  const en = /\b(?:lesson|unit|chapter)\s*(\d{1,2})\b/i.exec(head);
  if (en) return Number(en[1]);
  const ar = /الدرس\s+([^\n:]{3,20})/.exec(head);
  if (ar) for (const [re, n] of ARABIC) if (re.test(ar[1])) return n;
  const fa = /(?:فصل|درس|بخش)\s*[:‌ـ-]?\s*(\d{1,2}|[آ-ی]+)/.exec(head);
  if (fa) return /^\d/.test(fa[1]) ? Number(fa[1]) : ORDINALS[fa[1]] ?? null;
  return null;
}

/** Spreads detected chapter starts forward over the pages that follow; a number that jumps backwards is a mention, not a start. */
export function assignChapters(pages: { page: number; text: string }[], known: Set<number>): (number | null)[] {
  let current: number | null = null;
  return pages.map((p) => {
    // A contents page names many chapters at once.
    const mentions = (toLatinDigits(p.text).match(/(?:فصل|درس|Lesson)\s*\d{1,2}/g) ?? []).length;
    const n = mentions > 3 ? null : detectChapter(p.text);
    if (n !== null && known.has(n) && (current === null || n > current) && n - (current ?? 0) <= 3) current = n;
    return current;
  });
}
