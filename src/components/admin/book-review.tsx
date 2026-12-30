"use client";
/** Stage B of a textbook: a person compares what the program read with the printed book, corrects it, and decides. */
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Link2, Play, Plus, Power, Save, Trash2, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import { RichText } from "@/components/learn/rich-text";
import { Alert, Badge, Bar, Button, Card, CardHead, Checkbox, Confirm, Empty, Field, Input, Select, Table } from "@/components/ui";
import { type BookIssue, type EditionDiff, type OutlineChapter } from "@/domain/book-outline";
import { ORIGIN_LABELS, REVIEW_ITEMS, REVIEW_KEYS } from "@/domain/book-review";
import { formatDate, formatDateTime } from "@/domain/calendar";
import { ApiError, call } from "@/lib/client";
import { fa, faText } from "@/lib/utils";
import type { BookQuestion, TeachingTest } from "@/server/textbooks/evaluate";
import type { BookDetail } from "@/server/textbooks/registry";
import { ActButton, FormDialog, useAct } from "./kit";
import { VersionBadge } from "./books";

const base = (id: string) => `/admin/curriculum/books/${id}`;
/** Ten pages of text stand on one screen of the page editor. */
export const pageHref = (id: string, pdfPage: number, page: number) => `/admin/sources/${id}?page=${Math.floor((pdfPage - 1) / 10) + 1}#p${page}`;

