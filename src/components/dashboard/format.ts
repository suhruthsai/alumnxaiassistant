const zone = { timeZone: "Asia/Kolkata" } as const;

/** Costs here are far below a cent, so small ones keep four digits that mean something. */
export function money(n: number): string {
  if (n === 0) return "$0";
  if (n >= 1) return `$${n.toFixed(2)}`;
  // "$0.120" says no more than "$0.12".
  return `$${n.toFixed(n >= 0.01 ? 3 : n >= 0.0001 ? 4 : 6).replace(/(\.\d\d\d*?)0+$/, "$1")}`;
}
export const compact = (n: number) => (n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(1)}M` : n >= 10_000 ? `${+(n / 1000).toFixed(1)}K` : n.toLocaleString("en-IN"));
export const percent = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : "0%");
export const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", ...zone });
export const slotLabel = (iso: string, hourly: boolean, full = false) =>
  hourly
    ? new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", hour12: true, ...zone })
    : new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", ...(full && { weekday: "short" }), ...zone });
export const outcomeName: Record<string, string> = {
  answered: "Answered from the document",
  partial: "Partly answered",
  not_in_kb: "Not in the document",
  small_talk: "Greeting or small talk",
  contact: "Asked for a person",
  jobs: "Jobs shown",
  no_jobs: "No jobs fitted",
  blocked: "Stopped by the fact check",
  error: "Failed to answer",
};
