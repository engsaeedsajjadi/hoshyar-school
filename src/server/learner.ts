import type { CurrentUser } from "./auth";
import { forbidden } from "./errors";
/** The student identity of a request. It comes from the session only; no route accepts a student id from a student. */
export function learner(user: CurrentUser): CurrentUser & { studentId: string; gradeId: string } {
  if (!user.studentId || !user.gradeId) throw forbidden();
  return user as CurrentUser & { studentId: string; gradeId: string };
}
