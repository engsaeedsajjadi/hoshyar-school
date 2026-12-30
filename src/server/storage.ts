import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { env } from "./env";

export interface StorageDriver {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
}

class LocalStorage implements StorageDriver {
  constructor(private root: string) {}
  private file(key: string) {
    if (!/^[a-z_]+\/[0-9a-f-]{36}$/.test(key)) throw new Error("bad storage key");
    return path.join(this.root, key);
  }
  async put(key: string, body: Buffer) {
    const f = this.file(key);
    await mkdir(path.dirname(f), { recursive: true });
    await writeFile(f, body);
  }
  get = (key: string) => readFile(this.file(key));
  delete = (key: string) => rm(this.file(key), { force: true });
}

class S3Storage implements StorageDriver {
  private client: S3Client;
  private bucket: string;
  constructor() {
    const e = env();
    if (!e.S3_BUCKET || !e.S3_ACCESS_KEY_ID || !e.S3_SECRET_ACCESS_KEY) throw new Error("S3_BUCKET، S3_ACCESS_KEY_ID و S3_SECRET_ACCESS_KEY لازم است.");
    this.bucket = e.S3_BUCKET;
    this.client = new S3Client({ region: e.S3_REGION, endpoint: e.S3_ENDPOINT, forcePathStyle: !!e.S3_ENDPOINT, credentials: { accessKeyId: e.S3_ACCESS_KEY_ID, secretAccessKey: e.S3_SECRET_ACCESS_KEY } });
  }
  async put(Key: string, Body: Buffer, ContentType: string) { await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key, Body, ContentType })); }
  async get(Key: string) {
    const r = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key }));
    return Buffer.from(await r.Body!.transformToByteArray());
  }
  async delete(Key: string) { await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key })); }
}

let driver: StorageDriver | undefined;
export const storage = (): StorageDriver => (driver ??= env().STORAGE_DRIVER === "s3" ? new S3Storage() : new LocalStorage(path.resolve(/* turbopackIgnore: true */ env().STORAGE_DIR)));

export async function deleteStoredFiles(keys: string[]) {
  const results = await Promise.allSettled(keys.map((k) => storage().delete(k)));
  const failed = results.filter((r) => r.status === "rejected").length;
  if (failed) console.error(`[storage] ${failed} file(s) could not be deleted`);
}
