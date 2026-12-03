// Pure model for the questionnaire: bundle (Site, Design, Assumptions) <-> flat form values.
// No React, no engine imports. Output objects follow ADR 0002 sections 1.2-1.5.
// Percent-style fields are entered as percent in the UI and converted ONCE here to 0-1 fractions.

export const EGRID_SUBREGIONS = [
  'AKGD', 'AKMS', 'AZNM', 'CAMX', 'ERCT', 'FRCC', 'HIMS', 'HIOA', 'MROE', 'MROW', 'NEWE', 'NWPP', 'NYCW', 'NYLI',
  'NYUP', 'PRMS', 'RFCE', 'RFCM', 'RFCW', 'RMPA', 'SPNO', 'SPSO', 'SRMV', 'SRMW', 'SRSO', 'SRTV', 'SRVC',
];
export const BUILDING_TYPES = ['clinic', 'school', 'water_treatment', 'office', 'warehouse', 'other'];

const str = (x) => (x === null || x === undefined ? '' : String(x));
const num = (s) => {
  if (s === '' || s === null || s === undefined) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
};
const val = (qv) => (qv && typeof qv === 'object' && 'value' in qv ? qv.value : qv);
const pct = (fraction) => (fraction === null || fraction === undefined ? '' : String(Math.round(Number(val(fraction)) * 10000) / 100));
export const slugify = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);

/**
 * Owner tax status is pre-selected ONLY when the loaded bundle says so (explicit assumptions.tax_status, or a
 * zero tax_rate whose note names a tax-exempt owner, as the sample sites do). Otherwise '' = the user must choose.
 */
export function taxStatusOf(a) {
  if (a && (a.tax_status === 'tax_exempt' || a.tax_status === 'taxable')) return a.tax_status;
  const t = a && a.tax_rate;
  if (t && Number(t.value) === 0 && /tax-exempt/i.test(String(t.note || ''))) return 'tax_exempt';
  return '';
}
function taxRatePctOf(a) {
  const t = a && a.tax_rate;
  return t && Number(t.value) > 0 ? pct(t) : '';
}

/** Form values (all strings or booleans) from a loaded bundle. Economics overrides start blank = use defaults. */
/** NFPA 110 Class choices (hours of run time on stored fuel). 0.083 h = Class 0.083 (5 min). Status V; the PE/AHJ sets the Class. */
export const MACRS_NON_ENERGY_CHOICES = ['5', '7', '15'];
export const NFPA110_CLASS_CHOICES = ['0.083', '0.25', '2', '6', '48'];

