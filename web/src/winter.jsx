import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

const ARMS = [0, 60, 120, 180, 240, 300];
export const Flake = ({ size = 40, className = '' }) => (
  <svg className={`flake ${className}`} width={size} height={size} viewBox="-50 -50 100 100" aria-hidden="true">
    {ARMS.map((a) => (
      <path key={a} transform={`rotate(${a})`} d="M0 0V-44M0-16l-9-9M0-16l9-9M0-29l-9-9M0-29l9-9" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
    ))}
  </svg>
);

// Fixed positions, so the snow does not jump when the page redraws.
const SNOW = Array.from({ length: 36 }, (_, i) => ({
  left: `${(i * 37) % 100}%`, size: 3 + ((i * 7) % 6), delay: `${-((i * 13) % 20)}s`, time: `${12 + ((i * 5) % 12)}s`,
}));

export function Scene() {
  return (
    <div className="scene" aria-hidden="true">
      <div className="glow" />
      <Flake size={130} className="f1" /><Flake size={84} className="f2" /><Flake size={60} className="f3" /><Flake size={100} className="f4" />
      <svg className="hills" viewBox="0 0 1440 420" preserveAspectRatio="xMidYMax slice">
        <path fill="#3d7fb3" opacity=".55" d="M0 260 170 130l90 70L430 60l150 150 120-80 160 130L1040 90l170 150 110-70 120 90v170H0Z" />
        <path fill="#cfe6f7" opacity=".35" d="m430 60 70 70-36 8-28 34-26-30-44 14ZM1040 90l66 58-34 2-30 32-24-26-36 12Z" />
        <path fill="#6ea9d4" opacity=".6" d="M0 320c160-70 300-60 450-10s330 40 480-20 330-50 510 20v110H0Z" />
        <path fill="#b9d9ee" opacity=".7" d="M0 372c220-50 420-34 640-6s480 22 800-26v80H0Z" />
      </svg>
      {SNOW.map((s, i) => <i key={i} style={{ left: s.left, width: s.size, height: s.size, animationDelay: s.delay, animationDuration: s.time }} />)}
    </div>
  );
}

const DOTS = [[70, 60], [95, 44], [120, 66], [84, 84], [110, 92], [134, 84], [62, 92], [100, 70], [126, 50], [78, 46]];

// A snow globe in the middle of the screen while something loads. It is drawn on the page body,
// because a frosted card would otherwise trap it inside itself.
export function Loader({ steps = ['Loading…'] }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setStep((n) => Math.min(n + 1, steps.length - 1)), 4500);
    return () => clearInterval(timer);
  }, [steps.length]);
  return createPortal(
    <div className="loader" role="status">
      <svg className="globe" width="200" height="200" viewBox="0 0 200 200" aria-hidden="true">
        <defs>
          <radialGradient id="glass" cx=".35" cy=".3" r=".8"><stop offset="0" stopColor="#fff" stopOpacity=".55" /><stop offset=".5" stopColor="#9fd0f2" stopOpacity=".25" /><stop offset="1" stopColor="#0c3e6e" stopOpacity=".5" /></radialGradient>
          <clipPath id="ball"><circle cx="100" cy="86" r="66" /></clipPath>
        </defs>
        <g clipPath="url(#ball)">
          <circle cx="100" cy="86" r="66" fill="#1b5c96" />
          <path d="m40 122 34-50 22 30 22-38 44 58Z" fill="#7fb7de" /><path d="m74 72 10 14-9 4-10-4ZM118 64l12 16-11 3-9-5Z" fill="#fff" />
          <ellipse cx="100" cy="142" rx="84" ry="30" fill="#f2f9ff" />
          <path d="m138 92 13 20h-7l10 15h-32l10-15h-7Z" fill="#12644f" />
          {DOTS.map(([x, y], i) => <circle key={i} className="fall" cx={x} cy={y} r={2 + (i % 3)} fill="#fff" style={{ animationDelay: `${-i * 0.35}s` }} />)}
        </g>
        <circle cx="100" cy="86" r="66" fill="url(#glass)" stroke="#e8f5ff" strokeWidth="3" />
        <path d="M58 146h84l12 30a6 6 0 0 1-6 8H52a6 6 0 0 1-6-8Z" fill="#0b2f55" stroke="#8fc4ea" strokeWidth="2" />
      </svg>
      <p>{steps[step]}</p>
    </div>,
    document.body,
  );
}
