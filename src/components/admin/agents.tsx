"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { FlaskConical, Plus, RotateCcw, Trash2, UploadCloud } from "lucide-react";
import { toast } from "sonner";
import { BarChart } from "@/components/chart";
import { Avatar } from "@/components/learn/avatar";
import { RichText } from "@/components/learn/rich-text";
import { Alert, Badge, Button, Card, CardHead, Checkbox, Confirm, Empty, Field, Input, PageTitle, Select, Switch, TabList, TabPanel, Table, Tabs, Textarea } from "@/components/ui";
import { formatDateTime } from "@/domain/calendar";
import { ALL_CAPABILITIES, CAPABILITIES, MODES, MODE_KEYS, type Mode } from "@/domain/capabilities";
import { diffLines } from "@/domain/diff";
import { ApiError, call } from "@/lib/client";
import { cn, fa } from "@/lib/utils";
import type { AgentDetail, listTestRuns } from "@/server/services/agents-admin";
import { ActButton, FormDialog, useAct } from "./kit";

type Run = Awaited<ReturnType<typeof listTestRuns>>[number];
type Sub = { id: string; name: string };
const LOOKS = { avatar: [{ value: "speech", label: "گفت‌وگو" }, { value: "book", label: "کتاب" }, { value: "math", label: "ریاضی" }, { value: "spark", label: "ستاره" }], color: [{ value: "blue", label: "آبی" }, { value: "teal", label: "فیروزه‌ای" }, { value: "violet", label: "بنفش" }, { value: "amber", label: "کهربایی" }] };
export function NewAgent({ subjects }: { subjects: Sub[] }) {
  const router = useRouter();
  return <FormDialog wide title="معلم تازه" description="بعد از ساختن می‌توانید مدل، منبع‌ها و سقف مصرف را تنظیم و در Sandbox آزمایش کنید." fields={[{ name: "name", label: "نام معلم" }, { name: "slug", label: "شناسه", ltr: true, hint: "مثل science_teacher" }, { name: "subjectId", label: "درس", type: "select", options: subjects.map((s) => ({ value: s.id, label: s.name })), hint: "اگر درس معلم دارد، معلم تازه ذخیره می‌ماند تا او را مسئول کنید." }, { name: "avatar", label: "آواتار", type: "select", options: LOOKS.avatar }, { name: "color", label: "رنگ", type: "select", options: LOOKS.color }, { name: "description", label: "توضیح کوتاه", optional: true }, { name: "systemPrompt", label: "پرامپت", type: "textarea" }, { name: "learningRules", label: "قواعد آموزشی", type: "lines", hint: "هر خط یک قاعده", optional: true }]} initial={{ avatar: "spark", color: "amber" }}
    submit={async ({ systemPrompt, learningRules, ...v }) => { const r = await call<{ id: string }>("/admin/agents", { body: { ...v, prompt: { systemPrompt, learningRules } } }); router.push(`/admin/ai-teachers/${r.id}`); }} action="ساختن معلم" done="معلم ساخته شد." trigger={<Button><Plus aria-hidden />معلم تازه</Button>} />;
}
export function AgentActions({ agent }: { agent: { id: string; name: string; status: "active" | "disabled" } }) {
  const router = useRouter(), base = `/admin/agents/${agent.id}`;
  return <><ActButton size="sm" variant="outline" method="PATCH" path={base} body={{ status: agent.status === "active" ? "disabled" : "active" }} done={agent.status === "active" ? "معلم غیرفعال شد." : "معلم فعال شد."}>{agent.status === "active" ? "غیرفعال کردن" : "فعال کردن"}</ActButton><Confirm title={`حذف ${agent.name}`} action="حذف" onConfirm={async () => { try { await call(base, { method: "DELETE" }); toast.success("معلم حذف شد."); router.push("/admin/ai-teachers"); router.refresh(); } catch (e) { toast.error((e as ApiError).message); } }} trigger={<Button size="sm" variant="ghost" className="text-bad"><Trash2 aria-hidden />حذف</Button>}>معلم از فهرست و از دسترس دانش‌آموزان خارج می‌شود. گفت‌وگوها و گزارش‌های قبلی او می‌ماند.</Confirm></>;
}

