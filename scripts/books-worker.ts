/** Textbook jobs outside the web server:  npm run books:work   (one round)   or   npm run books:work -- --loop   (the worker container) */
import "./load-env";
import { pool } from "../src/server/db";
import { runJobs, scheduleChecks } from "../src/server/textbooks/jobs";

const loop = process.argv.includes("--loop");
let stop = false;
for (const s of ["SIGTERM", "SIGINT"] as const) process.on(s, () => { stop = true; });
async function main() {
  do {
    try { const scheduled = await scheduleChecks(), ran = await runJobs({ budgetMs: 170_000 }); if (ran || scheduled || !loop) console.log(`books: scheduled ${scheduled}, ran ${ran}`); }
    // The database may be restarting; the next round tries again. The jobs themselves are safe in their rows.
    catch (e) { if (!loop) throw e; console.error("books:", (e as Error).message); }
    for (let i = 0; loop && !stop && i < 30; i++) await new Promise((r) => setTimeout(r, 1000));
  } while (loop && !stop);
}
main().then(() => pool().end(), async (e) => { console.error((e as Error).message); await pool().end().catch(() => {}); process.exit(1); });
