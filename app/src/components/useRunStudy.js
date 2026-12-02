import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useServices, useStudy } from './AppState.jsx';

/**
 * Runs the engine for one set of inputs, stores the Result in app state, then routes to /results.
 * Long work happens in the worker (worker-client.js); this hook only tracks phase and progress.
 * errors: validation/engine errors ({code, path, message}); error: unexpected failure ({code, message}).
 */
export function useRunStudy() {
  const services = useServices();
  const { setStudy } = useStudy();
  const navigate = useNavigate();
  const [status, setStatus] = useState({ phase: 'idle', done: 0, total: 0 });
  const [errors, setErrors] = useState([]);
  const [error, setError] = useState(null);

  const run = useCallback(
    async ({ site, design, assumptions }, { sizing = false, budget_cap_usd = null, notice = null } = {}) => {
      setErrors([]);
      setError(null);
      setStatus({ phase: 'analyzing', done: 0, total: 0 });
      try {
        const engine = await services.getEngine();
        if (!engine) {
          setError({ code: 'ENGINE_UNAVAILABLE', message: 'The analysis engine is not available in this build.' });
          setStatus({ phase: 'idle', done: 0, total: 0 });
          return false;
        }
        const result = await engine.analyze(site, design, assumptions);
        if (!result || result.ok === false) {
          setErrors((result && result.errors) || [{ code: 'NO_RESULT', path: '', message: 'The engine returned no result.' }]);
          setStatus({ phase: 'idle', done: 0, total: 0 });
          return false;
        }
        let sizingResult = null;
        if (sizing) {
          setStatus({ phase: 'sizing', done: 0, total: 0 });
          sizingResult = await engine.size(site, design, assumptions, {
            budget_cap_usd,
            onProgress: (done, total) => setStatus({ phase: 'sizing', done, total }),
          });
        }
        setStudy({ site, design, assumptions, result, sizing: sizingResult, notice });
        setStatus({ phase: 'idle', done: 0, total: 0 });
        navigate('/results');
        return true;
      } catch (e) {
        setError({ code: (e && e.code) || 'ANALYSIS_FAILED', message: (e && e.message) || 'The analysis failed unexpectedly.' });
        setStatus({ phase: 'idle', done: 0, total: 0 });
        return false;
      }
    },
    [services, setStudy, navigate],
  );

  return { run, status, errors, error, dismissError: () => setError(null), busy: status.phase !== 'idle' };
}
