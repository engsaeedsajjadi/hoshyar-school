import { and, desc, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../db";
import { audit } from "../audit";
import { createSession, type CurrentUser } from "../auth";
import { hashPassword, newToken, temporaryPassword, verifyPassword } from "../crypto";
import { AppError, badRequest, forbidden, notFound } from "../errors";
import { clear, enforce, hit, peek } from "../rate-limit";
import { toLatinDigits } from "@/domain/text";
import { visibleStudents } from "./scope";

const { users, sessions, passwordResetRequests, students } = schema;

export const usernameSchema = z.string().trim().transform(toLatinDigits)
  .pipe(z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,31}$/, "نام کاربری باید ۳ تا ۳۲ حرف انگلیسی، عدد، نقطه یا خط تیره باشد."));
export const newPasswordSchema = z.string().min(10, "رمز عبور باید دست‌کم ۱۰ نویسه باشد.").max(128, "رمز عبور خیلی بلند است.")
  .refine((p) => new Set(p).size >= 5, "رمز عبور خیلی ساده است.")
  .refine((p) => !/^(?:1234567890|0123456789|password|qwertyuiop)/i.test(p), "این رمز عبور خیلی رایج است.");

const WINDOW = 15 * 60, PER_DEVICE = 5, PER_ACCOUNT = 20;
// Verified against when the username is unknown, so that both cases take the same time.
let dummyHash: Promise<string> | undefined;

export async function login(input: { username: string; password: string }, meta: { ip: string; userAgent: string }) {
  const name = toLatinDigits(input.username.trim()).toLowerCase();
  const device = `login:${name}:${meta.ip}`, account = `login:${name}`;
  await enforce(`login-ip:${meta.ip}`, 100, WINDOW);
  if ((await peek(device, WINDOW)) >= PER_DEVICE || (await peek(account, WINDOW)) >= PER_ACCOUNT)
    throw new AppError(429, "login_locked", "تلاش‌های ناموفق زیاد شد. ۱۵ دقیقه دیگر دوباره امتحان کنید یا از مدیر کمک بگیرید.");

  const [user] = await db.select().from(users).where(eq(sql`lower(${users.username})`, name));
  dummyHash ??= hashPassword(newToken());
  const ok = await verifyPassword(user?.passwordHash ?? (await dummyHash), input.password);
  if (!user || !ok) {
    await hit(device, WINDOW);
    const total = await hit(account, WINDOW);
    if (user) await db.update(users).set({ failedLoginCount: sql`${users.failedLoginCount} + 1`, ...(total >= PER_ACCOUNT ? { lockedUntil: new Date(Date.now() + WINDOW * 1000) } : {}) }).where(eq(users.id, user.id));
    await audit({ actorId: user?.id ?? null, action: "auth.login_failed", resourceType: "user", resourceId: user?.id, ip: meta.ip });
    throw new AppError(401, "bad_credentials", "نام کاربری یا رمز عبور درست نیست.");
  }
  if (user.status !== "active") {
    await audit({ actorId: user.id, action: "auth.login_blocked", resourceType: "user", resourceId: user.id, ip: meta.ip });
    throw new AppError(403, "account_inactive", "این حساب فعال نیست. با مدیر مدرسه صحبت کنید.");
  }
  await clear(device);
  await db.update(users).set({ lastLoginAt: new Date(), failedLoginCount: 0, lockedUntil: null }).where(eq(users.id, user.id));
  await createSession(user, meta);
  await audit({ actorId: user.id, action: "auth.login", resourceType: "user", resourceId: user.id, ip: meta.ip });
  return { role: user.role, mustChangePassword: user.mustChangePassword };
}

export async function changePassword(user: CurrentUser, input: { currentPassword: string; newPassword: string }, ip: string) {
  await enforce(`change-password:${user.id}`, 10, WINDOW);
  const [row] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, user.id));
  if (!(await verifyPassword(row.hash, input.currentPassword))) throw badRequest("رمز عبور فعلی درست نیست.", "bad_current_password");
  if (input.currentPassword === input.newPassword) throw badRequest("رمز جدید باید با رمز قبلی فرق داشته باشد.", "same_password");
  if (input.newPassword.toLowerCase().includes(user.username.toLowerCase())) throw badRequest("رمز عبور نباید نام کاربری را در خود داشته باشد.", "weak_password");
  await db.update(users).set({ passwordHash: await hashPassword(input.newPassword), mustChangePassword: false }).where(eq(users.id, user.id));
  await db.delete(sessions).where(and(eq(sessions.userId, user.id), ne(sessions.id, user.sessionId)));
  await audit({ actorId: user.id, action: "auth.password_changed", resourceType: "user", resourceId: user.id, ip });
}

/** Sets a one-time password, ends every session, and returns the password so the manager can hand it over once. */
export async function setTemporaryPassword(actor: CurrentUser, userId: string, ip: string): Promise<string> {
  const password = temporaryPassword();
  await db.update(users).set({ passwordHash: await hashPassword(password), mustChangePassword: true, failedLoginCount: 0, lockedUntil: null }).where(eq(users.id, userId));
  await db.delete(sessions).where(eq(sessions.userId, userId));
  await audit({ actorId: actor.id, action: "user.password_reset", resourceType: "user", resourceId: userId, ip });
  return password;
}

