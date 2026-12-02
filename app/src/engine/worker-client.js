// worker-client.js: engine client for the UI (ADR 0002 §3.13). Owner: dispatch-optimization-engineer (Ingrid).
// Uses a module Web Worker when available; otherwise (jsdom tests, forceInline) runs the same handleMessage inline,
// loaded lazily so the engine stays out of the main bundle chunk.

let seq = 0;

export function createEngineClient({ forceInline = false } = {}) {
  const pending = new Map(); // id -> { resolve, reject, onProgress, expect }
  let worker = null;
  if (!forceInline && typeof Worker !== 'undefined') {
    try {
      worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    } catch {
      worker = null;
    }
  }
  const mode = worker ? 'worker' : 'inline';

  const onReply = (m) => {
    const p = m && pending.get(m.id);
    if (!p) return;
    if (m.type === 'progress') { if (p.onProgress) p.onProgress(m.done, m.total); return; }
    pending.delete(m.id);
    if (m.type === 'error') {
      const err = new Error(m.error && m.error.message ? m.error.message : 'Engine error');
      err.code = m.error && m.error.code;
      p.reject(err);
    } else if (m.type === p.expect) {
      p.resolve(m.type === 'result' ? m.result : m.type === 'sizing' ? m.sizing : m.parsed);
    } else {
      p.reject(Object.assign(new Error(`Unexpected reply type ${m.type}`), { code: 'BAD_REPLY' }));
    }
  };
  if (worker) {
    worker.onmessage = (e) => onReply(e.data);
    worker.onerror = (e) => {
      for (const [id, p] of pending) {
        pending.delete(id);
        p.reject(Object.assign(new Error(e && e.message ? e.message : 'Worker failed'), { code: 'WORKER_ERROR' }));
      }
    };
  }

  const send = (msg, expect, onProgress = null) => new Promise((resolve, reject) => {
    const id = `req-${++seq}`;
    pending.set(id, { resolve, reject, onProgress, expect });
    const full = { ...msg, id };
    if (worker) worker.postMessage(full);
    else {
      import('./worker.js').then(({ handleMessage }) => handleMessage(full, onReply), (err) => {
        pending.delete(id);
        reject(Object.assign(new Error(String(err && err.message)), { code: 'ENGINE_LOAD_FAILED' }));
      });
    }
  });

  return {
    mode,
    analyze: (site, design, assumptions, options = {}) => send({ type: 'analyze', site, design, assumptions, options }, 'result'),
    size: (site, design, assumptions, { budget_cap_usd = null, onProgress = null } = {}) =>
      send({ type: 'size', site, design, assumptions, options: { budget_cap_usd } }, 'sizing', onProgress),
    parseCsv: (text, byte_length) => send({ type: 'parse_csv', text, byte_length }, 'csv'),
    terminate: () => {
      if (worker) worker.terminate();
      for (const [id, p] of pending) {
        pending.delete(id);
        p.reject(Object.assign(new Error('Engine client terminated'), { code: 'TERMINATED' }));
      }
    },
  };
}
