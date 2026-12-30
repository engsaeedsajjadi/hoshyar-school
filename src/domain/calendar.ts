/** Dates in the school's time zone. Weeks start on Saturday, as in Iran. */
export const TIME_ZONE = "Asia/Tehran";
export const WEEKDAYS = ["شنبه", "یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه"];

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });

/** YYYY-MM-DD of an instant in the school's time zone */
export const localDay = (d: Date) => dayFmt.format(d);

export function addDays(day: string, n: number): string {
  const d = new Date(day + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 0 = Saturday … 6 = Friday */
export const weekdayIndex = (day: string) => (new Date(day + "T12:00:00Z").getUTCDay() + 1) % 7;
export const weekStart = (day: string) => addDays(day, -weekdayIndex(day));
/** The first instant of a local day */
export function dayStart(day: string): Date {
  const guess = new Date(day + "T00:00:00Z");
  for (const minutes of [0, 180, 210, 240, 270]) {
    const t = new Date(guess.getTime() - minutes * 60_000);
    if (localDay(t) === day && localDay(new Date(t.getTime() - 1)) !== day) return t;
  }
  return guess;
}

const fa = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("fa-IR-u-ca-persian", { timeZone: TIME_ZONE, ...o });
const dateFmt = fa({ year: "numeric", month: "long", day: "numeric" });
const shortFmt = fa({ month: "long", day: "numeric" });
const timeFmt = fa({ month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });
export const formatDate = (d: Date | string | null | undefined) => (d ? dateFmt.format(new Date(d)) : "—");
export const formatShortDate = (d: Date | string | null | undefined) => (d ? shortFmt.format(new Date(d)) : "—");
export const formatDateTime = (d: Date | string | null | undefined) => (d ? timeFmt.format(new Date(d)) : "—");

export function relativeTime(d: Date | string | null | undefined, now = new Date()): string {
  if (!d) return "هنوز شروع نشده";
  const days = Math.round((Date.parse(localDay(now)) - Date.parse(localDay(new Date(d)))) / 86_400_000);
  if (days <= 0) return "امروز";
  if (days === 1) return "دیروز";
  return days < 30 ? `${days.toLocaleString("fa-IR")} روز پیش` : formatShortDate(d);
}
