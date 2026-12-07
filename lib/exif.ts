// Reads when a JPEG photo was taken from its EXIF header, before compression
// strips it. Returns an ISO timestamp, or null when unknown (no EXIF, not a
// JPEG, HEIC, screenshots, edited files). Only the first 256 KB is read.

const MAX = 256 * 1024;

export async function takenAt(file: Blob): Promise<string | null> {
  try {
    return parse(new DataView(await file.slice(0, MAX).arrayBuffer()));
  } catch {
    return null;
  }
}

/** Exported for tests. */
export function parse(v: DataView): string | null {
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return null; // not a JPEG
  let p = 2;
  while (p + 4 <= v.byteLength) {
    if (v.getUint8(p) !== 0xff) return null;
    const marker = v.getUint8(p + 1);
    const size = v.getUint16(p + 2);
    if (marker === 0xda || marker === 0xd9) return null; // image data: no EXIF before it
    if (marker === 0xe1 && p + 10 <= v.byteLength && v.getUint32(p + 4) === 0x45786966) { // "Exif"
      return fromTiff(v, p + 10, Math.min(v.byteLength, p + 2 + size));
    }
    p += 2 + size;
  }
  return null;
}

function fromTiff(v: DataView, t: number, end: number): string | null {
  const little = v.getUint16(t) === 0x4949;
  const u16 = (o: number) => v.getUint16(o, little);
  const u32 = (o: number) => v.getUint32(o, little);
  const ascii = (o: number, n: number) => {
    let s = "";
    for (let i = 0; i < n && o + i < end; i++) {
      const c = v.getUint8(o + i);
      if (!c) break;
      s += String.fromCharCode(c);
    }
    return s;
  };
  // Tag values in one IFD: tag -> string (ASCII) or number (LONG offsets).
  const ifd = (at: number) => {
    const out = new Map<number, string | number>();
    if (at + 2 > end) return out;
    const n = u16(at);
    for (let i = 0; i < n; i++) {
      const e = at + 2 + i * 12;
      if (e + 12 > end) break;
      const tag = u16(e), type = u16(e + 2), count = u32(e + 4);
      if (type === 2) out.set(tag, ascii(count <= 4 ? e + 8 : t + u32(e + 8), count));
      else if (type === 4) out.set(tag, u32(e + 8));
    }
    return out;
  };
  const ifd0 = ifd(t + u32(t + 4));
  const exifAt = ifd0.get(0x8769);
  const exif = typeof exifAt === "number" ? ifd(t + exifAt) : new Map();
  const when = (exif.get(0x9003) ?? exif.get(0x9004) ?? ifd0.get(0x0132)) as string | undefined;
  const offset = (exif.get(0x9011) ?? exif.get(0x9010)) as string | undefined;
  return toIso(when, offset);
}

// "2026:12:07 08:15:30" (camera local time) + optional "+07:00".
function toIso(when?: string, offset?: string): string | null {
  const m = when?.match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  if (y < 1990 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  let date: Date;
  if (offset && /^[+-]\d{2}:\d{2}$/.test(offset)) {
    date = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${offset}`);
  } else {
    // No zone in the file: the phone that took it is normally the one adding it.
    date = new Date(y, mo - 1, d, h, mi, s);
  }
  if (Number.isNaN(date.getTime()) || date.getTime() > Date.now() + 24 * 3600e3) return null;
  return date.toISOString();
}
