import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import Dashboard from './Dashboard.jsx';
import { makeResultFixture, makeSizingFixture } from './fixture.js';
import { group, niceTicks, pct, usd, years } from './format.js';

const TITLES = [
  /Typical-week dispatch/, /Monthly peak demand/, /Battery state of charge/, /Cumulative cash flow/, /Outage survival versus/, /Emissions by method/, /NPV versus outage survival/,
];

describe('formatters', () => {
  it('formats deterministically', () => {
    expect(group(1234567.891, 1)).toBe('1,234,567.9');
    expect(usd(-1234)).toBe('-$1,234');
    expect(pct(0.0873)).toBe('8.7%');
    expect(years(null)).toBe('never within horizon');
    expect(niceTicks(0, 100, 4)).toEqual([0, 25, 50, 75, 100]);
  });
});

describe('Dashboard', () => {
  it('renders every chart without console errors, with title, axis labels and legend', () => {
    const err = vi.spyOn(console, 'error');
    const warn = vi.spyOn(console, 'warn');
    render(<Dashboard result={makeResultFixture()} sizing={makeSizingFixture()} />);
    for (const t of TITLES) expect(screen.getByRole('heading', { name: t })).toBeInTheDocument();
    expect(screen.getAllByRole('img').length).toBeGreaterThanOrEqual(7);
    expect(screen.getByText('Power (kW)')).toBeInTheDocument();
    expect(screen.getByText('Outage duration (hours)')).toBeInTheDocument();
    expect(screen.getByText('Project year')).toBeInTheDocument();
    expect(screen.getAllByRole('list', { name: 'Legend' }).length).toBeGreaterThanOrEqual(6);
    expect(err).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('binds KPI card text to Result fields', () => {
    render(<Dashboard result={makeResultFixture()} />);
    const kpi = (id) => screen.getByTestId(`kpi-${id}`);
    expect(kpi('npv')).toHaveTextContent('$123,456');
    expect(kpi('irr')).toHaveTextContent('8.7%');
    expect(kpi('payback')).toHaveTextContent('11.3 years');
    expect(kpi('lcoe')).toHaveTextContent('$0.123/kWh');
    expect(kpi('capex')).toHaveTextContent('$700,000');
    expect(kpi('survival')).toHaveTextContent('90.0%');
    expect(kpi('survival')).toHaveTextContent('goal not met');
    expect(kpi('demand')).toHaveTextContent(/upper bound/i);
    expect(kpi('co2-avoided')).toHaveTextContent('not available');
  });

  it('shows null IRR, payback and unavailable emissions as the ADR display rules say', () => {
    const r = makeResultFixture();
    r.finance.irr = null; r.finance.simple_payback_years = null;
    render(<Dashboard result={r} />);
    expect(screen.getByTestId('kpi-irr')).toHaveTextContent('n/a');
    expect(screen.getByTestId('kpi-payback')).toHaveTextContent('never within horizon');
    expect(screen.queryByTestId('payback-marker')).toBeNull();
  });

  it('shows the screening banner, ITC deadline banner, reasons and every warning', () => {
    const r = makeResultFixture();
    render(<Dashboard result={r} />);
    expect(screen.getByText(/Screening estimate/)).toBeInTheDocument();
    expect(screen.getByText(/December 31, 2027/)).toBeInTheDocument();
    expect(screen.getByText('PLACED_IN_SERVICE_BEFORE_2028')).toBeInTheDocument();
    expect(screen.getByText('FEOC_NOT_ATTESTED')).toBeInTheDocument();
    for (const w of r.warnings) {
      expect(screen.getByText(w.code)).toBeInTheDocument();
      expect(screen.getByText(new RegExp(w.message))).toBeInTheDocument();
    }
    expect(screen.getByRole('heading', { name: /Warnings \(2\)/ })).toBeInTheDocument();
  });

  it('table toggle is keyboard operable and the table matches the data', async () => {
    const user = userEvent.setup();
    render(<Dashboard result={makeResultFixture()} />);
    const panel = screen.getByRole('heading', { name: /Monthly peak demand/ }).closest('section');
    const btn = within(panel).getByRole('button', { name: 'View data table' });
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    btn.focus();
    await user.keyboard('{Enter}');
    const table = within(panel).getByRole('table');
    expect(within(table).getByText(/Monthly peak demand before and after/)).toBeInTheDocument();
    expect(within(table).getAllByRole('columnheader')[1]).toHaveTextContent('Peak before (kW)');
    expect(within(table).getAllByRole('row')).toHaveLength(13);
    expect(within(table).getByRole('rowheader', { name: 'Jan' })).toBeInTheDocument();
    expect(within(table).getByText('240.0')).toBeInTheDocument();
  });

  it('cash flow table equals Result cumulative values', async () => {
    const user = userEvent.setup();
    const r = makeResultFixture();
    render(<Dashboard result={r} />);
    const panel = screen.getByRole('heading', { name: /Cumulative cash flow/ }).closest('section');
    await user.click(within(panel).getByRole('button', { name: 'View data table' }));
    expect(within(panel).getAllByRole('row')).toHaveLength(r.finance.cashflows.length + 1);
    expect(within(panel).getAllByText('-$700,000').length).toBeGreaterThan(0);
    expect(screen.getByTestId('payback-marker')).toBeInTheDocument();
  });

  it('empty states: no hourly, no sizing, no result', () => {
    const r = makeResultFixture(); r.hourly = null;
    const { unmount } = render(<Dashboard result={r} />);
    expect(screen.getAllByRole('status').some((n) => /Hourly series were not included/.test(n.textContent))).toBe(true);
    expect(screen.getByText(/No sizing candidates yet/)).toBeInTheDocument();
    unmount();
    render(<Dashboard result={null} />);
    expect(screen.getByRole('status')).toHaveTextContent(/No study has been run yet/);
  });

  it('error state for a failed result lists engine errors', () => {
    render(<Dashboard result={{ ok: false, errors: [{ code: 'ENGINE_LENGTH', path: 'x', message: 'bad length' }] }} />);
    expect(screen.getByRole('alert')).toHaveTextContent('ENGINE_LENGTH');
  });

  it('a chart with malformed data shows its own empty state, not a crash', () => {
    const r = makeResultFixture(); r.outage.survival_by_duration = null;
    render(<Dashboard result={r} />);
    expect(screen.getByText(/Outage survival results are not available/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Monthly peak demand/ })).toBeInTheDocument();
  });

  it('has no serious or critical axe violations', async () => {
    const { container } = render(<Dashboard result={makeResultFixture()} sizing={makeSizingFixture()} />);
    const res = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(res.violations.filter((v) => ['serious', 'critical'].includes(v.impact))).toEqual([]);
  });

  it('never uses dangerouslySetInnerHTML or style elements in sources', async () => {
    const fs = await import('node:fs');
    for (const f of ['Dashboard.jsx', 'Charts.jsx', 'ChartFrame.jsx']) {
      const src = fs.readFileSync(`${process.cwd()}/src/charts/${f}`, 'utf8');
      expect(src).not.toMatch(/dangerouslySetInnerHTML|<style/);
    }
  });

  it('REG survival without generator KPI and single-point-of-failure banner', () => {
    const r = makeResultFixture(); r.outage.genset_dependent = true;
    const { unmount } = render(<Dashboard result={r} />);
    expect(screen.getByTestId('kpi-survival-no-genset')).toHaveTextContent('60.0%');
    expect(screen.getByText(/Single point of failure/)).toBeInTheDocument();
    unmount();
    render(<Dashboard result={makeResultFixture()} />);
    expect(screen.queryByText(/Single point of failure/)).toBeNull();
  });

  it('REG grid-forming note only when not grid-forming and PV present', () => {
    const r = makeResultFixture(); r.outage.grid_forming = false;
    const { unmount } = render(<Dashboard result={r} />);
    expect(screen.getByText(/PV cannot run during an outage without a grid-forming source/)).toBeInTheDocument();
    unmount();
    const r2 = makeResultFixture(); r2.outage.grid_forming = false; r2.design.pv = { kwdc: 0 };
    render(<Dashboard result={r2} />);
    expect(screen.queryByText(/grid-forming source/)).toBeNull();
  });

  it('REG emissions labels use change in on-site combustion and show before/after/change', async () => {
    const user = userEvent.setup();
    const r = makeResultFixture(); r.emissions.avoided = { ...r.emissions.avoided, available: true, avoided_kg_co2e: 1000, factor_lb_per_mwh: 1 }; r.emissions.net_reduction_kg_co2e = 950;
    render(<Dashboard result={r} />);
    expect(screen.getByTestId('kpi-co2-avoided')).toHaveTextContent('avoided minus change in on-site combustion');
    expect(screen.getByTestId('kpi-co2-onsite')).toHaveTextContent('Before: 150 kg CO2e');
    const panel = screen.getByRole('heading', { name: /Emissions by method/ }).closest('section');
    await user.click(within(panel).getByRole('button', { name: 'View data table' }));
    for (const t of ['On-site combustion: before', 'On-site combustion: after', /On-site combustion: change/, /avoided minus change in on-site combustion/]) expect(within(panel).getByText(t)).toBeInTheDocument();
  });

  it('REG payback shows no up-front outlay for no_outlay', () => {
    const r = makeResultFixture(); r.finance.payback_note = 'no_outlay'; r.finance.simple_payback_years = null;
    render(<Dashboard result={r} />);
    expect(screen.getByTestId('kpi-payback')).toHaveTextContent('no up-front outlay');
    expect(screen.getByTestId('kpi-payback')).not.toHaveTextContent('never within horizon');
  });

  it('REG cash flow table includes salvage column', async () => {
    const user = userEvent.setup();
    render(<Dashboard result={makeResultFixture()} />);
    const panel = screen.getByRole('heading', { name: /Cumulative cash flow/ }).closest('section');
    await user.click(within(panel).getByRole('button', { name: 'View data table' }));
    expect(within(panel).getAllByRole('columnheader').some((c) => /Salvage/.test(c.textContent))).toBe(true);
    expect(within(panel).getByText('$5,000')).toBeInTheDocument();
  });

  it('REG v2.1 dashboard labels the NPV basis', () => {
    render(<Dashboard result={makeResultFixture()} sizing={makeSizingFixture()} />);
    for (const id of ['npv', 'irr', 'payback']) {
      expect(screen.getByTestId(`kpi-${id}`)).toHaveTextContent('at engine cost basis (before contingency and markup); see the proposal for the customer price');
    }
    for (const name of [/Cumulative cash flow and payback/, /NPV versus outage survival/]) {
      expect(screen.getByRole('heading', { name }).closest('section')).toHaveTextContent('NPV at engine cost basis');
    }
    expect(screen.getByRole('heading', { name: /Top candidates by NPV/ }).closest('section')).toHaveTextContent('NPV at engine cost basis');
  });
});
