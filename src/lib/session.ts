import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { query } from "./db.ts";

const COOKIE = "alumnx_session";
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** The visitor's user id, or null if they have no session yet. */
export async function currentUserId(): Promise<string | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [user] = await query<{ id: string }>("select id from users where token_hash = $1", [hash(token)]);
  return user?.id ?? null;
}

/** Guests get a private, random session on their first message, so there is no sign-up wall. Every message renews it for 90 days. */
export async function ensureUserId(): Promise<string> {
  const jar = await cookies();
  const existing = await currentUserId();
  const token = (existing && jar.get(COOKIE)?.value) || randomBytes(32).toString("base64url");
  const id = existing ?? (await query<{ id: string }>("insert into users (token_hash) values ($1) returning id", [hash(token)]))[0].id;
  jar.set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 90 });
  return id;
}
