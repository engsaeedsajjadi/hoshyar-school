"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, BookOpen, Bot, ClipboardCheck, ClipboardList, Files, Gauge, KeyRound, LayoutDashboard, ListChecks, LibraryBig, LogOut, Menu, PlugZap, School, ScrollText, Settings, ShieldAlert, UserCog, UserRound, UsersRound, X } from "lucide-react";
import { logout } from "@/components/account-actions";
import { Logo } from "@/components/learn/avatar";
import { Button } from "@/components/ui";
import { can, ROLE_LABELS, type Permission, type Role } from "@/domain/permissions";
import { cn, fa } from "@/lib/utils";

const NAV: { title: string; items: { href: string; label: string; icon: typeof Bot; need: Permission; count?: "safety" | "grading" | "requests" }[] }[] = [
  { title: "مدرسه", items: [{ href: "/admin", label: "نمای کلی", icon: LayoutDashboard, need: "reports.read" }, { href: "/admin/students", label: "دانش‌آموزان", icon: UsersRound, need: "reports.read" }, { href: "/admin/classes", label: "کلاس‌ها", icon: School, need: "reports.read" }, { href: "/admin/requests", label: "درخواست رمز", icon: KeyRound, need: "students.manage", count: "requests" }] },
  { title: "آموزش", items: [{ href: "/admin/curriculum", label: "درس‌ها و مبحث‌ها", icon: BookOpen, need: "curriculum.manage" }, { href: "/admin/curriculum/sync", label: "کتاب‌های رسمی", icon: LibraryBig, need: "curriculum.manage" }, { href: "/admin/sources", label: "کتاب‌ها و منابع", icon: Files, need: "curriculum.manage" }, { href: "/admin/questions", label: "بانک سؤال", icon: ListChecks, need: "questions.manage" }, { href: "/admin/assignments", label: "تکلیف‌ها", icon: ClipboardList, need: "assignments.manage" }, { href: "/admin/grading", label: "تصحیح", icon: ClipboardCheck, need: "grading.review", count: "grading" }] },
  { title: "هوش مصنوعی", items: [{ href: "/admin/ai-teachers", label: "معلم‌های هوشمند", icon: Bot, need: "agents.manage" }, { href: "/admin/providers", label: "ارائه‌دهنده و مدل", icon: PlugZap, need: "agents.manage" }, { href: "/admin/usage", label: "مصرف و سهمیه", icon: Gauge, need: "usage.read" }, { href: "/admin/safety", label: "ایمنی", icon: ShieldAlert, need: "safety.review", count: "safety" }] },
  { title: "سامانه", items: [{ href: "/admin/staff", label: "کارکنان", icon: UserCog, need: "staff.manage" }, { href: "/admin/audit", label: "رویدادها", icon: ScrollText, need: "audit.read" }, { href: "/admin/settings", label: "تنظیمات", icon: Settings, need: "settings.manage" }, { href: "/admin/account", label: "حساب من", icon: UserRound, need: "reports.read" }] },
];
export function AdminShell({ user, counts, children }: { user: { fullName: string; role: Role }; counts: Partial<Record<"safety" | "grading" | "requests", number>>; children: React.ReactNode }) {
  const path = usePathname(), [open, setOpen] = React.useState(false);
  const nav = NAV.map((g) => ({ ...g, items: g.items.filter((i) => can(user.role, i.need)) })).filter((g) => g.items.length);
  // The most exact entry is the current one: the textbook pages lie under the curriculum page.
  const current = nav.flatMap((g) => g.items.map((i) => i.href)).filter((h) => path === h || (h !== "/admin" && path.startsWith(`${h}/`))).concat(path.startsWith("/admin/curriculum/books/") ? ["/admin/curriculum/sync"] : []).sort((a, b) => b.length - a.length)[0];
  const list = (
    <nav aria-label="بخش‌های مدیریت" className="space-y-5">{nav.map((g) => <div key={g.title}><p className="mb-1 px-3 text-sm text-white/60">{g.title}</p><ul>{g.items.map((i) => { const on = i.href === current, n = i.count ? counts[i.count] : 0; return <li key={i.href}><Link href={i.href} onClick={() => setOpen(false)} aria-current={on ? "page" : undefined} className={cn("flex min-h-11 items-center gap-3 rounded-lg px-3 text-white/85 hover:bg-white/8", on && "bg-white font-bold text-navy hover:bg-white")}><i.icon className="size-5 shrink-0" aria-hidden />{i.label}{n ? <span className="ms-auto rounded-md bg-bad px-1.5 text-sm font-bold text-white">{fa(n)}</span> : null}</Link></li>; })}</ul></div>)}</nav>
  );
  return (
    <div className="lg:grid lg:grid-cols-[16rem_1fr]">
      <aside className={cn("no-print fixed inset-y-0 start-0 z-40 w-64 flex-col overflow-y-auto bg-navy-deep p-3 text-white lg:sticky lg:top-0 lg:flex lg:h-dvh", open ? "flex" : "hidden")}>
        <div className="mb-5 flex items-center gap-2 px-2 pt-1"><Logo className="size-9 rounded-full bg-white p-0.5" /><b>آموزیار هوشمند</b><Button variant="ghost" size="icon" className="ms-auto text-white lg:hidden" aria-label="بستن منو" onClick={() => setOpen(false)}><X /></Button></div>
        {list}
        <div className="mt-auto border-t border-white/15 px-2 pt-3"><p className="truncate font-semibold">{user.fullName}</p><p className="text-sm text-white/60">{ROLE_LABELS[user.role]}</p><Button variant="ghost" size="sm" className="-ms-3 mt-1 text-white hover:bg-white/10" onClick={() => void logout()}><LogOut aria-hidden />خروج</Button></div>
      </aside>
      {open ? <button type="button" aria-label="بستن منو" className="fixed inset-0 z-30 bg-navy-deep/45 lg:hidden" onClick={() => setOpen(false)} /> : null}
      <div className="min-w-0"><div className="no-print flex h-14 items-center gap-2 border-b border-line bg-white px-2 lg:hidden"><Button variant="ghost" size="icon" aria-label="منو" aria-expanded={open} onClick={() => setOpen(true)}><Menu /></Button><b>مدیریت</b><Activity className="ms-auto me-2 size-5 text-turq" aria-hidden /></div><main id="main" className="mx-auto max-w-6xl px-4 py-6 sm:px-6">{children}</main></div>
    </div>
  );
}
