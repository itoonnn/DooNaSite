// Provider check: translates synthetic site sentences (numbers, units, trade
// terms) from each language to Thai and back, and reports whether the numbers
// survive. Calls the real provider, so it costs a little each run.
//   TRANSLATOR=claude node --env-file=.env.local scripts/translate-check.mjs
import { translate, getTranslator } from "../lib/translate.ts";

const samples = {
  th: "เทคอนกรีตฐานราก F1 ถึง F4 จำนวน 3.5 ลบ.ม. ใช้คน 6 คน พรุ่งนี้ผูกเหล็กเสาชั้น 2",
  en: "Poured concrete for footings F1 to F4, 3.5 m3, 6 workers. Tomorrow: tie rebar for level 2 columns.",
  km: "ចាក់បេតុងគ្រឹះ F1 ដល់ F4 ចំនួន 3.5 m3 កម្មករ 6 នាក់ ថ្ងៃស្អែកចងដែកសសរជាន់ទី 2",
  my: "အုတ်မြစ် F1 မှ F4 အထိ ကွန်ကရစ် 3.5 m3 လောင်းသည်၊ လုပ်သား 6 ဦး၊ မနက်ဖြန် ဒုတိယထပ် တိုင်သံချည်မည်",
  lo: "ເທຄອນກຣີດຮາກຖານ F1 ຫາ F4 ຈຳນວນ 3.5 m3 ໃຊ້ຄົນ 6 ຄົນ ມື້ອື່ນມັດເຫຼັກເສົາຊັ້ນ 2",
};
const nums = (s) => (s.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => n.replace(",", ".")).sort().join(" ");

console.log("provider:", getTranslator().name);
let failures = 0;
for (const [lang, text] of Object.entries(samples)) {
  if (lang === "th") continue;
  const thai = await translate(text, lang, "th");
  const back = thai.ok ? await translate(thai.text, "th", lang) : { ok: false, reason: "skipped" };
  const ok = thai.ok && back.ok && nums(text) === nums(thai.text);
  if (!ok) failures++;
  console.log(`\n[${lang}] ${ok ? "OK" : "CHECK"}`);
  console.log("  source :", text);
  console.log("  thai   :", thai.ok ? thai.text : "FAILED " + thai.reason);
  console.log("  back   :", back.ok ? back.text : "FAILED " + back.reason);
  console.log("  numbers:", nums(text), "→", thai.ok ? nums(thai.text) : "-");
}
const out = await translate(samples.th, "th", "km");
console.log("\n[th→km]", out.ok ? out.text : "FAILED " + out.reason);
process.exit(failures ? 1 : 0);
