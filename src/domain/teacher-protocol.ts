/**
 * The plain-text protocol between the model and the classroom. It works with
 * any provider because it needs no tool-calling support:
 *   ```exercise {json} ```   an interactive exercise (the key stays on the server)
 *   [[media:2]]              shows approved image number 2 of the topic
 *   [[safety:category]]      the model noticed a risk; never shown to the student
 *   ```diagram {json} ```    drawn by the browser, passes through as text
 */
import { z } from "zod";
import { evaluate, parseNumericAnswer, sameNumber } from "./math-expr";
import { questionInputSchema, QUESTION_TYPES, type Expected, type QuestionInput } from "./questions";

export type ProtocolEvent =
  | { type: "text"; text: string }
  | { type: "exercise"; raw: string }
  | { type: "media"; n: number }
  | { type: "safety"; category: string };

const FENCE = "```exercise";
const MARK = "[[";

export class TeacherStreamParser {
  private buf = "";
  private inExercise = false;

  push(chunk: string): ProtocolEvent[] {
    this.buf += chunk;
    return this.drain(false);
  }
  flush(): ProtocolEvent[] {
    return this.drain(true);
  }

  private drain(final: boolean): ProtocolEvent[] {
    const out: ProtocolEvent[] = [];
    const text = (t: string) => { if (t) out.push({ type: "text", text: t }); };
    for (;;) {
      if (this.inExercise) {
        const end = this.buf.indexOf("```");
        if (end === -1) {
          if (final) { this.buf = ""; this.inExercise = false; }
          return out;
        }
        out.push({ type: "exercise", raw: this.buf.slice(0, end) });
        this.buf = this.buf.slice(end + 3);
        this.inExercise = false;
        continue;
      }
      const f = this.buf.indexOf(FENCE), m = this.buf.indexOf(MARK);
      const next = f === -1 ? m : m === -1 ? f : Math.min(f, m);
      if (next === -1) {
        const keep = final ? 0 : heldSuffix(this.buf);
        text(this.buf.slice(0, this.buf.length - keep));
        this.buf = keep ? this.buf.slice(-keep) : "";
        return out;
      }
      text(this.buf.slice(0, next));
      this.buf = this.buf.slice(next);
      if (next === f) {
        this.buf = this.buf.slice(FENCE.length);
        this.inExercise = true;
        continue;
      }
      const mark = /^\[\[(media|safety):\s*([\w-]{1,30})\]\]/.exec(this.buf);
      if (mark) {
        this.buf = this.buf.slice(mark[0].length);
        if (mark[1] === "media") { if (/^\d+$/.test(mark[2])) out.push({ type: "media", n: Number(mark[2]) }); }
        else out.push({ type: "safety", category: mark[2] });
        continue;
      }
      const couldGrow = !final && this.buf.length < 45 && !this.buf.includes("]]") && !this.buf.includes("\n");
      if (couldGrow) return out;
      text(MARK);
      this.buf = this.buf.slice(MARK.length);
    }
  }
}

/** Length of the tail that may be the beginning of a marker. */
function heldSuffix(s: string): number {
  for (let n = Math.min(FENCE.length - 1, s.length); n > 0; n--) {
    const tail = s.slice(-n);
    if (FENCE.startsWith(tail) || MARK.startsWith(tail)) return n;
  }
  return 0;
}

const modelExerciseSchema = z.object({
  type: z.enum(QUESTION_TYPES),
  difficulty: z.coerce.number().int().min(1).max(3).catch(2),
  question: z.string().min(1).max(3000),
  options: z.array(z.coerce.string()).optional(),
  tokens: z.array(z.string()).optional(),
  passage: z.string().optional(),
  audio: z.string().optional(),
  answer: z.union([z.string(), z.number(), z.boolean()]),
  accepted: z.array(z.coerce.string()).optional(),
  /** an arithmetic expression that must give the same value as `answer` */
  calc: z.string().optional(),
  hint: z.string().default(""),
  explanation: z.string().default(""),
  rubric: z.array(z.object({ title: z.string(), points: z.coerce.number() })).optional(),
});

export type ExerciseParse = { ok: true; question: QuestionInput } | { ok: false; reason: string };

/** Turns the model's JSON into a bank question, or rejects it. A wrong key is worse than no exercise. */
export function parseModelExercise(raw: string, answerLang: "fa" | "en" | "ar" | "math"): ExerciseParse {
  let json: unknown;
  try { json = JSON.parse(extractJson(raw)); } catch { return { ok: false, reason: "invalid_json" }; }
  const p = modelExerciseSchema.safeParse(json);
  if (!p.success) return { ok: false, reason: "invalid_shape" };
  const e = p.data;
  let expected: Expected;
  if (e.type === "true_false") {
    const v = String(e.answer).toLowerCase();
    if (!["true", "false", "درست", "نادرست", "صحیح", "غلط"].includes(v)) return { ok: false, reason: "bad_answer" };
    expected = { kind: "bool", value: ["true", "درست", "صحیح"].includes(v) };
  } else if (e.options?.length) {
    const byText = e.options.findIndex((o) => o.trim() === String(e.answer).trim());
    const index = byText !== -1 ? byText : typeof e.answer === "number" ? e.answer : -1;
    if (index < 0 || index >= e.options.length) return { ok: false, reason: "bad_option" };
    if (new Set(e.options.map((o) => o.trim())).size !== e.options.length) return { ok: false, reason: "duplicate_options" };
    if (e.calc && evaluate(e.calc) !== null) {
      const matching = e.options.filter((o) => sameNumber(o, e.calc!));
      if (matching.length !== 1 || matching[0] !== e.options[index]) return { ok: false, reason: "key_mismatch" };
    }
    expected = { kind: "index", index };
  } else if (e.type === "descriptive") {
    expected = { kind: "open", model: String(e.answer) };
  } else if (answerLang === "math" && parseNumericAnswer(String(e.answer)) !== null) {
    if (e.calc && !sameNumber(String(e.answer), e.calc)) return { ok: false, reason: "key_mismatch" };
    expected = { kind: "number", value: String(e.answer) };
  } else {
    expected = { kind: "text", accepted: [String(e.answer), ...(e.accepted ?? [])], open: e.type === "translation" || e.type === "problem_solving" || e.type === "sentence_building" };
  }
  const q = questionInputSchema.safeParse({
    type: e.type, difficulty: e.difficulty,
    content: { stem: e.question, options: e.options, tokens: e.tokens, passage: e.passage, audioText: e.audio, answerLang: e.type === "descriptive" ? "fa" : answerLang },
    expected, hint: e.hint, explanation: e.explanation,
    rubric: e.rubric?.length ? { criteria: e.rubric } : e.type === "descriptive" ? { criteria: [{ title: "درستی و کامل بودن پاسخ", points: 4 }] } : null,
  });
  return q.success ? { ok: true, question: q.data } : { ok: false, reason: "invalid_question" };
}

/** Finds the JSON object in a reply that may be wrapped in prose or a code fence. */
export function extractJson(raw: string): string {
  const s = raw.replace(/^\s*```(?:json)?/i, "").replace(/```\s*$/, "");
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  return a !== -1 && b > a ? s.slice(a, b + 1) : s.trim();
}

/** [[1]]-style citations: keeps only numbers that were really offered. */
export function citedSources(text: string, offered: number[]): number[] {
  const found = [...text.matchAll(/\[(?:منبع|S)\s*([0-9۰-۹]+)\]/g)].map((m) => Number(m[1].replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))));
  return [...new Set(found)].filter((n) => offered.includes(n));
}
