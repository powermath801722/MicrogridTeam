// worker.js: Web Worker wrapper around the engine (ADR 0002 §3.13). Owner: dispatch-optimization-engineer (Ingrid).
// handleMessage is a pure dispatcher (also used inline by worker-client.js when Worker is unavailable).
// Progress: at most one 'progress' message per 2 % step (50 steps), never affecting results.

import { runAnalysis } from './index.js';
import { runSizing } from './sizing.js';
import { parseLoadCsv } from './load.js';

function plainArr(a) {
  return a === null || a === undefined ? null : ArrayBuffer.isView(a) ? Array.from(a) : a;
}

/** Handle one request message; `post` receives every reply in order. Never throws. */
export function handleMessage(msg, post) {
  const id = msg && typeof msg.id === 'string' ? msg.id : '';
  try {
    if (!msg || typeof msg !== 'object') throw Object.assign(new Error('Message must be an object.'), { code: 'BAD_MESSAGE' });
    if (msg.type === 'analyze') {
      post({ type: 'result', id, result: runAnalysis(msg.site, msg.design, msg.assumptions, msg.options || {}) });
    } else if (msg.type === 'size') {
      let lastStep = -1;
      const onProgress = (done, total) => {
        const step = total > 0 ? Math.floor((50 * done) / total) : 50;
        if (step > lastStep) { lastStep = step; post({ type: 'progress', id, done, total }); }
      };
      const o = msg.options || {};
      const sizing = runSizing(msg.site, msg.design, msg.assumptions, { budget_cap_usd: o.budget_cap_usd ?? null, onProgress });
      post({ type: 'sizing', id, sizing });
    } else if (msg.type === 'parse_csv') {
      const p = parseLoadCsv(msg.text, { byte_length: msg.byte_length });
      const parsed = p.ok ? { ...p, site_kw: plainArr(p.site_kw), critical_kw: plainArr(p.critical_kw) } : p;
      post({ type: 'csv', id, parsed });
    } else {
      throw Object.assign(new Error(`Unknown message type "${String(msg.type).slice(0, 40)}".`), { code: 'UNKNOWN_TYPE' });
    }
  } catch (err) {
    post({ type: 'error', id, error: { code: (err && err.code) || 'UNEXPECTED', message: String((err && err.message) || err) } });
  }
}

// Register only inside a dedicated worker scope.
/* global self, WorkerGlobalScope */
if (typeof WorkerGlobalScope !== 'undefined' && typeof self !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = (e) => handleMessage(e.data, (m) => self.postMessage(m));
}
