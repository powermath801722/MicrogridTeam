// Progress and error display for a study run. Error text is rendered as text, never HTML.
export default function RunStatus({ status, errors = [], error, onDismiss }) {
  return (
    <div>
      <div role="status" aria-live="polite" className="mg-status">
        {status.phase === 'analyzing' ? <p>Running the analysis. This usually takes a few seconds.</p> : null}
        {status.phase === 'sizing' ? (
          <p>
            Searching candidate designs
            {status.total ? ` (${status.done} of ${status.total})` : ''}.
            {status.total ? <progress max={status.total} value={status.done} aria-label="Sizing progress" /> : null}
          </p>
        ) : null}
      </div>
      {error ? (
        <div role="alert" className="mg-alert">
          <p>
            <strong>{error.code}</strong>: {error.message}
          </p>
          {onDismiss ? (
            <button type="button" onClick={onDismiss}>
              Dismiss
            </button>
          ) : null}
        </div>
      ) : null}
      {errors.length ? (
        <div role="alert" className="mg-alert">
          <p>The study could not run. Fix these inputs and try again:</p>
          <ul>
            {errors.map((e, i) => (
              <li key={`${e.code}-${e.path}-${i}`}>
                {e.path ? <code>{e.path}</code> : null} {e.message} <span className="mg-code">({e.code})</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
