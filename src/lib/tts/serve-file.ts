import fs from "node:fs/promises";

const toBody = (buf: Buffer): ArrayBuffer => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;

export async function serveAudioFile(req: Request, abs: string, size: number, mtimeMs: number, cacheControl = "public, max-age=31536000, immutable"): Promise<Response> {
  const etag = `"${size}-${Math.floor(mtimeMs)}"`;
  const base: Record<string, string> = { "Content-Type": "audio/mpeg", "Cache-Control": cacheControl, ETag: etag, "Accept-Ranges": "bytes" };
  if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers: base });
  const buf = await fs.readFile(abs);
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  if (m && (m[1] || m[2])) {
    const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    const end = m[1] && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1;
    if (start > end || start >= size) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    const part = buf.subarray(start, end + 1);
    return new Response(toBody(part), { status: 206, headers: { ...base, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(part.length) } });
  }
  return new Response(toBody(buf), { headers: { ...base, "Content-Length": String(size) } });
}