export function BookFacts({ d, locked }: { d: BookDetail; locked: boolean }) {
  const s = d.source, HOW: Record<string, string> = { listed: "از فهرست سایت رسمی دریافت شد", manual_url: "از نشانی رسمی که مدیر وارد کرد دریافت شد", uploaded: "فایل را مدیر بارگذاری کرده و از سایت دریافت نشده است" };
  const rows: [string, React.ReactNode][] = [["درس و پایه", `${d.subject.name}، ${d.grade.title}`], ["سال تحصیلی", faText(s.academicYear)], ["عنوان", s.officialTitle ?? s.title], ["عنوان در شناسنامه کتاب", s.pageMetadata.printedTitle ? <bdi key="t">{s.pageMetadata.printedTitle}</bdi> : "پیدا نشد"], ["کد کتاب", faText(s.bookCode)], ["چاپ", faText(s.edition)], ["ناشر", s.publisher || "—"], ["صفحه اول فایل", `شماره چاپی ${fa((s.pageMetadata.pageOffset ?? 0) + 1)}${s.pageMetadata.offsetBasis === "detected" ? " (از روی صفحه‌ها)" : s.pageMetadata.offsetBasis === "manual" ? " (واردشده)" : " (فرض شده)"}`], ["منبع فایل", HOW[s.publicationStatus ?? ""] ?? "—"], ["حجم", `${fa(d.file.size / 1_048_576, 1)} مگابایت`]];
  return (
    <Card><CardHead title="مشخصات کتاب" action={locked ? null : <FormDialog wide title="ویرایش مشخصات" fields={[{ name: "title", label: "عنوان رسمی" }, { name: "bookCode", label: "کد کتاب", ltr: true, optional: true }, { name: "edition", label: "چاپ", optional: true }, { name: "publisher", label: "ناشر", optional: true }, { name: "firstPageNumber", label: "شماره چاپی صفحه اول فایل", type: "number", hint: "اگر صفحه ۱ کتاب، صفحه ۱۳ فایل باشد، بنویسید ۱۱-" }]} initial={{ title: s.officialTitle ?? s.title, bookCode: s.bookCode, edition: s.edition, publisher: s.publisher, firstPageNumber: (s.pageMetadata.pageOffset ?? 0) + 1 }} submit={(v) => { const { firstPageNumber, ...rest } = v; return call(base(s.id), { method: "PATCH", body: { ...rest, ...(firstPageNumber !== null && firstPageNumber !== (s.pageMetadata.pageOffset ?? 0) + 1 ? { firstPageNumber } : {}) } }); }} done="ذخیره شد." trigger={<Button size="sm" variant="outline">ویرایش</Button>} />} />
      <dl className="grid gap-x-8 sm:grid-cols-2">{rows.map(([k, v]) => <div key={k} className="flex items-baseline justify-between gap-3 border-b border-line py-1.5"><dt className="shrink-0 text-sm text-soft">{k}</dt><dd className="text-end font-semibold">{v}</dd></div>)}</dl>
      <p className="mt-3 text-sm text-soft">اثر انگشت فایل (SHA-256)</p><code dir="ltr" className="block text-xs break-all">{s.checksumSha256}</code>
      {s.officialSourceUrl ? <p className="mt-2 text-sm break-all text-soft">نشانی رسمی: <a dir="ltr" className="text-turq underline" href={s.officialSourceUrl} target="_blank" rel="noreferrer noopener">{s.officialSourceUrl}</a></p> : null}</Card>
  );
}
export function IssueList({ issues }: { issues: BookIssue[] }) {
  if (!issues.length) return <Alert tone="good" title="ایرادی پیدا نشد">باز هم فهرست و چند صفحه را با کتاب چاپی مقایسه کنید.</Alert>;
  return <Card><CardHead title="نکته‌هایی که باید ببینید" /><ul className="space-y-2">{[...issues].sort((a, b) => Number(b.level === "block") - Number(a.level === "block")).map((i, n) => <li key={n} className="flex items-start gap-2"><Badge tone={i.level === "block" ? "bad" : "warn"}>{i.level === "block" ? "مانع تأیید" : "بررسی"}</Badge><span>{faText(i.message)}</span></li>)}</ul></Card>;
}
const WHY: Record<string, string> = { empty: "بدون متن", garbled: "متن خراب", reversed: "حروف برعکس", low_confidence: "اطمینان کم", little_text: "متن خیلی کم" };
export function OpenPages({ d }: { d: BookDetail }) {
  const { act, busy } = useAct(), [on, setOn] = React.useState<number[]>([]), list = d.openPages, send = (result: "reviewed" | "no_text") => void act(() => call(`${base(d.source.id)}/pages`, { body: { pages: on, result } }), "ثبت شد.").then((r) => r && setOn([]));
  if (!list.length) return null;
  return (
    <Card><CardHead title={`${fa(list.length)} صفحه منتظر نگاه شماست`} note="صفحه را باز کنید و متن را با تصویرش مقایسه کنید. جلد و صفحه‌های خالی را «بدون متن» بزنید." />
      <div className="mb-3 flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => setOn(on.length === list.length ? [] : list.map((p) => p.page).slice(0, 100))}>{on.length ? "برداشتن انتخاب" : "انتخاب همه"}</Button><Button size="sm" busy={busy} disabled={!on.length} onClick={() => send("reviewed")}><Check aria-hidden />متن درست است</Button><Button size="sm" variant="outline" busy={busy} disabled={!on.length} onClick={() => send("no_text")}>بدون متن آموزشی</Button></div>
      <ul className="grid gap-x-6 sm:grid-cols-2">{list.map((p) => <li key={p.page} className="flex items-center justify-between gap-2 border-b border-line py-1"><Checkbox label={<>صفحه {fa(p.page)} <span className="text-sm text-soft">({p.issues.map((i) => WHY[i] ?? i).join("، ") || (p.extraction === "ai" ? "خوانده هوش مصنوعی" : "بازبینی")}{p.confidence !== null ? `، اطمینان ${fa(p.confidence)}٪` : ""})</span></>} checked={on.includes(p.page)} onChange={(e) => setOn((o) => (e.target.checked ? [...o, p.page] : o.filter((x) => x !== p.page)))} /><Link className="shrink-0 text-sm font-semibold text-turq underline underline-offset-4" href={pageHref(d.source.id, p.pdfPage ?? 1, p.page)}>دیدن</Link></li>)}</ul></Card>
  );
}

