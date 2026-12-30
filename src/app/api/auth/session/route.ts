import { api } from "@/server/http";

export const GET = api({ permission: null }, async ({ user }) => ({ user: user && { username: user.username, fullName: user.fullName, role: user.role, mustChangePassword: user.mustChangePassword } }));
