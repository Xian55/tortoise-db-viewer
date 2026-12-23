// Playable races (?race=<id>), classes (?class=<id>) and all of them side by side (?races).
// The tables behind them are derived by the build, see scripts/lib/races.mjs.
import { query, queryOne, caps } from "./db.js";
import * as Q from "./queries.js";
import { esc, iconImg, tabs, npcLink, itemLink, itemSetLink, questLink, spellLink, factionLink, zoneLink, subzoneLink, factionCol, teamName, teamBadge, teamLabel, resolveSpellText, cooldown } from "./render.js";
import { many, entityPage, copyBtn, tabLink } from "./entity.js";
import { rewardCols, withRewards } from "./questcols.js";
import { RACES, CLASS_MASK, POWER_TYPE, questTeam, raceRestrictions, classRestrictions, originTag } from "./constants.js";
import { ASSETS_BASE, OWN_ITEM_MODELS } from "./config.js";
import { regTable, mountTables, wireTabs, resolveNpcLocations, lvlRange } from "./main.js";

const app = () => document.getElementById("app");
const CLASSES = CLASS_MASK.map(([bit, name]) => ({ id: Math.log2(bit) + 1, bit, name, slug: name.toLowerCase() }));
const classBy = new Map(CLASSES.map((c) => [c.id, c])), raceBy = new Map(RACES.map((r) => [r.id, r]));
const classesIn = (mask) => CLASSES.filter((c) => mask & c.bit);
const STATS = [["str", "Str"], ["agi", "Agi"], ["sta", "Sta"], ["inte", "Int"], ["spi", "Spi"]];
const RESOURCE = { 1: 1, 4: 3 }; // class -> POWER_TYPE: rage, energy, everyone else mana
const PASSIVE = 0x40;            // spell attribute

// ---- icons and links ----
const classIcon = (c, cls = "") => `<img class="cls-i ${cls}" src="${ASSETS_BASE}icons/class/${c.slug}.webp" alt="">`;
// Our portraits are cut from the Turtle client, which has no Draenei and no Skyborne.
const raceIcon = (r, cls = "", sex = "m") => (r.name === "Draenei" ? iconImg(`race_draenei_${sex === "m" ? "male" : "female"}`, `rc-i ${cls}`)
  : /Skyborne/.test(r.name) ? iconImg("inv_elemental_primal_air", `rc-i ${cls}`)
  : `<img class="rc-i ${cls}" src="${ASSETS_BASE}icons/race/${r.id}-${sex}.webp" alt="">`);
const link = (kind, e, html, cls = "") => `<a class="nav ${cls}" href="?${kind}=${e.id}" title="${e.name}">${html}</a>`;
const raceLink = (r) => link("race", r, `${raceIcon(r, "sm")} ${r.name}`, "ilink");
const classLink = (c) => link("class", c, `${classIcon(c)} ${c.name}`, "ilink");

// The Classes / Races rows of a quest or an item set, linked once the dataset has the pages.
const gate = (names, kind, list) => names?.map((n) => { const e = list.find((x) => x.name === n); return e ? `<a class="nav" href="?${kind}=${e.id}">${n}</a>` : teamName(n === "Alliance" ? 1 : 2); }).join(", ");
export async function gateLinks({ classes, races }) {
  const c = classRestrictions(classes), r = raceRestrictions(races);
  return (await caps()).races ? { classes: gate(c, "class", CLASSES), races: gate(r, "race", RACES) } : { classes: c?.join(", "), races: r?.join(", ") };
}

// ---- shared pieces ----
const NEW = '<span class="st st-new">New</span>';
const TW = originTag(1);
const STATE = { new: NEW, changed: '<span class="st st-chg">Changed</span>', same: '<span class="st">Same as 1.12</span>', removed: '<span class="st st-gone">Removed</span>' };
const icons = (list, isNew) => `<span class="clsrow">${list.map((e) => `<span${isNew(e) ? ' class="isnew" title="Not in 1.12"' : ""}>${link(e.slug ? "class" : "race", e, e.slug ? classIcon(e) : raceIcon(e, "sm"))}</span>`).join("")}</span>`;
const group = (rows, key) => { const m = new Map(); for (const r of rows) (m.get(key(r)) || m.set(key(r), []).get(key(r))).push(r); return [...m.values()]; };

