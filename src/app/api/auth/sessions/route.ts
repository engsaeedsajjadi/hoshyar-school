import { api } from "@/server/http";
import { listSessions } from "@/server/services/accounts";

export const GET = api({ permission: null, anyUser: true }, async ({ user }) => ({ sessions: (await listSessions(user!.id)).map((s) => ({ ...s, current: s.id === user!.sessionId })) }));
