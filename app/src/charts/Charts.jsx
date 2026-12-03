// The dashboard charts (hand-rolled SVG, ADR 0002 / docs/10). Display engine values only: nothing here
// computes an engineering number. Positions/scales are geometry; stacking is a plotting transform of engine series.
import React, { useState } from 'react';
import ChartFrame, { Axes, PatternDefs, VB, numTicks, linear } from './ChartFrame.jsx';
import { LABELS, BANNERS } from '../content/ui.js';
import { finiteArray, group, irr as _irr, kgCo2e, kw, pct, tonnes, usd, years } from './format.js';

const { w: W, h: H, l: L, r: R, t: T, b: B } = VB;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEK_H = 168;
const DEFAULT_WEEK = 27; // mid-summer week, 1-based; the user can change it. Display selection only.

const RES = {
  pv: { label: 'PV', color: 'var(--d-pv)', pattern: 'pv' },
  bess: { label: 'Battery discharge', color: 'var(--d-bess)', pattern: 'bess' },
  genset: { label: 'Genset', color: 'var(--d-genset)', pattern: 'genset' },
  grid: { label: 'Grid import', color: 'var(--d-grid)', pattern: 'grid' },
};
const legendFor = (pid, keys) => keys.map((k) => ({ key: k, label: RES[k].label, color: RES[k].color, pattern: `${pid}-${RES[k].pattern}` }));
const svgProps = { className: 'mfs-svg', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'xMidYMid meet', focusable: 'false', 'aria-hidden': 'true' };

function WeekPicker({ week, setWeek, id }) {
  return (
    <p>
      <label htmlFor={id}>Week of year: </label>
      <select id={id} className="mfs-select" value={week} onChange={(e) => setWeek(Number(e.target.value))}>
        {Array.from({ length: 52 }, (_, i) => <option key={i} value={i + 1}>{`Week ${i + 1}`}</option>)}
      </select>
    </p>
  );
}

function weekSlice(arr, week) {
  const s = (week - 1) * WEEK_H;
  return arr.slice(s, s + WEEK_H);
}
const hourRows = (week, cols) => Array.from({ length: WEEK_H }, (_, i) => {
  const row = { hour: `${(week - 1) * WEEK_H + i}` };
  for (const [k, arr] of Object.entries(cols)) row[k] = group(arr[i], 1);
  return row;
});
const dayTicks = (fmt) => [0, 24, 48, 72, 96, 120, 144, 168].map((v) => ({ v, label: fmt ? fmt(v) : String(v / 24) }));

function hourlyOk(hourly, keys) {
  return hourly && keys.every((k) => finiteArray(hourly[k], 8760));
}

