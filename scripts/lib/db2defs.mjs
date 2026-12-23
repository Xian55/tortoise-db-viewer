// The record layout of a modern client table, read from a WoWDBDefs .dbd file
// (github.com/wowdev/WoWDBDefs), and the decoder for the records the game server sends as
// HOTFIXES. A hotfix record is the table's fields in order, unpacked: strings inline and
// NUL-terminated, numbers at their declared width.

/** The fields of `build` as [{name, type: "int"|"float"|"string", bits, signed, count, id, relation, inline}]. */
export function dbdLayout(text, build) {
  const blocks = text.replace(/\r/g, "").split("\n\n");
  const types = new Map();
  for (const line of blocks[0].split("\n").slice(1)) {
    const m = /^(\w+)(?:<[^>]*>)?\s+(\w+)\??/.exec(line);
    if (m) types.set(m[2], m[1]);
  }
  const holds = (b) => b.split("\n").some((l) => l.startsWith("BUILD ") && l.slice(6).split(", ").some((x) => {
    const [lo, hi] = x.trim().split("-");
    if (!hi) return lo === build;
    const n = (v) => v.split(".").reduce((a, p) => a * 1e6 + +p, 0);
    return n(lo) <= n(build) && n(build) <= n(hi);
  }));
  const block = blocks.slice(1).find(holds);
  if (!block) return null;
  return block.split("\n").filter((l) => l && !/^(LAYOUT|BUILD|COMMENT)/.test(l)).map((l) => {
    const m = /^(?:\$([^$]*)\$)?(\w+)(?:<(u?)(\d+)>)?(?:\[(\d+)\])?/.exec(l);
    const tags = (m[1] || "").split(","), t = types.get(m[2]);
    return {
      name: m[2], type: t === "locstring" || t === "string" ? "string" : t === "float" ? "float" : "int",
      bits: +(m[4] || 32), signed: !m[3], count: +(m[5] || 1), array: !!m[5],
      id: tags.includes("id"), relation: tags.includes("relation"), inline: !tags.includes("noninline"),
    };
  });
}

/** One hotfix record -> {column: value}, columns named as wago.tools names them (Flags_0, …).
 *  Null when the record does not fit the layout exactly, so a wrong layout cannot pass. */
export function decodeRecord(buf, layout, id) {
  const out = {};
  let p = 0;
  const num = (f) => {
    const n = f.type === "float" ? 4 : f.bits / 8;
    if (p + n > buf.length) throw new RangeError();
    const at = p; p += n;
    if (f.type === "float") return buf.readFloatLE(at);
    if (n === 8) return Number(f.signed ? buf.readBigInt64LE(at) : buf.readBigUInt64LE(at));
    return f.signed ? buf.readIntLE(at, n) : buf.readUIntLE(at, n);
  };
  try {
    // A relation kept outside the record is sent after it.
    for (const f of [...layout.filter((x) => x.inline), ...layout.filter((x) => !x.inline && !x.id)]) {
      for (let i = 0; i < f.count; i++) {
        const col = f.array ? `${f.name}_${i}` : f.name;
        if (f.type !== "string") { out[col] = num(f); continue; }
        const e = buf.indexOf(0, p);
        if (e < 0) return null;
        out[col] = buf.toString("utf8", p, e); p = e + 1;
      }
    }
  } catch (e) { if (e instanceof RangeError) return null; throw e; }
  if (p !== buf.length) return null;
  const key = layout.find((f) => f.id);
  if (key) out[key.name] = id;
  return out;
}

/** Every record of a DBCache.bin ("XFTH"): cb({tableHash, id, status, data}). Returns {version, build}. */
export function eachHotfix(buf, cb) {
  if (buf.toString("latin1", 0, 4) !== "XFTH") throw new Error("not a DBCache.bin");
  const head = { version: buf.readUInt32LE(4), build: buf.readUInt32LE(8) };
  let p = 44;
  while (p + 32 <= buf.length) {
    if (buf.toString("latin1", p, p + 4) !== "XFTH") throw new Error(`DBCache.bin: lost the record boundary at ${p}`);
    const size = Math.max(0, buf.readInt32LE(p + 24));
    cb({ push: buf.readInt32LE(p + 8), tableHash: buf.readUInt32LE(p + 16), id: buf.readUInt32LE(p + 20), status: buf[p + 28], data: buf.subarray(p + 32, p + 32 + size) });
    p += 32 + size;
  }
  return head;
}
