import { test } from "node:test";
import assert from "node:assert/strict";
import { parse, takenAt } from "../lib/exif.ts";
import { jpeg } from "./exif-jpeg.mjs";

const view = (u8) => new DataView(u8.buffer);

test("the camera time with its zone is read exactly", () => {
  assert.equal(parse(view(jpeg({ original: "2026:12:07 08:15:30", offset: "+07:00" }))), "2026-12-07T01:15:30.000Z");
  assert.equal(parse(view(jpeg({ original: "2026:12:07 08:15:30", offset: "+07:00", little: false }))), "2026-12-07T01:15:30.000Z");
});

test("without a zone the device's local time is assumed; the original time wins over the edit time", () => {
  const got = parse(view(jpeg({ original: "2026:12:07 08:15:30", modified: "2026:12:09 10:00:00" })));
  assert.equal(got, new Date(2026, 11, 7, 8, 15, 30).toISOString());
});

test("unknown when there is no usable time", async () => {
  assert.equal(parse(view(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))), null); // PNG
  assert.equal(parse(view(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]))), null); // JPEG without EXIF
  assert.equal(parse(view(jpeg({ original: "0000:00:00 00:00:00" }))), null);
  assert.equal(parse(view(jpeg({ original: "2099:01:01 00:00:00", offset: "+07:00" }))), null); // future
  assert.equal(await takenAt(new Blob([new Uint8Array([0xff, 0xd8, 0xff])])), null); // truncated
});
