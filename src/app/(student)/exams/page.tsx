import type { Metadata } from "next";
import Link from "next/link";
import { ExamPicker } from "@/components/student/exam-picker";
import { Page } from "@/components/student/nav";
import { Badge, Card, CardHead, Empty, PageTitle, Table } from "@/components/ui";
import { formatDateTime } from "@/domain/calendar";
import { fa } from "@/lib/utils";
import { requireStudentPage } from "@/server/auth";
import { KIND_LABELS, listResults } from "@/server/services/assessments";
import { listSubjects } from "@/server/services/learning";
import { subjectMap } from "@/server/services/student-home";

export const metadata: Metadata = { title: "تمرین و آزمون" };
export default async function ExamsPage({ searchParams }: { searchParams: Promise<{ subject?: string }> }) {
  const u = await requireStudentPage(), [list, results, { subject }] = [await listSubjects(), await listResults(u.studentId, { limit: 30 }), await searchParams];
  const subjects = await Promise.all(list.map(async (s) => ({ code: s.code, name: s.name, color: s.color, chapters: await subjectMap(u.studentId, u.gradeId, s.id) })));
  return (
    <Page className="space-y-6"><PageTitle title="تمرین و آزمون" note="در تمرین بعد از هر پاسخ راهنمایی می‌گیری. در آزمون نتیجه آخر کار می‌آید." />
      <ExamPicker subjects={subjects} initial={subject} />
      <Card><CardHead title="نتیجه‌ها" />{results.length ? <Table><thead><tr><th>عنوان</th><th>نوع</th><th>زمان</th><th>نتیجه</th></tr></thead><tbody>{results.map((r) => <tr key={r.id}><td><Link href={`/attempt/${r.id}`} className="font-semibold text-turq underline underline-offset-4">{r.title}</Link></td><td>{KIND_LABELS[r.kind]}</td><td>{formatDateTime(r.completedAt ?? r.startedAt)}</td><td>{r.status === "in_progress" ? <Badge tone="warn">نیمه‌کاره</Badge> : r.status === "pending_review" ? <Badge tone="tone">در انتظار تصحیح</Badge> : <b>{fa(r.percent)}٪</b>}</td></tr>)}</tbody></Table> : <Empty title="هنوز تمرین یا آزمونی نداده‌ای">از بالا یک مبحث را انتخاب کن.</Empty>}</Card>
    </Page>
  );
}
