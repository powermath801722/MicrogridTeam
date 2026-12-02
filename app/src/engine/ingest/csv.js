// csv.js: minimal RFC 4180 tokenizer for interval-data CSVs. Owner: data-schema-engineer (Sam).
// Pure string handling. Cell contents are data: nothing here (or anywhere in ingest/) evaluates them.

/** Count cells of the first physical line for each candidate delimiter and return the best one. */
export function detectDelimiter(text) {
  let end = text.indexOf('\n');
  if (end < 0) end = text.length;
  const first = text.slice(0, Math.min(end, 4096));
  let best = ',';
  let bestN = 0;
  for (const d of [',', ';', '\t']) {
    let n = 1;
    let inQ = false;
    for (let i = 0; i < first.length; i += 1) {
      const c = first[i];
      if (c === '"') inQ = !inQ;
      else if (c === d && !inQ) n += 1;
    }
    if (n > bestN) { bestN = n; best = d; }
  }
  return best;
}

/**
 * Tokenize CSV text. Strips a leading BOM, accepts \n, \r\n and \r line ends, quoted fields with "" escapes,
 * skips blank lines (they still count toward `line`). Stops early when more than `maxRows` non-blank rows exist.
 * @returns {{ rows: Array<{line:number, cells:string[]}>, tooMany: boolean, unterminated: boolean }}
 */
export function tokenize(text, delimiter, maxRows) {
  const rows = [];
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const n = text.length;
  let line = 1;
  let startLine = 1;
  let cells = [];
  let cell = '';
  let inQ = false;
  let sawContent = false;
  const endRow = () => {
    cells.push(cell);
    if (sawContent || cells.length > 1 || cells[0] !== '') rows.push({ line: startLine, cells });
    cells = [];
    cell = '';
    sawContent = false;
  };
  for (; i < n; i += 1) {
    const c = text[i];
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i += 1; } else inQ = false;
      } else {
        if (c === '\n') line += 1;
        cell += c;
      }
      continue;
    }
    if (c === '"' && cell === '') { inQ = true; sawContent = true; continue; }
    if (c === delimiter) { cells.push(cell); cell = ''; sawContent = true; continue; }
    if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i += 1;
      endRow();
      line += 1;
      startLine = line;
      if (rows.length > maxRows) return { rows, tooMany: true, unterminated: false };
      continue;
    }
    cell += c;
    sawContent = true;
  }
  if (inQ) return { rows, tooMany: false, unterminated: true };
  if (cell !== '' || cells.length > 0) endRow();
  return { rows, tooMany: rows.length > maxRows, unterminated: false };
}

/** UTF-8 byte length of a JS string without allocating a buffer. */
export function utf8Length(s) {
  let n = 0;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) { n += 4; i += 1; } else n += 3;
  }
  return n;
}

/**
 * Make a cell safe to echo in a message or to write into another CSV/spreadsheet: control characters removed,
 * length capped, and a leading = + - @ (formula triggers) prefixed with an apostrophe so a spreadsheet shows it as text.
 */
export function neutralizeFormula(s) {
  let t = String(s).replace(/[\u0000-\u001f\u007f]/g, ' ');
  if (t.length > 40) t = t.slice(0, 40) + '...';
  return /^[=+\-@]/.test(t) ? "'" + t : t;
}

export const FORMULA_TRIGGER = /^[\s]*[=+\-@\t\r]/;
