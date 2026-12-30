import { notFound, unavailable } from "../../lib/errors.js";
import { fetchText } from "../../lib/upstream.js";
import { local } from "./clock.js";

const HOUR = 3_600_000;
const two = (number) => String(number).padStart(2, "0");
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// When clocks go back, one local hour comes twice: summer time first.
const pick = (rows, hour, zone) => (rows.length === 2 ? rows[local(hour, zone).offset === local(hour - HOUR, zone).offset ? 0 : 1] : rows[0]);

async function report(market, host, path, maxBytes) {
  const { status, text } = await fetchText(`https://${host}${path}`, { name: market, hosts: [host], maxBytes, timeoutMs: 20_000, moves: 2 });
  if (status === 404) throw notFound(`${market} has no day-ahead file for that day yet, or no longer keeps it.`);
  return text;
}

const CHICAGO = "America/Chicago";
export async function ercot(point, hour) {
  const { day, date, clock } = local(hour, CHICAGO);
  const html = await report("ERCOT", "www.ercot.com", `/content/cdr/html/${day}_dam_spp.html`, 500_000);
  const rows = html.split(/<tr[\s>]/i).map((row) => [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(([, cell]) => cell.replace(/<[^>]*>|&nbsp;/g, "").trim()));
  const at = rows.find((cells) => cells.includes("Hour Ending"))?.indexOf(point) ?? -1;
  if (at === -1) throw unavailable("ERCOT's page has changed, so I can't read it safely.");
  const row = pick(rows.filter((cells) => cells[0] === date && Number.parseInt(cells[1], 10) === clock + 1), hour, CHICAGO);
  if (!row) throw notFound(`ERCOT lists no ${point} price for that hour.`);
  return { price: Number(row[at]), currency: "USD", source: "ERCOT" };
}

// MISO keeps Eastern Standard Time all year.
export async function miso(node, hour) {
  const est = new Date(hour - 5 * HOUR).toISOString();
  const text = await report("MISO", "docs.misoenergy.org", `/marketreports/${est.slice(0, 10).replaceAll("-", "")}_da_expost_lmp.csv`, 12_000_000);
  if (!text.slice(0, 1000).includes("Eastern Standard Time")) throw unavailable("MISO's file has changed, so I can't read it safely.");
  const found = text.match(new RegExp(`^${escape(node)},[^,\\n]*,LMP,([^\\r\\n]*)`, "im"));
  if (!found) throw notFound(`MISO lists no node named ${node}.`);
  return { price: Number(found[1].split(",")[Number(est.slice(11, 13))]), currency: "USD", source: "MISO" };
}

const EASTERN = "America/New_York";
export async function isoNe(name, hour) {
  const { day, date, clock } = local(hour, EASTERN);
  const text = await report("ISO New England", "www.iso-ne.com", `/static-transform/csv/histRpts/da-lmp/WW_DALMP_ISO_${day}.csv`, 12_000_000);
  const rows = [...text.matchAll(new RegExp(`^"D","${date}","${two(clock + 1)}X?","\\d+","${escape(name)}","[^"]*",(-?[\\d.]+)`, "gm"))].map(([, price]) => price);
  if (rows.length === 0) throw notFound(`ISO New England lists no ${name} price for that hour.`);
  return { price: Number(pick(rows, hour, EASTERN)), currency: "USD", source: "ISO New England" };
}

export async function spp(name, hour) {
  const { day } = local(hour, CHICAGO);
  const end = new Date(hour + HOUR).toISOString();
  const path = `/${day.slice(0, 4)}/${day.slice(4, 6)}/By_Day/DA-LMP-SL-${day}0100.csv`;
  const text = await report("SPP", "portal.spp.org", `/file-browser-api/download/da-lmp-by-settlement-location?path=${encodeURIComponent(path)}`, 12_000_000);
  const stamp = `${end.slice(5, 7)}/${end.slice(8, 10)}/${end.slice(0, 4)} ${end.slice(11, 13)}:00:00`;
  const found = text.match(new RegExp(`,${stamp},(?:[A-Z]+,)?${escape(name)},[^,]*,(-?[\\d.]+),`));
  if (!found) throw notFound(`SPP lists no ${name} price for that hour.`);
  return { price: Number(found[1]), currency: "USD", source: "SPP" };
}

// Every hour of one trading day, from one file. Each row is an hour's start and its price.
export async function ercotDay(point, starts) {
  const { day, date } = local(starts[0], CHICAGO);
  const html = await report("ERCOT", "www.ercot.com", `/content/cdr/html/${day}_dam_spp.html`, 500_000);
  const rows = html.split(/<tr[\s>]/i).map((row) => [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(([, cell]) => cell.replace(/<[^>]*>|&nbsp;/g, "").trim()));
  const at = rows.find((cells) => cells.includes("Hour Ending"))?.indexOf(point) ?? -1;
  if (at === -1) throw unavailable("ERCOT's page has changed, so I can't read it safely.");
  return inOrder(rows.filter((cells) => cells[0] === date).map((cells) => Number(cells[at])), starts);
}
export async function misoDay(node, starts) {
  const est = new Date(starts[0] - 5 * HOUR).toISOString();
  const text = await report("MISO", "docs.misoenergy.org", `/marketreports/${est.slice(0, 10).replaceAll("-", "")}_da_expost_lmp.csv`, 12_000_000);
  const found = text.match(new RegExp(`^${escape(node)},[^,\\n]*,LMP,([^\\r\\n]*)`, "im"));
  if (!found) throw notFound(`MISO lists no node named ${node}.`);
  return inOrder(found[1].split(",").map(Number), starts);
}
export async function isoNeDay(name, starts) {
  const { day, date } = local(starts[0], EASTERN);
  const text = await report("ISO New England", "www.iso-ne.com", `/static-transform/csv/histRpts/da-lmp/WW_DALMP_ISO_${day}.csv`, 12_000_000);
  return inOrder([...text.matchAll(new RegExp(`^"D","${date}","\\d\\dX?","\\d+","${escape(name)}","[^"]*",(-?[\\d.]+)`, "gm"))].map(([, price]) => Number(price)), starts);
}
export async function sppDay(name, starts) {
  const { day } = local(starts[0], CHICAGO);
  const path = `/${day.slice(0, 4)}/${day.slice(4, 6)}/By_Day/DA-LMP-SL-${day}0100.csv`;
  const text = await report("SPP", "portal.spp.org", `/file-browser-api/download/da-lmp-by-settlement-location?path=${encodeURIComponent(path)}`, 12_000_000);
  return inOrder([...text.matchAll(new RegExp(`,\\d\\d/\\d\\d/\\d{4} \\d\\d:00:00,(?:[A-Z]+,)?${escape(name)},[^,]*,(-?[\\d.]+),`, "g"))].map(([, price]) => Number(price)), starts);
}
function inOrder(prices, starts) {
  if (prices.length < starts.length || prices.slice(0, starts.length).some((price) => !Number.isFinite(price))) throw notFound("That market lists no full day of prices for that date yet.");
  return starts.map((hour, i) => ({ hour, price: prices[i] }));
}
