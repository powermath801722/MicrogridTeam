// Scaffold smoke test (systems-architect). Owner: qa-test-engineer may extend or replace.
// 1. The placeholder app shell renders inside a router (jsdom project).
// 2. Every dependency in package.json is pinned to an exact version (ADR 0001).
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import pkg from '../package.json';
import App from '../src/App.jsx';

describe('scaffold smoke', () => {
  it('renders the app shell with a Resources link', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Microgrid Feasibility Studio');
    expect(screen.getByRole('link', { name: 'Resources' })).toHaveAttribute('href', '/resources');
  });

  it('pins every dependency to an exact version', () => {
    const all = { ...pkg.dependencies, ...pkg.devDependencies };
    expect(Object.keys(all).length).toBeGreaterThan(0);
    for (const [name, version] of Object.entries(all)) {
      expect(version, name).toMatch(/^\d+\.\d+\.\d+$/);
    }
  });
});
