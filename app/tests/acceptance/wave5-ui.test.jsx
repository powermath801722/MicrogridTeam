// UI-level acceptance for REQ-PRO-06 (warnings in the proposal) and REQ-SEC-06 (Q&A privacy notice). Owner: qa-test-engineer (Hana).
import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import Proposal from '../../src/proposal/Proposal.jsx';
import { renderApp } from '../../src/components/test-utils.jsx';
import { ASK_COPY } from '../../src/content/ui.js';
import { loadSampleSite } from '../../src/data/sample-site/index.js';
import { runAnalysis } from '../../src/engine/index.js';

afterEach(cleanup);
const B = { company_name: 'QA Co', logo_data_url: null, accent_color: '#1f5fbf', prepared_for: 'Test', date_iso: '2026-12-01' };
const s = loadSampleSite('bayview-clinic');
const real = runAnalysis(s.site, s.design, s.assumptions, { include_hourly: false });
const withWarnings = (extra) => ({ ...real, warnings: [...real.warnings, ...extra.map((code) => ({ code, severity: 'warn', module: 'finance', message: `QA injected ${code}` }))] });
const render1 = (result) => render(<Proposal result={result} assumptions={s.assumptions} branding={B} />);

describe('REQ-PRO-06 warnings rendered in the proposal (real Bayview Result)', () => {
  it('AC1: every severity-warn engine warning appears in the Warnings section; none is dropped', () => {
    const { container } = render1(real);
    const expected = real.warnings.filter((w) => w.severity === 'warn');
    expect(expected.length).toBeGreaterThan(0);
    const entries = [...container.querySelectorAll('#mp-warnings [data-warning-code]')];
    expect(entries.length).toBe(real.warnings.filter((w) => w.severity === 'warn').length);
    for (const w of expected) expect(container.querySelector(`#mp-warnings [data-warning-code="${w.code}"]`), w.code).not.toBeNull();
  });
  it('AC2: BESS_PACK_PRICE or DEGRADATION_OFF puts the cover stamp on the cover', () => {
    for (const code of ['BESS_PACK_PRICE', 'DEGRADATION_OFF']) {
      const { container, unmount } = render1(withWarnings([code]));
      const stamp = container.querySelector('#mp-cover [data-testid="cover-stamp"]');
      expect(stamp, code).not.toBeNull(); expect(stamp.textContent.length).toBeGreaterThan(20);
      unmount();
    }
  });
  it('AC3: a clean result has no stamp and the section says none', () => {
    const clean = { ...real, warnings: [] };
    const { container } = render1(clean);
    expect(container.querySelector('[data-testid="cover-stamp"]')).toBeNull();
    expect(container.querySelector('#mp-warnings').textContent).toMatch(/no warnings/i);
  });
  it('AC4: the print stylesheet does not hide the warnings section or the stamp (only .mp-no-print elements are hidden)', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync(process.cwd() + '/src/proposal/print.css', 'utf8');
    const printBlocks = [...css.matchAll(/@media print\s*{([\s\S]*?)\n}/g)].map((m) => m[1]).join('\n');
    expect(printBlocks).not.toMatch(/mp-warnings|mp-stamp|mp-warn-list|mp-claim-warn/);
    expect(printBlocks).toMatch(/mp-no-print/);
  });
});

describe('REQ-SEC-06 Q&A privacy notice', () => {
  it('AC1: ASK_COPY.privacy is rendered under the disclaimer and before the question box', () => {
    renderApp('/ask');
    const note = screen.getByTestId('ask-privacy');
    expect(note.textContent).toBe(ASK_COPY.privacy);
    const disclaimer = screen.getByText(ASK_COPY.disclaimer);
    const box = screen.getByLabelText('Your question');
    expect(disclaimer.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(note.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it('AC3: the notice names Anthropic and instructs not to enter personal information; says site data stays', () => {
    expect(ASK_COPY.privacy).toMatch(/Anthropic/);
    expect(ASK_COPY.privacy).toMatch(/Do not (type|enter)[^.]*(personal|confidential)/i);
    expect(ASK_COPY.privacy).toMatch(/(site data|uploaded files)[^.]*not sent/i);
  });
});
