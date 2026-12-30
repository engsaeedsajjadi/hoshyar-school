import { StudentNav } from "@/components/student/nav";
import { requireStudentPage } from "@/server/auth";
export default async function StudentLayout({ children }: { children: React.ReactNode }) {
  const user = await requireStudentPage();
  return <><StudentNav name={user.fullName} />{children}</>;
}
