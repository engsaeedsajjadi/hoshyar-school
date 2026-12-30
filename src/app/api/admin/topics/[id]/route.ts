import { api } from "@/server/http";
import { deleteTopic, topicPatchSchema, updateTopic } from "@/server/services/curriculum";

export const PATCH = api({ permission: "curriculum.manage", body: topicPatchSchema }, async ({ user, params, body, ip }) => updateTopic(user, params.id, body, ip));
export const DELETE = api({ permission: "curriculum.manage" }, async ({ user, params, ip }) => deleteTopic(user, params.id, ip));
