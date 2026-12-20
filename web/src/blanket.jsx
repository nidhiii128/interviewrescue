import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { Flake } from './winter.jsx';

const THINK = [5, 15, 30];
const LABEL = { question: 'Listen to the question', think: 'Your turn: say your answer aloud', answer: 'Listen to the answer', done: 'All done' };

const sleep = (ms, signal) => new Promise((ok) => {
  const timer = setTimeout(ok, ms);
  signal.addEventListener('abort', () => { clearTimeout(timer); ok(); });
});

// The browser's own voice, sentence by sentence because some browsers cut long speech off.
// If no voice is installed, the words stay on screen long enough to read.
async function browserVoice(text, signal) {
  for (const sentence of text.match(/[^.!?]+[.!?]*\s*/g) ?? [text]) {
    if (signal.aborted) return;
    const reading = 1500 + sentence.length * 90;
    if (!window.speechSynthesis) { await sleep(reading, signal); continue; }
    const speech = new SpeechSynthesisUtterance(sentence);
    speech.lang = 'en-IN';
    let failed = true; // until it really starts; a muted browser ends at once without starting
    await Promise.race([
      new Promise((ok) => {
        speech.onstart = () => { failed = false; };
        speech.onend = ok;
        speech.onerror = () => { failed = true; ok(); };
        signal.addEventListener('abort', () => { speechSynthesis.cancel(); ok(); });
        speechSynthesis.speak(speech);
      }),
      sleep(reading * 2, signal),
    ]);
    if (failed) await sleep(reading, signal);
  }
}

// Hands-free practice: hear a question, think, hear the answer, then the next one.
export function Blanket({ path, questions, first, onClose }) {
  const dialog = useRef(null);
  const audio = useRef(null);
  const clips = useRef(new Map());
  const [at, setAt] = useState(first);
  const [phase, setPhase] = useState('question');
  const [paused, setPaused] = useState(false);
  const [think, setThink] = useState(15);
  const [left, setLeft] = useState(0);
  const [voice, setVoice] = useState('polly');
  const voiceRef = useRef('polly');

  const clip = (i, part) => {
    const key = `${i}/${part}`;
    if (!clips.current.has(key)) clips.current.set(key, api(`${path}/speech/${key}`, { blob: true }));
    return clips.current.get(key);
  };
  const play = (blob, signal) => new Promise((ok, no) => {
    const url = URL.createObjectURL(blob);
    const end = (done) => (x) => { URL.revokeObjectURL(url); done(x); };
    const player = (audio.current ??= new Audio());
    player.onended = end(ok);
    player.onerror = end(no);
    signal.addEventListener('abort', () => { player.pause(); end(ok)(); });
    player.src = url;
    player.play().catch(end(no));
  });
  const say = async (i, part, signal) => {
    if (voiceRef.current === 'polly') {
      try {
        const blob = await clip(i, part);
        if (!signal.aborted) await play(blob, signal);
        return;
      } catch {
        if (signal.aborted) return;
        voiceRef.current = 'browser';
        setVoice('browser');
      }
    }
    await browserVoice(questions[i][part], signal);
  };

  useEffect(() => {
    dialog.current.showModal();
    dialog.current.querySelector('.pause').focus(); // so Space pauses
    // Keeps the phone screen on, so the voice does not stop halfway.
    let lock;
    let closed = false;
    navigator.wakeLock?.request('screen').then((l) => { lock = l; if (closed) l.release(); }).catch(() => {});
    return () => { closed = true; lock?.release(); };
  }, []);

  useEffect(() => {
    if (paused || phase === 'done') return undefined;
    const stop = new AbortController();
    const { signal } = stop;
    (async () => {
      if (phase === 'question') {
        await say(at, 'question', signal);
        if (!signal.aborted) setPhase('think');
      } else if (phase === 'think') {
        // The answer is fetched while the student thinks, so there is no gap after it.
        if (voiceRef.current === 'polly') clip(at, 'answer').catch(() => {});
        for (let s = think; s > 0 && !signal.aborted; s--) { setLeft(s); await sleep(1000, signal); }
        if (!signal.aborted) setPhase('answer');
      } else {
        await say(at, 'answer', signal);
        await sleep(1500, signal);
        if (!signal.aborted) next();
      }
    })();
    return () => stop.abort();
  }, [at, phase, paused, think]);

  const move = (i) => { setAt(i); setPhase('question'); setPaused(false); };
  const next = () => (at + 1 < questions.length ? move(at + 1) : setPhase('done'));
  const q = questions[at];

  return (
    <dialog ref={dialog} className="blanket" aria-label="Blanket Mode" onClose={onClose}
      onKeyDown={(e) => { if (e.key === 'ArrowRight' && phase !== 'done') next(); if (e.key === 'ArrowLeft' && at > 0) move(at - 1); }}>
      <div className="row spread">
        <span className="badge"><Flake size={16} /> Blanket Mode</span>
        <button className="ghost" onClick={() => dialog.current.close()}>Close</button>
      </div>
      <div className="blanket-body">
        <div className={`orb ${phase} ${paused ? 'still' : ''}`}>{phase === 'think' ? <b>{left}</b> : <Flake size={84} />}</div>
        <p className="eyebrow" role="status">{paused ? 'Paused' : LABEL[phase]}</p>
        {phase === 'done' ? (
          <><h2>You heard every question. Stay warm!</h2><button onClick={() => move(0)}>Start again</button></>
        ) : (
          <>
            <h2>{q.question}</h2>
            {phase === 'answer' && <p className="answer reveal">{q.answer}</p>}
          </>
        )}
      </div>
      {phase !== 'done' && (
        <div className="row blanket-acts">
          <button className="ghost" disabled={at === 0} onClick={() => move(at - 1)}>Back</button>
          <button className="pause" onClick={() => setPaused(!paused)}>{paused ? 'Continue' : 'Pause'}</button>
          {phase === 'think' && <button className="ghost" onClick={() => setPhase('answer')}>Hear the answer</button>}
          <button className="ghost" onClick={next}>Next</button>
        </div>
      )}
      <div className="row spread blanket-foot">
        <span>Question {at + 1} of {questions.length}</span>
        <label>Thinking time <select value={think} onChange={(e) => setThink(Number(e.target.value))}>{THINK.map((s) => <option key={s} value={s}>{s} seconds</option>)}</select></label>
        <span>Voice: {voice === 'polly' ? 'Amazon Polly' : 'your browser'}</span>
      </div>
    </dialog>
  );
}
