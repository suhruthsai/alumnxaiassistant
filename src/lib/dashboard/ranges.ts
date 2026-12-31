export const ranges = [
  { key: "today", label: "Today", days: 1 },
  { key: "7d", label: "Last 7 days", days: 7 },
  { key: "30d", label: "Last 30 days", days: 30 },
  { key: "90d", label: "Last 90 days", days: 90 },
] as const;
export type RangeKey = (typeof ranges)[number]["key"];
export const asRange = (value: unknown) => ranges.find((r) => r.key === value) ?? ranges[1];

const IST = 5.5 * 3_600_000;
const DAY = 86_400_000;
const HOUR = 3_600_000;

/** Days start at midnight in India, whatever time zone the server is in. */
export function bounds(days: number, now = new Date()) {
  const midnight = Math.floor((now.getTime() + IST) / DAY) * DAY - IST;
  const from = new Date(midnight - (days - 1) * DAY);
  return { from, before: new Date(from.getTime() - days * DAY), step: days === 1 ? HOUR : DAY, count: days === 1 ? 24 : days };
}
