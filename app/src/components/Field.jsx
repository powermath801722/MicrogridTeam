import { useId } from 'react';

/**
 * Labelled form control with unit, default-source hint and an inline error tied by aria-describedby
 * (REQ-DAT-01 AC2). `children` is a render function (props) => <input .../> so the control receives
 * its id and aria attributes.
 */
export default function Field({ label, unit, hint, error, required, children, className = '' }) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errId = error ? `${id}-err` : undefined;
  const describedBy = [hintId, errId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={`mg-field ${error ? 'mg-field-invalid' : ''} ${className}`}>
      <label htmlFor={id}>
        {label}
        {unit ? <span className="mg-unit"> ({unit})</span> : null}
        {required ? <span className="mg-required"> required</span> : null}
      </label>
      {children({ id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined })}
      {hint ? (
        <p className="mg-hint" id={hintId}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p className="mg-error" id={errId}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function CheckField({ label, hint, error, checked, onChange, name }) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errId = error ? `${id}-err` : undefined;
  const describedBy = [hintId, errId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={`mg-field mg-check ${error ? 'mg-field-invalid' : ''}`}>
      <input id={id} type="checkbox" name={name} checked={checked} onChange={(e) => onChange(e.target.checked)} aria-describedby={describedBy} aria-invalid={error ? true : undefined} />
      <label htmlFor={id}>{label}</label>
      {hint ? (
        <p className="mg-hint" id={hintId}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p className="mg-error" id={errId}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
