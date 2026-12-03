import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderApp } from '../components/test-utils.jsx';

describe('ProposalPage branding', () => {
  it('REG v1-feedback #11 ProposalPage does not default prepared_for to the site name', async () => {
    renderApp('/proposal', undefined, {
      initialState: { result: { schema_version: 'result/1', ok: true, site: { name: 'Fake Clinic' } }, assumptions: {}, site: { name: 'Fake Clinic' } },
    });
    const input = await screen.findByLabelText(/Prepared for/);
    expect(input).toHaveValue('');
  });
});
