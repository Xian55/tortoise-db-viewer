// One reusable, client-side sortable + paginated table, used everywhere.
// Sorting happens in JS over the already-loaded rows (no re-query). Each table
// owns its container and re-renders on header click / pager click / group change.
//
// columns: [{ label, cell:(row)=>html, value?:(row)=>primitive, num?:bool, cls?:string, group?:(row)=>html,
//             hideEmpty?:bool, hideUniform?:bool, hideIf?:(rows)=>bool }]
//   value() supplies the sort/group key; defaults to the cell's text. num => numeric.
//   group() renders the group-header label when grouped by this column (defaults to
//   the cell) -- use it when the cell shows a member (e.g. a recipe link) but the
//   group key is a category (e.g. "Recipe").
//   members:(row)=>rows opens a folded row up while grouped by this column (a spell -> its ranks).
// opts: { pageSize, groupable, group } — a "Group by" selector appears by itself where
//   grouping helps (see groupOptions); groupable:false never shows it. group is the default
//   column (index or key) to group by (null = none).
// Selection (opt-in): pass selectable:true + rowKey:(row)=>id to add a checkbox
//   column with per-row, per-group, and select-all checkboxes. Selection is a Set
//   of row keys that survives sort/paging/grouping. onSelectionChange(count, rows)
//   fires on every change; createTable returns { getSelected, clearSelection }.
// On a phone (style.css, 640px) a row is its title with the other cells flowing under it, and
//   there is no header row, so sorting and selecting have controls of their own in the bar
//   above: .sortctl and the Select button. Both are always in the markup, hidden on a desktop.
import { esc } from "./render.js";

const stripTags = (h) => String(h).replace(/<[^>]*>/g, "").trim();

