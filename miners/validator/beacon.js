import { badInput, notFound, unavailable } from "../../lib/errors.js";
import { edgeCache, fetchJson, whenFree } from "../../lib/upstream.js";
import { inUnits } from "../chain/rpc.js";

const BEACON = "ethereum-beacon-api.publicnode.com";
const GWEI = 9;

export async function validatorBalance({ validator_index: raw }) {
  const text = raw.replace(/^(?:validator )?(?:index )?#?/i, "").replace(/(?<=\d),(?=\d{3})/g, "");
  const inside = /^\d{1,10}$/.test(text) ? text : raw.match(/\b(?:validator|index)\s*(?:index|number)?\s*#?(\d{1,10})\b/i)?.[1] ?? (raw.match(/\d+/g)?.length === 1 && !/[-.]\d|0x/.test(raw) ? raw.match(/\d+/)[0].slice(0, 11) : "");
  if (!inside || inside.length > 10) throw badInput("validator_index must be a whole number, for example 1000.");
  const index = String(Number(inside));
  const { status, data } = await whenFree(() => fetchJson(`https://${BEACON}/eth/v1/beacon/states/finalized/validators/${index}`, { name: "The Ethereum beacon node", hosts: [BEACON], cf: edgeCache(300) }));
  if (status === 404) throw notFound(`Ethereum has no validator with index ${index}.`);
  const found = data?.data;
  const validator = found?.validator;
  if (found?.index !== index || !/^\d+$/.test(validator?.effective_balance ?? "") || typeof found.status !== "string") throw unavailable("The Ethereum beacon node's answer has changed, so I can't read it safely.");
  const eth = inUnits(BigInt(validator.effective_balance), GWEI);
  const state = found.status.replaceAll("_", " ");
  return {
    validator_index: Number(index), effective_balance: Number(validator.effective_balance), unit: "gwei", effective_balance_eth: Number(eth), balance: Number(found.balance), status: found.status, slashed: validator.slashed === true,
    source: BEACON,
    answer: `${validator.effective_balance} gwei. Ethereum validator ${index} has an effective balance of ${eth} ETH. Its status is ${state} and it has ${validator.slashed ? "" : "not "}been slashed, at the latest finalized state.`,
  };
}