export function formFromBundle(b) {
  const { site, design, assumptions } = b;
  const ex = site.existing_genset;
  const g = design.genset || {};
  const t = site.tariff || {};
  const crit = site.critical || {};
  return {
    name: str(site.name),
    lat: str(site.location.lat_deg),
    lon: str(site.location.lon_deg),
    utcOffset: str(site.location.utc_offset_h),
    egrid: str(site.location.egrid_subregion),
    buildingType: str(site.building && site.building.type),
    floorArea: str(site.building && site.building.floor_area_m2),
    roofArea: str(site.roof_area_m2),
    carport: str(site.carport_spaces),
    pvProfileId: str(site.pv && site.pv.profile_id),
    livePv: false,

    tariffMode: 'sample',
    fixedMonthly: str(t.fixed_monthly),
    energyRate: '',
    demandRate: str(t.demand && t.demand.facility_rate_kw),
    exportMode: str((t.export && t.export.mode) || 'net_billing'),
    exportRate: str(t.export && t.export.rate_kwh),
    escalationPct: str(t.escalation_pct_yr),

    loadSource: 'sample',
    csvTier: 'L1',
    criticalMode: str(crit.mode || 'percent'),
    criticalPercent: pct(crit.percent) || '45',
    criticalFlat: str(crit.flat_kw),

    pvKwdc: str(design.pv && design.pv.kwdc),
    pvMount: str((design.pv && design.pv.mount) || 'roof'),
    bessKw: str(design.bess && design.bess.kw),
    bessKwhUsable: str(design.bess && design.bess.kwh_usable),
    bessKwhNameplate: str(design.bess && design.bess.kwh_nameplate),
    bessSiting: str((design.bess && design.bess.siting) || 'outdoor'),
    gensetSource: str(g.source || (ex ? 'existing' : 'none')),
    gensetKw: str(g.rated_kw !== undefined ? g.rated_kw : ex && ex.rated_kw),
    gensetTank: str(g.tank_gal !== undefined ? g.tank_gal : ex && ex.tank_gal),
    gensetFuel: str(g.fuel || (ex && ex.fuel) || 'diesel'),
    gensetMode: str(g.dispatch_mode || 'emergency_only'),
    gensetPermitTier4: Boolean(g.permit_non_emergency_tier4),
    nfpaClass: g.nfpa110_class === null || g.nfpa110_class === undefined ? '' : NFPA110_CLASS_CHOICES.includes(String(g.nfpa110_class)) ? String(g.nfpa110_class) : 'other',
    nfpaClassOther: g.nfpa110_class === null || g.nfpa110_class === undefined || NFPA110_CLASS_CHOICES.includes(String(g.nfpa110_class)) ? '' : String(g.nfpa110_class),
    strategy: str((design.dispatch && design.dispatch.islanded_strategy) || 'LF'),
    peakShaving: design.dispatch ? design.dispatch.peak_shaving !== false : true,
    allowExport: design.dispatch ? design.dispatch.allow_export !== false : true,

    boc: str(assumptions.itc && assumptions.itc.begin_construction),
    pis: str(assumptions.itc && assumptions.itc.placed_in_service),
    pwa: Boolean(assumptions.itc && assumptions.itc.pwa),
    domestic: Boolean(assumptions.itc && assumptions.itc.domestic_content),
    feoc: Boolean(assumptions.itc && assumptions.itc.feoc_attested),

    taxStatus: taxStatusOf(assumptions),
    taxRatePct: taxRatePctOf(assumptions),

    goalHours: str(site.resilience_goal && site.resilience_goal.duration_h),
    goalPercent: pct(site.resilience_goal && site.resilience_goal.min_fraction_survived),

    discountPct: '',
    horizon: '',
    bessUsdPerKwh: '',
    pvUsdPerWdc: '',
    dieselUsd: '',
    spinningReservePct: '',
    interconnectionUsd: '',
    macrsNonEnergyYears: '',
    budgetCap: '',
    runSizing: false,
  };
}

