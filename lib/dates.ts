const zone = "Asia/Bangkok";

// YYYY-MM-DD for the Bangkok work day.
export function bkkDate(at: Date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(at);
}

export function isWorkDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const today = Date.parse(bkkDate() + "T00:00:00Z");
  const day = Date.parse(value + "T00:00:00Z");
  return day <= today && day >= today - 7 * 864e5;
}

export function shiftDate(value: string, days: number) {
  return new Date(Date.parse(value + "T00:00:00Z") + days * 864e5).toISOString().slice(0, 10);
}

export function thaiDate(value: string, style: "full" | "medium" = "full") {
  return new Date(value + "T12:00:00Z").toLocaleDateString("th-TH", { timeZone: zone, dateStyle: style });
}

export function thaiTime(iso: string) {
  return new Date(iso).toLocaleTimeString("th-TH", { timeZone: zone, hour: "2-digit", minute: "2-digit" });
}
