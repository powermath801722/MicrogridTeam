import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import Proposal from './Proposal.jsx';
import { DISCLAIMER } from './copy.js';
import { sanitizeBranding } from './branding.js';
import { makeFixtureResult } from '../content/fixture-result.js';
import { scanBanned } from '../content/banned.js';

const copyExtra = vi.hoisted(() => ({ v: {} }));
vi.mock('./copy.js', async (orig) => {
  const m = await orig();
  return { ...m, buildProposalCopy: (...a) => ({ ...m.buildProposalCopy(...a), ...copyExtra.v }) };
});
const fin = vi.hoisted(() => ({ fn: undefined }));
vi.mock('../engine/finance.js', async (orig) => {
  const m = await orig();
  return { ...m, financeAtPrice: (...a) => (fin.fn ? fin.fn(...a) : undefined) };
});
// Stub customer finance: NPV falls $1 for every $1 of price above a fixed $1,000,000 (deterministic, test-only).
const stubFin = (_r, lines) => {
  const total = lines.reduce((s, l) => s + l.price_usd, 0);
  return { basis: 'proposed_price', capex_total_usd: total, itc_usd: 1, npv_usd: 2000000 - total, irr: 0.05, simple_payback_years: 12, discounted_payback_years: 15 };
};
afterEach(() => { cleanup(); copyExtra.v = {}; fin.fn = undefined; });
const A = { itc: { feoc_attested: false } };
const B = { company_name: 'Acme Power', logo_data_url: null, accent_color: '#1f5fbf', prepared_for: 'City Hall', date_iso: '2026-12-01' };
const capex = [
  { id: 'pv', label: 'Solar PV', qty: 412.5, qty_unit: 'kWdc', cost_usd: 742500, source: 'S16', benchmark_year: 2024, itc_tech: 'solar' },
  { id: 'bess', label: 'Battery', qty: 987.5, qty_unit: 'kWh', cost_usd: 543125, source: 'quote', benchmark_year: null, itc_tech: 'storage' },
];
const withCapex = (r) => { r.finance.capex_lines = capex; r.provenance = [{ key: 'assumptions.discount_rate', label: 'Discount rate', value: 0.07, unit: 'fraction', source: 'S18' }]; return r; };