/** Each form field -> the schema path its errors are reported on (REQ-DAT-01 AC1/AC2). */
export const FIELD_PATHS = {
  name: 'site.name',
  lat: 'site.location.lat_deg',
  lon: 'site.location.lon_deg',
  utcOffset: 'site.location.utc_offset_h',
  egrid: 'site.location.egrid_subregion',
  buildingType: 'site.building.type',
  floorArea: 'site.building.floor_area_m2',
  roofArea: 'site.roof_area_m2',
  carport: 'site.carport_spaces',
  pvProfileId: 'site.pv.profile_id',
  fixedMonthly: 'site.tariff.fixed_monthly',
  energyRate: 'site.tariff.energy_periods',
  demandRate: 'site.tariff.demand',
  exportMode: 'site.tariff.export.mode',
  exportRate: 'site.tariff.export.rate_kwh',
  escalationPct: 'site.tariff.escalation_pct_yr',
  loadSource: 'site.load',
  criticalMode: 'site.critical.mode',
  criticalPercent: 'site.critical.percent',
  criticalFlat: 'site.critical.flat_kw',
  pvKwdc: 'design.pv.kwdc',
  pvMount: 'design.pv.mount',
  bessKw: 'design.bess.kw',
  bessKwhUsable: 'design.bess.kwh_usable',
  bessKwhNameplate: 'design.bess.kwh_nameplate',
  bessSiting: 'design.bess.siting',
  gensetSource: 'design.genset.source',
  gensetKw: 'design.genset.rated_kw',
  gensetTank: 'design.genset.tank_gal',
  gensetFuel: 'design.genset.fuel',
  gensetMode: 'design.genset.dispatch_mode',
  gensetPermitTier4: 'design.genset.permit_non_emergency_tier4',
  nfpaClass: 'design.genset.nfpa110_class',
  nfpaClassOther: 'design.genset.nfpa110_class',
  strategy: 'design.dispatch.islanded_strategy',
  boc: 'assumptions.itc.begin_construction',
  pis: 'assumptions.itc.placed_in_service',
  feoc: 'assumptions.itc.feoc_attested',
  taxStatus: 'assumptions.tax_status',
  taxRatePct: 'assumptions.tax_rate',
  goalHours: 'site.resilience_goal.duration_h',
  goalPercent: 'site.resilience_goal.min_fraction_survived',
  discountPct: 'assumptions.discount_rate',
  horizon: 'assumptions.horizon_years',
  bessUsdPerKwh: 'assumptions.capex.bess_usd_per_kwh',
  pvUsdPerWdc: 'assumptions.capex.pv_roof_usd_per_wdc',
  dieselUsd: 'assumptions.fuel.diesel_usd_per_gal',
  spinningReservePct: 'assumptions.genset.spinning_reserve_fraction',
  interconnectionUsd: 'assumptions.capex.interconnection_usd',
  macrsNonEnergyYears: 'assumptions.macrs.non_energy_class_years',
};

/** Messages for the field, matching a path exactly or as a parent/child of it. */
export function errorsFor(errors, path) {
  if (!path) return [];
  return errors.filter((e) => e.path && (e.path === path || e.path.startsWith(`${path}.`) || e.path.startsWith(`${path}[`) || path.startsWith(`${e.path}.`)));
}

const quantity = (value, unit, source) => ({ value, unit, source });

function buildTariff(form, base) {
  if (form.tariffMode === 'sample') return base.site.tariff;
  const exportRate = num(form.exportRate);
  return {
    schema_version: 'tariff/1',
    name: 'Simple user-entered tariff',
    illustrative: false,
    currency: 'USD',
    fixed_monthly: num(form.fixedMonthly) ?? 0,
    energy_periods: [{ id: 'flat', rate_kwh: num(form.energyRate), default: true }],
    demand: { facility_rate_kw: num(form.demandRate) ?? 0, on_peak_rate_kw: 0, on_peak_period_ids: [], ratchet: null },
    export: { mode: form.exportMode, rate_kwh: form.exportMode === 'none' ? 0 : exportRate ?? 0 },
    escalation_pct_yr: num(form.escalationPct) ?? 0,
    time_basis: 'local standard time, hour-beginning',
  };
}

/**
 * Builds { site, design, assumptions, localErrors } from form values.
 * base: loaded sample bundle (supplies tariff, load, PV profile and every default).
 * csv: null | { fileName, parsed } from the upload (used when form.loadSource === 'csv').
 * localErrors are UI-level problems the schema cannot see (e.g. no CSV chosen); they use the same {code,path,message} shape.
 */
