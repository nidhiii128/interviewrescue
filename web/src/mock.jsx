import { useState } from 'react';
import { api } from './api.js';
import { Loader } from './winter.jsx';

export function Mock({ interviewId, onClose }) {
  const [mock, setMock] = useState(null);
  const [answers, setAnswers] = useState([]);
  const [scores, setScores] = useState([]);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const call = async (fn) => {
    setBusy(true); setError('');
    try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const base = `/interviews/${interviewId}/mocks`;
  const start = () => call(async () => setMock(await api(base, { method: 'POST' })));
  const submit = () => call(async () => setResult(await api(`${base}/${mock.id}/answers`, { method: 'POST', body: { answers } })));
  const saveScores = () => call(async () => {
    const full = mock.questions.map((_, i) => scores[i] ?? 3);
    const { average } = await api(`${base}/${mock.id}/scores`, { method: 'POST', body: { scores: full } });
    setResult({ ...result, average });
  });
  const set = (list, update, i, value) => { const next = [...list]; next[i] = value; update(next); };

  return (
    <div className="card">
      <h2>Mock interview</h2>
      {busy && <Loader steps={[mock ? 'Checking your answers…' : 'Setting up your mock…']} />}
      {!mock && (
        <>
          <p>Questions from your own plan. Answer as you would out loud. You get 3 mocks per interview.</p>
          <button onClick={start} disabled={busy}>Start</button>
        </>
      )}
      {mock?.questions.map((q, i) => (
        <div key={i} className="topic">
          <label>{i + 1}. {q.question} <small>({q.topic})</small>
            <textarea rows="3" value={answers[i] ?? ''} disabled={Boolean(result)} onChange={(e) => set(answers, setAnswers, i, e.target.value)} />
          </label>
          {result?.feedback && (
            <p><b>{result.feedback[i].score}/5.</b> {result.feedback[i].good} <i>Missing: {result.feedback[i].missing}</i></p>
          )}
          {result?.selfCheck && (
            <>
              <small>A good answer covers:</small>
              <ul>{result.selfCheck[i].map((k) => <li key={k}>{k}</li>)}</ul>
              {result.average === undefined && (
                <label>How did you do?
                  <select value={scores[i] ?? 3} onChange={(e) => set(scores, setScores, i, Number(e.target.value))}>
                    {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} / 5</option>)}
                  </select>
                </label>
              )}
            </>
          )}
        </div>
      ))}
      {mock && !result && <button onClick={submit} disabled={busy}>{busy ? 'Checking…' : 'Submit answers'}</button>}
      {result?.selfCheck && result.average === undefined && <button onClick={saveScores} disabled={busy}>Save my scores</button>}
      {result?.average !== undefined && (
        <p className="notice">Average {result.average.toFixed(1)}/5. Your confidence levels are updated. Use “Edit topics and rebuild” to give weak topics more time.</p>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <p><button className="link" onClick={onClose}>Back to the plan</button></p>
    </div>
  );
}
