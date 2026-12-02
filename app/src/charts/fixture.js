// Test fixture: a hand-built result/1 object (ADR 0002 §4). TEST DATA ONLY: values are illustrative
// and deterministic (no randomness); they are not engine output.
const H = 8760;
const arr = (fn) => Array.from({ length: H }, (_, h) => fn(h, h % 24));
const sun = (d) => (d >= 7 && d <= 17 ? 1 - Math.abs(d - 12) / 6 : 0);

export function makeResultFixture() {
  const load = arr((h, d) => 120 + 60 * sun(d) + (d >= 8 && d <= 18 ? 40 : 0));
  const pv = arr((h, d) => 300 * sun(d));
  const pvUsed = arr((h, d) => Math.min(pv[h], load[h]));
  const dis = arr((h, d) => (d >= 18 && d <= 22 ? 60 : 0));
  const gen = arr((h, d) => (d === 23 ? 15 : 0));
  const imp = arr((h) => Math.max(load[h] - pvUsed[h] - dis[h] - gen[h], 0));
  const zeros = arr(() => 0);
  const months = Array.from({ length: 12 }, (_, i) => ({
    month: i + 1, load_kwh: 90000 + i * 500, pv_kwh: 30000, import_kwh: 60000, export_kwh: 0,
    peak_kw_before: 240 + i * 3, peak_kw_after: 200 + i * 2, target_kw: 200,
    bill_before_usd: 11000 + i * 100, bill_after_usd: 8000 + i * 50, demand_savings_usd: 600 + i * 10,
  }));
  const N = 25;
  let cum = 0;
  const cashflows = Array.from({ length: N + 1 }, (_, y) => {
    const net = y === 0 ? -700000 : 62000;
    cum += net;
    return { year: y, capex_usd: y === 0 ? -700000 : 0, om_usd: 0, fuel_usd: 0, replacement_usd: 0, bill_savings_usd: y === 0 ? 0 : 62000, itc_usd: 0, tax_benefit_usd: 0, salvage_usd: y === N ? 5000 : 0, net_usd: net, cumulative_usd: cum };
  });
  return {
    schema_version: 'result/1', ok: true, engine_version: '1.0.0',
    site: { id: 'sample-1', name: 'Sample clinic', synthetic: true, load_tier: 'synthetic', egrid_subregion: 'FRCC', year: 2025 },
    design: { bess: { kw: 250, kwh_usable: 1000 }, pv: { kwdc: 400 } },
    labels: {
      load_tier: 'synthetic', screening: true, pv_source_label: 'Bundled TMY profile, Tampa FL',
      demand_savings_basis: 'upper bound (perfect foresight)', survival_caveat_key: 'tmy_deterministic_no_genset_failures',
    },
    hourly: {
      load_kw: load, critical_kw: load, pv_ac_kw: pv, pv_used_kw: pvUsed, bess_charge_kw: zeros, bess_discharge_kw: dis, bess_aux_kw: zeros,
      soc: arr((h, d) => 0.5 + 0.4 * Math.sin((d / 24) * 2 * Math.PI)), genset_kw: gen, grid_import_kw: imp, grid_export_kw: zeros, curtail_kw: zeros, net_load_kw: imp,
    },
    monthly: months,
    annual: { load_kwh: 1100000, critical_kwh: 600000, peak_kw: 260, pv_kwh: 560000, pv_clipped_kwh: 0, curtailed_kwh: 0, import_kwh: 700000, export_kwh: 0,
      bess_discharge_kwh: 90000, bess_fec: 90, genset_kwh: 100, genset_fuel_gal: 20, genset_hours: 52,
      bill_before_usd: 140000, bill_after_usd: 90000, bill_savings_usd: 50000, energy_savings_usd: 42000, demand_savings_usd: 8000, export_credit_usd: 0 },
    outage: {
      duration_h: 24, starts_evaluated: 8760, fraction_survived: 0.9, worst_start_hour: 100, worst_survived_h: 10, survival_by_duration: Array.from({ length: 336 }, (_, i) => Math.max(0, 1 - i / 400)),
      unserved_critical_kwh_mean: 1, unserved_critical_kwh_worst: 5, unserved_critical_hours_mean: 0.1, fuel_used_gal_mean: 2, fuel_used_gal_max: 9,
      goal: { duration_h: 24, min_fraction_survived: 0.95, pass: false },
      fraction_survived_without_genset: 0.6, genset_dependent: false, grid_forming: true,
    },
    yearly: [],
    emissions: {
      subregion: 'FRCC', egrid_edition: 'eGRID2023', source: 'S31',
      location_based: { method_label: 'Location-based (eGRID total output)', factor_lb_per_mwh: 784.8, before_kg_co2e: 390000, after_kg_co2e: 250000 },
      avoided: { method_label: 'Estimated avoided (eGRID non-baseload)', available: false, factor_lb_per_mwh: null, avoided_kg_co2e: null },
      onsite_combustion_kg_co2: 200, onsite_before_kg_co2: 150, onsite_after_kg_co2: 200, onsite_delta_kg_co2: 50, net_reduction_kg_co2e: null, market_based_note_key: 'scope2_market_based_not_modelled',
    },
    finance: {
      capex_lines: [], capex_total_usd: 700000,
      itc: {
        solar: { basis_usd: 300000, rate: 0.3, amount_usd: 90000, reasons: ['PLACED_IN_SERVICE_BEFORE_2028', 'UNDER_1MWAC'] },
        storage: { basis_usd: 400000, rate: 0, amount_usd: 0, reasons: ['FEOC_NOT_ATTESTED'] },
        total_usd: 90000, deadline_banner: true,
      },
      depreciable_basis_usd: 650000, macrs_schedule: [], bonus_enabled: false, cashflows,
      payback_note: null, salvage_usd: 5000, npv_usd: 123456, irr: 0.0873, simple_payback_years: 11.3, discounted_payback_years: null, lcoe_usd_per_kwh: 0.1234,
      resilience_value: { enabled: false, npv_usd: null },
    },
    sizing: null,
    warnings: [
      { code: 'TARIFF_HOLIDAYS_NOT_MODELLED', severity: 'info', module: 'tariff', message: 'Holidays are treated as weekdays.' },
      { code: 'BESS_PACK_PRICE', severity: 'warn', module: 'finance', message: 'Battery price is below the plausibility guard.' },
    ],
    provenance: [],
  };
}

export function makeSizingFixture() {
  const d = (pv, kwh) => ({ pv: { kwdc: pv }, bess: { kwh_usable: kwh } });
  const c = (rank, pv, kwh, npv, capex, f, ok) => ({ rank, design: d(pv, kwh), capex_usd: capex, npv_usd: npv, fraction_survived: f, meets_goal: ok, on_boundary: { pv: false, bess_kwh: false } });
  const top = [c(1, 400, 1000, 150000, 700000, 0.9, false), c(2, 300, 1000, 120000, 600000, 0.95, true), c(3, 500, 500, 90000, 650000, 0.7, false)];
  return { candidates_evaluated: 600, top, pareto: top, boundary_warnings: [], best_design: null, warnings: [] };
}
