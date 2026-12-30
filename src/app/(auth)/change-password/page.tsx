import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PasswordForm } from "@/components/auth-forms";
import { currentUser } from "@/server/auth";
export const metadata: Metadata = { title: "رمز تازه" };
export default async function ChangePasswordPage() { const u = await currentUser(); if (!u) redirect("/login"); return <><h1 className="mb-2 text-2xl">رمز تازه‌ات را بساز</h1><p className="mb-6 text-soft">{u.mustChangePassword ? "رمزی که مدیر داده فقط برای ورود اول است." : "بعد از تغییر، بقیه دستگاه‌ها خارج می‌شوند."}</p><PasswordForm /></>; }
