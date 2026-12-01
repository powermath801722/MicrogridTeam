// Shared chart shell: title, takeaway, role="img" figure, legend, empty/error states and the
// keyboard-operable "View data table" toggle with a real <table> (REQ-DASH-02, REQ-DASH-03).
import React, { useId, useState } from 'react';
import { LABELS } from '../content/ui.js';
import { linear, niceTicks, tickLabel } from './format.js';

export const VB = { w: 420, h: 300, l: 54, r: 12, t: 12, b: 44 };

/** Pattern defs: second (non-colour) encoding per resource. `pid` makes ids unique per chart. */
export function PatternDefs({ pid }) {
  const line = { stroke: 'var(--d-fg)', strokeWidth: 1 };
  return (
    <defs>
      <pattern id={`${pid}-pv`} width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="none" /></pattern>
      <pattern id={`${pid}-bess`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" {...line} /></pattern>
      <pattern id={`${pid}-genset`} width="6" height="6" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="1.2" fill="var(--d-fg)" /></pattern>
      <pattern id={`${pid}-grid`} width="6" height="6" patternUnits="userSpaceOnUse"><path d="M0 0H6M0 0V6" {...line} fill="none" /></pattern>
      <pattern id={`${pid}-before`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><line x1="0" y1="0" x2="0" y2="6" {...line} /></pattern>
      <pattern id={`${pid}-after`} width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="none" /></pattern>
    </defs>
  );
}

export function Legend({ items }) {
  return (
    <ul className="mfs-legend" aria-label="Legend">
      {items.map((it) => (
        <li key={it.key}>
          <svg className="mfs-swatch" width="22" height="12" viewBox="0 0 22 12" aria-hidden="true" focusable="false" style={{ background: it.color }}>
            {it.pattern ? <rect width="22" height="12" fill={`url(#${it.pattern})`} /> : null}
            {it.line ? <line x1="0" y1="6" x2="22" y2="6" stroke="var(--d-fg)" strokeWidth="2" strokeDasharray={it.dash} /> : null}
          </svg>
          <span>{it.label}</span>
        </li>
      ))}
    </ul>
  );
}

/** Axes with gridlines. xTicks/yTicks: [{ v, label }] in data space, scales are passed in. */
export function Axes({ xs, ys, xTicks, yTicks, xLabel, yLabel, xTextAnchor = 'middle' }) {
  const { w, h, l, r, t, b } = VB;
  return (
    <g>
      {yTicks.map((tk) => (
        <g key={`y${tk.v}`}>
          <line className="mfs-gridline" x1={l} x2={w - r} y1={ys(tk.v)} y2={ys(tk.v)} />
          <text className="mfs-muted" x={l - 6} y={ys(tk.v) + 4} textAnchor="end">{tk.label ?? tickLabel(tk.v)}</text>
        </g>
      ))}
      {xTicks.map((tk) => (
        <text key={`x${tk.v}`} className="mfs-muted" x={xs(tk.v)} y={h - b + 16} textAnchor={xTextAnchor}>{tk.label ?? tickLabel(tk.v)}</text>
      ))}
      <line className="mfs-axis" x1={l} x2={l} y1={t} y2={h - b} />
      <line className="mfs-axis" x1={l} x2={w - r} y1={h - b} y2={h - b} />
      <text x={(l + w - r) / 2} y={h - 6} textAnchor="middle">{xLabel}</text>
      <text x={12} y={(t + h - b) / 2} textAnchor="middle" transform={`rotate(-90 12 ${(t + h - b) / 2})`}>{yLabel}</text>
    </g>
  );
}

export const numTicks = (min, max, n, fmt) => niceTicks(min, max, n).map((v) => ({ v, label: fmt ? fmt(v) : undefined }));
export { linear };

export function DataTable({ caption, columns, rows, rowHeader = true }) {
  return (
    <div className="mfs-table-wrap" tabIndex={0} role="region" aria-label={`${caption} (scrollable)`}>
      <table className="mfs-table">
        <caption>{caption}</caption>
        <thead>
          <tr>{columns.map((c) => <th key={c.key} scope="col">{c.label}{c.unit ? ` (${c.unit})` : ''}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {columns.map((c, j) => (rowHeader && j === 0
                ? <th key={c.key} scope="row">{row[c.key]}</th>
                : <td key={c.key}>{row[c.key]}</td>))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

class Boundary extends React.Component {
  constructor(p) { super(p); this.state = { err: null }; }
  static getDerivedStateFromError(err) { return { err }; }
  render() {
    if (this.state.err) return <div className="mfs-state" role="alert">This chart could not be drawn ({String(this.state.err.message || this.state.err)}). The data table below is still available.</div>;
    return this.props.children;
  }
}

/**
 * props: title, takeaway, summary (text), legend, controls, empty (string|null), error (string|null),
 * table { caption, columns, rows }, children (the <svg> content builder result).
 */
export default function ChartFrame({ title, takeaway, summary, legend, controls, empty, error, table, children }) {
  const uid = useId();
  const [open, setOpen] = useState(false);
  const titleId = `${uid}-t`;
  const tableId = `${uid}-tbl`;
  const hasData = !empty && !error;
  return (
    <section className="mfs-panel" aria-labelledby={titleId}>
      <h3 id={titleId}>{title}</h3>
      {takeaway && hasData ? <p className="mfs-takeaway">{takeaway}</p> : null}
      {error ? <div className="mfs-state" role="alert">{error}</div> : null}
      {!error && empty ? <div className="mfs-state" role="status">{empty}</div> : null}
      {hasData ? (
        <>
          {controls}
          <Boundary>
            <div role="img" aria-label={`${title}. ${summary || ''}`}>{children}</div>
          </Boundary>
          {legend ? <Legend items={legend} /> : null}
          <p className="mfs-takeaway">{summary}</p>
          <button type="button" className="mfs-btn" aria-expanded={open} aria-controls={tableId} onClick={() => setOpen((o) => !o)}>
            {open ? 'Hide data table' : LABELS.viewDataTable}
          </button>
          <div id={tableId} hidden={!open}>{open && table ? <DataTable {...table} /> : null}</div>
        </>
      ) : null}
    </section>
  );
}
