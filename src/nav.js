// Top-bar mega-menu: a data-driven, wowhead-style flyout. The tree below maps to
// the existing browse filters (?browse=...&class=&subclass=&slot=&type=&prof=&cont=).
// buildNavHtml() renders nested <ul>s; CSS opens them on hover (desktop) and
// wireNav() toggles them on tap (mobile). Leaf <a class="nav"> links ride the
// global SPA-nav handler in main.js.
import { CREATURE_TYPE, PROFESSION, CONTINENT, CLASS_MASK, RACES, SPELL_SCHOOL, SPELL_CATEGORIES, ITEM_SUBCLASS, ITEM_KIND } from "./constants.js";
import { esc } from "./render.js";
import { OWN_ITEM_MODELS, CORE, EXPANSION, RETAIL } from "./config.js";

const item = (qs) => `?browse=items&${qs}`;

// Weapons grouped by hand (the group link multi-selects its subclasses; each leaf
// is one subclass). WEAPON_SUBCLASS collapses 1H/2H labels, so name leaves here.
const WEAPONS = {
  label: "Weapons", href: item("class=2"),
  children: [
    { label: "One-Handed", href: item("class=2&subclass=0,4,7,13,15"), children: [
      { label: "One-Handed Axes", href: item("class=2&subclass=0") },
      { label: "One-Handed Maces", href: item("class=2&subclass=4") },
      { label: "One-Handed Swords", href: item("class=2&subclass=7") },
      { label: "Daggers", href: item("class=2&subclass=15") },
      { label: "Fist Weapons", href: item("class=2&subclass=13") },
      { label: "Miscellaneous", href: item("class=2&subclass=14") },
    ] },
    { label: "Two-Handed", href: item("class=2&subclass=1,5,8,6,10"), children: [
      { label: "Two-Handed Axes", href: item("class=2&subclass=1") },
      { label: "Two-Handed Maces", href: item("class=2&subclass=5") },
      { label: "Two-Handed Swords", href: item("class=2&subclass=8") },
      { label: "Polearms", href: item("class=2&subclass=6") },
      { label: "Staves", href: item("class=2&subclass=10") },
    ] },
    { label: "Ranged", href: item("class=2&subclass=2,3,18,16,19"), children: [
      { label: "Bows", href: item("class=2&subclass=2") },
      { label: "Crossbows", href: item("class=2&subclass=18") },
      { label: "Guns", href: item("class=2&subclass=3") },
      { label: "Thrown", href: item("class=2&subclass=16") },
      { label: "Wands", href: item("class=2&subclass=19") },
    ] },
    { label: "Fishing Poles", href: item("class=2&subclass=20") },
  ],
};

const ARMOR_SLOTS = [
  ["Head", 1], ["Neck", 2], ["Shoulder", 3], ["Shirt", 4], ["Chest", 5], ["Waist", 6],
  ["Legs", 7], ["Feet", 8], ["Wrist", 9], ["Hands", 10], ["Finger", 11], ["Trinket", 12],
  ["Back", 16], ["Tabard", 19], ["Held In Off-hand", 23], ["Relic", 28],
];
const ARMOR = {
  label: "Armor", href: item("class=4"),
  children: [
    { label: "Cloth", href: item("class=4&subclass=1") },
    { label: "Leather", href: item("class=4&subclass=2") },
    { label: "Mail", href: item("class=4&subclass=3") },
    { label: "Plate", href: item("class=4&subclass=4") },
    { label: "Shields", href: item("class=4&subclass=6") },
    { label: "Librams", href: item("class=4&subclass=7") },
    { label: "Idols", href: item("class=4&subclass=8") },
    { label: "Totems", href: item("class=4&subclass=9") },
    { label: "Miscellaneous", href: item("class=4&subclass=0") },
    { label: "By Slot", children: ARMOR_SLOTS.map(([l, s]) => ({ label: l, href: item(`class=4&slot=${s}`) })) },
  ],
};

// The other classes split by their subclass, or by the kind the build works out for them.
// Only parts this dataset has items of: toys, cosmetics and two of the bags are Turtle's.
const TURTLE = CORE === "turtle", TBC = EXPANSION === "tbc";
const bySubclass = (label, cls, ids) => ({ label, href: item(`class=${cls}`),
  children: ids.map((id) => ({ label: ITEM_SUBCLASS[cls][id], href: item(`class=${cls}&subclass=${id}`) })) });
const byKind = (label, cls, kinds) => ({ label, href: item(`class=${cls}`),
  children: kinds.filter(Boolean).map((k) => ({ label: ITEM_KIND[k], href: item(`class=${cls}&kind=${k}`) })) });

