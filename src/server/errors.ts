export class AppError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) { super(message); }
}
export const notFound = (what = "مورد") => new AppError(404, "not_found", `${what} پیدا نشد.`);
export const forbidden = () => new AppError(403, "forbidden", "اجازه این کار را ندارید.");
export const badRequest = (message: string, code = "bad_request") => new AppError(400, code, message);
export const conflict = (message: string, code = "conflict") => new AppError(409, code, message);

/** Postgres unique violation, also when Drizzle has wrapped the driver error */
export function isUniqueViolation(e: unknown): boolean {
  const x = e as { code?: string; cause?: { code?: string } };
  return x?.code === "23505" || x?.cause?.code === "23505";
}

/** Repeats a transaction that lost a deadlock, for example a deletion that met a background write. */
export async function retryDeadlock<T>(run: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await run(); } catch (e) {
      const code = (e as { code?: string; cause?: { code?: string } }).cause?.code ?? (e as { code?: string }).code;
      if (i >= 3 || (code !== "40P01" && code !== "40001")) throw e;
      await new Promise((r) => setTimeout(r, 50 * 2 ** i + Math.random() * 50));
    }
  }
}