/* ---------------------------------------------------------------- dispatch */
export function DispatchChart({ result }) {
  const [week, setWeek] = useState(DEFAULT_WEEK);
  const keys = ['load_kw', 'pv_used_kw', 'bess_discharge_kw', 'genset_kw', 'grid_import_kw'];
  const hourly = result?.hourly;
  const ok = hourlyOk(hourly, keys);
  const pid = 'dsp';
  let body = null;
  let table = null;
  let summary = '';
  if (ok) {
    const s = Object.fromEntries(keys.map((k) => [k, weekSlice(hourly[k], week)]));
    const layers = [['pv', s.pv_used_kw], ['bess', s.bess_discharge_kw], ['genset', s.genset_kw], ['grid', s.grid_import_kw]];
    const base = new Array(WEEK_H).fill(0);
    const stacks = layers.map(([k, arr]) => {
      const lo = base.slice();
      const hi = arr.map((v, i) => { base[i] += v; return base[i]; });
      return { k, lo, hi };
    });
    const ymax = Math.max(...base, ...s.load_kw, 1);
    const xs = linear(0, WEEK_H - 1, L, W - R);
    const ys = linear(0, ymax * 1.05, H - B, T);
    body = (
      <svg {...svgProps}>
        <PatternDefs pid={pid} />
        <Axes xs={xs} ys={ys} xTicks={dayTicks().map((t) => ({ ...t, v: Math.min(t.v, WEEK_H - 1) }))} yTicks={numTicks(0, ymax * 1.05, 4)} xLabel="Day of the selected week (hours from Monday 00:00 of week start)" yLabel="Power (kW)" />
        {stacks.map(({ k, lo, hi }) => {
          const top = hi.map((v, i) => `${xs(i)},${ys(v)}`);
          const bot = lo.map((v, i) => `${xs(i)},${ys(v)}`).reverse();
          const pts = `${top.join(' ')} ${bot.join(' ')}`;
          return (
            <g key={k}>
              <polygon points={pts} fill={RES[k].color} fillOpacity="0.85" />
              <polygon points={pts} fill={`url(#${pid}-${RES[k].pattern})`} fillOpacity="0.55" />
            </g>
          );
        })}
        <polyline points={s.load_kw.map((v, i) => `${xs(i)},${ys(v)}`).join(' ')} fill="none" stroke="var(--d-load)" strokeWidth="2" strokeDasharray="5 3" />
      </svg>
    );
    summary = `Week ${week}: load peaks at ${kw(Math.max(...s.load_kw))}; grid import peaks at ${kw(Math.max(...s.grid_import_kw))}.`;
    table = {
      caption: `Hourly dispatch, week ${week} (kW average per hour)`,
      columns: [{ key: 'hour', label: 'Hour of year' }, { key: 'load', label: 'Load', unit: 'kW' }, { key: 'pv', label: 'PV used', unit: 'kW' }, { key: 'bess', label: 'Battery discharge', unit: 'kW' }, { key: 'genset', label: 'Genset', unit: 'kW' }, { key: 'grid', label: 'Grid import', unit: 'kW' }],
      rows: hourRows(week, { load: s.load_kw, pv: s.pv_used_kw, bess: s.bess_discharge_kw, genset: s.genset_kw, grid: s.grid_import_kw }),
    };
  }
  const legend = [...legendFor(pid, ['pv', 'bess', 'genset', 'grid']), { key: 'load', label: 'Load (dashed line)', color: 'transparent', line: true, dash: '5 3' }];
  return (
    <ChartFrame title="Typical-week dispatch: load served by PV, battery, genset and grid" takeaway="Which resource covers the load, hour by hour." summary={summary}
      empty={ok ? null : (hourly ? 'Hourly series are incomplete in this result.' : 'Hourly series were not included in this result, so the dispatch chart is unavailable.')}
      legend={legend} controls={<WeekPicker week={week} setWeek={setWeek} id="mfs-week-dsp" />} table={table}>
      {body}
    </ChartFrame>
  );
}

/* ---------------------------------------------------------------- SOC */
export function SocChart({ result }) {
  const [week, setWeek] = useState(DEFAULT_WEEK);
  const hourly = result?.hourly;
  const ok = hourlyOk(hourly, ['soc']);
  const noBattery = result?.design?.bess?.kw === 0;
  let body = null; let table = null; let summary = '';
  if (ok && !noBattery) {
    const s = weekSlice(hourly.soc, week);
    const xs = linear(0, WEEK_H - 1, L, W - R);
    const ys = linear(0, 1, H - B, T);
    body = (
      <svg {...svgProps}>
        <Axes xs={xs} ys={ys} xTicks={dayTicks()} yTicks={[0, 0.25, 0.5, 0.75, 1].map((v) => ({ v, label: `${v * 100}` }))} xLabel="Day of the selected week" yLabel="State of charge (% of usable)" />
        <polyline points={s.map((v, i) => `${xs(i)},${ys(v)}`).join(' ')} fill="none" stroke="var(--d-bess)" strokeWidth="2.5" />
      </svg>
    );
    summary = `Week ${week}: state of charge ranges from ${pct(Math.min(...s), 0)} to ${pct(Math.max(...s), 0)} of usable energy.`;
    table = {
      caption: `Battery state of charge, week ${week}`,
      columns: [{ key: 'hour', label: 'Hour of year' }, { key: 'soc', label: 'State of charge', unit: '% of usable' }],
      rows: s.map((v, i) => ({ hour: `${(week - 1) * WEEK_H + i}`, soc: group(v * 100, 1) })),
    };
  }
  return (
    <ChartFrame title="Battery state of charge" takeaway="How full the battery is through the week." summary={summary}
      empty={noBattery ? 'This design has no battery.' : (ok ? null : 'Hourly state of charge was not included in this result.')}
      legend={[{ key: 'soc', label: 'State of charge', color: 'var(--d-bess)', line: true }]} controls={<WeekPicker week={week} setWeek={setWeek} id="mfs-week-soc" />} table={table}>
      {body}
    </ChartFrame>
  );
}

