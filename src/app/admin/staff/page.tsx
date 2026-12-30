import { NewStaff, StaffTable } from "@/components/admin/school";
import { Card, PageTitle } from "@/components/ui";
import { requirePage } from "@/server/auth";
import { listStaff } from "@/server/services/accounts";
import { listClasses } from "@/server/services/students";
export default async function StaffPage() {
  const u = await requirePage("staff.manage"), [staff, classes] = await Promise.all([listStaff(), listClasses(u)]);
  return <><PageTitle title="کارکنان" action={<NewStaff />} /><Card><StaffTable me={u.id} classes={classes.map(({ id, name }) => ({ id, name }))} staff={staff.map((s) => ({ ...s, lastLoginAt: s.lastLoginAt?.toISOString() ?? null }))} /></Card></>;
}
