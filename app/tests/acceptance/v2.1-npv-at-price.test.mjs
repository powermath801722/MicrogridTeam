// v2.1 acceptance (owner decision D-v2-2): the customer-facing proposal states NPV, IRR and payback
// at the proposed price, end to end with the REAL financeAtPrice (no mocks), on the Tampa real-data sample.
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { loadSampleSite } from '../../src/data/sample-site/index.js';
import { runAnalysis } from '../../src/engine/index.js';
import { financeAtPrice } from '../../src/engine/finance.js';
import { priceLines } from '../../src/proposal/pricing.js';
import Proposal from '../../src/proposal/Proposal.jsx';

const s = loadSampleSite('tampa-outpatient-real');
const result = runAnalysis(s.site, s.design, s.assumptions);
const toPriced = (p) => p.lines.map((l) => ({ key: l.id, price_usd: l.price_display_usd }));

describe('REG v2.1 NPV at the proposed price (D-v2-2), Tampa real sample', () => {
  it('default pricing: price $1,701,400 and NPV = cost-basis NPV minus the $221,925 markup (tax-exempt owner, ITC rate 0)', () => {
    const p = priceLines(result.finance.capex_lines);
    const cf = financeAtPrice(result, toPriced(p));
    expect(cf.basis).toBe('proposed_price');
    expect(cf.capex_total_usd).toBe(1701400);
    expect(cf.npv_usd).toBeCloseTo(result.finance.npv_usd - 221925, 2);
    expect(cf.npv_usd).toBeCloseTo(-1243264.36, 1);
  });

  it('contingency from the pricing table is accepted and lowers NPV further', () => {
    const p0 = priceLines(result.finance.capex_lines);
    const p5 = priceLines(result.finance.capex_lines, undefined, { contingency: 0.05 });
    const npv0 = financeAtPrice(result, toPriced(p0)).npv_usd;
    const npv5 = financeAtPrice(result, toPriced(p5)).npv_usd;
    expect(npv5).toBeLessThan(npv0);
  });

  it('the rendered proposal shows the price-basis NPV as headline and the cost-basis NPV for reference', () => {
    const html = renderToStaticMarkup(React.createElement(Proposal, { result, assumptions: s.assumptions, branding: { prepared_for: '' } }));
    expect(html).toContain('$-1,243,264'.replace('$-', '-$')); // formatted as -$1,243,264
    expect(html).toMatch(/at the proposed price/i);
    expect(html).toMatch(/engine cost basis \(before contingency and markup\)/i);
    expect(html).toContain('-$1,021,339');
    expect(html).toContain('-3.3%'); // IRR at the proposed price (-0.0334662)
  });
});