/* ---------------------------------------------------------------- monthly peak demand */
export function PeakDemandChart({ result }) {
  const m = result?.monthly;
  const ok = Array.isArray(m) && m.length === 12 && m.every((x) => Number.isFinite(x.peak_kw_before) && Number.isFinite(x.peak_kw_after));
  const pid = 'pk';
  let body = null; let table = null; let summary = '';
  if (ok) {
    const ymax = Math.max(...m.map((x) => Math.max(x.peak_kw_before, x.peak_kw_after)), 1) * 1.05;
    const xs = linear(0, 12, L, W - R);
    const ys = linear(0, ymax, H - B, T);
    const bw = (xs(1) - xs(0)) * 0.38;
    body = (
      <svg {...svgProps}>
        <PatternDefs pid={pid} />
        <Axes xs={(i) => xs(i + 0.5)} ys={ys} xTicks={MONTHS.map((n, i) => ({ v: i, label: n.slice(0, 1) }))} yTicks={numTicks(0, ymax, 4)} xLabel="Month (J F M A M J J A S O N D)" yLabel="Peak demand (kW)" />
        {m.map((x, i) => (
          <g key={i}>
            <rect x={xs(i) + 2} y={ys(x.peak_kw_before)} width={bw} height={ys(0) - ys(x.peak_kw_before)} fill="var(--d-before)" />
            <rect x={xs(i) + 2} y={ys(x.peak_kw_before)} width={bw} height={ys(0) - ys(x.peak_kw_before)} fill={`url(#${pid}-before)`} fillOpacity="0.5" />
            <rect x={xs(i) + 2 + bw} y={ys(x.peak_kw_after)} width={bw} height={ys(0) - ys(x.peak_kw_after)} fill="var(--d-after)" />
          </g>
        ))}
      </svg>
    );
    summary = `Highest monthly peak: ${kw(Math.max(...m.map((x) => x.peak_kw_before)))} before, ${kw(Math.max(...m.map((x) => x.peak_kw_after)))} after. ${BANNERS.demandUpperBound}`;
    table = {
      caption: `Monthly peak demand before and after (kW). ${LABELS.upperBound}: demand savings.`,
      columns: [{ key: 'month', label: 'Month' }, { key: 'before', label: 'Peak before', unit: 'kW' }, { key: 'after', label: 'Peak after', unit: 'kW' }, { key: 'save', label: 'Demand savings (upper bound)', unit: 'USD' }],
      rows: m.map((x, i) => ({ month: MONTHS[i], before: group(x.peak_kw_before, 1), after: group(x.peak_kw_after, 1), save: usd(x.demand_savings_usd) })),
    };
  }
  return (
    <ChartFrame title="Monthly peak demand, before and after" takeaway="How much the monthly peak falls with the system (savings are an upper bound)." summary={summary}
      empty={ok ? null : 'Monthly results are not available.'}
      legend={[{ key: 'b', label: 'Before (hatched)', color: 'var(--d-before)', pattern: `${pid}-before` }, { key: 'a', label: 'After (solid)', color: 'var(--d-after)' }]} table={table}>
      {body}
    </ChartFrame>
  );
}

