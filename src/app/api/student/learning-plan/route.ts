import { api } from "@/server/http";
import { learner } from "@/server/learner";
import { listSubjects, planWithProgress, weeklyPlan } from "@/server/services/learning";

export const GET = api({ permission: "learn" }, async ({ user }) => { const l = learner(user); return { items: await planWithProgress(l.studentId, l.gradeId) }; });

/** Builds this week's plan again from the current state of the learning memory. */
export const POST = api({ permission: "learn", limit: { name: "plan", max: 10, windowSec: 60 } }, async ({ user }) => {
  const l = learner(user);
  for (const s of await listSubjects()) await weeklyPlan(l.studentId, l.gradeId, s, { rebuild: true });
  return { items: await planWithProgress(l.studentId, l.gradeId) };
});
