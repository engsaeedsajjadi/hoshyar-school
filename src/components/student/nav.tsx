"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, ChartNoAxesColumn, ClipboardCheck, House, UserRound } from "lucide-react";
import { Logo } from "@/components/learn/avatar";
import { cn } from "@/lib/utils";

const ITEMS = [{ href: "/dashboard", label: "خانه", icon: House }, { href: "/exams", label: "تمرین و آزمون", icon: ClipboardCheck }, { href: "/plan", label: "برنامه", icon: CalendarDays }, { href: "/report", label: "کارنامه", icon: ChartNoAxesColumn }, { href: "/account", label: "حساب من", icon: UserRound }];
export function StudentNav({ name }: { name: string }) {
  const path = usePathname();
  // A class fills the screen; its own header has the way back.
  if (path.startsWith("/class/")) return null;
  const on = (h: string) => path === h || path.startsWith(h + "/") || (h === "/exams" && /^\/(practice|attempt|placement)/.test(path));
  return (
    <>
      <header className="no-print sticky top-0 z-30 border-b border-line bg-white"><div className="mx-auto flex h-15 max-w-6xl items-center gap-6 px-4">
        <Link href="/dashboard" className="flex items-center gap-2 font-extrabold"><Logo className="size-9" /><span>آموزیار هوشمند</span></Link>
        <nav aria-label="بخش‌ها" className="hidden gap-1 md:flex">{ITEMS.map((i) => <Link key={i.href} href={i.href} aria-current={on(i.href) ? "page" : undefined} className={cn("flex min-h-11 items-center rounded-lg px-3 font-semibold text-soft hover:text-ink", on(i.href) && "bg-tone-soft text-tone-ink")}>{i.label}</Link>)}</nav>
        <span className="ms-auto hidden truncate text-sm text-soft sm:block">{name}</span>
      </div></header>
      <nav aria-label="بخش‌ها" className="no-print fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-white pb-[env(safe-area-inset-bottom)] md:hidden">{ITEMS.map((i) => <Link key={i.href} href={i.href} aria-current={on(i.href) ? "page" : undefined} className={cn("flex min-h-15 flex-1 flex-col items-center justify-center gap-0.5 text-[0.72rem] leading-5 font-semibold text-soft", on(i.href) && "text-tone")}><i.icon className="size-5.5" aria-hidden />{i.label}</Link>)}</nav>
    </>
  );
}
export const Page = ({ children, className }: { children: React.ReactNode; className?: string }) => <main id="main" className={cn("mx-auto max-w-6xl px-4 pt-6 pb-26 md:pb-12", className)}>{children}</main>;
