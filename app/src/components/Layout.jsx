import { NavLink, Link } from 'react-router-dom';
import { APP_NAME, NAV } from '../content/ui.js';
import { NOT_ADVICE_LONG } from '../content/disclaimers.js';
import { PRIVACY_NOTE } from '../data/resources.js';
import { useStudy } from './AppState.jsx';

const LINKS = [
  ['/', NAV.home, true],
  ['/study', NAV.study, false],
  ['/results', NAV.results, false],
  ['/proposal', NAV.proposal, false],
  ['/ask', NAV.ask, false],
  ['/resources', NAV.resources, false],
];

export function Header() {
  return (
    <header className="mg-header">
      <div className="mg-container mg-header-inner">
        <Link to="/" className="mg-brand">
          {APP_NAME}
        </Link>
        <nav aria-label="Main">
          <ul className="mg-nav">
            {LINKS.map(([to, label, end]) => (
              <li key={to}>
                <NavLink to={to} end={end}>
                  {label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </header>
  );
}

export function Footer() {
  const { result, clearStudy } = useStudy();
  return (
    <footer className="mg-footer">
      <div className="mg-container">
        <p>{NOT_ADVICE_LONG}</p>
        <p>{PRIVACY_NOTE}</p>
        <p className="mg-footer-links">
          <Link to="/resources">Resources and data sources</Link>
          {result ? (
            <button type="button" className="mg-link-button" onClick={clearStudy}>
              Clear study data
            </button>
          ) : null}
        </p>
      </div>
    </footer>
  );
}

export default function Layout({ children }) {
  return (
    <div className="mg-app">
      <a className="mg-skip" href="#main">
        Skip to main content
      </a>
      <Header />
      <main id="main" tabIndex={-1} className="mg-container mg-main">
        {children}
      </main>
      <Footer />
    </div>
  );
}
