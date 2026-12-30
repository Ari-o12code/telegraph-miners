import { badInput, notFound, unavailable } from "../../lib/errors.js";
import { edgeCache, fetchJson, whenFree } from "../../lib/upstream.js";
import { inUnits } from "../chain/rpc.js";

const BEACON = "ethereum-beacon-api.publicnode.com";
const GWEI = 9;
const GENESIS = 1_606_824_023;
const EPOCH_SECONDS = 384;

// An epoch far in the future means that it hasn't been set.
const when = (epoch, now) => {
  const at = (GENESIS + Number(epoch) * EPOCH_SECONDS) * 1000;
  return /^\d{1,9}$/.test(epoch ?? "") && at < now + 366 * 86_400_000 ? `epoch ${epoch} (${new Date(at).toISOString().slice(0, 10)})` : null;
};
const eth4 = (gwei) => Number((Number(gwei) / 1e9).toFixed(4));
const ask = (state, index, seconds) => fetchJson(`https://${BEACON}/eth/v1/beacon/states/${state}/validators/${index}`, { name: "The Ethereum beacon node", hosts: [BEACON], cf: edgeCache(seconds) });

// What the record says of its duties: when it began and ended, and whether its balance is still growing.
function duties({ status, balance, validator }, latest, now) {
  const [began, ended, free] = [validator.activation_epoch, validator.exit_epoch, validator.withdrawable_epoch].map((epoch) => when(epoch, now));
  const start = began ? ` It became active at ${began}` : "";
  if (/^pending/.test(status)) return `${start ? `${start}.` : ""} It is waiting to be activated, so it has no duties yet.`;
  if (/^(?:exited|withdrawal)/.test(status)) return `${start}${ended ? `${start ? " and exited" : " It exited"} at ${ended}` : ""}.${free ? ` Its stake could be withdrawn from ${free}.` : ""} It no longer attests or proposes blocks.${status === "withdrawal_done" && !validator.slashed ? " Its balance is zero because the stake was paid out, which is not a penalty." : ""}`;
  const change = latest && latest.status === status ? Number(latest.balance) - Number(balance) : null;
  const pace = change === null || change === 0 ? "" : change > 0 ? ` Its balance has grown by ${change.toLocaleString("en-US")} gwei since that state, so it is attesting and earning rewards.` : change > -1_000_000 ? ` Its balance has fallen by ${(-change).toLocaleString("en-US")} gwei since that state, which is what missed attestations cost.` : ` Its balance has fallen by ${eth4(-change)} ETH since that state, which fits a payout of rewards.`;
  return `${start}${start ? "." : ""}${ended ? ` It leaves at ${ended}.` : ""} Its full balance is ${eth4(balance)} ETH.${pace}`;
}

export async function validatorBalance({ validator_index: raw }) {
  const text = raw.replace(/^(?:validator )?(?:index )?#?/i, "").replace(/(?<=\d),(?=\d{3})/g, "");
  const inside = /^\d{1,10}$/.test(text) ? text : raw.match(/\b(?:validator|index)\s*(?:index|number)?\s*#?(\d{1,10})\b/i)?.[1] ?? (raw.match(/\d+/g)?.length === 1 && !/[-.]\d|0x/.test(raw) ? raw.match(/\d+/)[0].slice(0, 11) : "");
  if (!inside || inside.length > 10) throw badInput("validator_index must be a whole number, for example 1000.");
  const index = String(Number(inside));
  const [{ status, data }, head] = await Promise.all([whenFree(() => ask("finalized", index, 300)), ask("head", index, 60).catch(() => null)]);
  if (status === 404) throw notFound(`Ethereum has no validator with index ${index}.`);
  const found = data?.data;
  const validator = found?.validator;
  if (found?.index !== index || !/^\d+$/.test(validator?.effective_balance ?? "") || typeof found.status !== "string") throw unavailable("The Ethereum beacon node's answer has changed, so I can't read it safely.");
  const eth = inUnits(BigInt(validator.effective_balance), GWEI);
  const state = found.status.replaceAll("_", " ");
  const now = Date.now();
  const latest = head?.data?.data?.index === index ? head.data.data : null;
  return {
    validator_index: Number(index), effective_balance: Number(validator.effective_balance), unit: "gwei", effective_balance_eth: Number(eth), balance: Number(found.balance), status: found.status, slashed: validator.slashed === true,
    activation_epoch: when(validator.activation_epoch, now) ? Number(validator.activation_epoch) : null, exit_epoch: when(validator.exit_epoch, now) ? Number(validator.exit_epoch) : null,
    source: BEACON,
    answer: `${validator.effective_balance} gwei. Ethereum validator ${index} has an effective balance of ${eth} ETH. Its status is ${state} and it has ${validator.slashed ? "" : "not "}been slashed, at the latest finalized state.${duties(found, latest, now)}`,
  };
}
