import { Alert, Bar, Card } from "@/components/ui";
import { fa } from "@/lib/utils";
import type { QuotaStatus } from "@/server/ai/quota";

const TEXT: Record<QuotaStatus["state"], { tone: "info" | "warn" | "bad"; title: string; text: string } | null> = {
  ok: null,
  warning: { tone: "warn", title: "سهمیه رایگان امروز رو به پایان است", text: "مصرف از آستانه هشدار گذشته است." },
  background_paused: { tone: "warn", title: "کارهای جانبی متوقف شد", text: "باقی سهمیه امروز فقط برای کلاس و تصحیح نگه داشته شده است." },
  exhausted: { tone: "bad", title: "سهمیه رایگان امروز تمام شد", text: "تا ساعت ۳:۳۰ بامداد به وقت تهران هیچ درخواستی فرستاده نمی‌شود. تمرین و آزمون با تصحیح خودکار کار می‌کند." },
};
export function QuotaBox({ q, configured, compact }: { q: QuotaStatus; configured: boolean; compact?: boolean }) {
  const t = TEXT[q.state], used = q.used + q.reserved;
  return (
    <div className="space-y-3">
      {!configured ? <Alert tone="warn" title="هوش مصنوعی هنوز تنظیم نشده است">معلم‌ها تا وقتی شناسه حساب و توکن Cloudflare در متغیرهای محیطی سرور نباشد جواب نمی‌دهند. تعیین سطح، تمرین و آزمون کار می‌کند.</Alert> : null}
      {t ? <Alert tone={t.tone} title={t.title}>{t.text}</Alert> : null}
      {compact && !configured ? null : <Card data-tone={q.state === "ok" ? "teal" : "amber"}><div className="mb-2 flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-lg">سهمیه رایگان امروز</h2><p><b>{fa(used)}</b> از {fa(q.cap)} نورون</p></div><Bar value={(used / q.cap) * 100} label="مصرف سهمیه امروز" className="h-3" />
        <p className="mt-2 text-sm text-soft">سقف سامانه {fa(q.cap)} نورون است؛ کمتر از {fa(q.allowance)} نورون رایگان روزانه Cloudflare. {q.accountNeurons === null ? "مصرف برنامه‌های دیگر همین حساب دیده نمی‌شود." : `کل مصرف حساب به گزارش Cloudflare: ${fa(q.accountNeurons)}.`}</p></Card>}
    </div>
  );
}
