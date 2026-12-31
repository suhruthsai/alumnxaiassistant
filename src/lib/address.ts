import { createHash } from "node:crypto";

/** A hash of the visitor's address, or null on a laptop. On Vercel this header is set by Vercel, so a visitor cannot fake it. */
export function addressOf(request: Request): string | null {
  const address = request.headers.get("x-forwarded-for")?.split(",")[0].trim();
  if (!address || /^(::1|(::ffff:)?127\.0\.0\.1)$/.test(address)) return null;
  return createHash("sha256").update(address).digest("hex");
}
