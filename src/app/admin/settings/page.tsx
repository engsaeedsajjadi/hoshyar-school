import { SettingsForm } from "@/components/admin/settings-form";
import { PageTitle } from "@/components/ui";
import { requirePage } from "@/server/auth";
import { env } from "@/server/env";
import { providerOptions } from "@/server/services/agents-admin";
import { getSettings } from "@/server/services/settings";
export default async function SettingsPage() {
  await requirePage("settings.manage");
  const e = env();
  return <><PageTitle title="تنظیمات" /><SettingsForm initial={await getSettings()} providers={(await providerOptions()).filter((p) => p.enabled && p.kind !== "anthropic").map(({ id, name }) => ({ id, name }))} server={{ allowance: e.AI_DAILY_NEURONS, concurrency: e.AI_MAX_CONCURRENCY, queueSeconds: e.AI_QUEUE_TIMEOUT_MS / 1000, retries: e.AI_MAX_RETRIES }} /></>;
}
