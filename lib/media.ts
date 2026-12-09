// Server-only: answers a private photo request, optionally as a small JPEG.
// Lists show photos as thumbnails; sending the full upload (up to 2000 px,
// several hundred KB) for each tile made pages very slow on mobile data.
import sharp from "sharp";

/** Widths the app asks for; anything else is snapped up to the next one. */
export const WIDTHS = [320, 640, 1080] as const;

export function widthOf(req: Request): number | null {
  const w = Number(new URL(req.url).searchParams.get("w"));
  if (!Number.isFinite(w) || w <= 0) return null;
  return WIDTHS.find((x) => x >= w) ?? null; // larger than the biggest: original
}

export async function imageResponse(body: ReadableStream<Uint8Array>, mime: string, width: number | null, headers: Record<string, string>) {
  if (!width || !/^image\/(jpeg|png|webp|heic|heif|avif|gif)$/.test(mime)) {
    return new Response(body, { headers: { ...headers, "Content-Type": mime } });
  }
  const original = Buffer.from(await new Response(body).arrayBuffer());
  try {
    const small = await sharp(original, { failOn: "none" })
      .rotate() // respect the camera orientation before EXIF is dropped
      .resize({ width, withoutEnlargement: true })
      .jpeg({ quality: 72, mozjpeg: true })
      .toBuffer();
    return new Response(new Uint8Array(small), { headers: { ...headers, "Content-Type": "image/jpeg" } });
  } catch {
    // Not decodable here (rare formats): fall back to the original bytes.
    return new Response(new Uint8Array(original), { headers: { ...headers, "Content-Type": mime } });
  }
}