const ITEMS = {
  label: "Items", href: "?browse=items",
  children: [
    WEAPONS, ARMOR,
    bySubclass("Containers", 1, [0, 1, 2, 3, ...(TURTLE ? [4, 6, 7, 8, 9] : TBC ? [4, 5, 6, 7] : [])]),
    byKind("Consumables", 0, ["potion", "elixir", "flask", "food", "bandage", "restore", "scroll", "poison", "enhancement",
      "firework", TURTLE && "cosmetic", TURTLE && "book", "openable", "other"]),
    byKind("Trade Goods", 7, ["cloth", "leather", "metal", !TBC && "gem", "herb", "meat", TBC && "elemental", "enchanting",
      (TURTLE || TBC) && "jewel", "parts", "explosives", "devices", !TBC && "enhancement", "supplies", "other"]),
    ...(TBC ? [bySubclass("Gems", 3, [0, 1, 2, 3, 4, 5, 6, 7, 8])] : []),
    bySubclass("Projectiles", 6, [2, 3]),
    bySubclass("Quivers", 11, [2, 3]),
    bySubclass("Recipes", 9, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, ...(TURTLE || TBC ? [10] : [])]),
    { label: "Quest", href: item("class=12") },
    { label: "Keys", href: item("class=13") },
    { label: "Mounts", href: item("mount=1") },
    byKind("Miscellaneous", 15, ["pet", "mount", TURTLE && "toy", TURTLE && "cosmetic", TBC && "holiday", "openable",
      "queststart", "turnin", "material", TBC && "reagent", "readable", "junk", "other"]),
    { label: "Item Sets", href: "?browse=itemsets" },
  ],
};

const NPCS = {
  label: "NPCs", href: "?browse=npcs",
  children: [
    { label: "Hunter Pets", href: "?pets" },
    ...Object.entries(CREATURE_TYPE)
      .filter(([id]) => +id !== 10) // drop "Not specified"
      .map(([id, name]) => ({ label: name, href: `?browse=npcs&type=${id}` })),
  ],
};

// Craftable professions (gathering skills 356/182/393 have no recipe route; Mining 186
// keeps its smelting recipes) -> the leveling-planner submenu.
const CRAFTABLE_PROFS = PROFESSION.filter(([id]) => ![356, 182, 393].includes(id));
const CRAFTING = {
  label: "Crafting", href: "?browse=crafting",
  children: [
    { label: "Leveling Planner", href: "?profplan=164",
      children: CRAFTABLE_PROFS.map(([id, name]) => ({ label: name, href: `?profplan=${id}` })) },
    ...PROFESSION.map(([id, name]) => ({ label: name, href: `?browse=crafting&prof=${id}` })),
  ],
};

const SPELLS = {
  label: "Spells", href: "?browse=spells",
  children: [
    { label: "By Class", children: CLASS_MASK.map(([bit, name]) => ({ label: name, href: `?browse=spells&cls=${bit}` })) },
    { label: "By Category", children: SPELL_CATEGORIES.map((c) => ({ label: c, href: `?browse=spells&cat=${encodeURIComponent(c)}` })) },
    { label: "By School", children: Object.entries(SPELL_SCHOOL).map(([id, name]) => ({ label: name, href: `?browse=spells&school=${id}` })) },
  ],
};

const ZONES = {
  label: "Zones", href: "?browse=zones",
  children: [
    ...Object.entries(CONTINENT).map(([id, name]) => ({ label: name, href: `?browse=zones&cont=${id}` })),
    { label: "Subzones", href: "?browse=subzones" },
    { label: "World Map", href: "?worldmap" },
    { label: "Dungeons & Raids", href: "?dungeons" },
    ...(RETAIL ? [] : [{ label: "Flight Paths", href: "?flights" }]),
  ],
};

// Guides gather the two "how to level" tools: the hand-authored zone routes (?guides)
// and the profession leveling planner (?profplan=, also reachable from Crafting).
const GUIDES = {
  label: "Guides", href: RETAIL ? "?profplan=164" : "?guides",
  children: [
    ...(RETAIL ? [] : [{ label: "Leveling Guides", href: "?guides" }]),
    { label: "Profession Leveling", href: "?profplan=164",
      children: CRAFTABLE_PROFS.map(([id, name]) => ({ label: name, href: `?profplan=${id}` })) },
  ],
};

