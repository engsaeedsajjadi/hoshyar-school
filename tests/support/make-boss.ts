/** Test databases only: a senior manager with the password of this test run. */
import { db, pool, schema } from "../../src/server/db";
import { hashPassword } from "../../src/server/crypto";
if (process.env.HOSHYAR_TEST_MODE !== "true") throw new Error("test mode only");
hashPassword(process.env.TEST_BOSS_PASSWORD!).then((passwordHash) => db.insert(schema.users).values({ username: process.env.TEST_BOSS_USER!, fullName: "مدیر آزمایشی", passwordHash, role: "super_admin", mustChangePassword: false })).then(() => pool().end());
