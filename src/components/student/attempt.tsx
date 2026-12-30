"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AnswerInput, GuidedQuestion, QuestionHead, ResultBox } from "@/components/learn/question";
import { Alert, Bar, Button, Card, Confirm, PageTitle } from "@/components/ui";
import { LEVEL_LABELS } from "@/domain/mastery";
import { ApiError, call } from "@/lib/client";
import { cn, fa } from "@/lib/utils";
import type { AttemptView } from "@/server/services/assessments";
import { StartButton } from "./start-button";

export function AttemptRunner({ initial }: { initial: AttemptView }) {
  const [a, setA] = useState(initial);
  const reload = async () => { const n = await call<AttemptView>(`/assessments/${a.id}`); setA(n); window.scrollTo({ top: 0 }); return n; };
  return <div data-tone={a.subject.color}><PageTitle title={a.title} note={a.subject.name} />{a.status !== "in_progress" ? <Result a={a} /> : a.kind === "placement" ? <Placement key={a.items[0]?.question.id} a={a} reload={reload} /> : a.guided ? <Practice a={a} reload={reload} /> : <Exam a={a} onDone={(n) => { setA(n); window.scrollTo({ top: 0 }); }} />}</div>;
}

function Placement({ a, reload }: { a: AttemptView; reload: () => Promise<unknown> }) {
  const item = a.items[0], [value, setValue] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  if (!item) return null;
  const send = async (answer: string) => { setBusy(true); setError(""); try { await call("/assessments/answer", { body: { attemptId: a.id, questionId: item.question.id, answer } }); await reload(); } catch (e) { setError((e as ApiError).message); setBusy(false); } };
  return (
    <Card className="space-y-5"><p className="text-soft">این آزمون نمره ندارد. فقط مشخص می‌کند از کجا شروع کنیم. اگر چند سؤال پشت سر هم سخت شد، خودش تمام می‌شود.</p><Bar value={(a.answeredCount / a.totalQuestions) * 100} label="پیشروی آزمون" />
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (value.trim()) void send(value); else setError("پاسخت را وارد کن یا «بلد نیستم» را بزن."); }}><QuestionHead question={item.question} index={a.answeredCount + 1} /><AnswerInput question={item.question} value={value} onChange={setValue} disabled={busy} />{error ? <p role="alert" className="text-bad">{error}</p> : null}<div className="flex gap-2"><Button type="submit" variant="tone" busy={busy}>بعدی</Button><Button variant="outline" disabled={busy} onClick={() => void send("بلد نیستم")}>بلد نیستم</Button></div></form></Card>
  );
}

function Practice({ a, reload }: { a: AttemptView; reload: () => Promise<unknown> }) {
  const finished = (i: number) => { const r = a.items[i].result; return !!r && !r.canRetry; };
  const [at, setAt] = useState(() => Math.max(0, a.items.findIndex((_, i) => !finished(i)))), [closed, setClosed] = useState<Set<number>>(() => new Set(a.items.flatMap((_, i) => (finished(i) ? [i] : [])))), [allDone, setAllDone] = useState(false);
  const item = a.items[at], done = closed.has(at), next = a.items.findIndex((_, i) => !closed.has(i));
  return (
    <Card className="space-y-5"><Bar value={(closed.size / a.items.length) * 100} label="پیشروی تمرین" />
      <GuidedQuestion key={item.question.id} attemptId={a.id} question={item.question} initial={item.result} index={at + 1} total={a.items.length} onResult={(r, d) => { if (!r.canRetry) setClosed((s) => new Set(s).add(at)); if (d) setAllDone(true); }} />
      {done ? <div className="border-t border-line pt-4">{allDone || next === -1 ? <Button onClick={() => void reload()}>دیدن نتیجه</Button> : <Button onClick={() => setAt(next)}>سؤال بعدی</Button>}</div> : null}</Card>
  );
}

