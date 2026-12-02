// Test fixture (owner: proposal-copywriter): a minimal Result shaped like ADR 0002 section 4, with distinctive numbers.
// Not engine output; used only by copy tests. `makeFixtureResult(overrides)` deep-clones and merges.
export function makeFixtureResult({ scale = 1, tier = 'L1', itcEligible = true, indoor = false, avoided = true, gensetDependent = true, warnings = [], genset = true, bess = true, pv = true, transition, salvage = 0, paybackNote = null, payback = true } = {}) {
  const s = scale;
  return {
    schema_version: 'result/1', ok: true, engine_version: '1.0.0',
    site: { id: 'fixture', name: 'Fixture site', synthetic: tier === 'synthetic', load_tier: tier, egrid_subregion: 'FRCC', year: 2025 },
    design: {
      pv: { kwdc: (pv ? 412.5 : 0) * s, mount: 'roof' },
      bess: { kwh_nameplate: 1111 * s, kwh_usable: 987.5 * s, kw: (bess ? 263.5 : 0) * s, siting: indoor ? 'indoor' : 'outdoor', grid_forming: true },
      genset: { source: 'existing', rated_kw: (genset ? 175 : 0) * s, tank_gal: 500, fuel: 'diesel' },
      transition: transition ?? 'break_before_make',
    },
    labels: {
      load_tier: tier, screening: tier !== 'L1' && tier !== 'L2',
      pv_source_label: 'Bundled TMY profile (fixture)',
      demand_savings_basis: 'upper bound (perfect foresight)',
      survival_caveat_key: 'tmy_deterministic_no_genset_failures',
    },
    hourly: null,
    monthly: [],
    annual: {
      load_kwh: 1234567.8 * s, critical_kwh: 456789.1 * s, peak_kw: 321.7 * s, pv_kwh: 598765.4 * s,
      bill_before_usd: 151515 * s, bill_after_usd: 101010 * s, bill_savings_usd: 50505 * s,
      energy_savings_usd: 30303 * s, demand_savings_usd: 20202 * s, export_credit_usd: 1717 * s,
    },
    outage: {
      duration_h: 72, fraction_survived: 0.8765 * (s > 1 ? 0.9 : 1), worst_survived_h: 38.5 * (s > 1 ? 0.9 : 1),
      unserved_critical_kwh_mean: 789.4 * s,
      fraction_survived_without_genset: 0.4321, genset_dependent: gensetDependent, grid_forming: true,
      goal: { duration_h: 72, min_fraction_survived: 0.9, pass: s === 1 ? false : true },
    },
    emissions: {
      subregion: 'FRCC', egrid_edition: 'eGRID2023', source: 'S31',
      location_based: { method_label: 'Location-based (eGRID total output)', factor_lb_per_mwh: 784.8 * s, before_kg_co2e: 437000 * s, after_kg_co2e: 251000 * s },
      avoided: avoided
        ? { method_label: 'Estimated avoided (eGRID non-baseload)', available: true, factor_lb_per_mwh: 1050 * s, avoided_kg_co2e: 282000 * s }
        : { method_label: 'Estimated avoided (eGRID non-baseload)', available: false, factor_lb_per_mwh: null, avoided_kg_co2e: null },
      onsite_combustion_kg_co2: 5300 * s,
      onsite_before_kg_co2: 4100 * s, onsite_after_kg_co2: 5300 * s, onsite_delta_kg_co2: 1200 * s,
      net_reduction_kg_co2e: avoided ? 276700 * s : null,
      market_based_note_key: 'scope2_market_based_not_modelled',
    },
    finance: {
      capex_total_usd: 1987654 * s,
      itc: {
        solar: { basis_usd: 700000 * s, rate: itcEligible ? 0.3 : 0, amount_usd: itcEligible ? 210000 * s : 0, reasons: itcEligible ? [] : ['SOLAR_DEADLINE_MISSED'] },
        storage: { basis_usd: 900000 * s, rate: itcEligible ? 0.3 : 0, amount_usd: itcEligible ? 270000 * s : 0, reasons: itcEligible ? [] : ['FEOC_NOT_ATTESTED'] },
        total_usd: itcEligible ? 480000 * s : 0, deadline_banner: true,
      },
      npv_usd: 345678 * s, irr: 0.0873 * s, simple_payback_years: payback ? 9.4 * s : null, payback_note: paybackNote, salvage_usd: salvage * s, discounted_payback_years: 11.2 * s, lcoe_usd_per_kwh: 0.1234 * s,
      resilience_value: { enabled: true, npv_usd: 111222 * s },
    },
    sizing: null, warnings, provenance: [],
  };
}
