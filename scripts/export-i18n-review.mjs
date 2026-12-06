// Builds a sheet for native speakers to check the Khmer, Burmese and Lao
// screen text: one row per message, with Thai and English for meaning.
// Open the CSV in Google Sheets or Excel, fill "ok?" and "correction".
//   node scripts/export-i18n-review.mjs   → docs/i18n-review.csv
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

function dict(path) {
  const out = {};
  const re = /^\s*"([\w.]+)":\s*("(?:[^"\\]|\\.)*")\s*,?\s*$/gm;
  for (const [, key, literal] of readFileSync(path, "utf8").matchAll(re)) out[key] = JSON.parse(literal);
  return out;
}

const th = dict("lib/i18n.ts");
const en = dict("lib/i18n/en.ts");
const field = { km: dict("lib/i18n/km.ts"), my: dict("lib/i18n/my.ts"), lo: dict("lib/i18n/lo.ts") };

const phases = readFileSync("lib/phases.ts", "utf8");
const phaseRows = [...phases.matchAll(/"(งาน[^"]+)": \{ en: "([^"]+)", km: "([^"]+)", my: "([^"]+)", lo: "([^"]+)" \}/g)]
  .map(([, thName, enName, km, my, lo]) => ({ key: "phase:" + thName, th: thName, en: enName, km, my, lo }));

// Only messages the field team sees (those already drafted in at least one language).
const rows = Object.keys(th)
  .filter((k) => field.km[k] || field.my[k] || field.lo[k])
  .map((k) => ({ key: k, th: th[k], en: en[k] ?? "", km: field.km[k] ?? "", my: field.my[k] ?? "", lo: field.lo[k] ?? "" }))
  .concat(phaseRows);

const cell = (v) => `"${String(v).replaceAll('"', '""')}"`;
const header = ["key", "ไทย", "English", "ខ្មែរ", "ok? (km)", "correction (km)", "မြန်မာ", "ok? (my)", "correction (my)", "ລາວ", "ok? (lo)", "correction (lo)"];
const lines = [header.map(cell).join(",")].concat(
  rows.map((r) => [r.key, r.th, r.en, r.km, "", "", r.my, "", "", r.lo, "", ""].map(cell).join(",")),
);
mkdirSync("docs", { recursive: true });
// BOM so Excel opens Thai, Khmer, Burmese and Lao correctly.
writeFileSync("docs/i18n-review.csv", "﻿" + lines.join("\r\n") + "\r\n");
const missing = (l) => rows.filter((r) => !r[l]).length;
console.log(`docs/i18n-review.csv: ${rows.length} rows · missing km ${missing("km")}, my ${missing("my")}, lo ${missing("lo")}`);
