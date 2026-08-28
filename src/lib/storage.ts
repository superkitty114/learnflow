import { createHash, randomUUID } from "crypto";
import { promises as fs } from "fs";
import path from "path";
import { env } from "./env";

/**
 * Filesystem-backed blob store. The interface is deliberately narrow (put/get/
 * delete by opaque key) so swapping in S3 or R2 later is a single-file change.
 */

function root() {
  return path.resolve(process.cwd(), env.storageDir);
}

function resolveKey(key: string) {
  const full = path.resolve(root(), key);
  if (!full.startsWith(root() + path.sep) && full !== root()) {
    throw new Error("Refusing to access a path outside the storage root");
  }
  return full;
}

export function makeKey(userId: string, filename: string) {
  const safe = filename.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120) || "file";
  const bucket = createHash("sha256").update(userId).digest("hex").slice(0, 12);
  return path.posix.join(bucket, `${Date.now()}-${randomUUID().slice(0, 8)}-${safe}`);
}

export async function putObject(key: string, data: Buffer | Uint8Array) {
  const full = resolveKey(key);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, data);
  return key;
}

export async function getObject(key: string): Promise<Buffer> {
  return fs.readFile(resolveKey(key));
}

export async function deleteObject(key: string) {
  await fs.rm(resolveKey(key), { force: true });
}

export async function objectExists(key: string) {
  try {
    await fs.access(resolveKey(key));
    return true;
  } catch {
    return false;
  }
}