export function buildInputs(form, base, csv) {
  const localErrors = [];
  const useCsv = form.loadSource === 'csv';
  if (useCsv && !(csv && csv.parsed && csv.parsed.ok !== false)) {
    localErrors.push({ code: 'LOAD_REQUIRED', path: 'site.load', message: 'Upload a valid hourly CSV, or switch the load source to a sample.' });
  }

  const loadFromCsv = useCsv && csv && csv.parsed;
  const load = loadFromCsv
    ? { tier: form.csvTier, year: csv.parsed.year, source_label: `User-uploaded CSV: ${csv.fileName}`, hourly_kw: Array.from(csv.parsed.site_kw) }
    : base.site.load;

  const critical = { mode: form.criticalMode, percent: null, flat_kw: null, hourly_kw: null };
  if (form.criticalMode === 'percent') {
    const p = num(form.criticalPercent);
    critical.percent = quantity(p === null ? null : p / 100, 'fraction', 'user');
  } else if (form.criticalMode === 'flat_kw') {
    critical.flat_kw = num(form.criticalFlat);
  } else {
    const series = loadFromCsv ? csv.parsed.critical_kw : !useCsv ? base.site.critical && base.site.critical.hourly_kw : null;
    if (!series) {
      localErrors.push({
        code: 'CRITICAL_LOAD_REQUIRED',
        path: 'site.critical.mode',
        message: useCsv ? 'The uploaded CSV has no critical_kw column. Choose a percentage or a flat kW critical load.' : 'This sample has no critical-load series. Choose a percentage or a flat kW critical load.',
      });
    } else {
      critical.hourly_kw = Array.from(series);
    }
  }

  const keepSampleIdentity = !useCsv;
  const site = {
    ...base.site,
    id: keepSampleIdentity && form.name === base.site.name ? base.site.id : slugify(form.name) || 'my-site',
    name: form.name,
    synthetic: keepSampleIdentity ? base.site.synthetic : false,
    location: {
      lat_deg: num(form.lat),
      lon_deg: num(form.lon),
      utc_offset_h: num(form.utcOffset),
      egrid_subregion: form.egrid,
    },
    building: { type: form.buildingType, floor_area_m2: num(form.floorArea) },
    roof_area_m2: num(form.roofArea),
    carport_spaces: num(form.carport) ?? 0,
    load,
    critical,
    tariff: buildTariff(form, base),
    existing_genset:
      form.gensetSource === 'existing'
        ? {
            rated_kw: num(form.gensetKw),
            tank_gal: num(form.gensetTank),
            fuel: form.gensetFuel,
            permit_class: form.gensetMode === 'economic' && form.gensetPermitTier4 ? 'non_emergency_tier4' : 'emergency_only',
            ...(base.site.existing_genset && base.site.existing_genset.install_year !== undefined ? { install_year: base.site.existing_genset.install_year } : {}),
          }
        : null,
    resilience_goal: {
      duration_h: num(form.goalHours),
      min_fraction_survived: num(form.goalPercent) === null ? null : num(form.goalPercent) / 100,
    },
    pv: { ...base.site.pv, profile_id: form.pvProfileId, profile: null, live_requested: form.livePv },
  };

  const bd = base.design;
  const design = structuredClone(bd);
  design.pv = { ...design.pv, kwdc: num(form.pvKwdc) ?? 0, mount: form.pvMount };
  const bessKw = num(form.bessKw) ?? 0;
  design.bess = {
    ...design.bess,
    kw: bessKw,
    kwh_usable: bessKw > 0 ? num(form.bessKwhUsable) : 0,
    kwh_nameplate: bessKw > 0 ? num(form.bessKwhNameplate) : 0,
    siting: form.bessSiting,
  };
  design.genset = {
    ...design.genset,
    source: form.gensetSource,
    rated_kw: form.gensetSource === 'none' ? 0 : num(form.gensetKw),
    tank_gal: form.gensetSource === 'none' ? 0 : num(form.gensetTank),
    fuel: form.gensetFuel,
    dispatch_mode: form.gensetMode,
    permit_non_emergency_tier4: form.gensetMode === 'economic' ? form.gensetPermitTier4 : false,
    nfpa110_class: form.gensetSource === 'none' ? null : form.nfpaClass === 'other' ? num(form.nfpaClassOther) : form.nfpaClass === '' ? null : num(form.nfpaClass),
  };
  design.dispatch = { ...design.dispatch, islanded_strategy: form.strategy, peak_shaving: form.peakShaving, allow_export: form.allowExport };

  const a = structuredClone(base.assumptions);
  if (form.taxStatus === 'tax_exempt') {
    a.tax_status = 'tax_exempt';
    a.tax_rate = quantity(0, 'fraction', 'user');
  } else if (form.taxStatus === 'taxable') {
    const r = num(form.taxRatePct);
    a.tax_status = 'taxable';
    if (r === null || Number.isNaN(r) || r <= 0 || r > 60) {
      localErrors.push({ code: 'TAX_RATE_REQUIRED', path: 'assumptions.tax_rate', message: 'Enter the owner income tax rate as a percent between 0 and 60 (greater than 0 for a taxable owner).' });
    } else {
      a.tax_rate = quantity(r / 100, 'fraction', 'user');
    }
  } else {
    localErrors.push({ code: 'TAX_STATUS_REQUIRED', path: 'assumptions.tax_status', message: 'Choose the owner tax status: tax-exempt (elective pay) or taxable. It changes how tax credits are valued.' });
  }
  a.itc = {
    ...a.itc,
    begin_construction: form.boc || null,
    placed_in_service: form.pis || null,
    pwa: form.pwa,
    domestic_content: form.domestic,
    feoc_attested: form.feoc,
  };
  if (form.tariffMode === 'simple') {
    const e = num(form.escalationPct);
    if (e !== null) a.escalation = { ...a.escalation, electricity: quantity(e / 100, 'fraction/yr', 'user') };
  }
  const d = num(form.discountPct);
  if (d !== null) a.discount_rate = quantity(d / 100, 'fraction', 'user');
  const h = num(form.horizon);
  if (h !== null) a.horizon_years = quantity(h, 'yr', 'user');
  const bq = num(form.bessUsdPerKwh);
  if (bq !== null) a.capex = { ...a.capex, bess_usd_per_kwh: quantity(bq, 'USD/kWh', 'quote') };
  const pq = num(form.pvUsdPerWdc);
  if (pq !== null) a.capex = { ...a.capex, pv_roof_usd_per_wdc: quantity(pq, 'USD/Wdc', 'quote') };
  const fq = num(form.dieselUsd);
  if (fq !== null) a.fuel = { ...a.fuel, diesel_usd_per_gal: quantity(fq, 'USD/gal', 'user') };

  // Optional user assumptions (status V): blank = omitted so the engine default applies. Out of range = field error.
  const optErr = (path, message) => localErrors.push({ code: 'OUT_OF_RANGE', path, message });
  const sr = num(form.spinningReservePct);
  if (sr !== null) {
    if (Number.isNaN(sr) || sr < 0 || sr > 50) optErr(FIELD_PATHS.spinningReservePct, 'Spinning reserve must be a percent from 0 to 50 (0 turns the rule off).');
    else a.genset = { ...a.genset, spinning_reserve_fraction: quantity(sr / 100, 'fraction', 'user') };
  }
  const ic = num(form.interconnectionUsd);
  if (ic !== null) {
    if (Number.isNaN(ic) || ic < 0) optErr(FIELD_PATHS.interconnectionUsd, 'Interconnection cost must be a number of USD, 0 or more.');
    else a.capex = { ...a.capex, interconnection_usd: quantity(ic, 'USD', 'quote') };
  }
  if (form.macrsNonEnergyYears !== '' && form.macrsNonEnergyYears !== null && form.macrsNonEnergyYears !== undefined) {
    if (!MACRS_NON_ENERGY_CHOICES.includes(String(form.macrsNonEnergyYears))) optErr(FIELD_PATHS.macrsNonEnergyYears, 'Choose a MACRS class of 5, 7 or 15 years.');
    else a.macrs = { ...a.macrs, non_energy_class_years: quantity(Number(form.macrsNonEnergyYears), 'yr', 'user') };
  }

  return { site, design, assumptions: a, localErrors, budget_cap_usd: num(form.budgetCap) };
}

/** Tier shown by the banner for the current form. */
export function tierOf(form, base) {
  if (form.loadSource === 'csv') return form.csvTier;
  // The Tampa real-data sample is NREL ComStock simulation output, not meter data: tier 'modelled'.
  if (base.site.id === 'tampa-outpatient-real') return 'modelled';
  return base.site.load.tier;
}
