// Asset origins + multi-CDN failover.
//
// The heavy DB is normally served from Cloudflare R2 (VITE_DATA_BASE). Some networks
// block or throttle R2, and the GitHub Pages artifact does NOT carry the DB
// (deploy.yml trims it), so a single-origin setup leaves those users with a dead
// site. We therefore give the DB several independent delivery routes and pick a
// reachable one at boot:
//
//   version.json source (DATA_BASE):  R2  ->  raw.githubusercontent (Fastly)  ->  Pages
//   DB bytes (tried in order):        R2 (.sqlite, brotli via header)
//                                       ->  jsDelivr (@<tag>/data/tortoise.sqlite.br)
//                                       ->  raw.githubusercontent (@<tag>, .br)
//
// jsDelivr/raw serve a raw *brotli* copy (no Content-Encoding, ~15 MB — under
// jsDelivr's 20 MB file limit); db-worker.js decodes it client-side with brotli-wasm
// (lazy-loaded only on this fallback path), so any dumb static host works as a
// mirror. jsDelivr can't be a version.json source (its URL is pinned by the version
// we're trying to discover), so it's a DB/atlas route only. Both read the CI-pushed
// `cdn`/`cdn-dev` orphan branch: version.json discovery uses branch HEAD (CORS-open),
// the DB/atlas use an immutable per-version tag (`cdn-v<version>`) so mirror bytes
// always match the discovered version.
//
// Two datasets: "main" (/) and "dev" (/dev/, server 1181dev) — DATA_BASE + the
// mirror branch/tag are dataset-aware. Maps/minimap stay on ASSETS_BASE (R2/Pages),
// are not mirrored, and degrade to blank if R2 is unreachable (documented).

// NODE-SAFE MODULE SCOPE. This is a browser module, but src/constants.js imports
// EXPANSION from here and constants.js is in turn imported by the BUILD scripts
// (scripts/lib/itempeers.mjs, scripts/build-api.mjs) which run under plain Bun/Node --
// no `location`, no Vite `import.meta.env`. Touching either unguarded up here crashes
// `bun scripts/build-db.mjs` outright, so keep this block defensive.
const ENV = import.meta.env ?? {};
const BASE = ENV.BASE_URL ?? "/"; // e.g. "/tortoise-db-viewer/"
const LOC = typeof location !== "undefined" ? location : { pathname: "", search: "" };
const relPath = LOC.pathname.startsWith(BASE) ? LOC.pathname.slice(BASE.length) : "";
const qs = new URLSearchParams(LOC.search);

// Dataset registry. The site serves several DB copies chosen by URL path. Today:
// "main" (vanilla/tortoise, at /) and "dev" (Turtle 1181dev branch, at /dev/). The
// scheme generalizes to a /{expansion}/{core} matrix (e.g. vanilla/cmangos) — add an
// entry and resolution + OPFS keying + R2 prefix + CDN mirrors all follow. Fields:
//   id    OPFS-safe key (no slash) + UI id; keep "main"/"dev" (main.js/db-worker key on them)
//   path  URL segment under BASE that selects this dataset ("" = the root/default)
//   sub   R2 prefix + CDN slug suffix: data-base `data<sub>/`, branch `cdn<sub>`, tag `cdn<sub>-v`
//   data  optional per-dataset R2 base env (MUST be a literal import.meta.env.* — Vite only
//         static-replaces literal refs, not dynamic lookups); falls back to the `sub` convention
// A new matrix row needs a build target + R2 populate + deploy wiring before it's live (see
// notes/plan-content-origin-and-variants.md). main/dev reproduce the previous exact config.
//   label  text on the top-bar pill; title = its tooltip
//   expansion  game version ("vanilla" | "tbc" | "forever"). Mirrors build-db's EXPANSION env and
//         selects the version-dependent enum tables in constants.js (race bits, max
//         profession skill). NOT derivable from `path` -- keep the two in step.
//   core  which server/client the data came from ("turtle" | "cmangos" | "retail"). Distinct from
//         `expansion`: vanilla/cmangos is 1.12 content but NOT Turtle, and only Turtle
//         datasets may use our own creature renders (see OWN_MODEL_THUMBS below).
export const DATASETS = [
  { id: "main", path: "",    sub: "",     data: import.meta.env.VITE_DATA_BASE,
    label: "Main", title: "Turtle WoW (1.12)", expansion: "vanilla", core: "turtle" },
  { id: "dev",  path: "dev", sub: "-dev", data: import.meta.env.VITE_DATA_BASE_DEV,
    label: "Dev", title: "Turtle WoW 1.18.1 dev branch", expansion: "vanilla", core: "turtle" },
  { id: "vanilla-cmangos", path: "vanilla/cmangos", sub: "-vanilla-cmangos",
    data: import.meta.env.VITE_DATA_BASE_VANILLA_CMANGOS,
    label: "cMaNGOS", title: "Vanilla 1.12 (cMaNGOS)", expansion: "vanilla", core: "cmangos" },
  { id: "tbc-cmangos", path: "tbc/cmangos", sub: "-tbc-cmangos",
    data: import.meta.env.VITE_DATA_BASE_TBC_CMANGOS,
    label: "TBC", title: "The Burning Crusade 2.4.3 (cMaNGOS)", expansion: "tbc", core: "cmangos" },
  { id: "forever", path: "forever", sub: "-forever", data: import.meta.env.VITE_DATA_BASE_FOREVER,
    label: "♾️", title: "World of Warcraft: Forever", expansion: "forever", core: "retail" },
];

