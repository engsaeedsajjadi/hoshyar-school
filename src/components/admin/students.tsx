"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Download, KeyRound, LogOut, Pencil, Plus, Sparkles, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Alert, Badge, Button, Confirm, Dialog, Field, Input, Table } from "@/components/ui";
import { ApiError, call } from "@/lib/client";
import { fa } from "@/lib/utils";
import type { ImportRow } from "@/server/services/students";
import { ActButton, FormDialog, Secret, useAct, type FieldDef } from "./kit";

type Cls = { id: string; name: string };
const fields = (classes: Cls[]): FieldDef[] => [
  { name: "fullName", label: "نام و نام خانوادگی" }, { name: "username", label: "نام کاربری", ltr: true, hint: "حرف انگلیسی و عدد، مثل ali.rezaei" }, { name: "studentNumber", label: "شناسه دانش‌آموز", ltr: true },
  { name: "classId", label: "کلاس", type: "select", optional: true, options: classes.map((c) => ({ value: c.id, label: c.name })) },
];
export function NewStudent({ classes }: { classes: Cls[] }) {
  return <FormDialog title="دانش‌آموز تازه" description="پایه هفتم. رمز اول را سامانه می‌سازد." fields={fields(classes)} submit={(v) => call("/admin/students", { body: v })} action="ساختن حساب" note={(r: { username: string; password: string }) => <Secret {...r} />} trigger={<Button><Plus aria-hidden />دانش‌آموز تازه</Button>} />;
}
export function StudentActions({ student, classes }: { student: { id: string; fullName: string; username: string; studentNumber: string; classId: string | null; status: "active" | "disabled" | "blocked" }; classes: Cls[] }) {
  const router = useRouter(), { act, busy } = useAct(), [secret, setSecret] = React.useState<{ username: string; password: string } | null>(null), base = `/admin/students/${student.id}`;
  return (
    <div className="flex flex-wrap gap-2">
      <FormDialog title="ویرایش دانش‌آموز" fields={fields(classes)} initial={{ ...student }} submit={(v) => call(base, { method: "PATCH", body: v })} done="ذخیره شد." trigger={<Button variant="outline" size="sm"><Pencil aria-hidden />ویرایش</Button>} />
      <Confirm danger={false} title="رمز تازه ساخته شود؟" action="ساختن رمز" onConfirm={async () => { const r = await act(() => call<{ username: string; password: string }>(`${base}/password`, { method: "POST" })); if (r) setSecret(r); }} trigger={<Button variant="outline" size="sm"><KeyRound aria-hidden />رمز تازه</Button>}>رمز فعلی از کار می‌افتد و همه دستگاه‌ها خارج می‌شوند.</Confirm>
      <ActButton size="sm" variant="outline" method="DELETE" path={`${base}/sessions`} done="همه دستگاه‌ها خارج شدند."><LogOut aria-hidden />خروج از همه دستگاه‌ها</ActButton>
      {student.status === "active" ? <><Button size="sm" variant="outline" busy={busy} onClick={() => void act(() => call(base, { method: "PATCH", body: { status: "disabled" } }), "حساب غیرفعال شد.")}>غیرفعال کردن</Button><Button size="sm" variant="outline" busy={busy} onClick={() => void act(() => call(base, { method: "PATCH", body: { status: "blocked" } }), "حساب مسدود شد.")}>مسدود کردن</Button></> : <Button size="sm" busy={busy} onClick={() => void act(() => call(base, { method: "PATCH", body: { status: "active" } }), "حساب فعال شد.")}>فعال کردن</Button>}
      <Confirm title={`حذف ${student.fullName}`} action="حذف برای همیشه" onConfirm={async () => { try { await call(base, { method: "DELETE" }); toast.success("حذف شد."); router.push("/admin/students"); } catch (e) { toast.error((e as ApiError).message); } }} trigger={<Button size="sm" variant="ghost" className="text-bad"><Trash2 aria-hidden />حذف</Button>}>حساب، گفت‌وگوها، نمره‌ها و فایل‌های این دانش‌آموز پاک می‌شود و برنمی‌گردد. اگر فقط نمی‌خواهید وارد شود، غیرفعالش کنید.</Confirm>
      <Dialog open={!!secret} onOpenChange={(o) => { if (!o) setSecret(null); }} title="رمز تازه">{secret ? <Secret {...secret} /> : null}</Dialog>
    </div>
  );
}
export function NarrativeButton({ id, again }: { id: string; again: boolean }) {
  return <ActButton size="sm" variant="outline" path={`/admin/students/${id}/narrative`} done="تحلیل نوشته شد."><Sparkles aria-hidden />{again ? "نوشتن دوباره" : "نوشتن تحلیل با هوش مصنوعی"}</ActButton>;
}

