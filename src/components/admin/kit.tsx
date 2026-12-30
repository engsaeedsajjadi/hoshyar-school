"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { Alert, Button, Checkbox, Dialog, Field, Input, Select, Textarea, type ButtonProps } from "@/components/ui";
import { ApiError, call } from "@/lib/client";

/** Runs a request, tells the result, and reloads the server data of the page. */
export function useAct() {
  const router = useRouter(), [busy, setBusy] = React.useState(false);
  const act = React.useCallback(async <T,>(fn: () => Promise<T>, ok?: string): Promise<T | null> => {
    setBusy(true);
    try { const r = await fn(); if (ok) toast.success(ok); router.refresh(); return r; }
    catch (e) { toast.error((e as ApiError).message); return null; }
    finally { setBusy(false); }
  }, [router]);
  return { act, busy };
}
export function ActButton({ path, method = "POST", body, done, children, ...p }: { path: string; method?: "POST" | "PATCH" | "PUT" | "DELETE"; body?: unknown; done?: string } & ButtonProps) {
  const { act, busy } = useAct();
  return <Button {...p} busy={busy} onClick={() => void act(() => call(path, { method, body }), done)}>{children}</Button>;
}

export type FieldDef = {
  name: string; label: string; type?: "text" | "number" | "textarea" | "select" | "checkbox" | "lines" | "date" | "password"; hint?: string; ltr?: boolean; optional?: boolean; min?: number; max?: number; step?: number;
  options?: { value: string; label: string; group?: string }[] | ((v: Values) => { value: string; label: string; group?: string }[]); show?: (v: Values) => boolean;
};
export type Values = Record<string, unknown>;