export function AgentWorkbench({ d, subjects, sources, runs, fixedRules }: { d: AgentDetail; subjects: Sub[]; sources: { id: string; title: string; approved: boolean }[]; runs: Run[]; fixedRules: string }) {
  const a = d.agent, live = d.versions.find((v) => v.status === "published");
  return (
    <div data-tone={a.color}><PageTitle title={a.name} note={<code dir="ltr">{a.slug}</code>} action={<div className="flex items-center gap-2"><Avatar kind={a.avatar} className="size-14" /><AgentActions agent={{ id: a.id, name: a.name, status: a.status }} /></div>} />
      {d.problem === "not_configured" ? <Alert tone="warn" className="mb-4" title="هوش مصنوعی تنظیم نشده است">شناسه حساب و توکن Cloudflare را در متغیرهای محیطی سرور بگذارید. راهنما: فایل docs/deployment.md</Alert> : null}
      <Tabs defaultValue="prompt"><TabList label="بخش‌های معلم" items={[{ value: "prompt", label: "پرامپت" }, { value: "config", label: "مدل و تنظیمات" }, { value: "sandbox", label: "Sandbox" }, { value: "usage", label: "مصرف و خطاها" }, { value: "identity", label: "مشخصات" }]} />
        <TabPanel value="prompt"><PromptTab key={live?.id ?? "none"} d={d} fixedRules={fixedRules} /></TabPanel>
        <TabPanel value="config"><ConfigTab d={d} sources={sources} /></TabPanel>
        <TabPanel value="sandbox"><Sandbox d={d} initial={runs} /></TabPanel>
        <TabPanel value="usage" className="space-y-4"><Card><CardHead title="درخواست در روز" note="۱۴ روز گذشته، روز به وقت جهانی" />{d.stats.length ? <><BarChart label="تعداد درخواست در روز" unit="درخواست" data={d.stats.map((s) => ({ day: s.day, value: s.requests }))} /><p className="mt-2 text-soft">توکن ورودی {fa(d.stats.reduce((x, s) => x + s.input, 0))}، خروجی {fa(d.stats.reduce((x, s) => x + s.output, 0))}، نورون {fa(d.stats.reduce((x, s) => x + s.neurons, 0))}</p></> : <Empty title="هنوز درخواستی ثبت نشده است" />}</Card>
          <Card><CardHead title="خطاهای اخیر" />{d.errors.length ? <Table><thead><tr><th>زمان</th><th>کد</th><th>مدل</th><th>پیام ارائه‌دهنده</th></tr></thead><tbody>{d.errors.map((e) => <tr key={e.id}><td className="whitespace-nowrap">{formatDateTime(e.createdAt)}</td><td><code dir="ltr">{e.code}</code></td><td className="break-all"><bdi dir="ltr">{e.model}</bdi></td><td className="max-w-80 break-words"><bdi dir="ltr">{e.message}</bdi></td></tr>)}</tbody></Table> : <Empty title="خطایی ثبت نشده است" />}</Card></TabPanel>
        <TabPanel value="identity"><Identity d={d} subjects={subjects} /></TabPanel>
      </Tabs></div>
  );
}

