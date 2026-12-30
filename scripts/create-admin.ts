/**
 * Creates the first senior manager. There is no built-in account or password.
 *   npm run admin:create -- --username ali --name "علی رضایی"
 * prints a random one-time password once; it must be changed at the first sign-in.
 */
import "./load-env";
import { parseArgs } from "node:util";
import { eq, sql } from "drizzle-orm";
import { db, pool, schema } from "../src/server/db";
import { audit } from "../src/server/audit";
import { hashPassword, temporaryPassword } from "../src/server/crypto";
import { usernameSchema } from "../src/server/services/accounts";

async function main() {
  const { values: a } = parseArgs({ options: { username: { type: "string" }, name: { type: "string" }, reset: { type: "boolean", default: false } } });
  if (!a.username || (!a.name && !a.reset)) throw new Error('نمونه: npm run admin:create -- --username ali --name "علی رضایی"');
  const username = usernameSchema.parse(a.username), password = temporaryPassword(), passwordHash = await hashPassword(password);
  const [old] = await db.select().from(schema.users).where(eq(sql`lower(${schema.users.username})`, username.toLowerCase()));
  if (old) {
    if (!a.reset || old.role !== "super_admin") throw new Error("این نام کاربری هست. برای رمز تازه مدیر ارشد، ‎--reset را اضافه کنید.");
    await db.update(schema.users).set({ passwordHash, mustChangePassword: true, status: "active", lockedUntil: null }).where(eq(schema.users.id, old.id));
    await db.delete(schema.sessions).where(eq(schema.sessions.userId, old.id));
    await audit({ actorId: null, action: "admin.reset_from_console", resourceType: "user", resourceId: old.id });
  } else {
    const [u] = await db.insert(schema.users).values({ username, fullName: a.name!, passwordHash, role: "super_admin" }).returning({ id: schema.users.id });
    await audit({ actorId: null, action: "admin.created_from_console", resourceType: "user", resourceId: u.id });
  }
  console.log(`\nusername: ${username}\none-time password: ${password}\n\nاین رمز فقط همین یک بار نشان داده می‌شود و در اولین ورود باید عوض شود.\n`);
}
main().then(() => pool().end(), async (e) => { console.error((e as Error).message); await pool().end().catch(() => {}); process.exit(1); });