/** Always answers the same, whether or not the username exists. */
export async function requestPasswordReset(username: string, ip: string) {
  await enforce(`forgot:${ip}`, 10, 3600);
  const name = toLatinDigits(username.trim()).toLowerCase();
  const [user] = await db.select({ id: users.id, role: users.role }).from(users).where(and(eq(sql`lower(${users.username})`, name), eq(users.status, "active")));
  if (!user || user.role === "super_admin") return;
  await db.insert(passwordResetRequests).values({ userId: user.id }).onConflictDoNothing();
  await audit({ actorId: null, action: "auth.reset_requested", resourceType: "user", resourceId: user.id, ip });
}

export async function listResetRequests(actor: CurrentUser) {
  return db.select({ id: passwordResetRequests.id, createdAt: passwordResetRequests.createdAt, fullName: users.fullName, username: users.username, role: users.role })
    .from(passwordResetRequests).innerJoin(users, eq(users.id, passwordResetRequests.userId)).leftJoin(students, eq(students.userId, users.id))
    .where(and(eq(passwordResetRequests.status, "pending"), actor.role === "super_admin" ? undefined : and(eq(users.role, "student"), visibleStudents(actor))))
    .orderBy(passwordResetRequests.createdAt);
}
export async function resolveResetRequest(actor: CurrentUser, id: string, approve: boolean, ip: string) {
  const open = (await listResetRequests(actor)).find((r) => r.id === id);
  if (!open) throw notFound("درخواست");
  const [row] = await db.update(passwordResetRequests).set({ status: approve ? "approved" : "rejected", resolvedAt: new Date(), resolvedBy: actor.id })
    .where(and(eq(passwordResetRequests.id, id), eq(passwordResetRequests.status, "pending"))).returning({ userId: passwordResetRequests.userId });
  if (!row) throw notFound("درخواست");
  if (!approve) { await audit({ actorId: actor.id, action: "user.reset_rejected", resourceType: "user", resourceId: row.userId, ip }); return { password: null }; }
  return { password: await setTemporaryPassword(actor, row.userId, ip), username: open.username };
}

export const listSessions = (userId: string) =>
  db.select({ id: sessions.id, ip: sessions.ip, userAgent: sessions.userAgent, createdAt: sessions.createdAt, lastSeenAt: sessions.lastSeenAt })
    .from(sessions).where(and(eq(sessions.userId, userId), sql`${sessions.expiresAt} > now()`)).orderBy(desc(sessions.lastSeenAt));

export async function revokeSession(user: CurrentUser, sessionId: string) {
  const r = await db.delete(sessions).where(and(eq(sessions.id, sessionId), eq(sessions.userId, user.id))).returning({ id: sessions.id });
  if (!r.length) throw notFound("نشست");
}

// ---------- staff accounts ----------
export const staffSchema = z.object({
  fullName: z.string().trim().min(3, "نام و نام خانوادگی را کامل بنویسید.").max(120),
  username: usernameSchema,
  role: z.enum(["super_admin", "admin", "supervisor"]),
});
const { classSupervisors, classes, schools } = schema;

export async function defaultSchoolId(): Promise<string> {
  const [s] = await db.select({ id: schools.id }).from(schools).orderBy(schools.createdAt).limit(1);
  if (!s) throw new AppError(500, "not_seeded", "داده‌های پایه نصب نشده است. دستور db:seed را اجرا کنید.");
  return s.id;
}
export async function listStaff() {
  const rows = await db.select({ id: users.id, fullName: users.fullName, username: users.username, role: users.role, status: users.status, lastLoginAt: users.lastLoginAt })
    .from(users).where(ne(users.role, "student")).orderBy(users.role, users.fullName);
  const links = await db.select({ userId: classSupervisors.userId, classId: classes.id, name: classes.name }).from(classSupervisors).innerJoin(classes, eq(classes.id, classSupervisors.classId));
  return rows.map((r) => ({ ...r, classes: links.filter((l) => l.userId === r.id).map(({ classId, name }) => ({ id: classId, name })) }));
}
export async function createStaff(actor: CurrentUser, input: z.output<typeof staffSchema>, ip: string) {
  const password = temporaryPassword();
  const [row] = await db.insert(users).values({ ...input, schoolId: input.role === "super_admin" ? null : actor.schoolId ?? (await defaultSchoolId()), passwordHash: await hashPassword(password) }).returning({ id: users.id });
  await audit({ actorId: actor.id, action: "staff.created", resourceType: "user", resourceId: row.id, metadata: { role: input.role }, ip });
  return { id: row.id, username: input.username, password };
}
export async function updateStaff(actor: CurrentUser, id: string, input: { fullName?: string; status?: "active" | "disabled" | "blocked"; classIds?: string[] }, ip: string) {
  if (id === actor.id && input.status && input.status !== "active") throw forbidden();
  const [row] = await db.select().from(users).where(and(eq(users.id, id), ne(users.role, "student")));
  if (!row) throw notFound("کاربر");
  await db.transaction(async (tx) => {
    const { classIds, ...fields } = input;
    if (Object.keys(fields).length) await tx.update(users).set(fields).where(eq(users.id, id));
    if (input.status && input.status !== "active") await tx.delete(sessions).where(eq(sessions.userId, id));
    if (classIds) {
      if (row.role !== "supervisor") throw badRequest("کلاس فقط به ناظر داده می‌شود.");
      await tx.delete(classSupervisors).where(eq(classSupervisors.userId, id));
      if (classIds.length) await tx.insert(classSupervisors).values(classIds.map((classId) => ({ classId, userId: id })));
    }
    await audit({ actorId: actor.id, action: "staff.updated", resourceType: "user", resourceId: id, metadata: { status: input.status, classes: classIds?.length }, ip }, tx);
  });
}
