import { useId, useState } from 'react';
import { useServices } from './AppState.jsx';

const MAX_BYTES = 10 * 1024 * 1024; // mirrors schema.js CSV_MAX_BYTES (REQ-DAT-02 AC3)
const PREVIEW_ROWS = 12;

function readText(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error || new Error('The file could not be read.'));
    r.readAsText(file);
  });
}

function stats(kw) {
  let sum = 0;
  let peak = -Infinity;
  for (let i = 0; i < kw.length; i += 1) {
    sum += kw[i];
    if (kw[i] > peak) peak = kw[i];
  }
  return { annual_kwh: sum, peak_kw: peak, average_kw: kw.length ? sum / kw.length : 0 };
}

const fmt = (x) => (Number.isFinite(x) ? x.toLocaleString('en-US', { maximumFractionDigits: 1 }) : 'n/a');

/**
 * Reads a CSV in the browser (FileReader) and parses it through the engine client (a Web Worker).
 * The file content is never sent anywhere (REQ-DAT-02). onParsed(null | { fileName, parsed }).
 */
export default function CsvUpload({ onParsed }) {
  const services = useServices();
  const id = useId();
  const [state, setState] = useState({ phase: 'idle', errors: [], parsed: null, fileName: '' });

  async function onChange(e) {
    const file = e.target.files && e.target.files[0];
    onParsed(null);
    if (!file) {
      setState({ phase: 'idle', errors: [], parsed: null, fileName: '' });
      return;
    }
    if (file.size > MAX_BYTES) {
      setState({
        phase: 'error',
        fileName: file.name,
        parsed: null,
        errors: [{ code: 'CSV_TOO_LARGE', message: `The file is ${fmt(file.size / 1048576)} MB; the limit is 10 MB. Nothing was read.` }],
      });
      return;
    }
    setState({ phase: 'parsing', errors: [], parsed: null, fileName: file.name });
    try {
      const text = await readText(file);
      // UTF-16 (or binary) decoded as UTF-8 shows NUL or replacement characters.
      if (text.includes('\u0000') || text.includes('\uFFFD')) {
        setState({
          phase: 'error',
          fileName: file.name,
          parsed: null,
          errors: [{ code: 'CSV_ENCODING', message: 'This file does not look like UTF-8 text (it may be UTF-16 or a binary file). In Excel choose "Save as" and pick "CSV UTF-8 (Comma delimited)", then upload it again.' }],
        });
        return;
      }
      const engine = await services.getEngine();
      if (!engine) throw new Error('The analysis engine is not available in this build.');
      const parsed = await engine.parseCsv(text, file.size);
      if (!parsed || parsed.ok === false) {
        setState({ phase: 'error', fileName: file.name, parsed: null, errors: (parsed && parsed.errors) || [{ code: 'CSV_PARSE', message: 'The file could not be parsed.' }] });
        return;
      }
      setState({ phase: 'ok', errors: [], parsed, fileName: file.name });
      onParsed({ fileName: file.name, parsed });
    } catch (err) {
      setState({ phase: 'error', fileName: file.name, parsed: null, errors: [{ code: 'CSV_READ', message: (err && err.message) || 'The file could not be read.' }] });
    }
  }

  const { parsed } = state;
  return (
    <div className="mg-csv">
      <div className="mg-field">
        <label htmlFor={id}>
          Hourly interval CSV <span className="mg-unit">(columns timestamp_lst, site_kw, optional critical_kw; 8,760 rows; max 10 MB)</span>
        </label>
        <input id={id} type="file" accept=".csv,text/csv" onChange={onChange} aria-describedby={`${id}-help`} />
        <p className="mg-hint" id={`${id}-help`}>
          The file is read and parsed in this browser only. Timestamps are local standard time (no daylight saving). kW values are hourly averages.
        </p>
      </div>
      <div role="status" aria-live="polite">
        {state.phase === 'parsing' ? <p>Reading {state.fileName}…</p> : null}
        {state.phase === 'ok' ? <p>Loaded {state.fileName}: {parsed.rows} rows{parsed.dropped_feb29 ? ' (Feb 29 dropped)' : ''}.</p> : null}
      </div>
      {state.errors.length ? (
        <div role="alert" className="mg-alert">
          <p>
            <strong>The CSV was rejected.</strong> No study will use it.
          </p>
          <ul>
            {state.errors.map((e, i) => (
              <li key={`${e.code}-${i}`}>
                {e.row != null ? <strong>Row {e.row}{e.line != null ? ` (line ${e.line})` : ''}: </strong> : null}
                {e.message} <span className="mg-code">({e.code})</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {state.phase === 'ok' ? <Preview parsed={parsed} /> : null}
    </div>
  );
}

function Preview({ parsed }) {
  const s = stats(parsed.site_kw);
  const hasCritical = Array.isArray(parsed.critical_kw) || (parsed.critical_kw && parsed.critical_kw.length);
  const rows = [];
  for (let i = 0; i < Math.min(PREVIEW_ROWS, parsed.site_kw.length); i += 1) rows.push(i);
  return (
    <div className="mg-preview">
      <h4>Preview</h4>
      <p>
        Year {parsed.year}. Annual load {fmt(s.annual_kwh)} kWh; peak {fmt(s.peak_kw)} kW; average {fmt(s.average_kw)} kW.{' '}
        {hasCritical ? 'A critical_kw column was found.' : 'No critical_kw column; choose a percentage or flat critical load.'}
      </p>
      {parsed.data_year != null && parsed.data_year !== parsed.year ? (
        <p data-testid="csv-year-note">
          File year {parsed.data_year} mapped to simulation year {parsed.year}; January and February weekdays shift by one day.
        </p>
      ) : null}
      {parsed.warnings && parsed.warnings.length ? (
        <ul>
          {parsed.warnings.map((w, i) => (
            <li key={`${w.code}-${i}`}>{w.message}</li>
          ))}
        </ul>
      ) : null}
      <div className="mg-table-wrap" tabIndex={0} role="region" aria-label="First hours of the uploaded file">
        <table>
          <caption>First {rows.length} hours (hour 0 is Jan 1, 00:00 to 01:00 local standard time)</caption>
          <thead>
            <tr>
              <th scope="col">Hour</th>
              <th scope="col">site_kw (kW)</th>
              {hasCritical ? <th scope="col">critical_kw (kW)</th> : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((i) => (
              <tr key={i}>
                <th scope="row">{i}</th>
                <td>{fmt(parsed.site_kw[i])}</td>
                {hasCritical ? <td>{fmt(parsed.critical_kw[i])}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
