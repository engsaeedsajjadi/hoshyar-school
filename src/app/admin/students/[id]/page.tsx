import { notFound } from "next/navigation";
import { z } from "zod";
import { NarrativeButton, StudentActions } from "@/components/admin/students";
import { PrintButton } from "@/components/print-button";
import { ReportView } from "@/components/report-view";
import { Alert, Badge, Card, CardHead, Empty, PageTitle } from "@/components/ui";
import { formatDate, formatDateTime } from "@/domain/calendar";
import { can } from "@/domain/permissions";
import { requirePage } from "@/server/auth";
import { AppError } from "@/server/errors";
import { studentProfile } from "@/server/services/reports";
import { listClasses } from "@/server/services/students";
import { KIND_LABELS, type Kind } from "@/server/services/assessments";

export default async function StudentPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requirePage("reports.read"), { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const p = await studentProfile(u, id).catch((e) => { if (e instanceof AppError && e.status === 404) notFound(); throw e; }), s = p.student, manage = can(u.role, "students.manage");
  return (
    <div className="space-y-5"><PageTitle title={s.fullName} note={`${s.className ?? "بدون کلاس"}، پایه هفتم`} action={<PrintButton />} />
      {p.openSafety && can(u.role, "safety.review") ? <Alert tone="bad" title="گزارش ایمنی باز دارد">در بخش «ایمنی» بررسی کنید.</Alert> : null}
      <Card className="space-y-4"><dl className="grid grid-cols-2 gap-4 md:grid-cols-5 [&_dd]:font-semibold [&_dt]:text-sm [&_dt]:text-soft"><div><dt>نام کاربری</dt><dd><bdi dir="ltr">{s.username}</bdi></dd></div><div><dt>شناسه</dt><dd><bdi dir="ltr">{s.studentNumber}</bdi></dd></div><div><dt>وضعیت</dt><dd><Badge tone={s.status === "active" ? "good" : "bad"}>{s.status === "active" ? "فعال" : s.status === "blocked" ? "مسدود" : "غیرفعال"}</Badge></dd></div><div><dt>آخرین ورود</dt><dd>{s.lastLoginAt ? formatDateTime(s.lastLoginAt) : "هنوز وارد نشده"}</dd></div><div><dt>ساخته شد</dt><dd>{formatDate(s.createdAt)}</dd></div></dl>{manage ? <StudentActions student={s} classes={await listClasses(u)} /> : null}</Card>
      <Card><CardHead title="تحلیل هفته" note="هوش مصنوعی فقط عددهای همین کارنامه را به جمله درمی‌آورد." action={manage ? <NarrativeButton id={id} again={!!p.narrative} /> : undefined} />{p.narrative ? <><p className="whitespace-pre-wrap">{p.narrative.content}</p><p className="mt-2 text-sm text-soft">{formatDateTime(p.narrative.createdAt)}، نوشته هوش مصنوعی از روی داده‌های ثبت‌شده</p></> : <p className="text-soft">هنوز نوشته نشده است. تحلیل عددی هر درس پایین‌تر همیشه به‌روز است.</p>}</Card>
      <ReportView report={p.report} />
      <Card><CardHead title="تاریخچه فعالیت" note="متن گفت‌وگوها خصوصی است و اینجا نمایش داده نمی‌شود." />{p.activity.length ? <ul className="divide-y divide-line">{p.activity.map((a, i) => <li key={i} className="flex flex-wrap justify-between gap-2 py-2"><span><Badge>{a.kind === "class" ? "کلاس" : KIND_LABELS[a.kind as Kind]}</Badge> {a.title}</span><span className="text-sm text-soft">{formatDateTime(a.at)}</span></li>)}</ul> : <Empty title="هنوز فعالیتی ندارد" />}</Card>
    </div>
  );
}
