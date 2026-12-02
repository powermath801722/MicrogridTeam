import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderApp, makeServices } from '../components/test-utils.jsx';

describe('Home', () => {
  it('runs a sample in one click and lands on results (REQ-DAT-03 AC1)', async () => {
    const services = makeServices();
    renderApp('/', services);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Run study for Fake Clinic' }));
    expect(await screen.findByRole('heading', { level: 1, name: /Results: Fake Clinic/ })).toBeInTheDocument();
    expect(services.engine.analyze).toHaveBeenCalledTimes(1);
  });

  it('shows a clear message when samples are unavailable', async () => {
    renderApp('/', makeServices({ getSamples: async () => null }));
    expect(await screen.findByText(/Sample sites are not available/)).toBeInTheDocument();
  });

  it('shows an alert when the engine throws', async () => {
    const services = makeServices();
    services.engine.analyze.mockRejectedValueOnce(Object.assign(new Error('boom'), { code: 'X' }));
    renderApp('/', services);
    await userEvent.setup().click(await screen.findByRole('button', { name: /Run study for/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('boom');
  });
});

describe('REG sample-site data-driven notes', () => {
  it('REG Tampa real-data card shows the neutral note, not "not a real facility"', async () => {
    renderApp('/', makeServices({ getSamples: async () => ({
      SAMPLE_SITES: [{ id: 'tampa-outpatient-real', label: 'Tampa outpatient (real data)', description: 'Load: NREL ComStock [S57], modelled not metered.', building_type: 'clinic', synthetic: true }],
      loadSampleSite: () => ({}),
    }) }));
    expect(await screen.findByText(/Tampa outpatient \(real data\)/)).toBeInTheDocument();
    expect(screen.getByText(/a sample or a modelled profile, not metered data/)).toBeInTheDocument();
    expect(screen.queryByText(/not a real facility/)).toBeNull();
  });
});