/* ---------------------------------------------------------------- cash flow */
export function CashFlowChart({ result }) {
  const cf = result?.finance?.cashflows;
  const ok = Array.isArray(cf) && cf.length > 1 && cf.every((x) => Number.isFinite(x.cumulative_usd));
  const payback = result?.finance?.simple_payback_years;
  const noOutlay = result?.finance?.payback_note === 'no_outlay';
  let body = null; let table = null; let summary = '';
  if (ok) {
    const vals = cf.map((x) => x.cumulative_usd);
    const lo = Math.min(...vals, 0); const hi = Math.max(...vals, 0);
    const pad = (hi - lo) * 0.05 || 1;
    const N = cf[cf.length - 1].year;
    const xs = linear(0, N, L, W - R);
    const ys = linear(lo - pad, hi + pad, H - B, T);
    const hasPayback = Number.isFinite(payback);
    body = (
      <svg {...svgProps}>
        <Axes xs={xs} ys={ys} xTicks={numTicks(0, N, 5)} yTicks={numTicks(lo - pad, hi + pad, 4, (v) => `${group(v / 1000, 0)}k`)} xLabel="Project year" yLabel="Cumulative cash flow (USD)" />
        <line x1={L} x2={W - R} y1={ys(0)} y2={ys(0)} stroke="var(--d-fg)" strokeWidth="1" />
        <polyline points={cf.map((x) => `${xs(x.year)},${ys(x.cumulative_usd)}`).join(' ')} fill="none" stroke="var(--d-grid)" strokeWidth="2.5" />
        {cf.map((x) => <circle key={x.year} cx={xs(x.year)} cy={ys(x.cumulative_usd)} r="2.5" fill="var(--d-grid)" />)}
        {hasPayback ? (
          <g data-testid="payback-marker">
            <line x1={xs(payback)} x2={xs(payback)} y1={T} y2={H - B} stroke="var(--d-fg)" strokeWidth="1.5" strokeDasharray="4 3" />
            <path d={`M${xs(payback)} ${ys(0) - 8} l7 8 l-7 8 l-7 -8 z`} fill="var(--d-pv)" stroke="var(--d-fg)" strokeWidth="1.5" />
            <text x={Math.min(xs(payback) + 10, W - 110)} y={T + 14}>{`Payback ${group(payback, 1)} yr`}</text>
          </g>
        ) : <text x={L + 8} y={T + 14}>{noOutlay ? 'No up-front outlay' : LABELS.neverWithinHorizon}</text>}
      </svg>
    );
    const paybackText = noOutlay ? 'no up-front outlay' : years(payback);
    const hasSalvage = cf.some((x) => Number.isFinite(x.salvage_usd));
    summary = `Simple payback (NPV at engine cost basis): ${paybackText}. Cumulative cash flow after year ${N}: ${usd(vals[vals.length - 1])}.`;
    table = {
      caption: `Cash flow by project year (USD; costs negative, benefits positive; NPV at engine cost basis)`,
      columns: [{ key: 'year', label: 'Year' }, ...(hasSalvage ? [{ key: 'salvage', label: 'Salvage value', unit: 'USD' }] : []), { key: 'net', label: 'Net cash flow', unit: 'USD' }, { key: 'cum', label: 'Cumulative', unit: 'USD' }],
      rows: cf.map((x) => ({ year: String(x.year), ...(hasSalvage ? { salvage: usd(x.salvage_usd ?? 0) } : {}), net: usd(x.net_usd), cum: usd(x.cumulative_usd) })),
    };
  }
  return (
    <ChartFrame title="Cumulative cash flow and payback" takeaway={`When the project pays back its capital (NPV at engine cost basis).`} summary={summary}
      empty={ok ? null : 'Cash flows are not available.'}
      legend={[{ key: 'c', label: 'Cumulative cash flow', color: 'var(--d-grid)', line: true }, { key: 'p', label: 'Payback (diamond marker)', color: 'var(--d-pv)' }]} table={table}>
      {body}
    </ChartFrame>
  );
}

