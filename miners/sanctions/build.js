// Turn the published lists into small files, one for each group of words.
import { SHARDS, plain, shardOf, wordsOf } from "./names.js";

export function* readCsv(text) {
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const letter = text[i];
    if (quoted) {
      if (letter !== '"') cell += letter;
      else if (text[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
    } else if (letter === '"') quoted = true;
    else if (letter === ",") { row.push(cell); cell = ""; } else if (letter === "\n") {
      row.push(cell.replace(/\r$/, ""));
      yield row;
      row = [];
      cell = "";
    } else cell += letter;
  }
  if (cell || row.length > 0) yield [...row, cell];
}

const tidy = (text) => String(text ?? "").replace(/^-0-\s*$/, "").replace(/[\t\r\n]+/g, " ").replace(/\s+/g, " ").trim();

// Each entry: list code, id, kind, main name, other names, programme, date added, birth year, and whether the UN lists it too.
export function readOfac(code, main, aliases) {
  const entries = new Map();
  for (const cells of readCsv(main)) {
    if (cells.length < 4 || !/^\d+$/.test(cells[0])) continue;
    const kind = { individual: "person", vessel: "ship", aircraft: "aircraft" }[tidy(cells[2])] ?? "body";
    const remarks = cells[11] ?? "";
    entries.set(cells[0], { list: code, id: cells[0], kind, name: tidy(cells[1]), names: [], programme: tidy(cells[3]).replace(/\] \[/g, ", ").slice(0, 60), added: "", born: remarks.match(/DOB (?:circa )?(?:\d{1,2} )?(?:[A-Z][a-z]{2} )?(\d{4})/)?.[1] ?? "", un: false });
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
        programme: at("Regime Name").replace(/^The /, "").replace(/ \((?:Sanctions|EU Exit)\).*$/, "").replace(/ Regulations.*$/, "").slice(0, 60), un: false,
      });
    }
    const entry = entries.get(id);
    if (/^Primary name/i.test(at("Name type")) && !entry.name) entry.name = name;
    else entry.names.push(name);
    if (at("UN Reference Number") || /UN/.test(at("Designation source"))) entry.un = true;
  }
  return [...entries.values()].map((entry) => ({ ...entry, name: entry.name || entry.names[0] }));
}

export function shards(entries) {
  const files = Array.from({ length: SHARDS }, () => []);
  for (const { list, id, kind, name, names, programme, added, born, un } of entries) {
    const seen = new Set();
    for (const one of [name, ...names]) {
      const words = wordsOf(one);
      const key = words.toSorted().join(" ");
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const row = [plain(one), one === name ? "" : one, list, id, kind, name, programme, added, born, un ? "1" : ""].join("\t");
      for (const shard of new Set(words.map(shardOf))) files[shard].push(row);
    }
  }
  return files.map((rows) => rows.join("\n"));
}
