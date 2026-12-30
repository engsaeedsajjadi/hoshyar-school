import { z } from "zod";
import { BookCard, CatalogTable, HostList, ManualAddress, StartSync, SyncFilter, SyncHistory, SyncRunner } from "@/components/admin/books";
import { UploadSource } from "@/components/admin/sources";
import { Card, CardHead, PageTitle } from "@/components/ui";
import { validYear } from "@/domain/book-identity";
import { can } from "@/domain/permissions";
import { requirePage } from "@/server/auth";
import { gradeSeven, listGrades } from "@/server/services/students";
import { jobHistory, syncOverview } from "@/server/textbooks/jobs";
import { currentYear } from "@/server/textbooks/registry";

export default async function BookSyncPage({ searchParams }: { searchParams: Promise<{ year?: string; grade?: string }> }) {
  const user = await requirePage("curriculum.manage"), q = await searchParams, now = await currentYear(), grades = await listGrades(), start = Number(now.slice(0, 4));
  const year = q.year && validYear(q.year) ? q.year : now, gradeId = z.uuid().safeParse(q.grade).success && grades.some((g) => g.id === q.grade) ? q.grade! : (await gradeSeven()).id;
  const years = [...new Set([year, ...[1, 0, -1, -2].map((d) => `${start + d}-${start + d + 1}`)])].sort().reverse();
  const [data, history] = await Promise.all([syncOverview(gradeId, year), jobHistory(gradeId, year)]), subjects = data.cards.map((c) => ({ id: c.subject.id, name: c.subject.name }));
  return (
    <div className="space-y-5"><PageTitle title="همگام‌سازی خودکار کتاب‌های درسی" note="کتاب از ناشر رسمی دریافت، بررسی و خوانده می‌شود. معلم‌ها فقط بعد از تأیید و فعال‌سازی شما از آن درس می‌دهند." action={<SyncFilter years={years} year={year} grades={grades.map((g) => ({ id: g.id, title: g.title }))} gradeId={gradeId} />} />
      <SyncRunner busy={data.busy} due={data.cards.some((c) => c.job && !c.job.finishedAt && !c.job.waiting)} />
      <div className="grid gap-4 lg:grid-cols-3">{data.cards.map((c) => <BookCard key={c.subject.id} card={c} year={year} />)}</div>
      <Card><CardHead title="دریافت کتاب‌ها" note="اگر سایت رسمی از سرور باز نشد، فایل را خودتان از ناشر بگیرید و بارگذاری کنید. بررسی‌ها و تأیید همان است." /><div className="flex flex-wrap items-end justify-between gap-4"><StartSync key={gradeId + year} cards={data.cards} year={year} gradeId={gradeId} /><div className="flex flex-wrap gap-2"><ManualAddress subjects={subjects} year={year} gradeId={gradeId} hosts={[...data.officialHosts, ...data.hosts.filter((h) => h.approved).map((h) => h.host)]} /><UploadSource key={year} book year={year} subjects={subjects.map((s) => ({ ...s, topics: [] }))} /></div></div></Card>
      <CatalogTable data={data} year={year} gradeId={gradeId} />
      <HostList hosts={data.hosts} canDecide={can(user.role, "settings.manage")} />
      <SyncHistory list={history} />
    </div>
  );
}
