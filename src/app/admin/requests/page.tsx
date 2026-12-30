import { ResetRequests } from "@/components/admin/school";
import { Card, Empty, PageTitle } from "@/components/ui";
import { requirePage } from "@/server/auth";
import { listResetRequests } from "@/server/services/accounts";
export default async function RequestsPage() {
  const list = await listResetRequests(await requirePage("students.manage"));
  return <><PageTitle title="درخواست رمز تازه" note="پیش از تأیید، مطمئن شوید خود دانش‌آموز درخواست داده است." /><Card>{list.length ? <ResetRequests list={list.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }))} /> : <Empty title="درخواستی نیست" />}</Card></>;
}
