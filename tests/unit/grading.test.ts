import { describe, expect, it } from "vitest";
import { seedBank } from "@/content/bank";
import { applyRubric, attemptScore, gradeWithEngine } from "@/domain/grading";
import { evaluate, parseNumericAnswer, sameExpression, sameNumber, sameNumberSet, samePoint } from "@/domain/math-expr";
import { describeExpected, questionInputSchema, type Expected, type QuestionContent } from "@/domain/questions";
import { levenshtein, normalizeAnswer, searchTerms, toPersianDigits } from "@/domain/text";

const c: QuestionContent = { stem: "?", answerLang: "math" };
const g = (e: Expected, a: string, content = c) => gradeWithEngine(e, content, a);
const key = (e: Expected): string => (e.kind === "index" ? String(e.index) : e.kind === "bool" ? String(e.value) : e.kind === "text" ? e.accepted[0] : e.kind === "number_set" ? e.values.join("، ") : e.kind === "point" ? `(${e.value[0]} , ${e.value[1]})` : e.kind === "open" ? e.model : e.value);

describe("arithmetic", () => {
  it.each([["-2^2", -4], ["(-2)^2", 4], ["12-(-5)", 17], ["۳×۴÷۲", 6], ["\\frac{3}{4}+\\frac{2}{3}", 17 / 12], ["2(3+4)", 14], ["√16+1", 5], ["2³", 8], ["1/0", null], ["alert(1)", null], ["", null], ["2++", null]])("%s", (s, v) => { if (v === null) expect(evaluate(s)).toBeNull(); else expect(evaluate(s)).toBeCloseTo(v, 9); });
  it("reads numbers the way students write them", () => {
    for (const s of ["۱۷", "17", "+17", "x = 17", "۱۷ سانتی‌متر", "17 cm", "$17$", "34/2", "(17)"]) expect(parseNumericAnswer(s), s).toBe(17);
    expect(parseNumericAnswer("1 1/2")).toBe(1.5); expect(parseNumericAnswer("-1 1/2")).toBe(-1.5); expect(parseNumericAnswer("۰٫۵")).toBe(0.5); expect(parseNumericAnswer("(-3)/4")).toBe(-0.75);
  });
  it("a calculation is not an answer", () => { for (const s of ["12-(-5)", "3+4", "2*8", "2^3", "√16", "هفده"]) expect(parseNumericAnswer(s), s).toBeNull(); });
  it("compares fractions, sets, points and expressions by value", () => {
    expect(sameNumber("2/4", "1/2")).toBe(true); expect(sameNumber("0.33", "1/3")).toBe(false); expect(sameNumberSet("۳ و 2 و ۵", ["2", "3", "5"])).toBe(true); expect(sameNumberSet("2,3", ["2", "3", "5"])).toBe(false);
    expect(samePoint("[3 -2]", ["3", "-2"])).toBe(true); expect(samePoint("(-2,3)", ["3", "-2"])).toBe(false); expect(sameExpression("2(a+3)", "2a+6")).toBe(true); expect(sameExpression("2a+5", "2a+6")).toBe(false);
  });
});

