// Results dashboard (ADR 0002 §6): <Dashboard result={Result} sizing={Sizing|null} />.
// Renders engine values only. Does not fetch, call the engine, or route.
import React from 'react';
import './charts.css';
import { BANNERS, EMPTY_STATES, LABELS } from '../content/ui.js';
import { CashFlowChart, DispatchChart, EmissionsChart, ParetoChart, PeakDemandChart, SocChart, SurvivalChart, TopCandidates } from './Charts.jsx';
import { group, irr, kgCo2e, pct, usd, usdPerKwh, years } from './format.js';

function Kpi({ id, label, value, note, pass }) {
  return (
    <li className="mfs-kpi" data-testid={`kpi-${id}`} data-pass={pass == null ? undefined : String(pass)}>
      <p className="mfs-kpi-label">{label}</p>
      <p className="mfs-kpi-value">{value}</p>
      {note ? <p className="mfs-kpi-note">{note}</p> : null}
    </li>
  );
}

export function Banners({ result }) {
  const { labels = {}, site = {}, finance = {}, outage = {}, design = {} } = result;
  return (
    <div className="mfs-banners" aria-label="Notices">
      {labels.screening || site.synthetic ? (
        <p className="mfs-banner" data-kind="screening" role="note">
          {site.synthetic ? <>{BANNERS.synthetic} </> : null}
          {labels.screening ? <>{BANNERS.screening} (load data tier: {labels.load_tier})</> : null}
        </p>
      ) : null}
      {outage.genset_dependent ? <p className="mfs-banner" data-kind="genset-spof" role="note">Single point of failure: the outage goal is met only with the generator. Without it, {outage.fraction_survived_without_genset == null ? 'survival is not available' : `${pct(outage.fraction_survived_without_genset, 1)} of outage starts survive`}.</p> : null}
      {outage.grid_forming === false && (design.pv?.kwdc > 0) ? <p className="mfs-banner" data-kind="grid-forming" role="note">PV cannot run during an outage without a grid-forming source (battery inverter or generator); this design has none, so PV is not counted toward outage survival.</p> : null}
      {finance.itc?.deadline_banner ? <p className="mfs-banner" data-kind="deadline" role="note">{BANNERS.itcDeadline}</p> : null}
      {labels.pv_source_label ? <p className="mfs-banner" data-kind="source" role="note">PV source: {labels.pv_source_label}</p> : null}
    </div>
  );
}

export const NPV_BASIS = 'at engine cost basis (before contingency and markup); see the proposal for the customer price';

export function KpiCards({ result }) {
  const f = result.finance || {};
  const a = result.annual || {};
  const o = result.outage || {};
  const e = result.emissions || {};
  const goal = o.goal;
  return (
    <ul className="mfs-kpis" aria-label="Headline results">
      <Kpi id="capex" label="Capex" value={usd(f.capex_total_usd)} />
      <Kpi id="npv" label="Net present value" value={usd(f.npv_usd)} note={[`Basis: ${NPV_BASIS}`, f.resilience_value?.enabled ? `Resilience value kept separate: ${usd(f.resilience_value.npv_usd)}` : null].filter(Boolean).join('. ')} />
      <Kpi id="irr" label="IRR" value={irr(f.irr)} note={`Basis: ${NPV_BASIS}`} />
      <Kpi id="payback" label="Simple payback" value={(f.payback_note === 'no_outlay' ? 'no up-front outlay' : years(f.simple_payback_years))} note={[f.payback_note === 'no_outlay' ? null : `Discounted: ${years(f.discounted_payback_years)}`, `Basis: ${NPV_BASIS}`].filter(Boolean).join('. ')} />
      <Kpi id="lcoe" label="LCOE" value={usdPerKwh(f.lcoe_usd_per_kwh)} />
      <Kpi id="bill" label="Annual bill savings" value={usd(a.bill_savings_usd)} note={`Energy ${usd(a.energy_savings_usd)}; export credit ${usd(a.export_credit_usd)}`} />
      <Kpi id="demand" label="Demand savings (upper bound)" value={usd(a.demand_savings_usd)} note={result.labels?.demand_savings_basis || BANNERS.demandUpperBound} />
      <Kpi id="survival" label={`Outage survival at ${goal?.duration_h ?? o.duration_h} h`} value={pct(o.fraction_survived, 1)}
        note={goal ? `Target ${pct(goal.min_fraction_survived, 0)}: ${goal.pass ? 'goal met' : 'goal not met'}` : null} pass={goal ? goal.pass : undefined} />
      <Kpi id="co2-location" label={e.location_based?.method_label || 'Location-based CO2e'} value={kgCo2e(e.location_based?.after_kg_co2e)} note={`Before: ${kgCo2e(e.location_based?.before_kg_co2e)}`} />
      <Kpi id="co2-avoided" label={e.avoided?.method_label || 'Estimated avoided CO2e'} value={e.avoided?.available ? kgCo2e(e.avoided.avoided_kg_co2e) : LABELS.notAvailable}
        note={e.net_reduction_kg_co2e == null ? null : `Net reduction (avoided minus change in on-site combustion): ${kgCo2e(e.net_reduction_kg_co2e)}`} />
      {Number.isFinite(e.onsite_before_kg_co2) ? <Kpi id="co2-onsite" label="On-site combustion (generator)" value={`After: ${kgCo2e(e.onsite_after_kg_co2)}`} note={`Before: ${kgCo2e(e.onsite_before_kg_co2)}; change: ${kgCo2e(e.onsite_delta_kg_co2)}`} /> : null}
      {o.fraction_survived_without_genset !== undefined ? <Kpi id="survival-no-genset" label="Survival without the generator" value={o.fraction_survived_without_genset == null ? LABELS.notAvailable : pct(o.fraction_survived_without_genset, 1)} note="Same outage starts, generator unavailable" /> : null}
    </ul>
  );
}

