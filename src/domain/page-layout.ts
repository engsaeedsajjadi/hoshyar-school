/**
 * Pieces of text with their places on a page → lines in reading order.
 *
 * Persian and Arabic schoolbooks store the pieces of a line from left to right,
 * so taken as they come the words are in the wrong order. Titles with a shadow
 * are stored twice, and the lesson's name stands sideways at the edge of the page.
 */
import { cleanBookText, type Line } from "./book-text";

/** `transform` as PDF gives it: a, b, c, d, x, y */
export type Piece = { str: string; transform: number[]; width: number; height: number; dir?: string; hasEOL?: boolean };
type Part = { s: string; x: number; y: number; w: number; size: number; turn: number };

const RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/g, LTR = /[A-Za-z\u00C0-\u024F]/g, DIGIT = /[0-9۰-۹٠-٩]/;
const many = (s: string, re: RegExp) => s.match(re)?.length ?? 0;
const MARKS = /^[\u064B-\u065F\u0670\u06D6-\u06ED]+$/;

/** Shadowed titles that were stored as one doubled piece: «WelcomeWelcome» */
const once = (s: string) => /^(.{4,}?)\s*(?:\1\s*)+$/u.exec(s)?.[1].trim() ?? s;
/**
 * Some fonts store the joined letters «لا» the wrong way round («تالش» for «تلاش»).
 * «اال» is never right. The list holds only words that are no word the other
 * way round: «مثلا» is left out because of «مثال», «طلاب» because of «طالب».
 */
const LAM = "تلاش|علامت|علامتگذاری|علامتدار|لازم|اسلام|اسلامی|کلاس|همکلاسی|اطلاعات|اطلاع|اصلاح|علاوه|میلادی|میلاد|طلایی|معادلات|جملات|مشکلات|اختلاف|استدلال|دلایل|بلافاصله|ولایت|اصلا|کاملا|غلاف|ملاقات|تعطیلات|تحصیلات|سیلاب|گیلاس|گلاب|پلاک|تلاوت|غلام|ملاحظه|ملاحظات".split("|");
const WRONG = new Map(LAM.map((w) => [w.replace("لا", "ال"), w]));
/** With an ending attached: «اسالمیمان» */
const LONG = [...WRONG.keys()].filter((w) => w.length >= 5);
export function repairLamAlef(s: string): string {
  return s.replace(/(?<=\p{L}[\u064B-\u0652]*)اال|(?<!\p{L})اال(?=[\u064B-\u0652]*\p{L})/gu, "الا").replace(/[آ-یيك]+/g, (w) => { const k = w.replace(/ي/g, "ی").replace(/ك/g, "ک"); return WRONG.get(k) ?? LONG.reduce<string | null>((r, x) => r ?? (k.startsWith(x) ? WRONG.get(x)! + w.slice(x.length) : null), null) ?? w; });
}
const tidy = (s: string) => {
  let t = s.replace(/(?<=^|\s)[Üü](?=\s)/g, "–").replace(/\([Üü]\)/g, "(✓)");
  // A vowel mark never begins a word: one that slipped over the space goes back to the word before it.
  t = t.replace(/(?<=\p{L}[\u064B-\u0655\u0670\u0640]*)\s+([\u064B-\u0655\u0670]+)(?=\p{L})/gu, "$1 ").replace(/(?<=\p{L}[\u064B-\u0655\u0670\u0640]*)\s+(?=[\u064B-\u0655\u0670])/gu, "").replace(/^\s*[\u064B-\u0655\u0670\s]+$/, "");
  if (many(t, RTL) > many(t, LTR)) t = repairLamAlef(t.replace(/\)\s*([^()\n]{1,120}?)\s*\(/g, (m, inner: string, at: number) => (/\([^)]*$/.test(t.slice(0, at)) ? m : `(${inner})`)));
  return once(cleanBookText(t));
};