type Draft = { number: string; title: string; pageStart: string; pageEnd: string; origin: keyof typeof ORIGIN_LABELS; confirmed: boolean; sections: { title: string; pageStart: string; confirmed: boolean; previousTopicIds: string[] }[] };
const toDraft = (c: OutlineChapter): Draft => ({ number: String(c.number), title: c.title, pageStart: String(c.pageStart), pageEnd: String(c.pageEnd), origin: c.origin, confirmed: c.confirmed, sections: c.sections.map((s) => ({ title: s.title, pageStart: String(s.pageStart), confirmed: s.confirmed, previousTopicIds: s.previousTopicIds })) });
export function OutlineEditor({ d, locked }: { d: BookDetail; locked: boolean }) {
  const router = useRouter(), [list, setList] = React.useState<Draft[]>(() => (d.outline?.chapters ?? []).map(toDraft)), [dirty, setDirty] = React.useState(false), [busy, setBusy] = React.useState(false), [error, setError] = React.useState("");
  const edit = (i: number, f: (c: Draft) => Draft) => { setDirty(true); setList((l) => l.map((c, j) => (j === i ? f(c) : c))); }, topic = new Map(d.earlier.map((t) => [t.id, t])), used = new Set(list.flatMap((c) => c.sections.flatMap((s) => s.previousTopicIds)));
  const toc = d.outline?.tocPdfPages ?? [], offset = d.source.pageMetadata.pageOffset ?? 0;
  async function save() {
    setBusy(true); setError("");
    try { await call(`${base(d.source.id)}/outline`, { method: "PUT", body: { chapters: list.map((c) => ({ number: Number(c.number), title: c.title, pageStart: Number(c.pageStart), pageEnd: Number(c.pageEnd), sections: c.sections.map((s) => ({ title: s.title, pageStart: Number(s.pageStart), previousTopicIds: s.previousTopicIds })) })) } }); toast.success("ساختار ذخیره و دوباره با متن مقایسه شد."); setDirty(false); router.refresh(); }
    catch (e) { setError((e as ApiError).details?.[0]?.message ?? (e as ApiError).message); } finally { setBusy(false); }
  }
  return (
    <Card className="space-y-4"><CardHead title="فصل‌ها و بخش‌ها" note="همه عنوان‌ها و شماره‌ها از خود فایل خوانده شده است. هوش مصنوعی چیزی به آن اضافه نکرده است." action={toc.length ? <Link className="text-sm font-semibold text-turq underline underline-offset-4" href={pageHref(d.source.id, toc[0], toc[0] + offset)}>دیدن صفحه فهرست</Link> : null} />
      {!list.length ? <Empty title="فصلی پیدا نشد">فصل‌ها را از روی فهرست کتاب بنویسید.</Empty> : null}
      {list.map((c, i) => (
        <details key={i} className="rounded-xl border border-line" open={list.length < 3 || !c.confirmed}><summary className="flex min-h-12 cursor-pointer flex-wrap items-center gap-2 px-3 py-2"><b>{c.number === "0" ? "" : `${fa(Number(c.number))}. `}<bdi>{c.title}</bdi></b><span className="text-sm text-soft">صفحه {fa(Number(c.pageStart))} تا {fa(Number(c.pageEnd))}، {fa(c.sections.length)} بخش</span><Badge tone={c.confirmed ? "good" : "warn"}>{c.confirmed ? "در صفحه خودش پیدا شد" : "در صفحه پیدا نشد"}</Badge><span className="text-sm text-soft">{ORIGIN_LABELS[c.origin]}</span></summary>
          <div className="space-y-3 border-t border-line p-3">
            <div className="grid gap-3 sm:grid-cols-[6rem_1fr_7rem_7rem_auto] sm:items-end"><Field label="شماره"><Input type="number" dir="ltr" min={0} value={c.number} disabled={locked} onChange={(e) => edit(i, (x) => ({ ...x, number: e.target.value }))} /></Field><Field label="عنوان فصل"><Input dir="auto" value={c.title} disabled={locked} onChange={(e) => edit(i, (x) => ({ ...x, title: e.target.value }))} /></Field><Field label="از صفحه"><Input type="number" dir="ltr" value={c.pageStart} disabled={locked} onChange={(e) => edit(i, (x) => ({ ...x, pageStart: e.target.value }))} /></Field><Field label="تا صفحه"><Input type="number" dir="ltr" value={c.pageEnd} disabled={locked} onChange={(e) => edit(i, (x) => ({ ...x, pageEnd: e.target.value }))} /></Field>{locked ? null : <Button size="icon" variant="ghost" aria-label={`حذف فصل ${c.title}`} onClick={() => { setDirty(true); setList((l) => l.filter((_, j) => j !== i)); }}><Trash2 /></Button>}</div>
            <ol className="space-y-2">{c.sections.map((s, k) => { const set = (f: (x: Draft["sections"][number]) => Draft["sections"][number]) => edit(i, (x) => ({ ...x, sections: x.sections.map((y, m) => (m === k ? f(y) : y)) })); return (
              <li key={k} className="rounded-lg bg-paper p-2.5"><div className="flex flex-wrap items-center gap-2"><Input aria-label={`عنوان بخش ${fa(k + 1)}`} dir="auto" className="min-w-40 flex-1" value={s.title} disabled={locked} onChange={(e) => set((x) => ({ ...x, title: e.target.value }))} /><label className="flex items-center gap-2 text-sm">صفحه<Input type="number" dir="ltr" className="w-20" value={s.pageStart} disabled={locked} onChange={(e) => set((x) => ({ ...x, pageStart: e.target.value }))} /></label>{s.confirmed ? <Check className="size-5 text-good" aria-label="در صفحه پیدا شد" /> : <Badge tone="warn">پیدا نشد</Badge>}{locked ? null : <Button size="icon" variant="ghost" aria-label={`حذف بخش ${s.title}`} disabled={c.sections.length === 1} onClick={() => edit(i, (x) => ({ ...x, sections: x.sections.filter((_, m) => m !== k) }))}><X /></Button>}</div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-sm"><Link2 className="size-4 text-soft" aria-hidden /><span className="text-soft">ادامه مبحث‌های قبلی:</span>{s.previousTopicIds.map((id) => <Badge key={id}>{topic.get(id)?.title ?? "حذف شده"}{locked ? null : <button type="button" aria-label={`برداشتن ${topic.get(id)?.title ?? ""}`} onClick={() => set((x) => ({ ...x, previousTopicIds: x.previousTopicIds.filter((p) => p !== id) }))}><X className="size-3.5" /></button>}</Badge>)}{!s.previousTopicIds.length ? <span className="text-soft">هیچ</span> : null}
                  {locked || !d.earlier.length ? null : <Select aria-label={`پیوند ${s.title} با مبحث قبلی`} className="min-h-9 w-44" value="" onChange={(e) => e.target.value && set((x) => ({ ...x, previousTopicIds: [...x.previousTopicIds, e.target.value] }))}><option value="">افزودن…</option>{d.earlier.filter((t) => !s.previousTopicIds.includes(t.id)).map((t) => <option key={t.id} value={t.id}>{used.has(t.id) ? "✓ " : ""}{t.chapterTitle}: {t.title}</option>)}</Select>}</div></li>); })}</ol>
            {locked ? null : <Button size="sm" variant="ghost" onClick={() => edit(i, (x) => ({ ...x, sections: [...x.sections, { title: "", pageStart: x.sections.at(-1)?.pageStart ?? x.pageStart, confirmed: false, previousTopicIds: [] }] }))}><Plus aria-hidden />بخش تازه</Button>}
          </div></details>))}
      <p className="text-sm text-soft">پیوند با مبحث قبلی باعث می‌شود پیشرفت دانش‌آموز و سؤال‌های همان مبحث در کتاب تازه هم ادامه پیدا کند. پیشنهادها خودکارند؛ نادرست را بردارید.</p>
      {error ? <Alert tone="bad">{error}</Alert> : null}
      {locked ? null : <div className="flex flex-wrap gap-2"><Button busy={busy} disabled={!dirty} onClick={() => void save()}><Save aria-hidden />ذخیره ساختار</Button><Button variant="outline" onClick={() => { const last = list.at(-1); setDirty(true); setList([...list, { number: String(Number(last?.number ?? 0) + 1), title: "", pageStart: String(Number(last?.pageEnd ?? 0) + 1), pageEnd: String(d.stats.last ?? 1), origin: "manual", confirmed: false, sections: [{ title: "", pageStart: String(Number(last?.pageEnd ?? 0) + 1), confirmed: false, previousTopicIds: [] }] }]); }}><Plus aria-hidden />فصل تازه</Button></div>}</Card>
  );
}