function PromptTab({ d, fixedRules }: { d: AgentDetail; fixedRules: string }) {
  const { act, busy } = useAct(), live = d.versions.find((v) => v.status === "published"), base = `/admin/agents/${d.agent.id}/prompts`;
  const [text, setText] = React.useState(live?.systemPrompt ?? ""), [rules, setRules] = React.useState((live?.learningRules ?? []).join("\n")), [note, setNote] = React.useState(""), [compare, setCompare] = React.useState<string | null>(null);
  const dirty = text !== (live?.systemPrompt ?? "") || rules !== (live?.learningRules ?? []).join("\n");
  const save = async (publish: boolean) => { if (await act(() => call(base, { body: { systemPrompt: text, learningRules: rules.split("\n").map((r) => r.trim()).filter(Boolean), changeNote: note, publish } }), publish ? "نسخه تازه منتشر شد." : "نسخه پیش‌نویس ساخته شد.")) setNote(""); };
  const chosen = d.versions.find((v) => v.id === compare);
  return (
    <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
      <Card className="space-y-4"><CardHead title="ویرایش پرامپت" note={live ? `نسخه منتشرشده: ${fa(live.version)}` : "هنوز نسخه‌ای منتشر نشده است"} />
        <Field label="پرامپت سیستم" hint={`${fa(text.length)} نویسه از ۸٬۰۰۰. هر پیام دانش‌آموز آن را دوباره می‌فرستد؛ کوتاه‌تر یعنی کلاس بیشتر در روز.`}><Textarea dir="auto" className="min-h-80" value={text} onChange={(e) => setText(e.target.value)} maxLength={8000} /></Field>
        <Field label="قواعد آموزشی" hint="هر خط یک قاعده"><Textarea dir="auto" className="min-h-36" value={rules} onChange={(e) => setRules(e.target.value)} /></Field>
        <Field label="چه چیزی عوض شد؟"><Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} /></Field>
        <div className="flex flex-wrap gap-2"><Button busy={busy} disabled={!dirty} onClick={() => void save(true)}><UploadCloud aria-hidden />ذخیره و انتشار</Button><Button variant="outline" busy={busy} disabled={!dirty} onClick={() => void save(false)}>ذخیره پیش‌نویس</Button></div>
        <details><summary className="cursor-pointer font-semibold">قواعد ثابت ایمنی و آموزش</summary><p className="my-2 text-soft">این بخش پیش از پرامپت بالا به همه معلم‌ها داده می‌شود. عمداً از اینجا قابل ویرایش نیست تا ایمنی دانش‌آموز با یک تغییر اشتباه از بین نرود.</p><pre dir="ltr" className="max-h-72 overflow-auto rounded-lg bg-paper p-3 text-xs leading-5 whitespace-pre-wrap">{fixedRules}</pre></details></Card>
      <Card><CardHead title="تاریخچه نسخه‌ها" note="هیچ نسخه‌ای بازنویسی نمی‌شود." /><ol className="divide-y divide-line">{d.versions.map((v) => (
        <li key={v.id} className="space-y-1.5 py-3"><p className="flex flex-wrap items-center gap-2"><b>نسخه {fa(v.version)}</b><Badge tone={v.status === "published" ? "good" : v.status === "draft" ? "warn" : "neutral"}>{v.status === "published" ? "منتشر شده" : v.status === "draft" ? "پیش‌نویس" : "بایگانی"}</Badge><span className="text-sm text-soft">{formatDateTime(v.createdAt)}</span></p>{v.changeNote ? <p className="text-sm">{v.changeNote}</p> : null}
          <div className="flex flex-wrap gap-1">{v.id !== live?.id ? <Button size="sm" variant="ghost" onClick={() => setCompare(compare === v.id ? null : v.id)}>{compare === v.id ? "بستن" : "تفاوت با نسخه فعلی"}</Button> : null}{v.status === "draft" ? <ActButton size="sm" variant="soft" path={`${base}/${v.id}`} body={{ action: "publish" }} done="منتشر شد.">انتشار</ActButton> : v.status === "archived" ? <ActButton size="sm" variant="soft" path={`${base}/${v.id}`} body={{ action: "restore" }} done="متن این نسخه با شماره تازه منتشر شد."><RotateCcw aria-hidden />بازگرداندن</ActButton> : null}</div>
          {chosen?.id === v.id && live ? <Diff from={`${live.systemPrompt}\n${live.learningRules.join("\n")}`} to={`${v.systemPrompt}\n${v.learningRules.join("\n")}`} /> : null}</li>))}</ol></Card>
    </div>
  );
}
function Diff({ from, to }: { from: string; to: string }) {
  const lines = diffLines(from, to);
  if (lines.every((l) => l.kind === "same")) return <p className="text-sm text-soft">متن دو نسخه یکی است.</p>;
  return <div className="max-h-72 overflow-auto rounded-lg border border-line text-sm" aria-label="تفاوت دو نسخه">{lines.map((l, i) => <p key={i} dir="auto" className={cn("px-2 py-0.5", l.kind === "add" && "bg-good-soft", l.kind === "del" && "bg-bad-soft line-through decoration-bad/50")}><span className="sr-only">{l.kind === "add" ? "در این نسخه: " : l.kind === "del" ? "در نسخه فعلی: " : ""}</span>{l.text || " "}</p>)}</div>;
}

