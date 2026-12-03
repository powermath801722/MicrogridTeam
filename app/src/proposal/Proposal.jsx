// Branded feasibility proposal (owner: proposal-export-engineer). ADR 0002 section 6; REQ-PRO-01..05.
// Reads the Result only. Engine numbers are displayed through format.js, never computed here; the only arithmetic is
// pricing.js (markup, contingency, display rounding). Every string is a React text node (no dangerouslySetInnerHTML).
import React, { useMemo, useState } from 'react';
import './print.css';
import * as FINANCE from '../engine/finance.js';
import { buildProposalCopy, DISCLAIMER } from './copy.js';
import {
  formatAssumptionValue, formatKw, formatKwh, formatPct, formatTonnes, formatUsd, formatYears, resolveResultKey,
} from './format.js';
import {
  CONTINGENCY_DEFAULT, CONTINGENCY_MAX, MARKUP_DEFAULT, MARKUP_MAX, incentiveLine, priceLines, validateContingency, validateMarkup,
} from './pricing.js';
import { sanitizeBranding } from './branding.js';
import { BANNERS, LABELS, APP_NAME } from '../content/ui.js';
import { ENGINEERING_STUDIES_REQUIRED, NOT_ADVICE_LONG, QUALIFIED_REVIEWERS } from '../content/disclaimers.js';
import * as RESOURCES from '../data/resources.js';
import { codeItemsFor } from '../content/codes.js';
import { warnItems, coverStampLines, placeWarnings, codeFlags } from './warnings.js';
import { SurvivalChart } from '../charts/Charts.jsx';
import '../charts/charts.css';

// Status lookup: the full map (every S-id) when resources.js provides it, else the Resources-page sources.
const sourceStatus = (id) => RESOURCES.SOURCE_STATUS_ALL?.[id]
  ?? (RESOURCES.DATA_SOURCES ?? []).find((s) => s.id === id)?.status
  ?? (id === 'user' || id === 'quote' ? id : 'not rated');

const WarnNote = ({ w }) => <span className="mp-claim-warn" data-warning-code={w.code}>{`Warning ${w.code}: ${w.message}`}</span>;

const DEADLINE_RE = /December 31, 2027/;
const Claim = ({ claim, warns = [], hideDeadline = false }) => (
  <li className="mp-claim" data-result-key={claim.resultKey}>
    <span className="mp-claim-text">{claim.text}</span>
    {claim.caveat && !(hideDeadline && DEADLINE_RE.test(claim.caveat)) ? <span className="mp-caveat">{claim.caveat}</span> : null}
    {warns.map((w, i) => <WarnNote key={`${w.code}-${i}`} w={w} />)}
  </li>
);

function CopySection({ section, children, first, placed, hideDeadline }) {
  return (
    <section className={`mp-section${first ? ' mp-first' : ''}`} id={`mp-${section.id}`} aria-labelledby={`mp-${section.id}-h`}>
      <h2 id={`mp-${section.id}-h`}>{section.heading}</h2>
      {section.paragraphs.map((p, i) => <p key={i}>{p}</p>)}
      {section.claims.length ? <ul className="mp-claims">{section.claims.map((c, i) => <Claim key={`${c.resultKey}-${i}`} claim={c} hideDeadline={hideDeadline} warns={placed?.get(`${section.id}:${i}`)} />)}</ul> : null}
      {children}
    </section>
  );
}

function Table({ caption, head, rows, className = '' }) {
  return (
    <table className={`mp-table ${className}`}>
      <caption>{caption}</caption>
      <thead><tr>{head.map((h, i) => <th key={i} scope="col">{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => (j === 0 ? <th key={j} scope="row">{c}</th> : <td key={j}>{c}</td>))}</tr>)}</tbody>
    </table>
  );
}

