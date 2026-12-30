"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button, Card, CardHead, Field, Input, Select, Textarea } from "@/components/ui";
import { toLatinDigits } from "@/domain/text";
import { ApiError, call } from "@/lib/client";
import { fa } from "@/lib/utils";
import type { Settings } from "@/server/services/settings";

const NUM = ["dailyMessagesPerStudent", "dailyTokensPerStudent", "quotaSafetyPercent", "quotaEssentialPercent", "quotaWarnPercent", "monthlyTokens", "monthlyCostUsd", "retentionMessagesDays", "retentionLogsDays", "bookCheckDays", "cloudOcrPagesPerDay"] as const;
type Key = (typeof NUM)[number];
export function SettingsForm({ initial, providers, server }: { initial: Settings; providers: { id: string; name: string }[]; server: { allowance: number; concurrency: number; queueSeconds: number; retries: number } }) {
  const router = useRouter(), [v, setV] = React.useState(() => Object.fromEntries(NUM.map((k) => [k, initial[k]?.toString() ?? ""])) as Record<Key, string>), [message, setMessage] = React.useState(initial.safetyMessage), [steps, setSteps] = React.useState(initial.reviewIntervals.join(", ")), [embed, setEmbed] = React.useState({ id: initial.embeddingProviderId ?? "", model: initial.embeddingModel ?? "" }), [year, setYear] = React.useState(initial.academicYear), [error, setError] = React.useState<ApiError | null>(null), [busy, setBusy] = React.useState(false);
  const err = (p: string) => error?.details?.find((d) => d.path === p || d.path.startsWith(p + "."))?.message, cap = (server.allowance * Number(v.quotaSafetyPercent || 0)) / 100;
  const num = (k: Key, label: string, hint?: string) => <Field label={label} hint={hint} error={err(k)}><Input type="number" dir="ltr" value={v[k]} onChange={(e) => setV((o) => ({ ...o, [k]: e.target.value }))} /></Field>;
  return (
    <form className="space-y-5" noValidate onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setError(null);
      try { await call("/admin/settings", { method: "PUT", body: { ...Object.fromEntries(NUM.map((k) => [k, v[k].trim() === "" ? null : Number(v[k])])), academicYear: toLatinDigits(year).trim(), safetyMessage: message, reviewIntervals: toLatinDigits(steps).split(/[,،\s]+/).filter(Boolean).map(Number), embeddingProviderId: embed.id || null, embeddingModel: embed.model || null } }); toast.success("تنظیمات ذخیره شد."); router.refresh(); }
      catch (x) { setError(x as ApiError); toast.error((x as ApiError).message); } finally { setBusy(false); }
    }}>
      <Card className="space-y-4"><CardHead title="سهمیه روزانه هوش مصنوعی" note={`سهمیه رایگان Cloudflare روزی ${fa(server.allowance)} نورون است. با تنظیم فعلی، سامانه بعد از ${fa(cap)} نورون می‌ایستد.`} /><div className="grid gap-4 sm:grid-cols-3">{num("quotaSafetyPercent", "درصد قابل استفاده", "حداکثر ۹۵. فاصله تا ۱۰۰ برای خطای شمارش و مصرف برنامه‌های دیگر همین حساب است.")}{num("quotaEssentialPercent", "درصد نگه‌داشته برای کلاس", "کارهای جانبی مثل خلاصه‌نویسی و Sandbox به این بخش دست نمی‌زنند.")}{num("quotaWarnPercent", "هشدار به مدیر در درصد")}</div><p className="text-sm text-soft">در متغیرهای محیطی سرور: {fa(server.concurrency)} درخواست هم‌زمان، {fa(server.queueSeconds)} ثانیه انتظار در صف، {fa(server.retries)} تلاش دوباره.</p></Card>
      <Card className="space-y-4"><CardHead title="کتاب‌های رسمی" note="معلم‌ها فقط از کتاب فعال همین سال تحصیلی درس می‌دهند." /><div className="grid gap-4 sm:grid-cols-3"><Field label="سال تحصیلی" error={err("academicYear")} hint="مثل 1405-1406. با عوض کردنش کتاب‌های سال قبل کنار می‌روند."><Input dir="ltr" value={year} onChange={(e) => setYear(e.target.value)} /></Field>{num("bookCheckDays", "بررسی خودکار فهرست رسمی، هر چند روز", "خالی یعنی فقط وقتی خودتان بخواهید.")}{num("cloudOcrPagesPerDay", "سقف صفحه اسکن‌شده در روز", "هوش مصنوعی فقط وقتی صفحه را از تصویر می‌خواند که سرور OCR ندارد. از سهم کلاس‌ها کم نمی‌شود.")}</div></Card>
      <Card className="space-y-4"><CardHead title="سقف هر دانش‌آموز" note="خالی یعنی بدون سقف" /><div className="grid gap-4 sm:grid-cols-2">{num("dailyMessagesPerStudent", "پیام در روز به همه معلم‌ها")}{num("dailyTokensPerStudent", "توکن در روز")}{num("monthlyTokens", "توکن کل سامانه در ماه")}{num("monthlyCostUsd", "هزینه کل در ماه (دلار)", "فقط برای ارائه‌دهنده‌های پولی، اگر صاحب سرور بازشان کرده باشد")}</div></Card>
      <Card><CardHead title="فاصله‌های مرور" /><Field label="پنج فاصله به روز" error={err("reviewIntervals")} hint="پیش‌فرض: پایان جلسه، ۱، ۳، ۷ و ۳۰ روز. برای هر مبحث با میزان تسلط دانش‌آموز کوتاه یا بلند می‌شود."><Input dir="ltr" value={steps} onChange={(e) => setSteps(e.target.value)} /></Field></Card>
      <Card><CardHead title="پیام ایمنی" /><Field label="وقتی پیام دانش‌آموز نشانه خطر جدی دارد، به‌جای پاسخ هوش مصنوعی همین متن نشان داده می‌شود." error={err("safetyMessage")} hint="شماره‌ها را پیش از شروع کار مدرسه با مشاور بررسی کنید."><Textarea className="min-h-40" value={message} onChange={(e) => setMessage(e.target.value)} /></Field></Card>
      <Card className="space-y-4"><CardHead title="نگه‌داری داده" note="هر شب پاک‌سازی می‌شود. نمره‌ها و پیشرفت پاک نمی‌شوند." /><div className="grid gap-4 sm:grid-cols-2">{num("retentionMessagesDays", "متن گفت‌وگوها (روز)")}{num("retentionLogsDays", "رویدادها و سابقه مصرف (روز)")}</div></Card>
      <Card className="space-y-4"><CardHead title="جست‌وجوی معنایی در منابع" note="اختیاری. بدون آن جست‌وجوی کلیدواژه کار می‌کند." /><div className="grid gap-4 sm:grid-cols-2"><Field label="ارائه‌دهنده"><Select value={embed.id} onChange={(e) => setEmbed({ id: e.target.value, model: e.target.value && !embed.model ? "@cf/baai/bge-m3" : embed.model })}><option value="">خاموش</option>{providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field><Field label="مدل" error={err("embeddingModel")}><Input dir="ltr" value={embed.model} onChange={(e) => setEmbed((o) => ({ ...o, model: e.target.value }))} /></Field></div></Card>
      <Button type="submit" busy={busy}>ذخیره تنظیمات</Button>
    </form>
  );
}
