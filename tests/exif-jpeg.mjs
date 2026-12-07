// Builds a minimal JPEG with an EXIF APP1 segment: IFD0 (DateTime, pointer to
// the Exif IFD) and an Exif IFD (DateTimeOriginal, optional OffsetTimeOriginal).
export function jpeg({ original, offset, modified = "2020:01:01 00:00:00", little = true }) {
  const entries0 = [[0x0132, 2, modified + "\0"], [0x8769, 4, null]];
  const entriesX = [[0x9003, 2, original + "\0"], ...(offset ? [[0x9011, 2, offset + "\0"]] : [])];
  const tiff = [];
  const w16 = (a, o, v) => { a[o] = little ? v & 255 : v >> 8; a[o + 1] = little ? v >> 8 : v & 255; };
  const w32 = (a, o, v) => { for (let i = 0; i < 4; i++) a[o + (little ? i : 3 - i)] = (v >>> (8 * i)) & 255; };
  const ifdSize = (n) => 2 + n * 12 + 4;
  const ifd0At = 8, exifAt = ifd0At + ifdSize(entries0.length);
  let dataAt = exifAt + ifdSize(entriesX.length);
  const buf = new Array(400).fill(0);
  buf[0] = buf[1] = little ? 0x49 : 0x4d; w16(buf, 2, 42); w32(buf, 4, ifd0At);
  const writeIfd = (at, entries) => {
    w16(buf, at, entries.length);
    entries.forEach(([tag, type, value], i) => {
      const e = at + 2 + i * 12;
      w16(buf, e, tag); w16(buf, e + 2, type);
      if (type === 4) { w32(buf, e + 4, 1); w32(buf, e + 8, exifAt); return; }
      w32(buf, e + 4, value.length);
      const bytes = [...value].map((c) => c.charCodeAt(0));
      if (bytes.length <= 4) bytes.forEach((b, j) => (buf[e + 8 + j] = b));
      else { w32(buf, e + 8, dataAt); bytes.forEach((b, j) => (buf[dataAt + j] = b)); dataAt += bytes.length; }
    });
  };
  writeIfd(ifd0At, entries0);
  writeIfd(exifAt, entriesX);
  tiff.push(...buf.slice(0, dataAt));
  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const len = app1.length + 2;
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xe1, len >> 8, len & 255, ...app1, 0xff, 0xda, 0, 2]);
}
