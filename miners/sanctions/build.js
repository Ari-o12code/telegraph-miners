// Turn the published lists into small files, one for each group of words.
import { DETAIL_FILES, SHARDS, detailFile, plain, shardOf, walletKey, wordsOf } from "./names.js";

export function* readCsv(text, comma = ",") {
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const letter = text[i];
    if (quoted) {
      if (letter !== '"') cell += letter;
      else if (text[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
    } else if (letter === '"') quoted = true;
    else if (letter === comma) { row.push(cell); cell = ""; } else if (letter === "\n") {
      row.push(cell.replace(/\r$/, ""));
      yield row;
      row = [];
      cell = "";
    } else cell += letter;
  }
  if (cell || row.length > 0) yield [...row, cell];
}

const tidy = (text) => String(text ?? "").replaceAll("\\n", " ").replace(/^-0-\s*$/, "").replace(/[\t\r\n]+/g, " ").replace(/\s+/g, " ").trim();

// OFAC cuts a long remark and carries on in a second file.
const WALLET = /Digital Currency Address - \S+ ([A-Za-z0-9]{20,100})/g;
const imoOf = (text) => String(text).match(/\bIMO (\d{7})\b/)?.[1] ?? "";

// What an entry says about itself, as one line: "Title: x; Flag: y; ...".
const LONGEST = 900;
const says = (parts) => Object.entries(parts).filter(([, text]) => text).map(([name, text]) => (name === "_" ? text : `${name}: ${text}`)).join("; ").slice(0, LONGEST);
const withoutWallets = (text) => {
  const count = [...text.matchAll(WALLET)].length;
  return `${tidy(text.replace(/(?:alt\. )?(?:Secondary sanctions risk:|Additional Sanctions Information|Transactions Prohibited For|Website|Email Address|Executive Order 13662 Directive Determination)[^;]*(?:;\s*|\.?$)/g, "").replace(/(?:alt\. )?Digital Currency Address - \S+ [A-Za-z0-9]{20,100}[;.]?\s*/g, ""))}${count ? ` ${count} crypto ${count === 1 ? "address is" : "addresses are"} listed for it.` : ""}`.trim();
};

// Each entry: list code, id, kind, main name, other names, programme, date added and birth year.
export function readOfac(code, main, aliases, comments = "") {
  const entries = new Map();
  const rest = new Map([...readCsv(comments)].filter(([id]) => /^\d+$/.test(id)).map(([id, text]) => [id, text]));
  for (const cells of readCsv(main)) {
    if (cells.length < 4 || !/^\d+$/.test(cells[0])) continue;
    const kind = { individual: "person", vessel: "ship", aircraft: "aircraft" }[tidy(cells[2])] ?? "body";
    const remarks = `${(cells[11] ?? "").trimEnd()}${rest.get(cells[0]) ?? ""}`;
    entries.set(cells[0], { list: code, id: cells[0], kind, name: tidy(cells[1]), names: [], programme: tidy(cells[3]).replace(/\] \[/g, ", ").slice(0, 120), added: "", born: remarks.match(/DOB (?:circa )?(?:\d{1,2} )?(?:[A-Z][a-z]{2} )?(\d{4})/)?.[1] ?? "", imo: kind === "ship" ? imoOf(remarks) : "", wallets: [...remarks.matchAll(WALLET)].map(([, address]) => address),
      detail: says({ Title: tidy(cells[4]), "Vessel type": kind === "ship" ? tidy(cells[6]) : "", Flag: tidy(cells[9]), Owner: tidy(cells[10]), _: withoutWallets(tidy(remarks)) }) });
  }
  for (const cells of readCsv(aliases)) if (cells.length >= 4 && entries.has(cells[0])) entries.get(cells[0]).names.push(tidy(cells[3]));
  return [...entries.values()];
}

const day = (text) => { const [, d, m, y] = String(text).match(/(\d{2})\/(\d{2})\/(\d{4})/) ?? []; return y ? `${y}-${m}-${d}` : ""; };

export function readUk(text) {
  const rows = readCsv(text);
  let header = null;
  const entries = new Map();
  for (const cells of rows) {
    if (!header) { if (cells.includes("Unique ID")) header = Object.fromEntries(cells.map((name, i) => [name.trim(), i])); continue; }
    const at = (name) => tidy(cells[header[name]]);
    const id = at("Unique ID");
    if (!id) continue;
    const given = ["Name 1", "Name 2", "Name 3", "Name 4", "Name 5"].map(at).filter(Boolean).join(" ");
    const name = [at("Name 6"), given].filter(Boolean).join(given ? ", " : "");
    if (!name) continue;
    if (!entries.has(id)) {
      entries.set(id, {
        list: "K", id, kind: { Individual: "person", Ship: "ship" }[at("Designation Type")] ?? "body", name: "", names: [], added: day(at("Date Designated")), born: at("D.O.B").match(/(\d{4})/)?.[1] ?? "",
        programme: at("Regime Name").replace(/^The /, "").replace(/ \((?:Sanctions|EU Exit)\).*$/, "").replace(/ Regulations.*$/, "").slice(0, 60), imo: at("IMO number").match(/\d{7}/)?.[0] ?? "",
        detail: says({ Position: at("Position"), DOB: at("D.O.B"), nationality: at("Nationality(/ies)"), "Vessel type": at("Type of ship"), Flag: at("Current believed flag of ship"), "IMO": at("IMO number"), Reasons: at("UK Statement of Reasons"), Notes: at("Other Information") }),
      });
    }
    const entry = entries.get(id);
    if (/^Primary name/i.test(at("Name type")) && !entry.name) entry.name = name;
    else entry.names.push(name);
  }
  return [...entries.values()].map((entry) => ({ ...entry, name: entry.name || entry.names[0] }));
}

const LATIN = /[a-z]/i;

export function readEu(text) {
  let header = null;
  const entries = new Map();
  for (const cells of readCsv(text, ";")) {
    if (!header) { header = Object.fromEntries(cells.map((name, i) => [name.trim().replace(/^\ufeff/, ""), i])); continue; }
    const at = (name) => tidy(cells[header[name]]);
    const id = at("Entity_EU_ReferenceNumber");
    if (!id) continue;
    if (!entries.has(id)) entries.set(id, { list: "E", id, kind: at("Entity_SubjectType") === "P" ? "person" : "body", name: "", names: [], programme: at("Entity_Regulation_Programme").slice(0, 60), added: at("Entity_DesignationDate"), born: "", detail: says({ nationality: at("Citizenship_CountryDescription"), Remark: at("Entity_Remark") }) });
    const entry = entries.get(id);
    const name = at("NameAlias_WholeName");
    if (LATIN.test(name)) { if (entry.name) entry.names.push(name); else entry.name = name; }
    entry.born ||= at("BirthDate_Year").match(/^\d{4}$/)?.[0] ?? "";
  }
  return [...entries.values()].filter(({ name }) => name);
}

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescape = (text) => text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (whole, ten, hex, word) => (ten || hex ? String.fromCodePoint(parseInt(ten ?? hex, ten ? 10 : 16)) : NAMED[word] ?? whole));
const tag = (block, name) => tidy(unescape(block.match(new RegExp(`<${name}>([^<]*)</${name}>`))?.[1] ?? ""));