function PricingTable({ priced, itc, note, isoInControls }) {
  const rows = priced.lines.map((l) => {
    const inCtl = isoInControls && l.id === 'isolation_device' && !l.cost_usd;
    return [
      l.label, l.basis.label, l.basis.kind === 'benchmark' && l.benchmark_year != null ? String(l.benchmark_year) : 'n/a',
      inCtl ? 'included in controls' : formatUsd(l.cost_usd), inCtl ? 'included in controls' : formatUsd(l.price_display_usd),
    ];
  });
  return (
    <div className="mp-block">
      <h3>Itemised installed price</h3>
      {note ? <p className="mp-cost-basis">{note}</p> : null}
      <p>
        {`Price per line is the engine cost plus a markup of ${formatPct(priced.markup)}; lines are rounded half-up to $100 (to $10 under $10,000) and the total is the sum of the rounded lines. `}
        Each line shows its basis: a benchmark with its source, a vendor quote, or a user assumption.
      </p>
      <Table caption="Installed price by line" head={['Item', 'Basis', 'Benchmark year', 'Engine cost', 'Price']} rows={rows} className="mp-pricing" />
      <p className="mp-total"><strong>{`Total price (sum of rounded lines): ${formatUsd(priced.total_display_usd)}`}</strong></p>
      <p className="mp-itc-line">{`${itc.label}: ${formatUsd(itc.amount_usd)}`}</p>
    </div>
  );
}

function EconomicsTable({ fin, customer }) {
  const at = customer ? 'at the proposed price' : 'at the engine cost basis';
  const src = customer ?? fin ?? {};
  const rows = [
    [`Net present value ${at}`, formatUsd(src.npv_usd)],
    [`Internal rate of return ${at}`, src.irr == null ? 'n/a' : formatPct(src.irr)],
    [`Simple payback ${at}`, formatYears(src.simple_payback_years)],
    [`Discounted payback ${at}`, formatYears(src.discounted_payback_years)],
  ];
  if (customer) rows.push(['Net present value at the engine cost basis (before contingency and markup)', formatUsd(fin?.npv_usd)]);
  return (
    <div className="mp-block" data-testid="economics-table" data-basis={customer ? 'proposed_price' : 'cost_basis'}>
      <Table caption={customer ? 'Economics at the proposed price' : 'Economics at the engine cost basis'} head={['Measure', 'Estimate']} rows={rows} className="mp-economics" />
    </div>
  );
}

function PriceSettings({ markupText, setMarkupText, contText, setContText, mErr, cErr }) {
  return (
    <fieldset className="mp-settings mp-no-print">
      <legend>Pricing inputs (screen only)</legend>
      <div className="mp-field">
        <label htmlFor="mp-markup">Markup (%, 0 to 40)</label>
        <input id="mp-markup" inputMode="decimal" value={markupText} onChange={(e) => setMarkupText(e.target.value)} aria-invalid={mErr ? 'true' : 'false'} aria-describedby="mp-markup-e" />
        <span id="mp-markup-e" role="alert" className="mp-error">{mErr ?? ''}</span>
      </div>
      <div className="mp-field">
        <label htmlFor="mp-cont">Contingency (% of cost lines, 0 to 30)</label>
        <input id="mp-cont" inputMode="decimal" value={contText} onChange={(e) => setContText(e.target.value)} aria-invalid={cErr ? 'true' : 'false'} aria-describedby="mp-cont-e" />
        <span id="mp-cont-e" role="alert" className="mp-error">{cErr ?? ''}</span>
      </div>
    </fieldset>
  );
}

const pctToFraction = (t) => (String(t).trim() === '' ? NaN : Number(t) / 100);

