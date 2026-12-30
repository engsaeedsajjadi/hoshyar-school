"use client";
import { Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import { RichText } from "@/components/learn/rich-text";
import { Badge, Button, Card, Confirm } from "@/components/ui";
import { QUESTION_TYPES, QUESTION_TYPE_LABELS, type Expected, type QuestionContent, type QuestionType, type Rubric } from "@/domain/questions";
import { toLatinDigits } from "@/domain/text";
import { ApiError, call } from "@/lib/client";
import { fa } from "@/lib/utils";
import { ActButton, FormDialog, useAct, type FieldDef, type Values } from "./kit";

type TopicOpt = { value: string; label: string; group: string; lang: string };
type Q = { type: QuestionType; difficulty: number; content: QuestionContent; expected: Expected; rubric: Rubric | null; hint: string; explanation: string };
const open = (v: Values) => ["descriptive"].includes(String(v.type)) || v.answerKind === "open";
const fields = (topics: TopicOpt[]): FieldDef[] => [
  { name: "topicId", label: "مبحث", type: "select", options: topics }, { name: "type", label: "نوع سؤال", type: "select", options: QUESTION_TYPES.map((t) => ({ value: t, label: QUESTION_TYPE_LABELS[t] })) },
  { name: "difficulty", label: "دشواری", type: "select", options: [{ value: "1", label: "ساده" }, { value: "2", label: "متوسط" }, { value: "3", label: "دشوار" }] },
  { name: "answerLang", label: "زبان پاسخ", type: "select", options: [{ value: "fa", label: "فارسی" }, { value: "en", label: "انگلیسی" }, { value: "ar", label: "عربی" }, { value: "math", label: "عدد و فرمول" }] },
  { name: "stem", label: "متن سؤال", type: "textarea", hint: "فرمول را بین دو علامت $ بنویسید." },
  { name: "passage", label: "متن درک مطلب", type: "textarea", show: (v) => v.type === "reading_comprehension" }, { name: "options", label: "گزینه‌ها", type: "lines", hint: "هر خط یک گزینه", show: (v) => ["multiple_choice", "reading_comprehension"].includes(String(v.type)) },
  { name: "tokens", label: "واژه‌ها", type: "lines", hint: "هر خط یک واژه، درهم‌ریخته", show: (v) => v.type === "sentence_building" },
  { name: "correct", label: "شماره گزینه درست", type: "number", min: 1, max: 6, show: (v) => v.type === "multiple_choice" || (v.type === "reading_comprehension" && !!(v.options as string[] | undefined)?.some((x) => x.trim())) },
  { name: "bool", label: "پاسخ درست", type: "select", options: [{ value: "true", label: "درست" }, { value: "false", label: "نادرست" }], show: (v) => v.type === "true_false" },
  { name: "answerKind", label: "روش تصحیح", type: "select", hint: "«متن» و «عدد» را سامانه قطعی تصحیح می‌کند. «تشریحی» با معیار نمره‌دهی و هوش مصنوعی تصحیح می‌شود.", options: [{ value: "text", label: "متن" }, { value: "number", label: "عدد" }, { value: "expression", label: "عبارت جبری" }, { value: "open", label: "تشریحی" }], show: (v) => ["fill_blank", "short_answer", "problem_solving", "translation", "sentence_building", "reading_comprehension"].includes(String(v.type)) && !(v.options as string[] | undefined)?.some((x) => x.trim()) },
  { name: "accepted", label: "پاسخ‌های پذیرفته", type: "lines", hint: "هر خط یک پاسخ درست. اولی به دانش‌آموز نشان داده می‌شود.", show: (v) => !["multiple_choice", "true_false"].includes(String(v.type)) && !open(v) && !(v.type === "reading_comprehension" && !!(v.options as string[] | undefined)?.some((x) => x.trim())) },
  { name: "model", label: "پاسخ نمونه", type: "textarea", show: open }, { name: "rubric", label: "معیار نمره‌دهی", type: "lines", hint: "هر خط: امتیاز، بعد شرح. مثل: 2 نوشتن معادله", show: open },
  { name: "hint", label: "راهنمایی", type: "textarea", optional: true }, { name: "explanation", label: "توضیح پاسخ", type: "textarea", optional: true },
];
function toValues(topicId: string, q: Q): Values {
  const e = q.expected;
  return { topicId, type: q.type, difficulty: String(q.difficulty), answerLang: q.content.answerLang ?? "fa", stem: q.content.stem, passage: q.content.passage ?? "", options: q.content.options ?? [], tokens: q.content.tokens ?? [], hint: q.hint, explanation: q.explanation, correct: e.kind === "index" ? e.index + 1 : null, bool: e.kind === "bool" ? String(e.value) : "",
    answerKind: e.kind === "open" ? "open" : e.kind === "number" ? "number" : e.kind === "expression" ? "expression" : "text", accepted: e.kind === "text" ? e.accepted : e.kind === "number" || e.kind === "expression" ? [e.value] : [], model: e.kind === "open" ? e.model : "", rubric: q.rubric?.criteria.map((c) => `${c.points} ${c.title}`) ?? [] };
}
function fromValues(v: Values, old?: Q): { topicId: unknown; question: unknown } {
  const list = (k: string) => ((v[k] as string[] | undefined) ?? []), accepted = list("accepted"), kind = String(v.answerKind ?? "");
  let expected: unknown;
  if (v.correct) expected = { kind: "index", index: Number(v.correct) - 1 };
  else if (v.type === "true_false") expected = { kind: "bool", value: v.bool === "true" };
  else if (v.type === "descriptive" || kind === "open") expected = { kind: "open", model: v.model };
  // Kinds this form does not edit (a point, a set of numbers) keep their stored key.
  else if (old && ["number_set", "point"].includes(old.expected.kind) && !accepted.length) expected = old.expected;
  else if (kind === "number") expected = { kind: "number", value: toLatinDigits(accepted[0] ?? "") };
  else if (kind === "expression") expected = { kind: "expression", value: accepted[0] ?? "" };
  else expected = { kind: "text", accepted, ...(old?.expected.kind === "text" && old.expected.open ? { open: true } : {}) };
  const rubric = list("rubric").map((l) => { const m = /^\s*([\d.]+)\s*[:،,-]?\s*(.+)$/.exec(toLatinDigits(l)); if (!m) throw new ApiError(422, "rubric", "هر خط معیار با امتیاز شروع می‌شود، مثل: 2 نوشتن معادله"); return { title: m[2], points: Number(m[1]) }; });
  return { topicId: v.topicId, question: { type: v.type, difficulty: Number(v.difficulty), expected, rubric: rubric.length ? { criteria: rubric } : null, hint: v.hint ?? "", explanation: v.explanation ?? "",
    content: { stem: v.stem, answerLang: v.answerLang, ...(list("options").length ? { options: list("options") } : {}), ...(list("tokens").length ? { tokens: list("tokens") } : {}), ...(v.passage ? { passage: v.passage } : {}), ...(old?.content.audioText ? { audioText: old.content.audioText } : {}) } } };
}
export function QuestionEditor({ topics, id, topicId, question }: { topics: TopicOpt[]; id?: string; topicId?: string; question?: Q }) {
  return <FormDialog wide title={id ? "ویرایش سؤال" : "سؤال تازه"} fields={fields(topics)} initial={question ? toValues(topicId!, question) : { type: "multiple_choice", difficulty: "2", answerLang: "fa", answerKind: "text", topicId }} submit={(v) => call(id ? `/admin/questions/${id}` : "/admin/questions", { method: id ? "PUT" : "POST", body: fromValues(v, question) })} done="سؤال ذخیره شد." trigger={id ? <Button size="sm" variant="ghost"><Pencil aria-hidden />ویرایش</Button> : <Button><Plus aria-hidden />سؤال تازه</Button>} />;
}
export function DraftQuestions({ topics }: { topics: TopicOpt[] }) {
  return <FormDialog title="پیش‌نویس سؤال با هوش مصنوعی" description="سؤال‌ها پیش‌نویس می‌مانند تا شما بررسی و فعال کنید. از سهمیه رایگان امروز کم می‌شود." fields={[{ name: "topicId", label: "مبحث", type: "select", options: topics }, { name: "count", label: "تعداد", type: "number", min: 1, max: 10 }, { name: "difficulty", label: "دشواری", type: "number", min: 1, max: 3, hint: "۱ ساده، ۳ دشوار" }]} initial={{ count: 5, difficulty: 2 }} submit={(v) => call("/admin/questions/draft", { body: v })} action="بنویس" note={(r: { saved: number; rejected: number }) => <p>{fa(r.saved)} پیش‌نویس ذخیره شد.{r.rejected ? ` ${fa(r.rejected)} سؤال ایراد داشت و کنار گذاشته شد.` : ""}</p>} trigger={<Button variant="outline"><Sparkles aria-hidden />پیش‌نویس با هوش مصنوعی</Button>} />;
}
const ORIGIN = { system: "بانک اولیه", admin: "مدیر", ai: "هوش مصنوعی" };
export function QuestionRow({ q, topics }: { q: { id: string; topicId: string; topic: string; subject: string; status: "active" | "draft" | "disabled"; origin: "system" | "admin" | "ai"; answerText: string; question: Q }; topics: TopicOpt[] }) {
  const { act } = useAct();
  return (
    <Card className="p-4"><div className="mb-2 flex flex-wrap items-center gap-2 text-sm text-soft"><Badge tone={q.status === "active" ? "good" : q.status === "draft" ? "warn" : "neutral"}>{q.status === "active" ? "فعال" : q.status === "draft" ? "پیش‌نویس" : "غیرفعال"}</Badge><span>{q.subject}، {q.topic}</span><span>{QUESTION_TYPE_LABELS[q.question.type]}</span><span>{["", "ساده", "متوسط", "دشوار"][q.question.difficulty]}</span><span>{ORIGIN[q.origin]}</span></div>
      <RichText text={q.question.content.stem} />{q.question.content.options ? <ol className="mt-1 flex flex-wrap gap-x-5 text-soft">{q.question.content.options.map((o, i) => <li key={i}>{fa(i + 1)}) <RichText inline text={o} /></li>)}</ol> : null}<p className="mt-1"><span className="text-soft">پاسخ: </span><b><RichText inline text={q.answerText} /></b></p>
      <div className="mt-2 flex flex-wrap gap-1">{q.status === "active" ? <ActButton size="sm" variant="ghost" method="PATCH" path={`/admin/questions/${q.id}`} body={{ status: "disabled" }}>غیرفعال کردن</ActButton> : <ActButton size="sm" variant="soft" method="PATCH" path={`/admin/questions/${q.id}`} body={{ status: "active" }} done="سؤال فعال شد.">فعال کردن</ActButton>}<QuestionEditor topics={topics} id={q.id} topicId={q.topicId} question={q.question} /><Confirm title="حذف سؤال" action="حذف" onConfirm={() => act(() => call(`/admin/questions/${q.id}`, { method: "DELETE" }), "حذف شد.")} trigger={<Button size="sm" variant="ghost"><Trash2 aria-hidden />حذف</Button>}>نتیجه آزمون‌های قبلی تغییر نمی‌کند.</Confirm></div></Card>
  );
}
