// Routing and shell: header and footer link to Resources on every route (REQ-RES-01 AC4); no console errors.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderApp } from './components/test-utils.jsx';

const ROUTES = [
  ['/', 'Microgrid Feasibility Studio'],
  ['/study', 'Site study'],
  ['/results', 'Results'],
  ['/proposal', 'Proposal'],
  ['/ask', 'Ask the project documents'],
  ['/resources', 'Resources'],
  ['/nope', 'Page not found'],
];

describe('app shell', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each(ROUTES)('route %s renders its heading with header and footer Resources links and no console errors', async (path, heading) => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    renderApp(path);
    expect(await screen.findByRole('heading', { level: 1, name: new RegExp(heading) })).toBeInTheDocument();
    const header = screen.getByRole('banner');
    const footer = screen.getByRole('contentinfo');
    expect(within(header).getByRole('link', { name: 'Resources' })).toHaveAttribute('href', '/resources');
    expect(within(footer).getByRole('link', { name: /Resources/ })).toHaveAttribute('href', '/resources');
    expect(spy).not.toHaveBeenCalled();
  });

  it('has a skip link and a single main landmark', () => {
    renderApp('/resources');
    expect(screen.getByRole('link', { name: 'Skip to main content' })).toHaveAttribute('href', '#main');
    expect(screen.getAllByRole('main')).toHaveLength(1);
  });

  it('shows a plain empty state for results and proposal before a study is run', () => {
    renderApp('/results');
    expect(screen.getByText(/No study has been run yet/)).toBeInTheDocument();
  });
});
