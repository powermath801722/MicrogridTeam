import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Field, { CheckField } from '../components/Field.jsx';
import CsvUpload from '../components/CsvUpload.jsx';
import LoadTierBanner from '../components/LoadTierBanner.jsx';
import RunStatus from '../components/RunStatus.jsx';
import { useServices } from '../components/AppState.jsx';
import { useRunStudy } from '../components/useRunStudy.js';
import { EMPTY_STATES, PRIVACY_COPY } from '../content/ui.js';
import { FEOC_ATTESTED_NOTE, FEOC_NOT_ATTESTED_NOTE, PERMIT_AHJ_NOTE, ITC_ADVISER_CAVEAT } from '../content/disclaimers.js';
import { BUILDING_TYPES, EGRID_SUBREGIONS, FIELD_PATHS, buildInputs, errorsFor, formFromBundle, tierOf } from './studyModel.js';

function defaultHint(base, group, key) {
  const q = base && base.assumptions && (key ? base.assumptions[group] && base.assumptions[group][key] : base.assumptions[group]);
  if (q && typeof q === 'object' && 'value' in q) return `Blank uses the default: ${q.value} ${q.unit} [${q.source}]`;
  return undefined;
}

export default function Study() {
  const services = useServices();
  const { run, status, errors: runErrors, error, dismissError, busy } = useRunStudy();
  const [samples, setSamples] = useState(null); // module | null
  const [samplesLoaded, setSamplesLoaded] = useState(false);
  const [schema, setSchema] = useState(null);
  const [pv, setPv] = useState(null);
  const [sampleId, setSampleId] = useState('');
  const [base, setBase] = useState(null);
  const [form, setForm] = useState(null);
  const [csv, setCsv] = useState(null);
  const [fieldErrors, setFieldErrors] = useState([]);
  const summaryRef = useRef(null);

  useEffect(() => {
    let live = true;
    Promise.all([services.getSamples(), services.getSchema(), services.getPv()]).then(([s, sc, p]) => {
      if (!live) return;
      setSamples(s);
      setSchema(sc);
      setPv(p);
      setSamplesLoaded(true);
      if (s && s.SAMPLE_SITES && s.SAMPLE_SITES.length) {
        const id = s.SAMPLE_SITES[0].id;
        const b = s.loadSampleSite(id);
        setSampleId(id);
        setBase(b);
        setForm(formFromBundle(b));
      }
    });
    return () => {
      live = false;
    };
  }, [services]);

  const set = useCallback((name) => (e) => {
    const v = e && e.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e;
    setForm((f) => ({ ...f, [name]: v }));
  }, []);

  const bounds = useCallback((path) => (schema && schema.BOUNDS && schema.BOUNDS[path]) || {}, [schema]);
  const allErrors = useMemo(() => [...fieldErrors, ...runErrors], [fieldErrors, runErrors]);
  const err = (name) => {
    const m = errorsFor(allErrors, FIELD_PATHS[name]);
    return m.length ? m.map((e) => e.message).join(' ') : undefined;
  };
  const tier = form && base ? tierOf(form, base) : 'synthetic';

  function loadSample() {
    const b = samples.loadSampleSite(sampleId);
    setBase(b);
    setForm(formFromBundle(b));
    setCsv(null);
    setFieldErrors([]);
  }

  async function onSubmit(e) {
    e.preventDefault();
    const built = buildInputs(form, base, csv);
    // A number input holding unparseable text reports value '' (browser) and would silently fall back to a default.
    const badInputs = Array.from(e.currentTarget.querySelectorAll('input[type=number]'))
      .filter((el) => el.validity && el.validity.badInput)
      .map((el) => ({ code: 'NOT_A_NUMBER', path: FIELD_PATHS[el.name] || el.name || undefined, message: 'This is not a number. Enter digits only (for example 12.5); the default is not used for an unreadable entry.' }));
    let errors = [...badInputs, ...built.localErrors];
    if (!errors.length && schema && schema.validateAll) {
      const v = schema.validateAll(built.site, built.design, built.assumptions);
      if (!v.ok) errors = v.errors;
    }
    setFieldErrors(errors);
    if (errors.length) {
      if (summaryRef.current) summaryRef.current.focus();
      return;
    }
    const { site, design, assumptions } = built;
    let notice = null;
    if (form.livePv) {
      const client = await services.getPvwattsClient();
      if (client && client.fetchLiveProfile) {
        const r = await client.fetchLiveProfile({
          lat_deg: site.location.lat_deg,
          lon_deg: site.location.lon_deg,
          tilt_deg: 20,
          azimuth_deg: 180,
          losses_fraction: design.pv.system_loss && design.pv.system_loss.value,
          dc_ac_ratio: design.pv.dc_ac_ratio && design.pv.dc_ac_ratio.value,
          inverter_eff: design.pv.inverter_eff && design.pv.inverter_eff.value,
        });
        if (r && r.ok) site.pv = { ...site.pv, profile: r.profile };
        else notice = `Live solar data could not be retrieved${r && r.message ? ` (${r.message})` : ''}. The bundled typical-year solar profile was used instead.`;
      } else {
        notice = 'Live solar data is not available in this build. The bundled typical-year solar profile was used instead.';
      }
    }
    await run({ site, design, assumptions }, { sizing: form.runSizing, budget_cap_usd: built.budget_cap_usd, notice });
  }

  if (!samplesLoaded) return <p role="status">Loading the questionnaire…</p>;
  if (!form || !base) {
    return (
      <div>
        <h1>Site study</h1>
        <div role="alert" className="mg-alert">
          <p>The sample site data is not available in this build, so the questionnaire cannot start.</p>
        </div>
      </div>
    );
  }

  const nb = (path) => {
    const { min, max } = bounds(path);
    return { min, max, step: 'any' };
  };
  const num = (name, label, unit, extra = {}) => (
    <Field label={label} unit={unit} error={err(name)} hint={extra.hint} required={extra.required}>
      {(p) => <input {...p} name={name} type="number" inputMode="decimal" value={form[name]} onChange={set(name)} placeholder={extra.placeholder} {...nb(FIELD_PATHS[name])} />}
    </Field>
  );
  const select = (name, label, options, extra = {}) => (
    <Field label={label} unit={extra.unit} error={err(name)} hint={extra.hint}>
      {(p) => (
        <select {...p} value={form[name]} onChange={set(name)}>
          {options.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
  const check = (name, label, extra = {}) => <CheckField label={label} hint={extra.hint} error={err(name)} checked={form[name]} onChange={(v) => setForm((f) => ({ ...f, [name]: v }))} name={name} />;

  const hasBess = Number(form.bessKw) > 0;
  const hasGenset = form.gensetSource !== 'none';
  const showHint = !form.boc || !form.pis;
  const pvProfiles = pv && pv.PV_PROFILES ? pv.PV_PROFILES : null;
  const sampleList = samples.SAMPLE_SITES;
  const unmapped = allErrors.filter((e) => !Object.values(FIELD_PATHS).some((p) => errorsFor([e], p).length));

  return (
    <div>
      <h1>Site study</h1>
      <p>Answer the questions below, or start from a built-in sample. Every field shows its unit; defaults show their source.</p>
      <p className="mg-hint">{PRIVACY_COPY}</p>

      <form onSubmit={onSubmit} noValidate aria-label="Site questionnaire">
        <div tabIndex={-1} ref={summaryRef} className="mg-summary">
          {allErrors.length ? (
            <div role="alert" className="mg-alert">
              <p>
                <strong>{allErrors.length} problem{allErrors.length === 1 ? '' : 's'} to fix before the study can run.</strong>
              </p>
              <ul>
                {allErrors.map((e, i) => (
                  <li key={`${e.code}-${e.path}-${i}`}>
                    {e.path ? <code>{e.path}</code> : null} {e.message}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        <fieldset>
          <legend>1. Start from a sample</legend>
          <Field label="Sample site">
            {(p) => (
              <select {...p} value={sampleId} onChange={(e) => setSampleId(e.target.value)}>
                {sampleList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <button type="button" onClick={loadSample}>
            Load sample values into the form
          </button>
        </fieldset>

        <fieldset>
          <legend>2. Location and building</legend>
          <Field label="Site name" error={err('name')} required>
            {(p) => <input {...p} type="text" maxLength={200} value={form.name} onChange={set('name')} />}
          </Field>
          {num('lat', 'Latitude', 'degrees', { required: true })}
          {num('lon', 'Longitude', 'degrees', { required: true })}
          {num('utcOffset', 'Standard-time offset from UTC', 'hours, no daylight saving', { hint: 'Used only to align solar data to local standard time.' })}
          <Field label="eGRID subregion" error={err('egrid')} required hint="Selects the emission factors (eGRID2023). Pick the subregion for the site's utility territory.">
            {(p) => (
              <>
                <input {...p} type="text" list="egrid-list" value={form.egrid} onChange={set('egrid')} autoComplete="off" />
                <datalist id="egrid-list">
                  {EGRID_SUBREGIONS.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </>
            )}
          </Field>
          {select('buildingType', 'Building type', BUILDING_TYPES.map((t) => [t, t.replace('_', ' ')]))}
          {num('floorArea', 'Floor area', 'm²')}
          {num('roofArea', 'Usable roof area', 'm²', { hint: 'Limits the PV size (default density 0.18 kWdc per m²).' })}
          {num('carport', 'Carport parking spaces', 'count', { hint: '0 means none.' })}
          {pvProfiles ? (
            select('pvProfileId', 'Solar resource profile', pvProfiles.map((p) => [p.id, p.label || p.id]), { hint: 'Bundled typical-year profile [S11 H]. Choose the one closest to the site.' })
          ) : (
            <p className="mg-hint">Solar profile: {form.pvProfileId || 'bundled default'}.</p>
          )}
          {check('livePv', 'I agree to send latitude, longitude, system size, tilt, azimuth and losses to get a live PVWatts profile (optional)', {
            hint: 'Consent: if ticked, exactly these values are sent to our server, which asks PVWatts for a live profile: latitude, longitude, system size, tilt, azimuth and system losses. Nothing else leaves the browser. If the request fails, the bundled profile is used and a notice is shown.',
          })}
        </fieldset>

        <fieldset>
          <legend>3. Utility and tariff</legend>
          {select('tariffMode', 'Tariff source', [['sample', `Use the sample tariff (${base.site.tariff && base.site.tariff.name ? base.site.tariff.name : 'sample'})`], ['simple', 'Enter a simple flat tariff']])}
          {form.tariffMode === 'simple' ? (
            <>
              {num('fixedMonthly', 'Fixed monthly charge', 'USD/month')}
              {num('energyRate', 'Energy rate', 'USD/kWh', { required: true })}
              {num('demandRate', 'Demand charge', 'USD/kW-month')}
              {select('exportMode', 'Export compensation', [['net_billing', 'Net billing'], ['net_metering', 'Net metering'], ['none', 'No export credit']])}
              {form.exportMode !== 'none' ? num('exportRate', 'Export rate', 'USD/kWh') : null}
              {num('escalationPct', 'Electricity price escalation', 'percent per year')}
            </>
          ) : (
            (() => {
              const t = base.site.tariff || {};
              return t.illustrative === true
                ? <p className="mg-hint">The sample tariff is illustrative, not a real utility rate.</p>
                : <p className="mg-hint">Tariff: {t.name || 'sample tariff'}. This is a published utility rate.</p>;
            })()
          )}
        </fieldset>

        <fieldset>
          <legend>4. Load data</legend>
          {select('loadSource', 'Load source', [['sample', 'Use the sample interval data'], ['csv', 'Upload my own hourly CSV']])}
          {form.loadSource === 'csv' ? (
            <>
              {select('csvTier', 'How would you describe this data?', [['L1', 'L1: utility interval data'], ['L2', 'L2: metered or sub-metered data'], ['modelled', 'Modelled data (e.g. ComStock or other simulation)']], { hint: 'Your label. Anything that is not hourly interval data is not accepted in v1.' })}
              <CsvUpload onParsed={setCsv} />
            </>
          ) : null}
          <LoadTierBanner tier={tier} synthetic={form.loadSource === 'sample' && base.site.synthetic} />
          {err('loadSource') ? <p className="mg-error">{err('loadSource')}</p> : null}
        </fieldset>

        <fieldset>
          <legend>5. Critical load</legend>
          {select('criticalMode', 'How is the critical load defined?', [
            ['percent', 'A percentage of the site load'],
            ['flat_kw', 'A flat kW'],
            ['series', 'A critical_kw hourly column (from the CSV or sample)'],
          ])}
          {form.criticalMode === 'percent' ? num('criticalPercent', 'Critical load fraction', 'percent of site load', { required: true, hint: 'Critical load is never allowed to exceed site load.' }) : null}
          {form.criticalMode === 'flat_kw' ? num('criticalFlat', 'Critical load', 'kW', { required: true }) : null}
        </fieldset>

        <fieldset>
          <legend>6. Design options</legend>
          <h3>Solar PV</h3>
          {num('pvKwdc', 'PV size', 'kWdc', { hint: 'DC nameplate. 0 means no PV.' })}
          {select('pvMount', 'Mounting', [['roof', 'Roof'], ['carport', 'Carport']])}
          <h3>Battery</h3>
          {num('bessKw', 'Battery power', 'kW (AC)', { hint: '0 means no battery.' })}
          {hasBess ? (
            <>
              {num('bessKwhUsable', 'Battery usable energy', 'kWh usable', { required: true, hint: 'Usable must not exceed nameplate.' })}
              {num('bessKwhNameplate', 'Battery nameplate energy', 'kWh nameplate', { required: true })}
              {select('bessSiting', 'Siting', [['outdoor', 'Outdoor'], ['indoor', 'Indoor (adds a fire-protection cost line)']])}
            </>
          ) : null}
          <h3>Generator</h3>
          {select('gensetSource', 'Generator', [['none', 'None'], ['existing', 'Existing generator'], ['new', 'New generator']])}
          {hasGenset ? (
            <>
              {num('gensetKw', 'Generator rating', 'kW', { required: true })}
              {num('gensetTank', 'Fuel tank size', 'gal', { required: true, hint: 'Required: the simulation never assumes unlimited fuel.' })}
              {select('gensetFuel', 'Fuel', [['diesel', 'Diesel'], ['natural_gas', 'Natural gas']])}
              {select('gensetMode', 'Operating mode', [['emergency_only', 'Emergency only (outages and tests)'], ['economic', 'Also run for economics (needs a permit)']])}
              {form.gensetMode === 'economic'
                ? check('gensetPermitTier4', 'The generator is permitted for non-emergency operation', { hint: PERMIT_AHJ_NOTE })
                : null}
              {select('nfpaClass', 'NFPA 110 Class (hours of run time on stored fuel; optional, set by your PE/AHJ)', [['', 'Not set (tank not checked against a Class)'], ['0.083', 'Class 0.083 (5 min)'], ['0.25', 'Class 0.25 (15 min)'], ['2', 'Class 2 (2 h)'], ['6', 'Class 6 (6 h)'], ['48', 'Class 48 (48 h)'], ['other', 'Other (enter hours)']], { unit: 'hours', hint: 'Optional. If set, the tank run time is checked against this Class and a warning is shown if it falls short. The study does not choose a Class; unverified (V), confirm with your PE and AHJ.' })}
              {form.nfpaClass === 'other' ? num('nfpaClassOther', 'NFPA 110 Class, other', 'hours of run time') : null}
            </>
          ) : null}
          <h3>Operation</h3>
          {select('strategy', 'Outage dispatch strategy', [['LF', 'Load following'], ['CC', 'Cycle charging']])}
          {check('peakShaving', 'Use the battery for peak shaving')}
          {check('allowExport', 'Allow export to the grid')}
        </fieldset>

        <fieldset>
          <legend>7. Schedule and tax credit inputs</legend>
          <Field label="Construction start date" unit="date" error={err('boc')} hint="Beginning of construction, as defined in IRS Notice 2025-42 [S27 H].">
            {(p) => <input {...p} type="date" value={form.boc} onChange={set('boc')} />}
          </Field>
          <Field label="Placed-in-service date" unit="date" error={err('pis')}>
            {(p) => <input {...p} type="date" value={form.pis} onChange={set('pis')} />}
          </Field>
          {showHint ? <p className="mg-hint">{EMPTY_STATES.noItcDates}</p> : null}
          {check('pwa', 'Prevailing wage and apprenticeship requirements will be met')}
          {check('domestic', 'Domestic content bonus is expected')}
          {check('feoc', 'I attest that the equipment meets the foreign-entity-of-concern (FEOC) rules', {
            error: err('feoc'),
            hint: form.feoc ? FEOC_ATTESTED_NOTE : FEOC_NOT_ATTESTED_NOTE,
          })}
          {select('taxStatus', 'Owner tax status', [['', 'Choose…'], ['tax_exempt', 'Tax-exempt (elective pay)'], ['taxable', 'Taxable']], {
            hint: form.taxStatus === ''
              ? 'Required. Tax-exempt owners (clinics, schools, public utilities) may receive the credit as an elective-pay payment; taxable owners take it against income tax. Not tax advice; confirm with a qualified tax adviser.'
              : 'Not tax advice; confirm with a qualified tax adviser.',
          })}
          {form.taxStatus === 'taxable' ? num('taxRatePct', 'Owner income tax rate', 'percent', { required: true, hint: 'Combined federal and state rate the owner pays.' }) : null}
          <p className="mg-hint">{ITC_ADVISER_CAVEAT}</p>
        </fieldset>

        <fieldset>
          <legend>8. Resilience goal</legend>
          {num('goalHours', 'Outage duration to survive', 'hours', { required: true })}
          {num('goalPercent', 'Share of possible outage start times that must be survived', 'percent', { required: true })}
        </fieldset>

        <fieldset>
          <legend>9. Economics (optional overrides)</legend>
          <p className="mg-hint">Leave a field blank to keep the default and its source. Prices you enter are recorded as vendor quotes.</p>
          {num('discountPct', 'Discount rate (nominal)', 'percent per year', { hint: defaultHint(base, 'discount_rate') })}
          {num('horizon', 'Analysis horizon', 'years', { hint: defaultHint(base, 'horizon_years') })}
          {num('bessUsdPerKwh', 'Installed battery price', 'USD per kWh usable', { hint: defaultHint(base, 'capex', 'bess_usd_per_kwh') })}
          {num('pvUsdPerWdc', 'Installed rooftop PV price', 'USD per Wdc', { hint: defaultHint(base, 'capex', 'pv_roof_usd_per_wdc') })}
          {num('dieselUsd', 'Diesel price', 'USD per gal', { hint: defaultHint(base, 'fuel', 'diesel_usd_per_gal') })}
          {num('spinningReservePct', 'Spinning reserve', 'percent of islanded load, 0 to 50', { hint: 'Share of islanded load kept as running genset headroom. Blank uses the default 10 %, a user assumption (V) that is unsourced; confirm in an islanding study. 0 turns it off.' })}
          {num('interconnectionUsd', 'Utility-side interconnection cost', 'USD', { hint: "Utility's interconnection or upgrade estimate. Blank uses the default 0 USD (user assumption, V). Excluded from the ITC basis by default." })}
          {select('macrsNonEnergyYears', 'MACRS class for genset, controls, isolation and interconnection', [['', 'Default (7 years)'], ['5', '5 years'], ['7', '7 years'], ['15', '15 years']], { unit: 'years', hint: 'Blank uses the default 7 years (user assumption, V). Confirm with a tax adviser.' })}
          <Field label="Budget cap for the design search" unit="USD" hint="Optional. Only used when the design search below is ticked.">
            {(p) => <input {...p} type="number" min="0" step="any" value={form.budgetCap} onChange={set('budgetCap')} />}
          </Field>
          {check('runSizing', 'Also search candidate designs (takes longer)')}
        </fieldset>

        {unmapped.length ? <p className="mg-hint">Some problems refer to settings that are not on this form; see the list above.</p> : null}

        <div className="mg-actions">
          <button type="submit" className="mg-primary" disabled={busy}>
            Run analysis
          </button>
        </div>
        <RunStatus status={status} error={error} onDismiss={dismissError} errors={[]} />
      </form>
    </div>
  );
}
