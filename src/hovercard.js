// Floating tooltip shown when hovering an item or quest link. Items reuse
// renderTooltip; quests get a compact card. Queried lazily, cached per key.
//
// A finger cannot hover, so on touch the same card comes up as a sheet at the foot of the
// screen ("peek"): tap a table row beside its links, or an item that is only an icon. A tap
// on a name still opens the page.
import { query, queryOne } from "./db.js";
import { renderTooltip, spellTooltip, modelThumbUrl, esc } from "./render.js";
import { Q_ITEM, Q_SPELL, Q_QUEST, Q_NPC_CARD, Q_ITEM_SET, Q_ITEMSET_MEMBERS, Q_ITEMSET_BONUSES } from "./queries.js";
import { QUEST_TYPE, CREATURE_TYPE, CREATURE_RANK, questZoneLabel } from "./constants.js";

const cache = new Map();              // `${kind}:${id}` -> rendered HTML (or null)
let card = null, currentKey = null, mx = 0, my = 0, raf = 0;

function ensureCard() {
  if (!card) {
    card = document.createElement("div");
    card.className = "hovercard";
    card.style.display = "none";
    document.body.appendChild(card);
  }
  return card;
}

function questCardHtml(q) {
  const bits = [];
  if (q.level > 0) bits.push(`Level ${q.level}`);
  const z = questZoneLabel(q.zone, q.zone_name);
  if (z) bits.push(esc(z));
  if (QUEST_TYPE[q.type]) bits.push(QUEST_TYPE[q.type]);
  const obj = q.objectives ? `<div class="tt-line">${esc(q.objectives)}</div>` : "";
  return `<div class="tooltip"><div class="tt-name" style="color:var(--gold)">${esc(q.title)}</div>` +
    `<div class="tt-line muted">${bits.join(" · ")}</div>${obj}</div>`;
}

function npcCardHtml(c) {
  const lvl = c.level_max && c.level_max !== c.level_min ? `${c.level_min}-${c.level_max}` : (c.level_min || "?");
  const bits = [`Level ${lvl}`];
  if (CREATURE_RANK[c.rank]) bits.push(CREATURE_RANK[c.rank]);
  if (CREATURE_TYPE[c.type] && c.type !== 10) bits.push(CREATURE_TYPE[c.type]); // 10 = "Not specified"
  const sub = c.subname ? `<div class="tt-line muted">&lt;${esc(c.subname)}&gt;</div>` : "";
  return `<div class="tooltip"><div class="tt-name">${esc(c.name)}</div>${sub}` +
    `<div class="tt-line muted">${bits.join(" · ")}</div></div>`;
}

async function getHtml(kind, id) {
  const key = `${kind}:${id}`;
  if (cache.has(key)) return cache.get(key);
  let html = null;
  if (kind === "item") {
    const it = await queryOne(Q_ITEM, [id]);
    if (it) {
      const spellMap = new Map();
      const sids = [1, 2, 3, 4, 5].map((i) => it[`spellid_${i}`]).filter(Boolean);
      await Promise.all(sids.map(async (sid) => { const sp = await queryOne(Q_SPELL, [sid]); if (sp) spellMap.set(sid, sp); }));
      let set = null;
      if (it.set_id) {
        const [s, members, bonuses] = await Promise.all([queryOne(Q_ITEM_SET, [it.set_id]), query(Q_ITEMSET_MEMBERS, [it.set_id]), query(Q_ITEMSET_BONUSES, [it.set_id])]);
        if (s) set = { id: s.id, name: s.name, members, bonuses, currentEntry: it.entry };
      }
      html = renderTooltip(it, { spellMap, set });
    }
  } else if (kind === "quest") {
    const q = await queryOne(Q_QUEST, [id]);
    if (q) html = questCardHtml(q);
  } else if (kind === "spell") {
    const sp = await queryOne(Q_SPELL, [id]);
    if (sp) html = spellTooltip(sp);
  } else if (kind === "npc") {
    const c = await queryOne(Q_NPC_CARD, [id]);
    if (c) html = npcCardHtml(c);
  } else if (kind === "model") {
    // No DB round-trip: the display_id is already on the page. Render the
    // Wowhead thumb; if it 404s (Turtle-custom / un-rendered), swap to a note.
    html = `<div class="tooltip model-card"><div class="model-id muted">Display ID ${id}</div>` +
      `<img class="model-thumb" src="${modelThumbUrl(id)}" alt="" ` +
      `onerror="this.replaceWith(Object.assign(document.createElement('div'),` +
      `{className:'model-id muted',textContent:'No 3D preview available'}))"></div>`;
  }
  cache.set(key, html);
  return html;
}

function position() {
  if (!card || card.style.display === "none") return;
  const pad = 16, w = card.offsetWidth, h = card.offsetHeight;
  let x = mx + pad, y = my + pad;
  if (x + w > window.innerWidth - 8) x = mx - w - pad;   // flip left of the cursor
  if (y + h > window.innerHeight - 8) y = my - h - pad;  // flip above the cursor
  // then clamp inside the viewport so a wide card near an edge never spills off
  x = Math.max(8, Math.min(x, window.innerWidth - w - 8));
  y = Math.max(8, Math.min(y, window.innerHeight - h - 8));
  card.style.left = `${x}px`;
  card.style.top = `${y}px`;
}

