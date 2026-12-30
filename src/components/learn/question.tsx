"use client";
import * as React from "react";
import { CheckCircle2, CircleDashed, Clock3, Lightbulb, RotateCcw, XCircle } from "lucide-react";
import { Badge, Button, Dialog, Field, Input, Textarea } from "@/components/ui";
import type { PublicQuestion } from "@/domain/questions";
import { QUESTION_TYPE_LABELS } from "@/domain/questions";
import { call, ApiError } from "@/lib/client";
import { cn, fa } from "@/lib/utils";
import type { AnswerView } from "@/server/services/assessments";
import { RichText } from "./rich-text";
import { Speak } from "./speak";
import { toast } from "sonner";

const dirOf = (l: PublicQuestion["content"]["answerLang"]) => (l === "en" || l === "math" ? "ltr" : "rtl");

/** The input that fits the question type. `value` is exactly what the grader reads. */
export function AnswerInput({ question: q, value, onChange, disabled }: { question: PublicQuestion; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const lang = q.content.answerLang ?? "fa", name = React.useId();
  if (q.type === "multiple_choice" || (q.content.options && q.type === "reading_comprehension"))
    return <Choices name={name} disabled={disabled} value={value} onChange={onChange} options={q.content.options!.map((o, i) => ({ value: String(i), label: <RichText inline text={o} /> }))} />;
  if (q.type === "true_false") return <Choices name={name} disabled={disabled} value={value} onChange={onChange} options={[{ value: "true", label: "درست" }, { value: "false", label: "نادرست" }]} />;
  if (q.type === "sentence_building") return <Tokens tokens={q.content.tokens!} lang={lang} value={value} onChange={onChange} disabled={disabled} />;
  const long = q.type === "descriptive" || (q.type === "problem_solving" && lang === "fa");
  const common = { value, disabled, dir: dirOf(lang), lang: lang === "math" ? undefined : lang, onChange: (e: { target: { value: string } }) => onChange(e.target.value), maxLength: 4000, autoComplete: "off", autoCapitalize: "off", spellCheck: false };
  return (
    <Field label="پاسخ تو" hint={lang === "math" && !long ? "کسر را مثل 3/4 و عدد منفی را مثل -5 بنویس." : long ? "راه حلت را هم بنویس." : undefined}>
      {long ? <Textarea {...common} rows={5} /> : <Input {...common} className="text-lg" />}
    </Field>
  );
}
function Choices({ options, value, onChange, disabled, name }: { options: { value: string; label: React.ReactNode }[]; value: string; onChange: (v: string) => void; disabled?: boolean; name: string }) {
  return (
    <fieldset disabled={disabled} className="grid gap-2 sm:grid-cols-2"><legend className="sr-only">گزینه‌ها</legend>
      {options.map((o) => (
        <label key={o.value} className={cn("flex min-h-12 items-center gap-3 rounded-xl border-2 border-line bg-white px-3.5 py-2 has-checked:border-tone has-checked:bg-tone-soft has-focus-visible:outline-3 has-focus-visible:outline-turq/70", disabled && "cursor-default")}>
          <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="size-4.5 accent-tone" /><span className="min-w-0">{o.label}</span>
        </label>
      ))}
    </fieldset>
  );
}
/** Tap words to build a sentence. Works by touch, mouse and keyboard without dragging. */
function Tokens({ tokens, lang, value, onChange, disabled }: { tokens: string[]; lang: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const [order, setOrder] = React.useState<number[]>(() => restore(tokens, value));
  const set = (o: number[]) => { setOrder(o); onChange(o.map((i) => tokens[i]).join(" ")); };
  const dir = lang === "en" ? "ltr" : "rtl";
  const chip = "min-h-11 rounded-lg border px-3.5 font-semibold disabled:opacity-60";
  return (
    <div className="space-y-3" lang={lang} dir={dir}>
      <div aria-label="جمله تو" className="flex min-h-15 flex-wrap gap-2 rounded-xl border-2 border-dashed border-line bg-paper p-2">{order.length ? order.map((i) => <button type="button" key={i} disabled={disabled} className={cn(chip, "border-tone bg-tone-soft text-tone-ink")} onClick={() => set(order.filter((x) => x !== i))}>{tokens[i]}</button>) : <span dir="rtl" lang="fa" className="self-center px-2 text-base text-soft">واژه‌ها را به ترتیب انتخاب کن</span>}</div>
      <div aria-label="واژه‌ها" className="flex flex-wrap gap-2">{tokens.map((t, i) => (order.includes(i) ? null : <button type="button" key={i} disabled={disabled} className={cn(chip, "border-line bg-white")} onClick={() => set([...order, i])}>{t}</button>))}</div>
    </div>
  );
}
function restore(tokens: string[], value: string): number[] {
  const out: number[] = [];
  for (const w of value.split(" ").filter(Boolean)) { const i = tokens.findIndex((t, k) => t === w && !out.includes(k)); if (i !== -1) out.push(i); }
  return out;
}

export function QuestionHead({ question: q, index, total }: { question: PublicQuestion; index?: number; total?: number }) {
  const lang = q.content.answerLang;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm text-soft">{index ? <span className="font-bold text-ink">سؤال {fa(index)}{total ? ` از ${fa(total)}` : ""}</span> : null}<Badge>{QUESTION_TYPE_LABELS[q.type]}</Badge><Badge>{["", "ساده", "متوسط", "دشوار"][q.difficulty]}</Badge></div>
      {q.content.passage ? <div className="rounded-xl bg-paper p-4" dir={lang === "en" ? "ltr" : "rtl"} lang={lang === "math" ? undefined : lang}><RichText text={q.content.passage} /></div> : null}
      {q.content.audioText ? <Speak text={q.content.audioText} lang={lang === "ar" ? "ar" : "en"} label="پخش صدا" showWhenMissing /> : null}
      <RichText text={q.content.stem} className="text-lg font-semibold" />
    </div>
  );
}

const LOOK = {
  correct: { icon: CheckCircle2, text: "درست بود", box: "bg-good-soft text-good" }, partial: { icon: CircleDashed, text: "بخشی از پاسخ درست است", box: "bg-warn-soft text-warn" },
  wrong: { icon: XCircle, text: "هنوز درست نیست", box: "bg-bad-soft text-bad" }, pending: { icon: Clock3, text: "در انتظار تصحیح", box: "bg-tone-soft text-tone-ink" },
};
/** Result with the reason, the points of every criterion, and a way to ask a person to look again. */
export function ResultBox({ result: r, question: q }: { result: AnswerView; question: PublicQuestion }) {
  const L = LOOK[r.status], shown = q.content.options && /^\d$/.test(r.answer) ? q.content.options[Number(r.answer)] : r.answer === "true" ? "درست" : r.answer === "false" ? "نادرست" : r.answer;
  return (
    <div className={cn("space-y-2 rounded-xl p-3.5", L.box)} role="status">
      <p className="flex items-center gap-2 font-bold"><L.icon className="settle size-5.5" aria-hidden />{L.text}{r.score !== null && !r.canRetry ? <span className="ms-auto text-sm">نمره {fa(r.score, 2)} از {fa(r.maxScore, 2)}</span> : null}</p>
      <div className="space-y-2 text-ink">
        {shown ? <p><span className="text-soft">پاسخ تو: </span><RichText inline text={shown} /></p> : null}
        {r.feedback ? <RichText text={r.feedback} /> : null}
        {r.hint ? <p className="flex gap-2"><Lightbulb className="mt-1.5 size-4.5 shrink-0 text-warn" aria-label="راهنمایی" /><RichText inline text={r.hint} /></p> : null}
        {r.criteria?.length ? <ul className="space-y-1 rounded-lg bg-white/70 p-3 text-[0.94rem]">{r.criteria.map((c, i) => <li key={i}><b>{c.title}</b>: {fa(c.earned, 2)} از {fa(c.max, 2)}{c.reason ? `، ${c.reason}` : ""}</li>)}</ul> : null}
        {r.correctAnswer && r.status !== "correct" ? <p><span className="text-soft">پاسخ درست: </span><b><RichText inline text={r.correctAnswer} /></b></p> : null}
        {r.explanation ? <RichText text={r.explanation} /> : null}
        {r.status !== "correct" && r.status !== "pending" && !r.canRetry ? <Objection answerId={r.answerId} already={!!r.objection} /> : null}
      </div>
    </div>
  );
}
function Objection({ answerId, already }: { answerId: string; already: boolean }) {
  const [sent, setSent] = React.useState(already), [open, setOpen] = React.useState(false), [reason, setReason] = React.useState(""), [error, setError] = React.useState(""), [busy, setBusy] = React.useState(false);
  if (sent) return <p className="text-sm text-soft">درخواست بازبینی فرستاده شد. یک نفر از مدرسه نگاه می‌کند.</p>;
  return (
    <Dialog open={open} onOpenChange={setOpen} title="درخواست بازبینی نمره" trigger={<Button variant="link" size="sm">فکر می‌کنم پاسخم درست است</Button>}>
      <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setError(""); try { await call("/assessments/objection", { body: { answerId, reason } }); setSent(true); setOpen(false); toast.success("درخواست بازبینی فرستاده شد."); } catch (x) { setError((x as ApiError).message); } finally { setBusy(false); } }}>
        <Field label="چرا فکر می‌کنی درست است؟" error={error}><Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></Field><Button type="submit" busy={busy}>فرستادن</Button>
      </form>
    </Dialog>
  );
}

