/** All business dates are computed in the library's local time zone (India). */
export const TZ = "Asia/Kolkata";

const dateFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const timeFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });

/** YYYY-MM-DD in IST */
export const isoDate = (d: Date = new Date()) => dateFmt.format(d);
export const today = () => isoDate();
/** minutes since local midnight */
export function localMinutes(d: Date = new Date()) {
  const [h, m] = timeFmt.format(d).split(":").map(Number);
  return (h % 24) * 60 + m;
}
export const hmToMinutes = (hm: string) => { const [h, m] = hm.split(":").map(Number); return h * 60 + (m || 0); };
export function addDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function daysBetween(a: string, b: string) {
  return Math.round((new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime()) / 86400e3);
}
/** Absolute instant for a local (IST, +05:30) date + HH:MM */
export const localDateTime = (date: string, hm: string) => new Date(`${date}T${hm}:00+05:30`);
export const monthStart = (date = today()) => `${date.slice(0, 7)}-01`;
export function monthEnd(date = today()) {
  const [y, m] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
