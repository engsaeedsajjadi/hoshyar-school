import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Pager } from "@/components/admin/pager";
import { PageReview, SourceDecision, SourcePoller } from "@/components/admin/sources";
import { Alert, Button, Card, PageTitle, Stat } from "@/components/ui";
import { fa } from "@/lib/utils";
import { requirePage } from "@/server/auth";
import { AppError } from "@/server/errors";
import { sourceDetail, SOURCE_TYPES } from "@/server/services/sources";

export default async function SourcePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ page?: string }> }) {
  await requirePage("curriculum.manage");
  const { id } = await params, page = Math.max(1, Number((await searchParams).page) || 1);
  if (!z.uuid().safeParse(id).success) notFound();
  const d = await sourceDetail(id, page).catch((e) => { if (e instanceof AppError && e.status === 404) notFound(); throw e; }), s = d.source, working = ["queued", "processing"].includes(s.processingStatus), book = s.sourceVersion !== null;
  return (
    <div className="space-y-5"><PageTitle title={s.title} note={`${d.subject.name}، ${SOURCE_TYPES[s.sourceType]}${s.pageMetadata.publisher ? `، ${s.pageMetadata.publisher}` : ""}${s.pageMetadata.edition ? `، چاپ ${s.pageMetadata.edition}` : ""}`} />
      <SourcePoller active={working} />
      {working ? <Alert title="در حال خواندن فایل">متن صفحه‌ها چند لحظه دیگر همین‌جا می‌آید.</Alert> : <>
        {s.processingStatus === "failed" ? <Alert tone="bad" title="فایل خوانده نشد">{s.processingError}</Alert> : null}
        <Card className="space-y-4"><div className="grid grid-cols-2 gap-4 sm:grid-cols-4"><Stat label="صفحه" value={fa(d.total)} /><Stat label="بدون متن" value={fa(d.missing)} /><Stat label="قطعه آموزشی" value={fa(d.chunks)} /><Stat label="جست‌وجوی معنایی" value={d.semantic ? "آماده" : "خاموش"} note="کلیدواژه همیشه کار می‌کند" /></div>{book ? <Button asChild><Link href={`/admin/curriculum/books/${id}`}>بررسی و تأیید کتاب</Link></Button> : <SourceDecision id={id} status={s.approvalStatus} missing={d.missing} />}</Card>
        {s.approvalStatus !== "approved" ? <Alert tone="warn">متن استخراج‌شده را با صفحه کتاب مقایسه کنید. {book ? "فصل‌ها در صفحه بررسی کتاب تنظیم می‌شوند." : "فصل هر صفحه پیشنهاد خودکار است و شاید نیاز به اصلاح داشته باشد."}</Alert> : null}
        {d.pages.map((p) => <PageReview key={p.id + p.text.length} sourceId={id} book={book} page={p} chapters={d.chapters} locked={s.approvalStatus === "approved"} hasImage={d.file.mime === "application/pdf" || d.file.mime.startsWith("image/")} />)}<Pager page={d.page} pages={d.pageCount} query={{}} /></>}
    </div>
  );
}