describe("deterministic grading", () => {
  it("names the kind of mistake", () => {
    expect(g({ kind: "number", value: "17" }, "-17")).toMatchObject({ ratio: 0, mistakeType: "خطای علامت" }); expect(g({ kind: "number", value: "17" }, "7")).toMatchObject({ mistakeType: "خطای محاسبه" }); expect(g({ kind: "point", value: ["3", "-2"] }, "(-2,3)")).toMatchObject({ mistakeType: "جابه‌جایی طول و عرض" }); expect(g({ kind: "bool", value: true }, "")).toMatchObject({ mistakeType: "بی‌پاسخ" });
  });
  it("does not punish a different wording, script or contraction", () => {
    const e: Expected = { kind: "text", accepted: ["She is my friend."] }; for (const a of ["she's my friend", "SHE IS MY FRIEND", " she is  my friend ! "]) expect(g(e, a), a).toMatchObject({ ratio: 1 });
    expect(g({ kind: "text", accepted: ["مدرسه‌ای"] }, "مدرسه ای")).toMatchObject({ ratio: 1 }); expect(g({ kind: "text", accepted: ["كِتابٌ"] }, "کتاب")).toMatchObject({ ratio: 1 });
  });
  it("gives half for one wrong letter, and passes an unknown translation on to rubric grading", () => {
    expect(g({ kind: "text", accepted: ["pencil"] }, "pencel")).toMatchObject({ ratio: 0.5, mistakeType: "خطای املایی" }); expect(g({ kind: "text", accepted: ["این یک کتاب است"], open: true }, "این کتابی است")).toEqual({ decided: false }); expect(g({ kind: "text", accepted: ["this is a book"] }, "a book is this")).toMatchObject({ mistakeType: "ترتیب واژه‌ها" });
  });
  it("wants a simplified expression only where the question asks for one", () => {
    const e: Expected = { kind: "expression", value: "6x+9" }, q = { stem: "عبارت $3(x+3)+3x$ را ساده کن.", answerLang: "math" as const }; expect(g(e, "3(x+3)+3x", q)).toMatchObject({ ratio: 0, mistakeType: "ساده نشده" }); expect(g(e, "9+6x", q)).toMatchObject({ ratio: 1 }); expect(g(e, "6*x + 9", q)).toMatchObject({ ratio: 1 }); expect(g({ kind: "expression", value: "2a+2b" }, "2(a+b)", { stem: "محیط مستطیل؟" })).toMatchObject({ ratio: 1 });
  });
  it("adds up scores", () => { expect(attemptScore([{ score: 1 }, { score: 0.5 }, { score: null }], 4)).toEqual({ score: 1.5, percent: 38 }); expect(attemptScore([], 0).percent).toBe(0); });
  it("never trusts points outside the rubric", () => {
    const r = applyRubric({ criteria: [{ title: "a", points: 3 }, { title: "b", points: 1 }] }, [{ index: 0, points: 99, reason: "" }, { index: 1, points: -5, reason: "" }, { index: 7, points: 50, reason: "" }]); expect(r.ratio).toBe(0.75); expect(r.criteria.map((x) => x.earned)).toEqual([3, 0]);
  });
});

describe("the question bank", () => {
  const bank = seedBank();
  it("every question is valid, with a unique key", () => { expect(bank.length).toBeGreaterThan(600); expect(new Set(bank.map((q) => q.key)).size).toBe(bank.length); for (const q of bank) expect(questionInputSchema.safeParse(q).success, q.key).toBe(true); });
  it("the key of every question is accepted by the engine", () => { for (const q of bank) if (q.expected.kind !== "open") expect(g(q.expected as Expected, key(q.expected as Expected), q.content), q.key).toMatchObject({ ratio: 1 }); });
  it("copying the question is never right", () => {
    const copied = bank.filter((q) => !q.content.options && ["number", "expression"].includes(q.expected.kind)).flatMap((q) => [...q.content.stem.matchAll(/\$([^$]+)\$/g)].filter((m) => /[+\-*(]|\\(?:times|div|frac|sqrt)/.test(m[1].replace(/^[a-z]\s*=\s*/, "").replace(/^-/, "")) && (g(q.expected as Expected, m[1], q.content) as { ratio?: number }).ratio === 1).map((m) => `${q.key}: ${m[1]}`)); expect(copied).toEqual([]);
  });
  it("multiple-choice options are different and one of them is the key", () => { for (const q of bank) if (q.content.options) { expect(new Set(q.content.options).size, q.key).toBe(q.content.options.length); expect(describeExpected(q.expected as Expected, q.content), q.key).toBeTruthy(); } });
  it("covers all three subjects and all nine question types", () => { expect(new Set(bank.map((q) => q.type)).size).toBe(9); expect(new Set(bank.map((q) => q.topic[0])).size).toBeGreaterThanOrEqual(3); });
});

describe("text", () => {
  it("normalises", () => { expect(normalizeAnswer("  Can't  STOP! ")).toBe("can not stop"); expect(toPersianDigits(120)).toBe("۱۲۰"); expect(levenshtein("kitten", "sitting")).toBe(3); expect(searchTerms("این کتاب را از من بگیر و 'بخوان'")).toContain("کتاب"); });
});
