// Playable races and classes, for ?race= / ?class= / ?races. All of it is derived from what the
// server gives a new character (playercreateinfo*, player_*levelstats) and from the skill
// lines, so it holds on every dataset and follows a patch without a change here.
//
//   race_class    who can play what, base stats at the level cap. is_new = not in 1.12
//   races         start area and what separates the race from a Human at level 1
//   race_spell    kind 'racial' | 'language' | 'class' (a class spell only this race gets)
//                 | 'removed' (a 1.12 racial that is gone; was_name when no spell bears its
//                 name any more). state: new / changed / same
//   race_mount    the race's own mounts
//   class_spell   what a class can learn, src = trainer / start / quest / talent / book
//   class_trainer who teaches it
import { resolveSpellText, cooldown } from "../../src/render.js";
import { RACE_ALLIANCE_ALL, RACE_HORDE_ALL } from "../../src/constants.js";

const bit = (id) => 1 << (id - 1);
const PASSIVE = 0x40; // spell attribute

export function deriveRaces(db, { rows, home, lines, talents, vanilla }) {
  db.exec(`CREATE TABLE races (id INTEGER PRIMARY KEY, map INTEGER, zone INTEGER, sub INTEGER, level INTEGER,
    str INTEGER, agi INTEGER, sta INTEGER, inte INTEGER, spi INTEGER, custom INTEGER NOT NULL DEFAULT 0)`);
  db.exec(`CREATE TABLE race_class (race INTEGER, class INTEGER, str INTEGER, agi INTEGER, sta INTEGER, inte INTEGER,
    spi INTEGER, hp INTEGER, mana INTEGER, is_new INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (race, class)) WITHOUT ROWID`);
  db.exec(`CREATE TABLE race_spell (race INTEGER, spell INTEGER, kind TEXT, class_mask INTEGER, state TEXT, old TEXT, was_name TEXT,
    PRIMARY KEY (race, spell, kind)) WITHOUT ROWID`);
  db.exec(`CREATE TABLE race_mount (race INTEGER, item INTEGER, PRIMARY KEY (race, item)) WITHOUT ROWID`);
  db.exec(`CREATE TABLE class_spell (class INTEGER, spell INTEGER, tree TEXT, src TEXT, level INTEGER, PRIMARY KEY (class, spell)) WITHOUT ROWID`);
  db.exec(`CREATE TABLE class_trainer (class INTEGER, npc INTEGER, PRIMARY KEY (class, npc)) WITHOUT ROWID`);

  const spells = new Map(db.prepare(`SELECT entry, name, rank, icon, description, s1, s2, s3, d1, d2, d3, effects, duration_ms,
    MAX(COALESCE(cooldown_ms, 0), COALESCE(cat_cooldown_ms, 0)) cd, category, class_mask, skill, spell_level, attr, hidden, teaches FROM spells`).all().map((s) => [s.entry, s]));
  const combos = rows("playercreateinfo"), known = rows("playercreateinfo_spell");
  const playedBy = new Map(); // class -> race mask
  for (const c of combos) playedBy.set(c.class, (playedBy.get(c.class) || 0) | bit(c.race));

  db.exec("BEGIN");

  // ---- who can play what, and with which stats ----
  const stats = new Map(rows("player_levelstats").map((r) => [`${r.race}/${r.class}/${r.level}`, r]));
  const pools = new Map(rows("player_classlevelstats").map((r) => [`${r.class}/${r.level}`, r]));
  const cap = Math.max(0, ...rows("player_levelstats").map((r) => r.level));
  const insClass = db.prepare(`INSERT OR IGNORE INTO race_class VALUES (?,?,?,?,?,?,?,?,?,?)`);
  for (const { race, class: c } of combos) {
    const s = stats.get(`${race}/${c}/${cap}`) || {}, p = pools.get(`${c}/${cap}`) || {};
    insClass.run(race, c, s.str ?? null, s.agi ?? null, s.sta ?? null, s.inte ?? null, s.spi ?? null, p.basehp ?? null, p.basemana ?? null,
      vanilla?.classes[race] && !vanilla.classes[race].includes(c) ? 1 : 0);
  }
  const insRace = db.prepare(`INSERT INTO races VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
  for (const race of new Set(combos.map((c) => c.race))) {
    const shared = combos.find((c) => c.race === race && stats.has(`1/${c.class}/1`) && stats.has(`${race}/${c.class}/1`));
    const mine = shared && stats.get(`${race}/${shared.class}/1`), human = shared && stats.get(`1/${shared.class}/1`);
    const h = home.get(race) || {};
    insRace.run(race, h.map ?? null, h.zone ?? null, h.sub ?? null, cap,
      ...["str", "agi", "sta", "inte", "spi"].map((k) => (shared ? mine[k] - human[k] : null)), vanilla && !vanilla.classes[race] ? 1 : 0);
  }

  // ---- racials and languages: what a new character of the race knows ----
  const has = new Map(); // "race/spell" -> class mask
  for (const k of known) has.set(`${k.race}/${k.spell}`, (has.get(`${k.race}/${k.spell}`) || 0) | bit(k.class));
  const insSpell = db.prepare(`INSERT OR IGNORE INTO race_spell VALUES (?,?,?,?,?,?,?)`);
  const put = (race, spell, kind, mask, state = null, old = null, name = null) => insSpell.run(race, spell, kind, mask, state, old, name);
  const text = (s) => resolveSpellText(s.description, s);
  const kept = new Map(); // race -> names of its racials
  for (const [key, mask] of has) {
    const [race, id] = key.split("/").map(Number), s = spells.get(id);
    if (!s || s.hidden) continue;
    if (s.category === "Languages") { put(race, id, "language", mask); continue; }
    if (s.category !== "Racial Traits" && !/^Racial/.test(s.rank || "")) continue;
    if (!text(s)) continue; // the hidden half of a racial that has a described one
    (kept.get(race) || kept.set(race, new Set()).get(race)).add(s.name);
    const known = vanilla?.racials[race];
    let before = known?.filter((o) => o.name === s.name);
    // The same spell under another name (Forever's Ruthless was Sword Specialization).
    const renamed = !before?.length && known?.find((o) => o.id === id);
    if (renamed) { kept.get(race).add(renamed.name); before = [{ ...renamed, text: `${renamed.name}: ${renamed.text}` }]; }
    const same = before?.find((o) => o.text === text(s) && o.cd === s.cd);
    const old = before?.find((o) => o.id === id) || before?.[0]; // some come in a version per class
    put(race, id, "racial", mask, !before ? null : !old ? "new" : same ? "same" : "changed",
      old && !same ? (old.text === text(s) ? cooldown(old.cd) : old.text) : null);
  }
  for (const [race, list] of Object.entries(vanilla?.racials || {})) {
    for (const o of list) if (!kept.get(+race)?.has(o.name)) put(+race, o.id, "removed", 0, null, o.text, spells.get(o.id)?.name === o.name ? null : o.name);
  }

  // ---- class spells only some races get: another race of the same side that can play the
  // class goes without (so not a Mage's portals, which the whole side has) ----
  const single = (mask) => (mask > 0 && (mask & (mask - 1)) === 0 ? 32 - Math.clz32(mask) : 0);
  for (const a of rows("skill_line_ability")) {
    const c = single(a.class_mask), s = spells.get(a.spell_id);
    if (!c || !a.race_mask || !s || s.hidden || s.category !== "Class Skills") continue;
    for (const [race] of kept) {
      if (!(a.race_mask & bit(race) & playedBy.get(c))) continue;
      const side = bit(race) & RACE_ALLIANCE_ALL ? RACE_ALLIANCE_ALL : RACE_HORDE_ALL;
      if (playedBy.get(c) & side & ~a.race_mask) put(race, a.spell_id, "class", a.class_mask);
    }
  }

  // ---- mounts: the server's own list per race, plus any mount only this race can use ----
  const insMount = db.prepare(`INSERT OR IGNORE INTO race_mount SELECT ?1, entry FROM items WHERE entry = ?2 AND hidden = 0
    AND entry IN (SELECT item FROM item_mount)`);
  for (const m of rows("player_factionchange_mounts")) insMount.run(m.RaceId, m.ItemEntry);
  for (const i of db.prepare(`SELECT i.entry, i.allowable_race mask FROM items i JOIN item_mount m ON m.item = i.entry`).all()) {
    if (single(i.mask)) insMount.run(single(i.mask), i.entry);
  }

  // ---- what a class can learn. A talent's ability carries no class in the data, but its
  // skill line does, through the other spells in it. Pets' own lines are not the player's. ----
  const petLine = (s) => /^(Pet\b|Beast Training)/.test(lines[s.skill]?.name || "");
  const votes = new Map(), size = new Map(); // skill -> Map(class -> spells), skill -> spells
  for (const s of spells.values()) {
    const c = single(s.class_mask);
    size.set(s.skill, (size.get(s.skill) || 0) + 1);
    if (!c || s.category !== "Class Skills" || petLine(s)) continue;
    const m = votes.get(s.skill) || votes.set(s.skill, new Map()).get(s.skill);
    m.set(c, (m.get(c) || 0) + 1);
  }
  // A line everybody uses (a later client's Mounts) holds a few spells of one class too: 1% of
  // it, where a class's own line has 30% and up.
  const owner = new Map([...votes].map(([skill, m]) => [skill, ...[...m].sort((a, b) => b[1] - a[1])[0]])
    .filter(([skill, , n]) => n >= size.get(skill) / 5).map(([skill, c]) => [skill, c]));
  const insLearn = db.prepare(`INSERT OR IGNORE INTO class_spell VALUES (?,?,?,?,?)`);
  const learn = (id, src, from = 1) => {
    const s = spells.get(id), c = s && !s.hidden && s.category === "Class Skills"
      && (owner.get(s.skill) || (src !== "book" && !petLine(s) && single(s.class_mask))); // a Paladin's warhorse sits among the Mounts
    if (c && playedBy.has(c)) insLearn.run(c, id, lines[s.skill].name, src, Math.max(s.spell_level || 1, from));
  };
  const active = (id) => spells.has(id) && !(spells.get(id).attr & PASSIVE);
  for (const k of known) if (active(k.spell)) learn(k.spell, "start");
  for (const t of db.prepare(`SELECT DISTINCT spell FROM spell_trainer`).all()) learn(t.spell, "trainer");
  for (const q of db.prepare(`SELECT DISTINCT rewspell FROM quests WHERE rewspell > 0 AND hidden = 0`).all()) learn(spells.get(q.rewspell)?.teaches || q.rewspell, "quest");
  for (const c of Object.values(talents?.classes || {})) for (const tab of c.tabs) for (const t of tab.talents) if (active(t.ranks[0])) learn(t.ranks[0], "talent", 10 + 5 * t.row); // 5 points a row, the first at 10
  for (const b of db.prepare(`SELECT DISTINCT spell FROM spell_taught_item`).all()) learn(b.spell, "book");

  // ---- who teaches it: a titled trainer standing in the world that the server calls this
  // class's (type 0), or its pet trainer (type 3). Without the trainer flag it is a leftover:
  // warlocks' "Demon Trainers" only sell, and are filed under hunters ----
  const placed = new Set(db.prepare(`SELECT DISTINCT id FROM spawns`).all().map((r) => r.id));
  const teaches = new Set(db.prepare(`SELECT DISTINCT t.npc || '/' || c.class k FROM spell_trainer t JOIN class_spell c ON c.spell = t.spell`).all().map((r) => r.k));
  const shown = new Set(db.prepare(`SELECT entry FROM creatures WHERE hidden = 0 AND npc_flags & 16 AND subname <> ''`).all().map((r) => r.entry));
  const insTrainer = db.prepare(`INSERT OR IGNORE INTO class_trainer VALUES (?,?)`);
  for (const n of rows("creature_template")) {
    if (!playedBy.has(n.trainer_class) || !placed.has(n.entry) || !shown.has(n.entry)) continue;
    if (n.trainer_type === 3 || (!n.trainer_type && teaches.has(`${n.entry}/${n.trainer_class}`))) insTrainer.run(n.trainer_class, n.entry);
  }
  db.exec("COMMIT");

  return Object.fromEntries(["races", "race_class", "race_spell", "race_mount", "class_spell", "class_trainer"]
    .map((t) => [t, db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n]));
}
