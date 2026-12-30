"use client";
import { useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Eye, EyeOff } from "lucide-react";
import { Alert, Button, Field, Input } from "@/components/ui";
import { ApiError, call } from "@/lib/client";

function PasswordInput({ ref, ...p }: React.ComponentProps<"input">) {
  const [show, setShow] = useState(false);
  return <div className="relative"><Input {...p} ref={ref} type={show ? "text" : "password"} dir="ltr" className="pe-12" /><button type="button" onClick={() => setShow(!show)} aria-label={show ? "پنهان کردن رمز" : "نمایش رمز"} className="absolute inset-y-0 end-0 grid w-12 place-items-center text-soft">{show ? <EyeOff className="size-5" /> : <Eye className="size-5" />}</button></div>;
}
const loginSchema = z.object({ username: z.string().trim().min(1, "نام کاربری را بنویس."), password: z.string().min(1, "رمز عبور را بنویس.") });
export function LoginForm() {
  const f = useForm({ resolver: zodResolver(loginSchema), defaultValues: { username: "", password: "" } }), [error, setError] = useState("");
  const submit = f.handleSubmit(async (v) => { setError(""); try { const r = await call<{ next: string }>("/auth/login", { body: v }); window.location.assign(r.next); await new Promise(() => {}); } catch (e) { setError((e as ApiError).message); } });
  return (
    <form method="post" onSubmit={submit} className="space-y-5" noValidate>
      <h1 className="text-2xl">ورود به کلاس</h1>
      {error ? <Alert tone="bad">{error}</Alert> : null}
      <Field label="نام کاربری" error={f.formState.errors.username?.message}><Input {...f.register("username")} dir="ltr" autoComplete="username" autoCapitalize="none" autoFocus /></Field>
      <Field label="رمز عبور" error={f.formState.errors.password?.message}><PasswordInput {...f.register("password")} autoComplete="current-password" /></Field>
      <Button type="submit" size="lg" className="w-full" busy={f.formState.isSubmitting}>ورود</Button>
      <p className="text-sm text-soft">حساب را مدیر مدرسه می‌سازد. <Link href="/forgot" className="text-turq underline underline-offset-4">رمزم را فراموش کرده‌ام</Link></p>
    </form>
  );
}
export function ForgotForm() {
  const [name, setName] = useState(""), [sent, setSent] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  if (sent) return <div className="space-y-5"><h1 className="text-2xl">درخواستت ثبت شد</h1><p className="text-soft">اگر این نام کاربری درست باشد، مدیر آن را می‌بیند و رمز تازه‌ای به تو می‌دهد.</p><Button asChild variant="outline"><Link href="/login">بازگشت به ورود</Link></Button></div>;
  return (
    <form className="space-y-5" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setError(""); try { await call("/auth/forgot", { body: { username: name } }); setSent(true); } catch (x) { setError((x as ApiError).message); } finally { setBusy(false); } }}>
      <div><h1 className="text-2xl">فراموشی رمز</h1><p className="mt-1 text-soft">نام کاربری‌ات را بنویس تا مدیر رمز تازه بدهد.</p></div>
      <Field label="نام کاربری" error={error}><Input value={name} onChange={(e) => setName(e.target.value)} dir="ltr" autoCapitalize="none" required /></Field>
      <div className="flex gap-2"><Button type="submit" busy={busy}>فرستادن درخواست</Button><Button asChild variant="ghost"><Link href="/login">بازگشت</Link></Button></div>
    </form>
  );
}
const pw = z.object({ currentPassword: z.string().min(1, "رمز فعلی را بنویس."), newPassword: z.string().min(10, "دست‌کم ۱۰ نویسه لازم است.").max(128), again: z.string() }).refine((v) => v.newPassword === v.again, { message: "دو رمز یکی نیستند.", path: ["again"] });
export function PasswordForm({ onDone }: { onDone?: () => void }) {
  const f = useForm({ resolver: zodResolver(pw), defaultValues: { currentPassword: "", newPassword: "", again: "" } }), [error, setError] = useState(""), e = f.formState.errors;
  const submit = f.handleSubmit(async ({ currentPassword, newPassword }) => { setError(""); try { const r = await call<{ next: string }>("/auth/change-password", { body: { currentPassword, newPassword } }); f.reset(); if (onDone) onDone(); else window.location.assign(r.next); } catch (x) { setError((x as ApiError).message); } });
  return (
    <form method="post" onSubmit={submit} className="space-y-4" noValidate>
      {error ? <Alert tone="bad">{error}</Alert> : null}
      <Field label="رمز فعلی" error={e.currentPassword?.message}><PasswordInput {...f.register("currentPassword")} autoComplete="current-password" /></Field>
      <Field label="رمز تازه" hint="دست‌کم ۱۰ نویسه. یک جمله کوتاه خوب است." error={e.newPassword?.message}><PasswordInput {...f.register("newPassword")} autoComplete="new-password" /></Field>
      <Field label="تکرار رمز تازه" error={e.again?.message}><PasswordInput {...f.register("again")} autoComplete="new-password" /></Field>
      <Button type="submit" busy={f.formState.isSubmitting}>ذخیره رمز تازه</Button>
    </form>
  );
}