const numOrNull = (s: string) => (s.trim() === "" ? null : Number(s));
function ConfigTab({ d, sources }: { d: AgentDetail; sources: { id: string; title: string; approved: boolean }[] }) {
  const c = d.config, { busy } = useAct(), router = useRouter(), [error, setError] = React.useState<ApiError | null>(null), [saving, setSaving] = React.useState(false), [models, setModels] = React.useState<string[]>([]);
  const [v, setV] = React.useState({ providerId: c.providerId ?? "", modelName: c.modelName ?? "", lightModelName: c.lightModelName ?? "", strongModelName: c.strongModelName ?? "", temperature: c.temperature?.toString() ?? "", maxOutputTokens: String(c.maxOutputTokens), reasoning: c.reasoning, capabilities: c.capabilities, useAllSources: c.useAllSources, sourceIds: d.sourceIds, dailyMessageLimit: c.dailyMessageLimit?.toString() ?? "", dailyTokenLimit: c.dailyTokenLimit?.toString() ?? "", monthlyCostLimit: c.monthlyCostLimit ?? "" });
  const set = <K extends keyof typeof v>(k: K, x: (typeof v)[K]) => setV((o) => ({ ...o, [k]: x })), err = (p: string) => error?.details?.find((e) => e.path === p)?.message;
  const provider = d.providers.find((p) => p.id === v.providerId), cf = provider?.kind === "cloudflare", list = React.useId();
  React.useEffect(() => { if (!v.providerId) return; let on = true; call<{ models: string[] }>(`/admin/providers/${v.providerId}/models`).then((r) => { if (on) setModels(r.models); }, () => { if (on) setModels([]); }); return () => { on = false; }; }, [v.providerId]);
  return (
    <form className="space-y-4" noValidate onSubmit={async (e) => {
      e.preventDefault(); setSaving(true); setError(null);
      try { await call(`/admin/agents/${d.agent.id}/config`, { method: "PUT", body: { ...v, providerId: v.providerId || null, modelName: v.modelName, temperature: numOrNull(v.temperature), maxOutputTokens: Number(v.maxOutputTokens), dailyMessageLimit: numOrNull(v.dailyMessageLimit), dailyTokenLimit: numOrNull(v.dailyTokenLimit), monthlyCostLimit: numOrNull(v.monthlyCostLimit) } }); toast.success("تنظیمات ذخیره شد."); router.refresh(); }
      catch (x) { setError(x as ApiError); toast.error((x as ApiError).message); } finally { setSaving(false); }
    }}>
      <Card className="space-y-4"><CardHead title="مدل" note="تغییر مدل پرامپت، حافظه و منطق آموزش را عوض نمی‌کند." /><div className="grid gap-4 sm:grid-cols-2">
        <Field label="ارائه‌دهنده" hint={provider && !provider.enabled ? "این ارائه‌دهنده در تنظیمات سرور قفل است." : provider && !provider.configured ? "هنوز تنظیم نشده است." : undefined}><Select value={v.providerId} onChange={(e) => set("providerId", e.target.value)}><option value="">انتخاب نشده</option>{d.providers.map((p) => <option key={p.id} value={p.id} disabled={!p.enabled}>{p.name}{p.enabled ? "" : " (قفل)"}</option>)}</Select></Field>
        <Field label="مدل اصلی" error={err("modelName")} hint={cf ? `خالی یعنی مدل پیش‌فرض سرور: ${d.defaultModel}` : undefined}><Input dir="ltr" list={list} value={v.modelName} onChange={(e) => set("modelName", e.target.value)} /></Field>
        <Field label="مدل کارهای ساده (اختیاری)" hint="تمرین، مرور و خلاصه جلسه"><Input dir="ltr" list={list} value={v.lightModelName} onChange={(e) => set("lightModelName", e.target.value)} /></Field><Field label="مدل مسئله‌های دشوار (اختیاری)" hint="رفع اشکال و آمادگی امتحان"><Input dir="ltr" list={list} value={v.strongModelName} onChange={(e) => set("strongModelName", e.target.value)} /></Field><datalist id={list}>{models.map((m) => <option key={m} value={m} />)}</datalist>
        <Field label="Temperature" error={err("temperature")} hint="۰ دقیق‌تر، ۱ آزادتر. خالی یعنی فرستاده نشود."><Input type="number" dir="ltr" min={0} max={2} step={0.1} value={v.temperature} onChange={(e) => set("temperature", e.target.value)} /></Field><Field label="حداکثر توکن پاسخ" error={err("maxOutputTokens")}><Input type="number" dir="ltr" value={v.maxOutputTokens} onChange={(e) => set("maxOutputTokens", e.target.value)} /></Field></div>
        <Switch label="فکر کردن پنهان پیش از پاسخ (دقیق‌تر، ولی چند برابر سهمیه مصرف می‌کند)" checked={v.reasoning} onCheckedChange={(x) => set("reasoning", x)} /></Card>
      <Card><CardHead title="توانایی‌های مجاز" /><div className="grid gap-1 sm:grid-cols-2">{ALL_CAPABILITIES.map((k) => <Checkbox key={k} label={CAPABILITIES[k]} checked={v.capabilities.includes(k)} onChange={(e) => set("capabilities", e.target.checked ? [...v.capabilities, k] : v.capabilities.filter((x) => x !== k))} />)}</div></Card>
      <Card><CardHead title="منبع‌های درسی" /><Switch label="همه منبع‌های تأییدشده همین درس" checked={v.useAllSources} onCheckedChange={(x) => set("useAllSources", x)} />{v.useAllSources ? null : sources.length ? <div className="mt-2">{sources.map((s) => <Checkbox key={s.id} label={<>{s.title} {s.approved ? null : <Badge tone="warn">تأیید نشده</Badge>}</>} checked={v.sourceIds.includes(s.id)} onChange={(e) => set("sourceIds", e.target.checked ? [...v.sourceIds, s.id] : v.sourceIds.filter((x) => x !== s.id))} />)}</div> : <p className="mt-2 text-soft">برای این درس هنوز منبعی بارگذاری نشده است.</p>}</Card>
      <Card><CardHead title="سقف مصرف هر دانش‌آموز با این معلم" note="خالی یعنی فقط سقف عمومی تنظیمات اعمال شود." /><div className="grid gap-4 sm:grid-cols-3"><Field label="پیام در روز" error={err("dailyMessageLimit")}><Input type="number" dir="ltr" value={v.dailyMessageLimit} onChange={(e) => set("dailyMessageLimit", e.target.value)} /></Field><Field label="توکن در روز" error={err("dailyTokenLimit")}><Input type="number" dir="ltr" value={v.dailyTokenLimit} onChange={(e) => set("dailyTokenLimit", e.target.value)} /></Field>{cf || !provider ? null : <Field label="هزینه ماهانه معلم (دلار)" error={err("monthlyCostLimit")}><Input type="number" dir="ltr" step="0.01" value={v.monthlyCostLimit} onChange={(e) => set("monthlyCostLimit", e.target.value)} /></Field>}</div></Card>
      <Button type="submit" busy={saving || busy}>ذخیره تنظیمات</Button>
    </form>
  );
}

