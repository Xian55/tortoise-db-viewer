// Reads a QuestieDB release (github.com/Questie/QuestieDB; terms: NOTICE.md): the quests, NPCs,
// objects and items of the Questie addon. The addon keeps them in its .toc file, one line
// per field -- "## X-Npc-3-S: <base64>" -- as CBOR; a value too long for a line is cut into
// "-1", "-2", … pieces. Field numbers are the addon's own (Types/*.t.lua in the package).

import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";

/** The files of a .zip whose name `want` accepts: Map(name -> Buffer). */
export function readZip(path, want) {
  const z = readFileSync(path), out = new Map();
  let end = z.length - 22;
  while (end >= 0 && z.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error(`${path}: not a zip`);
  let p = z.readUInt32LE(end + 16);
  for (let n = z.readUInt16LE(end + 10); n--;) {
    if (z.readUInt32LE(p) !== 0x02014b50) throw new Error(`${path}: broken directory`);
    const method = z.readUInt16LE(p + 10), size = z.readUInt32LE(p + 20), full = z.readUInt32LE(p + 24), nameLen = z.readUInt16LE(p + 28);
    const local = z.readUInt32LE(p + 42), name = z.toString("utf8", p + 46, p + 46 + nameLen);
    if (want(name)) {
      const from = local + 30 + z.readUInt16LE(local + 26) + z.readUInt16LE(local + 28), raw = z.subarray(from, from + size);
      const data = method === 8 ? inflateRawSync(raw) : raw;
      if (data.length !== full) throw new Error(`${name}: ${data.length} bytes, expected ${full}`);
      out.set(name, data);
    }
    p += 46 + nameLen + z.readUInt16LE(p + 30) + z.readUInt16LE(p + 32);
  }
  return out;
}

function cbor(b) {
  let p = 0;
  const go = () => {
    const head = b[p++], type = head >> 5, low = head & 31;
    if (type === 7) {
      if (low === 20 || low === 21) return low === 21;
      if (low === 25) { // half precision: most coordinates
        const h = b.readUInt16BE(p), exp = (h >> 10) & 31, frac = h & 1023, sign = h >> 15 ? -1 : 1;
        p += 2;
        return sign * (exp === 31 ? (frac ? NaN : Infinity) : exp ? 2 ** (exp - 15) * (1 + frac / 1024) : 2 ** -14 * (frac / 1024));
      }
      if (low === 26) { p += 4; return b.readFloatBE(p - 4); }
      if (low === 27) { p += 8; return b.readDoubleBE(p - 8); }
      return null;
    }
    let n = low;
    if (low === 24) n = b[p++];
    else if (low === 25) { n = b.readUInt16BE(p); p += 2; }
    else if (low === 26) { n = b.readUInt32BE(p); p += 4; }
    else if (low === 27) { n = Number(b.readBigUInt64BE(p)); p += 8; }
    else if (low > 27) throw new Error("indefinite length");
    if (type === 0) return n;
    if (type === 1) return -1 - n;
    if (type === 2 || type === 3) { p += n; return b.toString("utf8", p - n, p); }
    if (type === 4) return Array.from({ length: n }, go);
    if (type === 5) { const m = {}; for (; n--;) { const k = go(); m[k] = go(); } return m; }
    return go(); // a tag: the value it is on
  };
  return go();
}

/**
 * { Npc, Quest, Item, Object }: Map(id -> { <field number>: value }). Scalars sit under the
 * field number like everything else (the file packs them together under "S").
 */
export function readQuestieDb(zip) {
  const [toc] = readZip(zip, (n) => /\/QuestieDB_Forever\.toc$/.test(n)).values();
  if (!toc) throw new Error(`${zip}: no QuestieDB_Forever.toc`);
  const raw = new Map();
  for (const line of toc.toString("utf8").split("\n")) {
    const m = /^## X-((?:Npc|Quest|Item|Object)-\d+-(?:S|\d+)(?:-\d+)?): (.*?)\r?$/.exec(line);
    if (m) raw.set(m[1], m[2]);
  }
  const db = { Npc: new Map(), Quest: new Map(), Item: new Map(), Object: new Map() };
  for (const [key, first] of raw) {
    const [kind, id, field, piece] = key.split("-");
    if (piece) continue;
    let text = first;
    if (text.startsWith("~")) { text = ""; for (let i = 1; raw.has(`${key}-${i}`); i++) text += raw.get(`${key}-${i}`); }
    const value = cbor(Buffer.from(text, "base64"));
    const row = db[kind].get(+id) || db[kind].set(+id, {}).get(+id);
    if (field !== "S") row[field] = value;
    else if (Array.isArray(value)) value.forEach((v, i) => { row[i + 1] = v; }); // fields 1..n with no hole
    else Object.assign(row, value);
  }
  for (const [kind, m] of Object.entries(db)) if (!m.size) throw new Error(`${zip}: no ${kind} rows`);
  return db;
}

/** Map(quest -> experience it gives), as players' logs had it; vanilla's number where none did. */
export function readQuestXp(zip) {
  const files = readZip(zip, (n) => /\/Forever\/QuestXP\/xpDB-(classic|traces)\.lua$/.test(n)), xp = new Map();
  for (const [, text] of [...files].sort()) // "classic" first: a trace replaces it
    for (const [, quest, , value] of text.toString("utf8").matchAll(/\[(\d+)\] = \{(\d+), (\d+)\}/g)) xp.set(+quest, +value);
  if (!xp.size) throw new Error(`${zip}: no quest experience`);
  return xp;
}

/** The n-th entry (from 1) of a Lua list, which arrives as a list or, with holes, as a map. */
export const nth = (list, n) => (Array.isArray(list) ? list[n - 1] : list?.[n]) ?? null;
/** Every value of one. */
export const each = (list) => (Array.isArray(list) ? list : Object.values(list || {})).filter((v) => v !== null);
