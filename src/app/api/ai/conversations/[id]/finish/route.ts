import { after } from "next/server";
import { api } from "@/server/http";
import { learner } from "@/server/learner";
import { ownConversation, updateMemory } from "@/server/ai/orchestrator";

export const maxDuration = 120;

/** End of a class: folds the rest of the conversation into the learning memory. */
export const POST = api({ permission: "learn", limit: { name: "finish", max: 10, windowSec: 60 } }, async ({ user, params }) => {
  const l = learner(user), c = await ownConversation(l.studentId, params.id);
  after(() => updateMemory({ studentId: l.studentId, gradeId: l.gradeId, userId: l.id }, c.id, { force: true }));
  return { topicId: c.topicId };
});
