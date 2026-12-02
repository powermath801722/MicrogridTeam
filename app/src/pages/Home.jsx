import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import RunStatus from '../components/RunStatus.jsx';
import { useServices } from '../components/AppState.jsx';
import { useRunStudy } from '../components/useRunStudy.js';
import { SYNTHETIC_NOTE } from '../content/disclaimers.js';
import { APP_NAME, TAGLINE, PRIVACY_COPY, BANNERS } from '../content/ui.js';

export default function Home() {
  const services = useServices();
  const { run, status, error, dismissError, errors, busy } = useRunStudy();
  const [samples, setSamples] = useState(undefined); // undefined = loading, null = unavailable
  const [running, setRunning] = useState('');

  useEffect(() => {
    let live = true;
    services.getSamples().then((m) => live && setSamples(m));
    return () => {
      live = false;
    };
  }, [services]);

  async function runSample(id) {
    setRunning(id);
    const bundle = samples.loadSampleSite(id);
    await run(bundle);
    setRunning('');
  }

  return (
    <div>
      <h1>{APP_NAME}</h1>
      <p className="mg-lead">{TAGLINE}</p>
      <p>
        Choose a built-in sample site to see a full study in one click, or <Link to="/study">enter your own site</Link>. {PRIVACY_COPY}
      </p>

      <h2>Sample sites</h2>
      <p className="mg-hint">{BANNERS.synthetic}</p>
      {samples === undefined ? <p role="status">Loading sample sites…</p> : null}
      {samples === null ? (
        <div role="alert" className="mg-alert">
          <p>Sample sites are not available in this build. You can still <Link to="/study">enter a site</Link>.</p>
        </div>
      ) : null}
      {samples ? (
        <ul className="mg-cards">
          {samples.SAMPLE_SITES.map((s) => (
            <li key={s.id} className="mg-card">
              <h3>{s.label}</h3>
              <p>{s.description}</p>
              <p className="mg-hint">Building type: {String(s.building_type).replace('_', ' ')}. {SYNTHETIC_NOTE}</p>
              <button type="button" className="mg-primary" onClick={() => runSample(s.id)} disabled={busy} aria-label={`Run study for ${s.label}`}>
                {running === s.id && busy ? 'Running…' : 'Run this sample'}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <RunStatus status={status} error={error} errors={errors} onDismiss={dismissError} />

      <h2>What this does</h2>
      <ul>
        <li>Sizes and simulates solar, battery and generator options against hourly load data.</li>
        <li>Tests resilience against an outage starting in every hour of the year.</li>
        <li>Estimates costs, tax credits and payback with every assumption sourced.</li>
        <li>
          Produces a cited proposal you can print. See the <Link to="/resources">full list of sources and libraries</Link>.
        </li>
      </ul>
    </div>
  );
}
