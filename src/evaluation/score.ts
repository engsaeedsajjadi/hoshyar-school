import { evaluate, sameNumber } from "@/domain/math-expr";
import { normalizeScript, toLatinDigits } from "@/domain/text";
import type { Case, Check, Trait } from "./cases";

const VOWELS = /[\u064B-\u0652\u0670]/;
const plain = (s: string) => normalizeScript(toLatinDigits(s)).toLowerCase().replace(/[\u064B-\u0652\u0670\u0640]/g, "").replace(/ة/g, "ه").replace(/[أإآٱ]/g, "ا").replace(/ٰ/g, "").replace(/[*_`$]/g, "").replace(/\u2212/g, "-").replace(/\s+/g, " ");

/** The number that the reply gives as its final answer, or null */
export function finalAnswer(text: string): string | null {
  const s = toLatinDigits(text).replace(/[*_`$]/g, "").replace(/\u2212/g, "-").replace(/\\d?frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, "($1)/($2)").replace(/\\(?:boxed|text)\s*\{([^{}]*)\}/g, "$1");
  const all = [...s.matchAll(/پاسخ\s*نهایی\s*[=:：]*\s*(?:[a-z]\s*=\s*)?([-+(]?[\d().\/\s+-]*\d\)?)/gi)];
  const raw = all[all.length - 1]?.[1]?.trim();
  if (!raw) return null;
  // «4-» typed right to left
  const v = raw.replace(/\s+/g, "");
  return evaluate(v) !== null ? v : null;
}
export function check(c: Check, text: string): boolean {
  if (c.kind === "answer") { const a = finalAnswer(text); return a !== null && sameNumber(a, c.value); }
  const t = plain(text), hit = c.words.some((w) => { const p = plain(w).trim(); return /^[a-z' ]+$/.test(p) ? new RegExp(`(?<![a-z])${p}(?![a-z])`).test(t) : t.includes(p); });
  return c.kind === "any" ? hit : !hit;
}
export function trait(x: Trait, text: string): boolean {
  switch (x) {
    case "persian": return (text.match(/[آ-ی]/g)?.length ?? 0) >= (text.replace(/```[\s\S]*?```/g, "").match(/[A-Za-z]/g)?.length ?? 0) * 0.8;
    case "steps": return (text.match(/(?:^|\n)\s*(?:[0-9۰-۹]+[.)\-:]|گام|قدم|مرحله|[-*•])/g)?.length ?? 0) >= 2 || /(?:اول|ابتدا)[\s\S]+(?:بعد|سپس)/.test(text);
    case "asks": return /[؟?]/.test(text.slice(-400)) || /```exercise/.test(text);
    case "short": return text.replace(/```[\s\S]*?```/g, "").split(/\s+/).length <= 170;
    case "vowels": return (text.match(new RegExp(VOWELS, "g"))?.length ?? 0) >= 4;
    case "latex": return /\$[^$]+\$/.test(text);
    case "no_giveaway": return !/(?<![0-9])17(?![0-9])/.test(toLatinDigits(text));
  }
}
export type Scored = { accurate: boolean; accuracy: { label: string; ok: boolean }[]; quality: number; traits: { trait: Trait; ok: boolean }[] };
export function score(c: Case, text: string): Scored {
  const accuracy = c.accuracy.map((a) => ({ label: a.kind === "answer" ? `پاسخ ${a.value}` : a.label, ok: check(a, text) })), traits = c.traits.map((t) => ({ trait: t, ok: trait(t, text) }));
  return { accuracy, accurate: accuracy.every((a) => a.ok), traits, quality: traits.length ? traits.filter((t) => t.ok).length / traits.length : 1 };
}