function hide() {
  currentKey = null;
  if (card) card.style.display = "none";
}

async function showFor(kind, id, extra) {
  if (!id) return;
  const key = `${kind}:${id}${extra ? "|" + extra : ""}`;
  if (key === currentKey) return;
  currentKey = key;
  let html = await getHtml(kind, id);
  // extra = per-slot enchant/suffix lines (character sheet); appended inside the
  // tooltip so an icon-only gear tile still shows what's on the item.
  if (html && extra) { const i = html.lastIndexOf("</div>"); if (i >= 0) html = html.slice(0, i) + extra + html.slice(i); }
  if (currentKey !== key) return;      // pointer moved away during the query
  if (!html) { hide(); return; }
  const c = ensureCard();
  c.innerHTML = html;
  c.style.display = "block";
  position();
}

const CARD_LINK = ["item", "quest", "spell", "npc"].map((k) => `a.ilink[href^="?${k}="]`).join();
const linkTarget = (a) => {
  const p = new URLSearchParams(a.getAttribute("href").slice(1));
  const kind = ["item", "quest", "spell", "npc"].find((k) => p.get(k));
  return [kind, Number(p.get(kind))];
};

let sheet = null, peekSeq = 0;
const closePeek = () => { peekSeq++; sheet?.remove(); sheet = null; };
async function peek(a, extra = "") {
  const seq = ++peekSeq;
  let html = await getHtml(...linkTarget(a));
  if (seq !== peekSeq || !html) return;
  if (extra) { const i = html.lastIndexOf("</div>"); html = html.slice(0, i) + extra + html.slice(i); }
  closePeek();
  sheet = document.createElement("div");
  sheet.className = "peek";
  sheet.setAttribute("role", "dialog");
  sheet.innerHTML = `<div class="peek-card">${html}</div><div class="peek-acts">
    <button type="button" class="btn">Close</button><a class="nav btn" href="${esc(a.getAttribute("href"))}">Open page</a></div>`;
  document.body.appendChild(sheet);
}

// The enchant / suffix lines a gear tile carries for its item.
function gearExtra(a) {
  const ench = a.getAttribute("data-tt-ench"), suf = a.getAttribute("data-tt-suffix"), sufStats = a.getAttribute("data-tt-suffix-stats");
  return (ench ? `<div class="tt-line tt-ench">⚚ ${esc(ench)}</div>` : "")
    + (suf ? `<div class="tt-line tt-suffix">✦ ${esc(suf)}${sufStats ? ` <span class="muted">(${esc(sufStats)})</span>` : ""}</div>` : "");
}

export function initHovercards() {
  // A tap also sends mouseover, which would leave the card hanging over the next page.
  let touch = false;
  document.addEventListener("pointerdown", (e) => { touch = e.pointerType === "touch"; }, true);
  document.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") touch = false; }, { capture: true, passive: true });
  document.addEventListener("click", (e) => {
    if (sheet && !e.target.closest(".peek-card")) {        // a tap beside the sheet only closes it
      if (!sheet.contains(e.target)) { e.preventDefault(); e.stopPropagation(); }
      closePeek();
      return;
    }
    if (sheet) { if (e.target.closest("a")) closePeek(); return; }
    if (!touch || e.target.closest(".selecting")) return;
    const a = e.target.closest(CARD_LINK);
    const icon = a && (a.matches(".item-icon") || !a.textContent.trim()) ? a : null;
    const row = !a && !e.target.closest("a, button, input, label, select, summary, [role=slider], .snd, .snd-line, .grouprow")
      && e.target.closest(".dtable tbody tr");
    const target = icon || (row && (row.querySelector(`.t-title :is(${CARD_LINK})`) || row.querySelector(CARD_LINK)));
    if (!target) return;
    e.preventDefault(); e.stopPropagation();
    peek(target, gearExtra(target));
  }, true);
  window.addEventListener("popstate", closePeek);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closePeek(); });

  document.addEventListener("mouseover", (e) => {
    if (touch) return;
    mx = e.clientX; my = e.clientY;
    const model = e.target.closest("[data-display]");
    if (model) { showFor("model", Number(model.getAttribute("data-display"))); return; }
    const a = e.target.closest(CARD_LINK);
    if (a) showFor(...linkTarget(a), gearExtra(a) || undefined);
    else if (currentKey !== null) hide();
  });
  document.addEventListener("mousemove", (e) => {
    mx = e.clientX; my = e.clientY;
    if (currentKey !== null && !raf) raf = requestAnimationFrame(() => { raf = 0; position(); });
  });
  // hide while scrolling (the anchor moves out from under the pointer)
  window.addEventListener("scroll", hide, { passive: true });
}
