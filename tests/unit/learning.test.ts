import { describe, expect, it } from "vitest";
import { ACHIEVEMENTS, earnedCodes, streakOf, totalPoints } from "@/domain/achievements";
import { languageRuns } from "@/domain/bidi";
import { addDays, dayStart, localDay, weekdayIndex, weekStart } from "@/domain/calendar";
import { assignChapters, chunkPages, detectChapter } from "@/domain/chunking";
import { parseDiagram } from "@/domain/diagram";
import { diffLines } from "@/domain/diff";
import { subjectInsights } from "@/domain/insights";
import { levelFromShare, masteryStatus, placementResult, placementShouldStop, scheduleReview, subjectProgress, updateMastery } from "@/domain/mastery";
import { buildWeeklyPlan } from "@/domain/plan";

const DAY = 86_400_000, now = new Date("2026-12-29T12:00:00Z");
describe("mastery", () => {
  it("rises with right answers, falls with wrong ones, stays in 0..100", () => { let m = 0; for (let i = 0; i < 40; i++) m = updateMastery(m, 1, 3); expect(m).toBeGreaterThan(95); expect(m).toBeLessThanOrEqual(100); expect(updateMastery(m, 0, 2)).toBeLessThan(m); expect(updateMastery(50, 5, 2)).toBe(updateMastery(50, 1, 2)); expect(updateMastery(0, 1, 3)).toBeGreaterThan(updateMastery(0, 1, 1)); });
  it("is not declared after one lucky answer", () => { expect(masteryStatus({ masteryScore: 100, attempts: 1 })).toBe("learning"); expect(masteryStatus({ masteryScore: 85, attempts: 4 })).toBe("mastered"); expect(masteryStatus({ masteryScore: 20, attempts: 2 })).toBe("weak"); expect(masteryStatus(undefined)).toBe("not_started"); });
  it("progress counts the whole syllabus, mastery only what was studied", () => { expect(subjectProgress(10, [{ masteryScore: 100, attempts: 5 }, { masteryScore: 50, attempts: 2 }, { masteryScore: 0, attempts: 0 }])).toEqual({ progress: 15, mastery: 75, studied: 2 }); expect(subjectProgress(0, []).progress).toBe(0); });
});
describe("spaced repetition", () => {
  it("climbs 1, 3, 7 and 30 days, stretched by mastery", () => {
    let s = { stage: 0, nextReviewAt: null as Date | null }, t = now; const days: number[] = [];
    for (let i = 0; i < 5; i++) { s = scheduleReview({ ...s, percent: 90, mastery: 60, now: t }); days.push(Math.round((s.nextReviewAt!.getTime() - t.getTime()) / DAY)); t = s.nextReviewAt!; }
    expect(days).toEqual([1, 3, 7, 30, 30]); expect(scheduleReview({ stage: 1, nextReviewAt: now, percent: 90, mastery: 95, now }).nextReviewAt.getTime() - now.getTime()).toBe(4.5 * DAY);
  });
  it("repeating a topic the same day does not climb; failing starts over", () => { const next = new Date(now.getTime() + 7 * DAY); expect(scheduleReview({ stage: 3, nextReviewAt: next, percent: 100, mastery: 90, now })).toEqual({ stage: 3, nextReviewAt: next }); expect(scheduleReview({ stage: 4, nextReviewAt: next, percent: 20, mastery: 30, now })).toEqual({ stage: 1, nextReviewAt: new Date(now.getTime() + DAY / 2) }); });
});
describe("placement", () => {
  it("starts at the first gap", () => { const a = [0, 0, 1, 1, 2, 2].map((chapterIndex) => ({ chapterIndex, ratio: chapterIndex < 2 ? 1 : 0 })); expect(placementResult(5, a)).toEqual({ startChapterIndex: 2, level: "intermediate" }); expect(placementResult(3, [])).toEqual({ startChapterIndex: 0, level: "zero" }); expect(levelFromShare(0.9)).toBe("advanced"); });
  it("stops after four wrong answers in a row", () => { const w = { chapterIndex: 0, ratio: 0 }, r = { chapterIndex: 0, ratio: 1 }; expect(placementShouldStop([r, w, w, w])).toBe(false); expect(placementShouldStop([r, w, w, w, w])).toBe(true); });
});
describe("plan, streak and calendar", () => {
  it("weeks begin on Saturday and days follow Tehran", () => { expect(weekStart("2026-12-29")).toBe("2026-12-26"); expect(weekdayIndex("2026-12-26")).toBe(0); expect(localDay(new Date("2026-12-28T20:45:00Z"))).toBe("2026-12-29"); expect(dayStart("2026-12-29").toISOString()).toBe("2026-12-28T20:30:00.000Z"); expect(addDays("2026-12-31", 1)).toBe("2027-01-01"); });
  it("weak topics come before new ones; Friday stays free", () => {
    const t = (id: string, masteryScore: number, attempts: number) => ({ id, title: id, masteryScore, attempts, taughtAt: null, nextReviewDay: null }), p = buildWeeklyPlan({ weekStart: "2026-12-26", today: "2026-12-29", subjectIndex: 0, topics: [t("a", 90, 6), t("b", 20, 4), t("c", 0, 0), t("d", 0, 0)], startTopicId: "c" });
    expect(p.items.filter((i) => i.type === "lesson").map((i) => i.topicId)).toEqual(["b", "c"]); expect(p.items.every((i) => weekdayIndex(i.date) !== 6)).toBe(true); expect(p.focus.weak).toEqual(["b"]);
  });
  it("streak ends today or yesterday", () => { expect(streakOf(["2026-12-29", "2026-12-28", "2026-12-26"], "2026-12-29")).toBe(2); expect(streakOf(["2026-12-28"], "2026-12-29")).toBe(1); expect(streakOf(["2026-12-26"], "2026-12-29")).toBe(0); });
  it("achievements come from counts only", () => { const zero = { placements: 0, subjectCount: 3, correctAnswers: 0, masteredTopics: 0, studyDays: 0, streak: 0, perfectExams: 0, examsDone: 0, correctedMistakes: 0, classMessages: 0 }; expect(earnedCodes(zero)).toEqual([]); expect(earnedCodes({ ...zero, correctAnswers: 10, classMessages: 1 })).toEqual(["first_class", "ten_right"]); expect(totalPoints(["first_class"], 3, 1)).toBe(36); expect(new Set(ACHIEVEMENTS.map((a) => a.code)).size).toBe(ACHIEVEMENTS.length); });
});
describe("analysis", () => {
  const t = (title: string, masteryScore: number, attempts: number, due?: Date) => ({ topicId: title, title, chapterTitle: "", masteryScore, attempts, taughtAt: null, nextReviewAt: due ?? null });
  it("says nothing without data", () => { expect(subjectInsights({ code: "m", name: "ریاضی", topics: [t("x", 0, 0)], history: [], examAverage: null }, now)).toEqual([{ kind: "next", text: expect.stringContaining("هنوز داده‌ای") }]); });
  it("names progress, weakness, reviews, trend and next step from the data", () => { const r = subjectInsights({ code: "m", name: "ریاضی", topics: [t("کسر", 90, 5), t("جبر", 20, 4, new Date(now.getTime() - 1))], history: [{ day: "a", progress: 5, mastery: 0 }, { day: "b", progress: 17, mastery: 0 }], examAverage: null }, now); expect(r.map((x) => x.kind)).toEqual(["progress", "weak", "review", "trend", "next"]); expect(r[3].text).toContain("۱۲"); expect(r[4].text).toContain("جبر"); });
});
describe("sources", () => {
  it("finds chapter numbers in three languages", () => { for (const [s, n] of [["فصل ۳: جبر", 3], ["درس پنجم", 5], ["Lesson 4\nMy family", 4], ["الدَّرسُ الثّالِثُ", 3], ["متن معمولی", null]] as const) expect(detectChapter(s), s).toBe(n); });
  it("carries a chapter forward and ignores a table of contents", () => { expect(assignChapters([{ page: 1, text: "فهرست\nفصل 1\nفصل 2\nفصل 3\nفصل 4" }, { page: 2, text: "فصل 1" }, { page: 3, text: "ادامه" }, { page: 4, text: "فصل 2" }, { page: 5, text: "یادآوری فصل 1" }], new Set([1, 2, 3, 4]))).toEqual([null, 1, 1, 2, 2]); });
  it("a passage keeps its pages and never crosses a chapter", () => { const p = (page: number, chapterId: string, n: number) => ({ page, text: "جمله‌ای برای آزمایش است. ".repeat(n), chapterId, topicId: null }), r = chunkPages([p(1, "a", 10), p(2, "a", 60), p(3, "b", 10)]); expect(r.every((x) => x.content.length <= 900)).toBe(true); expect(r[0]).toMatchObject({ pageStart: 1, chapterId: "a" }); expect(r.at(-1)).toMatchObject({ pageStart: 3, pageEnd: 3, chapterId: "b" }); });
});
describe("small helpers", () => {
  it("splits text by language for reading aloud", () => { expect(languageRuns("کلمه book یعنی کتاب").map((r) => r.lang)).toEqual(["fa", "en", "fa"]); expect(languageRuns("مَدرَسَة")[0].lang).toBe("ar"); });
  it("draws only valid diagrams", () => { expect(parseDiagram('{"kind":"number_line","min":-6,"max":6,"points":[{"x":2}]}')).toBeTruthy(); for (const s of ["{", '{"kind":"x"}', '{"kind":"number_line","min":"a","max":3}']) expect(parseDiagram(s)).toBeNull(); });
  it("shows what changed between two prompts", () => { expect(diffLines("a\nb\nc", "a\nx\nc")).toEqual([{ kind: "same", text: "a" }, { kind: "del", text: "b" }, { kind: "add", text: "x" }, { kind: "same", text: "c" }]); });
});
