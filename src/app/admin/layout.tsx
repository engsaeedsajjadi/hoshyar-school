import type { Metadata } from "next";
import { AdminShell } from "@/components/admin/shell";
import { can } from "@/domain/permissions";
import { requirePage } from "@/server/auth";
import { listResetRequests } from "@/server/services/accounts";
import { gradingQueue } from "@/server/services/question-bank";
import { safetyList } from "@/server/services/reports";

export const metadata: Metadata = { title: "مدیریت" };
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const u = await requirePage("reports.read");
  const [safety, grading, requests] = await Promise.all([can(u.role, "safety.review") ? safetyList(u, "open") : [], can(u.role, "grading.review") ? gradingQueue(u) : [], can(u.role, "students.manage") ? listResetRequests(u) : []]);
  return <AdminShell user={{ fullName: u.fullName, role: u.role }} counts={{ safety: safety.length, grading: grading.length, requests: requests.length }}>{children}</AdminShell>;
}
