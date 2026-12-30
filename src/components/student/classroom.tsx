"use client";
import * as React from "react";
import Link from "next/link";
import { ArrowRight, BookMarked, FileText, History, ImagePlus, Minus, Paperclip, Plus, RotateCw, SendHorizontal, Square, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Avatar } from "@/components/learn/avatar";
import { Tile } from "@/components/learn/mosaic";
import { GuidedQuestion } from "@/components/learn/question";
import { RichText } from "@/components/learn/rich-text";
import { Speak } from "@/components/learn/speak";
import { Alert, Button, Confirm, Dialog, Select, Skeleton } from "@/components/ui";
import { formatDateTime } from "@/domain/calendar";
import { MODES, MODE_KEYS, type Mode } from "@/domain/capabilities";
import { ApiError, call, streamCall } from "@/lib/client";
import { shrinkImage } from "@/lib/image";
import { cn, fa } from "@/lib/utils";
import type { Grounding } from "@/server/db/schema";
import type { ChatEvent } from "@/server/ai/orchestrator";
import type { AttemptView } from "@/server/services/assessments";
import type { ConversationView, SubjectMap } from "@/server/services/student-home";
import { StartButton } from "./start-button";

type Msg = ConversationView["messages"][number] & { streaming?: boolean };
type Attachment = { id: string; name: string; mime: string };
type Props = {
  subject: { code: string; name: string; color: string; contentLang: string }; teacher: { name: string; avatar: string }; problem: string | null; chapters: SubjectMap;
  conversations: { id: string; title: string; updatedAt: string }[]; initial: ConversationView | null; startTopicId: string | null; startMode: Mode; placementDone: boolean;
};
const SIZES = [1, 1.12, 1.26, 1.42];
const now = () => new Date().toISOString();

