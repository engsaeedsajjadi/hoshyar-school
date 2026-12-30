import { api } from "@/server/http";
import { revokeSession } from "@/server/services/accounts";

export const DELETE = api({ permission: null, anyUser: true }, async ({ user, params }) => revokeSession(user!, params.sessionId));