// Nothing to see in this cell: a phone leaves it out instead of printing a bare label.
const isBlank = (h) => !stripTags(h) && !/<(img|svg|input|button|select)|style=/.test(h);
// The cell a phone row leads with: the first one that links somewhere ("#" and Play stand
// before the name in some tables), else simply the first.
function titleCol(cols, rows) {
  const some = rows.slice(0, 20);
  const i = cols.findIndex((c) => some.some((r) => /<a [^>]*class="ilink/.test(c.cell(r)) && !/item-icon/.test(c.cell(r))));
  return i < 0 ? 0 : i;
}

// Rows-per-page: the dropdown options + a persisted global preference so the choice
// survives a table's re-render (browse rebuilds its table on every filter change).
const PS_OPTIONS = [25, 50, 100, 200, 1000, 5000];
const PS_MIN = PS_OPTIONS[0]; // fewer rows than this => nothing to paginate, hide the tools
const PS_STORE = "tw.tablePageSize";
function psRead() {
  try { const v = localStorage.getItem(PS_STORE); if (v === "all") return Infinity; const n = +v; return n > 0 ? n : null; }
  catch { return null; }
}
function psWrite(v) { try { localStorage.setItem(PS_STORE, isFinite(v) ? String(v) : "all"); } catch { /* ignore */ } }

// The columns worth grouping by: at least half of the rows that have a value share it with
// another row, and there is more than one group. A short list needs no grouping, unless a
// column opens its rows up (members). The default group is always offered, a column with
// group:false never.
const GROUP_MIN = 10;
const SORT_MIN = 4; // fewer rows than this are read faster than sorted
function groupOptions(columns, rows, group) {
  return columns.map((c, i) => {
    if (i === group || c.members) return i;
    if (rows.length < GROUP_MIN || !c.label || c.group === false) return -1;
    const n = new Map();
    let empty = 0;
    for (const r of rows) {
      const v = c.value ? c.value(r) : stripTags(c.cell(r));
      if (v == null || v === "" || (c.num && !v)) empty++;
      else n.set(v, (n.get(v) || 0) + 1);
    }
    let shared = 0;
    for (const k of n.values()) if (k > 1) shared += k;
    return n.size + (empty ? 1 : 0) > 1 && shared && shared * 2 >= rows.length - empty ? i : -1;
  }).filter((i) => i >= 0);
}

// Drop columns flagged hideEmpty (no row renders a value) or hideUniform (every
// row renders the same single value) -- e.g. a profession trainer's Profession
// column (all rows the same), or a Level column that's empty for every row.
// Detection uses the rendered cell text so "0"/"" both read as empty. hideIf(rows) is
// for a column whose own rule is neither (Qty: every row drops exactly one).
function hideCols(columns, rows) {
  if (!rows.length) return columns;
  return columns.filter((c) => {
    if (c.hideIf && c.hideIf(rows)) return false;
    if (!c.hideEmpty && !c.hideUniform) return true;
    const vals = rows.map((r) => stripTags(c.cell(r))).filter((v) => v !== "");
    if (c.hideUniform) return new Set(vals).size > 1;
    return vals.length > 0;
  });
}

export function createTable(container, { columns, rows, pageSize = Infinity, groupable = true, group = null, startCollapsed = false, sort = null, dir = "a", onState, selectable = false, rowKey = null, onSelectionChange }) {
  columns = hideCols(columns, rows);
  const colKey = (i) => (i == null ? "" : (columns[i].key || columns[i].label));
  const findCol = (key) => {
    if (key == null || key === "") return null;
    const i = columns.findIndex((c) => (c.key || c.label) === key);
    return i < 0 ? null : i;
  };
  const rowsFor = (g) => (g != null && columns[g].members ? rows.flatMap(columns[g].members) : rows.slice());
  const state = {
    rows: [], page: 0,
    sort: findCol(sort), dir: dir === "d" ? "d" : "a",
    group: typeof group === "number" ? group : findCol(group),
    collapsed: new Set(),
    selected: new Set(),
  };
  state.rows = rowsFor(state.group);
  const options = groupable ? groupOptions(columns, rows, state.group) : [];
  const sortable = rows.length >= SORT_MIN && columns.filter((c) => c.label).length > 1;
  let selecting = false; // phone only: the checkboxes show, and a tap anywhere on a row ticks it
  // Finite-default tables (browse, tabbed lists) honour the persisted global rows-per-page;
  // show-all tables (pageSize omitted => Infinity) stay show-all but still get the dropdown.
  state.pageSize = isFinite(pageSize) ? (psRead() ?? pageSize) : pageSize;
  const emit = () => onState && onState({ sort: colKey(state.sort), dir: state.dir, group: colKey(state.group) });

  const keyOf = (col, row) => (col.value ? col.value(row) : stripTags(col.cell(row)));
  // Rows belong together when the reader sees the same thing (levels 10 and 10-12 sort alike
  // but are two groups), or by value where the column names its groups itself.
  const groupKeys = new Map();
  const groupKey = (row) => {
    if (!groupKeys.has(row)) {
      const c = columns[state.group];
      groupKeys.set(row, String((!c.group && stripTags(c.cell(row))) || (c.num && !c.group ? "" : keyOf(c, row) ?? "")));
    }
    return groupKeys.get(row);
  };
  // "Level 10" and "Location —": a bare number or nothing at all is no heading.
  const groupHead = (c, row) => {
    const h = c.group ? c.group(row) : c.cell(row), text = stripTags(h), blank = !text && !/<(img|svg)/.test(h);
    return blank || (c.num && !c.group && /\d/.test(text)) ? `<span class="muted">${esc(c.label)}</span> ${blank ? "—" : h}` : h;
  };
  const rkey = (row) => String(rowKey ? rowKey(row) : keyOf(columns[0], row));
  const selectedRows = () => state.rows.filter((r) => state.selected.has(rkey(r)));
  const emitSel = () => onSelectionChange && onSelectionChange(state.selected.size, selectedRows());
  function cmp(col, dir) {
    const mul = dir === "a" ? 1 : -1;
    return (a, b) => {
      let va = keyOf(col, a), vb = keyOf(col, b);
      const ea = va == null || va === "", eb = vb == null || vb === "";
      if (ea && eb) return 0;
      if (ea) return 1;
      if (eb) return -1;
      if (col.num) return (Number(va) - Number(vb)) * mul;
      return String(va).localeCompare(String(vb)) * mul;
    };
  }
  function applyOrder() {
    const comps = [];
    if (state.group != null) comps.push((a, b) => !groupKey(a) - !groupKey(b), cmp(columns[state.group], "a"), (a, b) => groupKey(a).localeCompare(groupKey(b)));
    if (state.sort != null) comps.push(cmp(columns[state.sort], state.dir));
    if (!comps.length) return;
    state.rows.sort((a, b) => { for (const c of comps) { const r = c(a, b); if (r) return r; } return 0; });
  }

  function render() {
    applyOrder();
    const grouped = state.group != null;
    const dcols = grouped ? columns.filter((_, i) => i !== state.group) : columns;
    const gcol = grouped ? columns[state.group] : null;
    const selTh = selectable ? `<th class="selcol"><input type="checkbox" data-selall title="Select all"></th>` : "";
    const selTd = (r) => (selectable ? `<td class="selcol"><input type="checkbox" aria-label="Select row" data-selrow="${esc(rkey(r))}"${state.selected.has(rkey(r)) ? " checked" : ""}></td>` : "");

    const showAll = !isFinite(state.pageSize);
    const pages = showAll ? 1 : Math.max(1, Math.ceil(state.rows.length / state.pageSize));
    if (state.page >= pages) state.page = pages - 1;
    if (state.page < 0) state.page = 0;
    const slice = showAll ? state.rows : state.rows.slice(state.page * state.pageSize, (state.page + 1) * state.pageSize);

    const head = dcols.map((c) => {
      const i = columns.indexOf(c);
      const active = state.sort === i;
      const arrow = active ? (state.dir === "a" ? " ▲" : " ▼") : "";
      return `<th class="sortable${active ? " active" : ""}" data-i="${i}">${c.labelHtml || esc(c.label)}${arrow}</th>`;
    }).join("");

    const lead = titleCol(dcols, state.rows);
    let body = "", prev = Symbol("none");
    for (const r of slice) {
      // data-label drives the mobile stacked-card layout (each cell shows its header).
      const cells = dcols.map((c, i) => {
        const html = c.cell(r);
        const cls = [c.cls, i === lead && "t-title", isBlank(html) && "t-nil"].filter(Boolean).join(" ");
        return `<td data-label="${esc(c.label)}"${cls ? ` class="${cls}"` : ""}>${html}</td>`;
      }).join("");
      if (grouped) {
        const gk = groupKey(r), col = state.collapsed.has(gk);
        if (gk !== prev) {
          const gsel = selectable ? `<td class="selcol"><input type="checkbox" aria-label="Select group" data-selgroup="${esc(gk)}"></td>` : "";
          body += `<tr class="grouprow${col ? " collapsed" : ""}" data-group="${esc(gk)}">${gsel}<td colspan="${dcols.length}">` +
            `<span class="caret">${col ? "▸" : "▾"}</span>${groupHead(gcol, r)}</td></tr>`;
          prev = gk;
        }
        body += `<tr data-group="${esc(gk)}"${col ? ' style="display:none"' : ""}>${selTd(r)}${cells}</tr>`;
      } else {
        body += `<tr>${selTd(r)}${cells}</tr>`;
      }
    }

    const groupSel = options.length ? `<div class="groupctl"><label>Group by</label><select data-groupby aria-label="Group by column">
      <option value=""${state.group == null ? " selected" : ""}>None</option>
      ${options.map((i) => `<option value="${i}"${state.group === i ? " selected" : ""}>${esc(columns[i].label)}</option>`).join("")}
    </select></div>` : "";

    const long = state.rows.length > PS_MIN; // enough rows to warrant the paging tools
    const pagerHtml = () => (!showAll && pages > 1) ? `<div class="pager">
      <button data-pg="${state.page - 1}"${state.page <= 0 ? " disabled" : ""}>← Prev</button>
      <span class="muted">Page ${state.page + 1} / ${pages}</span>
      <button data-pg="${state.page + 1}"${state.page >= pages - 1 ? " disabled" : ""}>Next →</button></div>` : "";
    // options = the canonical set + whatever custom size this table was created with / is on
    const extra = [pageSize, state.pageSize].filter((n) => isFinite(n) && !PS_OPTIONS.includes(n));
    const sizeOpts = extra.length ? [...new Set([...PS_OPTIONS, ...extra])].sort((a, b) => a - b) : PS_OPTIONS;
    const sizeSel = long ? `<label class="psize"><span>Rows</span><select data-psize aria-label="Rows per page">${
      sizeOpts.map((n) => `<option value="${n}"${state.pageSize === n ? " selected" : ""}>${n}</option>`).join("")
    }<option value="all"${showAll ? " selected" : ""}>All</option></select></label>` : "";
    const jumpBtn = (d, txt) => `<button type="button" class="tbl-jump" data-jump="${d}" title="Jump to ${d} of table">${txt}</button>`;

    const sortSel = sortable ? `<div class="sortctl"><label>Sort</label><select data-sortby aria-label="Sort by column">
      ${state.sort == null ? '<option value="" selected>Default</option>' : ""}
      ${dcols.map((c) => [c, columns.indexOf(c)]).filter(([c]) => c.label).map(([c, i]) => `<option value="${i}"${state.sort === i ? " selected" : ""}>${esc(c.label)}</option>`).join("")}
    </select>${state.sort == null ? "" : `<button type="button" data-sortdir aria-label="${state.dir === "a" ? "Ascending" : "Descending"}, tap to turn around">${state.dir === "a" ? "▲" : "▼"}</button>`}</div>` : "";
    const selBtn = selectable ? `<div class="selctl">${selecting ? '<label><input type="checkbox" data-selall> All</label>' : ""}<button type="button" data-selmode>${selecting ? "Cancel" : "Select"}</button></div>` : "";

    const topbar = (options.length || long || sortSel || selBtn) ? `<div class="tabletop${options.length || long ? "" : " phone-only"}">${sortSel}${groupSel || "<span></span>"}${selBtn}` +
      `<div class="table-tools">${sizeSel}${pagerHtml()}${long ? jumpBtn("bottom", "↓ Bottom") : ""}</div></div>` : "";
    const botbar = long ? `<div class="tablebot">${pagerHtml()}${jumpBtn("top", "↑ Top")}</div>` : "";

    container.classList.toggle("selecting", selecting);
    container.innerHTML = topbar + `<table class="dtable${dcols.length <= 2 ? " two" : ""}"><thead><tr>${selTh}${head}</tr></thead><tbody>${body}</tbody></table>` + botbar;
    if (selectable) syncSelUI();
  }

  // reflect selection state on the (in)determinate header + group checkboxes.
  function syncSelUI() {
    const total = state.rows.length;
    const selN = selectedRows().length;
    container.querySelectorAll("[data-selall]").forEach((allCb) => { allCb.checked = total > 0 && selN === total; allCb.indeterminate = selN > 0 && selN < total; });
    if (state.group != null) container.querySelectorAll("[data-selgroup]").forEach((cb) => {
      const inG = state.rows.filter((r) => groupKey(r) === cb.dataset.selgroup);
      const s = inG.filter((r) => state.selected.has(rkey(r))).length;
      cb.checked = inG.length > 0 && s === inG.length;
      cb.indeterminate = s > 0 && s < inG.length;
    });
  }

  // before any link in the row, or the global one, can act on the tap
  container.addEventListener("click", (e) => {
    if (!selecting || e.target.closest("input")) return;
    const cb = e.target.closest("tbody tr:not(.grouprow)")?.querySelector("[data-selrow]");
    if (!cb) return;
    e.preventDefault(); e.stopPropagation();
    cb.checked = !cb.checked;
    cb.dispatchEvent(new Event("change", { bubbles: true }));
  }, true);
  container.addEventListener("click", (e) => {
    if (e.target.closest("[data-selmode]")) {
      selecting = !selecting;
      if (!selecting && state.selected.size) { state.selected.clear(); emitSel(); }
      render();
      return;
    }
    if (e.target.closest("[data-sortdir]")) { state.dir = state.dir === "a" ? "d" : "a"; state.page = 0; render(); emit(); return; }
    const th = e.target.closest("th[data-i]");
    if (th) {
      const i = +th.dataset.i;
      if (state.sort === i) state.dir = state.dir === "a" ? "d" : "a";
      else { state.sort = i; state.dir = columns[i].num ? "d" : "a"; }
      state.page = 0;
      render(); emit();
      return;
    }
    const pg = e.target.closest("button[data-pg]");
    if (pg) { state.page = +pg.dataset.pg; render(); return; }
    const jump = e.target.closest("[data-jump]");
    if (jump) {
      const tbl = container.querySelector("table.dtable");
      if (jump.dataset.jump === "bottom") tbl?.scrollIntoView({ block: "end", behavior: "smooth" });
      else container.scrollIntoView({ block: "start", behavior: "smooth" });
      return;
    }
    // collapse / expand a group (ignore clicks on links or the group checkbox)
    const gr = e.target.closest(".grouprow");
    if (gr && !e.target.closest("a") && !e.target.closest("input")) {
      const key = gr.getAttribute("data-group");
      const collapsed = !state.collapsed.has(key);
      if (collapsed) state.collapsed.add(key); else state.collapsed.delete(key);
      gr.classList.toggle("collapsed", collapsed);
      const caret = gr.querySelector(".caret"); if (caret) caret.textContent = collapsed ? "▸" : "▾";
      container.querySelectorAll("tbody tr[data-group]").forEach((tr) => {
        if (!tr.classList.contains("grouprow") && tr.getAttribute("data-group") === key) tr.style.display = collapsed ? "none" : "";
      });
    }
  });
  container.addEventListener("change", (e) => {
    const ps = e.target.closest("[data-psize]");
    if (ps) {
      const topIndex = isFinite(state.pageSize) ? state.page * state.pageSize : 0; // keep the current top row in view
      state.pageSize = ps.value === "all" ? Infinity : +ps.value;
      state.page = isFinite(state.pageSize) ? Math.floor(topIndex / state.pageSize) : 0;
      psWrite(state.pageSize);
      render();
      return;
    }
    const by = e.target.closest("[data-sortby]");
    if (by) { state.sort = +by.value; state.dir = columns[state.sort].num ? "d" : "a"; state.page = 0; render(); emit(); return; }
    const sel = e.target.closest("[data-groupby]");
    if (sel) { state.group = sel.value === "" ? null : +sel.value; state.rows = rowsFor(state.group); groupKeys.clear(); state.collapsed.clear(); state.page = 0; render(); emit(); return; }
    if (!selectable) return;
    const row = e.target.closest("[data-selrow]");
    if (row) {
      if (e.target.checked) state.selected.add(row.dataset.selrow); else state.selected.delete(row.dataset.selrow);
      syncSelUI(); emitSel(); return;
    }
    const grp = e.target.closest("[data-selgroup]");
    if (grp) {
      const on = e.target.checked;
      for (const r of state.rows) if (groupKey(r) === grp.dataset.selgroup) {
        if (on) state.selected.add(rkey(r)); else state.selected.delete(rkey(r));
      }
      render(); emitSel(); return;
    }
    const all = e.target.closest("[data-selall]");
    if (all) {
      if (all.checked) for (const r of state.rows) state.selected.add(rkey(r)); else state.selected.clear();
      render(); emitSel(); return;
    }
  });

  // optionally start with every group collapsed (e.g. quest objective items ->
  // expand to reveal each item's drop sources).
  if (startCollapsed && state.group != null) {
    for (const r of state.rows) state.collapsed.add(groupKey(r));
  }

  render();
  return {
    getSelected: () => selectedRows(),
    clearSelection: () => { state.selected.clear(); render(); emitSel(); },
  };
}
