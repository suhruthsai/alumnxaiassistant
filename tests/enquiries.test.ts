import assert from "node:assert/strict";
import { test } from "node:test";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
const { query } = await import("../src/lib/db.ts");
const { deleteEnquiries, Enquiry, forgetOldEnquiries, latestEnquiry, readPhone, saveEnquiry, tooManyEnquiries } = await import("../src/lib/enquiries.ts");
const user = async (token: string) => (await query<{ id: string }>("insert into users (token_hash) values ($1) returning id", [token]))[0].id;
const good = { name: "Asha Tester", phone: "98765 43210", interest: "AI FDE Accelerator", note: "Evenings, please", consent: true };
const rows = () => query<{ name: string; phone: string; status: string }>("select name, phone, status from enquiries");

test("reads phone numbers the way people type them", () => {
  for (const typed of ["98765 43210", "9876543210", "09876543210", "+91 98765-43210", "91 9876543210"]) assert.equal(readPhone(typed), "+919876543210", typed);
  assert.equal(readPhone("+1 (650) 555-1234"), "+16505551234");
  for (const typed of ["", "12345", "1234567890", "+91 12345 67890", "98765432101234567", "call me", "9876543210; drop table users", "6505551234567"]) assert.equal(readPhone(typed), null, typed);
});

test("takes real names in any script and refuses the rest", () => {
  const ok = (over: object) => Enquiry.safeParse({ ...good, ...over }).success;
  for (const name of ["Asha", "Asha O'Neil", "K. Asha Rani", "ఆశా రాణి", "आशा रानी"]) assert.ok(ok({ name }), name);
  for (const name of ["", "A", "12345", "<b>Asha</b>", "www.example.com/win", "a".repeat(61)]) assert.ok(!ok({ name }), name);
  assert.ok(!ok({ consent: false }) && !ok({ consent: undefined }) && !ok({ consent: "true" }));
  assert.ok(!ok({ interest: "Free money" }) && !ok({ note: "x".repeat(301) }));
  assert.ok(ok({ note: undefined }));
});

test("saves once per number, belongs to one visitor, and can be deleted", async () => {
  const [asha, stranger] = [await user("asha"), await user("stranger")];
  const saved = await saveEnquiry(asha, Enquiry.parse(good));
  assert.deepEqual(Object.keys(saved).sort(), ["interest", "savedAt"]);
  await query("update enquiries set status = 'done'");
  await saveEnquiry(asha, Enquiry.parse({ ...good, name: "Asha Rani", interest: "Personalised AI Mentorship" }));
  assert.deepEqual(await rows(), [{ name: "Asha Rani", phone: "+919876543210", status: "new" }]);
  assert.equal((await latestEnquiry(asha))?.interest, "Personalised AI Mentorship");
  assert.equal(await latestEnquiry(stranger), null);
  await deleteEnquiries(stranger);
  assert.equal((await rows()).length, 1);
  await deleteEnquiries(asha);
  assert.equal((await rows()).length, 0);
});

test("forgets enquiries after 90 days", async () => {
  const id = await user("old");
  await saveEnquiry(id, Enquiry.parse(good));
  await forgetOldEnquiries();
  assert.equal((await rows()).length, 1);
  await query("update enquiries set created_at = now() - interval '91 days'");
  await forgetOldEnquiries();
  assert.equal((await rows()).length, 0);
});

test("stops a flood, even with new cookies", async () => {
  const id = await user("flood");
  const mine = await Promise.all(Array.from({ length: 6 }, () => tooManyEnquiries(null, async () => id)));
  assert.equal(mine.filter((m) => m === null).length, 3);
  let created = 0;
  const flood = await Promise.all(Array.from({ length: 12 }, () => tooManyEnquiries("one address", () => user(`new ${created++}`))));
  assert.ok(flood.filter((m) => m === null).length <= 5);
  assert.ok(created <= 5);
});
