import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderApp, makeServices } from '../components/test-utils.jsx';

const schemaWith = (errors) => ({
  BOUNDS: { 'design.pv.kwdc': { min: 0, max: 5000 } },
  validateAll: vi.fn(() => (errors.length ? { ok: false, errors } : { ok: true })),
});

describe('Study questionnaire', () => {
  it('labels every control and exposes units and the load-tier banner', async () => {
    renderApp('/study');
    expect(await screen.findByLabelText(/PV size/)).toHaveAttribute('type', 'number');
    expect(screen.getByLabelText(/PV size \(kWdc\)/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Fuel tank size \(gal\)/)).toBeInTheDocument();
    expect(screen.getByText(/Load data tier: Synthetic/)).toBeInTheDocument();
    expect(screen.getByText(/SCREENING ESTIMATE: the load is a sample/)).toBeInTheDocument();
    expect(screen.getByLabelText(/I attest that the equipment/)).not.toBeChecked();
    // every input has an accessible name
    for (const el of document.querySelectorAll('main input:not([type=hidden]), main select, main textarea')) {
      expect(el.labels && el.labels.length, el.outerHTML.slice(0, 80)).toBeGreaterThan(0);
    }
  });

  it('shows an inline error tied by aria-describedby and does not run the engine when validation fails', async () => {
    const services = makeServices({ getSchema: async () => schemaWith([{ code: 'OUT_OF_RANGE', path: 'design.pv.kwdc', message: 'design.pv.kwdc must be between 0 and 5000 kWdc.' }]) });
    renderApp('/study', services);
    const user = userEvent.setup();
    const pv = await screen.findByLabelText(/PV size/);
    expect(pv).toHaveAttribute('max', '5000');
    await user.clear(pv);
    await user.type(pv, '9000');
    await user.click(screen.getByRole('button', { name: 'Run analysis' }));
    await waitFor(() => expect(pv).toHaveAttribute('aria-invalid', 'true'));
    const described = document.getElementById(pv.getAttribute('aria-describedby').split(' ').pop());
    expect(described).toHaveTextContent('must be between 0 and 5000');
    expect(services.engine.analyze).not.toHaveBeenCalled();
    expect(screen.getAllByRole('alert')[0]).toHaveTextContent('1 problem');
  });

  it('runs the analysis, stores the result and routes to /results', async () => {
    const services = makeServices({ getSchema: async () => schemaWith([]) });
    renderApp('/study', services);
    const user = userEvent.setup();
    await screen.findByLabelText(/PV size/);
    await user.click(screen.getByRole('button', { name: 'Run analysis' }));
    expect(await screen.findByRole('heading', { level: 1, name: /Results: Fake Clinic/ })).toBeInTheDocument();
    expect(services.engine.analyze).toHaveBeenCalledTimes(1);
    const [site, design, assumptions] = services.engine.analyze.mock.calls[0];
    expect(site.name).toMatch(/Fake Clinic/);
    expect(design.pv.kwdc).toBe(400);
    expect(assumptions.itc.feoc_attested).toBe(false);
  });

  it('engine validation errors are listed and the page stays on /study', async () => {
    const services = makeServices();
    services.engine.analyze.mockResolvedValueOnce({ ok: false, errors: [{ code: 'CONSTRAINT', path: 'design.bess.kwh_usable', message: 'Usable energy must not exceed nameplate.' }] });
    renderApp('/study', services);
    await screen.findByLabelText(/PV size/);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Run analysis' }));
    expect((await screen.findAllByText(/Usable energy must not exceed nameplate/)).length).toBeGreaterThan(0);
    expect(screen.getByRole('heading', { level: 1, name: 'Site study' })).toBeInTheDocument();
  });

  it('CSV source: rejects >10 MB before reading, then shows the failing row for a bad file', async () => {
    const services = makeServices();
    renderApp('/study', services);
    const user = userEvent.setup();
    await screen.findByLabelText(/PV size/);
    await user.selectOptions(screen.getByLabelText('Load source'), 'csv');
    expect(screen.getByText(/Load data tier: L1/)).toBeInTheDocument();
    const input = screen.getByLabelText(/Hourly interval CSV/);

    const big = new File(['x'], 'big.csv', { type: 'text/csv' });
    Object.defineProperty(big, 'size', { value: 11 * 1024 * 1024 });
    fireEvent.change(input, { target: { files: [big] } });
    expect(await screen.findByText(/The CSV was rejected/)).toBeInTheDocument();
    expect(screen.getByText(/CSV_TOO_LARGE/)).toBeInTheDocument();
    expect(services.engine.parseCsv).not.toHaveBeenCalled();

    services.engine.parseCsv.mockResolvedValueOnce({ ok: false, errors: [{ code: 'CSV_NON_NUMERIC', path: 'site.load', row: 4321, line: 4322, message: 'site_kw is not a number at row 4321.' }] });
    fireEvent.change(input, { target: { files: [new File(['timestamp_lst,site_kw\n'], 'bad.csv', { type: 'text/csv' })] } });
    expect(await screen.findByText(/Row 4321/)).toBeInTheDocument();
    // no study can run without a valid file
    await user.click(screen.getByRole('button', { name: 'Run analysis' }));
    expect((await screen.findAllByText(/Upload a valid hourly CSV/)).length).toBeGreaterThan(0);
    expect(services.engine.analyze).not.toHaveBeenCalled();
  });

  it('CSV source: valid upload shows a preview and runs with the user-labelled tier and no network calls', async () => {
    const services = makeServices();
    const netSpy = vi.fn();
    vi.stubGlobal('fetch', netSpy);
    renderApp('/study', services);
    const user = userEvent.setup();
    await screen.findByLabelText(/PV size/);
    await user.selectOptions(screen.getByLabelText('Load source'), 'csv');
    await user.selectOptions(screen.getByLabelText(/How would you describe/), 'L2');
    fireEvent.change(screen.getByLabelText(/Hourly interval CSV/), { target: { files: [new File(['timestamp_lst,site_kw\n'], 'ok.csv', { type: 'text/csv' })] } });
    const region = await screen.findByRole('region', { name: /First hours/ });
    expect(within(region).getAllByRole('row').length).toBeGreaterThan(5);
    expect(screen.getByText(/Annual load 87,600 kWh/)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText(/How is the critical load defined/), 'flat_kw');
    await user.type(screen.getByLabelText(/Critical load \(kW\)/), '20');
    await user.click(screen.getByRole('button', { name: 'Run analysis' }));
    await screen.findByRole('heading', { level: 1, name: /Results/ });
    const [site] = services.engine.analyze.mock.calls[0];
    expect(site.load.tier).toBe('L2');
    expect(site.synthetic).toBe(false);
    expect(netSpy).not.toHaveBeenCalled();
  });

  it('FEOC attestation toggles its explanatory note and is passed to the engine', async () => {
    const services = makeServices();
    renderApp('/study', services);
    const user = userEvent.setup();
    const box = await screen.findByLabelText(/I attest that the equipment/);
    expect(screen.getByText(/has not been attested/)).toBeInTheDocument();
    await user.click(box);
    expect(screen.getByText(/attested by the customer/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Run analysis' }));
    await screen.findByRole('heading', { level: 1, name: /Results/ });
    expect(services.engine.analyze.mock.calls[0][2].itc.feoc_attested).toBe(true);
  });

  it('live PV: no request without consent; with consent a failure shows a notice on results', async () => {
    const fetchLiveProfile = vi.fn(async () => ({ ok: false, code: 'NOT_CONFIGURED', message: 'not configured' }));
    const services = makeServices({ getPvwattsClient: async () => ({ fetchLiveProfile }) });
    renderApp('/study', services);
    const user = userEvent.setup();
    const box = await screen.findByLabelText(/I agree to send latitude, longitude, system size, tilt, azimuth and losses/);
    await user.click(screen.getByRole('button', { name: 'Run analysis' }));
    await screen.findByRole('heading', { level: 1, name: /Results/ });
    expect(fetchLiveProfile).not.toHaveBeenCalled();
    expect(services.engine.analyze.mock.calls[0][0].pv.live_requested).toBe(false);
  });

  it('live PV with consent calls the client and shows a fallback notice when ok is false', async () => {
    const fetchLiveProfile = vi.fn(async () => ({ ok: false, code: 'NOT_CONFIGURED', message: 'not configured' }));
    const services = makeServices({ getPvwattsClient: async () => ({ fetchLiveProfile }) });
    renderApp('/study', services);
    const user = userEvent.setup();
    await user.click(await screen.findByLabelText(/I agree to send latitude/));
    await user.click(screen.getByRole('button', { name: 'Run analysis' }));
    expect(await screen.findByText(/Live solar data could not be retrieved/)).toBeInTheDocument();
    expect(fetchLiveProfile).toHaveBeenCalledTimes(1);
    expect(services.engine.analyze.mock.calls[0][0].pv.live_requested).toBe(true);
  });
});

describe('REG tariff hint is data-driven', () => {
  it('REG illustrative tariff shows the illustrative hint', async () => {
    renderApp('/study');
    expect(await screen.findByText(/The sample tariff is illustrative, not a real utility rate/)).toBeInTheDocument();
  });

  it('REG real Tampa Electric tariff shows its name and says it is a published utility rate', async () => {
    const { fakeBundle } = await import('../components/test-utils.jsx');
    const services = makeServices({ getSamples: async () => ({
      SAMPLE_SITES: [{ id: 'tampa', label: 'Tampa', description: 'd', building_type: 'clinic', synthetic: true }],
      loadSampleSite: () => { const b = fakeBundle(); b.site.tariff = { ...b.site.tariff, name: 'Tampa Electric GSD (January 2026)', illustrative: false }; return b; },
    }) });
    renderApp('/study', services);
    await screen.findByLabelText(/PV size/);
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText(/Tariff source/), 'simple');
    await user.selectOptions(screen.getByLabelText(/Tariff source/), 'sample');
    expect(screen.getByText(/Tariff: Tampa Electric GSD \(January 2026\)\. This is a published utility rate/)).toBeInTheDocument();
    expect(screen.queryByText(/is illustrative, not a real utility rate/)).toBeNull();
  });

  it('REG v1-feedback #13 the upload offers a modelled tier and the banner says screening estimate', async () => {
    renderApp('/study');
    const user = userEvent.setup();
    await screen.findByLabelText(/PV size/);
    await user.selectOptions(screen.getByLabelText('Load source'), 'csv');
    const select = screen.getByLabelText(/How would you describe/);
    expect(within(select).getByRole('option', { name: 'Modelled data (e.g. ComStock or other simulation)' })).toBeInTheDocument();
    expect(within(select).getAllByRole('option').map((o) => o.value)).toEqual(['L1', 'L2', 'modelled']);
    await user.selectOptions(select, 'modelled');
    expect(screen.getByText(/Modelled \(public or simulated data\), a screening estimate/)).toBeInTheDocument();
    expect(screen.getByText(/Load data tier: Modelled/)).toBeInTheDocument();
  });
});
