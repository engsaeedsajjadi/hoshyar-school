import { after } from "next/server";
import { api } from "@/server/http";
import { runJobs } from "@/server/textbooks/jobs";

export const maxDuration = 300;
/** The open admin page calls this while work is due, so that a host without a permanent worker also makes progress. */
export const POST = api({ permission: "curriculum.manage", limit: { name: "book-run", max: 30, windowSec: 60 } }, async () => { after(() => runJobs()); });
