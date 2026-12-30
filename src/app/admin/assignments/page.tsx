import { AssignmentTable, NewAssignment } from "@/components/admin/teaching";
import { Card, Empty, PageTitle } from "@/components/ui";
import { requirePage } from "@/server/auth";
import { outline } from "@/server/services/curriculum";
import { listAssignments } from "@/server/services/question-bank";
import { listClasses } from "@/server/services/students";
export default async function AssignmentsPage() {
  const u = await requirePage("assignments.manage"), [list, subjects, classes] = await Promise.all([listAssignments(u), outline(), listClasses(u)]);
  return <><PageTitle title="تکلیف‌ها" note="تکلیف در «کارهای باز» همه دانش‌آموزان کلاس می‌آید." action={<NewAssignment classes={classes.map(({ id, name }) => ({ id, name }))} subjects={subjects.map((s) => ({ id: s.id, name: s.name, chapters: s.chapters.map((c) => ({ id: c.id, title: c.title, topics: c.topics.map((t) => ({ id: t.id, title: t.title })) })) }))} />} /><Card>{list.length ? <AssignmentTable list={list.map((a) => ({ ...a, dueAt: a.dueAt?.toISOString() ?? null, createdAt: a.createdAt.toISOString() }))} /> : <Empty title="هنوز تکلیفی نداده‌اید" />}</Card></>;
}
