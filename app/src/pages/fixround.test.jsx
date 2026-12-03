import { ASK_COPY } from '../content/ui.js';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderApp, makeServices, fakeBundle } from '../components/test-utils.jsx';
import { Fallback } from './Results.jsx';

const noTaxSample = () => {
  const b = fakeBundle();
  delete b.assumptions.tax_rate;
  return b;
};
const askServices = (bundleFn) => makeServices({
  getSamples: async () => ({ SAMPLE_SITES: [{ id: 'fake', label: 'Fake', building_type: 'clinic', synthetic: true }], loadSampleSite: bundleFn }),
});

describe('REG Ruth F-4 owner tax status', () => {
  it('REG F-4 asks when the sample does not say, and blocks the run', async () => {
    const services = askServices(noTaxSample);
    renderApp('/study', services);
    const sel = await screen.findByLabelText(/Owner tax status/);
    expect(sel).toHaveValue('');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Run analysis' }));
    expect((await screen.findAllByText(/Choose the owner tax status/)).length).toBeGreaterThan(0);
    expect(services.engine.analyze).not.toHaveBeenCalled();
  });
  it('REG F-4 taxable needs a rate and feeds assumptions.tax_status and tax_rate', async () => {
    const services = askServices(noTaxSample);
    renderApp('/study', services);
    const user = userEvent.setup();
    await user.selectOptions(await screen.findByLabelText(/Owner tax status/), 'taxable');
    await user.click(screen.getByRole('button', { name: 'Run analysis' }));
    expect((await screen.findAllByText(/Enter the owner income tax rate/)).length).toBeGreaterThan(0);
    await user.type(screen.getByLabelText(/Owner income tax rate/), '26');
    await user.click(screen.getByRole('button', { name: 'Run analysis' }));
    await waitFor(() => expect(services.engine.analyze).toHaveBeenCalled());
    const a = services.engine.analyze.mock.calls[0][2];
    expect(a.tax_status).toBe('taxable');
    expect(a.tax_rate.value).toBeCloseTo(0.26);
  });
  it('REG F-4 defaults to tax-exempt only when the sample says so', async () => {
    const services = makeServices();
    renderApp('/study', services);
    const sel = await screen.findByLabelText(/Owner tax status/);
    expect(sel).toHaveValue('tax_exempt');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Run analysis' }));
    await waitFor(() => expect(services.engine.analyze).toHaveBeenCalled());
    const a = services.engine.analyze.mock.calls[0][2];
    expect(a.tax_status).toBe('tax_exempt');
    expect(a.tax_rate.value).toBe(0);
  });
});

describe('REG Viktor F-1 Q&A privacy notice', () => {
  it('REG F-1 renders a privacy notice under the disclaimer', () => {
    renderApp('/ask');
    expect(screen.getByTestId('ask-privacy').textContent).toMatch(/sent to our server and to Anthropic/);
  });
});

describe('REG Hana D-03 Resources overflow at 360 px', () => {
  it('REG D-03 .mg-code wraps anywhere', () => {
    const css = readFileSync('src/components/app.css', 'utf8');
    expect(css).toMatch(/\.mg-code\s*\{[^}]*overflow-wrap:\s*anywhere/);
  });
});

describe('REG Zed F10 encoding hint and bad number input', () => {
  it('REG F10 shows a save-as-UTF-8 hint for NUL-containing files and never calls the parser', async () => {
    const services = makeServices();
    renderApp('/study', services);
    await userEvent.setup().selectOptions(await screen.findByLabelText('Load source'), 'csv');
    const f = new File(['t\u0000i\u0000m\u0000e'], 'u16.csv', { type: 'text/csv' });
    fireEvent.change(screen.getByLabelText(/Hourly interval CSV/), { target: { files: [f] } });
    expect(await screen.findByText(/CSV UTF-8/)).toBeInTheDocument();
    expect(services.engine.parseCsv).not.toHaveBeenCalled();
  });
  it('REG F10 a number input with badInput shows an error instead of using the default', async () => {
    const services = makeServices();
    renderApp('/study', services);
    const user = userEvent.setup();
    const pv = await screen.findByLabelText(/PV size/);
    Object.defineProperty(pv, 'validity', { value: { badInput: true }, configurable: true });
    await user.click(screen.getByRole('button', { name: 'Run analysis' }));
    expect((await screen.findAllByText(/This is not a number/)).length).toBeGreaterThan(0);
    expect(services.engine.analyze).not.toHaveBeenCalled();
  });
});

