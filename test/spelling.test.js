import assert from "node:assert/strict";
import { test } from "node:test";
import { proofread } from "../miners/grammar/proofread.js";
import { isWord, nearest, respell } from "../miners/grammar/spelling.js";

test("spelling: finds the nearest word and leaves names and real words alone", () => {
  assert.equal(nearest("cabnet"), "cabinet");
  assert.equal(nearest("togther"), "together");
  assert.ok(isWord("aardvark") && isWord("zoology") && isWord("recognised") && !isWord("explaned"));
  assert.equal(respell("Abeokuta", false), null);
  assert.equal(respell("NASA", false), null);
});

test("spelling: a text is put right without a model", async () => {
  const seen = await proofread({ text: "The librarian explaned where the maps were kept." });
  assert.equal(seen.corrected_text, "The librarian explained where the maps were kept.");
  assert.equal(seen.error_count, 1);
});