export default function Proposal({ result, assumptions, branding }) {
  const b = useMemo(() => sanitizeBranding(branding), [branding]);
  const [markupText, setMarkupText] = useState(String(MARKUP_DEFAULT * 100));
  const [contText, setContText] = useState(String(CONTINGENCY_DEFAULT * 100));

  const mv = validateMarkup(pctToFraction(markupText));
  const cv = validateContingency(pctToFraction(contText));
  // Invalid input is rejected: the last valid default is used for the priced table until the field is corrected.
  const markup = mv.ok ? mv.value : MARKUP_DEFAULT;
  const contingency = cv.ok ? cv.value : CONTINGENCY_DEFAULT;

  const priced = useMemo(() => (result ? priceLines(result.finance?.capex_lines ?? [], markup, { contingency }) : null), [result, markup, contingency]);
  // Economics from the customer's position at the proposed price (D-v2-2). Any failure falls back to the engine cost basis.
  const customerFinance = useMemo(() => {
    if (!result || !priced || typeof FINANCE.financeAtPrice !== 'function') return null;
    try {
      const priced_lines = priced.lines.map((l) => ({ key: l.id, price_usd: l.price_display_usd }));
      const f = FINANCE.financeAtPrice(result, priced_lines);
      return f && f.basis === 'proposed_price' ? f : null;
    } catch { return null; }
  }, [result, priced]);
  const copy = useMemo(() => {
    if (!result) return null;
    return customerFinance ? buildProposalCopy(result, assumptions, { customerFinance }) : buildProposalCopy(result, assumptions);
  }, [result, assumptions, customerFinance]);

  if (!result || !copy) return <p role="status">{'No result to build a proposal from.'}</p>;

  const itcBase = incentiveLine(result);
  const itc = customerFinance
    ? { ...itcBase, amount_usd: Number.isFinite(customerFinance.itc_usd) ? customerFinance.itc_usd : null, label: `${itcBase.label}, at the proposed price` }
    : { ...itcBase, label: `${itcBase.label}, at the engine cost basis` };
  const byId = Object.fromEntries(copy.sections.map((s) => [s.id, s]));
  const get = (k) => resolveResultKey(result, k);
  const codes = codeItemsFor(codeFlags(result)).map((it) => ({ title: it.title, body: it.summary }));
  const warns = warnItems(result);
  const placed = placeWarnings(copy.sections, warns);
  const stamp = coverStampLines(result);
  const bannerOn = get('finance.itc.deadline_banner') === true;
  const screening = get('labels.screening') === true;
  const styleVars = { '--mp-accent': b.accent_color, '--mp-accent-text': b.accent_text };

  const perfRows = [
    ['Annual site load', formatKwh(get('annual.load_kwh'))],
    ['Annual solar production', formatKwh(get('annual.pv_kwh'))],
    ['Annual grid import', formatKwh(get('annual.import_kwh'))],
    ['Annual grid export', formatKwh(get('annual.export_kwh'))],
    ['Annual battery discharge', formatKwh(get('annual.bess_discharge_kwh'))],
    ['Annual generator output', formatKwh(get('annual.genset_kwh'))],
    ['Estimated utility bill before the project', formatUsd(get('annual.bill_before_usd'))],
    ['Estimated utility bill with the project', formatUsd(get('annual.bill_after_usd'))],
    ['Peak demand', formatKw(get('annual.peak_kw'))],
  ];
  const designRows = [
    ['Solar array (DC)', formatKw(get('design.pv.kwdc'))],
    ['Battery usable energy', formatKwh(get('design.bess.kwh_usable'))],
    ['Battery power', formatKw(get('design.bess.kw'))],
    ['Generator rating', formatKw(get('design.genset.rated_kw'))],
    ['Battery siting', String(get('design.bess.siting') ?? 'n/a')],
  ];
  const provenance = Array.isArray(result.provenance) ? result.provenance : [];
  const avoidedOk = get('emissions.avoided.available') === true && typeof get('emissions.avoided.avoided_kg_co2e') === 'number';
  const emRows = [
    [get('emissions.location_based.method_label') ?? 'Location-based', formatTonnes(get('emissions.location_based.before_kg_co2e')), formatTonnes(get('emissions.location_based.after_kg_co2e')), LABELS.notApplicable],
    [get('emissions.avoided.method_label') ?? 'Estimated avoided (eGRID non-baseload)', LABELS.notApplicable, LABELS.notApplicable,
      avoidedOk ? formatTonnes(get('emissions.avoided.avoided_kg_co2e')) : LABELS.notAvailable],
    ['On-site generator combustion (change from the existing site)', formatTonnes(get('emissions.onsite_before_kg_co2')), formatTonnes(get('emissions.onsite_after_kg_co2')), formatTonnes(get('emissions.onsite_delta_kg_co2'))],
  ];
  const screeningLine = copy.screeningLine ?? BANNERS.screening;
  const tierLabel = copy.dataTier?.label ?? String(get('labels.load_tier'));
  const studies = Array.isArray(copy.engineeringStudies) && copy.engineeringStudies.length ? copy.engineeringStudies : null;
  const resilienceCaveat = copy.sectionCaveats?.resilience;

  const renderCopy = (id, children, first) => (byId[id] ? <CopySection key={id} section={byId[id]} first={first} placed={placed} hideDeadline={id === 'incentives' && bannerOn}>{children}</CopySection> : null);

  return (
    <div className="mp-root" style={styleVars}>
      <div className="mp-toolbar mp-no-print">
        <button type="button" className="mp-print-btn" onClick={() => window.print()}>Download PDF</button>
        <span className="mp-hint">{'Opens the print dialog; choose "Save as PDF". Nothing is uploaded.'}</span>
        <PriceSettings markupText={markupText} setMarkupText={setMarkupText} contText={contText} setContText={setContText}
          mErr={mv.ok ? null : mv.error} cErr={cv.ok ? null : cv.error} />
        {!b.accent_valid ? <p role="alert" className="mp-error">Accent colour must be a hex value like #1f5fbf; the default is used.</p> : null}
      </div>

      <article className="mp-doc" aria-label="Feasibility proposal">
        <header className="mp-cover mp-section mp-first" id="mp-cover">
          <div className="mp-brand">
            {b.logo_data_url ? <img className="mp-logo" src={b.logo_data_url} alt={b.company_name ? `${b.company_name} logo` : 'Company logo'} /> : null}
            <span className="mp-logo-text">{b.logo_text || b.company_name || APP_NAME}</span>
          </div>
          <h1>{byId.cover?.heading ?? 'Microgrid feasibility study'}</h1>
          <p className="mp-sub">{get('site.name')}</p>
          <dl className="mp-meta">
            {b.company_name ? <><dt>Prepared by</dt><dd>{b.company_name}</dd></> : null}
            <dt>Prepared for</dt><dd>{b.prepared_for || 'Not specified'}</dd>
            {b.date_iso ? <><dt>Date</dt><dd>{b.date_iso}</dd></> : null}
            <dt>Load data tier</dt><dd>{tierLabel}</dd>
          </dl>
          {stamp.map((t, i) => <p key={i} className="mp-stamp" data-testid="cover-stamp" role="note">{t}</p>)}
          {screening || result.site?.synthetic ? <p className="mp-banner mp-banner-warn" data-testid="screening-banner">{screeningLine}</p> : null}
          {byId.cover?.paragraphs.map((p, i) => <p key={i}>{p}</p>)}
          <p className="mp-disclaimer" data-testid="cover-disclaimer">{DISCLAIMER}</p>
        </header>

        {renderCopy('executive_summary')}
        {renderCopy('site_and_load', (
          <Table caption="Site" head={['Item', 'Value']} rows={[
            ['Site', String(get('site.name') ?? 'n/a')],
            ['Grid emissions subregion', String(get('site.egrid_subregion') ?? 'n/a')],
            ['Load year', String(get('site.year') ?? 'n/a')],
          ]} />
        ))}
        {renderCopy('recommended_system', <Table caption="System design as simulated" head={['Component', 'Value']} rows={designRows} />)}

        <section className="mp-section" id="mp-performance" aria-labelledby="mp-performance-h">
          <h2 id="mp-performance-h">Performance</h2>
          <p>Annual results of the hourly simulation of the design above. All values are estimates from the engine.</p>
          <Table caption="Simulated annual performance" head={['Measure', 'Estimate']} rows={perfRows} />
        </section>

        {renderCopy('resilience', (
          <>
            {resilienceCaveat ? <p className="mp-caveat mp-section-caveat" data-testid="resilience-caveat">{resilienceCaveat}</p> : null}
            <div className="mp-chart"><SurvivalChart result={result} /></div>
          </>
        ))}
        {renderCopy('economics', (
          <>
            <EconomicsTable fin={result.finance} customer={customerFinance} />
            <PricingTable priced={priced} itc={itc} note={copy.costBasisNote} isoInControls={(result.warnings ?? []).some((w) => w.code === 'ISOLATION_DEVICE_IN_CONTROLS')} />
          </>
        ))}
        {renderCopy('incentives', bannerOn ? <p className="mp-banner mp-banner-deadline" role="note">{BANNERS.itcDeadline}</p> : null)}
        {renderCopy('emissions', (
          <Table caption="Emissions by method (tonnes CO2e per year)" head={['Method', 'Before', 'After', 'Estimate or change']} rows={emRows} />
        ))}

        {renderCopy('codes_and_standards', codes.length ? (
          <ul className="mp-codes">{codes.map((c, i) => <li key={i}><strong>{c.title}</strong>{c.body ? ` ${c.body}` : ''}</li>)}</ul>
        ) : null)}
        {renderCopy('bess_fire_safety')}

        <section className="mp-section" id="mp-engineering_studies" aria-labelledby="mp-engineering_studies-h">
          <h2 id="mp-engineering_studies-h">Engineering studies still required</h2>
          {studies ? (
            <ul className="mp-studies" data-testid="engineering-studies">
              {studies.map((x, i) => <li key={i}><strong>{x.title}</strong>{x.text ? ` ${x.text}` : ''}</li>)}
            </ul>
          ) : <p>{ENGINEERING_STUDIES_REQUIRED}</p>}
          <Table caption="Who must confirm what" head={['Reviewer', 'Covers']}
            rows={Object.values(QUALIFIED_REVIEWERS).map((r) => [r.reviewer, r.covers])} />
        </section>

        {renderCopy('assumptions_and_sources', (
          <div className="mp-block">
            <Table caption="Assumptions used, with unit and source" head={['Assumption', 'Value', 'Unit', 'Source', 'Status']}
              rows={provenance.map((p) => [
                String(p.label ?? p.key),
                typeof p.value === 'number' ? formatAssumptionValue(p.value) : String(p.value ?? LABELS.notApplicable),
                String(p.unit ?? ''),
                String(p.source ?? 'not stated'),
                sourceStatus(p.source),
              ])} className="mp-provenance" />
            <p className="mp-note" data-testid="assumptions-screening">{`${screening || result.site?.synthetic ? `${screeningLine} ` : ''}Load data: ${tierLabel}.${copy.dataTier?.note ? ` ${copy.dataTier.note}` : ''}`}</p>
            <p className="mp-note">Status key: H verified against a primary source; M secondary source; V unverified. User and quote entries carry no source status.</p>
          </div>
        ))}
        <section className="mp-section" id="mp-warnings" aria-labelledby="mp-warnings-h">
          <h2 id="mp-warnings-h">Warnings and limitations</h2>
          {warns.length === 0 ? <p>The engine raised no warnings for this design.</p> : (
            <>
              <p>The engine raised the following warnings. Each is shown as stated by the engine and may qualify the figures above.</p>
              <ul className="mp-warn-list">
                {warns.map((w, i) => (
                  <li key={`${w.code}-${i}`} data-warning-code={w.code}>
                    <strong>{w.code}</strong>{`: ${w.message}`}
                    {w.result_key ? <span className="mp-caveat">{`Applies to: ${w.result_key}`}</span> : null}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
        {renderCopy('next_steps')}

        <section className="mp-section" id="mp-disclaimers" aria-labelledby="mp-disclaimers-h">
          <h2 id="mp-disclaimers-h">Disclaimers</h2>
          <p className="mp-disclaimer">{DISCLAIMER}</p>
          <p>{NOT_ADVICE_LONG}</p>
        </section>
      </article>

      <footer className="mp-print-footer" aria-hidden="true">{DISCLAIMER}</footer>
    </div>
  );
}