export function readUn(text) {
  return [...text.matchAll(/<(INDIVIDUAL|ENTITY)>([\s\S]*?)<\/\1>/g)].map(([, type, block]) => ({
    list: "N", id: tag(block, "REFERENCE_NUMBER"), kind: type === "INDIVIDUAL" ? "person" : "body",
    name: ["FIRST_NAME", "SECOND_NAME", "THIRD_NAME", "FOURTH_NAME"].map((name) => tag(block, name)).filter(Boolean).join(" "),
    names: [...block.matchAll(/<ALIAS_NAME>([^<]*)<\/ALIAS_NAME>/g)].map(([, name]) => tidy(unescape(name))).filter((name) => LATIN.test(name)),
    programme: tag(block, "UN_LIST_TYPE").slice(0, 60), added: tag(block, "LISTED_ON").slice(0, 10), born: block.match(/<INDIVIDUAL_DATE_OF_BIRTH>[\s\S]*?<(?:YEAR|DATE)>(\d{4})/)?.[1] ?? "",
    detail: says({ Role: tidy(unescape(block.match(/<DESIGNATION>\s*<VALUE>([^<]*)/)?.[1] ?? "")), nationality: tidy(unescape(block.match(/<NATIONALITY>\s*<VALUE>([^<]*)/)?.[1] ?? "")), Comments: tag(block, "COMMENTS1") }),
  })).filter(({ id, name }) => id && name);
}

export function readCanada(text) {
  return text.split("<record>").slice(1).map((block) => {
    const country = tag(block, "Country-Pays").split(" / ")[0];
    const body = tag(block, "EntityOrShip-EntiteOuNavire");
    const imo = tag(block, "ShipIMONumber-NumeroOMIDuNavire").match(/\d{7}/)?.[0] ?? "";
    const given = tag(block, "GivenName-Prenom");
    return {
      list: "A", id: [country, tag(block, "Schedule-Annexe"), tag(block, "Item-NumeroDarticle")].filter(Boolean).join(", "), kind: imo ? "ship" : body ? "body" : "person",
      name: body || [tag(block, "LastName-NomDeFamille"), given].filter(Boolean).join(", "), names: tag(block, "Aliases-Alias").split(/\s*[;,]\s*/).filter((name) => name.length > 3),
      programme: country, added: tag(block, "DateOfListing-DateDinscription"), born: body ? "" : tag(block, "DateOfBirthOrShipBuildDate-DateDeNaissanceOuDateDeConstructionDuNavire").match(/\d{4}/)?.[0] ?? "", imo,
    };
  }).filter(({ name }) => name);
}

const line = ({ list, id, kind, name, programme, added, born }) => [list, id, kind, name, programme, added, born].join("\t");

export const wallets = (entries) => entries.flatMap((entry) => (entry.wallets ?? []).map((address) => `${walletKey(address)}\t${line(entry)}`)).join("\n");

export function shards(entries) {
  const files = Array.from({ length: SHARDS }, () => []);
  for (const entry of entries) {
    const seen = new Set();
    const names = [entry.name, ...entry.names];
    // "Name (Other Name)" is filed whole and as each of its two names.
    const inside = names.flatMap((name) => { const [, first, other] = name.match(/^([^(]{3,})\(([^()]{4,})\)\s*$/) ?? []; return first ? [first.trim(), other.trim()] : []; });
    for (const one of [...names, ...inside, ...(entry.imo ? [`IMO ${entry.imo}`] : [])]) {
      const words = wordsOf(one);
      const key = words.toSorted().join(" ");
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const row = `${plain(one)}\t${one === entry.name ? "" : one}\t${line(entry)}`;
      for (const shard of new Set(words.map(shardOf))) files[shard].push(row);
    }
  }
  return files.map((rows) => rows.join("\n"));
}

// What each entry says and its other names, filed by the entry's own code.
export function details(entries) {
  const files = Array.from({ length: DETAIL_FILES }, () => []);
  for (const { list, id, detail, names } of entries) {
    const code = `${list}${id}`;
    if (detail || names.length > 0) files[detailFile(code)].push([code, detail ?? "", [...new Set(names)].slice(0, 8).join(" | ").slice(0, 400)].join("\t"));
  }
  return files.map((rows) => rows.join("\n"));
}
