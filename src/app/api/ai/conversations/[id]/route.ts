import { api } from "@/server/http";
import { learner } from "@/server/learner";
import { conversationView, deleteConversation } from "@/server/services/student-home";

export const GET = api({ permission: "learn" }, async ({ user, params }) => conversationView(learner(user).studentId, params.id));
export const DELETE = api({ permission: "learn" }, async ({ user, params }) => deleteConversation(learner(user).studentId, params.id));
