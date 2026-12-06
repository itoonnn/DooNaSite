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