export function Decision({ d }: { d: BookDetail }) {
  const router = useRouter(), { act, busy } = useAct(), [on, setOn] = React.useState<Record<string, boolean>>(() => d.source.reviewChecklist as Record<string, boolean>), [error, setError] = React.useState(""), id = d.source.id, approved = d.source.approvalStatus === "approved", active = d.version.state === "active", all = REVIEW_KEYS.every((k) => on[k]);
  const blocked = (d.outline?.issues ?? []).filter((i) => i.level === "block").length, open = d.openPages.length;
  if (approved) return (
    <Card className="space-y-4"><CardHead title={active ? "این کتاب فعال است" : "این کتاب تأیید شده است"} note={`تأیید در ${formatDateTime(d.source.approvedAt)}. ${fa(d.chunks)} قطعه آموزشی از آن ساخته شد.`} />
      <div className="flex flex-wrap gap-2">{active ? null : <Confirm danger={false} title="این نسخه فعال شود؟" action="فعال می‌کنم" onConfirm={() => act(() => call(`${base(id)}/activate`, { method: "POST" }), "معلم از این به بعد از این کتاب درس می‌دهد.")} trigger={<Button><Power aria-hidden />فعال کردن برای تدریس</Button>}>دانش‌آموزان ترتیب درس همین کتاب را می‌بینند. پیشرفت آن‌ها در مبحث‌های پیوندخورده ادامه پیدا می‌کند و چیزی از سابقه پاک نمی‌شود. نسخه قبلی نگه داشته می‌شود و می‌توانید به آن برگردید.</Confirm>}
        <Confirm title="از تأیید خارج شود؟" action="خارج می‌کنم" onConfirm={() => act(() => call(`${base(id)}/withdraw`, { body: { decision: "pending" } }), "کتاب از دسترس معلم‌ها خارج شد.")} trigger={<Button variant="outline"><Undo2 aria-hidden />خارج کردن از تأیید</Button>}>{active ? "معلم‌ها از همین لحظه به این کتاب استناد نمی‌کنند تا دوباره تأیید و فعال شود." : "برای ویرایش متن یا فصل‌ها لازم است."}</Confirm></div></Card>
  );
  return (
    <Card className="space-y-4"><CardHead title="تأیید نهایی" note="هر مورد را با کتاب چاپی در دست بررسی کنید و بعد تیک بزنید." />
      <div className="grid gap-x-6 sm:grid-cols-2">{REVIEW_KEYS.map((k) => <Checkbox key={k} label={REVIEW_ITEMS[k]} checked={!!on[k]} onChange={(e) => setOn((o) => ({ ...o, [k]: e.target.checked }))} />)}</div>
      {blocked || open ? <Alert tone="warn">{[blocked ? `${fa(blocked)} مانع در فهرست بالا هست` : "", open ? `${fa(open)} صفحه بازبینی نشده است` : ""].filter(Boolean).join(" و ")}.</Alert> : null}{error ? <Alert tone="bad">{error}</Alert> : null}
      <div className="flex flex-wrap gap-2"><Button busy={busy} disabled={!all || !!blocked || !!open} onClick={async () => { setError(""); try { await call(`${base(id)}/approve`, { body: { checklist: Object.fromEntries(REVIEW_KEYS.map((k) => [k, !!on[k]])) } }); toast.success("کتاب تأیید شد. حالا می‌توانید فعالش کنید."); router.refresh(); } catch (e) { setError((e as ApiError).message); } }}><Check aria-hidden />تأیید کتاب</Button>
        {d.version.state === "rejected" ? null : <Confirm title="این فایل رد شود؟" action="رد می‌کنم" onConfirm={() => act(() => call(`${base(id)}/withdraw`, { body: { decision: "rejected" } }), "کتاب رد شد.")} trigger={<Button variant="outline"><X aria-hidden />رد کردن</Button>}>نسخه در سابقه می‌ماند ولی به دانش‌آموز نمی‌رسد.</Confirm>}
        <ActButton variant="outline" path={`/admin/curriculum/sources/${id}/process`} done="خواندن دوباره شروع شد.">خواندن دوباره فایل</ActButton>
        {d.version.activatedAt ? null : <Confirm title="حذف این نسخه" action="حذف" onConfirm={async () => { try { await call(`/admin/curriculum/sources/${id}`, { method: "DELETE" }); router.push("/admin/curriculum/sync"); } catch (e) { toast.error((e as ApiError).message); } }} trigger={<Button variant="ghost" className="text-bad"><Trash2 aria-hidden />حذف</Button>}>فایل و متن آن پاک می‌شود.</Confirm>}</div></Card>
  );
}

