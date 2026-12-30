"use client";
import * as React from "react";
import Link from "next/link";
import { Plus, ShieldAlert, Trash2 } from "lucide-react";
import { RichText } from "@/components/learn/rich-text";
import { Alert, Badge, Button, Card, Confirm, Field, Input, Table, Textarea } from "@/components/ui";
import { formatDate, formatDateTime } from "@/domain/calendar";
import type { QuestionContent, Rubric } from "@/domain/questions";
import { SAFETY_LABELS, type SafetyCategory } from "@/domain/safety";
import { call } from "@/lib/client";
import { fa } from "@/lib/utils";
import { FormDialog, useAct } from "./kit";

type Sub = { id: string; name: string; chapters: { id: string; title: string; topics: { id: string; title: string }[] }[] };
const KINDS = { practice: "تمرین", session_quiz: "آزمون کوتاه", chapter: "آزمون فصل", comprehensive: "آزمون جامع" };
export function NewAssignment({ classes, subjects }: { classes: { id: string; name: string }[]; subjects: Sub[] }) {
  const of = (id: unknown) => subjects.find((s) => s.id === id)?.chapters ?? [];
  return <FormDialog title="تکلیف تازه" fields={[{ name: "title", label: "عنوان" }, { name: "classId", label: "کلاس", type: "select", options: classes.map((c) => ({ value: c.id, label: c.name })) }, { name: "subjectId", label: "درس", type: "select", options: subjects.map((s) => ({ value: s.id, label: s.name })) }, { name: "kind", label: "نوع", type: "select", options: Object.entries(KINDS).map(([value, label]) => ({ value, label })) },
    { name: "topicId", label: "مبحث", type: "select", show: (v) => ["practice", "session_quiz"].includes(String(v.kind)), options: (v) => of(v.subjectId).flatMap((c) => c.topics.map((t) => ({ value: t.id, label: t.title, group: c.title }))) }, { name: "chapterId", label: "فصل", type: "select", show: (v) => v.kind === "chapter", options: (v) => of(v.subjectId).map((c) => ({ value: c.id, label: c.title })) },
    { name: "questionCount", label: "تعداد سؤال", type: "number", min: 1, max: 30 }, { name: "dueAt", label: "مهلت", type: "date", optional: true, hint: "تا پایان همان روز. تاریخ میلادی." }]} initial={{ kind: "practice", questionCount: 5 }} submit={(v) => call("/admin/assignments", { body: v })} done="تکلیف داده شد." action="دادن تکلیف" trigger={<Button><Plus aria-hidden />تکلیف تازه</Button>} />;
}
export function AssignmentTable({ list }: { list: { id: string; title: string; kind: string; className: string; subjectName: string; questionCount: number; dueAt: string | null; members: number; done: number; average: number | null }[] }) {
  const { act } = useAct();
  return <Table><thead><tr><th>عنوان</th><th>کلاس</th><th>درس</th><th>مهلت</th><th>انجام شده</th><th>میانگین</th><th><span className="sr-only">کارها</span></th></tr></thead><tbody>{list.map((a) => <tr key={a.id}><td><b>{a.title}</b><span className="block text-sm text-soft">{KINDS[a.kind as keyof typeof KINDS]}، {fa(a.questionCount)} سؤال</span></td><td>{a.className}</td><td>{a.subjectName}</td><td>{formatDate(a.dueAt)}</td><td>{fa(a.done)} از {fa(a.members)}</td><td>{a.average === null ? "—" : `${fa(a.average)}٪`}</td><td><Confirm title={`حذف «${a.title}»`} action="حذف" onConfirm={() => act(() => call(`/admin/assignments/${a.id}`, { method: "DELETE" }), "تکلیف حذف شد.")} trigger={<Button size="icon" variant="ghost" aria-label={`حذف ${a.title}`}><Trash2 /></Button>}>نتیجه کسانی که انجام داده‌اند در کارنامه‌شان می‌ماند.</Confirm></td></tr>)}</tbody></Table>;
}
type Waiting = { answerId: string; student: string; studentId: string; subject: string; exam: string; content: QuestionContent; expected: string; rubric: Rubric | null; answer: string; maxScore: number; score: number | null; feedback: string; objection: string | null; pending: boolean };
export function GradeCard({ a }: { a: Waiting }) {
  const { act, busy } = useAct(), [points, setPoints] = React.useState(a.score === null ? "" : String(a.score)), [feedback, setFeedback] = React.useState("");
  return (
    <Card className="space-y-3"><div className="flex flex-wrap items-center gap-2 text-sm"><Badge tone={a.pending ? "warn" : "tone"}>{a.pending ? "منتظر نمره" : "درخواست بازبینی"}</Badge><Link href={`/admin/students/${a.studentId}`} className="font-semibold text-turq underline underline-offset-4">{a.student}</Link><span className="text-soft">{a.subject}، {a.exam}</span></div>
      {a.content.passage ? <div className="rounded-lg bg-paper p-3"><RichText text={a.content.passage} /></div> : null}<RichText text={a.content.stem} className="font-semibold" />
      <div className="grid gap-3 md:grid-cols-2"><div className="rounded-lg bg-tone-soft p-3"><p className="text-sm text-soft">پاسخ دانش‌آموز</p><p dir="auto" className="break-words whitespace-pre-wrap">{a.content.options && /^\d$/.test(a.answer) ? a.content.options[Number(a.answer)] : a.answer}</p></div><div className="rounded-lg bg-paper p-3"><p className="text-sm text-soft">پاسخ نمونه</p><RichText text={a.expected} /></div></div>
      {a.rubric ? <ul className="list-disc ps-5 text-sm text-soft">{a.rubric.criteria.map((c, i) => <li key={i}>{c.title} (وزن {fa(c.points, 1)})</li>)}</ul> : null}{a.objection ? <Alert title="دلیل دانش‌آموز">{a.objection}</Alert> : null}
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void act(() => call(`/admin/grading/${a.answerId}`, { body: { points: Number(points), feedback } }), "نمره ثبت شد."); }}><Field label={`نمره از ${fa(a.maxScore, 2)}`} className="w-32"><Input type="number" dir="ltr" min={0} max={a.maxScore} step={0.05} required value={points} onChange={(e) => setPoints(e.target.value)} /></Field><Field label="بازخورد به دانش‌آموز" className="min-w-60 flex-1"><Input value={feedback} onChange={(e) => setFeedback(e.target.value)} /></Field><Button type="submit" busy={busy}>ثبت نمره</Button></form></Card>
  );
}
type Ev = { id: string; category: string; detectedBy: string; createdAt: string; student: string; studentId: string; className: string | null; note: string; reviewedAt: string | null; hasMessage: boolean };
export function SafetyCard({ e, canRead }: { e: Ev; canRead: boolean }) {
  const { act, busy } = useAct(), [note, setNote] = React.useState(""), [message, setMessage] = React.useState<string | null>(null);
  return (
    <Card className="space-y-3"><div className="flex flex-wrap items-center gap-2"><ShieldAlert className="size-5 text-bad" aria-hidden /><b>{SAFETY_LABELS[e.category as SafetyCategory] ?? e.category}</b><Link href={`/admin/students/${e.studentId}`} className="text-turq underline underline-offset-4">{e.student}</Link><span className="text-sm text-soft">{e.className ?? "بدون کلاس"}، {formatDateTime(e.createdAt)}، تشخیص {e.detectedBy === "rule" ? "خودکار از روی واژه‌ها" : "معلم هوشمند"}</span></div>
      {message !== null ? <blockquote dir="auto" className="rounded-lg bg-paper p-3 whitespace-pre-wrap">{message}</blockquote> : canRead && e.hasMessage && !e.reviewedAt ? <Confirm danger={false} title="دیدن پیام خصوصی" action="دیدن پیام" onConfirm={async () => { const r = await act(() => call<{ content: string }>(`/admin/safety/${e.id}/message`, { method: "POST" })); if (r) setMessage(r.content); }} trigger={<Button size="sm" variant="outline">دیدن همان پیام</Button>}>فقط همان یک پیام نشان داده می‌شود و نام شما و زمان دیدن در رویدادها ثبت می‌شود.</Confirm> : null}
      {e.reviewedAt ? <p className="text-soft">بررسی شد در {formatDateTime(e.reviewedAt)}: {e.note}</p> : <form className="space-y-3" onSubmit={(x) => { x.preventDefault(); void act(() => call(`/admin/safety/${e.id}`, { body: { note } }), "بررسی ثبت شد."); }}><Field label="چه کاری انجام شد؟"><Textarea value={note} onChange={(x) => setNote(x.target.value)} placeholder="مثلاً: با مشاور مدرسه هماهنگ شد." /></Field><Button type="submit" size="sm" busy={busy}>ثبت بررسی</Button></form>}</Card>
  );
}
