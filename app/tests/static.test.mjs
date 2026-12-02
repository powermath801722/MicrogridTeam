// STATIC / BUILD-LEVEL checks: determinism grep (ADR 0002 section 0.4), no server-only data in dist/, no secrets in src/.
// Traces: REQ-ENG-14 AC2, REQ-SEC-01, REQ-SEC-04, REQ-ECO-08. Owner: qa-test-engineer (Hana).
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(here, '..');
const walk = (dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
};
const engineFiles = walk(path.join(APP, 'src/engine')).filter((f) => /\.(js|mjs)$/.test(f) && !/\.test\./.test(f) && !/worker/.test(f));
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

describe('engine determinism grep (REQ-ENG-14 AC2, ADR 0002 section 0.4 rule 1)', () => {
  const forbidden = [/Date\.now\s*\(/, /new Date\(\s*\)/, /Math\.random\s*\(/, /performance\.now\s*\(/, /\bfetch\s*\(/, /XMLHttpRequest/, /getRandomValues/, /\bIntl\./, /toLocaleString|toLocaleDateString/, /from\s+['"][^'"]*anthropic/i, /process\.env/];
  it('finds engine source files to scan', () => expect(engineFiles.length).toBeGreaterThan(10));
  for (const re of forbidden) {
    it(`no ${re} in src/engine (non-test, code only)`, () => {
      const hits = engineFiles.filter((f) => re.test(stripComments(fs.readFileSync(f, 'utf8')))).map((f) => path.relative(APP, f));
      expect(hits).toEqual([]);
    });
  }
  it('no toFixed rounding inside the engine (ADR rule 4: rounding only at display)', () => {
    const hits = engineFiles.filter((f) => /\.toFixed\s*\(/.test(stripComments(fs.readFileSync(f, 'utf8')))).map((f) => path.relative(APP, f));
    expect(hits).toEqual([]);
  });
  it('no LLM / network module imported by src/engine or src/proposal/copy.js', () => {
    for (const f of [...engineFiles, path.join(APP, 'src/proposal/copy.js')]) expect(fs.readFileSync(f, 'utf8')).not.toMatch(/\/api\/ask|netlify\/functions/);
  });
});

describe('Node 22 compatibility of the engine (REQ-ENG-14: same module in browser Worker and Node 22)', () => {
  it('DEFECT-QA-01: src/engine/index.js can be imported by plain `node` (no bundler)', () => {
    let err = null;
    try { execFileSync(process.execPath, ['--input-type=module', '-e', "const m = await import('./src/engine/index.js'); if (typeof m.runAnalysis !== 'function') process.exit(3);"], { cwd: APP, stdio: 'pipe' }); } catch (e) { err = String(e.stderr || e.message).split('\n').slice(0, 6).join(' | '); }
    expect(err).toBeNull();
  });
});

describe('dist/ bundle hygiene (REQ-SEC-01), runs only if dist/ exists', () => {
  const dist = path.join(APP, 'dist');
  const have = fs.existsSync(dist);
  const files = have ? walk(dist).filter((f) => /\.(js|html|css|json|map|txt)$/.test(f)) : [];
  it.skipIf(!have)('no server-index sentinel, no API-key patterns, no env var VALUES in dist/', () => {
    const bad = [];
    for (const f of files) {
      const t = fs.readFileSync(f, 'utf8');
      if (t.includes('MGFS_SERVER_INDEX_SENTINEL')) bad.push(['sentinel', f]);
      if (/sk-ant-[A-Za-z0-9_-]{10,}/.test(t)) bad.push(['anthropic key', f]);
      if (/\bNREL_API_KEY\s*[:=]\s*["'][A-Za-z0-9]{20,}/.test(t)) bad.push(['nrel key', f]);
      if (/\bANTHROPIC_API_KEY\s*[:=]\s*["'][A-Za-z0-9_-]{20,}/.test(t)) bad.push(['anthropic env value', f]);
    }
    expect(bad).toEqual([]);
  });
  it.skipIf(!have)('the function-side docs index is not shipped in dist/ (server-data/ is function-only)', () => {
    expect(files.filter((f) => /server-data|docs-index|bm25/i.test(f))).toEqual([]);
  });
  it.skipIf(!have)('the bundle never references NREL_API_KEY / ANTHROPIC_API_KEY identifiers (read only in Netlify Functions, team rule 3)', () => {
    const hits = files.filter((f) => /NREL_API_KEY|ANTHROPIC_API_KEY/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(APP, f));
    expect(hits).toEqual([]);
  });
});

describe('src/ client code never reads server secrets (team rule 3)', () => {
  it('no process.env / import.meta.env key reads of NREL or ANTHROPIC in src/', () => {
    const hits = walk(path.join(APP, 'src')).filter((f) => /\.(js|jsx|mjs)$/.test(f) && !/\.test\./.test(f)).filter((f) => /(NREL_API_KEY|ANTHROPIC_API_KEY)/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(APP, f));
    expect(hits).toEqual([]);
  });
  it('no dangerouslySetInnerHTML anywhere in src/ (REQ-SEC-03 AC3)', () => {
    const hits = walk(path.join(APP, 'src')).filter((f) => /\.(js|jsx)$/.test(f) && !/\.test\./.test(f)).filter((f) => /dangerouslySetInnerHTML/.test(stripComments(fs.readFileSync(f, 'utf8')))).map((f) => path.relative(APP, f));
    expect(hits).toEqual([]);
  });
  it('no third-party http(s) fetch/XHR/sendBeacon target hard-coded in src/ (REQ-SEC-04: data stays in the browser)', () => {
    const hits = [];
    for (const f of walk(path.join(APP, 'src')).filter((f) => /\.(js|jsx)$/.test(f) && !/\.test\./.test(f))) {
      const t = stripComments(fs.readFileSync(f, 'utf8'));
      if (/(fetch|sendBeacon)\(\s*['"`]https?:\/\//.test(t) || /XMLHttpRequest/.test(t)) hits.push(path.relative(APP, f));
    }
    expect(hits).toEqual([]);
  });
});
