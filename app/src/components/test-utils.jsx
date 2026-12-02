// Test helpers for the shell (frontend-engineer). Fake services keep the tests independent of the engine.
import { vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from '../App.jsx';

export function fakeBundle() {
  const hourly = new Array(8760).fill(100);
  return {
    site: {
      schema_version: 'site/1', id: 'fake-site', name: 'Fake Clinic (synthetic sample)', synthetic: true,
      location: { lat_deg: 27.95, lon_deg: -82.46, utc_offset_h: -5, egrid_subregion: 'FRCC' },
      building: { type: 'clinic', floor_area_m2: 3716 }, roof_area_m2: 2600, carport_spaces: 0,
      load: { tier: 'synthetic', year: 2025, source_label: 'fake', hourly_kw: hourly },
      critical: { mode: 'series', percent: null, flat_kw: null, hourly_kw: hourly.map((x) => x / 2) },
      tariff: { schema_version: 'tariff/1', name: 'Fake tariff', illustrative: true, fixed_monthly: 85, energy_periods: [{ id: 'off', rate_kwh: 0.08, default: true }], demand: { facility_rate_kw: 9.5, on_peak_rate_kw: 0, on_peak_period_ids: [], ratchet: null }, export: { mode: 'net_billing', rate_kwh: 0.045 }, escalation_pct_yr: 2.5 },
      existing_genset: { rated_kw: 150, tank_gal: 500, fuel: 'diesel', permit_class: 'emergency_only', install_year: 2009 },
      resilience_goal: { duration_h: 72, min_fraction_survived: 0.9 },
      pv: { profile_id: 'fl-tampa-tmy', profile: null, live_requested: false },
    },
    design: {
      schema_version: 'design/1',
      pv: { kwdc: 400, mount: 'roof' },
      bess: { kwh_nameplate: 1100, kwh_usable: 1000, kw: 250, siting: 'outdoor' },
      genset: { source: 'existing', rated_kw: 150, tank_gal: 500, fuel: 'diesel', dispatch_mode: 'emergency_only', permit_non_emergency_tier4: false },
      dispatch: { islanded_strategy: 'LF', peak_shaving: true, allow_export: true, export_cap_kw: null },
    },
    assumptions: {
      schema_version: 'assumptions/1',
      horizon_years: { value: 25, unit: 'yr', source: 'user' },
      discount_rate: { value: 0.07, unit: 'fraction', source: 'S18' },
      tax_rate: { value: 0, unit: 'fraction', source: 'user', note: 'Tax-exempt owner assumed (user assumption).' },
      escalation: { electricity: { value: 0.025, unit: 'fraction/yr', source: 'S25' } },
      capex: { bess_usd_per_kwh: { value: 550, unit: 'USD/kWh', source: 'S16' }, pv_roof_usd_per_wdc: { value: 1.8, unit: 'USD/Wdc', source: 'S16' } },
      fuel: { diesel_usd_per_gal: { value: 4, unit: 'USD/gal', source: 'user' } },
      itc: { begin_construction: null, placed_in_service: null, pwa: false, domestic_content: false, feoc_attested: false },
    },
  };
}

export function makeServices(overrides = {}) {
  const engine = {
    analyze: vi.fn(async (site) => ({ schema_version: 'result/1', ok: true, site: { id: site.id, name: site.name, synthetic: site.synthetic }, finance: { npv_usd: 1234 }, outage: { fraction_survived: 0.95 } })),
    size: vi.fn(async () => ({ candidates_evaluated: 1, top: [], pareto: [] })),
    parseCsv: vi.fn(async () => ({ ok: true, year: 2025, site_kw: new Array(8760).fill(10), critical_kw: null, rows: 8760, dropped_feb29: false, warnings: [] })),
  };
  return {
    engine,
    getEngine: async () => engine,
    getSchema: async () => null,
    getSamples: async () => ({
      SAMPLE_SITES: [{ id: 'fake', label: 'Fake Clinic', description: 'A fake clinic.', building_type: 'clinic', synthetic: true }],
      loadSampleSite: () => fakeBundle(),
    }),
    getDefaults: async () => null,
    getPv: async () => null,
    getPvwattsClient: async () => null,
    fetch: vi.fn(),
    ...overrides,
  };
}

export function renderApp(path = '/', services = makeServices(), props = {}) {
  return { services, ...render(<MemoryRouter initialEntries={[path]}><App services={services} {...props} /></MemoryRouter>) };
}
