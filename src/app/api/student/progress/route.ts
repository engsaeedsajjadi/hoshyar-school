import { api } from "@/server/http";
import { learner } from "@/server/learner";
import { reportCard } from "@/server/services/reports";

export const GET = api({ permission: "learn" }, async ({ user }) => { const l = learner(user); return reportCard(l.studentId, l.gradeId); });
