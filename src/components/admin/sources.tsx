"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, ScanText, Trash2, Undo2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Alert, Badge, Bar, Button, Card, Checkbox, Confirm, Dialog, Field, Input, Select, Textarea } from "@/components/ui";
import { ApiError, call } from "@/lib/client";
import { toLatinDigits } from "@/domain/text";
import { fa } from "@/lib/utils";
import { ActButton, useAct } from "./kit";

export function SourcePoller({ active }: { active: boolean }) {
  const router = useRouter();
  React.useEffect(() => { if (!active) return; const t = setInterval(() => router.refresh(), 3000); return () => clearInterval(t); }, [active, router]);
  return null;
}
type Sub = { id: string; name: string; topics: { id: string; title: string; chapter: string }[] };
export function UploadSource({ subjects, book, year = "" }: { subjects: Sub[]; /** opened from the textbook page: only an official book can be handed in */ book?: boolean; year?: string }) {
  const router = useRouter(), [open, setOpen] = React.useState(false), [file, setFile] = React.useState<File | null>(null), [v, setV] = React.useState({ title: "", subjectId: "", sourceType: "official_book", topicId: "", publisher: "", edition: "", firstPageNumber: "1", academicYear: year, bookCode: "" }), [done, setDone] = React.useState<number | null>(null), [error, setError] = React.useState("");
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((o) => ({ ...o, [k]: e.target.value })), topics = subjects.find((s) => s.id === v.subjectId)?.topics ?? [], official = v.sourceType === "official_book";
  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!file) { setError("فایل را انتخاب کنید."); return; }
    setError(""); setDone(0);
    try {
      const u = await call<{ uploadId: string; partSize: number; partCount: number }>("/admin/curriculum/upload", { body: { name: file.name, size: file.size } });
      for (let i = 0; i < u.partCount; i++) {
        const raw = file.slice(i * u.partSize, (i + 1) * u.partSize);
        // One dropped connection should not cost the whole book.
        for (let t = 0; ; t++) { try { await call(`/admin/curriculum/upload/${u.uploadId}/${i}`, { method: "PUT", raw }); break; } catch (x) { if (t >= 3 || (x as ApiError).status) throw x; await new Promise((r) => setTimeout(r, 1000 * 2 ** t)); } }
        setDone(((i + 1) / u.partCount) * 100);
      }
      const r = await call<{ id: string; book: boolean }>("/admin/curriculum/sources", { body: { ...v, academicYear: official ? toLatinDigits(v.academicYear).trim() : "", uploadId: u.uploadId, topicId: v.topicId || null, firstPageNumber: Number(v.firstPageNumber) } });
      setOpen(false); setFile(null); toast.success("فایل رسید. خواندن متن شروع شد."); if (r.book) router.push(`/admin/curriculum/books/${r.id}`); router.refresh();
    } catch (x) { setError((x as ApiError).message); } finally { setDone(null); }
  }
  return (
    <Dialog wide open={open} onOpenChange={(o) => { if (done === null) setOpen(o); }} title={book ? "بارگذاری کتاب رسمی" : "بارگذاری منبع"} trigger={<Button variant={book ? "outline" : "primary"}><Upload aria-hidden />{book ? "بارگذاری فایل کتاب" : "بارگذاری منبع"}</Button>}>
      <form onSubmit={send} className="grid gap-4 sm:grid-cols-2">
        <Field label="فایل" hint={official ? "فایل PDF کامل کتاب درسی دانش‌آموز، از ناشر رسمی، تا ۸۰ مگابایت" : "PDF، DOCX، TXT یا تصویر صفحه، تا ۸۰ مگابایت"} className="sm:col-span-2"><Input type="file" accept={official ? ".pdf" : ".pdf,.docx,.txt,.png,.jpg,.jpeg,.webp"} className="py-2" onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); if (f && !v.title) setV((o) => ({ ...o, title: f.name.replace(/\.\w+$/, "") })); }} /></Field>
        <Field label="عنوان" hint="همین نام کنار پاسخ معلم به دانش‌آموز نشان داده می‌شود."><Input value={v.title} onChange={set("title")} required /></Field>
        {book ? null : <Field label="نوع"><Select value={v.sourceType} onChange={set("sourceType")}><option value="official_book">کتاب رسمی</option><option value="supplementary">محتوای تکمیلی</option><option value="handout">جزوه</option><option value="sample_questions">نمونه سؤال</option></Select></Field>}
        <Field label="درس"><Select value={v.subjectId} onChange={(e) => setV((o) => ({ ...o, subjectId: e.target.value, topicId: "" }))} required><option value="">انتخاب کنید</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
        {official ? <><Field label="سال تحصیلی" hint="سالی که این چاپ برای آن است، مثل 1405-1406"><Input dir="ltr" value={v.academicYear} onChange={set("academicYear")} placeholder="1405-1406" /></Field><Field label="کد کتاب (اختیاری)" hint="خالی باشد از شناسنامه کتاب خوانده می‌شود."><Input dir="ltr" value={v.bookCode} onChange={set("bookCode")} /></Field></> : <Field label="مبحث (اختیاری)" hint="اگر کل فایل درباره یک مبحث است"><Select value={v.topicId} onChange={set("topicId")}><option value="">همه درس</option>{topics.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</Select></Field>}
        <Field label="ناشر (اختیاری)"><Input value={v.publisher} onChange={set("publisher")} /></Field><Field label="سال چاپ (اختیاری)"><Input value={v.edition} onChange={set("edition")} /></Field>
        <Field label="شماره چاپی صفحه اول فایل" hint={official ? "۱ بماند، شماره‌ها از روی خود صفحه‌ها پیدا می‌شود." : "تا شماره صفحه‌ها با کتاب دست دانش‌آموز یکی باشد."}><Input type="number" dir="ltr" value={v.firstPageNumber} onChange={set("firstPageNumber")} /></Field>
        <div className="space-y-3 sm:col-span-2">{done !== null ? <div><Bar value={done} label="پیشرفت بارگذاری" /><p className="text-sm text-soft">{fa(done)}٪ فرستاده شد</p></div> : null}{error ? <Alert tone="bad">{error}</Alert> : null}<Button type="submit" busy={done !== null}>بارگذاری</Button></div>
      </form>
    </Dialog>
  );
}
type PageRow = { id: string; pageNumber: number; text: string; extraction: string; chapterId: string | null; edited: boolean };
const HOW: Record<string, [string, "good" | "warn" | "bad" | "neutral"]> = { text: ["متن فایل", "good"], ocr: ["خوانده از تصویر", "warn"], ai: ["خوانده هوش مصنوعی", "warn"], typed: ["نوشته دستی", "good"], needs_reading: ["بدون متن", "bad"] };
export function PageReview({ sourceId, page, chapters, locked, hasImage, book }: { sourceId: string; page: PageRow; chapters: { id: string; number: number; title: string }[]; locked: boolean; hasImage: boolean; /** pages of a textbook get their chapter from its outline */ book?: boolean }) {
  const { act, busy } = useAct(), [text, setText] = React.useState(page.text), [follow, setFollow] = React.useState(true), [image, setImage] = React.useState(false), base = `/admin/curriculum/sources/${sourceId}/pages/${page.id}`, how = HOW[page.extraction] ?? HOW.text;
  return (
    <Card id={`p${page.pageNumber}`}><div className="mb-3 flex flex-wrap items-center gap-2"><h3>صفحه {fa(page.pageNumber)}</h3><Badge tone={how[1]}>{how[0]}</Badge>{page.edited ? <Badge>ویرایش شده</Badge> : null}{hasImage ? <Button size="sm" variant="ghost" className="ms-auto" onClick={() => setImage(!image)}>{image ? "بستن تصویر" : "دیدن صفحه"}</Button> : null}</div>
      <div className={image ? "grid gap-4 lg:grid-cols-2" : ""}>{image ? <img src={`/api${base}/image`} alt={`تصویر صفحه ${fa(page.pageNumber)}`} className="w-full rounded-lg border border-line" /> : null}
        <div className="space-y-3"><Textarea aria-label={`متن صفحه ${fa(page.pageNumber)}`} dir="auto" className="min-h-48" value={text} disabled={locked} onChange={(e) => setText(e.target.value)} />
          {locked ? null : <>{book ? null : <div className="flex flex-wrap items-end gap-3"><Field label="فصل" className="min-w-56"><Select value={page.chapterId ?? ""} disabled={busy} onChange={(e) => void act(() => call(base, { method: "PATCH", body: { chapterId: e.target.value || null, applyToFollowing: follow } }), "فصل ذخیره شد.")}><option value="">نامشخص</option>{chapters.map((c) => <option key={c.id} value={c.id}>{fa(c.number)}. {c.title}</option>)}</Select></Field><Checkbox label="برای صفحه‌های بعدی هم" checked={follow} onChange={(e) => setFollow(e.target.checked)} /></div>}
            <div className="flex flex-wrap gap-2"><Button size="sm" disabled={text === page.text} busy={busy} onClick={() => void act(() => call(base, { method: "PATCH", body: { text } }), "متن ذخیره شد.")}>ذخیره متن</Button>{hasImage ? <Button size="sm" variant="outline" busy={busy} onClick={async () => { const r = await act(() => call<{ text: string }>(`${base}/read`, { method: "POST" }), "متن صفحه خوانده شد. آن را بررسی کنید."); if (r) setText(r.text); }}><ScanText aria-hidden />خواندن با هوش مصنوعی</Button> : null}</div></>}</div></div></Card>
  );
}
export function SourceDecision({ id, status, missing }: { id: string; status: "pending" | "approved" | "rejected"; missing: number }) {
  const router = useRouter(), path = `/admin/curriculum/sources/${id}/approval`;
  return (
    <div className="flex flex-wrap gap-2">
      {status === "approved" ? <ActButton variant="outline" path={path} body={{ decision: "pending" }} done="از دسترس معلم‌ها خارج شد."><Undo2 aria-hidden />خارج کردن از تأیید</ActButton> : <><Confirm danger={false} title="این منبع را تأیید می‌کنید؟" action="تأیید می‌کنم" onConfirm={async () => { try { await call(path, { body: { decision: "approved" } }); toast.success("منبع برای معلم‌ها آماده شد."); router.refresh(); } catch (e) { toast.error((e as ApiError).message); } }} trigger={<Button><Check aria-hidden />تأیید منبع</Button>}>از این لحظه معلم هوشمند از این متن استفاده می‌کند و نام و صفحه آن را به دانش‌آموز نشان می‌دهد.{missing ? ` ${fa(missing)} صفحه هنوز متن ندارد و کنار گذاشته می‌شود.` : ""}</Confirm>{status === "pending" ? <ActButton variant="outline" path={path} body={{ decision: "rejected" }} done="منبع رد شد."><X aria-hidden />رد کردن</ActButton> : null}<ActButton variant="outline" path={`/admin/curriculum/sources/${id}/process`} done="خواندن دوباره شروع شد. ویرایش‌های قبلی جایگزین می‌شود.">خواندن دوباره فایل</ActButton></>}
      <Confirm title="حذف منبع" action="حذف" onConfirm={async () => { try { await call(`/admin/curriculum/sources/${id}`, { method: "DELETE" }); router.push("/admin/sources"); } catch (e) { toast.error((e as ApiError).message); } }} trigger={<Button variant="ghost" className="text-bad"><Trash2 aria-hidden />حذف</Button>}>فایل و متن آن پاک می‌شود. پاسخ‌های قبلی معلم نام منبع را نگه می‌دارند.</Confirm>
    </div>
  );
}
