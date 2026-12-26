// The WoW: Forever client tables (CSV exports, scripts/fetch-forever.mjs) as plain objects,
// and its spells put together from the dozen tables the modern client splits them over.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readCsv } from "./csv.mjs";
import { modernText } from "./moderntext.mjs";

/** Is a decoded value what the CSV says? Floats lose digits on the way, texts their \r. */
export const sameValue = (a, csv) => (typeof a === "string" ? a.replace(/\r/g, "") === csv.replace(/\r/g, "") : Math.abs(a - +csv) <= 1e-3 * Math.max(1, Math.abs(a)));

/** Lays one table's hotfixes (scripts/extract-forever-cache.mjs) over its rows, in place.
 *  A changed column is kept as [what the client said, what the server says]: once a newer
 *  client says something else than back then, the client is the newer of the two and wins. */
export function applyHotfixes({ cols, rows }, { changed = {}, added = {} } = {}) {
  const id = cols.get("ID"), ids = new Set();
  for (const r of rows) {
    ids.add(r[id]);
    for (const [col, [was, now]] of Object.entries(changed[r[id]] || {})) {
      const i = cols.get(col);
      if (i !== undefined && sameValue(was, r[i])) r[i] = String(now);
    }
  }
  for (const [k, rec] of Object.entries(added)) if (!ids.has(k)) rows.push([...cols.keys()].map((c) => (c === "ID" ? k : String(rec[c] ?? 0))));
}

/** table(name, cols) -> [[value…], …] in the asked column order; numbers unless `$` leads the name. */
export function clientTables(dir, hotfixes = {}) {
  return (name, want) => {
    const { cols, rows } = readCsv(readFileSync(join(dir, `${name}.csv`), "utf8"));
    if (hotfixes[name]) applyHotfixes({ cols, rows }, hotfixes[name]);
    const at = want.map((w) => {
      const text = w[0] === "$", i = cols.get(text ? w.slice(1) : w);
      if (i === undefined) throw new Error(`${name}.csv has no column ${w}: the export changed`);
      return [i, text];
    });
    return rows.map((r) => at.map(([i, text]) => (text ? r[i] : +r[i])));
  };
}

const EFFECTS = 3; // what the server tables, and so this site, hold per spell
const round = (x) => Math.sign(x) * Math.floor(Math.abs(x) + 0.5);

