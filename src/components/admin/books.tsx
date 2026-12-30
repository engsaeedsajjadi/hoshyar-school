"use client";
/** Admin page of the official textbooks: start a synchronisation, follow it, and choose from the catalog. */
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { CloudDownload, ExternalLink, RefreshCw, RotateCcw } from "lucide-react";
import { Alert, Badge, Bar, Button, Card, CardHead, Checkbox, Empty, Field, Select, Table } from "@/components/ui";
import { formatDateTime } from "@/domain/calendar";
import { bookName, JOB_LABELS, VERSION_LABELS } from "@/domain/book-review";
import { call } from "@/lib/client";
import { fa, faText } from "@/lib/utils";
import type { JobHistory, SyncOverview } from "@/server/textbooks/jobs";
import { ActButton, FormDialog, useAct } from "./kit";

type Tone = "neutral" | "tone" | "good" | "warn" | "bad";
type CardData = SyncOverview["cards"][number];
const STATUS_TONE: Record<string, Tone> = { awaiting_review: "warn", approved: "good", unchanged: "good", failed: "bad" };
export const JobBadge = ({ status }: { status: keyof typeof JOB_LABELS }) => <Badge tone={STATUS_TONE[status] ?? "tone"}>{JOB_LABELS[status]}</Badge>;

