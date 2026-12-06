// Numbers are where translation mistakes cost money (quantities, sizes, floors),
// so the review screen compares them between the original and the Thai text.
// The comparison ignores the two harmless changes translators make all the
// time, so the warning keeps meaning something:
//   - unit exponents: "m3" / "m²" become "ลูกบาศก์เมตร" / "ตารางเมตร"
//   - small ordinals written as words: "ชั้น 2" becomes "ชั้นสอง"
const digitSets = ["๐๑๒๓๔๕๖๗๘๙", "០១២៣៤៥៦៧៨៩", "၀၁၂၃၄၅၆၇၈၉", "໐໑໒໓໔໕໖໗໘໙"];

export function toAsciiDigits(text: string) {
  let out = text;
  for (const set of digitSets) for (let d = 0; d < 10; d++) out = out.split(set[d]).join(String(d));
  return out;
}

// "m3", "cm2", "m²", "ม.3", "ม3" → the unit without its exponent.
const UNIT_EXPONENT = /(^|[^\p{L}\p{N}])((?:c|m|k)?m|ม\.?)[23²³](?!\p{N}|[.,]\p{N})/giu;

// Thai number words after a word that introduces a position or count
// (ชั้นสอง, ชั้นที่สาม, ที่สอง, จำนวนสาม). Bare words are left alone because
// สี่/หก/สาม also appear inside unrelated words (สี่เหลี่ยม, หกล้ม).
const THAI_WORDS: Record<string, string> = {
  หนึ่ง: "1", สอง: "2", สาม: "3", สี่: "4", ห้า: "5", หก: "6", เจ็ด: "7", แปด: "8", เก้า: "9", สิบ: "10",
};
const THAI_ORDINAL = new RegExp(
  `(ชั้น(?:ที่)?|ที่|จำนวน|ครั้งที่|จุดที่|ฝั่งที่|ตัวที่)\\s?(${Object.keys(THAI_WORDS).join("|")})(?!สิบ|ร้อย|พัน)`,
  "g",
);

function normalize(text: string) {
  return toAsciiDigits(text)
    .replace(UNIT_EXPONENT, (_, before: string, unit: string) => before + unit)
    .replace(THAI_ORDINAL, (_, lead: string, word: string) => `${lead} ${THAI_WORDS[word]}`);
}

export function numbersIn(text: string) {
  return (normalize(text).match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => n.replace(",", ".")).sort();
}

/** Numbers in the original that the Thai text does not contain (each counted once per use). */
export function missingNumbers(original: string, thai: string) {
  const left = numbersIn(thai);
  return numbersIn(original).filter((n) => {
    const i = left.indexOf(n);
    if (i < 0) return true;
    left.splice(i, 1);
    return false;
  });
}

export function sameNumbers(a: string, b: string) {
  const x = numbersIn(a), y = numbersIn(b);
  return x.length === y.length && x.every((n, i) => n === y[i]);
}