/** Two steps: check every row first, then create all of them or none. */
export function ImportStudents() {
  const router = useRouter(), [open, setOpen] = React.useState(false), [file, setFile] = React.useState<File | null>(null), [rows, setRows] = React.useState<ImportRow[] | null>(null), [created, setCreated] = React.useState(false), [busy, setBusy] = React.useState(false), [error, setError] = React.useState("");
  const run = async (dry: boolean) => {
    if (!file) { setError("یک فایل انتخاب کنید."); return; }
    setBusy(true); setError("");
    try { const form = new FormData(); form.set("file", file); form.set("dryRun", String(dry)); const r = await call<{ rows: ImportRow[]; created: number }>("/admin/students/import", { form }); setRows(r.rows); if (r.created) { setCreated(true); router.refresh(); } }
    catch (e) { setError((e as ApiError).message); setRows(null); } finally { setBusy(false); }
  };
  const bad = rows?.filter((r) => !r.ok).length ?? 0;
  const save = () => { const cell = (s: string) => `"${(/^[=+@-]/.test(s) ? "'" : "") + s.replaceAll('"', '""')}"`; const csv = "\ufeff" + ["نام,نام کاربری,رمز ورود اول", ...rows!.map((r) => [r.fullName, r.username, r.password ?? ""].map(cell).join(","))].join("\r\n"); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = "passwords.csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
  return (
    <Dialog wide open={open} onOpenChange={(o) => { setOpen(o); if (o) { setFile(null); setRows(null); setCreated(false); setError(""); } }} title="ورود گروهی از Excel یا CSV" trigger={<Button variant="outline"><Upload aria-hidden />ورود گروهی</Button>}>
      <div className="space-y-4">
        {created ? <Alert tone="good" title={`${fa(rows!.length)} حساب ساخته شد`} action={<Button size="sm" onClick={save}><Download aria-hidden />گرفتن فایل رمزها</Button>}>رمزها فقط همین حالا دیده می‌شوند. فایل را در جای امن نگه دارید و بعد از پخش کردن پاک کنید.</Alert>
          : <><p className="text-soft">ستون‌ها: نام و نام خانوادگی، نام کاربری، شناسه دانش‌آموز، کلاس. کلاس باید از قبل ساخته شده باشد.</p><Field label="فایل" error={error}><Input type="file" accept=".csv,.xlsx" className="py-2" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setRows(null); }} /></Field>
            <div className="flex gap-2">{rows && !bad ? <Button busy={busy} onClick={() => void run(false)}>ساختن {fa(rows.length)} حساب</Button> : <Button busy={busy} onClick={() => void run(true)}>بررسی فایل</Button>}</div>{bad ? <Alert tone="warn">{fa(bad)} ردیف ایراد دارد. فایل را درست کنید و دوباره بررسی کنید. هنوز حسابی ساخته نشده است.</Alert> : null}</>}
        {rows ? <div className="max-h-80 overflow-y-auto"><Table><thead><tr><th>ردیف</th><th>نام</th><th>نام کاربری</th><th>{created ? "رمز ورود اول" : "نتیجه"}</th></tr></thead><tbody>{rows.map((r) => <tr key={r.line}><td>{fa(r.line)}</td><td>{r.fullName}</td><td><bdi dir="ltr">{r.username}</bdi></td><td>{r.password ? <bdi dir="ltr" className="font-bold">{r.password}</bdi> : r.ok ? <Badge tone="good">درست</Badge> : <span className="text-bad">{r.errors.join(" ")}</span>}</td></tr>)}</tbody></Table></div> : null}
      </div>
    </Dialog>
  );
}
