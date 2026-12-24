// Character gear loadouts. Build a "character", assign an item per equipment slot,
// and import/export the JSON produced by the GearExport addon
// (https://github.com/Xian55/GearExport): an array of { name, slots: { <Slot>:
// { itemId, obtained } } }. Everything persists to localStorage -- there is no
// backend -- so loadouts survive reloads on this browser.
import { query, queryOne } from "./db.js";
import { ARMORY_BASE, EXPANSION } from "./config.js";
import { ARMORY_REGIONS, armoryRef, armoryUrl, fetchArmory } from "./armory.js";
import { qItemsIn, qItemStatsIn, qEnchantsIn, qRandomSuffixIn, qItemSocketsIn, qEnchantTextIn, qItemSearchInv, qInstanceDropsIn, qDressItemsIn, Q_ITEM_SET, Q_ITEMSET_BONUSES, Q_ITEMSET_MEMBERS } from "./queries.js";
import { itemLink, questLink, spellLink, sourceTags, dungeonLink, npcLink, pct, iconImg, qualityColor, resolveSpellText, esc } from "./render.js";
import { ftsQuery, trigramQuery } from "./search.js";
import { loadSets, resolveWeights } from "./weightsets.js";
import { GEAR_STAT_LABEL, STAT_WEIGHT_PRESETS, STAT_WEIGHT_PRESET_MAP, CLASS_MASK, MAX_LEVEL, SOCKET_COLOR, SOCKET_HEX, RACES } from "./constants.js";

const KEY = "tw_characters";

// GearExport's slot keys, in paperdoll display order + which column they render in
// (l = left body, r = right body, w = weapons row). These 17 are exactly what the
// addon exports (no Shirt/Tabard).
const SLOTS = [
  { k: "Head", label: "Head", col: "l" },
  { k: "Neck", label: "Neck", col: "l" },
  { k: "Shoulder", label: "Shoulder", col: "l" },
  { k: "Back", label: "Back", col: "l" },
  { k: "Chest", label: "Chest", col: "l" },
  { k: "Wrist", label: "Wrist", col: "l" },
  { k: "Hands", label: "Hands", col: "r" },
  { k: "Waist", label: "Waist", col: "r" },
  { k: "Legs", label: "Legs", col: "r" },
  { k: "Feet", label: "Feet", col: "r" },
  { k: "Finger1", label: "Ring 1", col: "r" },
  { k: "Finger2", label: "Ring 2", col: "r" },
  { k: "Trinket1", label: "Trinket 1", col: "r" },
  { k: "Trinket2", label: "Trinket 2", col: "r" },
  { k: "MainHand", label: "Main Hand", col: "w" },
  { k: "OffHand", label: "Off Hand", col: "w" },
  { k: "Ranged", label: "Ranged", col: "w" },
];
const SLOT_KEYS = new Set(SLOTS.map((s) => s.k));

// The slots that change how a character LOOKS. Head and Shoulder are per-race MODELS
// rather than textures and wait for the attachment phase; rings and trinkets never show.
// Shirt and Tabard are listed even though GearExport does not send them today: if a
// loadout ever carries one it should just appear, and an absent slot costs nothing.
const VISUAL_SLOTS = ["Shirt", "Chest", "Legs", "Feet", "Hands", "Wrist", "Waist",
  "Back", "Tabard", "Head", "Shoulder", "MainHand", "OffHand", "Ranged"];
// The three slots whose item lands in a HAND, where the slot decides which one.
const HELD_SLOT = { MainHand: "mainhand", OffHand: "offhand", Ranged: "ranged" };

// The loadout stores race as its BITMASK (GearExport's shape); ChrRaces -- and so the
// character models -- are numbered 1..10, and bit = 1 << (id - 1) throughout, including
// Turtle's additions (256 = Goblin 9, 512 = High Elf 10).
const raceIdOf = (bit) => {
  const n = Number(bit) || 1;
  const id = Math.round(Math.log2(n)) + 1;
  return id >= 1 && id <= 10 ? id : 1;
};

/** The imported character as a dressing-room URL: its race, its gender and everything it
 *  wears that shows. The room speaks the same query string the sheet does, so "open it
 *  over there" is a link rather than a hand-off -- and once there the visitor can swap a
 *  piece, roll a look, or share the outfit, none of which the sheet does. */
export function dressingUrl(ch, sex) {
  const q = new URLSearchParams({ dressing: "", race: raceIdOf(ch.race), sex });
  for (const key of VISUAL_SLOTS) {
    const id = ch.slots?.[key]?.itemId;
    // The room keys weapons by the SLOT they are worn in, which is the same thing the
    // loadout records -- so a one-hander in the off hand stays in the off hand.
    const param = HELD_SLOT[key] || key.toLowerCase();
    if (id) q.set(param, id);
  }
  return `?${q}`;
}

function char3dHtml(ch) {
  const open = (() => { try { return localStorage.getItem("tw_char3d") === "1"; } catch { return false; } })();
  const sex = (() => { try { return localStorage.getItem("tw_char3d_sex") === "f" ? "f" : "m"; } catch { return "m"; } })();
  return `<section class="char-3d${open ? " open" : ""}" id="char3d">
      <div class="char-3d-bar">
        <button type="button" class="btn" id="char3dToggle">${open ? "Hide 3D" : "Show in 3D"}</button>
        <label class="dress-pick">Gender
          <select id="char3dSex">
            <option value="m"${sex === "m" ? " selected" : ""}>Male</option>
            <option value="f"${sex === "f" ? " selected" : ""}>Female</option>
          </select>
        </label>
        <a class="nav btn" id="char3dRoom" href="${dressingUrl(ch, sex)}">Open in dressing room</a>
        <span class="muted">Drag to turn, scroll to zoom.</span>
      </div>
      <div class="mv-host" id="char3dHost"></div>
    </section>`;
}

// Which inventory_types can fill each slot (for the upgrade finder): chest covers
// robes (20) too; weapons span 1H/main-hand/2H etc. Empty slots use these to
// suggest candidates from scratch.
const SLOT_INV = {
  Head: [1], Neck: [2], Shoulder: [3], Back: [16], Chest: [5, 20], Wrist: [9],
  Hands: [10], Waist: [6], Legs: [7], Feet: [8], Finger1: [11], Finger2: [11],
  Trinket1: [12], Trinket2: [12], MainHand: [13, 21, 17], OffHand: [13, 14, 22, 23], Ranged: [15, 26, 25, 28],
};
const ALL_INV = [...new Set(Object.values(SLOT_INV).flat())];

// Candidate inv-types for a weapon slot depend on what's equipped: a 1H main-hand
// should suggest 1H, not a 2H (which would drop the off-hand), and vice versa.
// inv: 13 One-Hand, 21 Main Hand, 17 Two-Hand, 14 Shield, 22 Off Hand, 23 Held-off.
function slotInvFor(k, eqInv) {
  if (k === "MainHand") {
    if (eqInv === 17) return [17];                       // 2H equipped -> 2H
    if (eqInv === 13 || eqInv === 21) return [13, 21];   // 1H equipped -> 1H
    return SLOT_INV.MainHand;                             // empty -> any weapon
  }
  if (k === "OffHand") {
    if (eqInv === 14) return [14];                       // shield -> shields
    if (eqInv === 23) return [23];                       // held-in-off-hand -> same
    if (eqInv === 13 || eqInv === 22) return [13, 22];   // off-hand weapon -> 1H
    return SLOT_INV.OffHand;                             // empty -> any off-hand
  }
  return SLOT_INV[k];
}

// Playable races with the allowable_race bit + side. Lets upgrades drop items a race
// can't use and opposite-faction quest rewards. Only applied when the race is set.
// The bits are not stable across datasets (512 is Turtle's High Elf, TBC's Blood Elf), so the
// table comes from constants.js, which quest gating reads too.
const PLAYABLE = RACES.map((r) => ({ bit: r.bit, name: r.name, side: r.team === 1 ? "A" : "H" }))
  .sort((a, b) => (a.side === b.side ? a.name.localeCompare(b.name) : (a.side === "A" ? -1 : 1)));
const sideOfRace = (bit) => PLAYABLE.find((r) => r.bit === bit)?.side || null;
// accept a race from the addon JSON as a bit number or a name ("Night Elf"/"NightElf")
function raceBitFrom(v) {
  if (v == null || v === "") return null;
  if (typeof v === "number") return v;
  const s = String(v).toLowerCase().replace(/[^a-z]/g, "");
  return PLAYABLE.find((r) => r.name.toLowerCase().replace(/[^a-z]/g, "") === s)?.bit || null;
}
function classBitFrom(v) {
  if (v == null || v === "") return null;
  if (typeof v === "number") return v;
  const s = String(v).toLowerCase().replace(/[^a-z]/g, "");
  return CLASS_MASK.find(([, n]) => n.toLowerCase() === s)?.[0] || null;
}
// Standard 1.12 proficiencies: armor subclasses (0 Misc/1 Cloth/2 Leather/3 Mail/
// 4 Plate/6 Shield/7 Libram/8 Idol/9 Totem) and weapon subclasses (0 1H-Axe/1 2H-
// Axe/2 Bow/3 Gun/4 1H-Mace/5 2H-Mace/6 Polearm/7 1H-Sword/8 2H-Sword/10 Staff/
// 13 Fist/15 Dagger/16 Thrown/18 Crossbow/19 Wand) each class can equip. Used to
// drop e.g. plate for a mage or a staff for a paladin. allowable_class (when the
// item sets it) is authoritative and checked in addition to this.
const CLASS_PROF = {
  1:    { armor: [0, 1, 2, 3, 4, 6],    weap: [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 13, 15, 16, 18] }, // Warrior
  2:    { armor: [0, 1, 2, 3, 4, 6, 7], weap: [0, 1, 4, 5, 6, 7, 8] },                            // Paladin
  4:    { armor: [0, 1, 2, 3],          weap: [0, 1, 2, 3, 6, 7, 8, 10, 13, 15, 16, 18] },        // Hunter
  8:    { armor: [0, 1, 2],             weap: [2, 3, 4, 7, 13, 15, 16, 18] },                      // Rogue
  16:   { armor: [0, 1],                weap: [4, 10, 15, 19] },                                   // Priest
  64:   { armor: [0, 1, 2, 3, 6, 9],    weap: [0, 1, 4, 5, 10, 13, 15] },                          // Shaman
  128:  { armor: [0, 1],                weap: [7, 10, 15, 19] },                                   // Mage
  256:  { armor: [0, 1],                weap: [7, 10, 15, 19] },                                   // Warlock
  1024: { armor: [0, 1, 2, 8],          weap: [4, 5, 6, 10, 13, 15] },                             // Druid
};
// Classes that can equip a WEAPON in the off-hand (dual wield). Others can only put
// a shield or a held-in-off-hand item there -- so a caster's "off-hand upgrade" must
// be a shield/tome/orb, never a second 1H weapon.
const DUAL_WIELD = new Set([1, 4, 8, 64]); // Warrior, Hunter, Rogue, Shaman
// every stat the scoring fetch needs: preset keys + all gear stats (so a Custom
// spec can weight any of them). GEAR_STAT_LABEL keys are the item_stats stat keys.
const SCORE_KEYS = [...new Set([...Object.keys(GEAR_STAT_LABEL), ...STAT_WEIGHT_PRESETS.flatMap((p) => Object.keys(p.weights))])];
// weightable stats = item_stats-backed gear stats + "speed" (weapon swing time in
// seconds, injected in gearData; negative weight favours faster weapons).
const STAT_LABELS = { ...GEAR_STAT_LABEL, speed: "Weapon Speed" };
const WEIGHT_STATS = Object.entries(STAT_LABELS); // [key, label] for the custom editor
const statLabel = (k) => STAT_LABELS[k] || k;
const scoreWith = (statMap, weights) => { let s = 0; for (const k in weights) s += weights[k] * (statMap[k] || 0); return s; };
const round1 = (n) => Math.round(n * 10) / 10;

