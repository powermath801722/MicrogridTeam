import { Suspense, lazy } from 'react';
import { Link } from 'react-router-dom';
import { useStudy } from '../components/AppState.jsx';
import { EMPTY_STATES, BANNERS } from '../content/ui.js';

// The dashboard is built by charts-dashboard-engineer. Resolved with import.meta.glob so this page still
// builds (and shows a plain summary) while src/charts/Dashboard.jsx does not exist yet.
const dashboardLoaders = import.meta.glob('../charts/Dashboard.jsx');
const key = Object.keys(dashboardLoaders)[0];
const Dashboard = key ? lazy(dashboardLoaders[key]) : null;

export function Fallback({ result }) {
  const f = result.finance || {};
  return (
    <section aria-labelledby="fallback-h">
      <h2 id="fallback-h">Summary</h2>
      <p>The dashboard view is not available in this build. Key results:</p>
      <dl>
        <dt>Net present value</dt>
        <dd>{f.npv_usd == null ? 'n/a' : `${Math.round(f.npv_usd).toLocaleString('en-US')} USD`}</dd>
        <dt>Share of outage start times survived</dt>
        <dd>{result.outage ? `${Math.round(result.outage.fraction_survived * 1000) / 10} %` : 'n/a'}</dd>
        {result.outage && result.outage.fraction_survived_without_genset != null ? (
          <>
            <dt>Share survived without the generator</dt>
            <dd>{Math.round(result.outage.fraction_survived_without_genset * 1000) / 10} %</dd>
          </>
        ) : null}
      </dl>
      {result.outage && result.outage.genset_dependent ? (
        <p className="mg-banner mg-banner-warn" role="status">
          The outage goal is met only while the generator runs. If the generator fails, the goal is not met: a single point of failure.
        </p>
      ) : null}
    </section>
  );
}

export default function Results() {
  const { result, sizing, notice } = useStudy();
  if (!result) {
    return (
      <div>
        <h1>Results</h1>
        <p>{EMPTY_STATES.noResult}</p>
        <p>
          <Link to="/">Choose a sample site</Link> or <Link to="/study">enter your own</Link>.
        </p>
      </div>
    );
  }
  return (
    <div>
      <h1>Results: {result.site && result.site.name}</h1>
      {!Dashboard && result.site && (result.site.synthetic || result.site.load_tier === 'modelled') ? <p className="mg-banner mg-banner-warn" role="status">{BANNERS.synthetic}</p> : null}
      {notice ? <p className="mg-banner mg-banner-warn" role="status">{notice}</p> : null}
      <nav aria-label="Next steps" className="mg-actions">
        <Link className="mg-button" to="/proposal">
          Create a proposal
        </Link>
        <Link className="mg-button" to="/study">
          Change the inputs
        </Link>
      </nav>
      {Dashboard ? (
        <Suspense fallback={<p role="status">Loading the dashboard…</p>}>
          <Dashboard result={result} sizing={sizing} />
        </Suspense>
      ) : (
        <Fallback result={result} />
      )}
    </div>
  );
}