/* ---------------------------------------------------------------- outage survival */
export function SurvivalChart({ result }) {
  const o = result?.outage;
  const s = o?.survival_by_duration;
  const ok = finiteArray(s) && s.length > 0;
  let body = null; let table = null; let summary = '';
  if (ok) {
    const N = s.length;
    const xs = linear(1, N, L, W - R);
    const ys = linear(0, 1, H - B, T);
    const goal = o.goal;
    const pts = s.map((v, i) => `${xs(i + 1)},${ys(v)}`).join(' ');
    body = (
      <svg {...svgProps}>
        <Axes xs={xs} ys={ys} xTicks={numTicks(0, N, 6).map((t) => ({ ...t, v: Math.max(t.v, 1) }))} yTicks={[0, 0.25, 0.5, 0.75, 1].map((v) => ({ v, label: `${v * 100}` }))} xLabel="Outage duration (hours)" yLabel="Outage starts survived (%)" />
        <polyline points={pts} fill="none" stroke="var(--d-bess)" strokeWidth="2.5" />
        {goal ? (
          <g data-testid="goal-marker">
            <line x1={xs(goal.duration_h)} x2={xs(goal.duration_h)} y1={T} y2={H - B} stroke="var(--d-fg)" strokeDasharray="4 3" />
            <line x1={L} x2={W - R} y1={ys(goal.min_fraction_survived)} y2={ys(goal.min_fraction_survived)} stroke="var(--d-fg)" strokeDasharray="2 3" />
            <circle cx={xs(goal.duration_h)} cy={ys(s[goal.duration_h - 1] ?? 0)} r="5" fill={goal.pass ? 'var(--d-ok)' : 'var(--d-bad)'} stroke="var(--d-fg)" strokeWidth="1.5" />
            <text x={Math.min(xs(goal.duration_h) + 8, W - 130)} y={T + 14}>{`Goal ${goal.duration_h} h: ${goal.pass ? 'met' : 'not met'}`}</text>
          </g>
        ) : null}
      </svg>
    );
    summary = goal
      ? `Survival at the ${goal.duration_h}-hour goal: ${pct(o.fraction_survived, 1)} of outage starts (target ${pct(goal.min_fraction_survived, 0)}): ${goal.pass ? 'goal met' : 'goal not met'}. ${BANNERS.resilience}`
      : `Survival at ${o.duration_h} hours: ${pct(o.fraction_survived, 1)}.`;
    const step = N > 48 ? 6 : 1;
    table = {
      caption: 'Share of outage start hours that survive at least d hours',
      columns: [{ key: 'd', label: 'Duration' , unit: 'h' }, { key: 'p', label: 'Starts survived', unit: '%' }],
      rows: s.map((v, i) => ({ d: String(i + 1), p: group(v * 100, 1) })).filter((_, i) => (i + 1) % step === 0 || i === 0 || (o.goal && i + 1 === o.goal.duration_h)),
    };
  }
  return (
    <ChartFrame title="Outage survival versus outage duration" takeaway="How long an outage the site can ride through." summary={summary}
      empty={ok ? null : 'Outage survival results are not available.'}
      legend={[{ key: 's', label: 'Survival curve', color: 'var(--d-bess)', line: true }, { key: 'g', label: 'Goal (circle: green met, red not met)', color: 'transparent', line: true, dash: '4 3' }]} table={table}>
      {body}
    </ChartFrame>
  );
}

