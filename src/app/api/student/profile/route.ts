import { api } from "@/server/http";
import { learner } from "@/server/learner";
import { studentSelf } from "@/server/services/student-home";

export const GET = api({ permission: "learn" }, async ({ user }) => studentSelf(learner(user)));
