import Link from "next/link";
import { SafetyCard } from "@/components/admin/teaching";
import { Alert, Button, Card, Empty, PageTitle } from "@/components/ui";
import { can } from "@/domain/permissions";
import { requirePage } from "@/server/auth";
import { safetyList } from "@/server/services/reports";
export default async function SafetyPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const u = await requirePage("safety.review"), status = (await searchParams).status === "reviewed" ? "reviewed" : "open", list = await safetyList(u, status);
  return (
    <div className="space-y-4"><PageTitle title="ایمنی دانش‌آموزان" note="وقتی پیام دانش‌آموزی نشانه خطر داشته باشد، اینجا گزارش می‌شود. متن پیام پیش‌فرض پنهان است." action={<Button asChild variant="outline"><Link href={status === "open" ? "?status=reviewed" : "?"}>{status === "open" ? "بررسی‌شده‌ها" : "گزارش‌های باز"}</Link></Button>} />
      <Alert tone="warn">تشخیص خودکار کامل نیست؛ هم اشتباه می‌گیرد و هم چیزهایی را نمی‌بیند. در خطر فوری با ۱۱۵ یا ۱۱۰ و برای کمک اجتماعی با ۱۲۳ تماس بگیرید.</Alert>
      {list.length ? list.map((e) => <SafetyCard key={e.id} canRead={can(u.role, "safety.read_message")} e={{ ...e, createdAt: e.createdAt.toISOString(), reviewedAt: e.reviewedAt?.toISOString() ?? null }} />) : <Card><Empty title={status === "open" ? "گزارش بازی نیست" : "هنوز گزارشی بررسی نشده است"} /></Card>}</div>
  );
}
