/**
 * Pieces of text with their places on a page → lines in reading order.
 *
 * Persian and Arabic schoolbooks store the pieces of a line from left to right,
 * so taken as they come the words are in the wrong order. Titles with a shadow
 * are stored twice, and the lesson's name stands sideways at the edge of the page.
 */
import { toLatinDigits } from "./text";
import { blockKind, cleanBookText, type Line } from "./book-text";

/** `transform` as PDF gives it: a, b, c, d, x, y */
export type Piece = { str: string; transform: number[]; width: number; height: number; dir?: string; hasEOL?: boolean };
export type Glyph = { s: string; x: number; y: number; w: number; size: number; turn: number; run: number; font: string; /** degrees by which a title stands slanted */ tilt?: number };
export type Rule = { x: number; w: number; y: number };
/** The steep stroke of a root sign: its right end, top and bottom */
export type Hook = { x: number; top: number; bottom: number };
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

// ---------- letter by letter ----------
type Cell = Glyph & { /** a fraction, a root or a power that is already written out */ math?: boolean };
const VOWEL = /[\u064B-\u0650\u0652\u0670]/g, STRONG = /[\u05D0-\u064A\u066E-\u06D5\u06EE\u06EF\u06FA-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;
const isRtl = (s: string) => STRONG.test(s) && !/^[٠-٩۰-۹،؛؟٪٫٬]+$/.test(s), right = (g: Glyph) => g.x + g.w;
const SWAP: Record<string, string> = { "(": ")", ")": "(", "[": "]", "]": "[", "{": "}", "}": "{", "«": "»", "»": "«", "<": ">", ">": "<" };
const OPEN = "([{", CLOSE = ")]}";

/** Puts every separately drawn vowel mark behind the letter it stands on. */
function placeMarks(all: Glyph[]): Glyph[] {
  const base: { g: Glyph; letters: string[] }[] = [], marks: Glyph[] = [];
  for (const g of all) {
    if (MARKS.test(g.s)) { marks.push(g); continue; }
    // One printed shape can hold several letters («لا», «شر»), each with its own mark.
    base.push({ g, letters: isRtl(g.s) ? g.s.match(/[^\u064B-\u065F\u0670\u06D6-\u06ED][\u064B-\u065F\u0670\u06D6-\u06ED]*/gu) ?? [g.s] : [g.s] });
  }
  const letters = base.filter((b) => isRtl(b.g.s) && b.g.s !== "ـ");
  for (const m of marks) {
    // A mark without a width is drawn from its left edge.
    const c = m.x + (m.w || m.size * 0.24) / 2;
    let best: (typeof letters)[number] | null = null, far = m.size * 0.45;
    for (const b of letters) {
      const dy = m.y - b.g.y;
      if (Math.abs(dy) > b.g.size * 0.8) continue;
      const d = Math.max(0, b.g.x - c, c - right(b.g)) + Math.abs(dy) * 0.15;
      if (d < far) { far = d; best = b; }
    }
    if (!best) continue;
    const n = best.letters.length, at = Math.min(n - 1, Math.max(0, Math.floor(((right(best.g) - c) / (best.g.w || 1)) * n))), vowels = m.s.match(VOWEL) ?? [];
    const put = (i: number, s: string) => { for (const x of s) if (!best!.letters[i].includes(x)) best!.letters[i] += x; };
    // Two vowels drawn as one shape stand on two letters; they are stored from left to right.
    if (vowels.length > 1 && n > 1) { put(0, vowels.at(-1)!); put(n - 1, vowels[0]!); if (m.s.includes("\u0651")) put(at, "\u0651"); }
    else put(at, m.s);
  }
  // Some joined shapes carry a sukun of their own although the printed letter has a vowel.
  return base.map(({ g, letters: l }) => ({ ...g, s: l.map((x) => (x.includes("\u0652") && /[\u064B-\u0650]/.test(x) ? x.replace(/\u0652/g, "") : x)).join("") }));
}
/** Fonts differ in whether «(» means the shape or the beginning of the bracket. From here on it is always the shape. */
function bracketShapes(all: Glyph[]): Glyph[] {
  const votes = new Map<string, number>(), rows = new Map<string, Glyph[]>();
  for (const g of all) if (g.s in SWAP && g.s !== "<" && g.s !== ">") { const k = `${g.font}|${Math.round(g.y)}`; rows.set(k, [...(rows.get(k) ?? []), g]); }
  const forced = new Map<Glyph, string>();
  let sum = 0;
  for (const r of rows.values()) {
    const l = r.reduce((a, b) => (b.x < a.x ? b : a)), e = r.reduce((a, b) => (right(b) > right(a) ? b : a));
    if (l === e) continue;
    if (l.s === e.s) { if (r.length === 2 && all.some((g) => /[\p{N}A-Za-z]$/u.test(g.s) && Math.abs(g.y - e.y) < 1 && Math.abs(e.x - right(g)) < e.size * 0.3)) { forced.set(l, "«»".includes(l.s) ? "«" : "("); forced.set(e, "«»".includes(l.s) ? "»" : ")"); } continue; }
    const v = "([{«".includes(l.s) ? 1 : -1; votes.set(l.font, (votes.get(l.font) ?? 0) + v); sum += v;
  }
  return all.map((g) => forced.has(g) ? { ...g, s: forced.get(g)! } : (g.s in SWAP && (votes.get(g.font) || sum || -1) < 0 ? { ...g, s: SWAP[g.s] } : g));
}
/** Small raised digits become powers, bars with something above and below become fractions, and roofed numbers become roots. */
function writeMath(all: Glyph[], rules: Rule[], hooks: Hook[]): Cell[] {
  const dashes = new Map<number, number>();
  for (const g of all) if (g.s === "ـ") dashes.set(g.run, (dashes.get(g.run) ?? 0) + 1);
  // A long row of joining strokes is a gap to fill in.
  let cells: Cell[] = all.map((g) => ({ ...g, s: g.s === "ـ" && dashes.get(g.run)! > 4 ? "_" : g.s }));
  const plain = (g: Cell) => !isRtl(g.s) && g.s.trim() !== "", joinable = (g: Cell) => plain(g) && /[\p{L}\p{N})\]}|]$/u.test(g.s);
  const raised = cells.filter((g) => plain(g) && /^[\p{N}A-Za-z+\-−]$/u.test(g.s)), power = new Map<Cell, Cell[]>(), gone = new Set<Cell>();
  for (const g of raised.sort((a, b) => a.x - b.x)) {
    let on: Cell | undefined;
    for (const b of cells) if (b !== g && !gone.has(b) && joinable(b) && b.size > g.size * 1.2 && g.y - b.y > b.size * 0.2 && g.y - b.y < b.size * 0.75 && right(b) - g.x < b.size * 0.2 && g.x - right(b) < b.size * 0.25 + (power.get(b)?.length ?? 0) * g.size * 0.6 && (!on || b.x > on.x)) on = b;
    if (on) { power.set(on, [...(power.get(on) ?? []), g]); gone.add(g); }
  }
  for (const [b, p] of power) { const e = p.map((x) => x.s).join(""); b.s += e.length > 1 ? `^{${e}}` : `^${e}`; b.w = Math.max(b.w, right(p.at(-1)!) - b.x); b.math = true; }
  cells = cells.filter((g) => !gone.has(g));
  // Some bars are typed as underscores.
  const typed: (Rule & { of: Cell[] })[] = [];
  for (const g of cells.filter((c) => /^[_ـ]$/.test(c.s)).sort((a, b) => b.y - a.y || a.x - b.x)) { const l = typed.at(-1); if (l && Math.abs(l.y - g.y) < 0.5 && g.x - (l.x + l.w) < 1) { l.w = right(g) - l.x; l.of.push(g); } else typed.push({ x: g.x, w: g.w, y: g.y, of: [g] }); }
  const write = (inside: Cell[]) => joinCells(inside.sort((a, b) => a.x - b.x), false).replace(/\s+/g, "");
  for (const r of [...rules.map((x) => ({ ...x, of: [] as Cell[] })), ...typed].sort((a, b) => a.w - b.w)) {
    const over = cells.filter((g) => !r.of.includes(g) && g.s.trim() && g.x + g.w / 2 > r.x - 1.5 && g.x + g.w / 2 < r.x + r.w + 1.5), em = (l: Cell[]) => Math.max(...l.map((g) => g.size)), root = r.of.length ? undefined : hooks.find((h) => Math.abs(h.x - r.x) < 0.8 && Math.abs(h.top - r.y) < 0.8);
    const below = over.filter((g) => g.y < r.y && r.y - g.y < g.size * 1.25);
    if (!below.length || !below.every(plain) || !below.some((g) => /[\p{L}\p{N}]/u.test(g.s))) continue;
    const drop = (used: Cell[], s: string, y: number) => { cells = cells.filter((g) => !used.includes(g) && !r.of.includes(g)); cells.push({ ...used[0], s, x: root ? r.x - em(used) * 0.6 : r.x, w: root ? r.w + em(used) * 0.6 : r.w, y, size: em(used), math: true }); };
    if (root) { const l = below.filter((g) => g.y >= root.bottom - g.size * 0.3); if (l.length) drop(l, `\\sqrt{${write(l)}}`, l[0].y); continue; }
    const above = over.filter((g) => g.y > r.y && g.y - r.y < g.size * 0.75), low = below.filter((g) => r.y - g.y > g.size * 0.45);
    // The line under a word or an answer to fill in has nothing close on both sides.
    if (!above.length || !low.length || low.length !== below.length || !above.every(plain) || !above.some((g) => /[\p{L}\p{N}]/u.test(g.s)) || above.length + low.length > 24) continue;
    const used = [...above, ...low], wide = Math.max(...[above, low].map((l) => Math.max(...l.map(right)) - Math.min(...l.map((g) => g.x))));
    // A line of a table is longer than the numbers above and below it.
    if (r.w > wide + em(used) * 0.9) continue;
    // Numbers that stand apart are the marks of an axis.
    if ([above, low].some((l) => { const o = [...l].sort((a, b) => a.x - b.x); return o.some((g, i) => i > 0 && g.x - right(o[i - 1]) > g.size * 1.4); })) continue;
    drop(used, `\\frac{${write(above)}}{${write(low)}}`, r.y - em(used) * 0.25);
  }
  // Tall brackets are built of three pieces; what stands between them is a column, such as the coordinates of a point.
  const tall = (codes: string) => cells.filter((g) => codes.includes(g.s)).sort((a, b) => b.y - a.y);
  for (const [l, rr, kind] of [["\uf8ee\uf8ef\uf8f0", "\uf8f9\uf8fa\uf8fb", "b"], ["\uf8eb\uf8ec\uf8ed", "\uf8f6\uf8f7\uf8f8", "p"]] as const) {
    for (const top of tall(l[0])) {
      const foot = tall(l[2]).filter((g) => Math.abs(g.x - top.x) < 1 && g.y < top.y)[0], end = tall(rr[0]).filter((g) => Math.abs(g.y - top.y) < 2 && g.x > top.x).sort((a, b) => a.x - b.x)[0], close = foot && end && tall(rr[2]).find((g) => Math.abs(g.y - foot.y) < 2 && Math.abs(g.x - end.x) < 1);
      if (!foot || !end || !close || end.x - top.x > 90) continue;
      const box = cells.filter((g) => g.x > top.x - 1 && right(g) < right(end) + 1 && g.y < top.y + top.size * 0.9 && g.y > foot.y - foot.size * 0.6), inside = box.filter((g) => !(l + rr).includes(g.s) && g.s.trim()), rows: Cell[][] = [];
      for (const g of inside.sort((a, b) => b.y - a.y)) { const last = rows.at(-1); if (last && Math.abs(last[0].y - g.y) < g.size * 0.4) last.push(g); else rows.push([g]); }
      cells = cells.filter((g) => !box.includes(g));
      cells.push({ ...top, s: rows.length ? `\\begin{${kind}matrix}${rows.map(write).join("\\\\")}\\end{${kind}matrix}` : kind === "b" ? "[ ]" : "( )", w: right(end) - top.x, y: (top.y + foot.y) / 2 + top.size * 0.1, math: true });
    }
  }
  return cells;
}
/** One stretch of a line, given from left to right */
function joinCells(cells: Cell[], rtl: boolean): string {
  const gapped = (l: Cell[], turned: boolean) => { let out = "", prev: Cell | null = null; for (const g of l) { if (!g.s.trim()) { if (out && !out.endsWith(" ")) out += " "; continue; } if (prev && !out.endsWith(" ")) { const gap = turned ? prev.x - right(g) : g.x - right(prev); if (gap > Math.min(prev.size, g.size) * (turned ? 0.3 : 0.22)) out += " "; } out += g.s; prev = g; } return out; };
  if (!rtl) return gapped(cells, false);
  const seq = [...cells].reverse(), order: { l: Cell[]; own: boolean }[] = [];
  for (let i = 0; i < seq.length; ) {
    if (isRtl(seq[i].s) || /[،؛؟]/.test(seq[i].s)) { order.push({ l: [seq[i++]], own: false }); continue; }
    let j = i + 1;
    while (j < seq.length && !isRtl(seq[j].s) && !/[،؛؟]/.test(seq[j].s) && !(seq[j].s.trim() && seq[j - 1].s.trim() && seq[j - 1].x - right(seq[j]) > seq[j].size * 1.2)) j++;
    let run = seq.slice(i, j).reverse();
    i = j;
    // Marks and single brackets at the ends belong to the sentence around, not to the number or formula.
    const before: Cell[] = [], after: Cell[] = [], lone = (side: "l" | "r") => { let d = 0; for (const g of side === "l" ? run : [...run].reverse()) { if (g.math && !/^[()[\]{}]/.test(g.s)) continue; const c = g.s[0], up = side === "l" ? OPEN : CLOSE, down = side === "l" ? CLOSE : OPEN; if (up.includes(c)) d++; else if (down.includes(c) && --d === 0) return false; } return d > 0; };
    for (;;) { const g = run[0]; if (g && (/^[\s.:!«»"'…•■]+$/.test(g.s) || (OPEN.includes(g.s) && lone("l")) || CLOSE.includes(g.s))) after.push(run.shift()!); else break; }
    for (;;) { const g = run.at(-1); if (g && (/^[\s.:!«»"'…•■]+$/.test(g.s) || (CLOSE.includes(g.s) && lone("r")) || OPEN.includes(g.s))) before.push(run.pop()!); else break; }
    if (run.length && !run.some((g) => /[\p{L}\p{N}]/u.test(g.s))) { before.push(...run.reverse()); run = []; }
    const single = (g: Cell) => ({ l: [{ ...g, s: SWAP[g.s] ?? g.s }], own: false });
    order.push(...before.map(single)); if (run.length) order.push({ l: run, own: true }); order.push(...after.reverse().map(single));
  }
  let out = "", edge: number | null = null, size = 0;
  for (const { l, own } of order) {
    const text = own ? gapped(l, false) : l[0].s;
    if (!text.trim()) { if (out && !out.endsWith(" ")) out += " "; edge = null; continue; }
    const r = Math.max(...l.map(right));
    if (edge !== null && !out.endsWith(" ") && edge - r > Math.min(size, l[0].size) * 0.3) out += " ";
    out += text; edge = Math.min(...l.map((g) => g.x)); size = l[0].size;
  }
  return out;
}
const neat = (s: string) => once(cleanBookText(toLatinDigits(s).replace(/[\uE000-\uF8FF]/g, "").replace(/(?<![\p{L}\p{M}])\u200c+|\u200c+(?!\p{L})/gu, "").replace(/ٵ/g, "أ").replace(/(?<=[\da-z)}_]) ?\* ?(?=[\da-z(_\\])/gi, "×").replace(/_{4,}/g, "____").replace(/(ـ+)([\u064B-\u065F\u0670]+)/g, "$2$1").replace(/(?<=^|\s)[Üü](?=\s)/g, "–").replace(/\([Üü]\)/g, "(✓)")).replace(/ +([.،؛:؟!»)])/g, "$1").replace(/([«(]) +/g, "$1"));

/** Lines of a Persian or Arabic page from its printed shapes, from top to bottom; formulas are written as LaTeX. */
export function glyphLines(input: Glyph[], rules: Rule[], hooks: Hook[], pageHeight: number): Line[] {
  // A shadow is the same text once more, a little beside itself.
  const seen = new Map<string, Glyph[]>(), words = new Map<number, string>();
  for (const g of input) words.set(g.run, (words.get(g.run) ?? "") + g.s);
  const all = input.filter((g) => {
    const same = seen.get(g.s) ?? [], long = words.get(g.run)!.trim().length > 2;
    if (g.s.trim() && same.some((q) => Math.hypot(q.x - g.x, q.y - g.y) < g.size * (q.run !== g.run && long && words.get(q.run) === words.get(g.run) ? 0.35 : 0.06))) return false;
    seen.set(g.s, [...same, g]); return true;
  });
  // A slanted title is set straight around its middle, so that its letters share one line.
  const slants = new Map<number, { x: number; n: number }>();
  for (const g of all) if (g.tilt) { const m = slants.get(g.tilt) ?? { x: 0, n: 0 }; m.x += g.x; m.n++; slants.set(g.tilt, m); }
  for (const [i, g] of all.entries()) if (g.tilt && Math.abs(g.tilt) < 20 && g.turn === 0) { const m = slants.get(g.tilt)!; all[i] = { ...g, y: g.y - (g.x - m.x / m.n) * Math.tan((g.tilt * Math.PI) / 180) }; }
  // A blank that lies under a letter is the half-space inside a word («می‌شود»), not a space between words.
  const solid = all.filter((g) => g.s.trim() && isRtl(g.s) && g.turn === 0), cover = (b: Glyph) => solid.some((g) => Math.abs(g.y - b.y) < 0.6 && Math.min(right(g), right(b)) - Math.max(g.x, b.x) > b.w * 0.6);
  const half = all.filter((g) => !g.s.trim() && g.turn === 0 && cover(g)), hidden = new Set(half);
  const joinHalves = (cells: Glyph[]) => {
    for (const b of half) {
      let on: Glyph | null = null;
      for (const g of cells) if (isRtl(g.s) && Math.abs(g.y - b.y) < 0.6 && g.x + g.w / 2 > b.x + b.w / 2 && (!on || g.x + g.w / 2 < on.x + on.w / 2)) on = g;
      const last = on?.s.replace(/[\u064B-\u065F\u0670]+$/, "").at(-1);
      // After a letter that never joins the next one a half-space cannot be seen; a final «ۀ» or «ة» ends its word.
      if (on && last) on.s += /[ۀةى]/.test(last) ? " " : /[اأإآدذرزژوؤءٵ\u200c ]/.test(last) ? "" : "\u200c";
    }
    return cells;
  };
  const flat = all.filter((g) => !hidden.has(g)).filter((g) => g.turn === 0 || Math.abs(g.turn) === 180), up = all.filter((g) => Math.abs(g.turn) === 90);
  // Along a sideways line the "x" of a letter runs up or down the page.
  const turned = (sign: number) => up.filter((g) => Math.sign(g.turn) === sign).map((g) => (sign > 0 ? { ...g, x: g.y, y: -g.x } : { ...g, x: -g.y, y: g.x }));
  const rowsOf = (cells: Cell[], part: number) => {
    const rows: { y: number; size: number; l: Cell[] }[] = [];
    for (const g of cells.filter((c) => c.s.trim()).sort((a, b) => b.size - a.size || b.y - a.y)) { const r = rows.filter((q) => Math.abs(q.y - g.y) < Math.min(q.size, g.size) * 0.35).sort((a, b) => Math.abs(a.y - g.y) - Math.abs(b.y - g.y))[0]; if (r) r.l.push(g); else rows.push({ y: g.y, size: g.size, l: [g] }); }
    for (const b of cells) if (!b.s.trim() && b.w > 0.2) rows.filter((q) => Math.abs(q.y - b.y) < Math.min(q.size, b.size) * 0.35)[0]?.l.push(b);
    // Far apart on one line: separate columns or exercises.
    return rows.flatMap((r) => {
      const l = r.l.sort((a, b) => a.x + a.w / 2 - b.x - b.w / 2), parts: Cell[][] = [[]];
      let end: number | null = null;
      for (const g of l) { if (g.s.trim()) { if (end !== null && g.x - end > r.size * part) parts.push([]); end = Math.max(end ?? -Infinity, right(g)); } else if (end === null || g.x + g.w < end + 0.1) continue; parts.at(-1)!.push(g); }
      return [{ y: r.y, size: r.size, parts }];
    });
  };
  const ready = (g: Glyph[]) => bracketShapes(placeMarks(g)), said = (cells: Cell[]) => { const t = cells.map((c) => (c.math ? "" : c.s)).join(""); return joinCells(cells, many(t, RTL) > 0 && many(t, RTL) >= many(t, LTR)); };
  const together = (parts: Cell[][]) => { const t = parts.map(said).map((s) => s.trim()); return (parts.some((p) => p.some((c) => !c.math && isRtl(c.s))) ? t.reverse() : t).filter(Boolean).join(" | "); };
  const lines: Line[] = rowsOf(writeMath(joinHalves(ready(flat)), rules, hooks), 2.2).map((r) => ({ text: neat(together(r.parts)), size: Math.round(r.size * 10) / 10, y: Math.round((1 - r.y / (pageHeight || 1)) * 1000) / 1000 }));
  for (const sign of [1, -1]) for (const r of rowsOf(ready(turned(sign)), 1.5)) for (const p of r.parts) {
    const text = neat(said(p)), top = Math.max(...p.map((g) => (sign > 0 ? right(g) : -g.x))), y = Math.round((1 - (top + r.size * 0.4) / (pageHeight || 1)) * 1000) / 1000;
    // «فعالیت» or «تمرین» on a tab at the edge is the heading of what stands beside it.
    if (text) lines.push(blockKind(text) ? { text, size: Math.round(r.size * 10) / 10, y } : { text, size: Math.round(r.size * 10) / 10, y, side: true });
  }
  // The size of most letters; far smaller single letters are the names of points in a drawing.
  const bySize = new Map<number, number>();
  for (const l of lines) bySize.set(l.size, (bySize.get(l.size) ?? 0) + l.text.length);
  const body = [...bySize].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
  return lines.filter((l) => l.text && (l.size >= body * 0.8 || l.side || /\p{L}{3}|\d/u.test(l.text))).sort((a, b) => a.y! - b.y!);
}
/** Whether most letters of the page belong to a script that runs from right to left */
export const mostlyRtl = (glyphs: Glyph[]) => { let r = 0, l = 0; for (const g of glyphs) { r += many(g.s, RTL); l += many(g.s, LTR); } return r > l; };