// The strip to step through every race or class. Each side fills its half.
const strip = (kind, id) => {
  const cells = (list) => `<div class="fac-r">${list.map((e) => link(kind, e, `${kind === "race" ? raceIcon(e) : classIcon(e)}<span>${e.name}</span>`, e.id === id ? "on" : "")).join("")}</div>`;
  const side = (t) => `<div class="fac f${t}"><b>${teamLabel(t)}</b>${cells(RACES.filter((r) => r.team === t))}</div>`;
  return kind === "race" ? `<nav class="strip" aria-label="Races">${side(1)}${side(2)}</nav>` : `<nav class="strip one" aria-label="Classes"><div class="fac">${cells(CLASSES)}</div></nav>`;
};
const offsets = (r) => (r.id === 1 ? '<span class="muted">The baseline for every other race</span>'
  : STATS.filter(([k]) => r[k]).map(([k, n]) => `<span class="off ${r[k] > 0 ? "up" : "dn"}">${r[k] > 0 ? "+" : "−"}${Math.abs(r[k])} ${n}</span>`).join(" "));

// One entry per racial NAME: some come in a version per class, each a line of its own.
const racialsOf = (rows, race, playable) => group(rows.filter((s) => s.race === race && (s.kind === "racial" || s.kind === "removed"))
  .map((s) => (s.was_name ? { ...s, name: s.was_name, entry: null, icon: null } : s)).filter((s) => s.name), (s) => s.name).map((v) => {
  const s = v.find((x) => x.state === "changed") || v[0];
  const texts = group(v, (x) => resolveSpellText(x.description, x)).map((g) => [resolveSpellText(g[0].description, g[0]), g.reduce((m, x) => m | x.allowed, 0)]);
  const missing = playable & ~v.reduce((m, x) => m | x.allowed, 0);
  return { ...s, texts, missing, active: !(s.attr & PASSIVE), gone: s.kind === "removed" };
}).sort((a, b) => a.gone - b.gone || b.active - a.active || a.name.localeCompare(b.name));
const racialRow = (s, short) => {
  const was = s.old && !short ? `<div class="rcl-o"><b>1.12</b> ${esc(s.old)}</div>` : "";
  const text = s.texts.length === 1 ? esc(s.texts[0][0]) : s.texts.map(([t, mask]) => `<span class="var">${classesIn(mask).map((c) => classIcon(c, "xs")).join("")} ${esc(t)}</span>`).join("");
  const skips = classesIn(s.missing), cd = cooldown(Math.max(s.cooldown_ms || 0, s.cat_cooldown_ms || 0));
  return `<div class="rcl${s.gone ? " gone" : ""}">${iconImg(s.icon, "rcl-i")}<div class="rcl-b">
    <div class="rcl-h">${s.entry ? spellLink(s.entry, s.name) : esc(s.name)}${s.gone || short ? "" : ` <span class="muted">${s.active ? "Active" : "Passive"}${cd ? `, ${cd}` : ""}</span>`}${short && s.state === "same" ? "" : STATE[s.gone ? "removed" : s.state] || ""}</div>
    ${s.gone ? "" : `<div class="rcl-t">${text}${skips.length && !short ? ` <span class="muted">Not for: ${skips.map((c) => c.name).join(", ")}.</span>` : ""}</div>`}${was}</div></div>`;
};
const statCols = STATS.map(([k, n]) => ({ label: n, num: true, group: false, hideEmpty: true, cell: (r) => r[k] ?? "", value: (r) => r[k] || 0 }));
const statNote = (level) => `<p class="muted">Base stats at level ${level}, before gear and talents.</p>`;

// Ranks fold into one row: first level it is learned at, number of ranks.
const from = (s) => s.learned || s.spell_level || 1;
const byName = (rows) => group(rows, (s) => `${s.allowed || s.tree}/${s.name}`).map((v) => ({ ...v[0], all: v, ranks: v.length, from: Math.min(...v.map(from)), talent: v.some((s) => s.src === "talent"), text: resolveSpellText(v[0].description, v[0]) }))
  .sort((a, b) => a.from - b.from || a.name.localeCompare(b.name));
