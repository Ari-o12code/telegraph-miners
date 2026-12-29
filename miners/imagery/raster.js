// Read one window of a cloud-optimised GeoTIFF with range requests.
import { fetchBytes } from "../../lib/upstream.js";

const HOST = "sentinel-cogs.s3.us-west-2.amazonaws.com";
const HEAD = 16_384;

const range = (url, start, length) => fetchBytes(url, { hosts: [HOST], name: "The Sentinel-2 archive", headers: { range: `bytes=${start}-${start + length - 1}` }, timeoutMs: 15_000, maxBytes: 4_000_000, partial: true }).then(({ bytes }) => bytes);

async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function levels(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint16(0, true) !== 0x4949 || view.getUint16(2, true) !== 42) throw new Error("not a GeoTIFF that can be read");
  const found = [];
  for (let at = view.getUint32(4, true); at > 0 && at < bytes.length - 200;) {
    const count = view.getUint16(at, true);
    const tags = {};
    for (let i = 0; i < count; i += 1) {
      const entry = at + 2 + i * 12;
      const type = view.getUint16(entry + 2, true);
      const many = view.getUint32(entry + 4, true);
      const size = type === 3 ? 2 : 4;
      const where = many * size <= 4 ? entry + 8 : view.getUint32(entry + 8, true);
      tags[view.getUint16(entry, true)] = { many, read: (n) => (size === 2 ? view.getUint16(where + n * 2, true) : view.getUint32(where + n * 4, true)), end: where + many * size };
    }
    const one = (tag, other = 1) => (tags[tag] ? tags[tag].read(0) : other);
    if (tags[324] && Math.max(tags[324].end, tags[325].end) <= bytes.length) found.push({ width: one(256), height: one(257), bits: one(258), predictor: one(317), tile: one(322), offset: tags[324].read, length: tags[325].read });
    at = view.getUint32(at + 2 + count * 12, true);
  }
  return found;
}

// The pixels of a square window, at the level closest to the wanted pixel size. Outside the image they are 0.
export async function readWindow(url, { east, north, size, step }, [pixel, , left, , , top], fullWidth) {
  const all = levels(await range(url, 0, HEAD));
  const extent = pixel * fullWidth;
  const level = all.reduce((best, one) => (Math.abs(extent / one.width - step) < Math.abs(extent / best.width - step) ? one : best));
  const scale = extent / level.width;
  const col = Math.round((east - size / 2 - left) / scale);
  const line = Math.round((top - north - size / 2) / scale);
  const side = Math.round(size / scale);
  const out = new Uint16Array(side * side);
  const across = Math.ceil(level.width / level.tile);
  const span = (from, limit) => { const list = []; for (let n = Math.max(0, Math.floor(from / level.tile)); n <= Math.floor((from + side - 1) / level.tile) && n * level.tile < limit; n += 1) list.push(n); return list; };
  await Promise.all(span(line, level.height).flatMap((ty) => span(col, level.width).map(async (tx) => {
    const index = ty * across + tx;
    if (!level.length(index)) return;
    const raw = await inflate(await range(url, level.offset(index), level.length(index)));
    const data = level.bits === 16 ? new Uint16Array(raw.buffer, 0, raw.length >> 1) : raw;
    const x0 = tx * level.tile;
    const y0 = ty * level.tile;
    const mask = level.bits === 16 ? 0xffff : 0xff;
    for (let y = Math.max(0, line - y0); y < Math.min(level.tile, line + side - y0); y += 1) {
      const start = y * level.tile;
      const last = Math.min(level.tile, col + side - x0);
      let value = 0;
      for (let x = 0; x < last; x += 1) {
        value = level.predictor === 2 ? (value + data[start + x]) & mask : data[start + x];
        if (x0 + x >= col && x0 + x < level.width && y0 + y < level.height) out[(y0 + y - line) * side + x0 + x - col] = value;
      }
    }
  })));
  return { pixels: out, side, scale };
}

// Latitude and longitude to metres in a UTM zone (WGS 84).
export function toUtm(lat, lon, epsg) {
  const a = 6378137;
  const e2 = 0.00669437999014;
  const k0 = 0.9996;
  const rad = Math.PI / 180;
  const middle = ((epsg % 100) * 6 - 183) * rad;
  const phi = lat * rad;
  const ep = e2 / (1 - e2);
  const n = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  const t = Math.tan(phi) ** 2;
  const c = ep * Math.cos(phi) ** 2;
  const A = (lon * rad - middle) * Math.cos(phi);
  const m = a * ((1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256) * phi - ((3 * e2) / 8 + (3 * e2 ** 2) / 32 + (45 * e2 ** 3) / 1024) * Math.sin(2 * phi) + ((15 * e2 ** 2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * phi) - ((35 * e2 ** 3) / 3072) * Math.sin(6 * phi));
  const east = k0 * n * (A + ((1 - t + c) * A ** 3) / 6 + ((5 - 18 * t + t ** 2 + 72 * c - 58 * ep) * A ** 5) / 120) + 500_000;
  const north = k0 * (m + n * Math.tan(phi) * (A ** 2 / 2 + ((5 - t + 9 * c + 4 * c ** 2) * A ** 4) / 24 + ((61 - 58 * t + t ** 2 + 600 * c - 330 * ep) * A ** 6) / 720));
  return { east, north: lat < 0 && Math.floor(epsg / 100) === 327 ? north + 10_000_000 : north };
}
