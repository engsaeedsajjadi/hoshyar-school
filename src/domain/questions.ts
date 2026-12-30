import { z } from "zod";

export const QUESTION_TYPES = [
  "multiple_choice", "fill_blank", "true_false", "short_answer", "descriptive",
  "problem_solving", "translation", "sentence_building", "reading_comprehension",
] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  multiple_choice: "چهارگزینه‌ای", fill_blank: "جای خالی", true_false: "صحیح و غلط", short_answer: "پاسخ کوتاه",
  descriptive: "تشریحی", problem_solving: "حل مسئله", translation: "ترجمه", sentence_building: "جمله‌سازی",
  reading_comprehension: "درک مطلب",
};

export const questionContentSchema = z.object({
  stem: z.string().min(1).max(3000),
  options: z.array(z.string().min(1).max(400)).min(2).max(6).optional(),
  tokens: z.array(z.string().min(1).max(60)).min(2).max(20).optional(),
  passage: z.string().max(5000).optional(),
  /** text that the browser reads aloud (listening and dictation) */
  audioText: z.string().max(400).optional(),
  answerLang: z.enum(["fa", "en", "ar", "math"]).default("fa"),
});
export type QuestionContent = z.input<typeof questionContentSchema>;

export const expectedSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("index"), index: z.number().int().min(0).max(5) }),
  z.object({ kind: z.literal("bool"), value: z.boolean() }),
  /** open: a non-matching answer may still be right, so it goes to rubric grading instead of being marked wrong */
  z.object({ kind: z.literal("text"), accepted: z.array(z.string().min(1).max(500)).min(1).max(20), open: z.boolean().optional() }),
  z.object({ kind: z.literal("number"), value: z.string().min(1).max(100), tolerance: z.number().min(0).optional() }),
  z.object({ kind: z.literal("number_set"), values: z.array(z.string().min(1)).min(1).max(30) }),
  z.object({ kind: z.literal("point"), value: z.tuple([z.string(), z.string()]) }),
  z.object({ kind: z.literal("expression"), value: z.string().min(1).max(200) }),
  z.object({ kind: z.literal("open"), model: z.string().min(1).max(3000) }),
]);
export type Expected = z.infer<typeof expectedSchema>;

export const rubricSchema = z.object({
  criteria: z.array(z.object({ title: z.string().min(1).max(300), points: z.number().positive().max(20) })).min(1).max(8),
});
export type Rubric = z.infer<typeof rubricSchema>;

export const questionInputSchema = z.object({
  type: z.enum(QUESTION_TYPES),
  difficulty: z.number().int().min(1).max(3),
  content: questionContentSchema,
  expected: expectedSchema,
  rubric: rubricSchema.nullish(),
  hint: z.string().max(1000).default(""),
  explanation: z.string().max(3000).default(""),
}).superRefine((q, ctx) => {
  const fail = (message: string) => ctx.addIssue({ code: "custom", message });
  if (q.type === "multiple_choice") {
    if (!q.content.options || q.expected.kind !== "index") fail("سؤال چهارگزینه‌ای به گزینه‌ها و شماره گزینه درست نیاز دارد.");
  }
  if (q.expected.kind === "index" && (!q.content.options || q.expected.index >= q.content.options.length)) fail("شماره گزینه درست بیرون از گزینه‌هاست.");
  if (q.type === "true_false" && q.expected.kind !== "bool") fail("پاسخ سؤال صحیح و غلط باید درست یا نادرست باشد.");
  if (q.type === "sentence_building" && !q.content.tokens) fail("سؤال جمله‌سازی به واژه‌ها نیاز دارد.");
  if (q.type === "reading_comprehension" && !q.content.passage) fail("سؤال درک مطلب به متن نیاز دارد.");
  if (q.expected.kind === "open" && !q.rubric) fail("پاسخ تشریحی به معیار نمره‌دهی نیاز دارد.");
});
export type QuestionInput = z.infer<typeof questionInputSchema>;

/** What may be sent to the browser before the question has been answered. Never contains the key. */
export type PublicQuestion = {
  id: string; sequence: number; type: QuestionType; difficulty: number; content: QuestionContent; maxScore: number;
};

/** Human-readable correct answer, shown only after grading. */
export function describeExpected(expected: Expected, content: QuestionContent): string {
  switch (expected.kind) {
    case "index": return content.options?.[expected.index] ?? "";
    case "bool": return expected.value ? "درست" : "نادرست";
    case "text": return expected.accepted[0];
    case "number": case "expression": return content.answerLang === "math" ? `$${toTex(expected.value)}$` : expected.value;
    case "number_set": return expected.values.join("، ");
    case "point": return `$\\begin{bmatrix}${expected.value[0]}\\\\${expected.value[1]}\\end{bmatrix}$`;
    case "open": return expected.model;
  }
}

export const toTex = (v: string) =>
  v.replace(/^(-?)\(?(\d+)\)?\/\(?(\d+)\)?$/, "$1\\frac{$2}{$3}").replace(/\*/g, "\\times ").replace(/\^\(?(-?\w+)\)?/g, "^{$1}");
