import { addDays } from "./calendar";
import { masteryStatus } from "./mastery";

export type PlanItemType = "lesson" | "practice" | "review" | "quiz";
export type PlanItem = { date: string; type: PlanItemType; topicId: string | null; title: string; minutes: number };
export type PlanData = { items: PlanItem[]; focus: { weak: string[]; next: string[]; due: string[] } };

export const PLAN_LABELS: Record<PlanItemType, string> = { lesson: "درس", practice: "تمرین", review: "مرور", quiz: "آزمون هفتگی" };

export type PlanTopic = {
  id: string; title: string; masteryScore: number; attempts: number; taughtAt: Date | null; nextReviewDay: string | null;
};

/**
 * Two lessons, two practices and one quiz per subject each week, staggered by
 * subject so that no day is overloaded; Friday is free. Reviews go on the day
 * they fall due. Weak topics come before new ones.
 */
export function buildWeeklyPlan(input: { weekStart: string; today: string; subjectIndex: number; topics: PlanTopic[]; startTopicId: string | null }): PlanData {
  const { weekStart, today, topics } = input;
  const status = (t: PlanTopic) => masteryStatus(t);
  const weak = topics.filter((t) => status(t) === "weak").sort((a, b) => a.masteryScore - b.masteryScore);
  const learning = topics.filter((t) => status(t) === "learning");
  const from = Math.max(0, topics.findIndex((t) => t.id === input.startTopicId));
  const fresh = [...topics.slice(from), ...topics.slice(0, from)].filter((t) => status(t) === "not_started");
  const queue = [...weak, ...learning, ...fresh].slice(0, 2);
  const due = topics.filter((t) => t.nextReviewDay && t.nextReviewDay <= addDays(weekStart, 6));

  const items: PlanItem[] = [];
  const slot = (n: number) => addDays(weekStart, (input.subjectIndex + n) % 6);
  queue.forEach((t, i) => {
    items.push({ date: slot(i * 3), type: "lesson", topicId: t.id, title: t.title, minutes: 25 });
    items.push({ date: slot(i * 3 + 1), type: "practice", topicId: t.id, title: t.title, minutes: 15 });
  });
  for (const t of due.slice(0, 6)) {
    const day = t.nextReviewDay! < weekStart ? (today >= weekStart ? today : weekStart) : t.nextReviewDay!;
    items.push({ date: day, type: "review", topicId: t.id, title: t.title, minutes: 10 });
  }
  if (topics.some((t) => t.attempts > 0) || queue.length)
    items.push({ date: addDays(weekStart, 5), type: "quiz", topicId: null, title: "آنچه این هفته خواندی", minutes: 15 });
  items.sort((a, b) => a.date.localeCompare(b.date));
  return { items, focus: { weak: weak.map((t) => t.title), next: fresh.slice(0, 3).map((t) => t.title), due: due.map((t) => t.title) } };
}