function joinLine(parts: Part[]): string {
  const all = parts.map((p) => p.s).join(""), rtl = many(all, RTL) > many(all, LTR);
  let order = parts;
  if (rtl) {
    // Right to left by place. A run of Latin letters, digits and signs inside the line keeps its own direction.
    // A vowel mark is stored beside its letter and must stay behind it.
    const groups: Part[][] = [];
    for (const p of parts) { if (MARKS.test(p.s.trim()) && groups.length) groups[groups.length - 1].push(p); else groups.push([p]); }
    const sorted = groups.map((g, i) => ({ g, i })).sort((a, b) => b.g[0].x - a.g[0].x || a.i - b.i).map((v) => v.g);
    order = [];
    for (let i = 0; i < sorted.length; ) {
      const own = (g: Part[]) => !g.some((p) => many(p.s, RTL) - many(p.s, /[٠-٩۰-۹،؛؟]/g) > 0);
      let j = i;
      while (j < sorted.length && own(sorted[j])) j++;
      if (j === i) { order.push(...sorted[i++]); continue; }
      const run = sorted.slice(i, j), text = run.flat().map((p) => p.s).join("");
      // Only marks and blanks between two words are part of the sentence; anything with a letter or a digit reads left to right.
      const first = run.findIndex((g) => g.some((p) => DIGIT.test(p.s) || many(p.s, LTR))), last = run.findLastIndex((g) => g.some((p) => DIGIT.test(p.s) || many(p.s, LTR)));
      if (!DIGIT.test(text) && !many(text, LTR)) order.push(...run.flat());
      else order.push(...run.slice(0, first).flat(), ...run.slice(first, last + 1).reverse().flat(), ...run.slice(last + 1).flat());
      i = j;
    }
  }
  let out = "", prev: Part | null = null;
  for (const p of order) {
    if (prev && out && !/\s$/.test(out) && !/^\s/.test(p.s) && !MARKS.test(p.s)) {
      const gap = p.x >= prev.x ? p.x - (prev.x + prev.w) : prev.x - (p.x + p.w);
      if (gap > prev.size * 0.22) out += " ";
    }
    out += p.s; prev = p;
  }
  return out;
}

export function pageLines(pieces: Piece[], pageHeight: number): Line[] {
  const lines: Line[] = [], seen: Part[] = [], sideways: Part[] = [];
  let cur: Part[] = [];
  const end = () => {
    const text = tidy(joinLine(cur));
    if (text) {
      const size = Math.max(...cur.filter((p) => p.s.trim()).map((p) => p.size));
      lines.push({ text, size: Math.round(size * 10) / 10, y: Math.round((1 - cur[0].y / (pageHeight || 1)) * 1000) / 1000 });
    }
    cur = [];
  };
  for (const it of pieces) {
    const [a, b, , , x, y] = it.transform, size = it.height || Math.hypot(a, b) || 1, turn = Math.round((Math.atan2(b, a) * 180) / Math.PI / 90) * 90;
    if (it.str) {
      // Along a sideways line the "x" of a piece runs up the page.
      const p: Part = Math.abs(turn) === 90 ? { s: it.str, x: turn > 0 ? y : -y, y: x, w: it.width, size, turn } : { s: it.str, x, y, w: it.width, size, turn };
      const blank = !it.str.trim(), twice = !blank && seen.some((q) => q.s === p.s && q.turn === p.turn && Math.abs(q.x - p.x) < size * 0.35 && Math.abs(q.y - p.y) < size * 0.35);
      if (!twice && Math.abs(turn) === 90) { if (!blank) { sideways.push(p); seen.push(p); } }
      else if (!twice) {
        const last = cur.findLast((q) => q.s.trim());
        // Blanks carry no reliable size or place of their own.
        if (last && !blank && (last.turn !== turn || Math.abs(last.y - p.y) > Math.max(last.size, size) * 0.5)) end();
        if (!blank || cur.length) cur.push(blank && last ? { ...p, y: last.y, size: last.size, turn: last.turn } : p);
        if (!blank) seen.push(p);
      }
    }
    if (it.hasEOL) end();
  }
  end();
  // Names standing sideways are often stored letter by letter; pieces on one line are put together by place.
  const rows: Part[][] = [];
  for (const p of sideways) { const r = rows.find((q) => q[0].turn === p.turn && Math.abs(q[0].y - p.y) < Math.max(q[0].size, p.size) * 0.4); if (r) r.push(p); else rows.push([p]); }
  for (const r of rows) { const text = tidy(joinLine(r.sort((a, b) => a.x - b.x))); if (text) lines.push({ text, size: Math.round(Math.max(...r.map((p) => p.size)) * 10) / 10, y: 0, side: true }); }
  return lines;
}
/** Text of the page without the sideways name of the lesson */
export const linesText = (lines: Line[]) => lines.filter((l) => !l.side).map((l) => l.text).join("\n");
