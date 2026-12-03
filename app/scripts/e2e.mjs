// Runs the Playwright smoke test (tests/e2e/smoke.mjs). Not part of `npm test` (browser-free).
// - smoke.mjs resolves playwright from the global root; NODE_PATH points that lookup at app/node_modules too.
// - TMPDIR is redirected to test-results/e2e so the page.pdf() output survives for CI failure artifacts.
// - Builds dist/ first unless E2E_SKIP_BUILD=1 (CI already built it).
// Owner: devops-release-engineer. No keys, no network beyond localhost.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(APP, 'test-results', 'e2e');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const sh = process.platform === 'win32';
if (process.env.E2E_SKIP_BUILD !== '1' || !fs.existsSync(path.join(APP, 'dist', 'index.html'))) {
  const b = spawnSync('npm', ['run', 'build'], { cwd: APP, stdio: 'inherit', shell: sh });
  if (b.status !== 0) process.exit(b.status ?? 1);
}
const env = { ...process.env, TMPDIR: out, NODE_PATH: [path.join(APP, 'node_modules'), process.env.NODE_PATH].filter(Boolean).join(path.delimiter) };
const r = spawnSync(process.execPath, [path.join(APP, 'tests', 'e2e', 'smoke.mjs')], { cwd: APP, stdio: 'inherit', env });
process.exit(r.status ?? 1);