describe('Proposal', () => {
  it('renders every section for the fixture, with the disclaimer on the cover and in the print footer', () => {
    const { container } = render(<Proposal result={withCapex(makeFixtureResult())} assumptions={A} branding={B} />);
    for (const id of ['cover', 'executive_summary', 'site_and_load', 'recommended_system', 'performance', 'resilience', 'economics', 'incentives',
      'emissions', 'codes_and_standards', 'bess_fire_safety', 'engineering_studies', 'assumptions_and_sources', 'next_steps', 'disclaimers']) {
      expect(container.querySelector(`#mp-${id}`), id).not.toBeNull();
    }
    expect(within(container.querySelector('#mp-cover')).getByText(DISCLAIMER)).toBeTruthy();
    expect(container.querySelector('.mp-print-footer').textContent).toBe(DISCLAIMER);
    expect(container.querySelector('.mp-doc').textContent).toContain('Acme Power');
  });
  it('shows the deadline banner, the ITC on its own line and a basis on every priced line', () => {
    const { container } = render(<Proposal result={withCapex(makeFixtureResult())} assumptions={A} branding={B} />);
    expect(container.querySelector('.mp-banner-deadline').textContent).toMatch(/December 31, 2027/);
    expect(container.querySelector('.mp-itc-line').textContent).toMatch(/subject to eligibility.*\$480,000/);
    const rows = [...container.querySelectorAll('.mp-pricing tbody tr')];
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toMatch(/Benchmark \[S16\]/);
    expect(rows[1].textContent).toMatch(/Quote/);
    expect(container.querySelector('.mp-total').textContent).toMatch(/\$1,478,500/);
  });
  it('rejects markup outside 0-40% and keeps the default price', () => {
    const { container } = render(<Proposal result={withCapex(makeFixtureResult())} assumptions={A} branding={B} />);
    const before = container.querySelector('.mp-total').textContent;
    fireEvent.change(screen.getByLabelText(/Markup/), { target: { value: '41' } });
    expect(container.querySelector('#mp-markup-e').textContent).toMatch(/between 0% and 40%/);
    expect(container.querySelector('.mp-total').textContent).toBe(before);
    fireEvent.change(screen.getByLabelText(/Markup/), { target: { value: '0' } });
    expect(container.querySelector('.mp-total').textContent).toMatch(/\$1,285,600/);
  });
  it('Download PDF calls window.print and does no network', () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    const fetchSpy = vi.fn(); vi.stubGlobal('fetch', fetchSpy);
    render(<Proposal result={withCapex(makeFixtureResult())} assumptions={A} branding={B} />);
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    expect(print).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
  it('the screening banner shows for the synthetic tier; no banned phrases anywhere', () => {
    const { container } = render(<Proposal result={withCapex(makeFixtureResult({ tier: 'synthetic' }))} assumptions={A} branding={B} />);
    expect(container.querySelector('#mp-cover').textContent).toMatch(/Screening estimate/);
    expect(scanBanned(container.textContent)).toEqual([]);
  });
  it('renders branding as text only: markup in names is inert and a bad colour falls back', () => {
    const evil = { ...B, company_name: '<img src=x onerror=alert(1)>', logo_text: '<script>alert(1)</script>', accent_color: 'red; background:url(//x)', prepared_for: '<b>x</b>' };
    const { container } = render(<Proposal result={withCapex(makeFixtureResult())} assumptions={A} branding={evil} />);
    expect(container.querySelector('.mp-doc img[src="x"]')).toBeNull();
    expect(container.querySelector('.mp-doc script')).toBeNull();
    expect(container.querySelector('.mp-cover b')).toBeNull();
    expect(container.querySelector('.mp-logo-text').textContent).toBe('<script>alert(1)</script>');
    expect(container.querySelector('.mp-root').getAttribute('style')).toContain('#1f5fbf');
    expect(container.querySelector('[role="alert"].mp-error:not(#mp-markup-e):not(#mp-cont-e)')).not.toBeNull();
  });
  it('omits the fire-safety section for a site without a battery and still renders', () => {
    const r = withCapex(makeFixtureResult()); r.design.bess.kw = 0;
    const { container } = render(<Proposal result={r} assumptions={A} branding={B} />);
    expect(container.querySelector('#mp-bess_fire_safety')).toBeNull();
  });
  it('shows a status line when there is no result', () => {
    render(<Proposal result={null} assumptions={A} branding={B} />);
    expect(screen.getByRole('status')).toBeTruthy();
  });
});

describe('fix round regressions', () => {
  const W = (code, result_key, severity = 'warn') => ({ code, severity, module: 'finance', message: `msg ${code}`, ...(result_key ? { result_key } : {}) });
  it('REG Ruth-F-1 warnings section lists every warn item, placed by result_key; info items are omitted', () => {
    const r = withCapex(makeFixtureResult());
    r.warnings = [W('ITC_FEOC_REQUIRED', 'finance.itc'), W('FUEL_PRICE_MISSING', 'finance.cashflows'), W('NO_KEY'), W('JUST_INFO', null, 'info')];
    const { container } = render(<Proposal result={r} assumptions={A} branding={B} />);
    const sec = container.querySelector('#mp-warnings');
    expect(sec.querySelector('h2').textContent).toBe('Warnings and limitations');
    expect([...sec.querySelectorAll('li')].map((li) => li.getAttribute('data-warning-code'))).toEqual(['ITC_FEOC_REQUIRED', 'FUEL_PRICE_MISSING', 'NO_KEY']);
    const inline = container.querySelector('#mp-incentives .mp-claim-warn');
    expect(inline.textContent).toMatch(/ITC_FEOC_REQUIRED: msg ITC_FEOC_REQUIRED/);
    expect(container.textContent).not.toMatch(/JUST_INFO/);
  });
  it('REG Ruth-F-1 cover stamp appears for BESS_PACK_PRICE or DEGRADATION_OFF only', () => {
    const r = withCapex(makeFixtureResult());
    const none = render(<Proposal result={r} assumptions={A} branding={B} />);
    expect(none.container.querySelector('[data-testid="cover-stamp"]')).toBeNull();
    cleanup();
    const r2 = withCapex(makeFixtureResult());
    r2.warnings = [W('BESS_PACK_PRICE', 'finance.capex_lines'), W('DEGRADATION_OFF', null)];
    const { container } = render(<Proposal result={r2} assumptions={A} branding={B} />);
    expect(container.querySelectorAll('#mp-cover [data-testid="cover-stamp"]').length).toBeGreaterThan(0);
  });
  it('REG Grace-F-14 codes are filtered by design flags', () => {
    const r = withCapex(makeFixtureResult()); r.design.genset.rated_kw = 0; r.design.bess.kw = 0; r.design.pv.kwdc = 0;
    const { container } = render(<Proposal result={r} assumptions={A} branding={B} />);
    const t = container.querySelector('.mp-codes').textContent;
    expect(t).not.toMatch(/UL 9540A/);
    expect(t).not.toMatch(/CS-14|emergency generator needs an NFPA 110 Level/);
    expect(t).toMatch(/FERC Order No. 2222/);
    cleanup();
    const full = render(<Proposal result={withCapex(makeFixtureResult())} assumptions={A} branding={B} />);
    expect(full.container.querySelector('.mp-codes').textContent).toMatch(/UL 9540A/);
  });
  it('REG Ruth-F-7 pricing table shows the benchmark year', () => {
    const { container } = render(<Proposal result={withCapex(makeFixtureResult())} assumptions={A} branding={B} />);
    expect([...container.querySelectorAll('.mp-pricing thead th')].map((t) => t.textContent)).toContain('Benchmark year');
    const rows = [...container.querySelectorAll('.mp-pricing tbody tr')];
    expect(rows[0].textContent).toMatch(/2024/);
    expect(rows[1].querySelectorAll('td')[1].textContent).toBe('n/a');
  });
  it('REG Mei-note chart theme variables resolve inside .mp-root', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync(`${process.cwd()}/src/proposal/print.css`, 'utf8');
    const block = css.match(/\.mp-root \{[^}]*--d-pv[^}]*\}/);
    expect(block).not.toBeNull();
    for (const v of ['--d-fg', '--d-pv', '--d-bess', '--d-grid', '--d-genset', '--d-load', '--d-before', '--d-after', '--d-ok', '--d-warn', '--d-bad']) expect(block[0]).toContain(`${v}:`);
  });
});

