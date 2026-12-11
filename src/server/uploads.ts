import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { UPLOAD_DIR } from "./db";
import { neonEnabled, neonFileExists, neonFileSize, neonReadFile, neonSaveFile } from "./neon";

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
/** Videos (dashboard only). The database backend keeps files in Postgres, so stay modest there. */
export const maxVideoBytes = () => (neonEnabled() ? 15 : 80) * 1024 * 1024;

const TYPES = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  mp4: "video/mp4",
  webm: "video/webm",
} as const;
export type UploadExt = keyof typeof TYPES;

/** Identify the file from its bytes, never from the name or the browser's claim. */
export function sniff(buf: Buffer): UploadExt | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "png";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "webp";
  if (buf.toString("ascii", 4, 8) === "ftyp") return "mp4"; // ISO media (mp4 / mov / m4v)
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return "webm";
  return null;
}

export const isVideo = (ext: UploadExt) => ext === "mp4" || ext === "webm";

const NAME_RE = /^(?:[a-z]+-)?[0-9a-f-]{36}\.(png|jpg|webp|mp4|webm)$/;

export function isUploadUrl(url: unknown): url is string {
  return typeof url === "string" && url.startsWith("/uploads/") && NAME_RE.test(url.slice("/uploads/".length));
}

export async function saveUpload(buf: Buffer, prefix: "design" | "admin"): Promise<string> {
  const ext = sniff(buf);
  if (!ext || (isVideo(ext) && prefix !== "admin")) throw new Error("Only PNG, JPG or WebP images are accepted.");
  if (isVideo(ext)) {
    if (buf.length > maxVideoBytes()) throw new Error(`Video is larger than ${maxVideoBytes() / 1024 / 1024} MB. Compress it or paste a link instead.`);
  } else if (buf.length > MAX_UPLOAD_BYTES) throw new Error("File is larger than 15 MB.");
  const name = `${prefix}-${randomUUID()}.${ext}`;
  if (neonEnabled()) {
    await neonSaveFile(name, TYPES[ext], buf);
    return `/uploads/${name}`;
  }
  await fs.mkdir(UPLOAD_DIR, { recursive: true });
  await fs.writeFile(path.join(UPLOAD_DIR, name), buf);
  return `/uploads/${name}`;
}

/** Content type from a stored file's name (names are checked against NAME_RE before use). */
export const uploadType = (name: string): string => TYPES[name.split(".").pop() as UploadExt];

/** Size and type of a stored file, without reading it. */
export async function uploadInfo(name: string): Promise<{ size: number; type: string } | null> {
  if (!NAME_RE.test(name)) return null;
  const type = uploadType(name);
  try {
    const size = neonEnabled() ? await neonFileSize(name) : (await fs.stat(path.join(UPLOAD_DIR, name))).size;
    return size === null ? null : { size, type };
  } catch {
    return null;
  }
}

/** The whole file, or only bytes [start, end] (inclusive) when given. */
export async function readUpload(name: string, start?: number, end?: number): Promise<Buffer | null> {
  if (!NAME_RE.test(name)) return null;
  try {
    if (neonEnabled()) return await neonReadFile(name, start, end);
    const file = path.join(UPLOAD_DIR, name);
    if (start === undefined || end === undefined) return await fs.readFile(file);
    const fh = await fs.open(file, "r");
    try {
      const buf = Buffer.alloc(end - start + 1);
      const { bytesRead } = await fh.read(buf, 0, buf.length, start);
      return buf.subarray(0, bytesRead);
    } finally {
      await fh.close();
    }
  } catch {
    return null;
  }
}

const pulling = new Map<string, Promise<boolean>>();

/**
 * Local development only (UPLOADS_FALLBACK_ORIGIN set, no database): ./data
 * doesn't have the photos uploaded on the live site, so copy one from there
 * into ./data/uploads the first time it's asked for. Returns true if it's here now.
 */
export function pullFromLive(name: string): Promise<boolean> {
  const origin = process.env.UPLOADS_FALLBACK_ORIGIN;
  if (!origin || process.env.NODE_ENV === "production" || neonEnabled() || !NAME_RE.test(name)) return Promise.resolve(false);
  let p = pulling.get(name);
  if (!p) {
    p = (async () => {
      try {
        const res = await fetch(`${origin.replace(/\/$/, "")}/uploads/${name}`);
        if (!res.ok) return false;
        const buf = Buffer.from(await res.arrayBuffer());
        if (sniff(buf) !== name.split(".").pop()) return false;
        await fs.mkdir(UPLOAD_DIR, { recursive: true });
        await fs.writeFile(path.join(UPLOAD_DIR, name), buf);
        return true;
      } catch {
        return false;
      }
    })().finally(() => pulling.delete(name));
    pulling.set(name, p);
  }
  return p;
}

export async function uploadExists(url: string) {
  if (!isUploadUrl(url)) return false;
  if (neonEnabled()) return neonFileExists(url.slice("/uploads/".length));
  try {
    await fs.access(path.join(UPLOAD_DIR, url.slice("/uploads/".length)));
    return true;
  } catch {
    return false;
  }
}