/* ---------------------------------------------------------------- emissions by method */
export function EmissionsChart({ result }) {
  const e = result?.emissions;
  const ok = e && e.location_based && e.avoided;
  const hasOnsite = ok && Number.isFinite(e.onsite_before_kg_co2) && Number.isFinite(e.onsite_after_kg_co2);
  let body = null; let table = null; let summary = '';
  if (ok) {
    const rows = [
      { key: 'lb-before', label: `${e.location_based.method_label}: before`, v: e.location_based.before_kg_co2e, color: 'var(--d-before)' },
      { key: 'lb-after', label: `${e.location_based.method_label}: after`, v: e.location_based.after_kg_co2e, color: 'var(--d-after)' },
      { key: 'avoided', label: e.avoided.method_label, v: e.avoided.available ? e.avoided.avoided_kg_co2e : null, color: 'var(--d-bess)' },
      ...(hasOnsite
        ? [
          { key: 'onsite-before', label: 'On-site combustion: before', v: e.onsite_before_kg_co2, color: 'var(--d-before)' },
          { key: 'onsite-after', label: 'On-site combustion: after', v: e.onsite_after_kg_co2, color: 'var(--d-genset)' },
          { key: 'onsite-delta', label: 'On-site combustion: change', v: e.onsite_delta_kg_co2, color: 'var(--d-genset)' },
        ]
        : [{ key: 'onsite', label: 'On-site combustion (genset, year 1)', v: e.onsite_combustion_kg_co2, color: 'var(--d-genset)' }]),
    ];
    const vmax = Math.max(...rows.map((r) => (Number.isFinite(r.v) ? Math.abs(r.v) : 0)), 1);
    const labelW = 150;
    const xs = linear(0, vmax * 1.05, labelW, W - R - 8);
    const rowH = 44;
    const H2 = rows.length * rowH + 40;
    body = (
      <svg className="mfs-svg" viewBox={`0 0 ${W} ${H2}`} focusable="false" aria-hidden="true">
        <line className="mfs-axis" x1={labelW} x2={labelW} y1={4} y2={rows.length * rowH + 4} />
        {rows.map((r, i) => {
          const y = 8 + i * rowH;
          const words = r.label.length > 24 ? [r.label.slice(0, r.label.lastIndexOf(' ', 24)), r.label.slice(r.label.lastIndexOf(' ', 24) + 1)] : [r.label];
          return (
            <g key={r.key}>
              {words.map((wd, j) => <text key={j} x={labelW - 6} y={y + 16 + j * 13} textAnchor="end">{wd}</text>)}
              {Number.isFinite(r.v)
                ? <><rect x={labelW} y={y + 4} width={Math.max(xs(Math.abs(r.v)) - labelW, 1)} height="26" fill={r.color} stroke="var(--d-fg)" /><text x={Math.min(xs(Math.abs(r.v)) + 4, W - 80)} y={y + 22}>{group(r.v / 1000, 1)} t</text></>
                : <text x={labelW + 6} y={y + 22} className="mfs-muted">{LABELS.notAvailable}</text>}
            </g>
          );
        })}
        <text x={(labelW + W) / 2} y={H2 - 6} textAnchor="middle">Tonnes CO2e per year (labelled by method)</text>
      </svg>
    );
    summary = `${e.location_based.method_label}: ${tonnes(e.location_based.before_kg_co2e)} before, ${tonnes(e.location_based.after_kg_co2e)} after. ${e.avoided.method_label}: ${e.avoided.available ? tonnes(e.avoided.avoided_kg_co2e) : LABELS.notAvailable}. Methods are not additive.`;
    table = {
      caption: `Emissions by method (${e.egrid_edition}, ${e.subregion})`,
      columns: [{ key: 'm', label: 'Method' }, { key: 'v', label: 'Value', unit: 'kg CO2e' }, { key: 'f', label: 'Factor', unit: 'lb/MWh' }],
      rows: [
        { m: `${e.location_based.method_label}: before`, v: group(e.location_based.before_kg_co2e, 0), f: group(e.location_based.factor_lb_per_mwh, 1) },
        { m: `${e.location_based.method_label}: after`, v: group(e.location_based.after_kg_co2e, 0), f: group(e.location_based.factor_lb_per_mwh, 1) },
        { m: e.avoided.method_label, v: e.avoided.available ? group(e.avoided.avoided_kg_co2e, 0) : LABELS.notAvailable, f: e.avoided.available ? group(e.avoided.factor_lb_per_mwh, 1) : LABELS.notAvailable },
        ...(hasOnsite
          ? [
            { m: 'On-site combustion: before', v: group(e.onsite_before_kg_co2, 0), f: LABELS.notApplicable },
            { m: 'On-site combustion: after', v: group(e.onsite_after_kg_co2, 0), f: LABELS.notApplicable },
            { m: 'On-site combustion: change (after minus before)', v: group(e.onsite_delta_kg_co2, 0), f: LABELS.notApplicable },
          ]
          : [{ m: 'On-site combustion (genset, year 1)', v: group(e.onsite_combustion_kg_co2, 0), f: LABELS.notApplicable }]),
        { m: 'Net reduction (avoided minus change in on-site combustion)', v: e.net_reduction_kg_co2e == null ? LABELS.notAvailable : group(e.net_reduction_kg_co2e, 0), f: LABELS.notApplicable },
      ],
    };
  }
  return (
    <ChartFrame title="Emissions by method" takeaway="Two accounting methods shown separately, never added together." summary={summary}
      empty={ok ? null : 'Emissions results are not available.'} table={table}>
      {body}
    </ChartFrame>
  );
}

