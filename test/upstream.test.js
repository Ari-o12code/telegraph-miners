import assert from "node:assert/strict";
import { test } from "node:test";
import { notFound, unavailable } from "../lib/errors.js";
import { edgeCache, whenFree } from "../lib/upstream.js";

test("asks a busy source again, and stops at the last pause", async () => {
  let asked = 0;
  const busyFor = (times) => async () => {
    asked += 1;
    if (asked <= times) throw unavailable("The source is limiting calls right now.");
    return "answer";
  };
  assert.equal(await whenFree(busyFor(2), [1, 1]), "answer");
  assert.equal(asked, 3);
  asked = 0;
  await assert.rejects(whenFree(busyFor(9), [1, 1]), { status: 503 });
  assert.equal(asked, 3);
});

test("doesn't ask again after a clear answer", async () => {
  let asked = 0;
  await assert.rejects(whenFree(async () => { asked += 1; throw notFound("No such item."); }, [1, 1]), { status: 404 });
  assert.equal(asked, 1);
});

test("never keeps an error at the edge", () => {
  assert.deepEqual(edgeCache(60).cacheTtlByStatus, { "200-299": 60, "300-599": -1 });
});