function Sandbox({ d, initial }: { d: AgentDetail; initial: Run[] }) {
  const live = d.versions.find((v) => v.status === "published"), [a, setA] = React.useState(live?.id ?? d.versions[0]?.id ?? ""), [b, setB] = React.useState(""), [mode, setMode] = React.useState<Mode>("fix"), [message, setMessage] = React.useState(""), [runs, setRuns] = React.useState<Run[]>([]), [busy, setBusy] = React.useState(false), [error, setError] = React.useState(""), active = d.versions.find((v) => v.id === a);
  const old = initial.filter((r) => !runs.some((x) => x.id === r.id));
  return (
    <div className="space-y-4">
      <Alert>این محیط جدا از دانش‌آموزان است. چیزی در گفت‌وگو، نمره یا حافظه کسی ثبت نمی‌شود، ولی سهمیه رایگان امروز را مصرف می‌کند.</Alert>
      <Card><form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setError(""); try { const r = await call<{ runs: Run[] }>(`/admin/agents/${d.agent.id}/sandbox`, { body: { message, versionIds: [a, ...(b && b !== a ? [b] : [])], mode } }); setRuns(r.runs); } catch (x) { setError((x as ApiError).message); } finally { setBusy(false); } }}>
        <div className="grid gap-4 sm:grid-cols-3"><Field label="نسخه"><Select value={a} onChange={(e) => setA(e.target.value)}>{d.versions.map((v) => <option key={v.id} value={v.id}>نسخه {fa(v.version)}{v.status === "published" ? " (فعال)" : ""}</option>)}</Select></Field><Field label="مقایسه با"><Select value={b} onChange={(e) => setB(e.target.value)}><option value="">بدون مقایسه</option>{d.versions.filter((v) => v.id !== a).map((v) => <option key={v.id} value={v.id}>نسخه {fa(v.version)}</option>)}</Select></Field><Field label="حالت آموزش"><Select value={mode} onChange={(e) => setMode(e.target.value as Mode)}>{MODE_KEYS.map((m) => <option key={m} value={m}>{MODES[m].label}</option>)}</Select></Field></div>
        <details><summary className="cursor-pointer font-semibold">پرامپت این نسخه</summary><p dir="auto" className="mt-2 max-h-60 overflow-auto rounded-lg bg-paper p-3 text-sm whitespace-pre-wrap">{active?.systemPrompt}</p></details>
        <Field label="پیام آزمایشی" error={error}><Textarea value={message} onChange={(e) => setMessage(e.target.value)} placeholder="مثلاً: جمع ۳- و ۵ چند می‌شود؟" /></Field><Button type="submit" variant="tone" busy={busy} disabled={!message.trim()}><FlaskConical aria-hidden />آزمایش</Button></form></Card>
      {runs.length ? <section aria-label="پاسخ‌ها" className={cn("grid gap-4", runs.length > 1 && "lg:grid-cols-2")}>{runs.map((r) => <RunCard key={r.id} r={r} />)}</section> : null}
      <Card><CardHead title="آزمایش‌های قبلی" />{old.length ? <div className="space-y-2">{old.map((r) => <details key={r.id} className="rounded-lg border border-line px-3 py-2"><summary className="cursor-pointer"><b>نسخه {fa(r.promptVersion)}</b> <span className="text-soft">{formatDateTime(r.createdAt)}</span> <bdi>{r.inputMessage.slice(0, 80)}</bdi></summary><div className="mt-2"><RunCard r={r} /></div></details>)}</div> : <p className="text-soft">هنوز آزمایشی انجام نشده است.</p>}</Card>
    </div>
  );
}
function RunCard({ r }: { r: Run }) {
  return <Card className="space-y-3"><p className="flex flex-wrap gap-2 text-sm"><Badge tone="tone">نسخه {fa(r.promptVersion)}</Badge><bdi dir="ltr" className="break-all text-soft">{r.model}</bdi></p>{r.status === "ok" ? <RichText text={r.response || "(پاسخ خالی)"} /> : <Alert tone="bad">{r.error}</Alert>}<p className="text-sm text-soft">توکن ورودی {fa(r.inputTokens)}، خروجی {fa(r.outputTokens)}{r.latencyMs ? `، زمان ${fa(r.latencyMs / 1000, 1)} ثانیه` : ""}</p></Card>;
}

