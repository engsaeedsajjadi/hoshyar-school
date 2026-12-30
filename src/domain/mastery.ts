/** Learning state arithmetic: mastery, spaced repetition and progress. */

export type MasteryStatus = "not_started" | "learning" | "weak" | "mastered";
export const MASTERED_AT = 80;
export const WEAK_BELOW = 50;
export const MIN_ATTEMPTS = 4;

export const MASTERY_LABELS: Record<MasteryStatus, string> = {
  not_started: "شروع نشده", learning: "در حال یادگیری", weak: "نیازمند تقویت", mastered: "یاد گرفته",
};

export function masteryStatus(m: { masteryScore: number; attempts: number; taughtAt?: Date | null } | undefined): MasteryStatus {
  if (!m || (m.attempts === 0 && !m.taughtAt)) return "not_started";
  if (m.attempts >= MIN_ATTEMPTS && m.masteryScore >= MASTERED_AT) return "mastered";
  if (m.attempts >= 2 && m.masteryScore < WEAK_BELOW) return "weak";
  return "learning";
}

const WEIGHT: Record<number, number> = { 1: 0.25, 2: 0.32, 3: 0.4 };

/** Exponential moving average: recent answers matter more, harder questions weigh more. */
export function updateMastery(prev: number, ratio: number, difficulty: number): number {
  const w = WEIGHT[difficulty] ?? WEIGHT[2];
  const next = prev + w * (Math.min(1, Math.max(0, ratio)) * 100 - prev);
  return Math.round(next * 10) / 10;
}

export const DEFAULT_INTERVALS = [0, 1, 3, 7, 30];
const DAY = 86_400_000;

export function reviewFactor(mastery: number): number {
  if (mastery < 50) return 0.5;
  if (mastery < 80) return 1;
  return mastery < 90 ? 1.2 : 1.5;
}

/**
 * Moves a topic along the review ladder (end of session, 1, 3, 7, 30 days).
 * A pass climbs one step, but only when the review was due: repeating a topic
 * five times in one afternoon must not count as a month of retention.
 */
export function scheduleReview(input: {
  stage: number; nextReviewAt: Date | null; percent: number; mastery: number; now: Date; intervals?: number[];
}): { stage: number; nextReviewAt: Date } {
  const intervals = input.intervals?.length ? input.intervals : DEFAULT_INTERVALS;
  const due = !input.nextReviewAt || input.now.getTime() >= input.nextReviewAt.getTime() - DAY / 2;
  let stage = input.stage;
  if (input.percent < 50) stage = 1;
  else if (input.percent >= 70 && due) stage = Math.min(intervals.length - 1, stage + 1);
  else if (!due) return { stage, nextReviewAt: input.nextReviewAt! };
  stage = Math.max(1, stage);
  const days = Math.max(0.5, intervals[stage] * reviewFactor(input.mastery));
  return { stage, nextReviewAt: new Date(input.now.getTime() + days * DAY) };
}

/** progress = share of the whole syllabus mastered so far; mastery = average over topics already studied */
export function subjectProgress(topicCount: number, rows: { masteryScore: number; attempts: number }[]) {
  const studied = rows.filter((r) => r.attempts > 0);
  const sum = studied.reduce((s, r) => s + r.masteryScore, 0);
  return {
    progress: topicCount ? Math.round((sum / topicCount) * 10) / 10 : 0,
    mastery: studied.length ? Math.round((sum / studied.length) * 10) / 10 : 0,
    studied: studied.length,
  };
}

export type Level = "unknown" | "zero" | "beginner" | "intermediate" | "advanced";
export const LEVEL_LABELS: Record<Level, string> = {
  unknown: "تعیین نشده", zero: "شروع از صفر", beginner: "مقدماتی", intermediate: "متوسط", advanced: "پیشرفته",
};

export function levelFromShare(share: number): Level {
  if (share <= 0.05) return "zero";
  if (share < 0.4) return "beginner";
  return share < 0.75 ? "intermediate" : "advanced";
}

// ---------- placement ----------
export type PlacementAnswer = { chapterIndex: number; ratio: number };
export const PLACEMENT_STOP_AFTER = 4;

/** Stops early for a beginner: four wrong answers in a row say enough. */
export function placementShouldStop(answers: PlacementAnswer[]): boolean {
  const last = answers.slice(-PLACEMENT_STOP_AFTER);
  return last.length === PLACEMENT_STOP_AFTER && last.every((a) => a.ratio < 0.5);
}

export function placementResult(chapterCount: number, answers: PlacementAnswer[]): { startChapterIndex: number; level: Level } {
  const byChapter = Array.from({ length: chapterCount }, (_, i) => {
    const xs = answers.filter((a) => a.chapterIndex === i);
    return xs.length ? xs.reduce((s, a) => s + a.ratio, 0) / xs.length : 0;
  });
  const passed = byChapter.filter((r) => r >= 0.6).length;
  const firstGap = byChapter.findIndex((r) => r < 0.6);
  return { startChapterIndex: firstGap === -1 ? chapterCount - 1 : firstGap, level: levelFromShare(passed / Math.max(1, chapterCount)) };
}
