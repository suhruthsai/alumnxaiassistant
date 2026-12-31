import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { ApiError } from "@google/genai";

process.env.PGLITE_DIR = "memory://";
process.env.GEMINI_FDE_TALENT_HUNT_KEY = "test";
delete process.env.DATABASE_URL;

/** Stands in for Gemini and refuses every request, so the errors are the ones the real client throws. */
let refusal = { code: 429, message: "" };
let requests = 0;
const server = createServer((_, response) => {
  requests++;
  response.writeHead(refusal.code, { "Content-Type": "application/json" }).end(JSON.stringify({ error: { ...refusal, status: "RESOURCE_EXHAUSTED" } }));
}).listen(0);
process.env.GEMINI_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

const { contact } = await import("../src/lib/config.ts");
const { generate } = await import("../src/lib/gemini.ts");
const { failedReply } = await import("../src/lib/agent/failed.ts");
const { BusyError } = await import("../src/lib/slots.ts");

const refusedWith = async (code: number, message: string) => {
  refusal = { code, message };
  requests = 0;
  return generate([], "test", [{ role: "user", parts: [{ text: "Hi" }] }], {}).then(() => assert.fail("should be refused"), (error: unknown) => error);
};
test.after(() => {
  server.close();
  server.closeAllConnections();
});

test("says the AI credit is used up, and who can help instead", async () => {
  const reply = failedReply(await refusedWith(429, "Monthly budget used up"));
  assert.match(reply.content, /credit is used up/);
  assert.ok(reply.content.includes(contact.whatsapp) && reply.content.includes(contact.email));
  // Waiting a minute or trying again does not bring the credit back.
  assert.doesNotMatch(reply.content, /minute|many people|again/i);
  assert.equal(reply.outcome, "error");
  assert.equal(requests, 1, "a used-up budget must not be tried again");
});

test("still says busy when too many people ask at once", async () => {
  // Built by hand: the real client would first wait 8 seconds and try again.
  for (const error of [new BusyError("No free Gemini slot"), new ApiError({ status: 429, message: "Rate limit exceeded" })]) assert.match(failedReply(error).content, /Many people are asking/);
});

test("any other failure stays a plain sorry", async () => {
  for (const error of [new Error("fetch failed"), await refusedWith(400, "Bad request"), undefined]) {
    const { content } = failedReply(error);
    assert.match(content, /couldn't get an answer/);
    assert.doesNotMatch(content, /credit|Many people/);
  }
});
