import { z } from "zod";
import { Pager } from "@/components/admin/pager";
import { DraftQuestions, QuestionEditor, QuestionRow } from "@/components/admin/questions";
import { Button, Card, Empty, Input, PageTitle, Select } from "@/components/ui";
import { QUESTION_TYPES, QUESTION_TYPE_LABELS } from "@/domain/questions";
import { fa } from "@/lib/utils";
import { requirePage } from "@/server/auth";
import { outline } from "@/server/services/curriculum";
import { listQuestions } from "@/server/services/question-bank";

export default async function QuestionsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requirePage("questions.manage");
  const q = await searchParams, subjects = await outline("all"), id = (v?: string) => z.uuid().safeParse(v).data;
  const f = { subjectId: id(q.subjectId), topicId: id(q.topicId), type: z.enum(QUESTION_TYPES).safeParse(q.type).data, status: z.enum(["active", "draft", "disabled"]).safeParse(q.status).data, search: q.search?.slice(0, 100) || undefined, page: Math.max(1, Number(q.page) || 1) };
  const r = await listQuestions(f), topics = subjects.flatMap((s) => s.chapters.flatMap((c) => c.topics.map((t) => ({ value: t.id, label: t.title, group: `${s.name}، ${c.title}${c.sourceId ? " (کتاب)" : ""}`, lang: s.contentLang }))));
  return (
    <><PageTitle title="بانک سؤال" note={`${fa(r.total)} سؤال`} action={<div className="flex flex-wrap gap-2"><DraftQuestions topics={topics} /><QuestionEditor topics={topics} /></div>} />
      <Card className="mb-4"><form className="grid gap-2 sm:grid-cols-5"><Input name="search" defaultValue={f.search} placeholder="متن سؤال" aria-label="متن سؤال" /><Select name="subjectId" defaultValue={f.subjectId ?? ""} aria-label="درس"><option value="">همه درس‌ها</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select><Select name="type" defaultValue={f.type ?? ""} aria-label="نوع"><option value="">همه نوع‌ها</option>{QUESTION_TYPES.map((t) => <option key={t} value={t}>{QUESTION_TYPE_LABELS[t]}</option>)}</Select><Select name="status" defaultValue={f.status ?? ""} aria-label="وضعیت"><option value="">همه وضعیت‌ها</option><option value="active">فعال</option><option value="draft">پیش‌نویس هوش مصنوعی</option><option value="disabled">غیرفعال</option></Select><Button type="submit" variant="outline">نمایش</Button></form></Card>
      {r.rows.length ? <div className="space-y-3">{r.rows.map((x) => <QuestionRow key={x.id} q={{ id: x.id, topicId: x.topicId, topic: x.topic, subject: x.subject, status: x.status, origin: x.origin, answerText: x.answerText, question: { type: x.type, difficulty: x.difficulty, content: x.content, expected: x.expected, rubric: x.rubric, hint: x.hint, explanation: x.explanation } }} topics={topics} />)}</div> : <Card><Empty title="سؤالی پیدا نشد" /></Card>}
      <Pager page={r.page} pages={r.pages} query={{ search: f.search, subjectId: f.subjectId, type: f.type, status: f.status, topicId: f.topicId }} /></>
  );
}
