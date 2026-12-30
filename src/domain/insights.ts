import { masteryStatus, MASTERED_AT, type MasteryStatus } from "./mastery";

export type TopicStat = { topicId: string; title: string; chapterTitle: string; masteryScore: number; attempts: number; taughtAt: Date | null; nextReviewAt: Date | null };
export type SubjectStat = {
  code: string; name: string; topics: TopicStat[]; history: { day: string; progress: number; mastery: number }[]; examAverage: number | null;
};
export type Insight = { kind: "progress" | "weak" | "review" | "trend" | "next"; text: string };

const names = (xs: { title: string }[], n = 3) => xs.slice(0, n).map((t) => `«${t.title}»`).join("، ") + (xs.length > n ? ` و ${(xs.length - n).toLocaleString("fa-IR")} مبحث دیگر` : "");

/** Every sentence is computed from stored results. No model is involved. */
export function subjectInsights(s: SubjectStat, now: Date): Insight[] {
  const by = (st: MasteryStatus) => s.topics.filter((t) => masteryStatus(t) === st);
  const mastered = by("mastered"), weak = by("weak"), learning = by("learning");
  const due = s.topics.filter((t) => t.nextReviewAt && t.nextReviewAt <= now);
  const out: Insight[] = [];
  if (!mastered.length && !weak.length && !learning.length) return [{ kind: "next", text: "هنوز داده‌ای برای تحلیل این درس ثبت نشده است." }];
  if (mastered.length) out.push({ kind: "progress", text: `به ${names(mastered)} مسلط شده است.` });
  if (weak.length) out.push({ kind: "weak", text: `در ${names(weak.sort((a, b) => a.masteryScore - b.masteryScore))} هنوز مشکل دارد.` });
  if (due.length) out.push({ kind: "review", text: `وقت مرور ${names(due)} رسیده است.` });
  const h = s.history;
  if (h.length >= 2) {
    const diff = Math.round(h[h.length - 1].progress - h[0].progress);
    out.push({ kind: "trend", text: diff > 0 ? `از اولین ثبت تا امروز ${diff.toLocaleString("fa-IR")} واحد پیشرفت کرده است.` : diff < 0 ? `پیشرفت این درس ${Math.abs(diff).toLocaleString("fa-IR")} واحد پایین آمده است.` : "پیشرفت این درس در این مدت ثابت مانده است." });
  }
  const next = weak[0] ?? learning.find((t) => t.masteryScore < MASTERED_AT) ?? by("not_started")[0];
  if (next) out.push({ kind: "next", text: `پیشنهاد هفته بعد: «${next.title}».` });
  return out;
}
