import { Suspense, lazy, useState } from 'react';
import { Link } from 'react-router-dom';
import Field from '../components/Field.jsx';
import { useStudy } from '../components/AppState.jsx';
import { EMPTY_STATES } from '../content/ui.js';

// Proposal is built by proposal-export-engineer; resolved with import.meta.glob so this page builds without it.
const loaders = import.meta.glob('../proposal/Proposal.jsx');
const key = Object.keys(loaders)[0];
const Proposal = key ? lazy(loaders[key]) : null;

const MAX_LOGO_BYTES = 1024 * 1024;
const todayIso = () => new Date().toISOString().slice(0, 10); // UI only, never the engine

export default function ProposalPage() {
  const { result, assumptions } = useStudy();
  const [branding, setBranding] = useState(() => ({
    company_name: '',
    logo_data_url: null,
    accent_color: '#1f5fbf',
    prepared_for: '', // never defaults to the site name (v1-feedback #11)
    date_iso: todayIso(),
  }));
  const [logoError, setLogoError] = useState('');
  const set = (k) => (e) => setBranding((b) => ({ ...b, [k]: e.target.value }));

  function onLogo(e) {
    const file = e.target.files && e.target.files[0];
    setLogoError('');
    if (!file) return setBranding((b) => ({ ...b, logo_data_url: null }));
    if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) {
      setLogoError('Choose a PNG, JPEG, GIF or WebP image.');
      return undefined;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setLogoError('The logo must be 1 MB or smaller.');
      return undefined;
    }
    const r = new FileReader();
    r.onload = () => setBranding((b) => ({ ...b, logo_data_url: String(r.result) }));
    r.onerror = () => setLogoError('The logo could not be read.');
    r.readAsDataURL(file);
    return undefined;
  }

  if (!result) {
    return (
      <div>
        <h1>Proposal</h1>
        <p>{EMPTY_STATES.noResult}</p>
        <p>
          <Link to="/">Choose a sample site</Link> or <Link to="/study">enter your own</Link>.
        </p>
      </div>
    );
  }

  return (
    <div>
      <h1>Proposal</h1>
      <form className="mg-branding mg-no-print" onSubmit={(e) => e.preventDefault()} aria-label="Proposal branding">
        <fieldset>
          <legend>Branding (stays in this browser)</legend>
          <Field label="Company name">{(p) => <input {...p} type="text" maxLength={200} value={branding.company_name} onChange={set('company_name')} />}</Field>
          <Field label="Prepared for">{(p) => <input {...p} type="text" maxLength={200} value={branding.prepared_for} onChange={set('prepared_for')} />}</Field>
          <Field label="Date" unit="date">{(p) => <input {...p} type="date" value={branding.date_iso} onChange={set('date_iso')} />}</Field>
          <Field label="Accent color">{(p) => <input {...p} type="color" value={branding.accent_color} onChange={set('accent_color')} />}</Field>
          <Field label="Logo" unit="image, 1 MB max" error={logoError || undefined}>
            {(p) => <input {...p} type="file" accept="image/png,image/jpeg,image/gif,image/webp" onChange={onLogo} />}
          </Field>
        </fieldset>
      </form>
      {Proposal ? (
        <Suspense fallback={<p role="status">Loading the proposal…</p>}>
          <Proposal result={result} assumptions={assumptions} branding={branding} />
        </Suspense>
      ) : (
        <p role="status">The proposal view is not available in this build.</p>
      )}
    </div>
  );
}