// Grouped by name a spell opens up again: a row per rank, linked to that rank.
const ranksOf = (s) => s.all.map((r) => ({ ...r, first: s, ranks: s.ranks, from: from(r), text: resolveSpellText(r.description, r) }));
const spellCols = (extra) => [
  { label: "Spell", cls: "spell-name", cell: (s) => spellLink(s.entry, s.name, s.icon), value: (s) => s.name, members: ranksOf,
    group: ({ first: s }) => `${spellLink(s.entry, s.name, s.icon)} <span class="muted">${many(s.ranks, "rank")}</span>` },
  ...extra,
  { label: "From level", num: true, cls: "muted", cell: (s) => s.from, value: (s) => s.from },
  { label: "Ranks", num: true, cls: "muted", cell: (s) => (!s.first ? s.ranks : s.rank || s.ranks > 1 ? spellLink(s.entry, s.rank || s.name) : ""), value: (s) => (s.first ? s.first.all.findIndex((r) => r.entry === s.entry) + 1 : s.ranks) },
  { label: "Effect", cls: "spell-effect", cell: (s) => esc(s.text) },
];
const itemCols = [
  { label: "Item", cell: (i) => itemLink(i.entry, i.name, i.quality, i.icon), value: (i) => i.name },
  { label: "iLvl", num: true, cls: "muted", cell: (i) => i.item_level || "", value: (i) => i.item_level || 0 },
  { label: "Req", num: true, cls: "muted", cell: (i) => i.required_level || "", value: (i) => i.required_level || 0 },
];
const locationCol = (loc, id) => ({ label: "Location", cls: "muted", hideEmpty: true, cell: (r) => loc.get(id(r))?.html || "", value: (r) => loc.get(id(r))?.text || "" });
const questCols = (loc, side) => [
  { label: "Quest", cell: (q) => questLink(q.entry, q.title), value: (q) => q.title },
  ...(side ? [factionCol(side)] : []),
  { label: "Level", num: true, cls: "muted", cell: (q) => (q.level > 0 ? q.level : ""), value: (q) => q.level || 0 },
  { label: "Req Lvl", num: true, cls: "muted", cell: (q) => q.minlevel || "", value: (q) => q.minlevel || 0 },
  { label: "Quest Giver", cls: "muted", cell: (q) => (q.giver_id ? npcLink(q.giver_id, q.giver) : ""), value: (q) => q.giver || "" },
  locationCol(loc, (q) => q.giver_id),
  ...rewardCols,
];
const PAGE = { pageSize: 50 };

// Every page starts with the same two answers: what exists, and does this dataset have it.
async function open(what) {
  app().innerHTML = '<div class="loading">Loading…</div>';
  if (!(await caps()).races) { app().innerHTML = `<div class="home"><h1>${what}</h1><p>This dataset was built before race and class pages existed. They appear with its next update.</p></div>`; return null; }
  const [rows, combos] = await Promise.all([query(Q.Q_RACES), query(Q.Q_RACE_CLASSES)]);
  const info = new Map(rows.map((r) => [r.id, r]));
  const can = (r, c) => combos.find((x) => x.race === r && x.class === c);
  return { info, combos, can, level: rows[0]?.level, isNew: (r, c) => !!can(r, c)?.is_new || !!info.get(r)?.custom };
}
const missing = (kind) => { app().innerHTML = `<div class="home"><p>There is no such ${kind}. <a class="nav" href="?races">See all races and classes</a>.</p></div>`; };

