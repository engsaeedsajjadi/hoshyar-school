import { api } from "@/server/http";
import { AppError, badRequest } from "@/server/errors";
import { formFile, sniff } from "@/server/services/files";
import { importStudents, readSheet } from "@/server/services/students";

export const POST = api({ permission: "students.manage", limit: { name: "import", max: 20, windowSec: 300 } }, async ({ req, user, ip }) => {
  if (Number(req.headers.get("content-length") ?? 0) > 3_000_000) throw badRequest("حجم فایل باید کمتر از ۳ مگابایت باشد.", "too_large");
  const { file, form } = await formFile(req);
  const body = Buffer.from(await file.arrayBuffer()), zip = body.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 3, 4]));
  if (!zip && sniff(body) !== "txt") throw badRequest("فقط فایل CSV یا XLSX پذیرفته می‌شود.", "bad_type");
  const table = await readSheet(body, zip ? "xlsx" : "csv").catch((e) => { throw e instanceof AppError ? e : badRequest("این فایل خوانده نشد. آن را دوباره به شکل CSV یا XLSX ذخیره کنید.", "bad_file"); });
  return importStudents(user, table, form.get("dryRun") !== "false", ip);
});
