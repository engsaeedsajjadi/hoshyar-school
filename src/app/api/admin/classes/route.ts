import { api } from "@/server/http";
import { classSchema, createClass, listClasses } from "@/server/services/students";

export const GET = api({ permission: "reports.read" }, async ({ user }) => ({ classes: await listClasses(user) }));
export const POST = api({ permission: "classes.manage", body: classSchema }, async ({ user, body, ip }) => createClass(user, body, ip));