describe('v1-feedback regressions (proposal rendering)', () => {
  const tampa = () => { const r = withCapex(makeFixtureResult({ tier: 'synthetic' })); r.provenance.push(
    { key: 'a.fade', label: 'Battery cycle fade per full equivalent cycle', value: 0.000035, unit: 'fraction', source: 'S35' },
    { key: 'a.x', label: 'Entered by user', value: 5, unit: 'kW', source: 'user' }); return r; };
  const count = (hay, needle) => hay.split(needle).length - 1;
  it('REG v1-feedback #7 one cover banner and one Assumptions line, no repeated screening text', () => {
    const { container } = render(<Proposal result={tampa()} assumptions={A} branding={B} />);
    expect(container.querySelectorAll('#mp-cover .mp-banner')).toHaveLength(1);
    expect(container.querySelectorAll('.mp-banner-warn')).toHaveLength(1);
    expect(count(container.textContent, 'Screening estimate: load data is not utility interval data.')).toBeLessThanOrEqual(2);
    expect(container.querySelector('[data-testid="assumptions-screening"]')).not.toBeNull();
  });
  it('REG v1-feedback #8 resilience caveat shown once, under the Resilience heading', () => {
    copyExtra.v = { sectionCaveats: { resilience: 'ONE-TIME RESILIENCE CAVEAT.' } };
    const { container } = render(<Proposal result={tampa()} assumptions={A} branding={B} />);
    expect(count(container.textContent, 'ONE-TIME RESILIENCE CAVEAT.')).toBe(1);
    expect(container.querySelector('#mp-resilience [data-testid="resilience-caveat"]')).not.toBeNull();
  });
  it('REG v1-feedback #9 data tier label appears on the cover and in Assumptions, claims carry no tag', () => {
    const { container } = render(<Proposal result={tampa()} assumptions={A} branding={B} />);
    expect(container.textContent).not.toMatch(/\[synthetic\]/);
    expect(container.querySelector('.mp-tier')).toBeNull();
    expect(container.querySelector('#mp-cover .mp-meta').textContent).toMatch(/Load data tier/);
    expect(container.querySelector('#mp-assumptions_and_sources [data-testid="assumptions-screening"]').textContent).toMatch(/Load data:/);
  });
  it('REG v1-feedback #10 engineering studies section lists the studies once', () => {
    const { container } = render(<Proposal result={tampa()} assumptions={A} branding={B} />);
    const sec = container.querySelector('#mp-engineering_studies');
    expect(sec.querySelectorAll('h2')).toHaveLength(1);
    cleanup();
    const titles = ['Protection coordination', 'Arc-flash', 'Short-circuit', 'Stability', 'Interconnection impact', 'Structural'];
    copyExtra.v = { engineeringStudies: titles.map((title) => ({ title, text: `${title} study text.` })) };
    const { container: c2 } = render(<Proposal result={tampa()} assumptions={A} branding={B} />);
    expect(c2.querySelectorAll('#mp-engineering_studies [data-testid="engineering-studies"] li')).toHaveLength(6);
    expect(count(c2.textContent, 'Arc-flash study text.')).toBe(1);
    expect(c2.querySelectorAll('#mp-engineering_studies')).toHaveLength(1);
  });
  it('REG v1-feedback #11 Prepared for shows Not specified when blank, never the site name', () => {
    const r = tampa();
    const { container } = render(<Proposal result={r} assumptions={A} branding={{ ...B, prepared_for: '' }} />);
    const dds = [...container.querySelectorAll('#mp-cover dt')].find((d) => d.textContent === 'Prepared for');
    expect(dds.nextSibling.textContent).toBe('Not specified');
    expect(dds.nextSibling.textContent).not.toBe(r.site.name);
    cleanup();
    const again = render(<Proposal result={r} assumptions={A} branding={{ ...B, prepared_for: 'City Hall' }} />);
    expect([...again.container.querySelectorAll('#mp-cover dd')].map((d) => d.textContent)).toContain('City Hall');
  });
  it('REG v1-feedback #12 assumptions keep precision and every S-id has a status', () => {
    const { container } = render(<Proposal result={tampa()} assumptions={A} branding={B} />);
    const rows = [...container.querySelectorAll('.mp-provenance tbody tr')].map((tr) => tr.textContent);
    expect(rows.find((t) => /cycle fade/.test(t))).toMatch(/0\.000035/);
    expect(container.querySelector('.mp-provenance').textContent).not.toMatch(/not shown/);
    expect(rows.find((t) => /Entered by user/.test(t))).toMatch(/user$/);
    expect(rows.find((t) => /Discount rate/.test(t))).toMatch(/0\.07/);
  });
  it('REG v1-feedback #14 emissions table has location-based, avoided and on-site rows; avoided is never the grid average', () => {
    const r = withCapex(makeFixtureResult({ avoided: false }));
    const { container } = render(<Proposal result={r} assumptions={A} branding={B} />);
    const rows = [...container.querySelectorAll('#mp-emissions table tbody tr')].map((tr) => tr.textContent);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatch(/Location-based/);
    expect(rows[1]).toMatch(/avoided.*not available/);
    expect(rows[2]).toMatch(/On-site generator/);
    expect(rows[1]).not.toMatch(/\d+(\.\d)? t/);
    cleanup();
    const ok = makeFixtureResult(); withCapex(ok);
    const again = render(<Proposal result={ok} assumptions={A} branding={B} />);
    expect([...again.container.querySelectorAll('#mp-emissions table tbody tr')][1].textContent).toMatch(/282 t/);
  });
});