type Compared = { before: { title: string; version: number; academicYear: string; pages: number }; after: { version: number; academicYear: string; pages: number }; sameFile: boolean; chapters: EditionDiff; changedPages: number[]; changedCount: number };
export function VersionHistory({ d }: { d: BookDetail }) {
  const { act, busy } = useAct(), [r, setR] = React.useState<Compared | null>(null), KIND = { added: "فصل تازه", removed: "حذف شده", renamed: "عنوان عوض شده", moved: "صفحه جابه‌جا شده" };
  return (
    <Card><CardHead title="نسخه‌های دیگر این کتاب" note="نسخه‌های قبلی نگه داشته می‌شوند." />{d.others.length ? <Table><thead><tr><th>نسخه</th><th>چاپ</th><th>وضعیت</th><th>ثبت</th><th><span className="sr-only">کار</span></th></tr></thead><tbody>{d.others.map((o) => <tr key={o.id}><td><Link className="font-semibold text-turq underline underline-offset-4" href={`/admin/curriculum/books/${o.id}`}>{faText(o.academicYear)}، نسخه {fa(o.version)}</Link></td><td>{faText(o.edition)}</td><td><VersionBadge state={o.state} /></td><td>{formatDate(o.createdAt)}</td><td><Button size="sm" variant="outline" busy={busy} onClick={async () => { const x = await act(() => call<Compared>(`${base(d.source.id)}/compare?with=${o.id}`)); if (x) setR(x); }}>مقایسه</Button></td></tr>)}</tbody></Table> : <p className="text-soft">این تنها نسخه است.</p>}
      {r ? <div className="mt-4 space-y-2 rounded-xl bg-paper p-4" role="status"><p className="font-bold">از نسخه {fa(r.before.version)} سال {faText(r.before.academicYear)} تا این نسخه</p>{r.sameFile ? <p>فایل هر دو دقیقاً یکی است.</p> : <><p>{fa(r.before.pages)} صفحه به {fa(r.after.pages)} صفحه، متن {fa(r.changedCount)} صفحه فرق دارد{r.changedPages.length ? `: ${r.changedPages.slice(0, 25).map((p) => fa(p)).join("، ")}${r.changedCount > 25 ? " و…" : ""}` : ""}.</p>{r.chapters.length ? <ul className="list-disc ps-5">{r.chapters.map((c, i) => <li key={i}>{KIND[c.kind]}: <bdi>{faText(c.before ?? c.after)}</bdi>{c.before && c.after ? <> ← <bdi>{faText(c.after)}</bdi></> : null}</li>)}</ul> : <p>فصل‌ها همان است.</p>}</>}</div> : null}</Card>
  );
}

