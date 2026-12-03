// REQ-RES-01: every package.json dependency is listed with an https docs URL; lists are consistent with docs/sources.md.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import pkg from '../../package.json';
import { DATA_SOURCES, LIBRARIES, PROJECT_LINKS, SOURCE_STATUS_ALL, STANDARDS } from './resources.js';
import { DEFAULT_LIST } from './defaults.js';

const sourcesMd = readFileSync(new URL('../../../docs/sources.md', import.meta.url), 'utf8');
const sourceRows = new Map();
for (const line of sourcesMd.split('\n')) {
  const p = line.split('|').map((x) => x.trim());
  if (/^S\d\d$/.test(p[1] || '')) sourceRows.set(p[1], { status: p[4], url: p[5] });
}

describe('resources data (REQ-RES-01)', () => {
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };

  it('lists every package.json dependency with an https docs URL and the pinned version', () => {
    for (const [name, version] of Object.entries(deps)) {
      const entry = LIBRARIES.find((l) => l.name === name);
      expect(entry, `${name} missing from LIBRARIES`).toBeTruthy();
      expect(entry.docs_url, name).toMatch(/^https:\/\//);
      expect(entry.version, name).toBe(version);
    }
  });

  it('includes the platform entries (Node 22, Netlify Functions, Netlify config, Playwright)', () => {
    const names = LIBRARIES.filter((l) => l.kind === 'platform').map((l) => l.name);
    expect(names.join('|')).toMatch(/Node\.js 22/);
    expect(names.join('|')).toMatch(/Netlify Functions/);
    expect(names.join('|')).toMatch(/netlify\.toml/);
    expect(names).toContain('Playwright');
  });

  it('uses https everywhere with no duplicate URLs', () => {
    const urls = [...LIBRARIES.map((l) => l.docs_url), ...DATA_SOURCES.map((d) => d.url), ...STANDARDS.map((s) => s.url), ...PROJECT_LINKS.map((p) => p.url)];
    for (const u of urls) expect(u).toMatch(/^https:\/\//);
    expect(new Set(urls).size).toBe(urls.length);
  });

  it('matches id, status and URL in docs/sources.md for every S## entry', () => {
    for (const e of [...DATA_SOURCES, ...STANDARDS]) {
      const row = sourceRows.get(e.id);
      expect(row, `${e.id} not in docs/sources.md`).toBeTruthy();
      expect(e.status, e.id).toBe(row.status);
      expect(e.url, e.id).toBe(row.url);
    }
  });

  it('covers every required data source and standard', () => {
    const ids = new Set([...DATA_SOURCES, ...STANDARDS].map((e) => e.id));
    // PVWatts, NSRDB, eGRID, Cambium, IRS 2025-42, OBBBA summaries, MACRS, ICE, REopt, IEEE, UL, NFPA, NEC, FERC, URDB
    for (const id of ['S11', 'S12', 'S31', 'S32', 'S27', 'S26', 'S28', 'S30', 'S22', 'S19', 'S02', 'S03', 'S04', 'S05', 'S06', 'S09', 'S10', 'S08', 'S51', 'S07', 'S34', 'S25']) {
      expect(ids.has(id), id).toBe(true);
    }
  });

  it('links the repository and the course guide exactly', () => {
    const urls = PROJECT_LINKS.map((p) => p.url);
    expect(urls).toContain('https://github.com/powermath801722/MicrogridTeam');
    expect(urls).toContain('https://claude.ai/artifact/NTCut33EUofio3qY7ZNCXQ');
  });
});

describe('REQ v1-feedback #12: source status lookup', () => {
  it('REG v1-feedback #12 every defaults.js source has a status that matches docs/sources.md', () => {
    const ids = new Set(DEFAULT_LIST.map((d) => d.source).filter((x) => /^S\d\d$/.test(x)));
    expect(ids.size).toBeGreaterThan(10);
    for (const id of ids) {
      expect(SOURCE_STATUS_ALL[id], `${id} has no status`).toMatch(/^[HMV]$/);
      expect(SOURCE_STATUS_ALL[id], id).toBe(sourceRows.get(id).status);
    }
    expect(SOURCE_STATUS_ALL.S18).toBe('M');
    expect(SOURCE_STATUS_ALL.S35).toBe('H');
  });
});
