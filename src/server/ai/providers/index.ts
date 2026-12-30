import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { env } from "../../env";
import { badRequest } from "../../errors";
import { AnthropicProvider } from "./anthropic";
import { ChatCompletionsProvider } from "./chat-completions";
import { CloudflareWorkersAIProvider, cloudflareBaseUrl } from "./cloudflare";
import type { AiProvider, ProviderConfig } from "./types";
export * from "./types";

export const PROVIDER_KINDS = {
  cloudflare: { label: "Cloudflare Workers AI", defaultUrl: null, create: (c: ProviderConfig): AiProvider => new CloudflareWorkersAIProvider(c) },
  anthropic: { label: "Anthropic (Claude)", defaultUrl: "https://api.anthropic.com", create: (c: ProviderConfig): AiProvider => new AnthropicProvider(c) },
  openai_compatible: { label: "سازگار با OpenAI", defaultUrl: "https://api.openai.com/v1", create: (c: ProviderConfig): AiProvider => new ChatCompletionsProvider(c) },
} as const;
export type ProviderKind = keyof typeof PROVIDER_KINDS;

/** Address and token of the default provider, from the server environment only. */
export function cloudflareCredentials(): { baseUrl: string; apiKey: string } | null {
  const e = env();
  if (e.HOSHYAR_TEST_MODE && e.HOSHYAR_TEST_AI_URL) return { baseUrl: e.HOSHYAR_TEST_AI_URL, apiKey: "test-token" };
  return e.CLOUDFLARE_ACCOUNT_ID && e.CLOUDFLARE_API_TOKEN ? { baseUrl: cloudflareBaseUrl(e.CLOUDFLARE_ACCOUNT_ID), apiKey: e.CLOUDFLARE_API_TOKEN } : null;
}
export const providerEnabled = (kind: ProviderKind) => env().AI_ENABLED_PROVIDERS.includes(kind);

function isPrivate(ip: string): boolean {
  const v4 = ip.startsWith("::ffff:") ? ip.slice(7) : ip;
  if (isIP(v4) === 4) {
    const [a, b] = v4.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || a >= 224;
  }
  const x = ip.toLowerCase();
  return x === "::1" || x === "::" || /^f[cd]/.test(x) || /^fe[89ab]/.test(x) || x.startsWith("ff");
}

/** Stops the endpoint setting from being used to reach the school's internal network. */
export async function assertEndpointAllowed(baseUrl: string) {
  let u: URL;
  try { u = new URL(baseUrl); } catch { throw badRequest("نشانی API درست نیست.", "bad_endpoint"); }
  if (u.username || u.password || u.search || u.hash) throw badRequest("نشانی API نباید نام کاربری، رمز یا پارامتر داشته باشد.", "bad_endpoint");
  if (env().HOSHYAR_TEST_MODE) return;
  if (u.protocol !== "https:") throw badRequest("نشانی API باید با https شروع شود.", "bad_endpoint");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) ? isPrivate(host) : host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) throw badRequest("نشانی داخلی شبکه مجاز نیست.", "bad_endpoint");
  // With an outbound proxy the name may not resolve here; the proxy then decides.
  const ips = isIP(host) ? [] : await lookup(host, { all: true }).catch(() => []);
  if (ips.some((i) => isPrivate(i.address))) throw badRequest("نشانی داخلی شبکه مجاز نیست.", "bad_endpoint");
}
