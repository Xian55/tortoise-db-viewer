// The one format every entity page is drawn in: a name box and a card of facts on the left,
// one thing worth seeing beside them (map, quest text, model, ...), the tables below at full
// width. Pages used to write their own header each, and no two of them agreed.
import { esc, uiIcon } from "./render.js";
import { copyFeedback } from "./external.js";

// "1 spawn" / "1,216 spawns"
export const many = (n, one, more = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : more}`;

// An id is there to be pasted somewhere, so it comes with its own copy button.
export const copyBtn = (value, what) => `<button type="button" class="fact-copy" data-copy="${esc(String(value))}" title="Copy the ${what}" aria-label="Copy the ${what}">${uiIcon("copy")}</button>`;
document.addEventListener("click", (e) => {
  const b = e.target.closest(".fact-copy[data-copy]");
  if (b) copyFeedback(b, b.dataset.copy, uiIcon("check"), uiIcon("cross"));
});

// A fact that has a tab of its own opens it (wired by wireTabs).
export const tabLink = (tab, html) => `<button type="button" class="linkbtn" data-opentab="${tab}">${html}</button>`;

// One labelled row per [label, html, class], rows with nothing to say left out, then a bar for
// the actions (filled by main.js's add...Button functions). Order: what it is, its level, its
// id, then the rest.
// On a phone two short facts share a line; `wide` marks the ones too long for half of it.
const WIDE_FACT = 20;
const isWide = (html, cls) => cls || String(html).replace(/<[^>]*>/g, "").trim().length > WIDE_FACT;
export const factCard = (facts) => `<div class="fact-card"><dl>${facts.filter(([, html]) => html)
  .map(([label, html, cls]) => `<div class="fact${isWide(html, cls) ? " wide" : ""}"><dt>${label}</dt><dd${cls ? ` class="${cls}"` : ""}>${html}</dd></div>`).join("")
}</dl><div class="fact-actions"></div></div>`;

// A map can be given the whole page width (zonemap.js), and the choice holds for every page.
export const WIDE_MAP = "tw-map-wide";
const wideMap = () => { try { return localStorage.getItem(WIDE_MAP) === "1"; } catch { return false; } };

// `title` and `sub` are html. `head` replaces the name box where a game tooltip already has
// the name; `aside` goes under the card. With no `beside`, or a wide map, name and facts share the row.
export const entityPage = ({ cls = "", icon = "", title, titleCls = "", sub = "", head, facts, aside = "", beside = "", below = "" }) =>
  `<div class="npc-page ent-view ${cls}${!beside || (beside.includes('id="zonemap"') && wideMap()) ? " stacked" : ""}">
    <div class="ent-side">
      ${head || `<div class="npc-head">${icon}<div><h1${titleCls ? ` class="${titleCls}"` : ""}>${title}</h1>${sub ? `<div class="npc-sub muted">${sub}</div>` : ""}</div></div>`}
      ${factCard(facts)}
      ${aside}
    </div>
    ${beside ? `<div class="ent-beside">${beside}</div>` : ""}
    ${below ? `<div class="ent-below">${below}</div>` : ""}
  </div>`;