// Active dataset: ?db=<id> local-dev override, else the longest URL-path match (so "dev"
// beats "" and "vanilla/cmangos" beats "dev"), else main (empty-path fallback).
const forcedDb = qs.get("db");
const matchesPath = (p) => p !== "" && (relPath === p || relPath.startsWith(p + "/"));
const DS =
  (forcedDb && DATASETS.find((d) => d.id === forcedDb)) ||
  DATASETS.filter((d) => matchesPath(d.path)).sort((a, b) => b.path.length - a.path.length)[0] ||
  DATASETS[0];
export const DATASET = DS.id;
// Forever is a live game read from its client: no server scripts, no sounds extracted, and the
// hand-written guides and flight routes are Turtle's.
export const RETAIL = DS.core === "retail";
// Game version of the active dataset. Drives the handful of 1.12-vs-TBC enum
// differences in constants.js -- see EXPANSION there. In the browser it comes from the
// resolved dataset; under the build scripts there is no URL to resolve, so honour the
// same EXPANSION env build-db.mjs uses (keeps a Node-side consumer of constants.js on
// the right enum tables).
export const EXPANSION =
  (typeof location === "undefined" ? globalThis.process?.env?.EXPANSION : null)
  || DS.expansion || "vanilla";
// ...and the same for the core: build-db.mjs says SQL_SOURCE=cmangos for the cmangos datasets.
export const CORE = (typeof location === "undefined" && globalThis.process?.env?.SQL_SOURCE) || DS.core || "turtle";

// ---- creature thumbnails ------------------------------------------------------
// Wowhead serves per-expansion webthumb sets and a display_id resolves to a DIFFERENT
// model in each. The TBC ids simply 404 on the `classic` branch (e.g. 19454, Volatile
// Mutation), which is why every TBC-only NPC showed a broken portrait.
export const WEBTHUMB_BRANCH = EXPANSION === "tbc" ? "tbc" : "classic";

// Our own rendered thumbs (public/model-thumbs, R2) were rendered FROM THE TURTLE CLIENT,
// so they are only meaningful on a Turtle dataset. display_ids are not a shared
// namespace: 1,007 TBC display_ids collide with a Turtle-custom render, so serving them
// on TBC would show a confidently wrong creature (display 21015 = Turtle's "Keeper
// Blackforge" but TBC's "Garek") -- worse than the missing thumbnail that surfaced this.
export const OWN_MODEL_THUMBS = CORE === "turtle";

// The interactive 3D viewer runs on models we converted out of the TURTLE client, and an
// ITEM display_id is no more a shared namespace than a creature one -- serving these on a
// cmangos row would dress the model in confidently wrong gear. Gated the same way, for
// the same reason. (The DB half is gated separately by caps().appearance, since a Turtle
// DB built before this feature has no item_appearance table either.)
export const OWN_ITEM_MODELS = CORE === "turtle";

