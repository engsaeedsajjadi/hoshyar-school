import type { Metadata } from "next";
import { AccountActions } from "@/components/account-actions";
import { Page } from "@/components/student/nav";
import { Card, PageTitle } from "@/components/ui";
import { requireStudentPage } from "@/server/auth";
import { listSessions } from "@/server/services/accounts";
import { studentSelf } from "@/server/services/student-home";

export const metadata: Metadata = { title: "حساب من" };
export default async function AccountPage() {
  const u = await requireStudentPage(), [me, sessions] = [await studentSelf(u), await listSessions(u.id)];
  return (
    <Page className="max-w-3xl space-y-5"><PageTitle title="حساب من" />
      <Card><dl className="grid gap-4 sm:grid-cols-2 [&_dd]:font-semibold [&_dt]:text-sm [&_dt]:text-soft"><div><dt>نام</dt><dd>{me.fullName}</dd></div><div><dt>نام کاربری</dt><dd><bdi dir="ltr">{me.username}</bdi></dd></div><div><dt>پایه و کلاس</dt><dd>{me.gradeTitle}{me.className ? `، ${me.className}` : ""}</dd></div><div><dt>شناسه دانش‌آموز</dt><dd><bdi dir="ltr">{me.studentNumber}</bdi></dd></div></dl><p className="mt-4 text-sm text-soft">اگر چیزی اشتباه است، به مدیر مدرسه بگو تا درستش کند.</p></Card>
      <AccountActions sessions={sessions.map((s) => ({ id: s.id, userAgent: s.userAgent ?? "", lastSeenAt: s.lastSeenAt.toISOString(), current: s.id === u.sessionId }))} />
    </Page>
  );
}