export function Classroom(p: Props) {
  const { subject, teacher } = p;
  const [messages, setMessages] = React.useState<Msg[]>(p.initial?.messages ?? []), [exercises, setExercises] = React.useState<Record<string, AttemptView>>(() => Object.fromEntries((p.initial?.exercises ?? []).map((e) => [e.id, e])));
  const [media, setMedia] = React.useState(p.initial?.media ?? []), [cid, setCidState] = React.useState(p.initial?.id ?? null), [mode, setMode] = React.useState<Mode>(p.startMode), [topicId, setTopicId] = React.useState(p.startTopicId);
  const [text, setText] = React.useState(""), [files, setFiles] = React.useState<Attachment[]>([]), [uploading, setUploading] = React.useState(false), [busy, setBusy] = React.useState(false), [queue, setQueue] = React.useState(0), [error, setError] = React.useState<{ code: string; message: string; retry?: () => void } | null>(null), [size, setSize] = React.useState(0), [ended, setEnded] = React.useState(false), [history, setHistory] = React.useState(false);
  const abort = React.useRef<AbortController | null>(null), end = React.useRef<HTMLDivElement>(null), box = React.useRef<HTMLTextAreaElement>(null), stick = React.useRef(true);
  // A "try again" button may belong to an older render, so the current conversation is also kept in a ref.
  const cidRef = React.useRef(cid), setCid = (v: string | null) => { cidRef.current = v; setCidState(v); };
  const topic = p.chapters.flatMap((c) => c.topics).find((t) => t.id === topicId);

  React.useEffect(() => { const s = Number(localStorage.getItem("hs-text-size")); if (s > 0 && s < SIZES.length) queueMicrotask(() => setSize(s)); return () => abort.current?.abort(); }, []);
  React.useEffect(() => {
    const on = () => { stick.current = window.innerHeight + window.scrollY > document.documentElement.scrollHeight - 160; };
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  React.useEffect(() => { if (stick.current) end.current?.scrollIntoView({ block: "end" }); }, [messages, busy, ended]);
  const zoom = (d: number) => setSize((s) => { const n = Math.max(0, Math.min(SIZES.length - 1, s + d)); localStorage.setItem("hs-text-size", String(n)); return n; });

  const loadExercise = async (id: string) => { try { const a = await call<AttemptView>(`/assessments/${id}`); setExercises((e) => ({ ...e, [id]: a })); } catch { /* the card then offers to load it again */ } };
  const patchLast = (f: (m: Msg) => Msg) => setMessages((ms) => ms.map((m, i) => (i === ms.length - 1 ? f(m) : m)));

  /** Runs one streamed answer and keeps the screen equal to what the server has stored. */
  async function stream(path: string, body: Record<string, unknown>, retry: () => void) {
    abort.current = new AbortController();
    setBusy(true); setError(null); setQueue(0); setEnded(false); stick.current = true;
    setMessages((ms) => [...ms, { id: "live", role: "teacher", content: "", metadata: {} as Msg["metadata"], createdAt: now(), attachments: [], streaming: true }]);
    let conversation: string | null = null;
    try {
      await streamCall<ChatEvent>(path, body, (e) => {
        if (e.type === "meta") {
          conversation = e.conversationId; setCid(e.conversationId);
          if (e.topic) setTopicId(e.topic.id);
          window.history.replaceState(null, "", `/class/${subject.code}?c=${e.conversationId}`);
        } else if (e.type === "waiting") setQueue(e.position);
        else if (e.type === "delta") { setQueue(0); patchLast((m) => ({ ...m, content: m.content + e.text })); }
        else if (e.type === "exercise") { void loadExercise(e.attemptId); patchLast((m) => ({ ...m, content: `${m.content}\n\n[[exercise:${e.attemptId}]]\n\n` })); }
        else if (e.type === "done") patchLast((m) => ({ ...m, id: e.messageId, metadata: e.metadata as Msg["metadata"], streaming: false }));
        else setError({ code: e.code, message: e.message, retry: /limit|quota|agent_/.test(e.code) ? undefined : retry });
      }, abort.current.signal);
    } catch (e) { const x = e as ApiError; setError({ code: x.code, message: x.message, retry: /limit|quota|agent_|duplicate/.test(x.code) ? undefined : retry }); }
    finally {
      setMessages((ms) => ms.filter((m) => !(m.streaming && !m.content)).map((m) => (m.streaming ? { ...m, streaming: false } : m)));
      setBusy(false); setQueue(0); abort.current = null;
      // Images are referred to by id in the text; their addresses come with the stored conversation.
      if (conversation) void call<ConversationView>(`/ai/conversations/${conversation}`).then((v) => setMedia(v.media)).catch(() => {});
    }
  }
  async function send(message: string, attached: Attachment[] = files, clientMessageId: string = crypto.randomUUID()) {
    if (busy || (!message.trim() && !attached.length)) return;
    if (!cidRef.current && !topicId && !message.trim()) return;
    setMessages((ms) => [...ms, { id: clientMessageId, role: "student", content: message, metadata: {} as Msg["metadata"], createdAt: now(), attachments: attached }]);
    setText(""); setFiles([]);
    await stream("/ai/chat", { subject: subject.code, conversationId: cidRef.current ?? undefined, mode, topicId: topicId ?? undefined, text: message, fileIds: attached.map((f) => f.id), clientMessageId }, () => void send(message, attached, clientMessageId));
  }
  async function open() {
    setMessages([]); setCid(null); setExercises({});
    await stream("/ai/continue-lesson", { subject: subject.code, mode, topicId: topicId ?? undefined }, () => void open());
  }
  async function attach(list: FileList | null) {
    if (!list?.length) return;
    setUploading(true);
    try {
      for (const f of [...list].slice(0, 3 - files.length)) {
        const small = await shrinkImage(f);
        if (small.size > 4_000_000) { toast.error("فایل باید کمتر از ۴ مگابایت باشد."); continue; }
        const form = new FormData(); form.set("file", small);
        const r = await call<Attachment>("/ai/files", { form });
        setFiles((x) => [...x, r]);
      }
    } catch (e) { toast.error((e as ApiError).message); } finally { setUploading(false); }
  }
  /** The teacher hears how an exercise went, so the next step fits. */
  const afterExercise = (id: string, status: string) => { void loadExercise(id); if (!busy) setFollow({ id, status }); };
  const [follow, setFollow] = React.useState<{ id: string; status: string } | null>(null);
  const finish = async () => { if (!cid) return; try { await call(`/ai/conversations/${cid}/finish`, { method: "POST" }); setEnded(true); stick.current = true; } catch (e) { toast.error((e as ApiError).message); } };
  const studentSpoke = messages.some((m) => m.role === "student");

  return (
    <div data-tone={subject.color} className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 border-b border-line bg-white">
        <div className="mx-auto flex max-w-3xl items-center gap-2 px-2 py-2 sm:px-4">
          <Button asChild variant="ghost" size="icon"><Link href="/dashboard" aria-label="بازگشت به خانه"><ArrowRight /></Link></Button>
          <Avatar kind={teacher.avatar} className="size-11" />
          <div className="min-w-0 flex-1"><h1 className="truncate text-[1.05rem] leading-6">{teacher.name}</h1><p className="truncate text-sm leading-5 text-soft">{topic ? topic.title : subject.name}</p></div>
          <div className="flex items-center" role="group" aria-label="اندازه متن"><Button variant="ghost" size="icon" className="w-9" aria-label="متن کوچک‌تر" disabled={size === 0} onClick={() => zoom(-1)}><Minus /></Button><Button variant="ghost" size="icon" className="w-9" aria-label="متن بزرگ‌تر" disabled={size === SIZES.length - 1} onClick={() => zoom(1)}><Plus /></Button></div>
          <Button variant="ghost" size="icon" aria-label="کلاس‌های قبلی" onClick={() => setHistory(true)}><History /></Button>
        </div>
        <div className="mx-auto flex max-w-3xl gap-2 px-3 pb-2 sm:px-4">
          <Select aria-label="حالت آموزش" value={mode} onChange={(e) => setMode(e.target.value as Mode)} className="min-h-10 min-w-0 flex-1 text-sm">{MODE_KEYS.map((m) => <option key={m} value={m}>{MODES[m].label}</option>)}</Select>
          <Select aria-label="مبحث" value={topicId ?? ""} onChange={(e) => setTopicId(e.target.value)} className="min-h-10 min-w-0 flex-[1.4] text-sm">{p.chapters.map((c) => <optgroup key={c.id} label={c.fromBook && c.number ? `${fa(c.number)}. ${c.title}` : c.title}>{c.topics.map((t) => <option key={t.id} value={t.id}>{t.title}{t.pageStart ? ` (صفحه ${fa(t.pageStart)})` : ""}</option>)}</optgroup>)}</Select>
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-3xl flex-1 px-3 py-5 sm:px-4" style={{ fontSize: `${SIZES[size]}rem` }}>
        {p.problem ? <Alert tone="warn" title="کلاس الان باز نیست" action={<Button asChild size="sm" variant="outline"><Link href={`/exams?subject=${subject.code}`}>تمرین و آزمون</Link></Button>}>{p.problem}</Alert> : null}
        {!messages.length && !busy && !p.problem ? (
          <section className="mx-auto max-w-md py-6 text-center"><Avatar kind={teacher.avatar} className="mx-auto size-28" /><h2 className="mt-3 text-xl">{topic ? topic.title : subject.name}</h2><p className="mt-1 text-soft">{MODES[mode].hint}</p>
            {p.placementDone ? null : <p className="mt-3 rounded-xl bg-warn-soft p-3 text-sm text-warn">اگر اول آزمون تعیین سطح را بدهی، معلم بهتر می‌داند از کجا شروع کند.</p>}
            <div className="mt-5 flex flex-wrap justify-center gap-2"><Button variant="tone" size="lg" onClick={() => void open()}>شروع کلاس</Button>{p.placementDone ? null : <StartButton variant="outline" size="lg" body={{ subject: subject.code, kind: "placement" }}>تعیین سطح</StartButton>}</div><p className="mt-4 text-sm text-soft">یا سؤالت را پایین بنویس.</p></section>
        ) : null}
        <ol className="space-y-5" aria-live="off">
          {messages.map((m) => <li key={m.id}><Message m={m} teacher={teacher} lang={subject.contentLang} exercises={exercises} media={media} queue={queue} onExercise={afterExercise} onLoad={loadExercise} /></li>)}
        </ol>
        <p className="sr-only" role="status">{busy ? "معلم دارد می‌نویسد" : messages.length && messages[messages.length - 1].role === "teacher" ? "پاسخ معلم آمد" : ""}</p>
        {follow && !busy ? <div className="mt-4 flex flex-wrap gap-2"><Button variant="soft" size="sm" onClick={() => { const s = follow.status; setFollow(null); void send(s === "correct" ? "تمرین را درست حل کردم. ادامه بدهیم." : "تمرین را حل کردم ولی کامل درست نبود. کمک کن بفهمم کجا اشتباه کردم."); }}>{follow.status === "correct" ? "ادامه بدهیم" : "کمکم کن بفهمم"}</Button><Button variant="outline" size="sm" onClick={() => { setFollow(null); void send("یک تمرین دیگر بده."); }}>یک تمرین دیگر</Button></div> : null}
        {error ? <Alert className="mt-4" tone={/quota|limit/.test(error.code) ? "warn" : "bad"} action={<div className="flex flex-wrap gap-2">{error.retry ? <Button size="sm" variant="outline" onClick={() => { const r = error.retry!; setError(null); setMessages((ms) => (ms[ms.length - 1]?.role === "student" ? ms.slice(0, -1) : ms)); r(); }}><RotateCw aria-hidden />دوباره امتحان کن</Button> : null}{/quota|limit|agent_/.test(error.code) ? <Button asChild size="sm" variant="outline"><Link href={`/exams?subject=${subject.code}`}>تمرین و آزمون</Link></Button> : null}</div>}>{error.message}</Alert> : null}
        {ended ? <Alert className="mt-4" tone="good" title="کلاس تمام شد" action={<div className="flex flex-wrap gap-2">{topicId ? <StartButton size="sm" variant="tone" body={{ subject: subject.code, kind: "session_quiz", topicId, count: 5 }}>آزمون کوتاه همین درس</StartButton> : null}<Button asChild size="sm" variant="outline"><Link href="/dashboard">خانه</Link></Button></div>}>یک آزمون کوتاه بده تا زمان مرور این مبحث مشخص شود.</Alert> : null}
        <div ref={end} className="h-px" />
      </main>

      <footer className="sticky bottom-0 border-t border-line bg-white pb-[env(safe-area-inset-bottom)]">
        <form className="mx-auto max-w-3xl px-3 py-2.5 sm:px-4" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
          {files.length || uploading ? <ul className="mb-2 flex flex-wrap gap-2">{files.map((f) => <li key={f.id} className="flex items-center gap-2 rounded-lg bg-tone-soft ps-3 text-sm">{f.mime.startsWith("image/") ? <ImagePlus className="size-4" aria-hidden /> : <FileText className="size-4" aria-hidden />}<span className="max-w-40 truncate"><bdi>{f.name}</bdi></span><button type="button" aria-label={`برداشتن ${f.name}`} className="grid size-9 place-items-center" onClick={() => setFiles((x) => x.filter((y) => y.id !== f.id))}><X className="size-4" /></button></li>)}{uploading ? <li><Skeleton className="h-9 w-32" /></li> : null}</ul> : null}
          <div className="flex items-end gap-2">
            <label className={cn("grid size-11 shrink-0 cursor-pointer place-items-center rounded-lg text-soft hover:bg-ink/5 has-focus-visible:outline-3 has-focus-visible:outline-turq/70", (busy || files.length >= 3) && "pointer-events-none opacity-40")}><Paperclip className="size-5" aria-hidden /><span className="sr-only">فرستادن عکس تمرین یا فایل</span><input type="file" className="sr-only" multiple accept="image/png,image/jpeg,image/webp,application/pdf,text/plain" disabled={busy || files.length >= 3} onChange={(e) => { void attach(e.target.files); e.target.value = ""; }} /></label>
            <textarea ref={box} aria-label="پیام به معلم" value={text} disabled={!!p.problem} rows={1} maxLength={4000} placeholder={`به ${teacher.name} بنویس`} onChange={(e) => { setText(e.target.value); e.target.style.height = "auto"; e.target.style.height = `${Math.min(160, e.target.scrollHeight)}px`; }}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(hover: hover)").matches) { e.preventDefault(); void send(text); } }} dir="auto" className="max-h-40 min-h-11 flex-1 resize-none rounded-xl border border-line bg-paper px-3.5 py-2 leading-7" />
            {busy ? <Button variant="outline" size="icon" aria-label="توقف پاسخ" onClick={() => abort.current?.abort()}><Square className="fill-current" /></Button> : <Button type="submit" variant="tone" size="icon" aria-label="فرستادن" disabled={!!p.problem || uploading || (!text.trim() && !files.length)}><SendHorizontal className="-scale-x-100" /></Button>}
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-3 text-[0.8rem] leading-6 text-soft"><span>معلم هوش مصنوعی است و شاید اشتباه کند. نام کامل، نشانی و شماره‌ات را ننویس.</span>{studentSpoke && !busy && !ended ? <button type="button" className="shrink-0 font-semibold text-turq underline underline-offset-4" onClick={() => void finish()}>پایان کلاس</button> : null}</div>
        </form>
      </footer>

      <Dialog open={history} onOpenChange={setHistory} title={`کلاس‌های قبلی ${subject.name}`}>
        <Button variant="tone" className="mb-3 w-full" onClick={() => { setHistory(false); window.location.assign(`/class/${subject.code}?mode=continue`); }}>کلاس تازه</Button>
        {p.conversations.length ? <ul className="divide-y divide-line">{p.conversations.map((c) => <li key={c.id} className="flex items-center gap-2 py-1.5"><Link href={`/class/${subject.code}?c=${c.id}`} aria-current={c.id === cid ? "page" : undefined} className="min-w-0 flex-1 rounded-lg px-2 py-1.5 hover:bg-paper aria-[current]:bg-tone-soft"><span className="block truncate font-semibold">{c.title}</span><span className="text-sm text-soft">{formatDateTime(c.updatedAt)}</span></Link>
          <Confirm title="این گفت‌وگو پاک شود؟" action="پاک کردن" onConfirm={async () => { try { await call(`/ai/conversations/${c.id}`, { method: "DELETE" }); window.location.assign(`/class/${subject.code}`); } catch (e) { toast.error((e as ApiError).message); } }} trigger={<Button variant="ghost" size="icon" aria-label={`پاک کردن ${c.title}`}><Trash2 /></Button>}>متن گفت‌وگو برای همیشه پاک می‌شود. نمره‌ها و پیشرفتت می‌ماند.</Confirm></li>)}</ul> : <p className="text-soft">هنوز کلاسی نداشته‌ای.</p>}
      </Dialog>
    </div>
  );
}

const MARK = /\[\[(exercise|media):([0-9a-f-]{36})\]\]/g;
type Part = { kind: "text" | "exercise" | "media"; value: string };
export function splitContent(content: string): Part[] {
  const out: Part[] = [];
  let at = 0;
  for (const m of content.matchAll(MARK)) { out.push({ kind: "text", value: content.slice(at, m.index) }, { kind: m[1] as "exercise", value: m[2] }); at = m.index + m[0].length; }
  out.push({ kind: "text", value: content.slice(at) });
  return out.filter((p) => p.kind !== "text" || p.value.trim());
}
/** Only the words of the taught language, for reading aloud */
function spoken(content: string, lang: string): string | null {
  if (lang !== "en") return null;
  const s = (content.replace(MARK, " ").match(/[A-Za-z][A-Za-z'’ ,.?!-]{2,}/g) ?? []).map((x) => x.trim()).filter((x) => /[a-z]{2}/.test(x)).join(". ");
  return s.length > 3 ? s.slice(0, 500) : null;
}
const Message = React.memo(function Message({ m, teacher, lang, exercises, media, queue, onExercise, onLoad }: { m: Msg; teacher: { name: string; avatar: string }; lang: string; exercises: Record<string, AttemptView>; media: ConversationView["media"]; queue: number; onExercise: (id: string, status: string) => void; onLoad: (id: string) => Promise<void> }) {
  if (m.role === "student") return (
    <div className="ms-auto w-fit max-w-[88%] rounded-2xl rounded-ee-md bg-tone px-4 py-2.5 text-white"><span className="sr-only">تو: </span>
      {m.attachments.length ? <ul className="mb-1 flex flex-wrap gap-2">{m.attachments.map((a) => <li key={a.id}>{a.mime.startsWith("image/") ? <a href={`/api/files/${a.id}`} target="_blank" rel="noopener"><img src={`/api/files/${a.id}`} alt={a.name} className="max-h-48 rounded-lg" /></a> : <a href={`/api/files/${a.id}`} className="flex items-center gap-1.5 underline"><FileText className="size-4" /><bdi>{a.name}</bdi></a>}</li>)}</ul> : null}
      {m.content ? <p dir="auto" className="break-words whitespace-pre-wrap">{m.content}</p> : null}</div>
  );
  const parts = splitContent(m.content), say = m.streaming ? null : spoken(m.content, lang);
  return (
    <div className="flex gap-2.5"><Avatar kind={teacher.avatar} className="mt-1 hidden size-9 sm:block" />
      <div className="min-w-0 flex-1 space-y-4"><span className="sr-only">{teacher.name}: </span>
        {parts.map((part, i) => part.kind === "text" ? <RichText key={i} text={part.value} /> : part.kind === "media" ? <Picture key={i} item={media.find((x) => x.id === part.value)} /> : <Exercise key={part.value} id={part.value} attempt={exercises[part.value]} onExercise={onExercise} onLoad={onLoad} />)}
        {m.streaming ? <p className="typing flex items-center gap-1.5 text-soft">{queue ? <>معلم‌ها سرشان شلوغ است. نوبت تو: {fa(queue)}</> : <><span className="size-2 rounded-full bg-tone" /><span className="size-2 rounded-full bg-tone" /><span className="size-2 rounded-full bg-tone" /></>}</p> : null}
        {m.metadata.partial && !m.streaming ? <p className="text-sm text-warn">این پاسخ نیمه‌کاره ماند. بنویس «ادامه بده».</p> : null}
        {m.metadata.sources?.length ? <Sources list={m.metadata.sources} /> : null}
        {!m.streaming && m.metadata.grounding && GROUNDING_NOTE[m.metadata.grounding] ? <p className="text-sm text-soft">{GROUNDING_NOTE[m.metadata.grounding]}</p> : null}
        {say ? <Speak text={say} lang="en" label="شنیدن انگلیسی" /> : null}
      </div></div>
  );
});
/** Which approved source a statement came from. The textbook and extra material never look the same. */
function Sources({ list }: { list: NonNullable<Msg["metadata"]["sources"]> }) {
  const books = list.filter((s) => s.official), more = list.filter((s) => !s.official), pages = (s: (typeof list)[number]) => `${fa(s.pageStart)}${s.pageEnd !== s.pageStart ? ` تا ${fa(s.pageEnd)}` : ""}`;
  // Passages of one chapter make one reference with several pages.
  const groups: (typeof books)[] = [];
  for (const s of books) { const g = groups.find((x) => x[0].title === s.title && x[0].chapter === s.chapter); if (g) g.push(s); else groups.push([s]); }
  return (
    <div className="space-y-2 text-sm" aria-label="منبع‌ها" role="group">
      {groups.map((g) => <dl key={`${g[0].title}${g[0].chapter}`} className="rounded-e-lg border-s-3 border-tone bg-tone-soft/50 px-3 py-2"><dt className="flex items-center gap-1.5 font-bold text-tone-ink"><BookMarked className="size-4" aria-hidden />منبع درس</dt><dd>{g[0].title}</dd>{g[0].chapter ? <dd><span className="text-soft">فصل: </span><bdi>{g[0].chapter}</bdi></dd> : null}<dd><span className="text-soft">صفحه: </span>{[...new Set(g.map(pages))].join("، ")}</dd></dl>)}
      {more.length ? <p className="border-s-3 border-line ps-3 text-soft">محتوای تکمیلی، نه کتاب درسی: {more.map((s) => `${s.title}، صفحه ${pages(s)}`).join("؛ ")}</p> : null}
    </div>
  );
}
/** Says so when a reply does not come from the textbook, so that the student never has to guess. */
const GROUNDING_NOTE: Partial<Record<Grounding, string>> = { supplement: "این پاسخ از محتوای تکمیلی است، نه از کتاب درسی.", none: "این بخش در کتاب درسی پیدا نشد. پاسخ از دانش عمومی معلم هوشمند است.", no_book: "کتاب درسی این درس هنوز در سامانه تأیید نشده است. پاسخ از دانش عمومی معلم هوشمند است." };
function Picture({ item }: { item?: { fileId: string; caption: string } }) {
  if (!item) return <Skeleton className="h-40 w-full max-w-md" />;
  return <figure className="max-w-md"><img src={`/api/files/${item.fileId}`} alt={item.caption} className="rounded-xl border border-line" /><figcaption className="mt-1 text-sm text-soft">{item.caption}</figcaption></figure>;
}
function Exercise({ id, attempt, onExercise, onLoad }: { id: string; attempt?: AttemptView; onExercise: (id: string, status: string) => void; onLoad: (id: string) => Promise<void> }) {
  if (!attempt) return <div className="rounded-2xl border-2 border-tone/30 bg-white p-4"><Skeleton className="h-24" /><Button size="sm" variant="ghost" onClick={() => void onLoad(id)}>باز کردن تمرین</Button></div>;
  const item = attempt.items[0];
  return <section aria-label="تمرین" className="rounded-2xl border-2 border-tone/40 bg-white p-4"><p className="mb-3 flex items-center gap-2 text-sm font-bold text-tone-ink"><Tile status={item.result?.status === "correct" ? "mastered" : "learning"} className="size-5" />تمرین معلم<span className="font-normal text-soft">، از کتاب نیست</span></p><GuidedQuestion attemptId={attempt.id} question={item.question} initial={item.result} onResult={(r) => { if (!r.canRetry) onExercise(id, r.status); }} /></section>;
}