// Guess a spec from the character's own total stats: the preset whose weights best
// "explain" the gear (normalized by total weight so heavy-weight presets don't
// always win). Draws from the Leveling presets below 58, else Max level. Just a
// default -- the picker overrides it.
function guessSpec(totals, level) {
  // "near the cap" is where max-level itemisation starts mattering: 58 on 1.12, 68 on
  // TBC. Hardcoding 58 would have filed every level 60-67 TBC character as a leveler.
  const group = level < MAX_LEVEL - 2 ? "Leveling" : "Max level";
  let best = null, bestScore = -Infinity;
  for (const p of STAT_WEIGHT_PRESETS) {
    if (p.group !== group) continue;
    const wsum = Object.values(p.weights).reduce((a, b) => a + Math.abs(b), 0) || 1;
    const s = scoreWith(totals, p.weights) / wsum;
    if (s > bestScore) { bestScore = s; best = p.id; }
  }
  return best || STAT_WEIGHT_PRESETS[0].id;
}

// One-time fetch (cached) of every obtainable, equippable item + a per-item stat
// map, so re-scoring for a different spec is instant (no re-query).
let _gear = null;
async function gearData() {
  if (_gear) return _gear;
  const [cands, stats] = await Promise.all([
    // "Obtainable" is four conditions, and the third is the one that bit:
    //  - not a dev/junk row (hidden)
    //  - not TEMPORARY: `duration` is a self-destruct timer, so these are encounter
    //    props, not gear -- Kael'thas' Warp Slicer & co (15 min), Andonisus (5 min),
    //    the Hallow's End masks. 35 items on TBC, all correctly caught, none legit.
    //  - not flagged 'unobtainable'. This USED to be only an EXISTS check for *any*
    //    item_sources row -- but 'unobtainable' IS such a row, so being marked junk
    //    was itself accepted as proof the item had a source, and every test/
    //    placeholder item sailed through into the suggestions.
    //  - and still has at least one real source.
    query(`SELECT i.entry, i.name, i.quality, i.inventory_type AS inv, i.item_level AS ilvl, i.required_level AS req,
                  i.quest_min_level AS qml, i.quest_faction AS qf, i.allowable_race AS ar,
                  i.class AS icls, i.subclass AS isub, i.allowable_class AS ac, i.delay AS delay, di.icon
           FROM items i LEFT JOIN item_display_info di ON di.ID = i.display_id
           WHERE i.inventory_type IN (${ALL_INV.join(",")}) AND i.name <> ''
             AND i.hidden = 0
             AND COALESCE(i.duration, 0) = 0
             AND NOT EXISTS (SELECT 1 FROM item_sources s WHERE s.item = i.entry AND s.source = 'unobtainable')
             AND EXISTS (SELECT 1 FROM item_sources s WHERE s.item = i.entry AND s.source <> 'unobtainable')`, []),
    query(`SELECT item, stat, value FROM item_stats WHERE stat IN (${SCORE_KEYS.map((k) => `'${k}'`).join(",")})`, []),
  ]);
  const statMap = new Map();
  for (const r of stats) { let m = statMap.get(r.item); if (!m) { m = {}; statMap.set(r.item, m); } m[r.stat] = r.value; }
  const byInv = new Map();
  for (const c of cands) {
    if (TEST_ITEM_RE.test(c.name)) continue; // drop test/deprecated/placeholder items
    // inject weapon speed (delay in seconds) as a pseudo-stat so specs can weight it
    // (a NEGATIVE weight favours faster weapons -- e.g. a paladin tank's mana regen)
    if (c.delay) { let m = statMap.get(c.entry); if (!m) { m = {}; statMap.set(c.entry, m); } m.speed = c.delay / 1000; }
    let a = byInv.get(c.inv); if (!a) { a = []; byInv.set(c.inv, a); } a.push(c);
  }
  _gear = { statMap, byInv };
  return _gear;
}
// name markers for non-real items (test/placeholder/deprecated) never to suggest.
const TEST_ITEM_RE = /\b(test|deprecated|placeholder|unused|debug|beta|qa)\b|\[ph\]|\(ph\)|\(test\)|\(old\)|do ?not ?use|monster -/i;

// Item-level ceiling for a character who can equip gear up to required_level `maxReq`.
//
// Answered from the data: take the item levels of candidates whose OWN required_level
// sits in the bracket just below maxReq -- i.e. gear genuinely intended for this point
// of progression -- and use a high percentile of that, plus a little headroom so the
// best piece in the bracket isn't excluded by its own percentile.
//
// This replaces a flat `maxReq + 8`, which assumed item level tracks character level.
// That holds in 1.12 (req 60 -> ilvl ~75) and fails badly in TBC (req 70 -> ilvl ~123,
// max 175), where it hid the entire expansion from anyone below the cap.
//
// Falls back to the old constant when the bracket is too thin to be representative
// (a low-level character in a dataset with sparse gear at that level).
const ILVL_BRACKET = 6;   // how far below maxReq still counts as "this stage"
const ILVL_PCTL = 0.95;   // percentile of that bracket to allow
const ILVL_HEADROOM = 1.1;
function ilvlCapFor(maxReq, gear) {
  const lo = maxReq - ILVL_BRACKET;
  const ilvls = [];
  for (const list of gear.byInv.values()) {
    for (const c of list) {
      const req = c.req || 0;
      if (req > lo && req <= maxReq && c.ilvl > 0) ilvls.push(c.ilvl);
    }
  }
  if (ilvls.length < 20) return maxReq + 8;
  ilvls.sort((a, b) => a - b);
  const p = ilvls[Math.min(ilvls.length - 1, Math.floor(ilvls.length * ILVL_PCTL))];
  return Math.max(maxReq + 8, Math.round(p * ILVL_HEADROOM));
}

// For each slot, the top-N obtainable items of that slot that out-score the
// equipped item (or top-N outright for an empty slot) under the given spec, limited
// to items the character can equip now or soon: required_level <= level + lookAhead.
function weightsFor(ch, specId) {
  if (specId === "custom") return ch.customWeights || {};
  return resolveWeights(specId) || {}; // saved custom preset, else a built-in
}

const mergeStats = (a, b) => { const r = { ...a }; for (const k in b) r[k] = (r[k] || 0) + b[k]; return r; };