/** One dialog for every simple form of the panel. The server validates; its messages appear beside the field they belong to. */
export function FormDialog({ title, description, fields, initial = {}, submit, action = "ذخیره", trigger, wide, done, note }: {
  title: string; description?: React.ReactNode; fields: FieldDef[]; initial?: Values; submit: (v: Values) => Promise<unknown>; action?: string; trigger: React.ReactNode; wide?: boolean; done?: string; note?: (r: never) => React.ReactNode;
}) {
  const router = useRouter(), [open, setOpen] = React.useState(false), [v, setV] = React.useState<Values>(initial), [busy, setBusy] = React.useState(false), [error, setError] = React.useState<ApiError | null>(null), [result, setResult] = React.useState<{ r: never } | null>(null);
  const change = (o: boolean) => { setOpen(o); if (o) { setV(initial); setError(null); setResult(null); } };
  const shown = fields.filter((f) => !f.show || f.show(v)), known = new Set(shown.map((f) => f.name));
  const errorOf = (n: string) => error?.details?.find((d) => d.path === n || d.path.startsWith(n + "."))?.message;
  const general = error && !(error.details ?? []).some((d) => known.has(d.path.split(".")[0]));
  return (
    <Dialog open={open} onOpenChange={change} title={title} description={description} trigger={trigger} wide={wide}>
      {result && note ? <div className="space-y-4">{note(result.r)}<Button onClick={() => setOpen(false)}>بستن</Button></div> : (
        <form className="space-y-4" noValidate onSubmit={async (e) => {
          e.preventDefault(); setBusy(true); setError(null);
          try { const r = await submit(clean(shown, v)); router.refresh(); if (done) toast.success(done); if (note) setResult({ r: r as never }); else setOpen(false); }
          catch (x) { setError(x instanceof ApiError ? x : new ApiError(0, "client", (x as Error).message)); } finally { setBusy(false); }
        }}>
          {general ? <Alert tone="bad">{error.message}</Alert> : null}
          <div className={wide ? "grid gap-4 sm:grid-cols-2" : "space-y-4"}>{shown.map((f) => <Control key={f.name} f={f} v={v} error={errorOf(f.name)} set={(x) => setV((o) => ({ ...o, [f.name]: x }))} wide={wide} />)}</div>
          <div className="flex gap-2 pt-1"><Button type="submit" busy={busy}>{action}</Button><Button variant="outline" onClick={() => setOpen(false)}>انصراف</Button></div>
        </form>
      )}
    </Dialog>
  );
}
function Control({ f, v, set, error, wide }: { f: FieldDef; v: Values; set: (x: unknown) => void; error?: string; wide?: boolean }) {
  const val = v[f.name], str = val === null || val === undefined ? "" : String(val), dir = f.ltr ? "ltr" as const : undefined;
  if (f.type === "checkbox") return <div><Checkbox label={f.label} checked={!!val} onChange={(e) => set(e.target.checked)} />{f.hint ? <p className="text-sm text-soft">{f.hint}</p> : null}</div>;
  const opts = typeof f.options === "function" ? f.options(v) : f.options, groups = [...new Set(opts?.map((o) => o.group ?? ""))];
  const cls = wide && (f.type === "textarea" || f.type === "lines") ? "sm:col-span-2" : undefined;
  return (
    <Field label={f.label + (f.optional ? " (اختیاری)" : "")} hint={f.hint} error={error} className={cls}>
      {f.type === "select" ? <Select value={str} onChange={(e) => set(e.target.value)}><option value="">{f.optional ? "هیچ‌کدام" : "انتخاب کنید"}</option>{groups.map((g) => { const os = opts!.filter((o) => (o.group ?? "") === g).map((o) => <option key={o.value} value={o.value}>{o.label}</option>); return g ? <optgroup key={g} label={g}>{os}</optgroup> : os; })}</Select>
        : f.type === "textarea" ? <Textarea dir={dir} value={str} onChange={(e) => set(e.target.value)} />
        : f.type === "lines" ? <Textarea dir={dir} value={Array.isArray(val) ? val.join("\n") : str} onChange={(e) => set(e.target.value.split("\n"))} />
        : <Input dir={f.type === "number" || f.type === "date" ? "ltr" : dir} type={f.type ?? "text"} min={f.min} max={f.max} step={f.step} autoComplete="off" value={str} onChange={(e) => set(e.target.value)} />}
    </Field>
  );
}
function clean(fields: FieldDef[], v: Values): Values {
  return Object.fromEntries(fields.map((f) => {
    const x = v[f.name];
    if (f.type === "number") return [f.name, x === "" || x === undefined || x === null ? null : Number(x)];
    if (f.type === "lines") return [f.name, (Array.isArray(x) ? x : []).map((s) => String(s).trim()).filter(Boolean)];
    if (f.type === "checkbox") return [f.name, !!x];
    if (f.type === "date") return [f.name, x ? new Date(`${x}T23:59:00+03:30`).toISOString() : null];
    if (f.type === "select") return [f.name, x || null];
    return [f.name, typeof x === "string" ? x : x ?? ""];
  }));
}
/** A one-time password, shown once */
export function Secret({ username, password }: { username: string; password: string }) {
  const [copied, setCopied] = React.useState(false);
  return (
    <div className="space-y-3"><Alert tone="good" title="رمز ورود اول">این رمز فقط همین یک بار دیده می‌شود. آن را به خود فرد بدهید. در اولین ورود باید عوض شود.</Alert>
      <dl className="grid gap-2 rounded-xl bg-paper p-4"><div className="flex justify-between"><dt className="text-soft">نام کاربری</dt><dd dir="ltr" className="font-bold">{username}</dd></div><div className="flex justify-between"><dt className="text-soft">رمز</dt><dd dir="ltr" className="font-bold" data-testid="one-time-password">{password}</dd></div></dl>
      <Button variant="outline" size="sm" onClick={async () => { try { await navigator.clipboard.writeText(`${username}\n${password}`); setCopied(true); } catch { toast.error("کپی نشد. رمز را دستی بنویسید."); } }}>{copied ? <Check /> : <Copy />}{copied ? "کپی شد" : "کپی"}</Button></div>
  );
}
