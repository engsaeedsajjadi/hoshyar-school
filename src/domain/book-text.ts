/** Clean-up and reading of the text of a schoolbook page. Pure functions; no model is involved. */
import { normalizeScript, toLatinDigits } from "./text";

export type BookLang = "fa" | "ar" | "en";
/** `y` from 0 (top) to 1 (bottom) of the page; `side` for a line that stands sideways at the edge */
export type Line = { text: string; size: number; y?: number; side?: boolean };
/** Letters stored as ready-made shapes (ﺳﻼم) become ordinary letters, so that search and the model can read them. */
export const cleanBookText = (s: string) =>
  s.replace(/[\uFB50-\uFDFF\uFE70-\uFEFF]+/g, (m) => m.normalize("NFKC")).replace(/[\u0000-\u0008\u000b-\u001f\ufeff\ufffd]/g, "").replace(/[ \t\u00a0]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

const COMMON: Record<BookLang, string[]> = {
  fa: ["از", "به", "با", "در", "که", "را", "این", "است", "و", "یک", "کنید", "های", "می", "برای", "آن", "هر"],
  ar: ["في", "فی", "من", "على", "علی", "إلى", "الی", "هذا", "هذه", "هو", "هي", "هی", "ما", "و", "یا", "در", "به", "را", "است", "از", "این"],
  en: ["the", "a", "is", "to", "and", "of", "in", "you", "my", "your", "what", "are", "his", "her", "it"],
};
export type TextQuality = { ok: boolean; reason: "empty" | "garbled" | "reversed" | null };
/** Text layers of some schoolbooks are damaged: letters without a real encoding, or words written backwards. Such a page must be read from its picture. */
export function textQuality(text: string, lang: BookLang): TextQuality {
  const letters = text.match(/\p{L}/gu) ?? [];
  if (letters.length < 12) return { ok: false, reason: "empty" };
  const junk = text.match(/[\uE000-\uF8FF\ufffd¿¡¤§¨©«»]{2,}|[\u0080-\u009f]/g) ?? [], expected = text.match(lang === "en" ? /[A-Za-z\u0600-\u06FF]/g : /[\u0600-\u06FF]/g) ?? [];
  const wrongScript = lang !== "en" && letters.length > 40 && expected.length < letters.length * 0.3 && (text.match(/[À-ÿŒœŠšŸƒ]/g)?.length ?? 0) > letters.length * 0.15;
  if (junk.join("").length > letters.length * 0.1 || wrongScript) return { ok: false, reason: "garbled" };
  const words = normalizeScript(text).toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
  // Handwriting pages show the alphabet itself.
  if (words.length < 25 || (lang === "ar" && words.length < 60 && (text.match(/ \| /g)?.length ?? 0) >= 6) || (lang === "en" && /a (?:a )?b (?:b )?c (?:c )?d (?:d )?e /.test(`${words.join(" ")} `))) return { ok: true, reason: null };
  const list = COMMON[lang].map((w) => normalizeScript(w)).filter((w) => w.length > 1), back = list.map((w) => [...w].reverse().join("")).filter((w) => !list.includes(w));
  const hits = words.filter((w) => list.includes(w)).length, wrong = words.filter((w) => back.includes(w)).length;
  if (wrong >= 3 && wrong > hits * 2) return { ok: false, reason: "reversed" };
  // Half of a "word" list made of single letters means that the letters were not joined.
  return words.filter((w) => w.length === 1 && w !== "و" && w !== "a" && w !== "i").length > words.length * 0.55 ? { ok: false, reason: "garbled" } : { ok: true, reason: null };
}

/** Numbers that stand alone at the top or the bottom of a page */
export function pageNumberCandidates(text: string): number[] {
  const lines = toLatinDigits(text).split("\n").map((l) => l.trim()).filter(Boolean), edge = [...lines.slice(0, 3), ...lines.slice(-3)], out = new Set<number>();
  for (const l of edge) {
    const m = /^[-–—ـ•|.\s]*(\d{1,3})[-–—ـ•|.\s]*$/.exec(l) ?? /^(\d{1,3})\s+(?:فصل|درس|الدرس|بخش|lesson|unit|chapter)/i.exec(l) ?? /(?:فصل|درس|الدرس|بخش|lesson|unit|chapter)[^\d]{0,60}\s(\d{1,3})$/i.exec(l);
    if (m) out.add(Number(m[1]));
  }
  return [...out];
}
export type PageOffset = { offset: number; votes: number; pagesWithNumbers: number; confident: boolean; disagree: number[] };
/** printed number = position in the file + offset. The offset that most pages agree on wins; pages that disagree are listed for review. */
export function detectPageOffset(pages: { page: number; text: string }[]): PageOffset {
  const votes = new Map<number, number>(), found = pages.map((p) => ({ page: p.page, c: pageNumberCandidates(p.text) })).filter((p) => p.c.length);
  for (const p of found) for (const n of p.c) votes.set(n - p.page, (votes.get(n - p.page) ?? 0) + 1);
  const [best, second] = [...votes].sort((a, b) => b[1] - a[1] || Math.abs(a[0]) - Math.abs(b[0]));
  const offset = best?.[0] ?? 0, n = best?.[1] ?? 0;
  return { offset, votes: n, pagesWithNumbers: found.length, confident: n >= 5 && n >= found.length * 0.6 && n >= pages.length * 0.25 && n >= (second?.[1] ?? 0) * 2, disagree: found.filter((p) => !p.c.includes(p.page + offset)).map((p) => p.page) };
}

export type BlockKind = "text" | "exercise" | "example" | "definition" | "activity" | "conversation" | "vocabulary";
const KINDS: [BlockKind, RegExp][] = [
  ["exercise", /^(?:تمرین|تمارین|التمرین|التمارین|تمرینها|مسئله|مسیله|سوال|پرسش|practice|exercises?|your turn)(?![آ-ی])/i],
  ["example", /^(?:مثال|نمونه|المثال|example)(?![آ-ی])/i],
  ["definition", /^(?:تعریف|قاعده|بدانیم|بدانید|نکته|definition|grammar|see also)(?![آ-ی])/i],
  ["activity", /^(?:فعالیت|کار در کلاس|کار گروهی|المشروع|activity|project|review|role play)(?![آ-ی])/i],
  ["conversation", /^(?:حوار|مکالمه|گفتگو|گفت و گو|conversation|listening|speaking|dialogue)(?![آ-ی])/i],
  ["vocabulary", /^(?:المعجم|واژه نامه|واژگان|لغت|vocabulary|words?|photo dictionary|language melody|sounds? and letters?)(?![آ-ی])/i],
];
/** Kind of a passage, from the label printed at its beginning */
export function blockKind(line: string): BlockKind | null {
  const s = normalizeScript(line).replace(/^[\d.)(\-–•*▪■◆ ]+/, "");
  // A long sentence that merely begins with such a word is not a heading; a label is short or followed by a mark or a number.
  for (const [kind, re] of KINDS) { const m = re.exec(s); if (m && (s.length <= 40 || /^\s*[\d:.)\-–]/.test(s.slice(m[0].length)))) return kind; }
  return null;
}
/** Persian books print the decimal point as a slash («1/5» for one and a half), and real fractions with a bar. The model gets the usual point. Dates keep their slashes. */
export const withDecimalPoints = (s: string) => (/[\u0600-\u06FF]|\\frac/.test(s) ? s.replace(/(?<![\d/])(\d+)\/(\d+)(?![\d/])/g, "$1.$2") : s);
