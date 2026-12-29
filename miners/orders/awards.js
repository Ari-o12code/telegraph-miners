import { fetchJson } from "../../lib/upstream.js";
import { tidy } from "../../lib/model.js";

const HOST = "api.usaspending.gov";
const FIELDS = ["Award ID", "Recipient Name", "Award Amount", "Start Date", "End Date", "Awarding Agency", "Description", "Contract Award Type"];
const short = (name) => String(name ?? "").toLowerCase().replace(/&/g, " and ").replace(/\b(?:the|inc|incorporated|corp|corporation|co|company|ltd|limited|llc|lp|llp|plc)\b\.?/g, " ").replace(/[^a-z0-9]+/g, " ").trim();

// Two spellings of one vendor, or null when either is missing.
export function sameVendor(one, two) {
  const [a, b] = [short(one), short(two)];
  if (!a || !b) return null;
  if (a === b || a.replaceAll(" ", "") === b.replaceAll(" ", "") || ` ${a} `.includes(` ${b} `) || ` ${b} `.includes(` ${a} `)) return true;
  const words = new Set(a.split(" "));
  const shared = b.split(" ").filter((word) => word.length > 3 && words.has(word)).length;
  return shared >= 2;
}

// US federal awards carry their order number, vendor and value in public.
export async function findAward(number, today) {
  const id = number.toUpperCase().replace(/[\s-]/g, "");
  if (!/^(?=.*\d)[A-Z0-9]{8,24}$/.test(id)) return null;
  const { data } = await fetchJson(`https://${HOST}/api/v2/search/spending_by_award/`, {
    hosts: [HOST], name: "USAspending", method: "POST", timeoutMs: 25_000, headers: { "content-type": "application/json" },
    body: JSON.stringify({ filters: { award_ids: [id], award_type_codes: ["A", "B", "C", "D"], time_period: [{ start_date: "2007-10-01", end_date: today }] }, fields: FIELDS, page: 1, limit: 10, sort: "Award Amount", order: "desc" }),
  });
  const found = (data?.results ?? []).filter((one) => String(one["Award ID"]).toUpperCase() === id);
  return found.map((one) => ({
    number: id, vendor: tidy(one["Recipient Name"], 120), amount: Number(one["Award Amount"]), start: tidy(one["Start Date"], 10), end: tidy(one["End Date"], 10),
    agency: tidy(one["Awarding Agency"], 100), about: tidy(one.Description, 200).toLowerCase(), kind: tidy(one["Contract Award Type"], 40).toLowerCase(),
  }));
}
