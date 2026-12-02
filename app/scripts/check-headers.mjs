// Release gate: assert the REQ-SEC-02 headers in the root netlify.toml. Owner: devops-release-engineer.
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'smol-toml';

const toml = parse(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'netlify.toml'), 'utf8'));
const errs = [];
const need = (ok, msg) => { if (!ok) errs.push(msg); };

need(toml.build?.base === 'app' && toml.build?.publish === 'dist' && toml.build?.functions === 'netlify/functions', 'build base/publish/functions');
need(toml.build?.environment?.NODE_VERSION === '22', 'NODE_VERSION 22');
need((toml.redirects || []).some((r) => r.from === '/*' && r.to === '/index.html' && r.status === 200), 'SPA redirect');

const all = (toml.headers || []).find((h) => h.for === '/*');
need(!!all, '[[headers]] for "/*"');
const v = Object.fromEntries(Object.entries(all?.values || {}).map(([k, x]) => [k.toLowerCase(), String(x)]));
for (const h of ['content-security-policy', 'x-content-type-options', 'referrer-policy', 'permissions-policy', 'x-frame-options', 'strict-transport-security', 'cross-origin-opener-policy']) need(!!v[h], `header ${h}`);
need(v['x-content-type-options'] === 'nosniff', 'nosniff');
need((v['x-frame-options'] || '').toUpperCase() === 'DENY', 'X-Frame-Options DENY');
const csp = v['content-security-policy'] || '';
for (const d of ["default-src 'self'", "script-src 'self'", "connect-src 'self'", "frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'"]) need(csp.includes(d), `CSP ${d}`);
need(!/unsafe-eval|unsafe-inline|\*|https?:/.test(csp), 'CSP has no unsafe-eval, unsafe-inline, wildcard or http(s) origin');
for (const f of ['camera', 'microphone', 'geolocation']) need(new RegExp(`\\b${f}=\\(\\)`).test(v['permissions-policy'] || ''), `Permissions-Policy ${f}=()`);
need(Number((v['strict-transport-security'] || '').match(/max-age=(\d+)/)?.[1]) >= 15552000, 'HSTS max-age >= 180 days');
const api = (toml.headers || []).find((h) => h.for === '/api/*');
need(api?.values?.['Cache-Control'] === 'no-store', '/api/* Cache-Control no-store');
need(!/sk-ant-|API_KEY\s*=\s*["'][A-Za-z0-9]/.test(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'netlify.toml'), 'utf8')), 'no secret in netlify.toml');

if (errs.length) { console.error('[check-headers] FAIL\n  ' + errs.join('\n  ')); process.exit(1); }
console.log('[check-headers] OK: build config, SPA redirect and REQ-SEC-02 headers present in netlify.toml.');
