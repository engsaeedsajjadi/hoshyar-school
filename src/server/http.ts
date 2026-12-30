import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { can, type Permission } from "@/domain/permissions";
import { clientIp, currentUser, type CurrentUser } from "./auth";
import { env } from "./env";
import { AppError, forbidden, isUniqueViolation } from "./errors";
import { enforce } from "./rate-limit";

const MAX_JSON = 1_000_000;

type Options<B extends z.ZodType, Q extends z.ZodType, P extends Permission | null> = {
  /** null: open to visitors who are not signed in */
  permission: P;
  /** any signed-in user, whatever the role */
  anyUser?: boolean;
  body?: B;
  query?: Q;
  limit?: { name: string; max: number; windowSec: number };
  /** the only calls allowed while a temporary password is still in use */
  duringPasswordChange?: boolean;
};
type Ctx<B, Q, U> = { req: NextRequest; user: U; body: B; query: Q; params: Record<string, string>; ip: string };

/** Every API route goes through here: origin check, authentication, authorisation, rate limit, validation, error shape. */
export function api<B extends z.ZodType = z.ZodUndefined, Q extends z.ZodType = z.ZodUndefined, P extends Permission | null = Permission>(
  opts: Options<B, Q, P>,
  handler: (ctx: Ctx<z.output<B>, z.output<Q>, P extends null ? CurrentUser | null : CurrentUser>) => Promise<unknown>,
) {
  return async (req: NextRequest, context: { params: Promise<object> }): Promise<Response> => {
    const ip = clientIp(req.headers);
    try {
      if (req.method !== "GET" && req.method !== "HEAD") assertSameOrigin(req);
      const user = await currentUser();
      if (opts.permission !== null || opts.anyUser) {
        if (!user) throw new AppError(401, "unauthenticated", "ابتدا وارد شوید.");
        if (user.mustChangePassword && !opts.duringPasswordChange) throw new AppError(403, "password_change_required", "ابتدا رمز عبور خود را عوض کنید.");
        if (opts.permission && !can(user.role, opts.permission)) throw forbidden();
      }
      const who = user?.id ?? ip;
      const limit = opts.limit ?? (req.method === "GET" ? { name: "read", max: 300, windowSec: 60 } : { name: "write", max: 120, windowSec: 60 });
      await enforce(`${limit.name}:${who}`, limit.max, limit.windowSec);

      let body: unknown;
      if (opts.body) {
        if (Number(req.headers.get("content-length") ?? 0) > MAX_JSON) throw new AppError(413, "too_large", "حجم درخواست زیاد است.");
        const text = await req.text();
        if (text.length > MAX_JSON) throw new AppError(413, "too_large", "حجم درخواست زیاد است.");
        let json: unknown;
        try { json = text ? JSON.parse(text) : {}; } catch { throw new AppError(400, "invalid_json", "قالب درخواست درست نیست."); }
        body = validate(opts.body, json);
      }
      const query = opts.query ? validate(opts.query, Object.fromEntries(req.nextUrl.searchParams)) : undefined;
      const params = ((await context.params) ?? {}) as Record<string, string>;
      for (const [k, v] of Object.entries(params)) if (/id$/i.test(k) && !UUID.test(v)) throw new AppError(404, "not_found", "مورد پیدا نشد.");

      const result = await handler({ req, user: user as never, body: body as never, query: query as never, params, ip });
      if (result instanceof Response) return result;
      return NextResponse.json(result ?? { ok: true }, { headers: { "Cache-Control": "no-store" } });
    } catch (e) {
      return errorResponse(e, req);
    }
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validate<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  const issues = r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
  throw new AppError(422, "invalid_input", issues[0]?.message ?? "ورودی درست نیست.", issues);
}

/** CSRF: browsers always send Origin on writes, so a missing or foreign one is refused. */
function assertSameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  const site = req.headers.get("sec-fetch-site");
  const allowed = new Set([new URL(env().APP_URL).host, req.headers.get("host") ?? ""]);
  let host = "";
  try { host = origin ? new URL(origin).host : ""; } catch { /* opaque origin */ }
  if (!host || !allowed.has(host) || (site && site !== "same-origin")) throw new AppError(403, "bad_origin", "این درخواست از خود سامانه نیامده است.");
}

export function errorResponse(e: unknown, req?: NextRequest): Response {
  if (e instanceof AppError) return NextResponse.json({ error: { code: e.code, message: e.message, details: e.details } }, { status: e.status, headers: { "Cache-Control": "no-store" } });
  if (isUniqueViolation(e)) return NextResponse.json({ error: { code: "duplicate", message: "این مورد از قبل وجود دارد." } }, { status: 409 });
  const err = e as Error & { cause?: Error };
  // Drizzle puts query parameters in the message; log the cause only, so no personal data reaches the log.
  console.error(`[api] ${req?.method} ${req?.nextUrl.pathname}:`, err?.cause?.message ?? err?.name, err?.cause ? "" : err?.stack?.split("\n").slice(0, 4).join("\n"));
  return NextResponse.json({ error: { code: "internal", message: "خطایی در سامانه رخ داد. دوباره امتحان کنید." } }, { status: 500 });
}