/* ---------------------------------------------------------------- Pareto (sizing) */
export function ParetoChart({ sizing }) {
  const pts = sizing?.pareto;
  const top = sizing?.top;
  const ok = Array.isArray(pts) && pts.length > 0 && pts.every((p) => Number.isFinite(p.npv_usd) && Number.isFinite(p.fraction_survived));
  let body = null; let table = null; let summary = '';
  if (ok) {
    const nv = pts.map((p) => p.npv_usd);
    const lo = Math.min(...nv); const hi = Math.max(...nv);
    const pad = (hi - lo) * 0.08 || 1;
    const xs = linear(lo - pad, hi + pad, L, W - R);
    const ys = linear(0, 1, H - B, T);
    body = (
      <svg {...svgProps}>
        <Axes xs={xs} ys={ys} xTicks={numTicks(lo - pad, hi + pad, 4, (v) => `${group(v / 1000, 0)}k`)} yTicks={[0, 0.25, 0.5, 0.75, 1].map((v) => ({ v, label: `${v * 100}` }))} xLabel="Net present value at engine cost basis (USD)" yLabel="Outage starts survived (%)" />
        {pts.map((p, i) => (p.meets_goal
          ? <circle key={i} cx={xs(p.npv_usd)} cy={ys(p.fraction_survived)} r="5" fill="var(--d-ok)" stroke="var(--d-fg)" />
          : <rect key={i} x={xs(p.npv_usd) - 4.5} y={ys(p.fraction_survived) - 4.5} width="9" height="9" fill="var(--d-warn)" stroke="var(--d-fg)" />))}
      </svg>
    );
    summary = `${pts.length} Pareto candidates of ${sizing.candidates_evaluated} evaluated.`;
    table = {
      caption: `Pareto candidates: NPV versus outage survival (NPV at engine cost basis)`,
      columns: [{ key: 'rank', label: 'Rank' }, { key: 'npv', label: 'NPV', unit: 'USD' }, { key: 'capex', label: 'Capex', unit: 'USD' }, { key: 'surv', label: 'Survival', unit: '%' }, { key: 'goal', label: 'Meets goal' }],
      rows: pts.map((p, i) => ({ rank: String(p.rank ?? i + 1), npv: usd(p.npv_usd), capex: usd(p.capex_usd), surv: group(p.fraction_survived * 100, 1), goal: p.meets_goal ? 'yes' : 'no' })),
    };
  }
  return (
    <ChartFrame title="NPV versus outage survival (Pareto)" takeaway={`Candidate designs that trade value against resilience (NPV at engine cost basis).`} summary={summary}
      empty={ok ? null : 'No sizing candidates yet. Run the sizing search to see them.'}
      legend={[{ key: 'm', label: 'Meets goal (circle)', color: 'var(--d-ok)' }, { key: 'n', label: 'Misses goal (square)', color: 'var(--d-warn)' }]} table={table}>
      {body}
    </ChartFrame>
  );
}

export function TopCandidates({ sizing }) {
  const top = sizing?.top;
  if (!Array.isArray(top) || top.length === 0) return null;
  return (
    <section className="mfs-panel" aria-labelledby="mfs-top5">
      <h3 id="mfs-top5">Top candidates by NPV</h3>
      <div className="mfs-table-wrap">
        <table className="mfs-table">
          <caption>Top {top.length} candidate designs (USD; NPV at engine cost basis)</caption>
          <thead><tr><th scope="col">Rank</th><th scope="col">PV (kWdc)</th><th scope="col">Battery (kWh usable)</th><th scope="col">NPV (USD)</th><th scope="col">Capex (USD)</th><th scope="col">Survival (%)</th><th scope="col">Meets goal</th></tr></thead>
          <tbody>
            {top.map((c, i) => (
              <tr key={i}><th scope="row">{c.rank ?? i + 1}</th><td>{group(c.design?.pv?.kwdc, 0)}</td><td>{group(c.design?.bess?.kwh_usable, 0)}</td><td>{usd(c.npv_usd)}</td><td>{usd(c.capex_usd)}</td><td>{group(c.fraction_survived * 100, 1)}</td><td>{c.meets_goal ? 'yes' : 'no'}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
