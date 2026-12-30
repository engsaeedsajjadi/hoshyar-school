import { ProviderCard, NewProvider } from "@/components/admin/providers";
import { Alert, PageTitle } from "@/components/ui";
import { can } from "@/domain/permissions";
import { env } from "@/server/env";
import { requirePage } from "@/server/auth";
import { providerOptions } from "@/server/services/agents-admin";
import { db, schema } from "@/server/db";

export default async function ProvidersPage() {
  const u = await requirePage("agents.manage"), e = env(), [list, models] = await Promise.all([providerOptions(), db.select().from(schema.aiModels)]), manage = can(u.role, "providers.manage"), others = e.AI_ENABLED_PROVIDERS.filter((p) => p !== "cloudflare");
  return (
    <div className="space-y-4"><PageTitle title="ارائه‌دهنده و مدل" note="کلیدها فقط روی سرور می‌مانند و هیچ‌وقت به مرورگر فرستاده نمی‌شوند." action={manage && others.length ? <NewProvider kinds={others as ("anthropic" | "openai_compatible")[]} /> : undefined} />
      <Alert title="بدون هزینه پیش‌بینی‌نشده">سامانه فقط از سهمیه رایگان Cloudflare استفاده می‌کند و وقتی تمام شود می‌ایستد؛ خودش سراغ ارائه‌دهنده پولی نمی‌رود. {others.length ? "مدیر سرور ارائه‌دهنده دیگری را هم باز کرده است که می‌تواند هزینه داشته باشد." : "ارائه‌دهنده‌های دیگر قفل‌اند و فقط صاحب سرور می‌تواند در متغیرهای محیطی بازشان کند."} اگر حساب Cloudflare شما طرح پولی Workers دارد، مصرف بالاتر از سهمیه رایگان می‌تواند هزینه داشته باشد؛ حساب رایگان بسازید تا این خطر نباشد.</Alert>
      {list.map((p) => <ProviderCard key={p.id} p={{ ...p, lastTestAt: p.lastTestAt?.toISOString() ?? null }} manage={manage} defaults={{ main: e.AI_DEFAULT_MODEL, second: e.AI_SECONDARY_MODEL }} models={models.filter((m) => m.providerId === p.id).map((m) => ({ name: m.modelName, inputNeurons: m.inputNeurons, outputNeurons: m.outputNeurons, inputPrice: m.inputPrice, outputPrice: m.outputPrice, images: m.supportsImages }))} />)}</div>
  );
}
