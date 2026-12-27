import { PublicError, unavailable } from "../../lib/errors.js";
import { fetchJson } from "../../lib/upstream.js";

const HEX = /^0x[0-9a-f]*$/i;

// One batch of read calls to one node. A call error inside the batch fails it.
async function batch(host, name, calls) {
  const body = calls.map(([method, params], id) => ({ jsonrpc: "2.0", id, method, params }));
  const { data } = await fetchJson(`https://${host}/`, {
    name, hosts: [host], method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), timeoutMs: 6000,
  });
  if (!Array.isArray(data) || data.length !== calls.length) throw unavailable(`${name} sent an unreadable answer. Try again shortly.`);
  return calls.map((_, id) => {
    const answer = data.find((item) => item?.id === id);
    if (!answer || answer.error || !("result" in answer)) throw unavailable(`${name} could not answer that. Try again shortly.`);
    return answer.result;
  });
}

// Ask the first node that gives a usable answer. usable() can throw to try the next.
export async function read(chain, calls, usable = (results) => results) {
  let last;
  for (const host of chain.hosts) {
    try {
      return { ...usable(await batch(host, chain.name, calls)), node: host };
    } catch (error) {
      if (!(error instanceof PublicError) || error.status !== 503) throw error;
      last = error;
    }
  }
  throw last;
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
