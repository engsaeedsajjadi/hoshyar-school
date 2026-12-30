export type Role = "super_admin" | "admin" | "supervisor" | "student";
export const ROLE_LABELS: Record<Role, string> = { super_admin: "مدیر ارشد", admin: "مدیر", supervisor: "ناظر", student: "دانش‌آموز" };

export type Permission =
  | "learn" | "reports.read" | "students.manage" | "classes.manage" | "curriculum.manage" | "questions.manage"
  | "assignments.manage" | "grading.review" | "agents.manage" | "usage.read" | "safety.review"
  | "providers.manage" | "staff.manage" | "settings.manage" | "audit.read" | "safety.read_message";

const ADMIN: Permission[] = [
  "reports.read", "students.manage", "classes.manage", "curriculum.manage", "questions.manage",
  "assignments.manage", "grading.review", "agents.manage", "usage.read", "safety.review",
];
const MATRIX: Record<Role, Permission[]> = {
  student: ["learn"],
  supervisor: ["reports.read"],
  admin: ADMIN,
  super_admin: [...ADMIN, "providers.manage", "staff.manage", "settings.manage", "audit.read", "safety.read_message"],
};
export const can = (role: Role, p: Permission) => MATRIX[role]?.includes(p) ?? false;
