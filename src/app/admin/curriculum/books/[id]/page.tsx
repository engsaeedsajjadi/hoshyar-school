import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { BookFacts, Decision, IssueList, OpenPages, OutlineEditor, RightsNote, TeachingCheck, VersionHistory } from "@/components/admin/book-review";
import { SyncRunner, VersionBadge } from "@/components/admin/books";
import { Alert, Button, Card, PageTitle, Stat } from "@/components/ui";
import { bookName } from "@/domain/book-review";
import { fa, faText } from "@/lib/utils";
import { requirePage } from "@/server/auth";
import { AppError } from "@/server/errors";
import { listBookQuestions, teachingTest } from "@/server/textbooks/evaluate";
import { bookDetail } from "@/server/textbooks/registry";

export default async function BookPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePage("curriculum.manage");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const d = await bookDetail(id).catch((e) => { if (e instanceof AppError && e.status === 404) notFound(); throw e; }), s = d.source, working = ["queued", "processing"].includes(s.processingStatus), approved = s.approvalStatus === "approved";
  const questions = approved ? await listBookQuestions(id) : [];
  return (
    <div className="space-y-5" data-tone={d.subject.color}>
      <PageTitle title={`${bookName(d.subject.code, d.subject.name)} ${d.grade.title}`} note={<span className="flex flex-wrap items-center gap-2">سال {faText(d.version.academicYear)}، نسخه {fa(d.version.version)} <VersionBadge state={d.version.state} /></span>} action={<Button asChild variant="outline"><Link href="/admin/curriculum/sync">همه کتاب‌ها</Link></Button>} />
      <SyncRunner busy={working} due={working} />
      <Card><div className="grid grid-cols-2 gap-4 sm:grid-cols-5"><Stat label="صفحه" value={fa(d.stats.total)} /><Stat label="متن خود فایل" value={fa(d.stats.text)} /><Stat label="خوانده از تصویر" value={fa(d.stats.ocr)} /><Stat label="منتظر بازبینی" value={fa(d.openPages.length)} /><Stat label="قطعه آموزشی" value={fa(d.chunks)} /></div></Card>
      {working ? <Alert title="در حال خواندن کتاب">وقتی متن و فصل‌ها آماده شد، بررسی شما همین‌جا شروع می‌شود.</Alert> : <>
        {s.processingStatus === "failed" ? <Alert tone="bad" title="پردازش ناموفق بود" action={<Link className="font-semibold underline underline-offset-4" href="/admin/curriculum/sync">سابقه و تلاش دوباره</Link>}>{s.processingError}</Alert> : null}
        {d.outline ? <IssueList issues={d.outline.issues} /> : null}
        <BookFacts d={d} locked={approved} />
        <OpenPages d={d} />
        {d.outline ? <OutlineEditor key={d.outline.updatedAt.toISOString()} d={d} locked={approved} /> : null}
        {d.outline ? <Decision key={s.approvalStatus} d={d} /> : null}
        {approved ? <TeachingCheck id={id} questions={questions} test={teachingTest(questions)} active={d.version.state === "active"} /> : null}
        <VersionHistory d={d} />
        <RightsNote /></>}
    </div>
  );
}
