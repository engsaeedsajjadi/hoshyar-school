import type { Metadata } from "next";
import { Page } from "@/components/student/nav";
import { PlanDay } from "@/components/student/plan";
import { RebuildPlan } from "@/components/student/rebuild-plan";
import { Badge, Card, PageTitle } from "@/components/ui";
import { addDays, formatShortDate, localDay, weekStart, WEEKDAYS } from "@/domain/calendar";
import { requireStudentPage } from "@/server/auth";
import { planWithProgress } from "@/server/services/learning";

export const metadata: Metadata = { title: "برنامه هفته" };
export default async function PlanPage() {
  const u = await requireStudentPage(), items = await planWithProgress(u.studentId, u.gradeId), today = localDay(new Date()), start = weekStart(today);
  return (
    <Page><PageTitle title="برنامه هفته" note="برنامه از روی سطح، اشتباه‌ها و زمان مرور مبحث‌هایت ساخته می‌شود. هر کار بعد از انجام خودش تیک می‌خورد." action={<RebuildPlan />} />
      <div className="grid gap-4 md:grid-cols-2">{WEEKDAYS.map((w, i) => { const day = addDays(start, i), list = items.filter((x) => x.date === day); return (
        <Card key={day} className={day === today ? "border-2 border-tone" : day < today ? "opacity-75" : ""}><h2 className="mb-1 flex items-center gap-2 text-lg">{w}<span className="text-sm font-normal text-soft">{formatShortDate(day + "T12:00:00Z")}</span>{day === today ? <Badge tone="tone">امروز</Badge> : null}</h2>{list.length ? <PlanDay items={list} /> : <p className="text-soft">آزاد</p>}</Card>); })}</div>
    </Page>
  );
}
