import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderApp, makeServices } from '../components/test-utils.jsx';

const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

async function ask(fetchImpl, q = 'What is round-trip efficiency?', code) {
  const services = makeServices({ fetch: fetchImpl });
  renderApp('/ask', services);
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Your question'), q);
  if (code) await user.type(screen.getByLabelText(/Access code/), code);
  await user.click(screen.getByRole('button', { name: 'Ask' }));
  return { user, services };
}

describe('Ask page', () => {
  it('shows the disclaimer and a character counter', async () => {
    renderApp('/ask');
    expect(screen.getByText(/Answers come only from the project documents and may be incomplete; not legal, tax or engineering advice\./)).toBeInTheDocument();
    await userEvent.setup().type(screen.getByLabelText('Your question'), 'abc');
    expect(screen.getByText('3 of 500 characters')).toBeInTheDocument();
  });

  it('posts to /api/ask with the access code header and renders answer and citations as text', async () => {
    const f = vi.fn(async () => json(200, {
      refused: false,
      answer: 'Use <script>alert(1)</script> RTE of 0.88.',
      citations: [{ file: 'docs/04-battery-storage.md', heading: '4.2 Round-trip efficiency', quote: 'AC-AC RTE is 0.88 <b>bold</b>', sources: [{ id: 'S38', status: 'H' }] }],
    }));
    await ask(f, 'What is RTE?', 'sesame');
    expect(await screen.findByText(/RTE of 0\.88/)).toBeInTheDocument();
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('/api/ask');
    expect(init.method).toBe('POST');
    expect(init.headers['X-Access-Code']).toBe('sesame');
    expect(JSON.parse(init.body)).toEqual({ question: 'What is RTE?' });
    // literal text, never HTML (REQ-ASK-04 AC5)
    expect(document.querySelector('.mg-answer script')).toBeNull();
    expect(document.querySelector('.mg-answer')).toHaveTextContent('<script>alert(1)</script>');
    expect(document.querySelector('blockquote b')).toBeNull();
    expect(screen.getByText('docs/04-battery-storage.md')).toBeInTheDocument();
    expect(screen.getByText('4.2 Round-trip efficiency')).toBeInTheDocument();
    expect(screen.getByText(/S38 \(H\)/)).toBeInTheDocument();
  });

  it('omits the access-code header when the field is empty', async () => {
    const f = vi.fn(async () => json(200, { refused: false, answer: 'ok', citations: [] }));
    await ask(f);
    await screen.findByText('ok');
    expect(f.mock.calls[0][1].headers['X-Access-Code']).toBeUndefined();
  });

  it('renders a refusal as a notice with topics, not as an error', async () => {
    await ask(vi.fn(async () => json(200, { refused: true, answer: "I can't answer that from the project documents.", citations: [], topics: ['Microgrid architectures', 'Battery storage'] })), 'Capital of France?');
    expect(await screen.findByRole('heading', { name: 'Not covered by the documents' })).toBeInTheDocument();
    expect(screen.getByText('Battery storage')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    [503, 'NOT_CONFIGURED', /not configured/i, false],
    [429, 'RATE_LIMITED', /Too many questions/, true],
    [401, 'UNAUTHORIZED', /access code/, false],
    [502, 'UPSTREAM_ERROR', /did not respond/, true],
  ])('handles HTTP %i %s', async (status, code, text, retry) => {
    await ask(vi.fn(async () => json(status, { error: { code, message: 'm' } })));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(text);
    expect(Boolean(screen.queryByRole('button', { name: 'Try again' }))).toBe(retry);
  });

  it('network failure is retry-able', async () => {
    const f = vi.fn().mockRejectedValueOnce(new TypeError('fail')).mockResolvedValueOnce(json(200, { refused: false, answer: 'second try', citations: [] }));
    const { user } = await ask(f);
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be sent/);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('second try')).toBeInTheDocument();
  });

  it('a non-JSON response (static host without the function) shows the not-configured message', async () => {
    await ask(vi.fn(async () => ({ ok: false, status: 404, json: async () => { throw new Error('html'); } })));
    expect(await screen.findByRole('alert')).toHaveTextContent(/not configured/i);
  });

  it('blocks questions over 500 characters', async () => {
    renderApp('/ask');
    const box = screen.getByLabelText('Your question');
    await userEvent.setup().click(box);
    await userEvent.setup().paste('a'.repeat(501));
    expect(screen.getByRole('button', { name: 'Ask' })).toBeDisabled();
    expect(box).toHaveAttribute('aria-invalid', 'true');
  });
});
