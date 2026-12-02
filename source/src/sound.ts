/** 효과음 — 외부 파일 없이 Web Audio로 합성 */
import type { BadgeId, Gem } from './types';

let ctx: AudioContext | null = null;
let muted = false;

export const isMuted = () => muted;
export const setMuted = (m: boolean) => {
  muted = m;
};

function ac(): AudioContext | null {
  if (muted) return null;
  try {
    if (!ctx) ctx = new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, dur: number, opt: { type?: OscillatorType; gain?: number; at?: number; slide?: number } = {}) {
  const a = ac();
  if (!a) return;
  const t0 = a.currentTime + (opt.at ?? 0);
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = opt.type ?? 'sine';
  o.frequency.setValueAtTime(freq, t0);
  if (opt.slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * opt.slide), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(opt.gain ?? 0.18, t0 + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(a.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}

function noise(dur: number, gain = 0.12, at = 0) {
  const a = ac();
  if (!a) return;
  const len = Math.floor(a.sampleRate * dur);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = 2200;
  const g = a.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(a.destination);
  src.start(a.currentTime + at);
}

const GEM_NOTES: Record<Gem, number[]> = {
  D: [1319, 1760],
  R: [784, 988],
  S: [1047, 1319],
  P: [880, 1175],
  G: [1047, 1319, 1568, 2093],
  E: [698, 1047],
  M: [220],
};

export const sfx = {
  shake() {
    for (let i = 0; i < 5; i++) noise(0.07, 0.08, i * 0.12);
  },
  gem(g: Gem) {
    GEM_NOTES[g].forEach((f, i) => tone(f, 0.35, { type: 'triangle', gain: 0.16, at: i * 0.08 }));
  },
  ruby() {
    tone(330, 0.18, { type: 'square', gain: 0.08 });
    tone(330, 0.18, { type: 'square', gain: 0.08, at: 0.22 });
  },
  shield() {
    tone(523, 0.5, { type: 'sine', gain: 0.12, slide: 2 });
  },
  blocked() {
    tone(1568, 0.12, { type: 'square', gain: 0.07 });
    tone(2093, 0.3, { type: 'triangle', gain: 0.14, at: 0.1 });
  },
  bust() {
    tone(440, 0.9, { type: 'sawtooth', gain: 0.12, slide: 0.25 });
    noise(0.6, 0.1, 0.1);
  },
  vault() {
    tone(196, 0.08, { type: 'square', gain: 0.1 });
    [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.25, { type: 'triangle', gain: 0.12, at: 0.1 + i * 0.07 }));
  },
  combo() {
    [1047, 1319, 1568, 2093, 2637].forEach((f, i) => tone(f, 0.3, { type: 'triangle', gain: 0.12, at: i * 0.06 }));
  },
  correct() {
    tone(988, 0.15, { type: 'triangle', gain: 0.14 });
    tone(1319, 0.3, { type: 'triangle', gain: 0.14, at: 0.12 });
  },
  wrong() {
    tone(220, 0.35, { type: 'square', gain: 0.07, slide: 0.8 });
  },
  greed() {
    tone(1760, 0.06, { type: 'square', gain: 0.05 });
  },
  badge(_b?: BadgeId) {
    [1319, 1568, 1976].forEach((f, i) => tone(f, 0.22, { type: 'sine', gain: 0.12, at: i * 0.09 }));
  },
  fanfare() {
    [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, 0.3, { type: 'triangle', gain: 0.14, at: i * 0.14 }));
  },
  tick() {
    tone(1200, 0.04, { type: 'square', gain: 0.04 });
  },
};
