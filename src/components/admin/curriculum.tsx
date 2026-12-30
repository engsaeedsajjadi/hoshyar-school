"use client";
import * as React from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, BadgeCheck, ImagePlus, Pencil, Plus, Trash2 } from "lucide-react";
import { Alert, Badge, Button, Card, Confirm, Dialog, Field, Input, Switch, TabList, TabPanel, Tabs } from "@/components/ui";
import { ApiError, call } from "@/lib/client";
import { shrinkImage } from "@/lib/image";
import { fa } from "@/lib/utils";
import type { Outline } from "@/server/services/curriculum";
import { FormDialog, useAct, type FieldDef } from "./kit";

type Topic = Outline[number]["chapters"][number]["topics"][number];
const topicFields: FieldDef[] = [{ name: "title", label: "عنوان مبحث" }, { name: "description", label: "توضیح", type: "textarea", optional: true }, { name: "learningObjectives", label: "هدف‌های یادگیری", type: "lines", hint: "هر خط یک هدف. معلم هوشمند بر همین اساس درس می‌دهد.", optional: true }];
const chapterFields: FieldDef[] = [{ name: "chapterNumber", label: "شماره فصل", type: "number", min: 0, hint: "صفر برای پیش‌نیاز" }, { name: "title", label: "عنوان فصل" }];
export function CurriculumEditor({ subjects }: { subjects: Outline }) {
  const { act, busy } = useAct();
  return (
    <Tabs defaultValue={subjects[0]?.id}>
      <div className="flex flex-wrap items-end justify-between gap-2"><TabList label="درس" items={subjects.map((s) => ({ value: s.id, label: s.name }))} /><FormDialog title="درس تازه" description="بعد از ساختن درس، فصل و مبحث و یک معلم هوشمند برای آن بسازید." fields={[{ name: "name", label: "نام درس" }, { name: "code", label: "کد", ltr: true, hint: "حرف کوچک انگلیسی، مثل science" }, { name: "description", label: "توضیح", optional: true }, { name: "contentLang", label: "زبان پاسخ دانش‌آموز", type: "select", options: [{ value: "fa", label: "فارسی" }, { value: "en", label: "انگلیسی" }, { value: "ar", label: "عربی" }, { value: "math", label: "عدد و فرمول" }] }, { name: "color", label: "رنگ", type: "select", options: [{ value: "amber", label: "کهربایی" }, { value: "blue", label: "آبی" }, { value: "teal", label: "فیروزه‌ای" }, { value: "violet", label: "بنفش" }] }]} initial={{ contentLang: "fa", color: "amber" }} submit={(v) => call("/admin/subjects", { body: v })} done="درس ساخته شد." trigger={<Button variant="outline" size="sm"><Plus aria-hidden />درس تازه</Button>} /></div>
      {subjects.map((s) => { const unverified = s.chapters.filter((c) => !c.outlineVerified).length; return (
        <TabPanel key={s.id} value={s.id} className="space-y-4" data-tone={s.color}>
          <Card className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg">{s.name}</h2><p className="text-soft">{s.description}</p></div><div className="flex flex-wrap items-center gap-3"><Switch label={s.status === "active" ? "فعال" : "غیرفعال"} checked={s.status === "active"} disabled={busy} onCheckedChange={(on) => void act(() => call(`/admin/subjects/${s.id}`, { method: "PATCH", body: { status: on ? "active" : "disabled" } }), on ? "درس فعال شد." : "درس غیرفعال شد.")} /><FormDialog title="فصل تازه" fields={chapterFields} submit={(v) => call("/admin/chapters", { body: { ...v, subjectId: s.id } })} done="فصل ساخته شد." trigger={<Button size="sm"><Plus aria-hidden />فصل تازه</Button>} /></div></Card>
          {s.chapters.some((c) => c.sourceId) ? <Alert title="این فصل‌ها از کتاب رسمی فعال آمده‌اند" action={<Link className="font-semibold underline underline-offset-4" href={`/admin/curriculum/books/${s.chapters.find((c) => c.sourceId)!.sourceId}`}>دیدن کتاب</Link>}>ترتیب، عنوان و صفحه‌ها فقط از صفحه بررسی کتاب عوض می‌شود. هدف یادگیری و تصویر هر مبحث را همین‌جا بنویسید.</Alert> : null}
          {unverified ? <Alert tone="warn" title={`${fa(unverified)} فصل با کتاب چاپی مقایسه نشده است`}>نام و ترتیب این فصل‌ها از دانش عمومی نوشته شده است. هر فصل را با کتاب رسمی مقایسه کنید و دکمه «با کتاب می‌خواند» را بزنید.</Alert> : null}
          {s.chapters.map((c) => (
            <Card key={c.id}><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-[1.05rem]">{c.chapterNumber ? `فصل ${fa(c.chapterNumber)}: ` : ""}<bdi>{c.title}</bdi> {c.outlineVerified ? <Badge tone="good">بررسی شده</Badge> : null}</h3>
              {c.sourceId ? <span className="text-sm text-soft">صفحه {fa(c.pageStart)} تا {fa(c.pageEnd)}</span> : <div className="flex flex-wrap gap-1"><Button size="sm" variant={c.outlineVerified ? "ghost" : "soft"} disabled={busy} onClick={() => void act(() => call(`/admin/chapters/${c.id}`, { method: "PATCH", body: { outlineVerified: !c.outlineVerified } }))}><BadgeCheck aria-hidden />{c.outlineVerified ? "برداشتن تأیید" : "با کتاب می‌خواند"}</Button><FormDialog title="ویرایش فصل" fields={chapterFields} initial={{ title: c.title, chapterNumber: c.chapterNumber }} submit={(v) => call(`/admin/chapters/${c.id}`, { method: "PATCH", body: v })} done="ذخیره شد." trigger={<Button size="icon" variant="ghost" aria-label="ویرایش فصل"><Pencil /></Button>} /><Confirm title="حذف فصل" action="حذف" onConfirm={() => act(() => call(`/admin/chapters/${c.id}`, { method: "DELETE" }), "حذف شد.")} trigger={<Button size="icon" variant="ghost" aria-label="حذف فصل"><Trash2 /></Button>}>فقط فصل بدون مبحث حذف می‌شود.</Confirm></div>}</div>
              <ol className="mt-2 divide-y divide-line">{c.topics.map((t, i) => <TopicRow key={t.id} t={t} book={!!c.sourceId} first={i === 0} last={i === c.topics.length - 1} busy={busy} move={(d) => { const ids = c.topics.map((x) => x.id); [ids[i], ids[i + d]] = [ids[i + d], ids[i]]; void act(() => call(`/admin/chapters/${c.id}/order`, { method: "PUT", body: { topicIds: ids } })); }} />)}</ol>
              {c.sourceId ? null : <FormDialog title="مبحث تازه" description={c.title} fields={topicFields} submit={(v) => call("/admin/topics", { body: { ...v, chapterId: c.id } })} done="مبحث ساخته شد." trigger={<Button size="sm" variant="ghost" className="mt-1"><Plus aria-hidden />مبحث تازه</Button>} />}</Card>
          ))}
        </TabPanel>); })}
    </Tabs>
  );
}
function TopicRow({ t, book, first, last, busy, move }: { t: Topic; book: boolean; first: boolean; last: boolean; busy: boolean; move: (d: 1 | -1) => void }) {
  const { act } = useAct();
  return (
    <li className="flex flex-wrap items-center gap-2 py-2"><div className="min-w-0 flex-1"><p className="font-semibold">{t.title} {t.status === "disabled" ? <Badge>غیرفعال</Badge> : null}</p><p className="text-sm text-soft">{book && t.pageStart ? `صفحه ${fa(t.pageStart)}${t.pageEnd && t.pageEnd !== t.pageStart ? ` تا ${fa(t.pageEnd)}` : ""}، ` : ""}{fa(t.questionCount)} سؤال{t.media.length ? `، ${fa(t.media.length)} تصویر` : ""}</p></div>
      <div className="flex">{book ? null : <><Button size="icon" variant="ghost" aria-label="بالاتر" disabled={first || busy} onClick={() => move(-1)}><ArrowUp /></Button><Button size="icon" variant="ghost" aria-label="پایین‌تر" disabled={last || busy} onClick={() => move(1)}><ArrowDown /></Button></>}<Media t={t} />
        <FormDialog title="ویرایش مبحث" fields={book ? topicFields.slice(1) : topicFields} initial={{ title: t.title, description: t.description, learningObjectives: t.learningObjectives }} submit={(v) => call(`/admin/topics/${t.id}`, { method: "PATCH", body: v })} done="ذخیره شد." trigger={<Button size="icon" variant="ghost" aria-label="ویرایش مبحث"><Pencil /></Button>} />
        {book ? null : <><Button size="sm" variant="ghost" onClick={() => void act(() => call(`/admin/topics/${t.id}`, { method: "PATCH", body: { status: t.status === "active" ? "disabled" : "active" } }))}>{t.status === "active" ? "غیرفعال" : "فعال"}</Button>
        <Confirm title="حذف مبحث" action="حذف" onConfirm={() => act(() => call(`/admin/topics/${t.id}`, { method: "DELETE" }), "حذف شد.")} trigger={<Button size="icon" variant="ghost" aria-label="حذف مبحث"><Trash2 /></Button>}>مبحثی که سؤال یا سابقه یادگیری دارد حذف نمی‌شود؛ می‌توانید غیرفعالش کنید.</Confirm></>}</div></li>
  );
}
function Media({ t }: { t: Topic }) {
  const { act, busy } = useAct(), [file, setFile] = React.useState<File | null>(null), [caption, setCaption] = React.useState(""), [error, setError] = React.useState("");
  return (
    <Dialog title={`تصویرهای «${t.title}»`} description="معلم هوشمند از روی توضیح تصمیم می‌گیرد کدام تصویر را نشان دهد." trigger={<Button size="icon" variant="ghost" aria-label="تصویرهای آموزشی"><ImagePlus /></Button>}>
      <ul className="mb-4 space-y-2">{t.media.map((m) => <li key={m.id} className="flex items-center gap-3"><img src={`/api/files/${m.fileId}`} alt="" className="size-14 rounded-lg border border-line object-cover" /><span className="flex-1">{m.caption}</span><Button size="icon" variant="ghost" aria-label={`حذف ${m.caption}`} onClick={() => void act(() => call(`/admin/media/${m.id}`, { method: "DELETE" }), "تصویر حذف شد.")}><Trash2 /></Button></li>)}</ul>
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (!file) { setError("تصویر را انتخاب کنید."); return; } setError(""); const form = new FormData(); form.set("file", await shrinkImage(file)); form.set("caption", caption); if (await act(() => call(`/admin/topics/${t.id}/media`, { form }).catch((x: ApiError) => { setError(x.message); throw x; }), "تصویر اضافه شد.")) { setFile(null); setCaption(""); } }}>
        <Field label="تصویر تازه" error={error}><Input type="file" accept="image/png,image/jpeg,image/webp" className="py-2" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field><Field label="توضیح"><Input value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={200} /></Field><Button type="submit" busy={busy}>اضافه کردن</Button></form>
    </Dialog>
  );
}
