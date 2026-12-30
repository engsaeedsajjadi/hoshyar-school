import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import { db, schema } from "../db";
import type { CurrentUser } from "../auth";
import { notFound } from "../errors";

const { students, users, classes, classSupervisors } = schema;

/** The only students this member of staff may see. Every staff query on student data must include it. */
export function visibleStudents(user: CurrentUser): SQL {
  switch (user.role) {
    case "super_admin": return sql`true`;
    case "admin": return user.schoolId ? sql`${students.userId} in (select ${users.id} from ${users} where ${users.schoolId} = ${user.schoolId})` : sql`false`;
    case "supervisor": return inArray(students.classId, db.select({ id: classSupervisors.classId }).from(classSupervisors).where(eq(classSupervisors.userId, user.id)));
    case "student": return user.studentId ? eq(students.id, user.studentId) : sql`false`;
  }
}
export function visibleClasses(user: CurrentUser): SQL {
  switch (user.role) {
    case "super_admin": return sql`true`;
    case "admin": return user.schoolId ? eq(classes.schoolId, user.schoolId) : sql`false`;
    case "supervisor": return inArray(classes.id, db.select({ id: classSupervisors.classId }).from(classSupervisors).where(eq(classSupervisors.userId, user.id)));
    case "student": return sql`false`;
  }
}

/** Loads a student or answers 404, also when it exists but lies outside the caller's scope. */
export async function assertStudent(user: CurrentUser, studentId: string) {
  const [row] = await db.select({
    id: students.id, userId: users.id, fullName: users.fullName, username: users.username, studentNumber: students.studentNumber,
    status: users.status, gradeId: students.gradeId, classId: students.classId, className: classes.name, schoolId: users.schoolId,
    createdAt: users.createdAt, lastLoginAt: users.lastLoginAt, mustChangePassword: users.mustChangePassword, initialAssessmentStatus: students.initialAssessmentStatus,
  }).from(students).innerJoin(users, eq(users.id, students.userId)).leftJoin(classes, eq(classes.id, students.classId))
    .where(and(eq(students.id, studentId), visibleStudents(user)));
  if (!row) throw notFound("دانش‌آموز");
  return row;
}
export async function assertClass(user: CurrentUser, classId: string) {
  const [row] = await db.select().from(classes).where(and(eq(classes.id, classId), visibleClasses(user)));
  if (!row) throw notFound("کلاس");
  return row;
}
