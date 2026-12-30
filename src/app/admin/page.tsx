import Link from "next/link";
import { BarChart } from "@/components/chart";
import { QuotaBox } from "@/components/admin/quota-box";
import { Bar, Card, CardHead, Empty, PageTitle, Stat } from "@/components/ui";
import { can } from "@/domain/permissions";
import { fa } from "@/lib/utils";
import { quotaStatus } from "@/server/ai/quota";
import { cloudflareCredentials } from "@/server/ai/providers";
import { requirePage } from "@/server/auth";
import { overview } from "@/server/services/reports";

export default async function AdminHome() {
  const u = await requirePage("reports.read"), [o, quota] = await Promise.all([overview(u), can(u.role, "usage.read") ? quotaStatus() : null]);
  return (
    <div className="space-y-5"><PageTitle title="نمای کلی" />
      {quota ? <QuotaBox q={quota} configured={!!cloudflareCredentials()} compact /> : null}
      <Card className="grid grid-cols-2 gap-5 md:grid-cols-4"><Stat label="دانش‌آموزان" value={fa(o.students)} /><Stat label="ورود در ۷ روز" value={fa(o.activeWeek)} /><Stat label="پیام به معلم‌ها در ۷ روز" value={fa(o.messagesWeek)} /><Stat label="تمرین و آزمون در ۷ روز" value={fa(o.examsWeek)} /></Card>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card data-tone="navy"><CardHead title="دانش‌آموزان فعال هر روز" note="کسانی که در ۱۴ روز گذشته سؤالی را پاسخ داده‌اند" /><BarChart label="تعداد دانش‌آموز فعال در هر روز" unit="نفر" data={o.daily.map((d) => ({ day: d.day, value: d.n }))} /></Card>
        <Card><CardHead title="میانگین پیشرفت درس‌ها" /><ul className="space-y-4">{o.progress.map((p) => <li key={p.code} data-tone={p.color}><div className="mb-1 flex justify-between"><span>{p.name}</span><b>{p.average === null ? "بدون داده" : `${fa(p.average)}٪`}</b></div><Bar value={p.average ?? 0} label={`میانگین پیشرفت ${p.name}`} /></li>)}</ul></Card>
        <Card className="lg:col-span-2"><CardHead title="نیازمند توجه" note="بیشترین تعداد مبحث ضعیف" />{o.attention.length ? <ul className="divide-y divide-line">{o.attention.map((s) => <li key={s.id} className="flex items-center justify-between gap-3 py-2.5"><Link href={`/admin/students/${s.id}`} className="font-semibold text-turq underline underline-offset-4">{s.fullName}</Link><span className="text-soft">{s.className ?? "بدون کلاس"}، {fa(s.weak)} مبحث ضعیف</span></li>)}</ul> : <Empty title="موردی نیست">وقتی دانش‌آموزی در مبحثی ضعیف بماند، نامش اینجا می‌آید.</Empty>}</Card>
      </div>
    </div>
  );
}
