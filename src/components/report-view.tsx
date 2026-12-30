import Link from "next/link";
import { LineChart } from "@/components/chart";
import { KHATAM } from "@/components/learn/avatar";
import { MosaicLegend, Tile } from "@/components/learn/mosaic";
import { Badge, Card, CardHead, Empty, Table } from "@/components/ui";
import { formatDate, relativeTime } from "@/domain/calendar";
import { LEVEL_LABELS } from "@/domain/mastery";
import { cn, fa } from "@/lib/utils";
import type { ReportCard } from "@/server/services/reports";

const KIND = { progress: "پیشرفت", weak: "نیازمند کار", review: "مرور", trend: "روند", next: "هفته بعد" } as const;
/** The digital report card. The same view serves the student and the staff. */
export function ReportView({ report: r, linkExams }: { report: ReportCard; linkExams?: boolean }) {
  const rows: [string, (s: ReportCard["subjects"][number]) => React.ReactNode][] = [
    ["سطح اولیه", (s) => LEVEL_LABELS[s.initialLevel]], ["سطح فعلی", (s) => LEVEL_LABELS[s.currentLevel]], ["تعداد جلسه‌ها", (s) => fa(s.sessions)], ["آخرین جلسه", (s) => (s.lastSession ? relativeTime(s.lastSession) : "—")], ["تعداد تمرین‌ها", (s) => fa(s.exercises)],
    ["میانگین آزمون‌ها", (s) => (s.examAverage === null ? "—" : `${fa(s.examAverage)}٪ (${fa(s.examCount)} آزمون)`)], ["پیشرفت", (s) => `${fa(s.progress)}٪`], ["میزان تسلط", (s) => `${fa(s.mastery)}٪`],
    ["نقاط قوت", (s) => s.strong.slice(0, 3).join("، ") || "—"], ["نقاط ضعف", (s) => s.weak.slice(0, 3).join("، ") || "—"],
  ];
  const hasHistory = r.subjects.some((s) => s.history.length);
  return (
    <div className="space-y-5">
      <Card><Table><thead><tr><th>معیار</th>{r.subjects.map((s) => <th key={s.id}>{s.name}</th>)}</tr></thead><tbody>{rows.map(([label, get]) => <tr key={label}><td className="font-semibold">{label}</td>{r.subjects.map((s) => <td key={s.id}>{get(s)}</td>)}</tr>)}</tbody></Table></Card>
      <Card><CardHead title="روند پیشرفت" note="درصد مبحث‌های یادگرفته‌شده در هر درس" />{hasHistory ? <LineChart label="روند پیشرفت سه درس" series={r.subjects.map((s) => ({ name: s.name, color: s.color, points: s.history.map((h) => ({ day: h.day, value: h.progress })) }))} /> : <Empty title="هنوز داده‌ای ثبت نشده است" />}</Card>
      {r.subjects.map((s) => (
        <Card key={s.id} data-tone={s.color} className="space-y-4"><h2 className="flex items-center gap-2 text-lg"><svg viewBox="0 0 100 100" aria-hidden className="size-5"><path d={KHATAM} fill="var(--tone)" /></svg>{s.name}</h2>
          <ul className="space-y-1.5">{s.insights.map((i, k) => <li key={k} className="flex flex-wrap items-baseline gap-2"><Badge tone={i.kind === "weak" ? "bad" : i.kind === "progress" ? "good" : i.kind === "review" ? "warn" : "neutral"}>{KIND[i.kind]}</Badge><span>{i.text}</span></li>)}</ul>
          <details><summary className="min-h-10 cursor-pointer font-semibold">همه مبحث‌ها</summary><div className="my-2"><MosaicLegend /></div><Table><thead><tr><th>مبحث</th><th>تسلط</th><th>پاسخ‌ها</th><th>مرور بعدی</th></tr></thead><tbody>{s.topics.map((t) => <tr key={t.topicId}><td><span className="flex items-center gap-2"><Tile status={t.status} className="size-5 shrink-0" />{t.title}</span></td><td>{t.attempts ? `${fa(t.masteryScore)}٪` : "—"}</td><td>{fa(t.attempts)}</td><td>{formatDate(t.nextReviewAt)}</td></tr>)}</tbody></Table></details>
          {s.mistakes.length ? <details><summary className="min-h-10 cursor-pointer font-semibold">اشتباه‌های ثبت‌شده</summary><ul className="mt-2 space-y-2">{s.mistakes.map((m, k) => <li key={k} className="rounded-lg bg-paper px-3 py-2"><b>{m.type}</b>{m.occurrences > 1 ? ` (${fa(m.occurrences)} بار)` : ""} <Badge tone={m.status === "corrected" ? "good" : "warn"}>{m.status === "corrected" ? "برطرف شد" : "باز"}</Badge><p className="text-sm break-words text-soft"><bdi>{m.description}</bdi></p></li>)}</ul></details> : null}
          {s.exams.length ? <details><summary className="min-h-10 cursor-pointer font-semibold">آزمون‌ها</summary><ul className="mt-1 divide-y divide-line">{[...s.exams].reverse().map((e) => <li key={e.id} className="flex justify-between gap-3 py-2"><span>{linkExams ? <Link href={`/attempt/${e.id}`} className="text-turq underline underline-offset-4">{e.title}</Link> : e.title} <span className="text-sm text-soft">{formatDate(e.at)}</span></span><b>{fa(e.percent)}٪</b></li>)}</ul></details> : null}
        </Card>
      ))}
      <Card id="badges"><CardHead title="نشان‌ها" note={`${fa(r.achievements.points)} امتیاز، ${fa(r.achievements.streak)} روز پیاپی`} /><ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{r.achievements.badges.map((b) => <li key={b.code} className={cn("flex items-center gap-3 rounded-xl border border-line p-3", !b.earnedAt && "bg-paper text-soft")}><svg viewBox="0 0 100 100" aria-hidden className="size-10 shrink-0"><path d={KHATAM} fill={b.earnedAt ? "#b0690c" : "none"} stroke={b.earnedAt ? "#b0690c" : "#b8c4d3"} strokeWidth="5" /></svg><span><b className="block">{b.title}</b><span className="text-sm">{b.earnedAt ? `گرفتی: ${formatDate(b.earnedAt)}` : b.description}</span></span></li>)}</ul></Card>
    </div>
  );
}
