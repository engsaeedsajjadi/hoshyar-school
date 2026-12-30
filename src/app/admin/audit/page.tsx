import { Pager } from "@/components/admin/pager";
import { Button, Card, Empty, PageTitle, Select, Table } from "@/components/ui";
import { formatDateTime } from "@/domain/calendar";
import { requirePage } from "@/server/auth";
import { auditList } from "@/server/services/reports";

const GROUPS = { "auth.": "ورود و رمز", "student.": "دانش‌آموزان", "staff.": "کارکنان", "agent.": "معلم‌های هوشمند", "prompt.": "پرامپت‌ها", "provider.": "ارائه‌دهنده", "source.": "منابع", "question.": "سؤال‌ها", "safety.": "ایمنی", "settings.": "تنظیمات", "system.": "سامانه" };
export default async function AuditPage({ searchParams }: { searchParams: Promise<{ page?: string; action?: string }> }) {
  await requirePage("audit.read");
  const q = await searchParams, action = q.action && q.action in GROUPS ? q.action : undefined, r = await auditList({ page: Math.max(1, Number(q.page) || 1), action });
  return (
    <><PageTitle title="رویدادها" note="هر تغییر مدیریتی، ورود و تلاش ناموفق اینجا ثبت می‌شود." /><Card><form className="mb-4 flex gap-2"><Select name="action" defaultValue={action ?? ""} aria-label="نوع رویداد" className="max-w-60"><option value="">همه</option>{Object.entries(GROUPS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select><Button type="submit" variant="outline">نمایش</Button></form>
      {r.rows.length ? <Table><thead><tr><th>زمان</th><th>چه کسی</th><th>رویداد</th><th>جزئیات</th><th>IP</th></tr></thead><tbody>{r.rows.map((e) => <tr key={e.id}><td className="whitespace-nowrap">{formatDateTime(e.createdAt)}</td><td>{e.actor ?? "سامانه"}</td><td><code dir="ltr">{e.action}</code></td><td className="max-w-80 text-sm break-words text-soft"><bdi dir="ltr">{Object.keys(e.metadata).length ? JSON.stringify(e.metadata) : ""}</bdi></td><td><bdi dir="ltr" className="text-sm">{e.ip}</bdi></td></tr>)}</tbody></Table> : <Empty title="رویدادی نیست" />}<Pager page={r.page} pages={r.pages} query={{ action }} /></Card></>
  );
}
