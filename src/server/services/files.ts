import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { db, schema } from "../db";
import type { CurrentUser } from "../auth";
import { sha256 } from "../crypto";
import { AppError, badRequest, notFound } from "../errors";
import { storage } from "../storage";
import { can } from "@/domain/permissions";

const { files } = schema;
export type StoredFile = typeof files.$inferSelect;

export const MIME = { pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", txt: "text/plain", png: "image/png", jpeg: "image/jpeg", webp: "image/webp" } as const;
export type Kind = keyof typeof MIME;
export const MAX_SOURCE_BYTES = 80 * 1024 * 1024, MAX_CHAT_BYTES = 8 * 1024 * 1024;

/** Decides the type from the bytes; the name and the browser's MIME type are only claims. */
export function sniff(b: Buffer): Kind | null {
  if (b.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  if (b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 3, 4]))) return b.includes("word/document.xml") ? "docx" : null;
  if (!b.length || b.includes(0)) return null;
  try { new TextDecoder("utf-8", { fatal: true }).decode(b); return "txt"; } catch { return null; }
}

/** Re-encoding drops location and other hidden metadata from a student's photo, and anything appended to the file. */
async function cleanImage(b: Buffer): Promise<{ body: Buffer; kind: Kind }> {
  try {
    const body = await sharp(b, { limitInputPixels: 50_000_000 }).rotate().resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
    return { body, kind: "jpeg" };
  } catch { throw badRequest("این تصویر باز نمی‌شود.", "bad_image"); }
}

export async function saveUpload(user: CurrentUser, file: File, purpose: StoredFile["purpose"], allowed: Kind[]): Promise<StoredFile & { body: Buffer; kind: Kind }> {
  const max = purpose === "curriculum_source" ? MAX_SOURCE_BYTES : MAX_CHAT_BYTES;
  if (file.size === 0) throw badRequest("فایل خالی است.", "empty_file");
  if (file.size > max) throw new AppError(413, "too_large", `حجم فایل باید کمتر از ${(max / 1048576).toLocaleString("fa-IR")} مگابایت باشد.`);
  let body: Buffer = Buffer.from(await file.arrayBuffer());
  let kind = sniff(body);
  if (!kind || !allowed.includes(kind)) throw new AppError(415, "bad_type", "این نوع فایل پذیرفته نمی‌شود.");
  if (purpose !== "curriculum_source" && ["png", "jpeg", "webp"].includes(kind)) ({ body, kind } = await cleanImage(body));
  const storageKey = `${purpose}/${randomUUID()}`;
  await storage().put(storageKey, body, MIME[kind]);
  const [row] = await db.insert(files).values({
    ownerId: user.id, purpose, storageKey, originalName: file.name.replace(/[\u0000-\u001f\\/]/g, "_").slice(-150) || "file", mimeType: MIME[kind], sizeBytes: body.length, sha256: sha256(body),
  }).returning();
  return { ...row, body, kind };
}

export async function formFile(req: Request, field = "file"): Promise<{ file: File; form: FormData }> {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_SOURCE_BYTES + 1_000_000) throw new AppError(413, "too_large", "حجم فایل زیاد است.");
  let form: FormData;
  try { form = await req.formData(); } catch { throw badRequest("قالب بارگذاری درست نیست."); }
  const file = form.get(field);
  if (!(file instanceof File)) throw badRequest("فایلی انتخاب نشده است.", "no_file");
  return { file, form };
}

/** A student may open only their own attachments and the images of approved topics. */
export async function openFile(user: CurrentUser, id: string): Promise<{ file: StoredFile; body: Buffer }> {
  const [file] = await db.select().from(files).where(eq(files.id, id));
  if (!file) throw notFound("فایل");
  // Staff do not get a student's chat attachments here: those are private to the student.
  const allowed = file.ownerId === user.id || file.purpose === "topic_media" || (file.purpose === "curriculum_source" && can(user.role, "curriculum.manage"));
  if (!allowed) throw notFound("فایل");
  return { file, body: await storage().get(file.storageKey) };
}
