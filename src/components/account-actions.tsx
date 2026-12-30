"use client";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { toast } from "sonner";
import { PasswordForm } from "@/components/auth-forms";
import { Badge, Button, Card, CardHead } from "@/components/ui";
import { formatDateTime } from "@/domain/calendar";
import { ApiError, call } from "@/lib/client";

const device = (ua: string) => `${/Android/.test(ua) ? "اندروید" : /iPhone|iPad/.test(ua) ? "آیفون یا آیپد" : /Windows/.test(ua) ? "ویندوز" : /Mac OS/.test(ua) ? "مک" : /Linux/.test(ua) ? "لینوکس" : "دستگاه ناشناس"}${/Edg\//.test(ua) ? "، اج" : /Firefox/.test(ua) ? "، فایرفاکس" : /Chrome/.test(ua) ? "، کروم" : /Safari/.test(ua) ? "، سافاری" : ""}`;
export const logout = async () => { try { await call("/auth/logout", { method: "POST" }); } finally { window.location.assign("/login"); } };
export function AccountActions({ sessions }: { sessions: { id: string; userAgent: string; lastSeenAt: string; current: boolean }[] }) {
  const router = useRouter();
  return (
    <>
      <Card><CardHead title="تغییر رمز عبور" note="بعد از تغییر، بقیه دستگاه‌ها خارج می‌شوند." /><div className="max-w-sm"><PasswordForm onDone={() => { toast.success("رمز عوض شد."); router.refresh(); }} /></div></Card>
      <Card><CardHead title="دستگاه‌هایی که وارد شده‌اند" /><ul className="divide-y divide-line">{sessions.map((s) => <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-3"><div><p className="font-semibold">{device(s.userAgent)} {s.current ? <Badge tone="good">همین دستگاه</Badge> : null}</p><p className="text-sm text-soft">آخرین استفاده: {formatDateTime(s.lastSeenAt)}</p></div>{s.current ? null : <Button size="sm" variant="outline" onClick={async () => { try { await call(`/auth/sessions/${s.id}`, { method: "DELETE" }); router.refresh(); } catch (e) { toast.error((e as ApiError).message); } }}>خارج کردن</Button>}</li>)}</ul></Card>
      <Button variant="outline" onClick={() => void logout()}><LogOut aria-hidden />خروج از حساب</Button>
    </>
  );
}
