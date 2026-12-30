import { api } from "@/server/http";
import { learner } from "@/server/learner";
import { teacherCards } from "@/server/services/student-home";

export const GET = api({ permission: "learn" }, async ({ user }) => ({ teachers: await teacherCards(learner(user)) }));