const IS_DEV = DATASET === "dev";

const REPO = import.meta.env.VITE_GH_REPO || "Xian55/tortoise-db-viewer";
// Public JSON API origin (scripts/build-api.mjs → R2). Rotatable via VITE_API_BASE.
export const API_BASE = import.meta.env.VITE_API_BASE || "https://api.tortoiseclothing.org";
// Link-unfurl origin: the Share button hands out <OG_BASE>/<prefix>/<id>, which the
// workers/og Worker renders with real og: meta and then redirects into this app. These
// used to be ~95k prerendered files inside the Pages artifact; Pages syncs file-by-file,
// so that alone took 15-20 min and kept timing the deploy out.
export const OG_BASE = (import.meta.env.VITE_OG_BASE || "https://og.tortoiseclothing.org").replace(/\/+$/, "");

// Character lookup in Blizzard's armory (workers/armory). Forever only, and off until the
// Worker is deployed and the address is set.
export const ARMORY_BASE = RETAIL ? (import.meta.env.VITE_ARMORY_BASE || "").replace(/\/+$/, "") : "";

// Both the unfurl Worker and the JSON API are generated from the MAIN dataset's DB
// (deploy.yml), and an entry id is not a shared namespace across datasets -- item 23425
// is Adamantite Ore on TBC and does not exist on Turtle at all. So off `main` those two
// links don't merely lack data, they answer about a different game: the API returns a
// Cloudflare 404 page (HTML, not JSON) and the unfurl falls back to a generic site card.
// Rather than hand out a wrong link, the Share button degrades to the plain in-app URL
// and the JSON button is not offered. Giving the other datasets real coverage means new
// per-dataset build targets + R2 prefixes + Worker routing -- see the parity-gap list in
// notes/plan-content-origin-and-variants.md.
export const HAS_OG_API = DATASET === "main";
const CDN_BRANCH = `cdn${DS.sub}`;                       // orphan branch CI force-pushes (cdn, cdn-dev)
const TAG = `cdn${DS.sub}-v`;                            // jsDelivr pin: `@${TAG}${version}`
const JSDELIVR = `https://cdn.jsdelivr.net/gh/${REPO}`;
const RAW_ROOT = `https://raw.githubusercontent.com/${REPO}`;
const RAW_BRANCH = `${RAW_ROOT}/${CDN_BRANCH}`;      // branch HEAD (version.json discovery)
const rawTag = (v) => `${RAW_ROOT}/${TAG}${v}`;       // immutable per-version tag (DB/atlas)

const R2_DATA = DS.data || `${BASE}data${DS.sub}/`;   // per-dataset R2 base, else path convention
const R2_ASSETS    = import.meta.env.VITE_ASSETS_BASE || BASE; // maps/minimap/class/poi/tt
// Only the MAIN dataset has a Pages mirror; every other dataset is R2-only (a Pages
// fallback there would silently serve main's DB). Non-main -> point "pages" at R2 too.
const PAGES_DATA   = DATASET === "main" ? `${BASE}data/` : R2_DATA;
const PAGES_ASSETS = BASE;

// version.json sources (small, non-circular) raced at boot to discover the version
// AND a reachable data origin. Order = preference when several respond together.
const DATA_ORIGINS = [
  { name: "r2", data: R2_DATA },
  { name: "raw", data: `${RAW_BRANCH}/data/` },
  { name: "pages", data: PAGES_DATA },
];

export let DATA_BASE   = R2_DATA;   // winner's version.json/changelog.json base (live binding)
// Maps/minimap/class icons/poi/tt live ONLY on R2 (deploy.yml trims maps+minimap
// from the Pages artifact), so this is R2-fixed. It must NOT follow the version.json
// race winner: a non-R2 origin winning the race (faster version.json) does not mean
// R2 is unreachable, and pointing maps at Pages there just 404s. If R2 is genuinely
// blocked, these assets degrade (no mirror — the icon atlas has its own chain).
export let ASSETS_BASE = R2_ASSETS;

