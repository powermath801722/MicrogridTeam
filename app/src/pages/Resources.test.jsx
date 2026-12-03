import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderApp } from '../components/test-utils.jsx';
import { DATA_SOURCES, LIBRARIES, PRIVACY_NOTE, PROJECT_LINKS, STANDARDS } from '../data/resources.js';

describe('Resources page', () => {
  it('renders every entry with its docs link, S## and status', () => {
    renderApp('/resources');
    const main = screen.getByRole('main');
    for (const l of LIBRARIES) {
      const link = within(main).getByRole('link', { name: new RegExp(`^${l.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} documentation`) });
      expect(link).toHaveAttribute('href', l.docs_url);
    }
    for (const e of [...DATA_SOURCES, ...STANDARDS]) {
      const link = main.querySelector(`a[href="${e.url}"]`);
      expect(link, e.id).not.toBeNull();
      expect(link).toHaveTextContent(e.name);
      const row = link.closest('tr');
      expect(within(row).getByRole('rowheader')).toHaveTextContent(e.id);
      expect(within(row).getAllByRole('cell')[0].textContent).toBe(e.status);
    }
  });

  it('opens every external link with rel noopener noreferrer, including the repo and course guide', () => {
    renderApp('/resources');
    const main = screen.getByRole('main');
    for (const p of PROJECT_LINKS) {
      const a = within(main).getByRole('link', { name: new RegExp(p.label) });
      expect(a).toHaveAttribute('href', p.url);
    }
    for (const a of main.querySelectorAll('a[href^="http"]')) {
      expect(a).toHaveAttribute('rel', 'noopener noreferrer');
      expect(a.getAttribute('href')).toMatch(/^https:\/\//);
    }
  });

  it('REG v1-feedback #15 the privacy text appears exactly once on the Resources page', () => {
    const { container } = renderApp('/resources');
    const text = container.textContent;
    expect(text.split(PRIVACY_NOTE).length - 1).toBe(1);
  });
});
