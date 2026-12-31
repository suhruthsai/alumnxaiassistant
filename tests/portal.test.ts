import assert from "node:assert/strict";
import { test } from "node:test";
import { onceMoreIfBusy } from "../src/lib/jobs/portal.ts";

test("a busy portal is asked once more, any other problem is not", async () => {
  let tries = 0;
  const failing = (message: string, times: number) => async () => {
    if (++tries <= times) throw new Error(message);
    return "jobs";
  };
  assert.equal(await onceMoreIfBusy(failing("503 Service Temporarily Unavailable", 1), 0), "jobs");
  assert.equal(tries, 2);
  tries = 0;
  await assert.rejects(onceMoreIfBusy(failing("503 Service Temporarily Unavailable", 9), 0));
  assert.equal(tries, 2);
  tries = 0;
  await assert.rejects(onceMoreIfBusy(failing("Request timed out", 9), 0));
  assert.equal(tries, 1);
});