// Zone parchments + minimap tiles are CLIENT-derived, so they differ per source: the
// vanilla client's art (cMaNGOS) isn't Turtle's (custom zones, edited terrain). Turtle
// main/dev share the base set; other datasets get a dataset-suffixed subtree
// (maps-vanilla-cmangos/, minimap-vanilla-cmangos/), synced by that dataset's deploy.
// MAP_SUB drives both the R2 path and the bundled transform-manifest filename.
// MAPS_BASE_MAIN is the unsuffixed Turtle set, used as a FALLBACK when a dataset lacks a
// given parchment: vanilla ships no dungeon interiors, so a cMaNGOS dungeon page reuses
// Turtle's interior map (+ Turtle bounds, merged into the zones table by build-db). This
// aligns for dungeons Turtle didn't re-lay; a Turtle-reworked interior (e.g. Molten Core)
// will drift -- acceptable vs no map, and deny-listable to map-less if needed.
export const MAP_SUB = (DATASET === "main" || DATASET === "dev") ? "" : DS.sub;
export const MAPS_BASE = `${R2_ASSETS}maps${MAP_SUB}/`;
// Forever has no tiles of its own; vanilla's are the world it was built on.
export const MINIMAP_SUB = DATASET === "forever" ? "-vanilla-cmangos" : MAP_SUB;
export const MINIMAP_BASE = `${R2_ASSETS}minimap${MINIMAP_SUB}/`;
export const MAPS_BASE_MAIN = `${R2_ASSETS}maps/`;
// The picture behind a zone's pins, and the one to try when it is missing. Forever's outdoor
// maps and battlegrounds are Wowhead's, taken from that client: same frame as ours, so the
// bounds fit. Its dungeons have no map in the client, which leaves Turtle's.
const WOWHEAD_MAP = (areaid) => `https://wow.zamimg.com/images/wow/classicplus/maps/enus/original/${areaid}.jpg`;
const OUTDOOR = (map) => map < 2 || map > 2900 || [30, 489, 529].includes(map);
export const zoneArt = ({ areaid, mapid }) => (DATASET !== "forever" ? { imgUrl: `${MAPS_BASE}${areaid}.webp`, imgFallback: `${MAPS_BASE_MAIN}${areaid}.webp` }
  : OUTDOOR(mapid) ? { imgUrl: WOWHEAD_MAP(areaid), imgFallback: `${R2_ASSETS}maps-vanilla-cmangos/${areaid}.webp` }
    : { imgUrl: `${MAPS_BASE_MAIN}${areaid}.webp` });
// Its new dungeons: Wowhead's picture alone, as nobody has published where in the world it lies.
export const dungeonPicture = (areaid) => (RETAIL && areaid ? WOWHEAD_MAP(areaid) : "");
// Locally-rendered creature model thumbnails (Turtle-custom models Wowhead lacks).
// Client-derived + branch-independent, so R2-fixed like maps (not dataset-suffixed).
export const MODEL_THUMBS_BASE = `${R2_ASSETS}model-thumbs/`;
// Converted 3D models + their textures for the interactive viewer (src/modelviewer.js).
// Turtle-derived and Turtle-gated (OWN_ITEM_MODELS), so R2-fixed like the thumbs above.
// Models always come from R2, even in dev -- they are 60 MB and every dataset shares
// them. The exception exists because a model FORMAT bump lands on disk before it lands on
// R2, and there is otherwise no way to look at the new files at all: in dev,
// `?models=local` serves them from public/model3d, which is exactly where the exporter
// writes. Dev only, so a stale local tree can never reach a visitor.
const LOCAL_MODELS = import.meta.env.DEV && qs.get("models") === "local";
export const MODELS_BASE = LOCAL_MODELS
  ? `${import.meta.env.BASE_URL}model3d/` : `${R2_ASSETS}model3d/`;
// Appended to every model3d url: the set is served with a seven-day max-age under names
// that never change, so without it a re-exported model stays stale in a CDN edge and in
// every visitor's browser. Defined by vite from the asset manifest; empty in a dev server
// or a checkout without one, where files come off disk anyway.
export const MODELS_V = typeof __MODEL3D_V__ === "string" && __MODEL3D_V__
  ? `?v=${__MODEL3D_V__}` : "";
