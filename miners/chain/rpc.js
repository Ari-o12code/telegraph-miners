import { PublicError, unavailable } from "../../lib/errors.js";
import { fetchJson, whenFree } from "../../lib/upstream.js";

const HEX = /^0x[0-9a-f]*$/i;
// Every free node takes at least this many calls in one batch.
const BATCH = 3;
// How long to wait before asking again when every node is busy. Telegraph allows 90 seconds.
export const patience = { pauses: [2000, 5000, 9000, 12_000] };
// How long to wait on one node before asking the next as well.
const HEAD_START_MS = 1000;

async function batch(host, name, calls) {
  if (calls.length <= BATCH) return send(host, name, calls);
  const parts = [];
  for (let i = 0; i < calls.length; i += BATCH) parts.push(send(host, name, calls.slice(i, i + BATCH)));
  return (await Promise.all(parts)).flat();
}

// One batch of read calls to one node. A call error inside the batch fails it.
async function send(host, name, calls) {
  const body = calls.map(([method, params], id) => ({ jsonrpc: "2.0", id, method, params }));
  const { data } = await fetchJson(`https://${host}`, {
    name, hosts: [host.split("/")[0]], method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), timeoutMs: 6000,
  });
  if (!Array.isArray(data) || data.length !== calls.length) throw unavailable(`${name} sent an unreadable answer. Try again shortly.`);
  return calls.map((_, id) => {
    const answer = data.find((item) => item?.id === id);
    if (!answer || answer.error || !("result" in answer)) throw unavailable(`${name} could not answer that. Try again shortly.`);
    return answer.result;
  });
}

// Ask the first node, and the next one too when it fails or is slow. The first usable
// answer wins. usable() can throw to leave the answer to the other node.
export const read = (chain, calls, usable, headStart) => whenFree(() => race(chain, calls, usable, headStart), patience.pauses);

export function race(chain, calls, usable = (results) => results, headStart = HEAD_START_MS) {
  return new Promise((resolve, reject) => {
    let next = 0;
    let failed = 0;
    let timer;
    const start = () => {
      clearTimeout(timer);
      const host = chain.hosts[next];
      if (host === undefined) return;
      next += 1;
      timer = setTimeout(start, headStart);
      batch(host, chain.name, calls).then((results) => ({ ...usable(results), node: host })).then((found) => {
        clearTimeout(timer);
        resolve(found);
      }, (error) => {
        failed += 1;
        const retriable = error instanceof PublicError && error.status === 503;
        if (!retriable || failed === chain.hosts.length) {
          clearTimeout(timer);
          reject(error);
        } else start();
      });
    };
    start();
  });
}

export const LATEST = ["eth_getBlockByNumber", ["latest", false]];

export function readBlock(block, name) {
  if (!HEX.test(block?.number ?? "") || !HEX.test(block?.timestamp ?? "")) throw unavailable(`${name} sent an unreadable block. Try again shortly.`);
  return { number: Number(BigInt(block.number)), time: new Date(Number(BigInt(block.timestamp)) * 1000).toISOString(), baseFee: HEX.test(block.baseFeePerGas ?? "") ? BigInt(block.baseFeePerGas) : null };
}

export function toBig(value, name) {
  if (typeof value !== "string" || !HEX.test(value) || value.length < 3) throw unavailable(`${name} sent an unreadable number. Try again shortly.`);
  return BigInt(value);
}

// Write a whole number of base units as an exact decimal.
export function inUnits(amount, decimals) {
  const digits = amount.toString().padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals);
  const part = decimals > 0 ? digits.slice(-decimals).replace(/0+$/, "") : "";
  return part ? `${whole}.${part}` : whole;
}