// Audio is its own top-level category rather than a "More" leaf: it is three distinct
// browses (every sound, the spoken lines, the music) and burying them made the voice
// lines effectively undiscoverable -- which is exactly how the first version shipped.
const SOUNDS = {
  label: "Sounds", href: "?sounds",
  children: [
    { label: "All Sounds", href: "?sounds" },
    { label: "Voice Lines", href: "?voicelines" },
    { label: "Music", href: "?sounds=music/" },
    { label: "Ambience", href: "?sounds=ambience/" },
    { label: "Creature Sounds", href: "?sounds=creature/" },
    { label: "Voice Acting", href: "?sounds=interface/va/" },
  ],
};

// The talent calculator sits in here: a menu entry of its own next to this one no longer
// fits the line, and cuts off the dataset switch first.
const CLASSES = {
  label: "Classes", href: "?races",
  children: [
    { label: "Races & Classes", href: "?races" },
    { label: "Talent Calculator", href: "?talents" },
    ...CLASS_MASK.map(([bit, name]) => ({ label: name, href: `?class=${Math.log2(bit) + 1}` })),
  ],
};

// Alliance first, then Horde, like the row on the race pages.
const RACE_MENU = {
  label: "Races", href: "?races",
  children: [
    { label: "Races & Classes", href: "?races" },
    ...[1, 2].flatMap((team) => RACES.filter((r) => r.team === team)).map((r) => ({ label: r.name, href: `?race=${r.id}` })),
  ],
};

// Utilities grouped under "More" so the menubar fits one line (no wrap).
const MORE = {
  label: "More",
  children: [
    GUIDES,
    { label: "Characters", href: "?characters" },
    // The models are Turtle-client extractions and a display id is not a shared
    // namespace, so on any other dataset the room can only refuse -- a menu entry that
    // always errors is worse than none.
    ...(OWN_ITEM_MODELS ? [{ label: "Dressing Room", href: "?dressing" }] : []),
    { label: "Gear-score presets", href: "?weights" },
    { label: "Objects", href: "?browse=objects" },
    { label: "Icons", href: "?icons" },
    { label: "Random", href: "?random" },
  ],
};

export const MENU = [
  ITEMS,
  NPCS,
  { label: "Quests", href: "?browse=quests" },
  CLASSES,
  RACE_MENU,
  SPELLS,
  CRAFTING,
  { label: "Factions", href: "?browse=factions" },
  ZONES,
  ...(RETAIL ? [] : [SOUNDS]),
  MORE,
];

function renderLi(node) {
  const hasSub = node.children && node.children.length;
  const label = node.href
    ? `<a class="nav" href="${esc(node.href)}">${esc(node.label)}</a>`
    : `<span class="nav navlabel">${esc(node.label)}</span>`;
  // has-sub items get an explicit expand toggle (mobile only, hidden on desktop) so
  // the label itself stays a real link -- tap the text to navigate, the +/− to expand.
  const exp = hasSub ? `<button type="button" class="nav-exp" aria-label="Expand ${esc(node.label)}" tabindex="-1"></button>` : "";
  const sub = hasSub ? `<ul class="submenu">${node.children.map(renderLi).join("")}</ul>` : "";
  return `<li class="${hasSub ? "has-sub" : ""}">${label}${exp}${sub}</li>`;
}

export function buildNavHtml() {
  return `<ul class="menubar">${MENU.map(renderLi).join("")}</ul>`;
}

// Mobile (≤1024px, the hamburger breakpoint): the +/− toggle (or a label with no
// destination of its own) expands a submenu; a real link -- leaf OR a parent that
// has an href, like "One-Handed" -- navigates via the global SPA handler. Desktop
// uses CSS :hover flyouts, so this is a no-op there.
export function wireNav(topnav) {
  topnav.addEventListener("click", (e) => {
    if (!window.matchMedia("(max-width: 1100px)").matches) return;
    const exp = e.target.closest(".nav-exp");
    if (exp) { e.preventDefault(); e.stopPropagation(); exp.closest("li").classList.toggle("open"); return; }
    // a parent with no link of its own (a plain label, e.g. "More" / "By Class") toggles
    const lbl = e.target.closest(".navlabel");
    if (lbl && lbl.parentElement.classList.contains("has-sub")) {
      e.preventDefault(); e.stopPropagation();
      lbl.parentElement.classList.toggle("open");
    }
    // otherwise it's a real link -> fall through so main.js navigates (and closes the nav)
  });
}

// Collapse every expanded mobile submenu (called when the hamburger closes).
export function closeNav(topnav) {
  topnav.querySelectorAll(".has-sub.open").forEach((li) => li.classList.remove("open"));
}
