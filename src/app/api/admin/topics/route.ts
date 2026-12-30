import { api } from "@/server/http";
import { createTopic, topicSchema } from "@/server/services/curriculum";

export const POST = api({ permission: "curriculum.manage", body: topicSchema }, async ({ user, body, ip }) => createTopic(user, body, ip));
