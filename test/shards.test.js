import assert from "node:assert/strict";
import { test } from "node:test";
import { file6, fileOf, head6, number, readPlace, rowAt } from "../miners/addresses/shards.js";

test("finds an address in the held tables", () => {
  assert.deepEqual([number("1.0.0.1"), fileOf(number("1.0.0.1")), fileOf(number("255.255.255.255"))], [16_777_217, "/4/8.txt", `/4/${(2047).toString(36)}.txt`]);
  assert.deepEqual([head6("2001:db8::1"), file6(head6("::1"))], [0x2001_0db8_0000, "/6/0.txt"]);
  const base = number("41.58.0.0");
  const table = ["NG|Lagos|Lagos|6.450|3.390\nGH|Greater Accra|Accra|5.560|-0.200", `${base.toString(36)}|0\n${(base + 512).toString(36)}|1`, `${(base + 10).toString(36)}|${(base + 20).toString(36)}|29465|MTN Nigeria`].join("\n\n");
  assert.deepEqual(readPlace(table, base + 15), { code: "NG", region: "Lagos", city: "Lagos", lat: 6.45, lon: 3.39, asn: 29465, isp: "MTN Nigeria" });
  assert.deepEqual([readPlace(table, base + 600).city, readPlace(table, base + 600).asn, readPlace(table, base - 1)], ["Accra", null, null]);
  assert.equal(rowAt(["5|a"], 4), null);
});
