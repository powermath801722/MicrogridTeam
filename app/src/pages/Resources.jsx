import ExternalLink from '../components/ExternalLink.jsx';
import { DATA_SOURCES, LIBRARIES, PRIVACY_NOTE, PROJECT_LINKS, STANDARDS } from '../data/resources.js';

const KIND_LABEL = { runtime: 'Runtime library', dev: 'Build and test tool', platform: 'Platform' };

function LibraryTable() {
  return (
    <div className="mg-table-wrap" tabIndex={0} role="region" aria-label="Libraries and platform documentation">
      <table>
        <caption>Libraries and platform, with official documentation</caption>
        <thead>
          <tr>
            <th scope="col">Name</th>
            <th scope="col">Version</th>
            <th scope="col">Kind</th>
            <th scope="col">Used for</th>
            <th scope="col">Documentation</th>
          </tr>
        </thead>
        <tbody>
          {LIBRARIES.map((l) => (
            <tr key={l.name}>
              <th scope="row">{l.name}</th>
              <td>{l.version || 'n/a'}</td>
              <td>{KIND_LABEL[l.kind] || l.kind}</td>
              <td>{l.purpose}</td>
              <td>
                <ExternalLink href={l.docs_url}>{`${l.name} documentation`}</ExternalLink>
                {l.source_id ? <span className="mg-code"> [{l.source_id} {l.status}]</span> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SourceTable({ rows, caption }) {
  return (
    <div className="mg-table-wrap" tabIndex={0} role="region" aria-label={caption}>
      <table>
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">ID</th>
            <th scope="col">Status</th>
            <th scope="col">Source</th>
            <th scope="col">Used for</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id || r.name}>
              <th scope="row">{r.id || 'n/a'}</th>
              <td>
                <abbr title={{ H: 'Primary source, verified', M: 'Reputable secondary source; confirm numbers', V: 'Vendor or unverified' }[r.status]}>{r.status}</abbr>
              </td>
              <td>
                <ExternalLink href={r.url}>{r.name}</ExternalLink>
              </td>
              <td>{r.used_for}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Resources() {
  return (
    <div>
      <h1>Resources</h1>
      <p>Every library, data source and standard this app relies on, with its source ID and verification status.</p>
      <p className="mg-hint">
        Status: H is a primary source checked against the publisher. M is a reputable secondary source; confirm exact numbers before quoting them. V is vendor or unverified and is never treated as settled. Standards are cited by name only; this app is not an engineering, legal or tax sign-off.
      </p>

      <section aria-labelledby="res-project">
        <h2 id="res-project">Project</h2>
        <ul>
          {PROJECT_LINKS.map((p) => (
            <li key={p.url}>
              <ExternalLink href={p.url}>{p.label}</ExternalLink>
              <span className="mg-code"> {p.url}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="res-libs">
        <h2 id="res-libs">Libraries and platform</h2>
        <LibraryTable />
      </section>

      <section aria-labelledby="res-data">
        <h2 id="res-data">Data sources</h2>
        <SourceTable rows={DATA_SOURCES} caption="Data sources and references" />
      </section>

      <section aria-labelledby="res-std">
        <h2 id="res-std">Standards and regulations</h2>
        <SourceTable rows={STANDARDS} caption="Standards, codes and regulations" />
      </section>

      <section aria-labelledby="res-priv">
        <h2 id="res-priv">Privacy</h2>
        <p>{PRIVACY_NOTE}</p>
      </section>
    </div>
  );
}
