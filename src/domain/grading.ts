import { compactAnswer, levenshtein, normalizeAnswer } from "./text";
import { evaluate, parseNumericAnswer, sameExpression, sameNumber, sameNumberSet, samePoint, stillUnsimplified } from "./math-expr";
import type { Expected, QuestionContent, Rubric } from "./questions";

export type EngineResult =
  | { decided: true; ratio: number; mistakeType: string | null; note: string }
  | { decided: false };

const right = (note = ""): EngineResult => ({ decided: true, ratio: 1, mistakeType: null, note });
const wrong = (mistakeType: string, note = ""): EngineResult => ({ decided: true, ratio: 0, mistakeType, note });

/**
 * Deterministic grading. Returns decided:false only when a human reading is
 * needed (open answers, or a translation worded differently from the key).
 */
export function gradeWithEngine(expected: Expected, content: QuestionContent, answer: string): EngineResult {
  const a = answer.trim();
  if (!a) return wrong("بی‌پاسخ", "پاسخی ثبت نشده است.");
  switch (expected.kind) {
    case "index": return Number(a) === expected.index ? right() : wrong("انتخاب نادرست");
    case "bool": return (a === "true") === expected.value ? right() : wrong("تشخیص نادرست");
    case "number": {
      if (sameNumber(a, expected.value, expected.tolerance ?? 0)) {
        // "42/7" for 42 ÷ 7 is the question again, not its result.
        const undone = /^-?\d+$/.test(expected.value) && /[\/÷]|frac|\\div/.test(a);
        return undone ? wrong("ساده نشده", "تقسیم را هم انجام بده و حاصل را به شکل یک عدد بنویس.") : right();
      }
      const got = parseNumericAnswer(a), want = evaluate(expected.value);
      if (got === null) return wrong("قالب پاسخ", "حاصل نهایی را به شکل یک عدد بنویس.");
      if (want !== null && want !== 0 && Math.abs(got + want) < 1e-9) return wrong("خطای علامت", "اندازه عدد درست است ولی علامت آن درست نیست.");
      return wrong("خطای محاسبه");
    }
    case "number_set": return sameNumberSet(a, expected.values) ? right() : wrong("مجموعه ناقص یا نادرست");
    case "point": {
      if (samePoint(a, expected.value)) return right();
      if (samePoint(a, [expected.value[1], expected.value[0]])) return wrong("جابه‌جایی طول و عرض", "دو مؤلفه جابه‌جا نوشته شده‌اند.");
      return wrong("خطای مختصات");
    }
    case "expression":
      if (!sameExpression(a, expected.value)) return wrong("خطای عبارت جبری");
      return stillUnsimplified(a, expected.value, content.stem) ? wrong("ساده نشده", "با عبارت سؤال برابر است، ولی هنوز ساده‌تر می‌شود.") : right();
    case "text": {
      const na = normalizeAnswer(a), ca = compactAnswer(a);
      if (expected.accepted.some((e) => compactAnswer(e) === ca)) return right();
      const best = Math.min(...expected.accepted.map((e) => levenshtein(compactAnswer(e), ca)));
      const len = Math.max(...expected.accepted.map((e) => compactAnswer(e).length));
      if (len >= 5 && best === 1) return { decided: true, ratio: 0.5, mistakeType: "خطای املایی", note: "خیلی نزدیک بود؛ فقط یک حرف فرق دارد." };
      if (expected.open) return { decided: false };
      const wantWords = normalizeAnswer(expected.accepted[0]).split(" ");
      const gotWords = na.split(" ");
      if (wantWords.length > 2 && wantWords.length === gotWords.length && [...wantWords].sort().join() === [...gotWords].sort().join())
        return wrong("ترتیب واژه‌ها", "همه واژه‌ها درست‌اند ولی ترتیب آن‌ها نه.");
      return wrong(content.audioText ? "شنیداری و املا" : "پاسخ نادرست");
    }
    case "open": return { decided: false };
  }
}

export type CriterionScore = { title: string; earned: number; max: number; reason: string };

/** Turns per-criterion points into a ratio, never trusting totals or points outside the rubric. */
export function applyRubric(rubric: Rubric, given: { index: number; points: number; reason: string }[]): { ratio: number; criteria: CriterionScore[] } {
  const criteria = rubric.criteria.map((c, i) => {
    const g = given.find((x) => x.index === i);
    return { title: c.title, max: c.points, earned: g ? Math.min(c.points, Math.max(0, g.points)) : 0, reason: g?.reason ?? "" };
  });
  const max = criteria.reduce((s, c) => s + c.max, 0);
  return { ratio: criteria.reduce((s, c) => s + c.earned, 0) / max, criteria };
}

export const DEFAULT_RUBRIC: Rubric = {
  criteria: [{ title: "درستی مفهوم و معنا", points: 3 }, { title: "درستی نگارش و دستور زبان", points: 1 }],
};

export const round2 = (n: number) => Math.round(n * 100) / 100;

export function attemptScore(answers: { score: number | null }[], maxScore: number): { score: number; percent: number } {
  const score = round2(answers.reduce((s, a) => s + (a.score ?? 0), 0));
  return { score, percent: maxScore > 0 ? Math.round((score / maxScore) * 100) : 0 };
}
