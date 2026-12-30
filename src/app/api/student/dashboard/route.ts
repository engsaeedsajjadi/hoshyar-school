import { api } from "@/server/http";
import { learner } from "@/server/learner";
import { dashboard } from "@/server/services/student-home";

export const GET = api({ permission: "learn" }, async ({ user }) => dashboard(learner(user)));