// Extracted game audio (NPC voice/combat sounds, zone music+ambience). Dataset-suffixed
// like maps: a SoundEntries id is no more a shared namespace across games than a
// display_id is, and the TBC client's audio is a different set entirely.
export const SOUNDS_BASE = `${R2_ASSETS}sounds${MAP_SUB}/`;

let winner = "r2";                  // which DATA_ORIGIN answered
let probedMeta = null;              // version.json captured by the probe; reused by db.js getMeta
export function getProbedMeta() { return probedMeta; }

const STICKY_KEY = `assetOrigin:${DATASET}`;
const STICKY_TTL = 7 * 864e5; // 7d — a transient block self-recovers after this
function readSticky() { try { return JSON.parse(localStorage.getItem(STICKY_KEY)); } catch { return null; } }
function writeSticky(name) { try { localStorage.setItem(STICKY_KEY, JSON.stringify({ o: name, t: Date.now() })); } catch { /* private mode */ } }

function applyWinner(name) {
  winner = name;
  const o = DATA_ORIGINS.find((x) => x.name === name) || DATA_ORIGINS[0];
  DATA_BASE = o.data; // ASSETS_BASE stays R2 (maps/minimap are R2-only) — see above
}

// DB byte URLs, tried in order by the worker. The reachable origin (from the race)
// goes first; jsDelivr is pinned to the discovered version's tag.
export function getDbUrls(version) {
  const list = [
    { n: "r2", url: `${R2_DATA}tortoise.sqlite?v=${version}` },
    { n: "jsdelivr", url: `${JSDELIVR}@${TAG}${version}/data/tortoise.sqlite.br` },
    { n: "raw", url: `${rawTag(version)}/data/tortoise.sqlite.br` },
  ];
  list.sort((a, b) => (a.n === winner ? -1 : 0) - (b.n === winner ? -1 : 0));
  return list.map((x) => x.url);
}

// Icon-atlas URLs (json + matching webp), tried in order by loadIconAtlas.
export function getAtlasUrls(version) {
  const at = [
    { n: "r2", json: `${R2_ASSETS}icons/custom-atlas.json`, webp: `${R2_ASSETS}icons/custom-atlas.webp` },
    { n: "jsdelivr", json: `${JSDELIVR}@${TAG}${version}/icons/custom-atlas.json`, webp: `${JSDELIVR}@${TAG}${version}/icons/custom-atlas.webp` },
    { n: "raw", json: `${rawTag(version)}/icons/custom-atlas.json`, webp: `${rawTag(version)}/icons/custom-atlas.webp` },
    { n: "pages", json: `${PAGES_ASSETS}icons/custom-atlas.json`, webp: `${PAGES_ASSETS}icons/custom-atlas.webp` },
  ];
  at.sort((a, b) => (a.n === winner ? -1 : 0) - (b.n === winner ? -1 : 0));
  return at;
}

async function probe(url, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { cache: "no-store", signal: ctrl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

// Pick a reachable data origin once at boot: honour ?origin= / sticky, else race
// version.json across the candidates and remember the winner.
export async function resolveOrigins() {
  const forced = qs.get("origin");
  if (forced && DATA_ORIGINS.some((o) => o.name === forced)) { applyWinner(forced); return; }

  const s = readSticky();
  if (s?.o && Date.now() - s.t < STICKY_TTL && DATA_ORIGINS.some((o) => o.name === s.o)) {
    applyWinner(s.o);
    // verify the sticky origin quickly; if it's dead now, fall through to a fresh race
    try { probedMeta = await probe(`${DATA_BASE}version.json`, 4000); return; }
    catch { /* sticky origin down -> re-race below */ }
  }

  // Race: first origin whose version.json resolves wins. Promise.any rejects only if
  // ALL reject, so a single reachable origin is enough.
  try {
    const attempts = DATA_ORIGINS.map((o) =>
      probe(`${o.data}version.json`, 4000).then((meta) => ({ name: o.name, meta })));
    const { name, meta } = await Promise.any(attempts);
    applyWinner(name);
    probedMeta = meta;
    writeSticky(name);
  } catch {
    // everything unreachable -> leave the R2 default; the DB fetch will surface the error
    applyWinner("r2");
  }
}
