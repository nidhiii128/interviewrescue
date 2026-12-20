import { Flake } from './winter.jsx';

// Rows of snowy pines, far to near. Positions come from a fixed pattern so they never jump.
const rnd = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
const row = (seed, count, base, rise, size) => Array.from({ length: count }, (_, i) => {
  const x = ((i + rnd(seed + i) * 0.8) / count) * 1500 - 30;
  // The trees climb towards both sides, leaving an open valley.
  const slope = Math.abs(x - 860) / 860;
  return { x, y: base - rise * slope + rnd(seed + i + 99) * 14, s: size * (0.75 + rnd(seed + i + 50) * 0.55) };
}).sort((a, b) => a.y - b.y);
const ROWS = [
  { tree: 'far', items: row(1, 70, 640, 250, 0.62) }, { tree: 'far', items: row(200, 62, 690, 220, 0.8) },
  { tree: 'mid', items: row(400, 50, 745, 190, 1.05) }, { tree: 'near', items: row(600, 34, 830, 170, 1.5) }, { tree: 'near', items: row(800, 24, 910, 120, 2) },
];
// Each pine is four stacked branches, widest first, with snow resting on top of each one.
const BRANCHES = [[0, 36, 44], [-24, 29, 40], [-46, 22, 36], [-66, 15, 32]];
const Pine = ({ id, dark, snow }) => (
  <g id={id}>
    <path fill="#14283a" d="M-3-2h6v11h-6Z" />
    {BRANCHES.map(([y, w, h]) => (
      <g key={y} transform={`translate(0 ${y})`}>
        <path fill={dark} d={`M0 ${-h}Q${w * 0.35} ${-h * 0.35} ${w} 0Q0 ${h * 0.16} ${-w} 0Q${-w * 0.35} ${-h * 0.35} 0 ${-h}Z`} />
        <path fill={snow} d={`M0 ${-h}Q${w * 0.22} ${-h * 0.55} ${w * 0.5} ${-h * 0.3}L${w * 0.2} ${-h * 0.38} ${w * 0.04} ${-h * 0.2} ${-w * 0.2} ${-h * 0.36} ${-w * 0.42} ${-h * 0.1} ${-w * 0.86} ${-h * 0.05}Q${-w * 0.33} ${-h * 0.38} 0 ${-h}Z`} />
      </g>
    ))}
  </g>
);

function Forest() {
  return (
    <svg className="forest" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <defs>
        <linearGradient id="sky" x2="0" y2="1"><stop stopColor="#0a3f7d" /><stop offset=".45" stopColor="#3c83c0" /><stop offset=".8" stopColor="#b9dcf3" /></linearGradient>
        <linearGradient id="mist" x2="0" y2="1"><stop stopColor="#cfe6f6" stopOpacity="0" /><stop offset="1" stopColor="#cfe6f6" stopOpacity=".5" /></linearGradient>
        <linearGradient id="peak" x2="1" y2="1"><stop stopColor="#fff" /><stop offset=".55" stopColor="#b4d3ea" /><stop offset="1" stopColor="#6f9dc2" /></linearGradient>
        <Pine id="far" dark="#4b7899" snow="#bcd8ea" /><Pine id="mid" dark="#1e4968" snow="#cfe4f3" /><Pine id="near" dark="#0b2a42" snow="#e2f0fa" />
      </defs>
      <path fill="url(#sky)" d="M0 0h1440v900H0Z" />
      <path fill="url(#peak)" opacity=".75" d="M330 560 560 330l70 56 120-150 92 96 66-48 250 276Z" />
      <path fill="url(#peak)" d="M760 600 1010 270l58 64 84-104 120 150 60-40 200 260Z" />
      <path fill="#e3f0f9" d="M0 420c260 40 420 190 760 200s430-140 680-190v470H0Z" />
      {ROWS.map((r, n) => <g key={n}>{n === 2 && <path fill="url(#mist)" d="M0 380h1440v420H0Z" />}{r.items.map((t, i) => <use key={i} href={`#${r.tree}`} transform={`translate(${t.x} ${t.y}) scale(${t.s})`} />)}</g>)}
      <g transform="translate(880 712) scale(1.25)">
        <path fill="#6b3f2a" d="M-34 0h68v-26h-68Z" /><path fill="#fff" d="M-46-22 0-56l46 34-8 4L0-46l-38 28Z" /><path fill="#ffd98a" d="M-22-18h12v11h-12ZM9-18h12v11H9Z" />
      </g>
    </svg>
  );
}

const FEATURES = [
  ['Reads your resume', 'Finds your projects, work and every skill.'],
  ['Plans every hour', 'A timetable with breaks that moves when you run late.'],
  ['Teaches each topic', 'Lessons, 25 questions with answers, and resources.'],
  ['Blanket Mode', 'Too cold to type? Practise by voice, hands-free.'],
];

export function Landing({ onStart }) {
  return (
    <div className="landing">
      <Forest />
      <header>
        <span className="back"><Flake size={28} /> FrostPrep</span>
        <nav><button className="ghost" onClick={() => onStart(false)}>Log in</button></nav>
      </header>
      <section>
        <p className="eyebrow">Think about</p>
        <h1>Your next interview</h1>
        <p className="lead">It's placement season and the clock is ticking. Start here: upload your resume and know exactly what to study, hour by hour.</p>
        <button className="big" onClick={() => onStart(true)}>Explore →</button>
      </section>
      <div className="strip">
        {FEATURES.map(([title, text]) => <div key={title}><Flake size={26} /><p><b>{title}</b>{text}</p></div>)}
      </div>
    </div>
  );
}
