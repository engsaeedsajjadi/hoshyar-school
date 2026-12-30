import type { Expected, QuestionContent, QuestionType, Rubric } from "@/domain/questions";

export type SeedQuestion = {
  topic: string; type: QuestionType; difficulty: 1 | 2 | 3; content: QuestionContent; expected: Expected;
  rubric?: Rubric; hint: string; explanation: string;
};
type D = 1 | 2 | 3;
type Lang = "fa" | "en" | "ar" | "math";

/** Small deterministic generator, so the same seed always builds the same bank. */
export function rng(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const next = () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
  const int = (a: number, b: number) => a + Math.floor(next() * (b - a + 1));
  const pick = <T,>(xs: readonly T[]) => xs[int(0, xs.length - 1)];
  const shuffle = <T,>(xs: readonly T[]) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = int(0, i); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  return { next, int, pick, shuffle, sign: () => (next() < 0.5 ? -1 : 1) };
}
export type Rng = ReturnType<typeof rng>;

/** First option is the right one; the order is shuffled here. */
export function mc(topic: string, difficulty: D, stem: string, options: (string | number)[], hint: string, explanation: string, extra: Partial<QuestionContent> = {}): SeedQuestion {
  const opts = [...new Set(options.map(String))].slice(0, 4);
  const order = rng(topic + stem).shuffle(opts);
  return { topic, type: extra.passage ? "reading_comprehension" : "multiple_choice", difficulty, content: { stem, options: order, ...extra }, expected: { kind: "index", index: order.indexOf(opts[0]) }, hint, explanation };
}
export const tf = (topic: string, difficulty: D, stem: string, value: boolean, hint: string, explanation: string): SeedQuestion =>
  ({ topic, type: "true_false", difficulty, content: { stem }, expected: { kind: "bool", value }, hint, explanation });
export const fill = (topic: string, difficulty: D, lang: Lang, stem: string, accepted: string[], hint: string, explanation: string): SeedQuestion =>
  ({ topic, type: "fill_blank", difficulty, content: { stem, answerLang: lang }, expected: { kind: "text", accepted }, hint, explanation });
export const short = (topic: string, difficulty: D, lang: Lang, stem: string, accepted: string[], hint: string, explanation: string, audioText?: string): SeedQuestion =>
  ({ topic, type: "short_answer", difficulty, content: { stem, answerLang: lang, ...(audioText ? { audioText } : {}) }, expected: { kind: "text", accepted }, hint, explanation });
export const tr = (topic: string, difficulty: D, lang: Lang, stem: string, accepted: string[], hint: string, explanation = ""): SeedQuestion =>
  ({ topic, type: "translation", difficulty, content: { stem, answerLang: lang }, expected: { kind: "text", accepted, open: true }, rubric: { criteria: [{ title: "معنای درست جمله", points: 3 }, { title: "درستی دستور زبان و املا", points: 1 }] }, hint, explanation: explanation || `یک ترجمه درست: ${accepted[0]}` });
export function sb(topic: string, difficulty: D, lang: "en" | "ar", sentence: string, hint: string, also: string[] = []): SeedQuestion {
  const words = sentence.replace(/[.?؟!]$/, "").split(" ");
  let tokens = rng(sentence).shuffle(words);
  if (tokens.join() === words.join()) tokens = [...words].reverse();
  return { topic, type: "sentence_building", difficulty, content: { stem: "با این واژه‌ها یک جمله درست بساز.", tokens, answerLang: lang }, expected: { kind: "text", accepted: [sentence, ...also] }, hint, explanation: `ترتیب درست: ${sentence}` };
}
export const desc = (topic: string, difficulty: D, stem: string, model: string, criteria: [string, number][], hint: string): SeedQuestion =>
  ({ topic, type: "descriptive", difficulty, content: { stem }, expected: { kind: "open", model }, rubric: { criteria: criteria.map(([title, points]) => ({ title, points })) }, hint, explanation: model });
export const num = (topic: string, difficulty: D, stem: string, value: string | number, hint: string, explanation: string, type: QuestionType = "short_answer"): SeedQuestion =>
  ({ topic, type, difficulty, content: { stem, answerLang: "math" }, expected: { kind: "number", value: String(value) }, hint, explanation });
export const solve = (topic: string, difficulty: D, stem: string, value: string | number, hint: string, explanation: string) => num(topic, difficulty, stem, value, hint, explanation, "problem_solving");
export const expr = (topic: string, difficulty: D, stem: string, value: string, hint: string, explanation: string): SeedQuestion =>
  ({ topic, type: "short_answer", difficulty, content: { stem, answerLang: "math" }, expected: { kind: "expression", value }, hint, explanation });
export const setq = (topic: string, difficulty: D, stem: string, values: number[], hint: string, explanation: string): SeedQuestion =>
  ({ topic, type: "short_answer", difficulty, content: { stem, answerLang: "math" }, expected: { kind: "number_set", values: values.map(String) }, hint, explanation });
export const point = (topic: string, difficulty: D, stem: string, x: number, y: number, hint: string, explanation: string): SeedQuestion =>
  ({ topic, type: "short_answer", difficulty, content: { stem: stem + " پاسخ را به شکل $(x, y)$ بنویس.", answerLang: "math" }, expected: { kind: "point", value: [String(x), String(y)] }, hint, explanation });
