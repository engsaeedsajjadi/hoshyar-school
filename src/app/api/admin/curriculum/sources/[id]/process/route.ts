import { after } from "next/server";
import { api } from "@/server/http";
import { conflict } from "@/server/errors";
import { processSource, sourceDetail } from "@/server/services/sources";
import { importBook, runJobs } from "@/server/textbooks/jobs";

export const maxDuration = 300;
export const POST = api({ permission: "curriculum.manage", limit: { name: "process", max: 20, windowSec: 300 } }, async ({ user, params }) => {
  const { source: s } = await sourceDetail(params.id);
  if (s.sourceVersion === null) { after(() => processSource(params.id)); return; }
  if (s.approvalStatus === "approved") throw conflict("این کتاب تأیید شده است. اول آن را از تأیید خارج کنید.", "approved_locked");
  await importBook({ sourceId: s.id, subjectId: s.subjectId, gradeId: s.gradeId, academicYear: s.academicYear!, userId: user.id, fresh: true });
  after(() => runJobs());
});
