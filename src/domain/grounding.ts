/** Checks on what a teacher says about the book and on its arithmetic. They work on text only and need no model. */
import { evaluate } from "./math-expr";
import { toLatinDigits, toPersianDigits } from "./text";

export type PageRange = { from: number; to: number };
export const UNVERIFIED_PAGE = "(شماره صفحه تأیید نشد)";
const START = /صفح|(?<![a-z])pages?(?![a-z])/gi;
const CLAIM = /(صفح(?:ه|ات|هٔ|ۀ|هی|ه‌ی|ه‌های|ه های)?(?:\s*(?:شماره|ی))?|(?<![a-z])pages?(?![a-z]))([\s:‌(]*)([0-9۰-۹٠-٩]{1,4})(?:(\s*(?:تا|و|الی|to|and|-|–)\s*)(?:صفحه\s*)?([0-9۰-۹٠-٩]{1,4}))?/gi;
/**
 * Removes page numbers that are not on the pages given to the teacher. The
 * instructions forbid inventing them; this makes sure. It works on a stream:
 * a possible claim is held back until it is complete.
 */
export class PageClaimGuard {
  removed = 0;
  private buf = "";
  constructor(private allowed: PageRange[]) {}
  private ok = (n: string) => { const v = Number(toLatinDigits(n)); return this.allowed.some((r) => v >= r.from && v <= r.to); };
  private clean = (s: string) => s.replace(CLAIM, (all, word: string, _gap, a: string, _join, b?: string) => { if (this.ok(a) && (b === undefined || this.ok(b))) return all; this.removed++; return `${word} ${UNVERIFIED_PAGE}`; });
  push(text: string): string {
    this.buf += text;
    let hold = this.buf.length;
    for (const m of this.buf.matchAll(START)) { const tail = this.buf.slice(m.index); if (tail.length < 48 && !/\n/.test(tail)) { hold = m.index; break; } }
    // The word itself may still be arriving.
    if (hold === this.buf.length) { const part = /(?:ص|صف|\bp|\bpa|\bpag)$/i.exec(this.buf); if (part) hold = part.index; }
    const out = this.clean(this.buf.slice(0, hold));
    this.buf = this.buf.slice(hold);
    return out;
  }
  flush(): string { const out = this.clean(this.buf); this.buf = ""; return out; }
}
export function cleanPageClaims(text: string, allowed: PageRange[]): { text: string; removed: number } {
  const g = new PageClaimGuard(allowed), out = g.push(text) + g.flush();
  return { text: out, removed: g.removed };
}
/** Pages that the student named: «تمرین صفحه ۳۵» */
export const pagesNamed = (text: string) => [...text.matchAll(CLAIM)].flatMap((m) => [m[3], m[5]]).filter(Boolean).map((d) => Number(toLatinDigits(d))).slice(0, 4);

const show = (n: number) => toPersianDigits(String(Math.round(n * 1e6) / 1e6)).replace(".", "٫");
const plain = (s: string) => toLatinDigits(s).replace(/[\s$\\]|times|cdot/g, (m) => (/times|cdot/.test(m) ? "*" : "")).replace(/×/g, "*").replace(/[−–]/g, "-");
/**
 * Recomputes every numeric equality written between $ signs. Returns one line
 * for each that does not hold. What the student wrote is left out: the teacher
 * may repeat it to ask about it, and the note would give the answer away.
 */
export function wrongEqualities(text: string, student = ""): string[] {
  const out: string[] = [], theirs = plain(student);
  for (const m of text.replace(/```[\s\S]*?```/g, "").matchAll(/\$\$?([^$\n]{3,200})\$\$?/g)) {
    if (/[≈~<>≤≥≠:]|\\(?:approx|neq?|leq?|geq?|text|sim|cong|overline|widehat|angle)|[آ-ی%]/.test(m[1])) continue;
    const sides = m[1].split("=").map((s) => s.trim());
    // Only an expression of digits and signs: a letter would be an unknown, not an error.
    const value = (s: string) => (/\d/.test(toLatinDigits(s)) && !/[a-z]/i.test(s.replace(/\\(?:d?frac|times|div|cdot|sqrt|left|right)/g, "")) && !/[,،]/.test(s) ? evaluate(s) : null);
    for (let i = 1; i < sides.length; i++) {
      const a = value(sides[i - 1]), b = value(sides[i]);
      if (a === null || b === null || Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b))) continue;
      // Rounded results such as 10/3 = 3.33 are not mistakes.
      const digits = /\.(\d+)$/.exec(toLatinDigits(sides[i]).replace(/٫/g, "."))?.[1].length;
      if (digits && Math.abs(a - b) <= 0.5 * 10 ** -digits + 1e-9) continue;
      if (theirs.includes(plain(`${sides[i - 1]}=${sides[i]}`))) continue;
      out.push(`حاصل $${sides[i - 1]}$ برابر ${show(a)} است، نه ${show(b)}.`);
    }
  }
  return [...new Set(out)].slice(0, 4);
}
