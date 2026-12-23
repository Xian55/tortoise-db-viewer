// Minimal RFC 4180 reader: quoted fields, doubled quotes and line breaks inside quotes.
// wago.tools' DB2 exports carry spell text with all three.

/** Calls onRow(fields) for every record, the header included. */
export function eachCsvRow(text, onRow) {
  let row = [], start = 0, i = 0;
  const n = text.length;
  while (i < n) {
    if (text.charCodeAt(i) === 34) { // "
      let out = "", from = ++i;
      for (;;) {
        const q = text.indexOf('"', i);
        if (q < 0) throw new Error("csv: a quoted field never closes");
        if (text.charCodeAt(q + 1) === 34) { out += text.slice(from, q + 1); i = from = q + 2; continue; }
        out += text.slice(from, q); i = q + 1; break;
      }
      row.push(out);
    } else {
      start = i;
      while (i < n) { const c = text.charCodeAt(i); if (c === 44 || c === 10 || c === 13) break; i++; }
      row.push(text.slice(start, i));
    }
    const c = text.charCodeAt(i);
    if (c === 44) { i++; if (i === n) row.push(""); continue; }
    if (c === 13) i++;
    if (i >= n || text.charCodeAt(i) === 10) { i++; onRow(row); row = []; }
  }
  if (row.length) onRow(row);
}

/** A table as {cols: Map(name -> index), rows: string[][]}. Rows stay arrays: ItemSparse
 *  has 19k records of 120 columns, and one object per record is most of the cost. */
export function readCsv(text) {
  let cols = null;
  const rows = [];
  eachCsvRow(text, (r) => { if (cols) rows.push(r); else cols = new Map(r.map((name, i) => [name, i])); });
  return { cols: cols || new Map(), rows };
}