export function IncentiveReasons({ result }) {
  const itc = result.finance?.itc;
  if (!itc) return null;
  const block = (title, x) => (x ? (
    <div>
      <h4 style={{ margin: 0 }}>{title}</h4>
      <p style={{ margin: 0 }}>Rate {pct(x.rate, 0)}; credit {usd(x.amount_usd)} on basis {usd(x.basis_usd)}</p>
      {Array.isArray(x.reasons) && x.reasons.length ? <ul aria-label={`${title} eligibility reasons`}>{x.reasons.map((r, i) => <li key={i}><code>{String(r)}</code></li>)}</ul> : <p style={{ margin: 0 }}>No eligibility reasons recorded.</p>}
    </div>
  ) : null);
  return (
    <section className="mfs-panel" aria-labelledby="mfs-itc">
      <h3 id="mfs-itc">Incentive eligibility (estimate, not tax advice; confirm with a qualified tax advisor)</h3>
      <div className="mfs-itc">{block('Solar ITC', itc.solar)}{block('Storage ITC', itc.storage)}</div>
      <p>Total credit: {usd(itc.total_usd)}</p>
    </section>
  );
}

export function Warnings({ warnings }) {
  const list = Array.isArray(warnings) ? warnings : [];
  return (
    <section className="mfs-panel" aria-labelledby="mfs-warn">
      <h3 id="mfs-warn">Warnings ({list.length})</h3>
      {list.length === 0 ? <p>The engine returned no warnings.</p> : (
        <ul className="mfs-warnings">
          {list.map((w, i) => (
            <li key={`${w.code}-${i}`} data-code={w.code}>
              <span className="mfs-sev" data-sev={w.severity}>{w.severity}</span>
              <code>{w.code}</code> ({w.module}): {w.message}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function Dashboard({ result, sizing = null }) {
  if (!result) {
    return <div className="mfs-dash"><div className="mfs-state" role="status">{EMPTY_STATES.noResult}</div></div>;
  }
  if (result.ok === false || result.schema_version !== 'result/1') {
    const errs = Array.isArray(result.errors) ? result.errors : [];
    return (
      <div className="mfs-dash">
        <div className="mfs-state" role="alert">
          The study could not be completed.
          {errs.length ? <ul>{errs.map((er, i) => <li key={i}><code>{er.code}</code>: {er.message}</li>)}</ul> : <> Unrecognised result format.</>}
        </div>
      </div>
    );
  }
  return (
    <div className="mfs-dash" data-testid="dashboard">
      <h2>{result.site?.name ? `Results: ${result.site.name}` : 'Results'}</h2>
      <Banners result={result} />
      <KpiCards result={result} />
      <p className="mfs-takeaway">{BANNERS.demandUpperBound} Figures are estimates for feasibility screening.</p>
      <div className="mfs-chart-grid">
        <DispatchChart result={result} />
        <PeakDemandChart result={result} />
        <SocChart result={result} />
        <CashFlowChart result={result} />
        <SurvivalChart result={result} />
        <EmissionsChart result={result} />
        <ParetoChart sizing={sizing} />
      </div>
      <TopCandidates sizing={sizing} />
      <IncentiveReasons result={result} />
      <Warnings warnings={result.warnings} />
    </div>
  );
}