/** Map id -> spell, every row of a raid-difficulty variant left out. Texts come finished. */
export function clientSpells(table) {
  const spells = new Map();
  const list = () => [];
  for (const [id, name] of table("SpellName", ["ID", "$Name_lang"]))
    spells.set(id, { id, name, desc: "", aura: "", rank: "", eff: [], min: list(), max: list(), perLevel: list(), period: list(), radius: list(),
      misc: list(), amp: list(), chainAmp: list(), chain: list(), combo: list(), ench: list(), ms: 0, reagents: [], powers: [] });
  const by = (name, cols, put) => {
    for (const [id, diff, ...v] of table(name, ["SpellID", "DifficultyID", ...cols])) {
      const sp = spells.get(id);
      if (sp && !diff) put(sp, ...v);
    }
  };
  for (const [id, rank, desc, aura] of table("Spell", ["ID", "$NameSubtext_lang", "$Description_lang", "$AuraDescription_lang"])) {
    const sp = spells.get(id);
    if (sp) Object.assign(sp, { rank, desc, aura });
  }

  const castMs = new Map(table("SpellCastTimes", ["ID", "Base"])), dur = new Map(table("SpellDuration", ["ID", "Duration", "MaxDuration"]).map((r) => [r[0], r]));
  const range = new Map(table("SpellRange", ["ID", "RangeMin_0", "RangeMax_0"]).map((r) => [r[0], r])), radius = new Map(table("SpellRadius", ["ID", "Radius"]));
  by("SpellMisc", ["Attributes_0", "Attributes_1", "CastingTimeIndex", "DurationIndex", "RangeIndex", "SchoolMask", "Speed", "SpellIconFileDataID"],
    (sp, attr, attrEx, cast, d, r, school, speed, icon) => Object.assign(sp, { attr, attrEx, cast, castMs: castMs.get(cast) || 0, durIndex: d, ms: dur.get(d)?.[1] || 0,
      range: r, rangeMin: range.get(r)?.[1] || 0, rangeMax: range.get(r)?.[2] || 0, school, speed, iconFile: icon }));
  by("SpellEffect", ["EffectIndex", "Effect", "EffectAura", "EffectBasePointsF", "Variance", "EffectRealPointsPerLevel", "EffectAuraPeriod", "EffectRadiusIndex_0", "EffectRadiusIndex_1",
    "EffectMiscValue_0", "EffectMiscValue_1", "EffectAmplitude", "EffectChainAmplitude", "EffectChainTargets", "EffectPointsPerResource", "EffectItemType", "EffectTriggerSpell", "EffectMechanic", "ImplicitTarget_0", "ImplicitTarget_1"],
  (sp, k, effect, aura, base, variance, perLevel, period, r0, r1, misc, misc2, amp, chainAmp, chain, combo, item, trigger, mechanic, targetA, targetB) => {
    const min = round(base * (1 - variance / 2)), max = round(base * (1 + variance / 2));
    sp.min[k] = min; sp.max[k] = max; sp.perLevel[k] = perLevel; sp.period[k] = period;
    // The second radius is the outer one: what "within $a1 yards" means where both are set.
    sp.radius[k] = Math.max(radius.get(r0) || 0, radius.get(r1) || 0);
    sp.misc[k] = misc; sp.amp[k] = amp; sp.chainAmp[k] = chainAmp; sp.chain[k] = chain; sp.combo[k] = combo;
    if (k < EFFECTS) sp.eff[k] = { effect, aura, min, max, perLevel, period, radiusIndex: r1 && (radius.get(r1) || 0) > (radius.get(r0) || 0) ? r1 : r0, misc, misc2, amp, chain, combo, item, trigger, mechanic, targetA, targetB };
    else sp.more = true;
  });
  by("SpellAuraOptions", ["CumulativeAura", "ProcCategoryRecovery", "ProcChance", "ProcCharges"], (sp, stack, procCd, proc, charges) => Object.assign(sp, { stack, procCd, proc, charges }));
  by("SpellTargetRestrictions", ["MaxTargets", "MaxTargetLevel", "TargetCreatureType"], (sp, targets, maxTargetLevel, creatureType) => Object.assign(sp, { targets, maxTargetLevel, creatureType }));
  by("SpellCooldowns", ["RecoveryTime", "CategoryRecoveryTime", "StartRecoveryTime"], (sp, cd, categoryCd, gcd) => Object.assign(sp, { cd, categoryCd, gcd }));
  by("SpellCategories", ["Category", "DefenseType", "DispelType", "Mechanic"], (sp, category, defense, dispel, mechanic) => Object.assign(sp, { category, defense, dispel, mechanic }));
  by("SpellLevels", ["MaxLevel", "BaseLevel", "SpellLevel"], (sp, maxLevel, baseLevel, level) => Object.assign(sp, { maxLevel, baseLevel, level }));
  for (const [id, order, ...v] of table("SpellPower", ["SpellID", "OrderIndex", "ManaCost", "PowerCostPct", "PowerType", "ManaPerSecond"]))
    spells.get(id)?.powers.push([order, ...v]);
  for (const r of table("SpellReagents", ["SpellID", ...[...Array(8).keys()].flatMap((k) => [`Reagent_${k}`, `ReagentCount_${k}`])])) {
    const sp = spells.get(r[0]);
    if (sp) for (let k = 0; k < 8; k++) if (r[1 + 2 * k] > 0) sp.reagents.push([r[1 + 2 * k], r[2 + 2 * k] || 1]);
  }

  // "$name=expression" lines, shared between spells.
  const vars = new Map(table("SpellDescriptionVariables", ["ID", "$Variables"]).map(([id, t]) =>
    [id, new Map(t.split(/\r?\n/).map((l) => /^\s*\$(\w+)=(.*)$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2].trim()]))]));
  for (const [id, set] of table("SpellXDescriptionVariables", ["SpellID", "SpellDescriptionVariablesID"])) {
    const sp = spells.get(id);
    if (sp) sp.vars = vars.get(set);
  }
  // An enchanting spell quotes what the enchantment gives ("$ec1").
  const ench = new Map(table("SpellItemEnchantment", ["ID", "EffectPointsMin_0", "EffectPointsMin_1", "EffectPointsMin_2", "MinLevel"]).map((r) => [r[0], r]));
  for (const sp of spells.values()) {
    const e = sp.eff.find((x) => x && (x.effect === 53 || x.effect === 54 || x.effect === 92)), row = e && ench.get(e.misc);
    if (row) { sp.ench = row.slice(1, 4); sp.enchLevel = row[4]; }
  }

  const { text, failed } = modernText(spells);
  const done = [...spells.keys()].map((id) => [id, text(id), text(id, "aura")]);
  for (const [id, desc, aura] of done) Object.assign(spells.get(id), { desc, aura });
  spells.failed = failed;
  return spells;
}
