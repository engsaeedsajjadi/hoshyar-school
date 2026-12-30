export type AchievementStats = {
  placements: number; subjectCount: number; correctAnswers: number; masteredTopics: number; studyDays: number;
  streak: number; perfectExams: number; examsDone: number; correctedMistakes: number; classMessages: number;
};
export const ACHIEVEMENTS: { code: string; title: string; description: string; points: number; test: (s: AchievementStats) => boolean }[] = [
  { code: "ready", title: "آماده شروع", description: "هر سه آزمون تعیین سطح را انجام دادی.", points: 30, test: (s) => s.subjectCount > 0 && s.placements >= s.subjectCount },
  { code: "first_class", title: "اولین کلاس", description: "اولین گفت‌وگو با معلم هوشمند.", points: 10, test: (s) => s.classMessages >= 1 },
  { code: "ten_right", title: "ده پاسخ درست", description: "ده سؤال را درست پاسخ دادی.", points: 20, test: (s) => s.correctAnswers >= 10 },
  { code: "hundred_right", title: "صد پاسخ درست", description: "صد سؤال را درست پاسخ دادی.", points: 100, test: (s) => s.correctAnswers >= 100 },
  { code: "first_mastery", title: "تسلط اول", description: "یک مبحث را کامل یاد گرفتی.", points: 40, test: (s) => s.masteredTopics >= 1 },
  { code: "ten_mastery", title: "ده مبحث مسلط", description: "به ده مبحث مسلط شدی.", points: 150, test: (s) => s.masteredTopics >= 10 },
  { code: "streak_3", title: "سه روز پیاپی", description: "سه روز پشت سر هم درس خواندی.", points: 30, test: (s) => s.streak >= 3 },
  { code: "streak_7", title: "یک هفته پیاپی", description: "هفت روز پشت سر هم درس خواندی.", points: 80, test: (s) => s.streak >= 7 },
  { code: "perfect_exam", title: "آزمون بی‌نقص", description: "در یک آزمون نمره کامل گرفتی.", points: 60, test: (s) => s.perfectExams >= 1 },
  { code: "fixer", title: "اشتباه‌یاب", description: "پنج اشتباه پرتکرارت را برطرف کردی.", points: 50, test: (s) => s.correctedMistakes >= 5 },
];
export const earnedCodes = (s: AchievementStats) => ACHIEVEMENTS.filter((a) => a.test(s)).map((a) => a.code);
export const totalPoints = (codes: string[], correctAnswers: number, mastered: number) =>
  ACHIEVEMENTS.filter((a) => codes.includes(a.code)).reduce((s, a) => s + a.points, 0) + correctAnswers * 2 + mastered * 20;

/** Consecutive study days ending today or yesterday. `days` are YYYY-MM-DD, any order. */
export function streakOf(days: string[], today: string): number {
  const set = new Set(days);
  const back = (d: string) => new Date(Date.parse(d) - 86_400_000).toISOString().slice(0, 10);
  let d = set.has(today) ? today : back(today), n = 0;
  while (set.has(d)) { n++; d = back(d); }
  return n;
}