describe('v1-feedback red-team wave 3', () => {
  it('REG v1-feedback red F-6 emissions caption names all methods', () => {
    const { container } = render(<Proposal result={withCapex(makeFixtureResult())} assumptions={A} branding={B} />);
    expect(container.querySelector('#mp-emissions table caption').textContent).toMatch(/^Emissions by method/);
    expect(container.querySelector('#mp-emissions table caption').textContent).not.toMatch(/Location-based emissions by method/);
  });
  it('REG v1-feedback red F-1 deadline banner box shows once; the caveat repeat is dropped when the banner is on', () => {
    const r = withCapex(makeFixtureResult()); r.finance.itc.deadline_banner = true;
    const { container } = render(<Proposal result={r} assumptions={A} branding={B} />);
    expect(container.querySelectorAll('#mp-incentives .mp-banner-deadline')).toHaveLength(1);
    expect(container.querySelectorAll('#mp-incentives .mp-caveat').length === 0
      || ![...container.querySelectorAll('#mp-incentives .mp-caveat')].some((c) => /December 31, 2027/.test(c.textContent))).toBe(true);
  });
  it('REG v1-feedback red F-11 isolation device line says included in controls', () => {
    const r = withCapex(makeFixtureResult());
    r.finance.capex_lines = [...capex, { id: 'isolation_device', label: 'Utility isolation device', qty: 1, qty_unit: 'ea', cost_usd: 0, source: 'user', benchmark_year: null }];
    r.warnings = [{ code: 'ISOLATION_DEVICE_IN_CONTROLS', severity: 'info', module: 'finance', message: 'x' }];
    const { container } = render(<Proposal result={r} assumptions={A} branding={B} />);
    const row = [...container.querySelectorAll('.mp-pricing tbody tr')].find((t) => /isolation/i.test(t.textContent));
    expect(row.textContent).toMatch(/included in controls/);
    expect(row.textContent).not.toMatch(/\$0/);
  });
});

