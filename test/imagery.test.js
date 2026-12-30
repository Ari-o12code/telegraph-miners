import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import test from "node:test";
import { levels, readWindow, toUtm } from "../miners/imagery/raster.js";
import { firstSentence } from "../miners/imagery/place.js";
import { asksMethod, guide } from "../miners/imagery/guide.js";
import { compare, readWhen, report } from "../miners/imagery/scene.js";
import { mockFetch } from "./helpers.js";

// A one-tile, 16 by 16 pixel, 8-bit image with horizontal differencing.
function tiff(pixel) {
  const raw = new Uint8Array(256);
  for (let y = 0; y < 16; y += 1) for (let x = 0; x < 16; x += 1) raw[y * 16 + x] = (pixel(x, y) - (x ? pixel(x - 1, y) : 0)) & 0xff;
  const packed = deflateSync(raw);
  const bytes = new Uint8Array(400 + packed.length);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, 0x4949, true); view.setUint16(2, 42, true); view.setUint32(4, 8, true);
  const tags = [[256, 16], [257, 16], [258, 8], [317, 2], [322, 16], [323, 16], [324, 400], [325, packed.length]];
  view.setUint16(8, tags.length, true);
  tags.forEach(([tag, value], i) => { const at = 10 + i * 12; view.setUint16(at, tag, true); view.setUint16(at + 2, 4, true); view.setUint32(at + 4, 1, true); view.setUint32(at + 8, value, true); });
  bytes.set(packed, 400);
  return bytes;
}

test("reads a window of a tiled image", async () => {
  const file = tiff((x, y) => (x < 8 ? 6 : 4) + (y < 0 ? 1 : 0));
  assert.deepEqual(levels(file).map(({ width, tile, predictor }) => [width, tile, predictor]), [[16, 16, 2]]);
  mockFetch({ "sentinel-cogs.s3.us-west-2.amazonaws.com": (url, init) => {
    const [, from, to] = init.headers.range.match(/bytes=(\d+)-(\d+)/).map(Number);
    return new Response(file.slice(from, to + 1), { status: 206 });
  } });
  const { pixels, side } = await readWindow("https://sentinel-cogs.s3.us-west-2.amazonaws.com/a.tif", { east: 500_160, north: 5_999_840, size: 80, step: 20 }, [20, 0, 500_000, 0, -20, 6_000_000], 16);
  assert.equal(side, 4);
  assert.deepEqual([...pixels.slice(0, 4)], [6, 6, 4, 4]);
});

test("turns latitude and longitude into map metres", () => {
  const { east, north } = toUtm(48.8582, 2.2945, 32631);
  assert.ok(Math.abs(east - 448_252) < 5 && Math.abs(north - 5_411_943) < 15, `${east} ${north}`);
  assert.ok(toUtm(-33.86, 151.2, 32756).north > 6_000_000);
});

test("reads which dates a question is about", () => {
  const read = (text) => readWhen(text, "2026-12-29");
  assert.deepEqual(read("What changed between 2019 and 2024?"), { now: "2024-12-29", then: "2019-12-29" });
  assert.deepEqual(read("forest loss since 2020"), { now: "2026-12-29", then: "2020-12-29" });
  assert.deepEqual(read("flooding on 5 June 2025"), { now: "2025-06-05", then: null });
  assert.deepEqual(read("latest view"), { now: "2026-12-29", then: null });
});

const view = (date, labels, green) => {
  const pixels = Uint16Array.from({ length: 100 }, (_, i) => labels(i));
  const count = { vegetation: 0, bare: 0, water: 0, snow: 0, cloud: 0, other: 0, seen: 100, clear: 100 };
  for (const value of pixels) count[{ 4: "vegetation", 5: "bare", 6: "water" }[value]] += 1;
  return { date, count, clear: 1, map: { pixels, side: 10, scale: 80 }, green: Float32Array.from({ length: 100 }, (_, i) => green(i)), scene: { assets: {} } };
};

test("measures change between two views and leads with what was asked", () => {
  const now = view("2026-12-20", (i) => (i < 20 ? 6 : i < 60 ? 5 : 4), (i) => (i < 60 ? 0.1 : 0.6));
  const before = view("2025-12-18", (i) => (i < 30 ? 6 : 4), (i) => (i < 30 ? 0 : 0.6));
  const change = compare(now, before);
  assert.deepEqual([change.waterLost, change.waterGained, change.lost, change.bareGained], [10, 0, 30, 30]);
  const place = { label: "Lake Test", lat: 1, lon: 2, about: "Lake Test is a lake." };
  const water = report({ place, size: 10_000, view: now, before, text: "Is the lake shrinking?" });
  assert.match(water.answer, /^Water cover has shrunk by about 6 hectares since 2025-12-18\. The 10 km square around Lake Test/);
  assert.match(report({ place, size: 10_000, view: now, before, text: "deforestation" }).answer, /^About 19 hectares lost green cover and almost no land gained it since 2025-12-18\./);
  assert.ok(water.brief.length <= 80 && /water: 20%|vegetation: 40%/.test(water.brief));
  assert.match(report({ place, size: 10_000, view: now, before: null, text: "how many ships" }).answer, /^Single ships, vehicles and aircraft can't be counted reliably/);
});

test("keeps one clean sentence about the place", () => {
  assert.equal(firstSentence("Lake Mead (/miːd/) is a reservoir formed by the Hoover Dam on the Colorado River. It is large."), "Lake Mead is a reservoir formed by the Hoover Dam on the Colorado River.");
});

test("answers a question on method from standard facts when the model is away", async () => {
  assert.equal(asksMethod("What does the latest satellite image of Abuja show?"), false);
  const said = await guide("How is burn severity calculated after a fire?", null, "");
  assert.match(said.text, /dNBR/);
  assert.equal(await guide("Why is the sky blue?", null, ""), null);
});