function Exam({ a, onDone }: { a: AttemptView; onDone: (a: AttemptView) => void }) {
  const [answers, setAnswers] = useState<Record<string, string>>(() => Object.fromEntries(a.items.map((i) => [i.question.id, i.draft ?? ""]))), [saved, setSaved] = useState<Record<string, string>>(() => ({ ...answers })), [at, setAt] = useState(0), [error, setError] = useState("");
  const item = a.items[at], id = item.question.id, blank = a.items.filter((i) => !answers[i.question.id]?.trim()).length, timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const save = async (qid: string, v: string) => { if (!v.trim() || saved[qid] === v) return; await call("/assessments/answer", { body: { attemptId: a.id, questionId: qid, answer: v } }); setSaved((s) => ({ ...s, [qid]: v })); setError(""); };
  const change = (v: string) => { setAnswers((s) => ({ ...s, [id]: v })); if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => void save(id, v).catch((e) => setError((e as ApiError).message)), 900); };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const go = (n: number) => { if (timer.current) clearTimeout(timer.current); void save(id, answers[id]).catch((e) => setError((e as ApiError).message)); setAt(n); };
  const submit = async () => { if (timer.current) clearTimeout(timer.current); try { for (const [q, v] of Object.entries(answers)) await save(q, v); onDone(await call<AttemptView>("/assessments/submit", { body: { attemptId: a.id } })); } catch (e) { toast.error((e as ApiError).message); } };
  return (
    <Card className="space-y-5">
      <nav aria-label="سؤال‌ها" className="flex flex-wrap gap-1.5">{a.items.map((i, k) => <button key={i.question.id} type="button" aria-current={k === at ? "step" : undefined} aria-label={`سؤال ${fa(k + 1)}${answers[i.question.id]?.trim() ? "، پاسخ داده شده" : ""}`} onClick={() => go(k)} className={cn("size-10 rounded-lg border font-semibold", answers[i.question.id]?.trim() ? "border-tone bg-tone-soft text-tone-ink" : "border-line", k === at && "outline-2 outline-offset-1 outline-tone")}>{fa(k + 1)}</button>)}</nav>
      <QuestionHead question={item.question} index={at + 1} total={a.items.length} /><AnswerInput key={id} question={item.question} value={answers[id]} onChange={change} />
      {error ? <Alert tone="bad" title="این پاسخ ذخیره نشد">{error}</Alert> : <p className="text-sm text-soft" role="status">{answers[id]?.trim() ? (saved[id] === answers[id] ? "ذخیره شد" : "در حال ذخیره…") : "پاسخ‌ها خودشان ذخیره می‌شوند."}</p>}
      <div className="flex flex-wrap gap-2 border-t border-line pt-4"><Button variant="outline" disabled={at === 0} onClick={() => go(at - 1)}>قبلی</Button>{at < a.items.length - 1 ? <Button variant="tone" onClick={() => go(at + 1)}>بعدی</Button> : null}
        <span className="ms-auto"><Confirm danger={false} title="آزمون را تمام می‌کنی؟" action="تمام می‌کنم" onConfirm={submit} trigger={<Button variant={at === a.items.length - 1 ? "primary" : "outline"}>پایان آزمون</Button>}>{blank ? `${fa(blank)} سؤال بی‌پاسخ مانده است و نمره‌ای نمی‌گیرد.` : "به همه سؤال‌ها پاسخ داده‌ای."} بعد از پایان نمی‌توانی پاسخ‌ها را عوض کنی.</Confirm></span></div>
    </Card>
  );
}

function Result({ a }: { a: AttemptView }) {
  if (a.kind === "placement") return (
    <Card className="space-y-3 text-center"><h2 className="text-xl">سطح تو در {a.subject.name}: {LEVEL_LABELS[a.placement?.level ?? "unknown"]}</h2><p>{a.placement?.start ? <>از مبحث «{a.placement.start}» شروع می‌کنیم.</> : null}</p><div className="flex flex-wrap justify-center gap-2 pt-2"><Button asChild variant="tone"><Link href={`/class/${a.subject.code}`}>شروع کلاس</Link></Button><Button asChild variant="outline"><Link href="/dashboard">خانه</Link></Button></div></Card>
  );
  return (
    <div className="space-y-4">
      <Card className="space-y-4"><div className="flex flex-wrap items-center gap-x-8 gap-y-2"><p className="text-4xl font-extrabold">{fa(a.percent)}٪</p><p>نمره {fa(a.score, 2)} از {fa(a.totalScore, 2)}</p></div>
        {a.status === "pending_review" ? <Alert>چند پاسخ تشریحی منتظر تصحیح است. نمره بعد از آن کامل می‌شود.</Alert> : null}
        {a.report?.byTopic.length ? <ul className="space-y-2">{a.report.byTopic.map((t) => <li key={t.topicId}><div className="flex justify-between text-sm"><span>{t.title}</span><b>{fa(t.percent)}٪</b></div><Bar value={t.percent} label={t.title} /></li>)}</ul> : null}
        <div className="flex flex-wrap gap-2">{a.report?.byTopic.filter((t) => t.percent < 70).slice(0, 2).map((t) => <StartButton key={t.topicId} size="sm" variant="tone" body={{ subject: a.subject.code, kind: "practice", topicId: t.topicId }}>تمرین بیشتر: {t.title}</StartButton>)}<Button asChild size="sm" variant="outline"><Link href={`/class/${a.subject.code}?mode=fix`}>رفع اشکال با معلم</Link></Button><Button asChild size="sm" variant="outline"><Link href="/exams">تمرین و آزمون</Link></Button></div></Card>
      {a.items.map((i, k) => <Card key={i.question.id} className="space-y-3"><QuestionHead question={i.question} index={k + 1} />{i.result ? <ResultBox result={i.result} question={i.question} /> : null}</Card>)}
    </div>
  );
}
