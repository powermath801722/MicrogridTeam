// Release gate: scan dist/, src/ and netlify/functions for secrets (REQ-SEC-01, team rule 3).
// Owner: devops-release-engineer. Exit 1 on any finding. Never prints a full match.
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SENTINEL = 'MGFS_SERVER_INDEX_SENTINEL_7f3a';
const NAMES = ['ANTHROPIC_API_KEY', 'NREL_API_KEY', 'ACCESS_CODE', SENTINEL];

function entropy(s) {
  const f = new Map();
  for (const c of s) f.set(c, (f.get(c) || 0) + 1);
  let h = 0;
  for (const n of f.values()) { const p = n / s.length; h -= p * Math.log2(p); }
  return h;
}

export function scanText(text, { allowNames = false } = {}) {
  const hits = [];
  const add = (rule, m) => hits.push({ rule, match: String(m).slice(0, 8) + '...' });
  for (const n of NAMES) {
    if (!text.includes(n)) continue;
    if (allowNames && n !== SENTINEL) continue;
    add('name:' + n, n);
  }
  for (const m of text.match(/sk-ant-[A-Za-z0-9_-]{4,}/g) || []) add('sk-ant', m);
  for (const m of text.match(/-----BEGIN [A-Z ]*PRIVATE KEY-----/g) || []) add('pem', m);
  for (const m of text.match(/\bAKIA[0-9A-Z]{16}\b/g) || []) add('aws', m);
  for (const m of text.match(/[A-Za-z0-9_-]{40,}/g) || []) {
    if (/[A-Z]/.test(m) && /[a-z]/.test(m) && /[0-9]/.test(m) && entropy(m) >= 4.0) add('key-shaped', m);
  }
  return hits;
}

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir)) {
    if (e === 'node_modules') continue;
    const p = join(dir, e);
    statSync(p).isDirectory() ? walk(p, out) : out.push(p);
  }
  return out;
}

// Server functions legitimately read the key NAMES from env; only dist/ and src/ must be free of names.
// Key-shaped strings, sk-ant and PEM blocks are forbidden everywhere. Tests may mention names/fakes.
const isTest = (f) => /\.test\.(m?js|jsx)$/.test(f) || /test-utils\.jsx$/.test(f);

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dist = join(APP, 'dist');
  if (!existsSync(join(dist, 'index.html'))) {
    console.error('[scan-secrets] dist/ not built. Run `npm run build` first.');
    process.exit(1);
  }
  const findings = [];
  let scanned = 0;
  const targets = [
    [join(APP, 'dist'), { allowNames: false }],
    [join(APP, 'src'), { allowNames: false }],
    [join(APP, 'netlify', 'functions'), { allowNames: true }],
  ];
  for (const [dir, opts] of targets) {
    for (const f of walk(dir)) {
      if (isTest(f)) continue;
      scanned++;
      for (const h of scanText(readFileSync(f, 'latin1'), opts)) findings.push(`${relative(APP, f)}: ${h.rule} ${h.match}`);
    }
  }
  if (findings.length) {
    console.error('[scan-secrets] FAIL\n  ' + findings.join('\n  '));
    process.exit(1);
  }
  console.log(`[scan-secrets] OK: ${scanned} files scanned (dist, src, netlify/functions), no findings.`);
}
