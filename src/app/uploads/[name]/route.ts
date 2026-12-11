import { pullFromLive, readUpload, uploadInfo, uploadType } from "@/server/uploads";

export const runtime = "nodejs";

/** Largest slice sent for an open-ended range ("bytes=0-"); the browser asks for the rest as it plays. */
const CHUNK = 1024 * 1024;

export async function GET(req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const res = await serve(req, name);
  // local development: a photo uploaded on the live site, fetched once into ./data
  if (res.status === 404 && (await pullFromLive(name))) return serve(req, name);
  return res;
}

async function serve(req: Request, name: string): Promise<Response> {
  const download = new URL(req.url).searchParams.has("download");
  const headers = (type: string): Record<string, string> => ({
    "Content-Type": type,
    // File names are random UUIDs and never overwritten. s-maxage lets the CDN
    // (Vercel) keep a copy, so the database is read once per file, not once per visitor.
    "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
    "Accept-Ranges": "bytes",
    ...(download ? { "Content-Disposition": `attachment; filename="${name}"` } : {}),
  });

  // byte ranges, so videos can stream and seek (Safari won't play without them)
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  if (range && (range[1] || range[2])) {
    const info = await uploadInfo(name);
    if (!info) return notFound();
    const { size, type } = info;
    let start = range[1] ? Number(range[1]) : size - Number(range[2]);
    let end = range[1] && range[2] ? Number(range[2]) : range[1] ? start + CHUNK - 1 : size - 1;
    start = Math.max(0, start);
    end = Math.min(end, size - 1);
    if (start > end || start >= size) {
      return new Response(null, { status: 416, headers: { ...headers(type), "Content-Range": `bytes */${size}` } });
    }
    const part = await readUpload(name, start, end);
    if (!part) return notFound();
    return new Response(new Uint8Array(part), {
      status: 206,
      headers: { ...headers(type), "Content-Range": `bytes ${start}-${start + part.length - 1}/${size}`, "Content-Length": String(part.length) },
    });
  }

  const buf = await readUpload(name);
  if (!buf) return notFound();
  return new Response(new Uint8Array(buf), { headers: { ...headers(uploadType(name)), "Content-Length": String(buf.length) } });
}

function notFound() {
  return new Response("Not found", { status: 404 });
}
