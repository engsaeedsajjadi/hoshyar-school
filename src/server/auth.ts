import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq, gt, lt, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { env } from "./env";
import { newToken, sha256 } from "./crypto";
import { can, type Permission, type Role } from "@/domain/permissions";

const { sessions, users, students, grades } = schema;
const STAFF_HOURS = 12, STUDENT_DAYS = 14;

export type CurrentUser = {
  id: string; username: string; fullName: string; role: Role; schoolId: string | null; mustChangePassword: boolean;
  sessionId: string; studentId: string | null; gradeId: string | null; gradeTitle: string | null; classId: string | null;
};

export const secureCookies = () => env().APP_URL.startsWith("https://");
/** __Host- pins the cookie to this exact host; browsers allow the prefix only with Secure. */
export const cookieName = () => (secureCookies() ? "__Host-hoshyar" : "hoshyar");

export async function createSession(user: { id: string; role: Role }, meta: { ip: string; userAgent: string }) {
  const token = newToken();
  const maxAge = user.role === "student" ? STUDENT_DAYS * 86_400 : STAFF_HOURS * 3600;
  await db.insert(sessions).values({ userId: user.id, tokenHash: sha256(token), ip: meta.ip, userAgent: meta.userAgent.slice(0, 300), expiresAt: new Date(Date.now() + maxAge * 1000) });
  (await cookies()).set(cookieName(), token, { httpOnly: true, secure: secureCookies(), sameSite: "lax", path: "/", maxAge });
}

export async function destroySession(sessionId: string) {
  await db.delete(sessions).where(eq(sessions.id, sessionId));
  (await cookies()).delete({ name: cookieName(), path: "/", secure: secureCookies() });
}

export const currentUser = cache(async (): Promise<CurrentUser | null> => {
  const token = (await cookies()).get(cookieName())?.value;
  if (!token) return null;
  const [row] = await db.select({
    id: users.id, username: users.username, fullName: users.fullName, role: users.role, schoolId: users.schoolId,
    mustChangePassword: users.mustChangePassword, sessionId: sessions.id, lastSeenAt: sessions.lastSeenAt,
    studentId: students.id, gradeId: students.gradeId, gradeTitle: grades.title, classId: students.classId,
  }).from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .leftJoin(students, eq(students.userId, users.id))
    .leftJoin(grades, eq(grades.id, students.gradeId))
    .where(and(eq(sessions.tokenHash, sha256(token)), gt(sessions.expiresAt, new Date()), eq(users.status, "active")));
  if (!row) return null;
  const { lastSeenAt, ...user } = row;
  if (Date.now() - lastSeenAt.getTime() > 5 * 60_000) await db.update(sessions).set({ lastSeenAt: sql`now()` }).where(eq(sessions.id, row.sessionId));
  return user;
});

export const purgeExpiredSessions = () => db.delete(sessions).where(lt(sessions.expiresAt, new Date()));

export const homeFor = (role: Role) => (role === "student" ? "/dashboard" : "/admin");

/** Guard for server-rendered pages. API routes have their own guard in http.ts. */
export async function requirePage(permission: Permission): Promise<CurrentUser> {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  if (!can(user.role, permission)) redirect(homeFor(user.role));
  return user;
}

export async function requireStudentPage(): Promise<CurrentUser & { studentId: string; gradeId: string }> {
  const user = await requirePage("learn");
  if (!user.studentId || !user.gradeId) redirect("/login");
  return user as CurrentUser & { studentId: string; gradeId: string };
}

export async function requestMeta() {
  const h = await headers();
  return { ip: clientIp(h), userAgent: h.get("user-agent") ?? "" };
}
export function clientIp(h: Headers): string {
  const chain = (h.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  // Behind one trusted proxy the last hop is the one the proxy itself saw.
  return (env().TRUST_PROXY ? chain[chain.length - 1] : chain[0]) ?? "unknown";
}
