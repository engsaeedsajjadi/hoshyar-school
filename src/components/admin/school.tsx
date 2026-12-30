"use client";
import * as React from "react";
import { KeyRound, Pencil, Plus, Trash2 } from "lucide-react";
import { Badge, Button, Checkbox, Confirm, Dialog, Table } from "@/components/ui";
import { formatDateTime, relativeTime } from "@/domain/calendar";
import { ROLE_LABELS, type Role } from "@/domain/permissions";
import { call } from "@/lib/client";
import { ActButton, FormDialog, Secret, useAct, type FieldDef } from "./kit";

const classFields: FieldDef[] = [{ name: "name", label: "نام کلاس", hint: "مثل هفتم ۱" }, { name: "academicYear", label: "سال تحصیلی", ltr: true, hint: "مثل 1405-1406" }];
export const NewClass = () => <FormDialog title="کلاس تازه" fields={classFields} initial={{ academicYear: "1405-1406" }} submit={(v) => call("/admin/classes", { body: v })} done="کلاس ساخته شد." trigger={<Button><Plus aria-hidden />کلاس تازه</Button>} />;
export function ClassActions({ cls }: { cls: { id: string; name: string; academicYear: string } }) {
  const { act } = useAct();
  return <div className="flex justify-end gap-1"><FormDialog title="ویرایش کلاس" fields={classFields} initial={cls} submit={(v) => call(`/admin/classes/${cls.id}`, { method: "PATCH", body: v })} done="ذخیره شد." trigger={<Button size="icon" variant="ghost" aria-label={`ویرایش ${cls.name}`}><Pencil /></Button>} /><Confirm title={`حذف کلاس ${cls.name}`} action="حذف" onConfirm={() => act(() => call(`/admin/classes/${cls.id}`, { method: "DELETE" }), "کلاس حذف شد.")} trigger={<Button size="icon" variant="ghost" aria-label={`حذف ${cls.name}`}><Trash2 /></Button>}>فقط کلاسی حذف می‌شود که دانش‌آموز نداشته باشد. تکلیف‌های آن هم پاک می‌شود.</Confirm></div>;
}

export function ResetRequests({ list }: { list: { id: string; fullName: string; username: string; role: Role; createdAt: string }[] }) {
  const { act, busy } = useAct(), [secret, setSecret] = React.useState<{ username: string; password: string } | null>(null);
  return (
    <><ul className="divide-y divide-line">{list.map((r) => <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><p className="font-semibold">{r.fullName} <Badge>{ROLE_LABELS[r.role]}</Badge></p><p className="text-sm text-soft"><bdi dir="ltr">{r.username}</bdi>، {formatDateTime(r.createdAt)}</p></div><div className="flex gap-2"><Button size="sm" busy={busy} onClick={async () => { const x = await act(() => call<{ username: string; password: string }>(`/admin/reset-requests/${r.id}`, { body: { approve: true } })); if (x) setSecret(x); }}>تأیید و ساختن رمز</Button><ActButton size="sm" variant="outline" path={`/admin/reset-requests/${r.id}`} body={{ approve: false }} done="درخواست رد شد.">رد کردن</ActButton></div></li>)}</ul>
      <Dialog open={!!secret} onOpenChange={(o) => { if (!o) setSecret(null); }} title="رمز تازه">{secret ? <Secret {...secret} /> : null}</Dialog></>
  );
}

type Staff = { id: string; fullName: string; username: string; role: Role; status: string; lastLoginAt: string | null; classes: { id: string; name: string }[] };
export const NewStaff = () => <FormDialog title="حساب کارکنان" fields={[{ name: "fullName", label: "نام و نام خانوادگی" }, { name: "username", label: "نام کاربری", ltr: true }, { name: "role", label: "نقش", type: "select", options: (["supervisor", "admin", "super_admin"] as const).map((r) => ({ value: r, label: ROLE_LABELS[r] })), hint: "ناظر فقط گزارش کلاس‌های خودش را می‌بیند." }]} submit={(v) => call("/admin/staff", { body: v })} action="ساختن حساب" note={(r: { username: string; password: string }) => <Secret {...r} />} trigger={<Button><Plus aria-hidden />حساب تازه</Button>} />;
export function StaffTable({ staff, classes, me }: { staff: Staff[]; classes: { id: string; name: string }[]; me: string }) {
  const { act, busy } = useAct(), [secret, setSecret] = React.useState<{ username: string; password: string } | null>(null);
  return (
    <><Table><thead><tr><th>نام</th><th>نقش</th><th>کلاس‌ها</th><th>آخرین ورود</th><th><span className="sr-only">کارها</span></th></tr></thead><tbody>{staff.map((s) => <tr key={s.id}><td><b>{s.fullName}</b><br /><bdi dir="ltr" className="text-sm text-soft">{s.username}</bdi></td><td>{ROLE_LABELS[s.role]} {s.status !== "active" ? <Badge tone="bad">غیرفعال</Badge> : null}</td><td>{s.role === "supervisor" ? <Classes staff={s} classes={classes} /> : "همه"}</td><td>{relativeTime(s.lastLoginAt)}</td>
      <td>{s.id === me ? <span className="text-sm text-soft">حساب شما</span> : <span className="flex flex-wrap gap-1"><Button size="sm" variant="ghost" busy={busy} onClick={async () => { const r = await act(() => call<{ username: string; password: string }>(`/admin/staff/${s.id}/password`, { method: "POST" })); if (r) setSecret(r); }}><KeyRound aria-hidden />رمز تازه</Button><ActButton size="sm" variant="ghost" method="PATCH" path={`/admin/staff/${s.id}`} body={{ status: s.status === "active" ? "disabled" : "active" }} done="ذخیره شد.">{s.status === "active" ? "غیرفعال کردن" : "فعال کردن"}</ActButton></span>}</td></tr>)}</tbody></Table>
      <Dialog open={!!secret} onOpenChange={(o) => { if (!o) setSecret(null); }} title="رمز تازه">{secret ? <Secret {...secret} /> : null}</Dialog></>
  );
}
function Classes({ staff, classes }: { staff: Staff; classes: { id: string; name: string }[] }) {
  const { act, busy } = useAct(), [open, setOpen] = React.useState(false), [ids, setIds] = React.useState(staff.classes.map((c) => c.id));
  return <Dialog open={open} onOpenChange={setOpen} title={`کلاس‌های ${staff.fullName}`} trigger={<Button size="sm" variant="link">{staff.classes.map((c) => c.name).join("، ") || "دادن کلاس"}</Button>}><div className="space-y-4">{classes.length ? classes.map((c) => <Checkbox key={c.id} label={c.name} checked={ids.includes(c.id)} onChange={(e) => setIds((x) => (e.target.checked ? [...x, c.id] : x.filter((y) => y !== c.id)))} />) : <p className="text-soft">هنوز کلاسی ساخته نشده است.</p>}<Button busy={busy} onClick={async () => { if (await act(() => call(`/admin/staff/${staff.id}`, { method: "PATCH", body: { classIds: ids } }), "ذخیره شد.")) setOpen(false); }}>ذخیره</Button></div></Dialog>;
}