describe('v2.1 proposal economics (D-v2-2)', () => {
  const rowOf = (c, re) => [...c.querySelectorAll('.mp-economics tbody tr')].find((t) => re.test(t.querySelector('th').textContent));
  it('REG v2.1 proposal economics use the proposed price', () => {
    fin.fn = stubFin;
    const { container } = render(<Proposal result={withCapex(makeFixtureResult())} assumptions={A} branding={B} />);
    expect(container.querySelector('[data-testid="economics-table"]').getAttribute('data-basis')).toBe('proposed_price');
    const npv0 = rowOf(container, /^Net present value at the proposed price$/).textContent;
    const basis0 = rowOf(container, /engine cost basis \(before contingency and markup\)/).textContent;
    expect(basis0).toMatch(/\$345,678/);
    expect(container.querySelector('.mp-itc-line').textContent).toMatch(/at the proposed price: \$1$/);
    fireEvent.change(screen.getByLabelText(/Markup/), { target: { value: '0' } });
    const npv1 = rowOf(container, /^Net present value at the proposed price$/).textContent;
    expect(npv1).not.toBe(npv0);
    expect(npv1).toMatch(/\$714,400/);
    expect(rowOf(container, /engine cost basis \(before contingency and markup\)/).textContent).toBe(basis0);
  });
  it('REG v2.1 fallback labels the cost basis', () => {
    fin.fn = () => { throw new Error('boom'); };
    const { container } = render(<Proposal result={withCapex(makeFixtureResult())} assumptions={A} branding={B} />);
    expect(container.querySelector('[data-testid="economics-table"]').getAttribute('data-basis')).toBe('cost_basis');
    const labels = [...container.querySelectorAll('.mp-economics tbody th')].map((t) => t.textContent);
    expect(labels.length).toBeGreaterThan(0);
    for (const l of labels) expect(l).toMatch(/at the engine cost basis/);
    expect(container.querySelector('.mp-economics').textContent).toMatch(/\$345,678/);
    expect(container.querySelector('.mp-cost-basis')).not.toBeNull();
    expect(container.querySelector('.mp-itc-line').textContent).toMatch(/at the engine cost basis: \$480,000$/);
  });
});

describe('sanitizeBranding', () => {
  it('validates colour, logo and date', () => {
    expect(sanitizeBranding({ accent_color: '#ABCDEF' }).accent_color).toBe('#abcdef');
    expect(sanitizeBranding({ accent_color: '#abc' }).accent_color).toBe('#1f5fbf');
    expect(sanitizeBranding({ accent_color: '#abc' }).accent_valid).toBe(false);
    expect(sanitizeBranding({ logo_data_url: 'data:image/svg+xml;base64,PHN2Zz4=' }).logo_data_url).toBeNull();
    expect(sanitizeBranding({ logo_data_url: 'javascript:alert(1)' }).logo_data_url).toBeNull();
    expect(sanitizeBranding({ logo_data_url: 'data:image/png;base64,iVBORw0KGgo=' }).logo_data_url).toMatch(/^data:image\/png/);
    expect(sanitizeBranding({ date_iso: 'tomorrow' }).date_iso).toBe('');
    expect(sanitizeBranding(null).company_name).toBe('');
  });
  it('picks a readable text colour', () => {
    expect(sanitizeBranding({ accent_color: '#000000' }).accent_text).toBe('#ffffff');
    expect(sanitizeBranding({ accent_color: '#ffffff' }).accent_text).toBe('#111111');
  });
});
