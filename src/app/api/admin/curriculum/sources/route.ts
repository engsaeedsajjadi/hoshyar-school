import { after } from "next/server";
import { api } from "@/server/http";
import { importBook, runJobs } from "@/server/textbooks/jobs";
import { completeUpload, listSources, processSource, sourceMetaSchema } from "@/server/services/sources";

export const maxDuration = 300;
export const GET = api({ permission: "curriculum.manage" }, async () => ({ sources: await listSources() }));
/** Last step of an upload: checks and stores the file, then reads it after the response has been sent. */
export const POST = api({ permission: "curriculum.manage", body: sourceMetaSchema }, async ({ user, body, ip }) => {
  const s = await completeUpload(user, body, ip);
  if (s.book) { await importBook({ sourceId: s.id, ...s.book, userId: user.id }); after(() => runJobs()); }
  else after(() => processSource(s.id));
  return { id: s.id, book: !!s.book };
});
