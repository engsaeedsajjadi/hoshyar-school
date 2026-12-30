import { AccountActions } from "@/components/account-actions";
import { PageTitle } from "@/components/ui";
import { requirePage } from "@/server/auth";
import { listSessions } from "@/server/services/accounts";
export default async function AdminAccount() {
  const u = await requirePage("reports.read"), sessions = await listSessions(u.id);
  return <div className="max-w-3xl space-y-5"><PageTitle title="حساب من" note={u.fullName} /><AccountActions sessions={sessions.map((s) => ({ id: s.id, userAgent: s.userAgent ?? "", lastSeenAt: s.lastSeenAt.toISOString(), current: s.id === u.sessionId }))} /></div>;
}
