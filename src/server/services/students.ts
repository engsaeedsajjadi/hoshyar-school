import { and, asc, count, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { parse as parseCsv } from "csv-parse/sync";
import { z } from "zod";
import { db, schema } from "../db";
import { audit } from "../audit";
import type { CurrentUser } from "../auth";
import { hashPassword, temporaryPassword } from "../crypto";
import { badRequest, conflict, retryDeadlock } from "../errors";
import { deleteStoredFiles } from "../storage";
import { normalizeScript, toLatinDigits } from "@/domain/text";
import { defaultSchoolId, usernameSchema } from "./accounts";
import { assertClass, assertStudent, visibleClasses, visibleStudents } from "./scope";

const { users, students, classes, grades, sessions, files } = schema;

export const studentSchema = z.object({
  fullName: z.string().trim().min(3, "نام و نام خانوادگی را کامل بنویسید.").max(120),
  username: usernameSchema,
  studentNumber: z.string().trim().transform(toLatinDigits).pipe(z.string().regex(/^[A-Za-z0-9-]{1,20}$/, "شناسه دانش‌آموز فقط حرف انگلیسی، عدد و خط تیره می‌پذیرد.")),
  classId: z.uuid().nullable().default(null),
});
export type StudentInput = z.output<typeof studentSchema>;

export const listGrades = () => db.select({ id: grades.id, number: grades.number, title: grades.title }).from(grades).orderBy(grades.number);
export async function gradeSeven() {
  const [g] = await db.select().from(grades).where(eq(grades.number, 7));
  if (!g) throw badRequest("پایه هفتم در پایگاه داده نیست. دستور db:seed را اجرا کنید.", "not_seeded");
  return g;
}

export async function listStudents(user: CurrentUser, q: { search?: string; classId?: string; status?: string; page?: number }) {
  const size = 25, page = q.page ?? 1;
  const term = q.search?.trim();
  const where = and(
    visibleStudents(user),
    q.classId ? eq(students.classId, q.classId) : undefined,
    q.status ? eq(users.status, q.status as "active") : undefined,
    term ? or(ilike(users.fullName, `%${escapeLike(term)}%`), ilike(users.username, `%${escapeLike(term)}%`), ilike(students.studentNumber, `%${escapeLike(toLatinDigits(term))}%`)) : undefined,
  );
  const base = db.select({
    id: students.id, fullName: users.fullName, username: users.username, studentNumber: students.studentNumber, status: users.status,
    classId: students.classId, className: classes.name, gradeTitle: grades.title, lastLoginAt: users.lastLoginAt, createdAt: users.createdAt, initialAssessmentStatus: students.initialAssessmentStatus,
  }).from(students).innerJoin(users, eq(users.id, students.userId)).innerJoin(grades, eq(grades.id, students.gradeId)).leftJoin(classes, eq(classes.id, students.classId));
  const [rows, [{ total }]] = await Promise.all([
    base.where(where).orderBy(asc(users.fullName)).limit(size).offset((page - 1) * size),
    db.select({ total: count() }).from(students).innerJoin(users, eq(users.id, students.userId)).where(where),
  ]);
  return { rows, total, page, pages: Math.max(1, Math.ceil(total / size)) };
}
const escapeLike = (s: string) => s.replace(/[\\%_]/g, "\\$&");

export async function createStudent(actor: CurrentUser, input: StudentInput, ip: string) {
  const cls = input.classId ? await assertClass(actor, input.classId) : null;
  const grade = cls ? { id: cls.gradeId } : await gradeSeven();
  const schoolId = cls?.schoolId ?? actor.schoolId ?? (await defaultSchoolId());
  const password = temporaryPassword(), passwordHash = await hashPassword(password);
  const id = await db.transaction(async (tx) => {
    const [u] = await tx.insert(users).values({ schoolId, username: input.username, fullName: input.fullName, passwordHash, role: "student" }).onConflictDoNothing().returning({ id: users.id });
    if (!u) throw conflict("این نام کاربری قبلاً استفاده شده است.", "username_taken");
    const [s] = await tx.insert(students).values({ userId: u.id, studentNumber: input.studentNumber, gradeId: grade.id, classId: cls?.id ?? null }).onConflictDoNothing().returning({ id: students.id });
    if (!s) throw conflict("این شناسه دانش‌آموز قبلاً ثبت شده است.", "number_taken");
    await audit({ actorId: actor.id, action: "student.created", resourceType: "student", resourceId: s.id, ip }, tx);
    return s.id;
  });
  return { id, username: input.username, password };
}

export const studentPatchSchema = z.object({
  fullName: studentSchema.shape.fullName.optional(),
  username: usernameSchema.optional(),
  studentNumber: studentSchema.shape.studentNumber.optional(),
  classId: z.uuid().nullable().optional(),
  status: z.enum(["active", "disabled", "blocked"]).optional(),
});
export async function updateStudent(actor: CurrentUser, id: string, input: z.output<typeof studentPatchSchema>, ip: string) {
  const s = await assertStudent(actor, id);
  let gradeId: string | undefined;
  if (input.classId) {
    const cls = await assertClass(actor, input.classId);
    if (cls.schoolId !== s.schoolId) throw badRequest("این کلاس در مدرسه دیگری است.");
    gradeId = cls.gradeId;
  }
  await db.transaction(async (tx) => {
    const u = { fullName: input.fullName, username: input.username, status: input.status };
    if (Object.values(u).some((v) => v !== undefined)) await tx.update(users).set(u).where(eq(users.id, s.userId));
    if (input.studentNumber !== undefined || input.classId !== undefined) await tx.update(students).set({ studentNumber: input.studentNumber, classId: input.classId, gradeId }).where(eq(students.id, id));
    if (input.status && input.status !== "active") await tx.delete(sessions).where(eq(sessions.userId, s.userId));
    await audit({ actorId: actor.id, action: "student.updated", resourceType: "student", resourceId: id, metadata: { fields: Object.keys(input), status: input.status }, ip }, tx);
  });
}

/** Removes the account with all its conversations, results and files. */
export async function deleteStudent(actor: CurrentUser, id: string, ip: string) {
  const s = await assertStudent(actor, id);
  const owned = await db.select({ key: files.storageKey }).from(files).where(eq(files.ownerId, s.userId));
  await retryDeadlock(() => db.transaction(async (tx) => {
    await tx.delete(users).where(eq(users.id, s.userId));
    await audit({ actorId: actor.id, action: "student.deleted", resourceType: "student", resourceId: id, ip }, tx);
  }));
  await deleteStoredFiles(owned.map((f) => f.key));
}

// ---------- import from Excel / CSV ----------
const HEADERS: Record<string, keyof StudentInput | "className"> = {};
const alias = (key: keyof StudentInput | "className", ...names: string[]) => names.forEach((n) => (HEADERS[normalizeScript(n).toLowerCase()] = key));
alias("fullName", "نام و نام خانوادگی", "نام کامل", "نام", "full_name", "fullname", "name");
alias("username", "نام کاربری", "username", "user");
alias("studentNumber", "شناسه دانش‌آموز", "شناسه دانش آموز", "شماره دانش‌آموزی", "شناسه", "student_number", "student_id", "id");
alias("className", "کلاس", "class", "class_name");
export const IMPORT_LIMIT = 500;

export async function readSheet(buffer: Buffer, kind: "csv" | "xlsx"): Promise<string[][]> {
  if (kind === "csv") {
    const text = new TextDecoder("utf-8", { fatal: true });
    let s: string;
    try { s = text.decode(buffer); } catch { throw badRequest("فایل CSV باید با کدگذاری UTF-8 ذخیره شود.", "bad_encoding"); }
    const first = s.split(/\r?\n/, 1)[0];
    const delimiter = [",", ";", "\t"].sort((a, b) => first.split(b).length - first.split(a).length)[0];
    return parseCsv(s, { bom: true, delimiter, relax_column_count: true, skip_empty_lines: true, trim: true }) as string[][];
  }
  const { readSheet: readXlsx } = await import("read-excel-file/node");
  const rows = (await readXlsx(buffer)) as unknown[][];
  return rows.map((r) => r.map((c) => (c === null || c === undefined ? "" : String(c).trim())));
}

export type ImportRow = { line: number; ok: boolean; fullName: string; username: string; className: string; errors: string[]; password?: string };

/** With dryRun every row is only checked. Otherwise all rows are created, or none when any row has an error. */
export async function importStudents(actor: CurrentUser, table: string[][], dryRun: boolean, ip: string): Promise<{ rows: ImportRow[]; created: number }> {
  if (table.length < 2) throw badRequest("فایل خالی است یا فقط سرستون دارد.", "empty_file");
  if (table.length - 1 > IMPORT_LIMIT) throw badRequest(`هر بار حداکثر ${IMPORT_LIMIT} دانش‌آموز وارد کنید.`, "too_many_rows");
  const cols = table[0].map((h) => HEADERS[normalizeScript(h).toLowerCase()]);
  for (const need of ["fullName", "username", "studentNumber"] as const) if (!cols.includes(need)) throw badRequest("ستون‌های «نام و نام خانوادگی»، «نام کاربری» و «شناسه دانش‌آموز» لازم است.", "missing_columns");

  const classRows = await db.select().from(classes).where(visibleClasses(actor));
  const classByName = new Map(classRows.map((c) => [normalizeScript(c.name).toLowerCase(), c]));
  const parsed = table.slice(1).map((cells, i) => {
    const get = (k: string) => cells[cols.indexOf(k as never)] ?? "";
    const className = get("className"), cls = classByName.get(normalizeScript(className).toLowerCase());
    const r = studentSchema.safeParse({ fullName: get("fullName"), username: get("username"), studentNumber: get("studentNumber"), classId: cls?.id ?? null });
    const errors = r.success ? [] : [...new Set(r.error.issues.map((x) => x.message))];
    if (className && !cls) errors.push(`کلاس «${className}» پیدا نشد.`);
    return { line: i + 2, data: r.success ? r.data : null, cls, className, fullName: get("fullName"), username: get("username"), errors };
  });
  const names = parsed.flatMap((p) => (p.data ? [p.data.username.toLowerCase()] : [])), numbers = parsed.flatMap((p) => (p.data ? [p.data.studentNumber] : []));
  const [takenNames, takenNumbers] = await Promise.all([
    names.length ? db.select({ v: sql<string>`lower(${users.username})` }).from(users).where(inArray(sql`lower(${users.username})`, names)) : [],
    numbers.length ? db.select({ v: students.studentNumber }).from(students).where(inArray(students.studentNumber, numbers)) : [],
  ]);
  const usedNames = new Set(takenNames.map((x) => x.v)), usedNumbers = new Set(takenNumbers.map((x) => x.v));
  for (const p of parsed) {
    if (!p.data) continue;
    if (usedNames.has(p.data.username.toLowerCase())) p.errors.push("نام کاربری تکراری است.");
    if (usedNumbers.has(p.data.studentNumber)) p.errors.push("شناسه دانش‌آموز تکراری است.");
    usedNames.add(p.data.username.toLowerCase()); usedNumbers.add(p.data.studentNumber);
  }
  const rows: ImportRow[] = parsed.map((p) => ({ line: p.line, ok: !p.errors.length, fullName: p.fullName, username: p.username, className: p.className, errors: p.errors }));
  if (dryRun || rows.some((r) => !r.ok)) return { rows, created: 0 };

  const grade = await gradeSeven(), fallbackSchool = actor.schoolId ?? (await defaultSchoolId());
  const prepared = await Promise.all(parsed.map(async (p) => { const password = temporaryPassword(); return { p, password, hash: await hashPassword(password) }; }));
  await db.transaction(async (tx) => {
    for (const { p, hash } of prepared) {
      const [u] = await tx.insert(users).values({ schoolId: p.cls?.schoolId ?? fallbackSchool, username: p.data!.username, fullName: p.data!.fullName, passwordHash: hash, role: "student" }).returning({ id: users.id });
      await tx.insert(students).values({ userId: u.id, studentNumber: p.data!.studentNumber, classId: p.cls?.id ?? null, gradeId: p.cls?.gradeId ?? grade.id });
    }
    await audit({ actorId: actor.id, action: "student.imported", resourceType: "student", metadata: { count: prepared.length }, ip }, tx);
  });
  prepared.forEach(({ password }, i) => (rows[i].password = password));
  return { rows, created: rows.length };
}

// ---------- classes ----------
export const classSchema = z.object({
  name: z.string().trim().min(1, "نام کلاس را بنویسید.").max(60),
  academicYear: z.string().trim().transform(toLatinDigits).pipe(z.string().regex(/^\d{4}-\d{4}$/, "سال تحصیلی را مثل 1405-1406 بنویسید.")),
});
export async function listClasses(user: CurrentUser) {
  return db.select({ id: classes.id, name: classes.name, academicYear: classes.academicYear, gradeTitle: grades.title, members: sql<number>`(select count(*)::int from ${students} where ${students.classId} = ${classes.id})` })
    .from(classes).innerJoin(grades, eq(grades.id, classes.gradeId)).where(visibleClasses(user)).orderBy(desc(classes.academicYear), classes.name);
}
export async function createClass(actor: CurrentUser, input: z.output<typeof classSchema>, ip: string) {
  const grade = await gradeSeven();
  const [c] = await db.insert(classes).values({ ...input, gradeId: grade.id, schoolId: actor.schoolId ?? (await defaultSchoolId()) }).onConflictDoNothing().returning({ id: classes.id });
  if (!c) throw conflict("کلاسی با این نام در این سال تحصیلی هست.");
  await audit({ actorId: actor.id, action: "class.created", resourceType: "class", resourceId: c.id, ip });
  return c;
}
export async function updateClass(actor: CurrentUser, id: string, input: Partial<z.output<typeof classSchema>>, ip: string) {
  await assertClass(actor, id);
  await db.update(classes).set(input).where(eq(classes.id, id));
  await audit({ actorId: actor.id, action: "class.updated", resourceType: "class", resourceId: id, ip });
}
export async function deleteClass(actor: CurrentUser, id: string, ip: string) {
  await assertClass(actor, id);
  const [{ n }] = await db.select({ n: count() }).from(students).where(eq(students.classId, id));
  if (n) throw conflict("این کلاس دانش‌آموز دارد. اول آن‌ها را به کلاس دیگری ببرید.", "class_not_empty");
  await db.delete(classes).where(eq(classes.id, id));
  await audit({ actorId: actor.id, action: "class.deleted", resourceType: "class", resourceId: id, ip });
}
