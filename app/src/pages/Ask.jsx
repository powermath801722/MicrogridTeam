import { useRef, useState } from 'react';
import { useServices } from '../components/AppState.jsx';
import { ASK_COPY } from '../content/ui.js';

const MAX_CHARS = 500;
const ASK_PRIVACY_FALLBACK = 'Your question is sent to our server and to an AI model provider to find an answer in the project documents. Do not enter personal, confidential or site-identifying information.';

// User-facing text for each error (the server message is shown too, as text only).
function describeError(status, code, serverMessage) {
  if (status === 503 || code === 'NOT_CONFIGURED') return { kind: 'not_configured', text: 'Q&A is not configured on this deployment. The rest of the app works normally.', retry: false };
  if (status === 429 || code === 'RATE_LIMITED') return { kind: 'rate_limited', text: 'Too many questions in a short time. Wait a minute, then try again.', retry: true };
  if (status === 401 || code === 'UNAUTHORIZED') return { kind: 'unauthorized', text: 'The access code is missing or incorrect. Enter the code and try again.', retry: false };
  if (status === 400 || status === 413 || status === 415) return { kind: 'bad_request', text: serverMessage || 'The question could not be accepted. Check it and try again.', retry: false };
  if (status === 502 || status === 504) return { kind: 'upstream', text: 'The answer service did not respond in time. Try again.', retry: true };
  return { kind: 'error', text: serverMessage || 'Something went wrong. Try again.', retry: true };
}

export default function Ask() {
  const services = useServices();
  const [question, setQuestion] = useState('');
  const [code, setCode] = useState('');
  const [phase, setPhase] = useState('idle'); // idle | loading | answer | refused | error
  const [data, setData] = useState(null);
  const [problem, setProblem] = useState(null);
  const resultRef = useRef(null);
  const trimmed = question.trim();
  const tooLong = question.length > MAX_CHARS;

  async function submit(e) {
    if (e) e.preventDefault();
    if (!trimmed || tooLong) return;
    setPhase('loading');
    setProblem(null);
    setData(null);
    const headers = { 'Content-Type': 'application/json' };
    if (code.trim()) headers['X-Access-Code'] = code.trim();
    try {
      const doFetch = services.fetch || ((...a) => globalThis.fetch(...a));
      const res = await doFetch('/api/ask', { method: 'POST', headers, body: JSON.stringify({ question: trimmed }) });
      let body = null;
      try {
        body = await res.json();
      } catch {
        body = null; // not JSON (for example a 404 page from a static host)
      }
      if (res.ok && body && typeof body.answer === 'string') {
        setData({
          refused: Boolean(body.refused),
          answer: body.answer,
          citations: Array.isArray(body.citations) ? body.citations : [],
          topics: Array.isArray(body.topics) ? body.topics : [],
          answerLabel: typeof body.answer_label === 'string' ? body.answer_label : '',
          withheld: body.answer_withheld === true,
        });
        setPhase(body.refused ? 'refused' : 'answer');
      } else {
        const err = body && body.error ? body.error : {};
        const status = res.ok ? 502 : res.status === 404 ? 503 : res.status;
        setProblem(describeError(status, err.code, typeof err.message === 'string' ? err.message : ''));
        setPhase('error');
      }
    } catch {
      setProblem({ kind: 'network', text: 'The question could not be sent. Check your connection and try again.', retry: true });
      setPhase('error');
    }
    if (resultRef.current) resultRef.current.focus();
  }

  return (
    <div>
      <h1>{ASK_COPY.title}</h1>
      <p className="mg-disclaimer">{ASK_COPY.disclaimer}</p>
      <p className="mg-hint" data-testid="ask-privacy">{ASK_COPY.privacy || ASK_PRIVACY_FALLBACK}</p>
      <form onSubmit={submit} aria-label="Ask a question">
        <div className={`mg-field ${tooLong ? 'mg-field-invalid' : ''}`}>
          <label htmlFor="ask-q">Your question</label>
          <textarea id="ask-q" rows={4} value={question} onChange={(e) => setQuestion(e.target.value)} aria-describedby="ask-count" aria-invalid={tooLong || undefined} />
          <p id="ask-count" className={tooLong ? 'mg-error' : 'mg-hint'}>
            {question.length} of {MAX_CHARS} characters{tooLong ? ': too long, shorten the question' : ''}
          </p>
        </div>
        <div className="mg-field">
          <label htmlFor="ask-code">
            Access code <span className="mg-unit">(only if this deployment asks for one)</span>
          </label>
          <input id="ask-code" type="password" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} />
        </div>
        <button type="submit" className="mg-primary" disabled={!trimmed || tooLong || phase === 'loading'}>
          {phase === 'loading' ? 'Asking…' : 'Ask'}
        </button>
      </form>

      <div ref={resultRef} tabIndex={-1} aria-live="polite" aria-busy={phase === 'loading'} className="mg-ask-result">
        {phase === 'loading' ? <p>Searching the project documents…</p> : null}

        {phase === 'answer' && data ? (
          <section aria-labelledby="ans-h">
            <h2 id="ans-h">Answer</h2>
            {data.answerLabel ? <p className="mg-hint" data-testid="answer-label"><strong>{data.answerLabel}</strong></p> : null}
            {data.withheld ? (
              <p role="note" className="mg-alert" data-testid="answer-withheld">
                The generated summary was withheld because it contained wording the project does not allow. The verified quotes below are unchanged; rely on them.
              </p>
            ) : null}
            <div className="mg-answer">{data.answer}</div>
            <h3>Citations</h3>
            {data.citations.length ? (
              <ol className="mg-citations">
                {data.citations.map((c, i) => (
                  <li key={`${c.file}-${c.heading}-${i}`}>
                    <p>
                      <strong>{String(c.file)}</strong>, section <em>{String(c.heading)}</em>
                    </p>
                    <blockquote>{String(c.quote)}</blockquote>
                    {Array.isArray(c.sources) && c.sources.length ? (
                      <p className="mg-hint">
                        Sources named: {c.sources.map((s) => `${s.id} (${s.status})`).join(', ')}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ol>
            ) : (
              <p>No citations were returned.</p>
            )}
          </section>
        ) : null}

        {phase === 'refused' && data ? (
          <section className="mg-refusal" aria-labelledby="ref-h">
            <h2 id="ref-h">Not covered by the documents</h2>
            <p>{data.answer}</p>
            {data.topics.length ? (
              <>
                <p>The project documents cover these topics:</p>
                <ul>
                  {data.topics.map((t) => (
                    <li key={t}>{String(t)}</li>
                  ))}
                </ul>
              </>
            ) : null}
          </section>
        ) : null}

        {phase === 'error' && problem ? (
          <div role="alert" className="mg-alert" data-kind={problem.kind}>
            <p>{problem.text}</p>
            {problem.retry ? (
              <button type="button" onClick={() => submit()}>
                Try again
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
