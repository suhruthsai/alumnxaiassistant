import { z } from "zod";
import { query } from "./db.ts";
import { countMessage } from "./store.ts";
import { interests, KEEP_DAYS, type SavedEnquiry } from "./enquiry-form.ts";

/** An Indian mobile number, with or without +91, or any other number with its country code. Null if it is neither. */
export function readPhone(typed: string): string | null {
  if (/[^\d\s()+.-]/.test(typed)) return null;
  const digits = typed.replace(/\D/g, "");
  const mobile = digits.match(/^(?:91|0)?([6-9]\d{9})$/);
  if (mobile) return `+91${mobile[1]}`;
  return typed.trim().startsWith("+") && !digits.startsWith("91") && /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
}

const tidy = (text: string) => text.normalize("NFKC").replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim();

export const Enquiry = z.object({
  // Telugu and Hindi names need marks (\p{M}) as well as letters.
  name: z.string().max(200).transform(tidy).refine((name) => /^\p{L}[\p{L}\p{M} .'’-]{1,59}$/u.test(name), "Please type your name. Use letters only."),
  phone: z.string().max(40).transform((typed, context) => {
    const phone = readPhone(typed);
    if (!phone) context.addIssue({ code: "custom", message: "Please type a 10-digit mobile number, or a number with its country code." });
    return phone ?? "";
  }),
  interest: z.enum(interests, "Please choose what it is about."),
  note: z.string().max(300, "Please keep the note under 300 letters.").transform(tidy).default(""),
  consent: z.literal(true, "Please tick the box, so the team may contact you."),
});

/** Returns a message for the user when they have asked too often, otherwise null. The address goes first, as in the chat. */
export async function tooManyEnquiries(address: string | null, userId: () => Promise<string>): Promise<string | null> {
  const over = (address && (await countMessage(`enquiry ${address}`, 5, 20))) || (await countMessage(`enquiry ${await userId()}`, 3, 5));
  return over ? "You've already sent a few requests. Please try again later." : null;
}

export async function saveEnquiry(userId: string, { name, phone, interest, note }: z.output<typeof Enquiry>): Promise<SavedEnquiry> {
  const [row] = await query<{ interest: string; created_at: Date }>(
    `insert into enquiries (user_id, name, phone, interest, note) values ($1, $2, $3, $4, $5)
     on conflict (user_id, phone) do update set name = excluded.name, interest = excluded.interest, note = excluded.note, status = 'new', created_at = now()
     returning interest, created_at`,
    [userId, name, phone, interest, note],
  );
  return { interest: row.interest, savedAt: new Date(row.created_at).toISOString() };
}

/** Only what the person needs to see that it was saved. The name and number are not sent back. */
export async function latestEnquiry(userId: string): Promise<SavedEnquiry | null> {
  const [row] = await query<{ interest: string; created_at: Date }>("select interest, created_at from enquiries where user_id = $1 order by created_at desc limit 1", [userId]);
  return row ? { interest: row.interest, savedAt: new Date(row.created_at).toISOString() } : null;
}

export const deleteEnquiries = (userId: string) => query("delete from enquiries where user_id = $1", [userId]);
export const forgetOldEnquiries = () => query(`delete from enquiries where created_at < now() - interval '${KEEP_DAYS} days'`);