describe('REG D2/D4 CSV warnings and N-1 disclosure', () => {
  it('REG D2 shows ingest warnings from the parser', async () => {
    const services = makeServices();
    services.engine.parseCsv.mockResolvedValueOnce({ ok: true, year: 2025, site_kw: new Array(8760).fill(5), critical_kw: null, rows: 8760, warnings: [{ code: 'INTERVAL_AGGREGATED', message: 'Aggregated 15-minute data to hourly.' }] });
    renderApp('/study', services);
    await userEvent.setup().selectOptions(await screen.findByLabelText('Load source'), 'csv');
    fireEvent.change(screen.getByLabelText(/Hourly interval CSV/), { target: { files: [new File(['a,b\n1,2\n'], 'ok.csv', { type: 'text/csv' })] } });
    expect(await screen.findByText(/Aggregated 15-minute data to hourly/)).toBeInTheDocument();
  });
  it('REG D4 summary shows survival without the genset and the dependence warning', () => {
    render(<Fallback result={{ finance: { npv_usd: 1 }, outage: { fraction_survived: 1, fraction_survived_without_genset: 0.4, genset_dependent: true } }} />);
    expect(screen.getByText('40 %')).toBeInTheDocument();
    expect(screen.getByText(/single point of failure/)).toBeInTheDocument();
  });
});

describe('REG final-pass answer label, withheld answer and CSV data_year', () => {
  const cite = [{ file: 'docs/04.md', heading: '4.2 RTE', quote: 'AC-AC RTE is 0.88', sources: [] }];
  const label = 'Summary of the quoted passages. Rely on the quotes, not on this summary.';
  async function askWith(body) {
    const services = makeServices({ fetch: async () => ({ ok: true, status: 200, json: async () => body }) });
    renderApp('/ask', services);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Your question'), 'RTE?');
    await user.click(screen.getByRole('button', { name: 'Ask' }));
  }
  it('REG answer_label renders as text next to the answer', async () => {
    await askWith({ refused: false, answer: 'RTE is 0.88', answer_kind: 'summary', answer_label: label, answer_withheld: false, citations: cite });
    expect((await screen.findByTestId('answer-label')).textContent).toBe(label);
    expect(screen.queryByTestId('answer-withheld')).toBeNull();
  });
  it('REG answer_withheld shows an explanation and keeps the quotes', async () => {
    await askWith({ refused: false, answer: 'Answer withheld.', answer_kind: 'summary', answer_label: label, answer_withheld: true, citations: cite });
    expect(await screen.findByTestId('answer-withheld')).toBeInTheDocument();
    expect(screen.getByText('AC-AC RTE is 0.88')).toBeInTheDocument();
  });
  it('REG data_year differing from year is explained in the CSV preview', async () => {
    const services = makeServices();
    services.engine.parseCsv.mockResolvedValueOnce({ ok: true, year: 2019, data_year: 2024, site_kw: new Array(8760).fill(5), critical_kw: null, rows: 8760, warnings: [] });
    renderApp('/study', services);
    await userEvent.setup().selectOptions(await screen.findByLabelText('Load source'), 'csv');
    fireEvent.change(screen.getByLabelText(/Hourly interval CSV/), { target: { files: [new File(['a'], 'y.csv', { type: 'text/csv' })] } });
    expect((await screen.findByTestId('csv-year-note')).textContent).toMatch(/file year 2024 mapped to simulation year 2019; January and February weekdays shift by one day/i);
  });
});

describe('REG v3 Ask page privacy warning', () => {
  it('REG v3 Ask page privacy warning shown before input', () => {
    renderApp('/ask');
    expect(screen.getByLabelText('Your question')).toHaveValue('');
    expect(screen.getByTestId('ask-privacy').textContent).toBe(ASK_COPY.privacy);
  });
});
