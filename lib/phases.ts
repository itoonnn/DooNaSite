// Fixed phase icons with Thai labels, and the standard phases owners add in one tap.
export const PHASE_ICONS = [
  ["foundation", "ฐานราก"],
  ["structure", "โครงสร้าง"],
  ["wall", "ผนัง"],
  ["roof", "หลังคา"],
  ["electrical", "ไฟฟ้า"],
  ["plumbing", "ประปา"],
  ["floor", "พื้น"],
  ["paint", "ทาสี"],
  ["demolish", "รื้อถอน"],
  ["build", "งานทั่วไป"],
] as const;

export const STANDARD_PHASES = [
  ["งานฐานราก", "foundation"],
  ["งานโครงสร้าง", "structure"],
  ["งานผนัง", "wall"],
  ["งานหลังคา", "roof"],
  ["งานระบบไฟฟ้า", "electrical"],
  ["งานประปา", "plumbing"],
  ["งานพื้น", "floor"],
  ["งานทาสี", "paint"],
] as const;

// Standard phase names in every screen language (owners can override per phase).
export const STANDARD_NAMES: Record<string, Record<string, string>> = {
  "งานฐานราก": { en: "Foundation", km: "គ្រឹះ", my: "အုတ်မြစ်", lo: "ຮາກຖານ" },
  "งานโครงสร้าง": { en: "Structure", km: "រចនាសម្ព័ន្ធ", my: "အဆောက်အအုံဖွဲ့စည်းပုံ", lo: "ໂຄງສ້າງ" },
  "งานผนัง": { en: "Walls", km: "ជញ្ជាំង", my: "နံရံ", lo: "ຝາ" },
  "งานหลังคา": { en: "Roof", km: "ដំបូល", my: "ခေါင်မိုး", lo: "ຫຼັງຄາ" },
  "งานระบบไฟฟ้า": { en: "Electrical", km: "ប្រព័ន្ធអគ្គិសនី", my: "လျှပ်စစ်စနစ်", lo: "ລະບົບໄຟຟ້າ" },
  "งานประปา": { en: "Plumbing", km: "ប្រព័ន្ធទឹក", my: "ရေပိုက်စနစ်", lo: "ລະບົບນ້ຳປະປາ" },
  "งานพื้น": { en: "Floors", km: "កម្រាលឥដ្ឋ", my: "ကြမ်းခင်း", lo: "ພື້ນ" },
  "งานทาสี": { en: "Painting", km: "លាបថ្នាំ", my: "ဆေးသုတ်", lo: "ທາສີ" },
  "งานรื้อถอน": { en: "Demolition", km: "រុះរើ", my: "ဖြိုဖျက်", lo: "ຮື້ຖອນ" },
};

// Phase name for a screen language: owner translation, then the standard
// table, then the name as written.
export function phaseLabel(p: { name: string; name_i18n?: Record<string, string> | null }, lang: string) {
  if (lang === "th") return p.name;
  return p.name_i18n?.[lang] || STANDARD_NAMES[p.name]?.[lang] || p.name;
}