/** Keeps the page fresh while a job runs, and lets hosts without a permanent worker go on with the next step. */
export function SyncRunner({ busy, due }: { busy: boolean; due: boolean }) {
  const router = useRouter();
  React.useEffect(() => {
    if (!busy) return;
    let n = 0;
    const t = setInterval(() => { router.refresh(); if (due && n++ % 5 === 0) void call("/admin/curriculum/sync/run", { method: "POST" }).catch(() => {}); }, 3000);
    return () => clearInterval(t);
  }, [busy, due, router]);
  return null;
}
export function SyncFilter({ years, year, grades, gradeId }: { years: string[]; year: string; grades: { id: string; title: string }[]; gradeId: string }) {
  const router = useRouter(), path = usePathname(), go = (y: string, g: string) => router.push(`${path}?year=${encodeURIComponent(y)}&grade=${g}`);
  return <div className="grid grid-cols-2 gap-3 sm:w-96"><Field label="سال تحصیلی"><Select value={year} onChange={(e) => go(e.target.value, gradeId)}>{years.map((y) => <option key={y} value={y}>{faText(y)}</option>)}</Select></Field><Field label="پایه"><Select value={gradeId} onChange={(e) => go(year, e.target.value)}>{grades.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}</Select></Field></div>;
}
export function StartSync({ cards, year, gradeId }: { cards: CardData[]; year: string; gradeId: string }) {
  const { act, busy } = useAct(), [on, setOn] = React.useState<string[]>(() => cards.map((c) => c.subject.id));
  return (
    <div className="space-y-3"><fieldset className="flex flex-wrap gap-x-5"><legend className="sr-only">درس‌ها</legend>{cards.map((c) => <Checkbox key={c.subject.id} label={c.subject.name} checked={on.includes(c.subject.id)} onChange={(e) => setOn((o) => (e.target.checked ? [...o, c.subject.id] : o.filter((x) => x !== c.subject.id)))} />)}</fieldset>
      <Button busy={busy} disabled={!on.length} onClick={() => void act(() => call("/admin/curriculum/sync", { body: { academicYear: year, gradeId, subjectIds: on } }), "جست‌وجو در فهرست رسمی شروع شد.")}><RefreshCw aria-hidden />همگام‌سازی همین حالا</Button></div>
  );
}
const NOTES: Record<string, string> = { catalog: "صفحه از فهرست رسمی خوانده شد", ocr_local: "صفحه با OCR سرور خوانده شد", ocr_cloud: "صفحه با هوش مصنوعی خوانده شد", waiting_quota: "منتظر سهمیه رایگان فردا", waiting_daily_pages: "سقف امروز پر شد، ادامه فردا" };
export function JobProgress({ job }: { job: NonNullable<CardData["job"]> }) {
  const p = job.progress as { done?: number; total?: number; note?: string };
  if (job.waiting) return <p className="text-sm text-soft">{NOTES[p.note ?? ""] ?? "دوباره امتحان می‌شود"}: {formatDateTime(job.nextRunAt)}</p>;
  if (p.note === "bytes" && p.done) return <div><Bar value={p.total ? (p.done / p.total) * 100 : 0} label="پیشرفت دریافت" /><p className="mt-1 text-sm text-soft">{fa(p.done / 1_048_576, 1)}{p.total ? ` از ${fa(p.total / 1_048_576, 1)}` : ""} مگابایت</p></div>;
  if (p.done === undefined) return null;
  return <div>{p.total ? <Bar value={(p.done / p.total) * 100} label="پیشرفت" /> : null}<p className="mt-1 text-sm text-soft">{fa(p.done)}{p.total ? ` از ${fa(p.total)}` : ""} {NOTES[p.note ?? ""] ?? ""}</p></div>;
}
const Row = ({ label, children }: { label: string; children: React.ReactNode }) => <div className="flex items-baseline justify-between gap-3 py-1.5"><dt className="shrink-0 text-sm text-soft">{label}</dt><dd className="text-end font-semibold">{children}</dd></div>;
const HOW: Record<string, string> = { listed: "دریافت از سایت رسمی", manual_url: "دریافت از نشانی رسمی", uploaded: "بارگذاری توسط مدیر" };
export function BookCard({ card, year }: { card: CardData; year: string }) {
  const { subject, job, active, latest } = card, book = active ?? latest, running = job && !["failed", "awaiting_review", "approved", "unchanged"].includes(job.status), newer = active && latest && latest.id !== active.id ? latest : null;
  return (
    <Card data-tone={subject.color} data-testid={`book-${subject.code}`} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg">{bookName(subject.code, subject.name)}</h2>{active ? <Badge tone="good">فعال برای تدریس</Badge> : <Badge tone={book ? "warn" : "neutral"}>{book ? "هنوز فعال نیست" : "کتابی نیست"}</Badge>}</div>
      <dl className="divide-y divide-line">
        <Row label="وضعیت دریافت">{book ? HOW[book.publicationStatus ?? ""] ?? "ثبت شده" : job?.status === "failed" ? <span className="text-bad">دریافت نشد</span> : running ? JOB_LABELS[job.status] : "دریافت نشده"}</Row>
        <Row label="سال تحصیلی">{faText(year)}</Row>
        <Row label="چاپ">{book ? <>{faText(book.edition)} <span className="font-normal text-soft">(نسخه {fa(book.version)})</span></> : "—"}</Row>
        <Row label="خواندن متن">{!book ? "—" : book.unread ? <span className="text-warn">{fa(book.unread)} صفحه مانده</span> : book.pages ? `کامل${book.ocr ? `، ${fa(book.ocr)} صفحه از تصویر` : ""}` : "شروع نشده"}</Row>
        <Row label="تأیید">{!book ? "—" : book.approval === "approved" ? "تأیید شده" : book.approval === "rejected" ? "رد شده" : "منتظر بررسی"}</Row>
        <Row label="صفحه‌ها">{book?.pages ? fa(book.pages) : "—"}</Row><Row label="قطعه‌های آموزشی">{book?.chunks ? fa(book.chunks) : "—"}</Row>
        <Row label="آخرین همگام‌سازی موفق">{card.lastSuccess ? formatDateTime(card.lastSuccess) : "هنوز نه"}</Row>
      </dl>
      {job && running ? <div className="space-y-2 rounded-xl bg-tone-soft p-3"><JobBadge status={job.status} /><JobProgress job={job} />{job.errorMessage ? <p className="text-sm">{job.errorMessage}</p> : null}</div> : null}
      {job?.status === "failed" ? <Alert tone="bad" title={`${JOB_LABELS[job.failedStage ?? "failed"]} ناموفق بود`} action={<ActButton size="sm" variant="outline" path={`/admin/curriculum/sync/jobs/${job.id}/retry`} done="دوباره شروع شد."><RotateCcw aria-hidden />تلاش دوباره</ActButton>}>{job.errorMessage}</Alert> : null}
      {newer ? <Alert tone="warn" title={`نسخه ${fa(newer.version)} رسیده است`} action={<Link className="font-semibold underline underline-offset-4" href={`/admin/curriculum/books/${newer.id}`}>بررسی نسخه تازه</Link>}>تا آن را تأیید و فعال نکنید، معلم از نسخه {fa(active!.version)} درس می‌دهد.</Alert> : null}
      {book ? <Button asChild variant={book.approval === "approved" ? "outline" : "tone"} className="mt-auto"><Link href={`/admin/curriculum/books/${book.id}`}>{book.approval === "approved" ? "دیدن کتاب" : "بررسی کتاب"}</Link></Button> : null}
    </Card>
  );
}
export function CatalogTable({ data, year, gradeId }: { data: SyncOverview; year: string; gradeId: string }) {
  const { act, busy } = useAct(), names = new Map(data.cards.map((c) => [c.subject.id, c.subject.name]));
  const KIND: Record<string, string> = { student_book: "کتاب دانش‌آموز", workbook: "کتاب کار", teacher_guide: "راهنمای معلم" };
  return (
    <Card><CardHead title="فهرست رسمی کتاب‌ها" note={data.catalogReadAt ? `آخرین بار ${formatDateTime(data.catalogReadAt)} خوانده شد.` : "هنوز از سایت رسمی خوانده نشده است."} />
      {data.catalog.length ? <Table><thead><tr><th>کتاب</th><th>درس</th><th>سال</th><th>کد</th><th>نوع</th><th>فایل</th></tr></thead><tbody>{data.catalog.map((b) => <tr key={b.id}><td><a href={b.pageUrl} target="_blank" rel="noreferrer noopener" className="font-semibold text-turq underline underline-offset-4">{b.title}<ExternalLink className="ms-1 inline size-4" aria-label="باز شدن در صفحه تازه" /></a>{b.manual ? <span className="block text-sm text-soft">نشانی را مدیر وارد کرده است</span> : null}</td><td>{names.get(b.subjectId) ?? "—"}</td><td>{b.academicYear ? faText(b.academicYear) : "روی صفحه نبود"}</td><td>{faText(b.bookCode)}</td><td>{KIND[b.bookKind] ?? "—"}</td>
        <td>{b.downloads.length && b.bookKind === "student_book" ? <div className="flex flex-wrap gap-2">{b.downloads.slice(0, 6).map((d) => <Button key={d.url} size="sm" variant="outline" busy={busy} onClick={() => void act(() => call("/admin/curriculum/sync/download", { body: { academicYear: year, gradeId, subjectId: b.subjectId, url: d.url, catalogId: b.id } }), "دریافت شروع شد.")}><CloudDownload aria-hidden />{d.label || "دریافت"}</Button>)}</div> : "—"}</td></tr>)}</tbody></Table> : <Empty title="فهرست خالی است">همگام‌سازی را بزنید تا سایت رسمی خوانده شود.</Empty>}</Card>
  );
}
export function HostList({ hosts, canDecide }: { hosts: SyncOverview["hosts"]; canDecide: boolean }) {
  if (!hosts.length) return null;
  return (
    <Card><CardHead title="دامنه‌های دانلود" note="فهرست رسمی به این دامنه‌ها پیوند داده است. تا تأیید نشوند چیزی از آن‌ها دریافت نمی‌شود." /><ul className="divide-y divide-line">{hosts.map((h) => <li key={h.host} className="flex flex-wrap items-center gap-3 py-2"><b dir="ltr">{h.host}</b><Badge tone={h.approved ? "good" : "warn"}>{h.approved ? "تأیید شده" : "تأیید نشده"}</Badge><span className="min-w-0 flex-1 truncate text-sm text-soft" dir="ltr">{h.seenOn}</span>{canDecide ? <ActButton size="sm" variant="outline" path="/admin/curriculum/sync/hosts" body={{ host: h.host, approve: !h.approved }} done="ذخیره شد.">{h.approved ? "لغو تأیید" : "تأیید دامنه"}</ActButton> : <span className="text-sm text-soft">مدیر ارشد تصمیم می‌گیرد</span>}</li>)}</ul></Card>
  );
}
export function ManualAddress({ subjects, year, gradeId, hosts }: { subjects: { id: string; name: string }[]; year: string; gradeId: string; hosts: string[] }) {
  return <FormDialog title="دریافت از نشانی رسمی" description={<>نشانی مستقیم PDF را از سایت رسمی بردارید. فقط این دامنه‌ها پذیرفته می‌شود: <span dir="ltr">{hosts.join(", ")}</span></>} fields={[{ name: "subjectId", label: "درس", type: "select", options: subjects.map((s) => ({ value: s.id, label: s.name })) }, { name: "url", label: "نشانی فایل", ltr: true, hint: "با https شروع می‌شود." }, { name: "title", label: "عنوان کتاب", optional: true }, { name: "bookCode", label: "کد کتاب", ltr: true, optional: true }, { name: "edition", label: "چاپ", optional: true }]} submit={(v) => call("/admin/curriculum/sync/download", { body: { ...v, academicYear: year, gradeId } })} action="دریافت" done="دریافت شروع شد." trigger={<Button variant="outline"><CloudDownload aria-hidden />دریافت با نشانی</Button>} />;
}
const LOG_TONE: Record<string, string> = { error: "text-bad", warn: "text-warn", info: "" };
export function SyncHistory({ list }: { list: JobHistory }) {
  const TRIGGER: Record<string, string> = { admin: "درخواست مدیر", schedule: "بررسی خودکار", upload: "بارگذاری فایل" };
  return (
    <Card><CardHead title="سابقه همگام‌سازی" note="هر مرحله با دلیل دقیق خطا ثبت می‌شود." />{list.length ? <div className="divide-y divide-line">{list.map((j) => <details key={j.id} className="py-1"><summary className="flex min-h-12 cursor-pointer flex-wrap items-center gap-3"><b>{j.subject}</b><JobBadge status={j.status} /><span className="text-sm text-soft">{TRIGGER[j.trigger] ?? ""}، {formatDateTime(j.createdAt)}</span></summary>
      <ol className="space-y-1.5 pb-3 ps-4 text-[0.94rem]">{j.logs.map((l, i) => <li key={i} className={LOG_TONE[l.level]}><span className="text-sm text-soft">{formatDateTime(l.at)}، {JOB_LABELS[l.stage as keyof typeof JOB_LABELS] ?? ""}: </span>{l.message}{typeof l.detail.sha256 === "string" ? <code dir="ltr" className="block break-all text-xs text-soft">SHA-256 {l.detail.sha256}</code> : null}</li>)}</ol></details>)}</div> : <Empty title="هنوز همگام‌سازی انجام نشده است" />}</Card>
  );
}
export const VersionBadge = ({ state }: { state: keyof typeof VERSION_LABELS }) => <Badge tone={state === "active" ? "good" : state === "candidate" ? "warn" : state === "rejected" ? "bad" : "neutral"}>{VERSION_LABELS[state]}</Badge>;