export async function showRace(id) {
  const race = raceBy.get(id), d = await open(race?.name || "Races");
  if (!d) return;
  const row = d.info.get(id);
  if (!race || !row) return missing("race");
  document.title = `${race.name} - Race - Tortoise-WoW DB`;
  const [spells, quests, mounts, items, home] = await Promise.all([query(Q.Q_RACE_SPELLS, [id]), withRewards(query(Q.Q_RACE_QUESTS, [race.bit])),
    query(Q.Q_RACE_MOUNTS, [id]), query(Q.Q_RACE_ITEMS, [race.bit]), queryOne(Q.Q_RACE_HOME, [race.home])]);
  const loc = await resolveNpcLocations(quests.map((q) => q.giver_id));
  const mine = CLASSES.filter((c) => d.can(id, c.id)), playable = mine.reduce((m, c) => m | c.bit, 0);
  const languages = spells.filter((s) => s.kind === "language" && !(playable & ~s.allowed)).map((s) => s.name.replace(/^Language |\s*\(NYI\)$/g, ""));
  const classes = regTable([
    { label: "Class", cls: "spell-name", cell: (r) => classLink(classBy.get(r.class)) + (r.is_new ? ` ${NEW}` : ""), value: (r) => classBy.get(r.class).name },
    ...statCols], d.combos.filter((r) => r.race === id && classBy.has(r.class)));
  app().innerHTML = strip("race", id) + entityPage({
    cls: "race-page", title: race.name, icon: `<span class="duo">${raceIcon(race)}${raceIcon(race, "", "f")}</span>`, sub: `Playable race${row.custom ? ` ${TW}` : ""}`,
    facts: [
      ["Faction", teamName(race.team)],
      ["Race ID", id + copyBtn(id, "race ID")],
      ["Reputation", home && factionLink(home.id, race.home)],
      ["Starts in", [row.sub_name && subzoneLink(row.sub, row.sub_name), row.zone_name && zoneLink(row.zone, row.zone_name)].filter(Boolean).join(", ")],
      ["Languages", languages.join(", ")],
      ["Classes", icons(mine, (c) => !row.custom && d.isNew(id, c.id))],
      ["Vs. Human", offsets(row)],
      ["Preview", OWN_ITEM_MODELS && `<a class="nav" href="?dressing&race=${id}">Dress one up ›</a>`],
    ],
    beside: `<section class="panel"><h2>${race.name} racials</h2>${racialsOf(spells, id, playable).map((s) => racialRow(s)).join("")}</section>`,
    below: tabs([
      { id: "classes", label: "Classes", ...classes, html: classes.html + (row.str == null ? "" : statNote(d.level)) },
      { id: "spells", label: "Unique spells", ...regTable(spellCols([{ label: "Class", cls: "spell-name", cell: (s) => classLink(classesIn(s.allowed)[0]), value: (s) => classesIn(s.allowed)[0].name }]), byName(spells.filter((s) => s.kind === "class"))) },
      { id: "quests", label: "Quests", ...regTable(questCols(loc), quests, PAGE) },
      { id: "mounts", label: "Mounts", ...regTable(itemCols, mounts) },
      { id: "items", label: "Items", ...regTable(itemCols, items, PAGE) },
    ]),
  });
  mountTables();
  wireTabs();
}

const LEARNED = { trainer: "Trainer", start: "Start", quest: "Quest", talent: "Talent", book: "Book" };

export async function showClass(id) {
  const cls = classBy.get(id), d = await open(cls?.name || "Classes");
  if (!d) return;
  const mine = cls ? RACES.filter((r) => d.can(r.id, id)).sort((a, b) => a.team - b.team || a.id - b.id) : [];
  if (!mine.length) return missing("class");
  document.title = `${cls.name} - Class - Tortoise-WoW DB`;
  const [spells, trainers, sets, items, quests] = await Promise.all([query(Q.Q_CLASS_SPELLS, [id]), query(Q.Q_CLASS_TRAINERS, [id]),
    query(Q.Q_CLASS_SETS, [cls.bit]), query(Q.Q_CLASS_ITEMS, [cls.bit]), withRewards(query(Q.Q_CLASS_QUESTS, [cls.bit]))]);
  const [trainerLoc, questLoc] = await Promise.all([resolveNpcLocations(trainers.map((t) => t.entry)), resolveNpcLocations(quests.map((q) => q.giver_id))]);
  const played = mine.reduce((m, r) => m | r.bit, 0), base = d.can(mine[0].id, id);
  // Only the races that can play the class count: no race gate still means one side for a Paladin.
  const side = (q) => questTeam((q.reqraces || played) & played || q.reqraces);
  const list = byName(spells), trees = group(list, (s) => s.tree).sort((a, b) => b.length - a.length);
  const races = regTable([
    { label: "Race", cell: (r) => raceLink(r) + (d.isNew(r.id, id) ? ` ${NEW}` : ""), value: (r) => r.name }, factionCol(), ...statCols], mine.map((r) => ({ ...r, ...d.can(r.id, id) })));
  app().innerHTML = strip("class", id) + entityPage({
    cls: "class-page", title: cls.name, icon: classIcon(cls, "hero"), sub: "Class",
    facts: [
      ["Resource", POWER_TYPE[RESOURCE[id] || 0]],
      ["Class ID", id + copyBtn(id, "class ID")],
      ["Races", icons(mine, (r) => d.isNew(r.id, id))],
      [`At level ${d.level}`, base.hp && `${base.hp.toLocaleString()} health${base.mana ? `, ${base.mana.toLocaleString()} mana` : ""}, before gear`],
      ["Quests", quests.length && tabLink("quests", quests.length)],
      ["Trainers", trainers.length && tabLink("trainers", trainers.length)],
      ["Pets", id === 3 && '<a class="nav" href="?pets">Hunter pets ›</a>'],
      ["Talents", `<a class="nav" href="?talents=${cls.slug}">Talent calculator ›</a>`],
    ],
    beside: `<section class="panel"><h2>${cls.name} spells by tree</h2><div class="trees">${trees.map((t) => `<div><h3>${esc(t[0].tree)}</h3>${t.map((s) =>
      `<a class="ilink spell sp" href="?spell=${s.entry}">${iconImg(s.icon, "sp-i")}<span>${esc(s.name)}${s.talent ? ' <em>Talent</em>' : ""}</span><i title="Learned at level ${s.from}">${s.from}</i></a>`).join("")}</div>`).join("")}</div></section>`,
    below: tabs([
      { id: "spells", label: "Spells", ...regTable(spellCols([{ label: "Tree", cls: "muted", cell: (s) => esc(s.tree) }, { label: "Learned from", cls: "muted", cell: (s) => LEARNED[s.src] }]), list, { pageSize: 100, group: "Tree", sort: "From level" }) },
      { id: "races", label: "Races", ...races, html: races.html + statNote(d.level) },
      { id: "trainers", label: "Trainers", ...regTable([
        { label: "Trainer", cell: (t) => npcLink(t.entry, t.name), value: (t) => t.name },
        { label: "Title", cls: "muted", cell: (t) => esc(t.subname || "") },
        factionCol(),
        { label: "Level", num: true, cls: "muted", cell: lvlRange, value: (t) => t.level_max || t.level_min || 0 },
        locationCol(trainerLoc, (t) => t.entry)], trainers, PAGE) },
      { id: "sets", label: "Item sets", ...regTable([
        { label: "Set", cell: itemSetLink, value: (s) => s.name },
        { label: "Pieces", num: true, cls: "muted", cell: (s) => s.pieces, value: (s) => s.pieces },
        { label: "iLvl", num: true, cls: "muted", cell: (s) => (s.ilvl_min === s.ilvl_max ? s.ilvl_max : `${s.ilvl_min}-${s.ilvl_max}`), value: (s) => s.ilvl_max },
        { label: "Req", num: true, cls: "muted", cell: (s) => s.reqlvl || "", value: (s) => s.reqlvl || 0 }], sets, PAGE) },
      { id: "items", label: "Items", ...regTable(itemCols, items, PAGE) },
      { id: "quests", label: "Quests", ...regTable(questCols(questLoc, side), quests, PAGE) },
    ]),
  });
  mountTables();
  wireTabs();
}