/** One question with immediate feedback and a second try. Used in practice and inside a class. */
export function GuidedQuestion({ attemptId, question, initial, index, total, onResult }: { attemptId: string; question: PublicQuestion; initial: AnswerView | null; index?: number; total?: number; onResult?: (r: AnswerView, done: boolean) => void }) {
  const [value, setValue] = React.useState(initial?.canRetry ? initial.answer : ""), [result, setResult] = React.useState(initial), [retrying, setRetrying] = React.useState(false), [busy, setBusy] = React.useState(false), [error, setError] = React.useState("");
  const open = !result || retrying;
  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!value.trim()) { setError("پاسخت را بنویس یا یک گزینه را انتخاب کن."); return; }
    setBusy(true); setError("");
    try {
      const r = await call<{ result: AnswerView; done: boolean }>("/assessments/answer", { body: { attemptId, questionId: question.id, answer: value } });
      setResult(r.result); setRetrying(false); onResult?.(r.result, r.done);
    } catch (x) { setError((x as ApiError).message); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={send} className="space-y-4">
      <QuestionHead question={question} index={index} total={total} />
      {result ? <ResultBox result={result} question={question} /> : null}
      {open ? <AnswerInput question={question} value={value} onChange={setValue} disabled={busy} /> : null}
      {error ? <p role="alert" className="text-bad">{error}</p> : null}
      {/* The keys matter: without them React turns the clicked "try again" button into the submit button, which sends the old answer at once. */}
      {open ? <Button key="send" type="submit" variant="tone" busy={busy}>{retrying ? "بررسی دوباره" : "بررسی پاسخ"}</Button> : result?.canRetry ? <Button key="retry" variant="tone" onClick={() => setRetrying(true)}><RotateCcw aria-hidden />دوباره امتحان می‌کنم</Button> : null}
    </form>
  );
}
