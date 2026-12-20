import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';

const loadGoogle = () => new Promise((resolve, reject) => {
  if (window.google?.accounts) return resolve();
  const script = document.createElement('script');
  script.src = 'https://accounts.google.com/gsi/client';
  script.onload = resolve;
  script.onerror = () => reject(new Error('Could not load Google sign-in'));
  document.body.append(script);
});

function GoogleButton({ clientId, onCredential, onError }) {
  const box = useRef(null);
  const handler = useRef(onCredential);
  handler.current = onCredential;
  useEffect(() => {
    if (!clientId) return;
    loadGoogle().then(() => {
      window.google.accounts.id.initialize({ client_id: clientId, callback: (r) => handler.current(r.credential) });
      window.google.accounts.id.renderButton(box.current, { theme: 'outline', size: 'large', text: 'continue_with', width: 280 });
    }).catch((e) => onError(e.message));
  }, [clientId]);
  if (clientId) return <div ref={box} />;
  // Without a client ID, the reminder shows only on your own computer, not to visitors.
  if (location.hostname !== 'localhost') return null;
  return (
    <div>
      <button type="button" className="ghost" disabled>Sign in with Google</button>
      <small> Needs a Google client ID to work.</small>
    </div>
  );
}

export function Auth({ startWithSignup, onBack, onDone }) {
  const [signup, setSignup] = useState(startWithSignup);
  const [consent, setConsent] = useState(false);
  const [clientId, setClientId] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api('/auth/config').then((c) => setClientId(c.google)).catch(() => {}); }, []);
  const send = async (path, body) => {
    setBusy(true); setError('');
    try { await onDone(await api(path, { method: 'POST', body })); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const submit = (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    send(signup ? '/auth/signup' : '/auth/login', { email: f.get('email'), password: f.get('password'), consent });
  };
  return (
    <main className="narrow">
      <button className="link" onClick={onBack}>← Back</button>
      <h1>Interview Rescue</h1>
      <p className="sub">Upload your resume and know exactly what to study, hour by hour.</p>
      <p><small>Winter placement season: interview in a few days? Get a plan in a minute.</small></p>
      <form onSubmit={submit} className="card">
        <GoogleButton clientId={clientId} onError={setError} onCredential={(credential) => send('/auth/google', { credential, consent })} />
        {(clientId || location.hostname === 'localhost') && <p className="sub">or use your email</p>}
        <label>Email<input name="email" type="email" required /></label>
        <label>Password<input name="password" type="password" minLength="8" required /></label>
        {signup && (
          <label className="check"><input type="checkbox" required checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            I agree to my resume being stored to make my plan (and sent to the AI provider when AI is on). I can delete it any time.
          </label>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <button disabled={busy}>{signup ? 'Create account' : 'Log in'}</button>
        <button type="button" className="link" onClick={() => { setSignup(!signup); setError(''); }}>
          {signup ? 'I already have an account' : 'Create a new account'}
        </button>
      </form>
    </main>
  );
}

export function Verify({ me, onDone, onLogout }) {
  const [code, setCode] = useState('');
  const [testCode, setTestCode] = useState(me.testCode);
  const [message, setMessage] = useState('');
  const act = async (fn) => {
    setMessage('');
    try { await fn(); } catch (e) { setMessage(e.message); }
  };
  const submit = (e) => {
    e.preventDefault();
    act(async () => { await api('/auth/verify', { method: 'POST', body: { code } }); await onDone(); });
  };
  const resend = () => act(async () => {
    const reply = await api('/auth/resend', { method: 'POST' });
    setTestCode(reply.testCode);
    setMessage('A new code was made.');
  });
  return (
    <main className="narrow">
      <h1>Check your email</h1>
      <p className="sub">We sent a 6-digit code to <b>{me.email}</b>. Check your spam folder too.</p>
      {testCode && <p className="notice">Testing mode: no email is sent. Your code is <b>{testCode}</b>.</p>}
      <form onSubmit={submit} className="card">
        <label>Code<input inputMode="numeric" autoComplete="one-time-code" maxLength="6" required value={code} onChange={(e) => setCode(e.target.value.trim())} /></label>
        {message && <p role="status">{message}</p>}
        <div className="actions">
          <button>Verify</button>
          <button type="button" className="ghost" onClick={resend}>Send a new code</button>
          <button type="button" className="link" onClick={onLogout}>← Use a different email</button>
        </div>
      </form>
    </main>
  );
}