export async function showRaces() {
  document.title = "Races and classes - Tortoise-WoW DB";
  const d = await open("Races and classes");
  if (!d) return;
  const spells = await query(Q.Q_RACE_SPELLS, [0]);
  const cell = (r, c) => (!d.can(r.id, c.id) ? "<td><i>–</i></td>" : d.isNew(r.id, c.id) ? '<td class="nw">New</td>' : "<td>✓</td>");
  const side = (t) => `<tr class="grp"><td colspan="${CLASSES.length + 1}">${teamName(t)}</td></tr>${RACES.filter((r) => r.team === t && d.info.has(r.id)).map((r) => `<tr><td>${raceLink(r)}${d.info.get(r.id).custom ? ` ${TW}` : ""}</td>${CLASSES.map((c) => cell(r, c)).join("")}</tr>`).join("")}`;
  const playable = (r) => CLASSES.reduce((m, c) => m | (d.can(r.id, c.id) ? c.bit : 0), 0);
  const listed = [1, 2].flatMap((t) => RACES.filter((r) => r.team === t && d.info.has(r.id)));
  app().innerHTML = `<div class="races-page"><h1>Races and classes</h1>
    ${d.combos.some((x) => x.is_new) ? '<p class="muted">"New" marks a combination that 1.12 did not have.</p>' : ""}
    <div class="tscroll"><table class="rgrid"><thead><tr><th>Race</th>${CLASSES.map((c) => `<th>${link("class", c, `${classIcon(c, "big")}<span>${c.name}</span>`)}</th>`).join("")}</tr></thead><tbody>${side(1)}${side(2)}</tbody></table></div>
    <h2>Every racial, side by side</h2>
    <div class="allr">${listed.map((r) => `<section class="panel"><h2>${raceLink(r)} ${teamBadge(r.team)}<span class="offs">${r.id === 1 ? "" : offsets(d.info.get(r.id))}</span></h2>${racialsOf(spells, r.id, playable(r)).map((s) => racialRow(s, true)).join("")}</section>`).join("")}</div></div>`;
}
