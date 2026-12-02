// CONFIG checks that are expected to be RED until devops-release-engineer finishes netlify.toml (wave 5). REQ-SEC-02, REQ-BLD-01.
// DEFECT-QA-02. Owner: qa-test-engineer (Hana); fix owner: devops-release-engineer.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'smol-toml';

const toml = parse(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../netlify.toml'), 'utf8'));
const headerBlocks = toml.headers || [];
const allHeaders = Object.assign({}, ...headerBlocks.filter((b) => b.for === '/*' || b.for === '/').map((b) => b.values || {}));
const ci = (name) => Object.entries(allHeaders).find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1];

describe('netlify.toml (REQ-BLD-01)', () => {
  it('builds app/ with Node 22 and publishes dist; functions dir is netlify/functions; SPA fallback to /index.html', () => {
    expect(toml.build.base).toBe('app'); expect(toml.build.publish).toBe('dist'); expect(toml.build.functions).toBe('netlify/functions');
    expect(toml.build.environment.NODE_VERSION).toBe('22');
    expect(toml.redirects.some((r) => r.from === '/*' && r.to === '/index.html' && r.status === 200)).toBe(true);
  });
  it('no secret value appears in netlify.toml', () => { expect(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../netlify.toml'), 'utf8')).not.toMatch(/sk-ant-|API_KEY\s*=\s*["'][A-Za-z0-9]/); });
});

describe('DEFECT-QA-02: security headers (REQ-SEC-02) are set for /*', () => {
  it('Content-Security-Policy with default-src self, no unsafe-eval, frame-ancestors none, connect-src without third parties', () => {
    const csp = ci('Content-Security-Policy');
    expect(csp, 'Content-Security-Policy header missing').toBeTruthy();
    expect(csp).toMatch(/default-src 'self'/); expect(csp).not.toMatch(/unsafe-eval/); expect(csp).toMatch(/frame-ancestors 'none'/);
    const connect = (csp.match(/connect-src ([^;]+)/) || [, ''])[1];
    expect(connect).not.toMatch(/https?:\/\//);
  });
  it.each(['X-Content-Type-Options', 'Referrer-Policy', 'Permissions-Policy', 'X-Frame-Options'])('%s present', (h) => { expect(ci(h), `${h} missing`).toBeTruthy(); });
  it('X-Content-Type-Options is nosniff', () => { expect(ci('X-Content-Type-Options')).toBe('nosniff'); });
});
