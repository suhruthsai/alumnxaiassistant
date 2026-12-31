import { limits } from "./config.ts";
import { query } from "./db.ts";

/** No free slot soon enough. Told apart from other failures so the user hears "busy", not "broken". */
export class BusyError extends Error {}

/** A slot booked in the queue, and when it may be used. */
export type Slot = { id: number; at: number };
/** What one answer carries: the slots booked for it, and when it must stop waiting for more. */
export type Turnstile = { slots?: Slot[]; deadline?: number };

/** The longest possible wait after a sudden rush is about a minute. An answer after a minute is better than an error. */
const PATIENCE_MS = 65_000;
/** Choose a tool, search, write. Most answers need no more. */
const PER_ANSWER = 3;

async function take(count: number, perMinute: number, patience: number): Promise<Slot[]> {
  const rows = await query<{ slot: string | number; wait_ms: number }>("select slot, wait_ms from take_gemini_slots($1::int, $2::int, $3::int)", [count, perMinute, Math.round(Math.max(0, patience))]);
  if (!rows.length) throw new BusyError("No free Gemini slot");
  return rows.map((row) => ({ id: Number(row.slot), at: Date.now() + row.wait_ms }));
}

/** Books a whole answer before it starts. When it is too busy, this fails at once and nothing has been spent. */
export async function bookAnswer(turnstile: Turnstile): Promise<void> {
  // A seventh of the minute stays free for answers under way that need a rewrite.
  turnstile.slots = await take(PER_ANSWER, Math.max(PER_ANSWER, limits.geminiPerMinute - Math.ceil(limits.geminiPerMinute / 7)), PATIENCE_MS);
}

/** Waits for this request's turn: a booked slot if there is one, otherwise the next free one. */
export async function waitForSlot(turnstile: Turnstile): Promise<void> {
  const slot = turnstile.slots?.shift() ?? (await take(1, limits.geminiPerMinute, Math.min(PATIENCE_MS, (turnstile.deadline ?? Infinity) - Date.now())))[0];
  const wait = slot.at - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
}

/** Gives unused slots to the next person. "Thank you" needs one call, not three. */
export async function returnSlots(turnstile: Turnstile): Promise<void> {
  const unused = turnstile.slots?.splice(0) ?? [];
  if (unused.length) await query("delete from gemini_slots where id = any (string_to_array($1, ',')::bigint[])", [unused.map((slot) => slot.id).join()]);
}

export async function slotsThisMinute(): Promise<number> {
  const [row] = await query<{ n: number }>("select count(*)::int as n from gemini_slots where at > now() - interval '1 minute'");
  return row.n;
}
