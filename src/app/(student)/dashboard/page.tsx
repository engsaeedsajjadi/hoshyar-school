import type { Metadata } from "next";
import Link from "next/link";
import { BookOpenCheck, Flame, Play, Star } from "lucide-react";
import { LineChart } from "@/components/chart";
import { KHATAM } from "@/components/learn/avatar";
import { Page } from "@/components/student/nav";
import { PlanDay } from "@/components/student/plan";
import { StartButton } from "@/components/student/start-button";
import { TeacherCardView } from "@/components/student/teacher-card";
import { Badge, Button, Card, CardHead, Empty } from "@/components/ui";
import { formatDate } from "@/domain/calendar";
import { fa } from "@/lib/utils";
import { requireStudentPage } from "@/server/auth";
import { dashboard } from "@/server/services/student-home";

export const metadata: Metadata = { title: "خانه" };
export default async function DashboardPage() {
  const d = await dashboard(await requireStudentPage()), earned = d.achievements.badges.filter((b) => b.earnedAt);
  const pending = d.pending.open.length + d.pending.assignments.length, hasHistory = d.history.some((h) => h.points.length);
  return (
    <Page className="space-y-6">
      <section className="relative overflow-hidden rounded-2xl bg-navy px-5 py-6 text-white sm:px-8">
        <svg viewBox="0 0 300 200" aria-hidden className="absolute inset-y-0 end-0 h-full opacity-60">{[0, 1, 2, 3, 4, 5].map((i) => <path key={i} d={KHATAM} transform={`translate(${(i % 3) * 94 + 10} ${Math.floor(i / 3) * 94 + 4})`} fill={i === 1 || i === 3 ? "#0e9488" : "#12285a"} />)}</svg>
        <div className="relative max-w-xl"><h1 className="text-2xl sm:text-3xl">سلام {d.firstName}</h1><p className="mt-1.5 text-lg text-white/90">{d.message}</p>
          {d.continueWith ? <Button asChild size="lg" className="mt-4 bg-white text-navy hover:bg-white/90"><Link href={`/class/${d.continueWith.code}${d.continueWith.conversationId ? `?c=${d.continueWith.conversationId}` : ""}`}><Play className="-scale-x-100 fill-current" aria-hidden />ادامه {d.continueWith.name}</Link></Button> : null}
        </div>
      </section>
      <section aria-label="معلم‌های تو" className="grid gap-4 md:grid-cols-3">{d.cards.map((c) => <TeacherCardView key={c.subject.id} card={c} />)}</section>
      <div className="grid gap-4 lg:grid-cols-[1.25fr_1fr]">
        <Card><CardHead title="برنامه امروز" action={<Link href="/plan" className="text-turq underline underline-offset-4">برنامه هفته</Link>} />{d.today.length ? <PlanDay items={d.today} /> : <p className="text-soft">برای امروز کاری در برنامه نیست.</p>}</Card>
        <Card><CardHead title="کارهای باز" note={pending ? undefined : "همه را انجام داده‌ای."} />
          {pending ? <ul className="divide-y divide-line">
            {d.pending.assignments.map((a) => <li key={a.assignmentId} className="flex items-center justify-between gap-3 py-2.5"><div className="min-w-0"><p className="font-semibold">{a.title}</p><p className="text-sm text-soft">{a.subjectName}{a.dueAt ? `، تا ${formatDate(a.dueAt)}` : ""}</p></div><StartButton size="sm" variant="outline" body={{ assignmentId: a.assignmentId }}>انجام بده</StartButton></li>)}
            {d.pending.open.map((a) => <li key={a.attemptId} className="flex items-center justify-between gap-3 py-2.5"><div className="min-w-0"><p className="font-semibold">{a.title}</p><p className="text-sm text-soft">نیمه‌کاره</p></div><Button asChild size="sm" variant="outline"><Link href={`/attempt/${a.attemptId}`}>ادامه</Link></Button></li>)}
          </ul> : null}
          {d.reviews.length ? <div className="mt-3 border-t border-line pt-3"><p className="mb-2 text-sm font-semibold">وقت مرور</p><ul className="flex flex-wrap gap-2">{d.reviews.slice(0, 5).map((r) => <li key={r.topicId}><StartButton size="sm" variant="soft" body={{ subject: r.subjectCode, kind: "practice", topicId: r.topicId, count: 3 }}>{r.title}</StartButton></li>)}</ul></div> : null}
        </Card>
        <Card><CardHead title="پیشرفت من" note="درصد مبحث‌هایی که یاد گرفته‌ای" />{hasHistory ? <LineChart label="پیشرفت سه درس در طول زمان" series={d.history.map((h) => ({ name: h.name, color: h.color, points: h.points }))} /> : <Empty title="هنوز چیزی ثبت نشده" icon={<BookOpenCheck />}>بعد از اولین تمرین یا آزمون، نمودار اینجا می‌آید.</Empty>}</Card>
        <Card><CardHead title="دستاوردها" /><div className="flex gap-6"><p className="flex items-center gap-2"><Star className="size-6 text-warn" aria-hidden /><b className="text-2xl">{fa(d.achievements.points)}</b> امتیاز</p><p className="flex items-center gap-2"><Flame className="size-6 text-warn" aria-hidden /><b className="text-2xl">{fa(d.achievements.streak)}</b> روز پیاپی</p></div>
          {earned.length ? <ul className="mt-4 flex flex-wrap gap-2">{earned.map((b) => <li key={b.code}><Badge tone="good" title={b.description}>{b.title}</Badge></li>)}</ul> : <p className="mt-3 text-soft">اولین نشانت با اولین کلاس می‌آید.</p>}
          <Link href="/report#badges" className="mt-3 inline-block text-turq underline underline-offset-4">همه نشان‌ها</Link></Card>
      </div>
    </Page>
  );
}