function Identity({ d, subjects }: { d: AgentDetail; subjects: Sub[] }) {
  const a = d.agent, base = `/admin/agents/${a.id}`;
  return (
    <Card className="space-y-4"><dl className="grid gap-4 sm:grid-cols-2 [&_dd]:font-semibold [&_dt]:text-sm [&_dt]:text-soft"><div><dt>نام</dt><dd>{a.name}</dd></div><div><dt>شناسه</dt><dd><code dir="ltr">{a.slug}</code></dd></div><div><dt>درس</dt><dd>{subjects.find((s) => s.id === d.subjectId)?.name ?? "—"} {d.isPrimary ? <Badge tone="good">معلم مسئول</Badge> : <Badge>ذخیره</Badge>}</dd></div><div><dt>توضیح</dt><dd>{a.description || "—"}</dd></div></dl>
      <div className="flex flex-wrap gap-2"><FormDialog title="ویرایش مشخصات" fields={[{ name: "name", label: "نام معلم" }, { name: "slug", label: "شناسه", ltr: true }, { name: "description", label: "توضیح", optional: true }, { name: "subjectId", label: "درس", type: "select", options: subjects.map((s) => ({ value: s.id, label: s.name })) }, { name: "avatar", label: "آواتار", type: "select", options: LOOKS.avatar }, { name: "color", label: "رنگ", type: "select", options: LOOKS.color }]} initial={{ name: a.name, slug: a.slug, description: a.description, subjectId: d.subjectId, avatar: a.avatar, color: a.color }} submit={(v) => call(base, { method: "PATCH", body: v })} done="ذخیره شد." trigger={<Button variant="outline">ویرایش مشخصات</Button>} />{d.isPrimary ? null : <ActButton method="PATCH" path={base} body={{ isPrimary: true }} done="از این به بعد این معلم درس را پیش می‌برد.">مسئول این درس شود</ActButton>}</div></Card>
  );
}
