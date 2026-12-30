import { after } from "next/server";
import { api } from "@/server/http";
import { retryJob, runJobs } from "@/server/textbooks/jobs";

export const maxDuration = 300;
export const POST = api({ permission: "curriculum.manage", limit: { name: "book-sync", max: 20, windowSec: 600 } }, async ({ user, params, ip }) => { await retryJob(user, params.id, ip); after(() => runJobs()); });
