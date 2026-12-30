import "./load-env";
import { pool } from "../src/server/db";
import { runRetention } from "../src/server/services/maintenance";
runRetention().then((r) => { console.log("retention:", JSON.stringify(r)); return pool().end(); }, (e) => { console.error((e as Error).message); process.exit(1); });