async function computeUpgrades(ch, specId, { level = MAX_LEVEL, lookAhead = 3, slots = [], topN, eqInv = {}, eqBonus = {}, includeDowngrades = false, weaponPref = "auto" } = {}) {
  const weights = weightsFor(ch, specId);
  const slotSet = slots && slots.length ? new Set(slots) : null; // null = all slots
  const n = topN ?? (slotSet ? 15 : 5); // a narrowed slot search shows a deeper list
  // Weapon-layout preference: 'auto' shows both, '1h' targets 1H+off-hand, '2h' targets
  // a two-hander. In auto we still DON'T suggest dropping a shield for a 2H (a shield is
  // survival, not captured by raw score) -- only an explicit '2h' pick overrides that.
  const wants1H = weaponPref !== "2h"; // consider 1H main-hands + off-hands
  const wants2H = weaponPref !== "1h"; // consider two-handers
  const ohIsShield = eqInv.OffHand === 14;
  const suggest2H = wants2H && (weaponPref === "2h" || !ohIsShield); // keep the shield in auto
  const maxReq = level + lookAhead;
  // required_level alone doesn't gate content: a lot of raid gear has required_level 0
  // but a very high item_level, so item level is capped too. At the level cap (endgame)
  // raids open up and the cap is dropped entirely.
  //
  // The cap is MEASURED from the dataset, not a constant. It used to be `maxReq + 8`,
  // which silently encodes 1.12's ilvl ~= required_level scale. TBC breaks that above
  // level 58: its level-70 gear sits at ilvl ~123 (up to 175), so `+8` at level 67 gave
  // a cap of 78 and excluded literally all of Outland -- the finder could only see
  // level-60-era gear. Taking a high percentile of the item levels ACTUALLY worn at
  // this required level asks the right question ("what ilvl is normal for gear I can
  // equip?") and needs no per-expansion tuning.
  const ilvlCap = level >= MAX_LEVEL ? Infinity : ilvlCapFor(maxReq, await gearData());
  const race = ch.race || null;         // allowable_race bit; null = Any
  const side = race ? sideOfRace(race) : null;
  const cls = ch.cls || null;           // class bit; null = Any
  const prof = cls ? CLASS_PROF[cls] : null;
  // is candidate c usable by this race + faction + class? drops race/class-locked
  // items, opposite-faction quest rewards, and gear the class can't wield (plate on
  // a mage, a staff on a paladin).
  const allowed = (c) => {
    if (race) {
      if (c.ar && c.ar !== -1 && (c.ar & race) === 0) return false;     // race-restricted
      if (side === "A" && c.qf === 2) return false;                     // Horde-only quest reward
      if (side === "H" && c.qf === 1) return false;                     // Alliance-only quest reward
    }
    if (cls) {
      if (c.ac && c.ac !== -1 && (c.ac & cls) === 0) return false;      // class-restricted item
      if (prof) {
        if (c.icls === 4 && !prof.armor.includes(c.isub)) return false; // armor type not usable
        if (c.icls === 2 && !prof.weap.includes(c.isub)) return false;  // weapon type not usable
      }
    }
    return true;
  };
  const { statMap, byInv } = await gearData();
  const scoreOf = (id) => (id ? scoreWith(statMap.get(id) || {}, weights) : 0);
  const out = [];
  const twoHEquipped = eqInv.MainHand === 17; // a staff/polearm/2H fills both weapon slots
  for (const s of SLOTS) {
    if (slotSet && !slotSet.has(s.k)) continue;
    // With a 2H equipped the off-hand is empty but NOT independently fillable (you'd
    // have to drop the 2H for a 1H first) -- scoring off-hands against an empty slot
    // shows fake gains. The MainHand section below covers it via a 1H+off-hand combo.
    // Also hidden when the user is targeting a two-hander (no off-hand at all).
    if (s.k === "OffHand" && (twoHEquipped || weaponPref === "2h")) continue;
    const equippedId = ch.slots?.[s.k]?.itemId || null;
    // fold the equipped item's random-suffix stats into its baseline
    const eqStats = eqBonus[s.k] ? mergeStats(statMap.get(equippedId) || {}, eqBonus[s.k]) : (statMap.get(equippedId) || {});
    const base = equippedId ? scoreWith(eqStats, weights) : 0;
    const seen = new Set([equippedId]);
    // MainHand pool honours the weapon preference: drop 2H when targeting 1H, drop 1H
    // when targeting 2H (the fair 2H-vs-combined comparison is added by the block below).
    let poolTypes = slotInvFor(s.k, eqInv[s.k]);
    if (s.k === "MainHand") poolTypes = poolTypes.filter((t) => (t === 17 ? wants2H : wants1H));
    const pool = poolTypes.flatMap((t) => byInv.get(t) || []);
    // effective "available at" level: the item's own required_level, or -- for a
    // quest reward with a lower/zero req -- the min level to accept that quest.
    const availAt = (c) => Math.max(c.req || 0, c.qml || 0);
    // per-stat gains/losses vs the equipped item (non-zero deltas only).
    const diffVs = (c) => {
      const cs = statMap.get(c.entry) || {};
      const diff = {};
      for (const k of new Set([...Object.keys(cs), ...Object.keys(eqStats)])) {
        if (k === "speed") continue; // a weighting factor, not a "stat gain" line
        const d = (cs[k] || 0) - (eqStats[k] || 0);
        if (d) diff[k] = d;
      }
      return diff;
    };
    // upgrades only (> equipped), unless "include lower-score" is on -> any candidate
    const gainFloor = includeDowngrades ? -Infinity : 0.05;
    let ups = pool
      .filter((c) => availAt(c) <= maxReq && (c.ilvl || 0) <= ilvlCap && allowed(c))
      .map((c) => ({ ...c, score: scoreWith(statMap.get(c.entry) || {}, weights), avail: availAt(c), diff: diffVs(c) }))
      .filter((c) => c.score > base + gainFloor && !seen.has(c.entry))
      .sort((a, b) => b.score - a.score)
      .slice(0, n);
    // Cross-slot two-handers: a 2H frees the off-hand, so for a 1H main-hand with a
    // filled off-hand also rank 2H weapons (staff/polearm/2H) against the COMBINED
    // main+off score -- otherwise a caster with sword+off-hand is never shown a staff.
    // Skipped when the off-hand is a shield (don't tell a tank to drop it) unless the
    // user explicitly asked for a two-hander -> suggest2H.
    if (s.k === "MainHand" && suggest2H && (eqInv.MainHand === 13 || eqInv.MainHand === 21) && ch.slots?.OffHand?.itemId) {
      const ohId = ch.slots.OffHand.itemId;
      const ohStats = eqBonus.OffHand ? mergeStats(statMap.get(ohId) || {}, eqBonus.OffHand) : (statMap.get(ohId) || {});
      const combinedBase = base + scoreWith(ohStats, weights);
      const combStats = mergeStats(eqStats, ohStats);
      const diffVs2H = (c) => {
        const cs = statMap.get(c.entry) || {};
        const diff = {};
        for (const k of new Set([...Object.keys(cs), ...Object.keys(combStats)])) {
          if (k === "speed") continue;
          const d = (cs[k] || 0) - (combStats[k] || 0);
          if (d) diff[k] = d;
        }
        return diff;
      };
      const twoH = (byInv.get(17) || [])
        .filter((c) => availAt(c) <= maxReq && (c.ilvl || 0) <= ilvlCap && allowed(c))
        .map((c) => ({ ...c, score: scoreWith(statMap.get(c.entry) || {}, weights), avail: availAt(c), diff: diffVs2H(c), twoHand: true, vsBase: combinedBase }))
        .filter((c) => c.score > combinedBase + gainFloor && !seen.has(c.entry));
      if (twoH.length) ups = [...ups, ...twoH].sort((a, b) => b.score - a.score).slice(0, n);
    }
    // Reverse of the above: a 2H is equipped, so compare the best 1H main-hand + best
    // off-hand (shield/held for non-dual-wielders, or a 2nd weapon for dual-wielders)
    // as ONE combined setup against the 2H. Weapon slots are independent, so the best
    // of each IS the optimal pair -> a single honest "1H + off-hand" suggestion.
    if (s.k === "MainHand" && twoHEquipped && wants1H) {
      const okCand = (c) => availAt(c) <= maxReq && (c.ilvl || 0) <= ilvlCap && allowed(c) && !seen.has(c.entry);
      const bestOf = (types) => types.flatMap((t) => byInv.get(t) || []).filter(okCand)
        .reduce((b, c) => { const sc = scoreWith(statMap.get(c.entry) || {}, weights); return sc > (b ? b.score : -Infinity) ? { ...c, score: sc } : b; }, null);
      const best1H = bestOf([13, 21]);                                  // 1H main-hand
      const offTypes = DUAL_WIELD.has(cls) ? [13, 14, 22, 23] : [14, 23]; // weapon vs shield/held
      const bestOff = bestOf(offTypes);
      if (best1H) {
        const comboScore = best1H.score + (bestOff ? bestOff.score : 0);
        if (comboScore > base + gainFloor) {
          const cs = mergeStats(statMap.get(best1H.entry) || {}, bestOff ? statMap.get(bestOff.entry) || {} : {});
          const diff = {};
          for (const k of new Set([...Object.keys(cs), ...Object.keys(eqStats)])) {
            if (k === "speed") continue;
            const d = (cs[k] || 0) - (eqStats[k] || 0);
            if (d) diff[k] = d;
          }
          const pairRow = { entry: best1H.entry, pair: true, main: best1H, off: bestOff || null,
            name: best1H.name, quality: best1H.quality, icon: best1H.icon,
            score: comboScore, vsBase: base, diff,
            avail: Math.max(availAt(best1H), bestOff ? availAt(bestOff) : 0) };
          ups = [...ups, pairRow].sort((a, b) => b.score - a.score).slice(0, n);
        }
      }
    }
    if (ups.length) out.push({ slot: s, equippedId, base, ups });
  }
  return out;
}

// Annotate the displayed upgrade items with where they come from: item_sources
// tags (drop/vendor/quest/craft/...) + the quests that reward them. Fetched only
// for the ~topN×slots items actually shown, so it's a lean pair of IN queries.
async function attachSources(list) {
  // include the off-hand of any combined "1H + off-hand" row so it gets source tags too
  const ids = [...new Set(list.flatMap((b) => b.ups.flatMap((c) => [c.entry, c.off?.entry].filter(Boolean))))];
  if (!ids.length) return;
  const ph = ids.map((_, i) => `?${i + 1}`).join(",");
  const [srcs, quests, instDrops] = await Promise.all([
    query(`SELECT item, GROUP_CONCAT(DISTINCT source) s FROM item_sources WHERE item IN (${ph}) GROUP BY item`, ids),
    query(`SELECT qi.item, q.entry, q.title FROM quest_item qi JOIN quests q ON q.entry = qi.quest
           WHERE qi.role IN ('reward','choice') AND q.hidden = 0 AND qi.item IN (${ph})`, ids),
    query(qInstanceDropsIn(ids.length), [...ids, ...ids]),
  ]);
  const srcMap = new Map(srcs.map((r) => [r.item, r.s]));
  const qMap = new Map();
  for (const r of quests) { let a = qMap.get(r.item); if (!a) { a = []; qMap.set(r.item, a); } a.push(r); }
  const iMap = new Map();
  for (const r of instDrops) { let a = iMap.get(r.item); if (!a) { a = []; iMap.set(r.item, a); } a.push(r); }
  const tagsFor = (id) => ({ srcKeys: srcMap.get(id) || "", quests: (qMap.get(id) || []).slice(0, 3), instDrops: (iMap.get(id) || []).slice(0, 3) });
  for (const b of list) for (const c of b.ups) {
    Object.assign(c, tagsFor(c.entry));
    if (c.pair && c.off) c.offTags = tagsFor(c.off.entry); // off-hand's own source tags
  }
}

function specSelect(sel) {
  const groups = {};
  for (const p of STAT_WEIGHT_PRESETS) (groups[p.group] ??= []).push(p);
  const mine = loadSets();
  const myGroup = mine.length ? `<optgroup label="My presets">${mine.map((s) => `<option value="${s.id}"${s.id === sel ? " selected" : ""}>${esc(s.name)}</option>`).join("")}</optgroup>` : "";
  return `<select id="charSpec">${myGroup}${Object.entries(groups).map(([g, ps]) =>
    `<optgroup label="${esc(g)}">${ps.map((p) => `<option value="${p.id}"${p.id === sel ? " selected" : ""}>${esc(p.label)}</option>`).join("")}</optgroup>`).join("")}
    <option value="custom"${sel === "custom" ? " selected" : ""}>Custom…</option></select>`;
}

// slot filter: multi-select checkbox dropdown (CSV of slot keys; empty = all slots).
// Reuses the shared .multi/.multi-panel checkbox-dropdown styling from browse.
function slotFilterLabel(sel) { return sel.size ? `${sel.size} slot${sel.size > 1 ? "s" : ""}` : "All slots"; }
function slotSelect(csv) {
  const sel = new Set((csv || "").split(",").filter(Boolean));
  const boxes = SLOTS.map((s) => `<label class="multi-opt"><input type="checkbox" class="charSlotCb" value="${s.k}"${sel.has(s.k) ? " checked" : ""}> ${esc(s.label)}</label>`).join("");
  return `<span class="up-slot-fld">Slot
    <span class="multi" data-multi="charSlot">
      <button type="button" class="multi-btn" id="charSlotBtn">${esc(slotFilterLabel(sel))} ▾</button>
      <div class="multi-panel">${boxes}</div>
    </span></span>`;
}

