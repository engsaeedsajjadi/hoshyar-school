import { z } from "zod";
import { api } from "@/server/http";
import { orderTopics } from "@/server/services/curriculum";

export const PUT = api({ permission: "curriculum.manage", body: z.object({ topicIds: z.array(z.uuid()).max(100) }) }, async ({ user, params, body, ip }) => orderTopics(user, params.id, body.topicIds, ip));