export function TeachingCheck({ id, questions, test, active }: { id: string; questions: BookQuestion[]; test: TeachingTest; active: boolean }) {
  const { act, busy } = useAct(), [running, setRunning] = React.useState<string | null>(null), path = `${base(id)}/questions`;
  const mark = (v: boolean | null | undefined, yes: string, no: string, none = "") => (v === null || v === undefined ? (none ? <Badge>{none}</Badge> : null) : <Badge tone={v ? "good" : "bad"}>{v ? yes : no}</Badge>);
  return (
    <Card className="space-y-4"><CardHead title="آزمون تدریس از روی کتاب" note="سؤال واقعی کتاب را با پاسخ درستش وارد کنید. معلم هوشمند جواب می‌دهد، برنامه استناد و صفحه را می‌سنجد و یک آموزگار درستی پاسخ را تأیید می‌کند." action={<FormDialog title="سؤال تازه از کتاب" fields={[{ name: "page", label: "شماره صفحه کتاب", type: "number" }, { name: "question", label: "سؤال، همان‌طور که در کتاب آمده", type: "textarea" }, { name: "answer", label: "پاسخ درست", type: "textarea", hint: "پاسخی که خودتان یا آموزگار بررسی کرده‌اید." }]} submit={(v) => call(path, { body: v })} done="سؤال اضافه شد." trigger={<Button size="sm"><Plus aria-hidden />سؤال</Button>} />} />
      <div><Bar value={(test.passed / test.needed) * 100} label="سؤال‌های قبول‌شده" /><p className="mt-1 text-sm text-soft">{fa(test.passed)} سؤال قبول شده، دست‌کم {fa(test.needed)} لازم است. {test.complete ? "این درس آزمون را گذرانده است." : "تا کامل نشود، نگویید تدریس این درس از روی کتاب آزموده شده است."}</p></div>
      {questions.map((q) => <details key={q.id} className="rounded-xl border border-line p-3"><summary className="cursor-pointer"><span className="text-sm text-soft">صفحه {fa(q.page)}: </span><bdi>{q.question.slice(0, 120)}</bdi> {q.lastChecks ? <span className="inline-flex flex-wrap gap-1">{mark(q.lastChecks.grounded, "به کتاب استناد کرد", "بدون استناد")}{mark(q.lastChecks.pageCorrect, "صفحه درست", "صفحه نادرست")}{mark(q.lastChecks.answerFound, "پاسخ درست", "پاسخ پیدا نشد", "پاسخ را آموزگار بسنجد")}{q.humanVerdict ? <Badge tone={q.humanVerdict === "good" ? "good" : "bad"}>{q.humanVerdict === "good" ? "تأیید آموزگار" : "رد آموزگار"}</Badge> : null}</span> : <Badge>اجرا نشده</Badge>}</summary>
        <div className="mt-3 space-y-3"><p><b>پاسخ درست:</b> <bdi>{q.answer}</bdi></p>{q.lastReply ? <div className="rounded-lg bg-paper p-3"><p className="text-sm text-soft">پاسخ معلم هوشمند، {formatDateTime(q.lastRunAt)}</p><RichText text={q.lastReply} /></div> : null}
          <div className="flex flex-wrap gap-2"><Button size="sm" busy={running === q.id} disabled={!active || busy} onClick={async () => { setRunning(q.id); await act(() => call(`${path}/${q.id}/run`, { method: "POST" }), "پاسخ رسید."); setRunning(null); }}><Play aria-hidden />پرسیدن از معلم</Button>{q.lastRunAt ? <><ActButton size="sm" variant="outline" path={`${path}/${q.id}/verdict`} body={{ verdict: "good" }} done="ثبت شد.">درست درس داد</ActButton><ActButton size="sm" variant="outline" path={`${path}/${q.id}/verdict`} body={{ verdict: "bad" }} done="ثبت شد.">ایراد دارد</ActButton></> : null}<ActButton size="sm" variant="ghost" method="DELETE" path={`${path}/${q.id}`} done="حذف شد.">حذف</ActButton></div></div></details>)}
      {!active ? <Alert tone="warn">آزمون روی نسخه فعال اجرا می‌شود.</Alert> : null}</Card>
  );
}
export function RightsNote() {
  return <Alert title="حقوق ناشر">فایل کتاب فقط در فضای خصوصی سامانه می‌ماند و به دانش‌آموز داده نمی‌شود. شناسنامه کتاب‌های درسی هر استفاده الکترونیکی را به اجازه سازمان پژوهش و برنامه‌ریزی آموزشی وابسته می‌داند. پیش از استفاده با دانش‌آموزان واقعی این اجازه را بگیرید.</Alert>;
}