// weapon-layout preference: keep both, or force 1H+off-hand / two-handed suggestions.
function weaponSelect(sel) {
  const opts = [["auto", "Auto (both)"], ["1h", "1H + off-hand"], ["2h", "Two-handed"]];
  return `<select id="charWeapon">${opts.map(([v, l]) => `<option value="${v}"${v === (sel || "auto") ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
}

function raceSelect(sel) {
  const opt = (r) => `<option value="${r.bit}"${r.bit === sel ? " selected" : ""}>${esc(r.name)}</option>`;
  return `<select id="charRace"><option value=""${sel ? "" : " selected"}>Any</option>
    <optgroup label="Alliance">${PLAYABLE.filter((r) => r.side === "A").map(opt).join("")}</optgroup>
    <optgroup label="Horde">${PLAYABLE.filter((r) => r.side === "H").map(opt).join("")}</optgroup></select>`;
}
function classSelect(sel) {
  return `<select id="charClass"><option value=""${sel ? "" : " selected"}>Any</option>${
    CLASS_MASK.map(([b, n]) => `<option value="${b}"${b === sel ? " selected" : ""}>${esc(n)}</option>`).join("")}</select>`;
}

// Custom stat-weight editor (shown when spec = Custom): stat + multiplier rows.
function weightRowHtml(k, w) {
  return `<div class="cw-row">
    <select class="cw-stat"><option value="">Stat…</option>${WEIGHT_STATS.map(([v, l]) => `<option value="${v}"${v === k ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>
    <span class="cw-x">×</span>
    <input type="number" class="cw-val" step="0.5" value="${esc(String(w))}" placeholder="1">
    <button type="button" class="cw-rm" title="Remove">✕</button>
  </div>`;
}
// Read-only view of a preset's weights (transparency) + a Customize button that
// copies them into the editable custom editor.
function specWeightsHtml(specId) {
  if (specId === "custom") return "";
  const w = resolveWeights(specId);
  if (!w) return "";
  const pills = Object.entries(w).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .map(([k, v]) => `<span class="wpill">${esc(statLabel(k))} <b>×${v}</b></span>`).join("<span class=\"wsep\">·</span>");
  return `<span class="muted spec-weights-lbl">Weights:</span> ${pills} <button type="button" class="btn-sm" id="charCustomize">Customize →</button>`;
}
function customEditor(weights) {
  const entries = Object.entries(weights || {});
  const rows = (entries.length ? entries : [["", ""]]).map(([k, w]) => weightRowHtml(k, w)).join("");
  return `<div class="cw-rows">${rows}</div>
    <button type="button" class="btn-sm" id="cwAdd">+ stat</button>
    <span class="muted cw-hint">Score = Σ (stat value × weight).</span>`;
}
function readCustom(root) {
  const w = {};
  root.querySelectorAll(".cw-row").forEach((row) => {
    const k = row.querySelector(".cw-stat").value;
    const v = Number(row.querySelector(".cw-val").value);
    if (k && Number.isFinite(v) && v !== 0) w[k] = v;
  });
  return w;
}

// stat gains (green) / losses (red) vs the equipped item, in GEAR_STAT_LABEL order.
function diffHtml(diff) {
  if (!diff) return "";
  const ordered = Object.keys(GEAR_STAT_LABEL).filter((k) => diff[k]);
  const extra = Object.keys(diff).filter((k) => !GEAR_STAT_LABEL[k]);
  const all = [...ordered, ...extra];
  if (!all.length) return "";
  return `<div class="up-diff">${all.map((k) => {
    const d = diff[k];
    return `<span class="dstat ${d > 0 ? "gain" : "loss"}">${d > 0 ? "+" : ""}${d.toLocaleString()} ${esc(GEAR_STAT_LABEL[k] || k)}</span>`;
  }).join("")}</div>`;
}

// item sets among the equipped gear: name, X/Y pieces, and each bonus (active when
// the piece count meets its threshold, else how many more are needed).
function setsSection(sets) {
  if (!sets.length) return "";
  return `<div class="char-sets"><h2>Set bonuses</h2>${sets.map((set) => {
    const bonuses = set.bonuses.map((b) => {
      const active = set.have >= b.threshold;
      const txt = b.description ? resolveSpellText(b.description, b) : (b.spell_name || "");
      const body = b.spell ? `<a class="ilink" href="?spell=${b.spell}">${esc(txt)}</a>` : esc(txt);
      return `<div class="set-bonus${active ? " on" : ""}"><span class="set-thr">${b.threshold} pc</span> ${body}${active ? "" : ` <span class="muted">— need ${b.threshold - set.have} more</span>`}</div>`;
    }).join("");
    return `<div class="set-block">
      <div class="set-head"><a class="ilink" href="?itemset=${set.id}">${esc(set.name)}</a>
        <span class="set-count${set.have >= 2 ? " on" : ""}">${set.have}/${set.total} pieces</span></div>
      ${bonuses}</div>`;
  }).join("")}</div>`;
}

// Where a dungeon/raid-drop upgrade comes from: "Dungeon · NPC (chance)" links (top
// few by drop chance), shown under the source tags so the player knows the exact
// instance + creature to farm. Populated for items that drop from a boss or a named
// mob inside a dungeon/raid (see qInstanceDropsIn).
function instanceSrcHtml(drops) {
  if (!drops || !drops.length) return "";
  return `<div class="up-loc">${drops.map((d) => {
    const type = d.map_type === 2 ? "raid" : "dungeon";
    return `<span class="up-loc-row" title="Drops in ${esc(d.dungeon)} (${type})">${
      dungeonLink(d.map_id, d.dungeon)}<span class="up-loc-sep">·</span>${npcLink(d.npc, d.npc_name)}${
      d.chance ? ` <span class="muted up-loc-pct">${pct(d.chance)}</span>` : ""}</span>`;
  }).join("")}</div>`;
}

function upgradesHtml(list, itemMap) {
  if (!list.length) return `<p class="muted">No higher-scoring upgrades found for this spec.</p>`;
  return list.map(({ slot, equippedId, base, ups }) => {
    const eq = equippedId && itemMap.get(equippedId);
    // merge the equipped item INTO the ranking at its own score, so the baseline is
    // visible in place (above the downgrades, below the upgrades).
    const rows = [...ups];
    if (eq) rows.push({ entry: eq.entry, name: eq.name, quality: eq.quality, icon: eq.icon, score: base, isEq: true });
    rows.sort((a, b) => b.score - a.score);
    const body = rows.map((c) => {
      if (c.isEq) return `<tr class="up-eq">
        <td class="up-item">${itemLink(c.entry, c.name, c.quality, c.icon)} <span class="up-tag">equipped</span></td>
        <td class="up-num">${round1(base)}</td><td class="up-num">—</td><td></td><td></td></tr>`;
      const quests = (c.quests || []).map((q) => questLink(q.entry, q.title)).join(" ");
      const rowBase = c.vsBase ?? base; // 2H / combined rows compare against a different baseline
      const lvlTag = c.avail ? ` <span class="up-lvl" title="Available at level">lvl ${c.avail}</span>` : "";
      // combined "1H + off-hand" setup that replaces the equipped two-hander
      if (c.pair) {
        const offSrc = c.off ? `<span class="up-src-off">${sourceTags(c.offTags?.srcKeys)}${(c.offTags?.quests || []).map((q) => questLink(q.entry, q.title)).join(" ")}${instanceSrcHtml(c.offTags?.instDrops)}</span>` : "";
        const item = `${itemLink(c.main.entry, c.main.name, c.main.quality, c.main.icon)} <span class="up-plus">+</span> ${c.off ? itemLink(c.off.entry, c.off.name, c.off.quality, c.off.icon) : `<span class="muted">(no off-hand)</span>`} <span class="up-tag" title="Replaces your two-hander with a one-hand + off-hand set">1H + off-hand</span>${lvlTag}`;
        return `<tr>
          <td class="up-item">${item}</td>
          <td class="up-num">${round1(c.score)}</td>
          <td class="up-num"><span class="up-gain${c.score < rowBase ? " down" : ""}">${c.score >= rowBase ? "+" : ""}${round1(c.score - rowBase)}</span></td>
          <td class="up-change">${diffHtml(c.diff)}</td>
          <td class="up-src">${sourceTags(c.srcKeys)}${quests}${instanceSrcHtml(c.instDrops)}${offSrc}</td>
        </tr>`;
      }
      return `<tr>
        <td class="up-item">${itemLink(c.entry, c.name, c.quality, c.icon)}${c.twoHand ? ` <span class="up-tag" title="Two-hander — score compared against your main-hand + off-hand combined">2H · frees off-hand</span>` : ""}${lvlTag}</td>
        <td class="up-num">${round1(c.score)}</td>
        <td class="up-num"><span class="up-gain${c.score < rowBase ? " down" : ""}">${c.score >= rowBase ? "+" : ""}${round1(c.score - rowBase)}</span></td>
        <td class="up-change">${diffHtml(c.diff)}</td>
        <td class="up-src">${sourceTags(c.srcKeys)}${quests}${instanceSrcHtml(c.instDrops)}</td>
      </tr>`;
    }).join("");
    return `<div class="up-table-wrap"><table class="up-table">
      <thead><tr><th>${esc(slot.label)}</th><th class="up-num">Score</th><th class="up-num">Gain</th><th>Stat change</th><th>Source</th></tr></thead>
      <tbody>${body}</tbody></table></div>`;
  }).join("");
}

// ---- storage ----
function load() { try { const a = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(a) ? a : []; } catch { return []; } }
function persist(list) { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* private mode */ } }
function getChar(id) { return load().find((c) => c.id === id) || null; }
function upsert(ch) { const l = load(); const i = l.findIndex((c) => c.id === ch.id); if (i >= 0) l[i] = ch; else l.push(ch); persist(l); }
function remove(id) { persist(load().filter((c) => c.id !== id)); }
function newId() { return "c" + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4); }

// Hover text for a tile's socket dots: what is in each socket and whether the item's
// socket bonus is being earned.
const socketTitle = (si) => {
  const parts = si.colors.map((c, i) => {
    if (!si.gems[i]) return `${SOCKET_COLOR[c] || "?"} socket: empty`;
    return `${SOCKET_COLOR[c] || "?"} socket${si.matched[i] ? "" : " (colour mismatch)"}`;
  });
  if (si.bonus) parts.push(`Socket bonus ${si.bonusActive ? "active" : "inactive"}: ${si.bonus.name || ""}`);
  return parts.join("\n");
};

const filledCount = (ch) => Object.values(ch.slots || {}).filter((s) => s && s.itemId).length;

// GearExport-compatible export: array of { name, race?, class?, slots } (drop our
// internal id/settings). race/class round-trip as names; slots are passed through
// whole, so enchantId/suffixId/gems survive a round trip without being enumerated
// here (the same reason the ?loadout= share link can just carry ch.slots).
const toExportJson = (ch) => {
  const out = { name: ch.name };
  if (ch.race) out.race = PLAYABLE.find((r) => r.bit === ch.race)?.name;
  if (ch.cls) out.class = CLASS_MASK.find(([b]) => b === ch.cls)?.[1];
  out.slots = ch.slots || {};
  return JSON.stringify([out], null, 2);
};

// Normalize one imported { name, race?, class?, slots } loadout into a stored
// character. Keeps only known slot keys; accepts { itemId, enchantId?, gems?,
// obtained } or a bare numeric item id.
function normalize(entry) {
  const slots = {};
  const src = entry && typeof entry.slots === "object" && entry.slots ? entry.slots : {};
  for (const k of Object.keys(src)) {
    if (!SLOT_KEYS.has(k)) continue;
    const v = src[k];
    const obj = v && typeof v === "object";
    const itemId = Number(obj ? v.itemId : v);
    if (!itemId) continue;
    const enchantId = obj && v.enchantId ? Number(v.enchantId) : 0;
    const suffixId = obj && v.suffixId ? Number(v.suffixId) : 0;
    const gems = obj ? normGems(v.gems) : null;
    slots[k] = { itemId, obtained: obj && "obtained" in v ? !!v.obtained : true, ...(enchantId ? { enchantId } : {}), ...(suffixId ? { suffixId } : {}), ...(gems ? { gems } : {}) };
  }
  const race = raceBitFrom(entry && entry.race);
  const cls = classBitFrom(entry && entry.class);
  const level = Math.round(Number(entry && entry.level)) || 0;
  return {
    id: newId(), name: String((entry && entry.name) || "Imported character").slice(0, 60), slots,
    ...(race ? { race } : {}), ...(cls ? { cls } : {}), ...(level > 0 && level <= MAX_LEVEL ? { level } : {}),
  };
}

// GearExport reports a socketed item's gems as enchant ids, POSITIONALLY -- index i is
// socket i, so an empty socket has to stay a hole rather than shift the rest left (the
// socket's colour is what decides whether the item's socket bonus is active). Trailing
// empties are dropped; anything past the 3rd socket is not a thing in TBC.
function normGems(v) {
  if (!Array.isArray(v)) return null;
  const g = v.slice(0, 3).map((x) => Number(x) || 0);
  while (g.length && !g[g.length - 1]) g.pop();
  return g.length ? g : null;
}

function exportChar(ch, msgEl) {
  if (!ch) return;
  const json = toExportJson(ch);
  navigator.clipboard?.writeText(json).catch(() => {});
  try {
    const blob = new Blob([json], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${(ch.name || "character").replace(/[^\w-]+/g, "_")}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(a.href);
  } catch { /* download blocked -> clipboard copy still ran */ }
  if (msgEl) { msgEl.textContent = "Copied to clipboard + downloaded."; setTimeout(() => { msgEl.textContent = ""; }, 2500); }
}

const errorBox = (e) => `<div class="home"><h1>Something went wrong</h1><p class="muted">${esc(String(e && e.message || e))}</p></div>`;

// ---- manager: ?characters ----
export function showCharacters(navigate) {
  document.title = "Characters - Tortoise-WoW DB";
  const app = document.getElementById("app");
  const chars = load();
  const rows = chars.length
    ? chars.map((c) => `<li class="char-row">
        <a class="nav char-open" href="?character=${c.id}">${esc(c.name)}</a>
        <span class="muted char-count">${filledCount(c)}/${SLOTS.length} slots</span>
        <span class="char-actions">
          <button type="button" class="btn-sm" data-exp="${c.id}">Export</button>
          <button type="button" class="btn-sm danger" data-del="${c.id}">Delete</button>
        </span>
      </li>`).join("")
    : `<li class="muted">No characters yet — create one, or import a GearExport JSON below.</li>`;
  app.innerHTML = `<div class="chars">
    <h1>Characters</h1>
    <p class="muted">Build gear loadouts, saved in this browser. Import/export the
      <a class="ext" href="https://github.com/Xian55/GearExport" target="_blank" rel="noopener">GearExport</a> addon's JSON.</p>
    <div class="char-toolbar"><button type="button" class="btn" id="charNew">+ New character</button></div>
    <ul class="char-list">${rows}</ul>
    ${ARMORY_BASE ? `<form class="char-import" id="armoryForm">
      <b>Import from the Armory</b>
      <div class="char-import-actions">
        <select id="armoryRegion" aria-label="Region">${ARMORY_REGIONS.map((r) => `<option value="${r}">${r.toUpperCase()}</option>`).join("")}</select>
        <input id="armoryName" type="text" autocomplete="off" spellcheck="false" aria-label="Character" placeholder="First and last name, or an Armory link">
        <button type="submit" class="btn">Look up</button>
      </div>
      <span class="muted" id="armoryMsg" role="status"></span>
    </form>` : ""}
    <details class="char-import"${chars.length ? "" : " open"}>
      <summary>Import GearExport JSON</summary>
      <textarea id="charJson" rows="10" spellcheck="false" placeholder='[{"name":"My Gear","slots":{"Head":{"itemId":83216,"obtained":true}, ...}}]'></textarea>
      <div class="char-import-actions"><button type="button" class="btn" id="charImport">Import</button>
        <span class="muted" id="charImportMsg"></span></div>
    </details>
  </div>`;

  app.querySelector("#charNew").onclick = () => {
    // create with a default name; the character page has inline Rename
    const ch = { id: newId(), name: "New character", slots: {} };
    upsert(ch); navigate(`?character=${ch.id}`);
  };
  app.querySelector("#armoryForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const ref = armoryRef(app.querySelector("#armoryName").value, app.querySelector("#armoryRegion").value);
    if (ref) navigate(`?armory=${ref}`);
    else app.querySelector("#armoryMsg").textContent = "Type a first and a last name, like Mandarin Blackbeard, or paste the character's Armory link.";
  });
  app.querySelector("#charImport").onclick = () => {
    const raw = app.querySelector("#charJson").value.trim();
    const msg = app.querySelector("#charImportMsg");
    if (!raw) { msg.textContent = "Paste JSON first."; return; }
    let data; try { data = JSON.parse(raw); } catch { msg.textContent = "Invalid JSON."; return; }
    const made = (Array.isArray(data) ? data : [data]).map(normalize);
    if (!made.length) { msg.textContent = "No loadouts found."; return; }
    const l = load(); l.push(...made); persist(l);
    navigate(made.length === 1 ? `?character=${made[0].id}` : "?characters");
  };
  app.querySelectorAll("[data-del]").forEach((b) => {
    let armed = false, t = 0;
    b.onclick = () => {
      if (!armed) { armed = true; b.textContent = "Confirm?"; b.classList.add("armed"); t = setTimeout(() => { armed = false; b.textContent = "Delete"; b.classList.remove("armed"); }, 3000); }
      else { clearTimeout(t); remove(b.dataset.del); navigate("?characters", true); }
    };
  });
  app.querySelectorAll("[data-exp]").forEach((b) => { b.onclick = () => exportChar(getChar(b.dataset.exp)); });
}

// ---- gear sheet: ?character=<id> ----
export async function showCharacter(idOrChar, navigate) {
  const app = document.getElementById("app");
  // idOrChar is a localStorage id, or a decoded shared loadout object (?loadout=).
  const shared = idOrChar && typeof idOrChar === "object";
  const ch = shared ? idOrChar : getChar(idOrChar);
  const id = shared ? null : idOrChar;
  if (!ch) { app.innerHTML = `<div class="chars"><h1>Character not found</h1><p class="muted">Saved characters live only in the browser they were made in. Ask for a share link (📤 Share) instead.</p><p><a class="nav" href="?characters">← All characters</a></p></div>`; return; }
  const save = () => { if (!shared) upsert(ch); }; // shared loadouts are transient until "Save to my characters"
  document.title = `${ch.name} - Tortoise-WoW DB`;
  app.innerHTML = `<div class="loading">Loading ${esc(ch.name)}…</div>`;

  const ids = [...new Set(SLOTS.map((s) => ch.slots?.[s.k]?.itemId).filter(Boolean))];
  const enchIds = [...new Set(SLOTS.map((s) => ch.slots?.[s.k]?.enchantId).filter(Boolean))];
  const suffixIds = [...new Set(SLOTS.map((s) => ch.slots?.[s.k]?.suffixId).filter(Boolean))];
  const itemMap = new Map();
  const enchMap = new Map();
  const suffixMap = new Map();
  const statTotals = {};
  if (enchIds.length) {
    try { for (const r of await query(qEnchantsIn(enchIds.length), enchIds)) enchMap.set(r.id, r); } catch { /* enchant labels optional */ }
  }
  if (suffixIds.length) {
    try { for (const r of await query(qRandomSuffixIn(suffixIds.length), suffixIds)) suffixMap.set(r.id, { name: r.name, stats: JSON.parse(r.stats || "{}") }); } catch { /* suffix data optional */ }
  }
  // suffix stat bonus per slot (added to the equipped item's stats)
  const slotBonus = (k) => { const sid = ch.slots?.[k]?.suffixId; return sid ? (suffixMap.get(sid)?.stats || {}) : null; };

  // ---- TBC sockets ------------------------------------------------------------
  // Two lookups, both TBC-only and both optional: the socket LAYOUT of each equipped
  // item (colours + the bonus for filling them), and the display text/derived stats
  // of every enchant involved -- the gems the loadout has socketed AND those socket
  // bonuses, which are the same kind of row. On a 1.12 dataset the tables/columns
  // don't exist, the catch fires, and the sheet renders exactly as it always did.
  const gemIds = [...new Set(SLOTS.flatMap((s) => ch.slots?.[s.k]?.gems || []).filter(Boolean))];
  const socketMap = new Map();  // item id -> { s1, s2, s3, bonus }
  const gemMap = new Map();     // enchant id -> { name, stats, color, item, item_name, quality, icon }
  if (ids.length) {
    try { for (const r of await query(qItemSocketsIn(ids.length), ids)) if (r.s1) socketMap.set(r.entry, r); }
    catch { /* pre-TBC dataset: no socket columns */ }
  }
  {
    const bonusIds = [...new Set([...socketMap.values()].map((r) => r.bonus).filter(Boolean))];
    const want = [...new Set([...gemIds, ...bonusIds, ...enchIds])]; // a worn enchant is the same kind of row
    if (want.length) {
      try {
        for (const r of await query(qEnchantTextIn(want.length), want)) {
          let stats = null;
          try { stats = r.stats ? JSON.parse(r.stats) : null; } catch { stats = null; }
          gemMap.set(r.id, { ...r, stats });
        }
      } catch { /* pre-TBC dataset: no enchant_text/gem_properties */ }
    }
  }

  // What's socketed in one slot, and whether that earns the item's socket bonus.
  // The bonus needs EVERY socket filled with a colour-matching gem; a gem's colour is
  // a mask (purple = red|blue) so matching is a bitwise test, not equality.
  const socketInfo = (k) => {
    const slot = ch.slots?.[k];
    const sk = slot?.itemId ? socketMap.get(slot.itemId) : null;
    if (!sk) return null;
    const colors = [sk.s1, sk.s2, sk.s3].filter(Boolean);
    if (!colors.length) return null;
    const gems = slot.gems || [];
    const matched = colors.map((c, i) => {
      const g = gems[i] ? gemMap.get(gems[i]) : null;
      return !!(g && g.color && (g.color & c));
    });
    const filled = colors.every((_, i) => !!gems[i]);
    const bonus = sk.bonus ? gemMap.get(sk.bonus) : null;
    return { colors, gems, matched, filled, bonus, bonusActive: filled && matched.every(Boolean) };
  };

  // Stats the gems in a slot contribute, plus its socket bonus when active. Kept OUT
  // of slotBonus deliberately: slotBonus is also the upgrade finder's baseline, and
  // scoring a gemmed item against un-gemmed candidates would hide real upgrades (you
  // would re-socket the replacement). Totals below want them; the comparison doesn't.
  const slotGemStats = (k) => {
    const si = socketInfo(k);
    if (!si) return null;
    const out = {};
    for (const gid of si.gems) {
      const g = gid ? gemMap.get(gid) : null;
      if (g?.stats) for (const s in g.stats) out[s] = (out[s] || 0) + g.stats[s];
    }
    if (si.bonusActive && si.bonus?.stats) for (const s in si.bonus.stats) out[s] = (out[s] || 0) + si.bonus.stats[s];
    return Object.keys(out).length ? out : null;
  };

  if (ids.length) {
    let items, stats;
    try { [items, stats] = await Promise.all([query(qItemsIn(ids.length), ids), query(qItemStatsIn(ids.length), ids)]); }
    catch (e) { app.innerHTML = errorBox(e); return; }
    for (const it of items) itemMap.set(it.entry, it);
    const perItem = new Map();
    for (const r of stats) { let m = perItem.get(r.item); if (!m) { m = {}; perItem.set(r.item, m); } m[r.stat] = r.value; }
    // sum per FILLED slot so a duplicate item (e.g. two identical trinkets) counts twice
    for (const s of SLOTS) {
      const iid = ch.slots?.[s.k]?.itemId; if (!iid) continue;
      const m = perItem.get(iid);
      if (m) for (const k in m) statTotals[k] = (statTotals[k] || 0) + m[k];
      const bonus = slotBonus(s.k); // random-suffix stats
      if (bonus) for (const k in bonus) statTotals[k] = (statTotals[k] || 0) + bonus[k];
      const gemSt = slotGemStats(s.k); // socketed gems + an earned socket bonus
      if (gemSt) for (const k in gemSt) statTotals[k] = (statTotals[k] || 0) + gemSt[k];
      const enchSt = gemMap.get(ch.slots[s.k].enchantId)?.stats;
      if (enchSt) for (const k in enchSt) statTotals[k] = (statTotals[k] || 0) + enchSt[k];
    }
  }

  // compact icon tile per slot: item icon (quality border) + tiny enchant/suffix
  // badges; name on hover (tooltip). ✎/✕ appear on hover.
  const tileHtml = (s) => {
    const slot = ch.slots?.[s.k];
    const it = slot && itemMap.get(slot.itemId);
    const suf = slot?.suffixId ? suffixMap.get(slot.suffixId) : null;
    const ench = slot?.enchantId ? enchMap.get(slot.enchantId) : null;
    const badges = [
      slot?.enchantId ? `<span class="gt-badge gt-ench" title="Enchant: ${esc(ench?.name || `#${slot.enchantId}`)}">⚚</span>` : "",
      slot?.suffixId ? `<span class="gt-badge gt-suf" title="Suffix: ${esc(suf?.name || `#${slot.suffixId}`)}">✦</span>` : "",
      slot?.obtained === false ? `<span class="gt-badge gt-unobt" title="Not yet obtained">◇</span>` : "",
    ].join("");
    const sufStatStr = suf?.stats ? Object.entries(suf.stats).map(([k, v]) => `+${v} ${GEAR_STAT_LABEL[k] || k}`).join(", ") : "";
    // one dot per socket, in the socket's own colour: filled shows the gem, an empty
    // or colour-mismatched socket is what the player actually wants to see at a glance.
    const si = socketInfo(s.k);
    const gemDots = si ? `<span class="gt-gems" title="${esc(socketTitle(si))}">${si.colors.map((c, i) => {
      const g = si.gems[i] ? gemMap.get(si.gems[i]) : null;
      const cls = !si.gems[i] ? "gd-empty" : si.matched[i] ? "gd-on" : "gd-off";
      return `<span class="gt-gemdot ${cls}" style="--sc:${SOCKET_HEX[c] || "#888"}">${g?.icon ? iconImg(g.icon, "gd-img") : ""}</span>`;
    }).join("")}</span>` : "";
    const ttData = [
      slot?.enchantId ? `data-tt-ench="${esc(ench?.name || `Enchant #${slot.enchantId}`)}"` : "",
      slot?.suffixId ? `data-tt-suffix="${esc(suf?.name || `Random suffix #${slot.suffixId}`)}"` : "",
      sufStatStr ? `data-tt-suffix-stats="${esc(sufStatStr)}"` : "",
    ].filter(Boolean).join(" ");
    const icon = it
      ? `<a class="ilink gear-icon" href="?item=${it.entry}" style="border-color:${qualityColor(it.quality)}" ${ttData}>${iconImg(it.icon, "gt-img")}</a>`
      : slot?.itemId
        ? `<span class="gear-icon miss" title="Item #${slot.itemId} — not in DB">?</span>`
        : `<span class="gear-icon empty"></span>`;
    return `<div class="gear-tile${slot?.itemId ? "" : " is-empty"}" data-slot="${s.k}">
      <div class="gt-wrap">${icon}${gemDots}${badges ? `<span class="gt-badges">${badges}</span>` : ""}
        <span class="gt-actions">
          <button type="button" class="slot-set gt-btn" data-slot="${s.k}" title="Change ${esc(s.label)}">✎</button>
          ${slot?.itemId ? `<button type="button" class="slot-clr gt-btn" data-slot="${s.k}" title="Clear">✕</button>` : ""}
        </span></div>
      <span class="gt-label">${esc(s.label)}</span>
    </div>`;
  };

  // detailed row per slot: big icon + item name + enchant/suffix spelled out below.
  const detailHtml = (s) => {
    const slot = ch.slots?.[s.k];
    const it = slot && itemMap.get(slot.itemId);
    const suf = slot?.suffixId ? suffixMap.get(slot.suffixId) : null;
    const ench = slot?.enchantId ? enchMap.get(slot.enchantId) : null;
    const sufName = slot?.suffixId ? (suf?.name ? ` <span class="char-suffix">${esc(suf.name)}</span>` : ` <span class="muted">(random)</span>`) : "";
    const nameLine = it
      ? `<a class="ilink" href="?item=${it.entry}" style="color:${qualityColor(it.quality)}">${esc(it.name)}</a>${sufName}${slot.obtained === false ? ` <span class="gt-unobt" title="Not yet obtained">◇</span>` : ""}`
      : slot?.itemId ? `<span class="muted">Item #${slot.itemId} — not in DB</span>` : `<span class="muted">empty</span>`;
    const enchLine = slot?.enchantId ? `<div class="det-sub det-ench">⚚ ${ench ? spellLink(ench.spell, ench.name) : `Enchant #${slot.enchantId}`}</div>` : "";
    const sufLine = suf?.stats ? `<div class="det-sub det-suf">✦ ${esc(suf.name || "")} <span class="muted">(${Object.entries(suf.stats).map(([k, v]) => `+${v} ${esc(GEAR_STAT_LABEL[k] || k)}`).join(", ")})</span></div>` : "";
    // one line per socket (gem or "empty"), then the socket bonus with whether it's
    // earned -- the whole reason socket colours matter.
    const si2 = socketInfo(s.k);
    const gemLines = si2 ? si2.colors.map((c, i) => {
      const gid = si2.gems[i];
      const g = gid ? gemMap.get(gid) : null;
      const dot = `<span class="det-socket" style="--sc:${SOCKET_HEX[c] || "#888"}"></span>`;
      if (!gid) return `<div class="det-sub det-gem">${dot}<span class="muted">Empty ${esc(SOCKET_COLOR[c] || "")} Socket</span></div>`;
      const label = g?.item
        ? itemLink(g.item, g.item_name, g.quality, g.icon)
        : `<span>${esc(g?.name || `Gem #${gid}`)}</span>`;
      const eff = g?.name ? ` <span class="muted">${esc(g.name)}</span>` : "";
      const warn = si2.matched[i] ? "" : ` <span class="det-gem-off" title="This gem's colour does not match the socket, so the item's socket bonus is not active">✕</span>`;
      return `<div class="det-sub det-gem">${dot}${label}${eff}${warn}</div>`;
    }).join("") : "";
    const bonusLine = si2?.bonus
      ? `<div class="det-sub det-gembonus${si2.bonusActive ? " is-on" : ""}">◈ Socket bonus: ${esc(si2.bonus.name || "")} <span class="muted">(${si2.bonusActive ? "active" : si2.filled ? "colours don't match" : "sockets not filled"})</span></div>`
      : "";
    const icon = it
      ? `<a class="ilink det-icon" href="?item=${it.entry}" style="border-color:${qualityColor(it.quality)}">${iconImg(it.icon, "gt-img")}</a>`
      : `<span class="det-icon empty"></span>`;
    return `<div class="det-slot${slot?.itemId ? "" : " is-empty"}" data-slot="${s.k}">
      ${icon}
      <div class="det-body"><span class="det-slot-label">${esc(s.label)}</span>
        <div class="det-name">${nameLine}</div>${enchLine}${sufLine}${gemLines}${bonusLine}</div>
      <span class="det-actions">
        <button type="button" class="slot-set gt-btn" data-slot="${s.k}" title="Change">✎</button>
        ${slot?.itemId ? `<button type="button" class="slot-clr gt-btn" data-slot="${s.k}" title="Clear">✕</button>` : ""}</span>
    </div>`;
  };
  const gearView = (() => { try { return localStorage.getItem("tw_gearview") === "detail" ? "detail" : "icons"; } catch { return "icons"; } })();
  const gearHtml = (gearView === "detail" ? SLOTS.map(detailHtml) : SLOTS.map(tileHtml)).join("");

  const statOrder = Object.keys(GEAR_STAT_LABEL).filter((k) => statTotals[k]);
  const summary = statOrder.length
    ? `<div class="char-summary"><h2>Total stats</h2><div class="stat-pills">
        ${statOrder.map((k) => `<span class="stat-pill">${esc(GEAR_STAT_LABEL[k])} <b>${statTotals[k].toLocaleString()}</b></span>`).join("")}
      </div></div>`
    : `<p class="muted char-nostats">No stat data for the equipped items.</p>`;

  // set bonuses from equipped set pieces
  const setCounts = new Map();
  for (const s of SLOTS) { const it = itemMap.get(ch.slots?.[s.k]?.itemId); if (it && it.set_id) setCounts.set(it.set_id, (setCounts.get(it.set_id) || 0) + 1); }
  let setsHtml = "";
  if (setCounts.size) {
    const data = await Promise.all([...setCounts.keys()].map(async (sid) => {
      const [info, bonuses, members] = await Promise.all([queryOne(Q_ITEM_SET, [sid]), query(Q_ITEMSET_BONUSES, [sid]), query(Q_ITEMSET_MEMBERS, [sid])]);
      return info ? { id: sid, name: info.name, bonuses, total: members.length, have: setCounts.get(sid) } : null;
    }));
    setsHtml = setsSection(data.filter(Boolean).sort((a, b) => b.have - a.have));
  }

  const defaultSpec = ch.spec || guessSpec(statTotals, ch.level || MAX_LEVEL);
  app.innerHTML = `<div class="char-view">
    <h1 class="char-title">${esc(ch.name)}</h1>
    <div class="char-toolbar">
      <a class="nav" href="?characters">← All characters</a>
      ${shared
        ? `<button type="button" class="btn" id="charSave">★ Save to my characters</button>`
        : `<button type="button" class="btn" id="charRename">Rename</button>
           <button type="button" class="btn" id="charShare">📤 Share</button>
           <button type="button" class="btn danger" id="charDelete">Delete</button>`}
      <button type="button" class="btn" id="charExport">Export JSON</button>
      <span class="muted" id="charMsg"></span>
    </div>
    ${shared ? `<p class="muted char-shared-note">${ch.armory
    ? `From the <a class="ext" href="${armoryUrl(ch.armory)}" target="_blank" rel="noopener">Armory</a>${ch.ruleset ? ` (${esc(ch.ruleset)})` : ""}, as of the last logout.`
    : "Viewing a shared build."} Edits won't stick — click <b>★ Save to my characters</b> to keep it.</p>` : ""}
    ${summary}
    ${setsHtml}
    <div class="gear-bar">
      <h2 class="gear-bar-title">Gear</h2>
      <div class="gear-toggle" role="group" aria-label="Gear layout">
        <button type="button" class="gv-btn${gearView === "icons" ? " on" : ""}" data-gv="icons" title="Icon grid" aria-label="Icon grid">▦</button>
        <button type="button" class="gv-btn${gearView === "detail" ? " on" : ""}" data-gv="detail" title="Detailed list" aria-label="Detailed list">☰</button>
      </div>
    </div>
    <div class="char-sheet sheet-${gearView}">${gearHtml}</div>
    ${char3dHtml(ch)}
    <div class="char-upgrades">
      <h2>Suggested upgrades</h2>
      <div class="up-controls">
        <label>Spec ${specSelect(defaultSpec)}</label>
        <label>Class ${classSelect(ch.cls || "")}</label>
        <label>Race ${raceSelect(ch.race || "")}</label>
        ${slotSelect(ch.slotFilter || "")}
        <label>Weapon ${weaponSelect(ch.weaponPref)}</label>
        <label>My level <input type="number" id="charLevel" min="1" max="${MAX_LEVEL}" value="${ch.level || MAX_LEVEL}"></label>
        <label>Look ahead <input type="number" id="charAhead" min="0" max="20" value="${ch.lookAhead ?? 3}"></label>
        <label>Show <input type="number" id="charTopN" min="1" max="30" value="${ch.topN ?? 5}"> / slot</label>
        <label class="up-check"><input type="checkbox" id="charDowngrades"${ch.showDowngrades ? " checked" : ""}> include lower-score</label>
        <button type="button" class="btn" id="charFindUp">Find upgrades</button>
        <span class="muted" id="charUpMsg"></span>
      </div>
      <div id="charSpecWeights" class="spec-weights"></div>
      <div id="charCustom" class="cw-editor"${defaultSpec === "custom" ? "" : " hidden"}>${customEditor(ch.customWeights)}</div>
      <p class="muted up-note">Ranks obtainable items you could equip by level ${(ch.level || MAX_LEVEL) + (ch.lookAhead ?? 3)} (your level + look-ahead).</p>
      <div id="charUpList"></div>
    </div>
  </div>`;

  // ---- 3D preview -------------------------------------------------------------
  // Opt-in and lazily mounted: three.js is the second-biggest chunk on the site and a
  // character sheet is mostly read for its numbers, so nobody pays for the viewer until
  // they ask for it. The choice is remembered, because someone who wants to SEE their
  // gear wants that on every character.
  {
    const wrap = app.querySelector("#char3d");
    const btn = app.querySelector("#char3dToggle");
    const hostEl = app.querySelector("#char3dHost");
    let mounted = false;
    const sexOf = () => (localStorage.getItem("tw_char3d_sex") === "f" ? "f" : "m");
    // The gender is a viewer-only choice, so the link has to be rewritten when it changes
    // -- otherwise "open in dressing room" quietly hands over the other one.
    const syncRoomLink = () => {
      const a = document.getElementById("char3dRoom");
      if (a) a.href = dressingUrl(ch, sexOf());
    };
    const mount = async () => {
      if (!hostEl) return;
      // Same rule as the dressing room: the sheet may be gone by the time the model
      // finishes loading, and mounting into a detached host leaves the router holding a
      // viewer nobody can see.
      if (!hostEl.isConnected) return;
      hostEl.innerHTML = `<p class="muted">Loading model…</p>`;
      try {
        const mod = await import("./modelviewer.js");
        // Only the slots that change how a character LOOKS; a ring is not one of them.
        const ids = VISUAL_SLOTS.map((k) => ch.slots?.[k]?.itemId).filter(Boolean);
        const found = ids.length ? await query(qDressItemsIn(ids.length), ids).catch(() => []) : [];
        // Which hand a weapon ends up in follows from the SLOT it is worn in, and a
        // one-hander says nothing about that by itself, so keep the loadout's own slot
        // alongside each row (see chargear.js HAND_BY_SLOT).
        const byEntry = new Map(found.map((r) => [r.entry, r]));
        const rows = VISUAL_SLOTS.map((k) => {
          const r = byEntry.get(ch.slots?.[k]?.itemId);
          return r ? { ...r, slot: HELD_SLOT[k] } : null;
        }).filter(Boolean);
        if (!hostEl.isConnected) return;
        hostEl.innerHTML = "";
        await mod.mountCharacterViewer(hostEl, {
          race: raceIdOf(ch.race), sex: sexOf(), items: rows,
        });
        mounted = true;
      } catch (e) {
        hostEl.innerHTML = `<p class="muted">3D preview unavailable — ${esc(e.message)}.</p>`;
      }
    };
    btn?.addEventListener("click", async () => {
      const open = wrap.classList.toggle("open");
      btn.textContent = open ? "Hide 3D" : "Show in 3D";
      try { localStorage.setItem("tw_char3d", open ? "1" : "0"); } catch { /* private mode */ }
      if (open && !mounted) await mount();
      else if (!open) { try { window.__mvDestroy?.(); } catch { /* gone */ } mounted = false; }
    });
    app.querySelector("#char3dSex")?.addEventListener("change", async (e) => {
      try { localStorage.setItem("tw_char3d_sex", e.target.value); } catch { /* private mode */ }
      syncRoomLink();
      if (wrap.classList.contains("open")) await mount();
    });
    syncRoomLink();
    if (wrap?.classList.contains("open")) mount();
  }

  const reload = () => showCharacter(shared ? ch : id, navigate);
  // gear layout toggle (icons grid <-> detailed list), remembered across characters
  app.querySelectorAll("[data-gv]").forEach((b) => { b.onclick = () => { try { localStorage.setItem("tw_gearview", b.dataset.gv); } catch { /* private mode */ } reload(); }; });
  // inline rename (no prompt())
  app.querySelector("#charRename")?.addEventListener("click", () => {
    const h1 = app.querySelector(".char-title");
    h1.innerHTML = `<input type="text" class="rename-input" value="${esc(ch.name)}"> <button type="button" class="btn-sm rename-save">✓ Save</button>`;
    const input = h1.querySelector(".rename-input"); input.focus(); input.select();
    const doRename = () => { const v = input.value.trim(); if (v) ch.name = v; save(); reload(); };
    input.onkeydown = (e) => { if (e.key === "Enter") doRename(); else if (e.key === "Escape") reload(); };
    h1.querySelector(".rename-save").onclick = doRename;
  });
  // share: encode the loadout into a self-contained ?loadout= link (no localStorage)
  app.querySelector("#charShare")?.addEventListener("click", () => {
    const url = `${location.origin}${location.pathname}?loadout=${encodeLoadout(ch)}`;
    const msg = app.querySelector("#charMsg");
    Promise.resolve(navigator.clipboard?.writeText(url)).then(() => { if (msg) { msg.textContent = "Share link copied!"; setTimeout(() => { msg.textContent = ""; }, 2500); } }).catch(() => { if (msg) msg.textContent = "Copy failed"; });
  });
  // save a shared loadout into this browser's characters
  app.querySelector("#charSave")?.addEventListener("click", () => {
    const copy = { ...ch, id: newId() }; delete copy._shared; delete copy.ruleset;
    upsert(copy); navigate(`?character=${copy.id}`);
  });
  // two-click delete (no confirm())
  {
    const delBtn = app.querySelector("#charDelete"); let armed = false, t = 0;
    if (delBtn) delBtn.onclick = () => {
      if (!armed) { armed = true; delBtn.textContent = "Click again to delete"; delBtn.classList.add("armed"); t = setTimeout(() => { armed = false; delBtn.textContent = "Delete"; delBtn.classList.remove("armed"); }, 3000); }
      else { clearTimeout(t); remove(id); navigate("?characters"); }
    };
  }
  // upgrade finder: rank obtainable same-slot items by the chosen spec's gear score,
  // limited to items equippable by (my level + look-ahead)
  const specSel = app.querySelector("#charSpec");
  const classSel = app.querySelector("#charClass");
  const raceSel = app.querySelector("#charRace");
  const slotBtn = app.querySelector("#charSlotBtn");
  const slotPanel = app.querySelector('[data-multi="charSlot"] .multi-panel');
  const slotCbs = () => [...app.querySelectorAll(".charSlotCb")];
  const weaponSel = app.querySelector("#charWeapon");
  const lvlIn = app.querySelector("#charLevel");
  const aheadIn = app.querySelector("#charAhead");
  const topNIn = app.querySelector("#charTopN");
  const downIn = app.querySelector("#charDowngrades");
  const customBox = app.querySelector("#charCustom");
  const specWeights = app.querySelector("#charSpecWeights");
  const upList = app.querySelector("#charUpList");
  const upMsg = app.querySelector("#charUpMsg");
  const note = app.querySelector(".up-note");
  const clamp = (v, lo, hi, dflt) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : dflt; };
  const runUpgrades = async () => {
    const specId = specSel.value;
    const level = clamp(lvlIn.value, 1, MAX_LEVEL, MAX_LEVEL);
    const lookAhead = clamp(aheadIn.value, 0, 20, 3);
    const topN = clamp(topNIn.value, 1, 30, 5);
    const includeDowngrades = downIn.checked;
    const slots = slotCbs().filter((cb) => cb.checked).map((cb) => cb.value);
    if (slotBtn) slotBtn.textContent = `${slotFilterLabel(new Set(slots))} ▾`;
    const weaponPref = weaponSel.value;
    lvlIn.value = level; aheadIn.value = lookAhead; topNIn.value = topN;
    if (specId === "custom") ch.customWeights = readCustom(customBox);
    ch.spec = specId; ch.level = level; ch.lookAhead = lookAhead; ch.topN = topN; ch.showDowngrades = includeDowngrades; ch.slotFilter = slots.join(","); ch.weaponPref = weaponPref;
    ch.race = raceSel.value ? Number(raceSel.value) : null;
    ch.cls = classSel.value ? Number(classSel.value) : null; save();
    note.textContent = `Ranks obtainable items you could equip by level ${level + lookAhead} (your level + look-ahead).`;
    // show the active preset's weights (transparency) + a Customize shortcut
    specWeights.innerHTML = specWeightsHtml(specId);
    const custBtn = specWeights.querySelector("#charCustomize");
    if (custBtn) custBtn.onclick = () => {
      ch.customWeights = { ...(resolveWeights(specId) || {}) };
      specSel.value = "custom"; customBox.hidden = false;
      customBox.innerHTML = customEditor(ch.customWeights);
      runUpgrades();
    };
    upMsg.textContent = "Scoring…"; upList.innerHTML = "";
    // equipped inventory type + random-suffix bonus per slot
    const eqInv = {}, eqBonus = {};
    for (const s of SLOTS) { const it = itemMap.get(ch.slots?.[s.k]?.itemId); if (it) eqInv[s.k] = it.inv; const bo = slotBonus(s.k); if (bo) eqBonus[s.k] = bo; }
    try {
      const list = await computeUpgrades(ch, specId, { level, lookAhead, slots, topN, eqInv, eqBonus, includeDowngrades, weaponPref });
      await attachSources(list);
      upList.innerHTML = upgradesHtml(list, itemMap);
      upMsg.textContent = list.length ? `${list.reduce((n, b) => n + b.ups.length, 0)} across ${list.length} slots` : "none found";
    } catch (e) { upMsg.textContent = "Failed: " + (e && e.message || e); }
  };
  app.querySelector("#charFindUp").onclick = runUpgrades;
  specSel.onchange = () => { customBox.hidden = specSel.value !== "custom"; runUpgrades(); };
  classSel.onchange = runUpgrades;
  raceSel.onchange = runUpgrades;
  // slot multi-select: button toggles the panel, each checkbox re-scores, an outside
  // click closes it (kept open while ticking several slots).
  if (slotBtn) slotBtn.onclick = (e) => { e.stopPropagation(); slotPanel.classList.toggle("open"); };
  slotCbs().forEach((cb) => { cb.onchange = runUpgrades; });
  document.addEventListener("click", (e) => { if (slotPanel && (!e.target.closest('[data-multi="charSlot"]') || e.target.matches(".multi"))) slotPanel.classList.remove("open"); });
  weaponSel.onchange = runUpgrades;
  lvlIn.onchange = runUpgrades;
  aheadIn.onchange = runUpgrades;
  topNIn.onchange = runUpgrades;
  downIn.onchange = runUpgrades;
  // custom weight editor: edit a row -> re-score; +stat adds a blank row; ✕ removes
  customBox.addEventListener("change", (e) => { if (e.target.matches(".cw-stat, .cw-val")) runUpgrades(); });
  customBox.addEventListener("click", (e) => {
    if (e.target.closest("#cwAdd")) { customBox.querySelector(".cw-rows").insertAdjacentHTML("beforeend", weightRowHtml("", "")); }
    else if (e.target.matches(".cw-rm")) { e.target.closest(".cw-row").remove(); runUpgrades(); }
  });
  if (ch.spec) runUpgrades(); // remembered settings -> auto-run
  app.querySelector("#charExport").onclick = () => exportChar(ch, app.querySelector("#charMsg"));
  // inline slot editor (no browser prompt() -- some browsers suppress those):
  // ✎ swaps the item cell for a numeric input + save/cancel.
  const saveSlot = (k, v) => {
    const iid = Number(String(v).trim());
    ch.slots = ch.slots || {};
    if (iid) ch.slots[k] = { itemId: iid, obtained: true }; else delete ch.slots[k];
    save(); reload();
  };
  const closePop = () => app.querySelector(".slot-pop")?.remove();
  app.querySelectorAll(".slot-set").forEach((b) => { b.onclick = () => {
    const k = b.dataset.slot;
    const tile = b.closest(".gear-tile, .det-slot");
    closePop();
    const pop = document.createElement("div");
    pop.className = "slot-pop";
    pop.innerHTML = `<div class="slot-edit-row">
        <input type="text" class="slot-search" placeholder="Search ${esc(SLOTS.find((s) => s.k === k)?.label || "item")}…" autocomplete="off">
        <button type="button" class="slot-cancel" title="Cancel">✕</button></div>
      <div class="slot-results" hidden></div>`;
    tile.appendChild(pop);
    const input = pop.querySelector(".slot-search");
    const results = pop.querySelector(".slot-results");
    input.focus();
    const invCsv = SLOT_INV[k].join(",");
    let timer = 0, token = 0;
    const doSearch = async () => {
      const term = input.value.trim();
      const fts = ftsQuery(term);
      if (term.length < 2 || !fts) { results.hidden = true; results.innerHTML = ""; return; }
      const idNum = /^\d+$/.test(term) ? Number(term) : -1; // paste an item id -> direct match
      const my = ++token;
      let rows;
      try { rows = await query(qItemSearchInv(invCsv), [fts, trigramQuery(term), `${term}%`, idNum]); }
      catch { return; }
      if (my !== token) return; // a newer keystroke superseded this
      results.hidden = false;
      results.innerHTML = rows.length
        ? rows.map((r) => `<button type="button" class="slot-result" data-id="${r.entry}">${iconImg(r.icon)}<span class="sr-name" style="color:${qualityColor(r.quality)}">${esc(r.name)}</span><span class="muted sr-ilvl">${r.item_level ? `iLvl ${r.item_level}` : ""}</span></button>`).join("")
        : `<div class="sr-empty muted">No matching items</div>`;
    };
    input.oninput = () => { clearTimeout(timer); timer = setTimeout(doSearch, 180); };
    input.onkeydown = (e) => { if (e.key === "Escape") closePop(); };
    results.onclick = (e) => { const rb = e.target.closest(".slot-result"); if (rb) saveSlot(k, rb.dataset.id); };
    pop.querySelector(".slot-cancel").onclick = closePop;
  }; });
  app.querySelectorAll(".slot-clr").forEach((b) => { b.onclick = () => { if (ch.slots) delete ch.slots[b.dataset.slot]; save(); reload(); }; });
}

// ---- a character of Blizzard's armory (?armory=eu/first-last) ----
// The two sides of the Skyborne are races of their own in the game, past what our race bits
// hold (raceMask in scripts/build-forever-source.mjs).
const ARMORY_RACE = { 95: 9, 96: 10 };
export async function showArmory(text, navigate) {
  const app = document.getElementById("app"), at = location.search;
  const fail = (why) => { app.innerHTML = `<div class="chars"><h1>Character not found</h1><p>${esc(why)}</p><p><a class="nav" href="?characters">← All characters</a></p></div>`; };
  const ref = armoryRef(text);
  if (!ARMORY_BASE) return fail("The Armory lookup is not available here.");
  if (!ref) return fail("This link names no character.");
  app.innerHTML = `<div class="loading">Asking Blizzard's Armory…</div>`;
  let got;
  try { got = await fetchArmory(ARMORY_BASE, ref); }
  catch (e) { if (location.search === at) fail(e.message); return; }
  if (location.search !== at) return; // the visitor went elsewhere meanwhile
  const race = RACES.find((r) => r.id === (ARMORY_RACE[got.raceId] || got.raceId))?.bit;
  return showCharacter({ ...normalize({ ...got, race: race || got.race }), id: "shared", _shared: true, armory: ref, ruleset: got.ruleset }, navigate);
}

// ---- shareable loadout links (?loadout=<b64url>) ----
// Encode the loadout (name/race/class/level/slots) into a compact URL param so a
// build is shareable without localStorage. race/class kept as internal bits.
function b64urlEncode(str) { return btoa(unescape(encodeURIComponent(str))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
function b64urlDecode(s) { return decodeURIComponent(escape(atob(s.replace(/-/g, "+").replace(/_/g, "/")))); }
function encodeLoadout(ch) {
  const p = { n: ch.name, r: ch.race || undefined, c: ch.cls || undefined, l: ch.level || undefined, s: ch.slots || {} };
  return b64urlEncode(JSON.stringify(p));
}
export function showSharedLoadout(encoded, navigate) {
  let ch;
  try {
    const p = JSON.parse(b64urlDecode(encoded));
    ch = { id: "shared", _shared: true, name: String(p.n || "Shared build").slice(0, 60), race: p.r || null, cls: p.c || null, level: p.l || null, slots: p.s || {} };
  } catch {
    document.getElementById("app").innerHTML = `<div class="chars"><h1>Invalid share link</h1><p><a class="nav" href="?characters">← All characters</a></p></div>`;
    return;
  }
  return showCharacter(ch, navigate);
}
