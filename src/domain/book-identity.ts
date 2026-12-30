/** Reads year, grade, subject and code of a schoolbook from the words of a catalog page or a cover. Never guesses: what is not written stays null. */
import { normalizeScript, toLatinDigits } from "./text";

export const SCHOOL_SUBJECTS = ["math", "arabic", "english"] as const;
export type SchoolSubject = (typeof SCHOOL_SUBJECTS)[number];
export const YEAR = /^1[34]\d\d-1[34]\d\d$/;
export const validYear = (y: string) => YEAR.test(y) && Number(y.slice(5)) === Number(y.slice(0, 4)) + 1;

/** School years such as «۱۴۰۵-۱۴۰۶», also when right-to-left extraction has swapped the two halves */
export function schoolYears(text: string): string[] {
  const out = new Set<string>();
  for (const m of toLatinDigits(text).matchAll(/(?<!\d)(1[34]\d\d)\s*[-–—ـ/\\_]+\s*(1[34]\d\d|\d\d)(?!\d)/g)) {
    const a = Number(m[1]), b = m[2].length === 2 ? Number(m[1].slice(0, 2) + m[2]) : Number(m[2]);
    if (b === a + 1) out.add(`${a}-${b}`); else if (a === b + 1) out.add(`${b}-${a}`);
  }
  return [...out];
}
/** Single years, for example of printing: «چاپ دهم ۱۴۰۵» */
export const plainYears = (text: string) => [...new Set([...toLatinDigits(text).matchAll(/(?<![\d/.-])(1[34]\d\d)(?![\d/.-])/g)].map((m) => Number(m[1])).filter((y) => y >= 1390 && y <= 1450))];

const GRADES = ["اول", "دوم", "سوم", "چهارم", "پنجم", "ششم", "هفتم", "هشتم", "نهم", "دهم", "یازدهم", "دوازدهم"];
const WORD = "(?<![آ-ی])(یازدهم|دوازدهم|اول|دوم|سوم|چهارم|پنجم|ششم|هفتم|هشتم|نهم|دهم)(?![آ-ی])";
/** Grades named in the text. «چاپ هفتم» is a printing, and «دوره اول» or «فصل هفتم» are not grades either. */
export function gradesIn(text: string): number[] {
  const s = normalizeScript(text).replace(/دوره\s*(?:اول|دوم)\s*متوسطه|متوسطه\s*(?:دوره\s*)?(?:اول|دوم)/g, " "), out = new Set<number>();
  for (const m of s.matchAll(new RegExp(`(?:([آ-ی]+)\\s+)?${WORD}`, "g"))) {
    if (/^(?:چاپ|دوره|فصل|درس|بخش|ویرایش|نوبت|متوسطه|نیمسال|جلد|سده|قرن|نیمه|ماه|سال)$/.test(m[1] ?? "")) continue;
    out.add(GRADES.indexOf(m[2]) + 1);
  }
  for (const m of s.matchAll(/پایه\s*(\d{1,2})(?!\d)/g)) out.add(Number(m[1]));
  return [...out];
}

export function subjectIn(text: string): SchoolSubject | null {
  const s = normalizeScript(text);
  if (/انگلیسی|prospect|\benglish\b/i.test(s)) return "english";
  if (/عربی|العربیه/.test(s)) return "arabic";
  if (/ریاضی/.test(s)) return "math";
  return null;
}
export type BookKind = "student_book" | "workbook" | "teacher_guide";
export function bookKind(text: string): BookKind {
  const s = normalizeScript(text);
  if (/راهنمای\s*(?:تدریس|معلم)|کتاب\s*معلم|teacher'?s?\s*(?:guide|book)/i.test(s)) return "teacher_guide";
  return /کتاب\s*کار(?![آ-ی])|work\s*book/i.test(s) ? "workbook" : "student_book";
}
/**
 * The line of the imprint page that names the book:
 * «نام کتاب: انگلیسی(1) ـ پایۀ هفتم دورۀ اوّل متوسطه ـ 710»
 */
export function imprintOf(text: string): { title: string; code: string | null; kind: BookKind; line: string } | null {
  const lines = toLatinDigits(text).split("\n").map((l) => l.trim()), full = /^(?:نام کتاب\s*:\s*)?(.{3,90}?)\s*[ـ–—-]\s*(پای[^ـ–—-]{3,60}?)\s*[ـ–—-]\s*(\d{3,4}(?:\/\d)?)\s*$/;
  for (const l of lines) { const m = full.exec(l); if (m) return { title: m[1].trim(), code: m[3], kind: bookKind(m[1]), line: l }; }
  const named = lines.find((l) => /^نام کتاب\s*:\s*\S/.test(l));
  if (!named) return null;
  const rest = named.replace(/^نام کتاب\s*:\s*/, ""), code = /[ـ–—-]\s*(\d{3,4}(?:\/\d)?)\s*$/.exec(rest)?.[1] ?? null;
  return { title: rest.split(/\s*[ـ–—]\s*/)[0].trim(), code, kind: bookKind(rest), line: named };
}
export function levelIn(text: string): string | null {
  const s = normalizeScript(text);
  if (/متوسطه\s*(?:دوره\s*)?اول|دوره\s*اول\s*متوسطه/.test(s)) return "دوره اول متوسطه";
  if (/متوسطه\s*(?:دوره\s*)?دوم|دوره\s*دوم\s*متوسطه/.test(s)) return "دوره دوم متوسطه";
  return /ابتدایی/.test(s) ? "دوره ابتدایی" : null;
}
export const bookCodeIn = (text: string) => /کد\s*(?:کتاب|درسی)?\s*[:：]?\s*(\d{2,6}(?:\s*\/\s*\d{1,3})?)(?!\d)/.exec(normalizeScript(text))?.[1].replace(/\s/g, "") ?? null;
/** «چاپ دهم ۱۴۰۵», as written */
export function editionIn(text: string): string | null {
  const m = /(?:نوبت\s*)?چاپ\s*(?:[:：]\s*)?((?:[آ-ی]+\s*){0,2}[،,ـ-]?\s*(?:1[34]\d\d)?)/.exec(toLatinDigits(text).replace(/\u200c/g, " "));
  const v = m?.[1].replace(/\s+/g, " ").trim().replace(/^چاپ\s+/, "");
  return v && /\d{4}|[آ-ی]+م(?:\s|$)/.test(v) ? v : null;
}

/** The printing named on the imprint page: «سال انتشار و نوبت چاپ: چاپ چهاردهم ۱۴۰۵». Other lines may only mention printed copies. */
export const printingOf = (text: string) => editionIn(text.split("\n").filter((l) => /نوبت چاپ|سال انتشار|^چاپ\s/.test(l)).join("\n"));
