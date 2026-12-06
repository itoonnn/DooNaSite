// Numbers are where translation mistakes cost money (quantities, sizes, floors),
// so the review screen compares them between the original and the Thai text.
const digitSets = ["๐๑๒๓๔๕๖๗๘๙", "០១២៣៤៥៦៧៨៩", "၀၁၂၃၄၅၆၇၈၉", "໐໑໒໓໔໕໖໗໘໙"];

export function toAsciiDigits(text: string) {
  let out = text;
  for (const set of digitSets) for (let d = 0; d < 10; d++) out = out.split(set[d]).join(String(d));
  return out;
}

export function numbersIn(text: string) {
  return (toAsciiDigits(text).match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => n.replace(",", ".")).sort();
}

export function sameNumbers(a: string, b: string) {
  const x = numbersIn(a), y = numbersIn(b);
  return x.length === y.length && x.every((n, i) => n === y[i]);
}
