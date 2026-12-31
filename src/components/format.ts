const IST = "Asia/Kolkata";
export const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: IST }).toUpperCase();
const day = (date: Date) => date.toLocaleDateString("en-CA", { timeZone: IST });
export function dayLabel(iso: string): string {
  const date = new Date(iso);
  if (day(date) === day(new Date())) return "Today";
  if (day(date) === day(new Date(Date.now() - 86_400_000))) return "Yesterday";
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: IST });
}
export const listTime = (iso: string) => (dayLabel(iso) === "Today" ? time(iso) : dayLabel(iso));
export const tokens = (n: number) => n.toLocaleString("en-IN");
export const usd = (n: number) => (n > 0 && n < 0.00001 ? "<$0.00001" : `$${n.toFixed(n >= 0.1 ? 2 : 5)}`);
export const fileSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
