/**
 * 소리 — 외부 음원 파일 없이 Web Audio로 직접 합성 (저작권 걱정 없음)
 *
 *  - 교사 화면(전자칠판)에서만 소리가 남: enableAudio()를 부른 화면만 재생 가능.
 *    태블릿 화면은 이 함수를 부르지 않으므로 AudioContext 자체가 만들어지지 않음.
 *  - 배경음(조용한 사색형 앰비언트)과 효과음은 따로 켜고 끌 수 있고, 설정은 브라우저에 저장.
 *  - 모든 소리 함수는 (컨텍스트, 출력, 시작시각)을 받아 실시간 재생과 미리듣기 녹음(오프라인 렌더)에 함께 쓰임.
 */
import type { Gem } from './types';

type Ctx = BaseAudioContext;
export interface Out {
  a: Ctx;
  dest: AudioNode;
  t: number; // 시작 시각(초, 컨텍스트 시계)
}

// ───────────────────────── 합성 도구 ─────────────────────────
const noiseCache = new WeakMap<Ctx, AudioBuffer>();
function noiseBuffer(a: Ctx): AudioBuffer {
  let b = noiseCache.get(a);
  if (!b) {
    b = a.createBuffer(1, a.sampleRate * 2, a.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noiseCache.set(a, b);
  }
  return b;
}

function env(g: AudioParam, t: number, peak: number, attack: number, decay: number) {
  g.setValueAtTime(0.0001, t);
  g.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  g.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

function tone(
  o: Out, at: number, freq: number, dur: number, gain: number,
  opt: { type?: OscillatorType; to?: number; attack?: number; detune?: number } = {},
) {
  const t = o.t + at;
  const osc = o.a.createOscillator();
  const g = o.a.createGain();
  osc.type = opt.type ?? 'sine';
  osc.frequency.setValueAtTime(freq, t);
  if (opt.detune) osc.detune.value = opt.detune;
  if (opt.to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opt.to), t + dur);
  env(g.gain, t, gain, opt.attack ?? 0.005, dur);
  osc.connect(g).connect(o.dest);
  osc.start(t);
  osc.stop(t + (opt.attack ?? 0.005) + dur + 0.05);
}

function noise(
  o: Out, at: number, dur: number, gain: number,
  opt: { type?: BiquadFilterType; freq?: number; to?: number; q?: number; attack?: number } = {},
) {
  const t = o.t + at;
  const src = o.a.createBufferSource();
  src.buffer = noiseBuffer(o.a);
  const f = o.a.createBiquadFilter();
  f.type = opt.type ?? 'bandpass';
  f.frequency.setValueAtTime(opt.freq ?? 1500, t);
  if (opt.to) f.frequency.exponentialRampToValueAtTime(opt.to, t + dur);
  f.Q.value = opt.q ?? 1;
  const g = o.a.createGain();
  env(g.gain, t, gain, opt.attack ?? 0.003, dur);
  src.connect(f).connect(g).connect(o.dest);
  src.start(t, Math.random());
  src.stop(t + dur + 0.05);
}

/** 관악기 같은 화음 한 번 (짜잔용) */
function brass(o: Out, at: number, freqs: number[], dur: number, gain: number) {
  const t = o.t + at;
  const f = o.a.createBiquadFilter();
  f.type = 'lowpass';
  f.Q.value = 2;
  f.frequency.setValueAtTime(700, t);
  f.frequency.exponentialRampToValueAtTime(4200, t + 0.05);
  f.frequency.exponentialRampToValueAtTime(1600, t + dur);
  const g = o.a.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.02);
  g.gain.setValueAtTime(gain * 0.8, t + Math.max(0.03, dur - 0.25));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  f.connect(g).connect(o.dest);
  for (const fr of freqs) {
    for (const det of [-8, 7]) {
      const osc = o.a.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = fr;
      osc.detune.value = det;
      osc.connect(f);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    }
  }
}

/** 셰이커(아주 작은 '츳') — 선형 엔벨로프와 짧은 전용 잡음으로 튀는 소리 없이 */
const shakerCache = new WeakMap<Ctx, AudioBuffer>();
function shaker(o: Out, at: number, gain: number) {
  let buf = shakerCache.get(o.a);
  if (!buf) {
    const len = Math.floor(o.a.sampleRate * 0.06);
    buf = o.a.createBuffer(1, len, o.a.sampleRate);
    const d = buf.getChannelData(0);
    let prev = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      d[i] = (w - prev) * 0.5 * Math.pow(1 - i / len, 2); // 고음 위주 잡음, 끝으로 갈수록 사라짐
      prev = w;
    }
    shakerCache.set(o.a, buf);
  }
  const t = o.t + at;
  const src = o.a.createBufferSource();
  src.buffer = buf;
  const g = o.a.createGain();
  g.gain.value = gain;
  src.connect(g).connect(o.dest);
  src.start(t);
}

/** 북(탐탐) 한 번 */
function tom(o: Out, at: number, freq: number, gain: number) {
  tone(o, at, freq * 1.7, 0.2, gain, { to: freq });
  noise(o, at, 0.03, gain * 0.25, { type: 'highpass', freq: 2500 });
}

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

// ───────────────────────── 효과음 ─────────────────────────
export const SFX = {
  /** 두구두구 — 주머니가 흔들리는 동안 점점 빨라지고 커지는 북소리 */
  drumroll(o: Out, dur = 0.72) {
    let t = 0;
    let i = 0;
    while (t < dur) {
      const p = t / dur;
      tom(o, t, i % 2 ? 132 : 104, 0.22 + 0.45 * p);
      t += 0.1 - 0.05 * p;
      i++;
    }
    noise(o, 0, dur, 0.06, { type: 'bandpass', freq: 1800, q: 0.7, attack: dur * 0.9 });
  },
  /** 짜잔 — 보석 정체 공개. 점수가 높은 보석일수록 더 화려하게 */
  tada(o: Out, gem: Gem) {
    const big = gem === 'G' || gem === 'S';
    brass(o, 0, [midi(67), midi(71), midi(74)], 0.12, 0.13);
    brass(o, 0.13, big ? [midi(72), midi(76), midi(79), midi(84)] : [midi(72), midi(76), midi(79)], big ? 1.0 : 0.7, 0.15);
    const sparkle = big ? [2093, 2637, 3136, 4186] : [2637, 3136];
    sparkle.forEach((f, k) => tone(o, 0.16 + k * 0.06, f, 0.5, 0.045, { type: 'triangle' }));
  },
  /** 수은 — 와르르 무너지는 소리 */
  collapse(o: Out) {
    tone(o, 0, 95, 1.1, 0.55, { to: 26 });
    noise(o, 0, 1.5, 0.4, { type: 'lowpass', freq: 900, to: 70, attack: 0.02 });
    tone(o, 0.05, 320, 1.0, 0.07, { type: 'sawtooth', to: 55 });
    for (let k = 0; k < 16; k++) {
      const at = 0.06 + Math.pow(Math.random(), 0.7) * 1.2;
      noise(o, at, 0.05 + Math.random() * 0.08, 0.18 * (1 - at / 1.4), { type: 'bandpass', freq: 600 + Math.random() * 2400, q: 3 });
    }
  },
  /** 금고 보관 — 금전등록기 '철컥 띠링' + 동전 */
  register(o: Out) {
    noise(o, 0, 0.05, 0.45, { type: 'bandpass', freq: 900, q: 2 });
    tone(o, 0, 150, 0.07, 0.25, { type: 'square' });
    noise(o, 0.06, 0.16, 0.1, { type: 'lowpass', freq: 1800 });
    const bell: [number, number][] = [[2637, 0.28], [3951, 0.1], [5274, 0.08], [6650, 0.05]];
    bell.forEach(([f, g]) => tone(o, 0.13, f, 1.3, g));
    bell.forEach(([f, g]) => tone(o, 0.3, f * 1.26, 1.1, g * 0.8)); // 띠-링 두 번째 음
    for (let k = 0; k < 6; k++) tone(o, 0.4 + k * 0.07 + Math.random() * 0.03, 3000 + Math.random() * 2500, 0.12, 0.05, { type: 'triangle' });
  },
  ruby(o: Out) {
    tone(o, 0, 330, 0.16, 0.08, { type: 'square' });
    tone(o, 0.2, 330, 0.16, 0.08, { type: 'square' });
  },
  shieldOn(o: Out) {
    tone(o, 0, 523, 0.6, 0.12, { to: 1046 });
    tone(o, 0.05, 784, 0.6, 0.06, { to: 1568, type: 'triangle' });
  },
  blocked(o: Out) {
    tone(o, 0, 1568, 0.1, 0.1, { type: 'square' });
    tone(o, 0.08, 2093, 0.4, 0.14, { type: 'triangle' });
    noise(o, 0, 0.25, 0.12, { type: 'highpass', freq: 3000 });
  },
  combo(o: Out) {
    [1047, 1319, 1568, 2093, 2637].forEach((f, k) => tone(o, k * 0.06, f, 0.35, 0.12, { type: 'triangle' }));
  },
  correct(o: Out) {
    tone(o, 0, 988, 0.15, 0.14, { type: 'triangle' });
    tone(o, 0.12, 1319, 0.35, 0.14, { type: 'triangle' });
  },
  wrong(o: Out) {
    tone(o, 0, 233, 0.4, 0.07, { type: 'square', to: 185 });
  },
  greed(o: Out) {
    tone(o, 0, 1760, 0.06, 0.05, { type: 'square' });
    tone(o, 0.07, 2093, 0.06, 0.04, { type: 'square' });
  },
  badge(o: Out) {
    [1319, 1568, 1976, 2637].forEach((f, k) => tone(o, k * 0.08, f, 0.3, 0.1));
  },
  fanfare(o: Out) {
    brass(o, 0, [midi(60), midi(64), midi(67)], 0.18, 0.12);
    brass(o, 0.2, [midi(60), midi(64), midi(67)], 0.18, 0.12);
    brass(o, 0.4, [midi(65), midi(69), midi(72)], 0.3, 0.13);
    brass(o, 0.75, [midi(67), midi(72), midi(76), midi(79)], 1.4, 0.15);
  },
};
export type SfxName = keyof typeof SFX;

// ───────────────────────── 배경음 ─────────────────────────
/**
 * 조용하지만 경쾌한 사색형 음악: 화음 패드 + 박자마다 튕기는 베이스 + 엇박 셰이커 + 첼레스타 멜로디 (A단조 펜타토닉)
 * 템포 96, 마디마다 화음이 바뀜. 반복감이 적도록 멜로디는 매번 새로 생성.
 */
const CHORDS = [
  { bass: 45, pad: [57, 60, 64, 71] }, // Am9
  { bass: 41, pad: [53, 57, 60, 64] }, // Fmaj7
  { bass: 48, pad: [55, 59, 60, 64] }, // Cmaj7
  { bass: 40, pad: [52, 55, 59, 62] }, // Em7
  { bass: 38, pad: [53, 57, 60, 62] }, // Dm7(9)
  { bass: 41, pad: [53, 57, 60, 64] }, // Fmaj7
  { bass: 43, pad: [55, 59, 62, 67] }, // G
  { bass: 40, pad: [52, 55, 59, 64] }, // Em
];
const MELODY = [69, 72, 74, 76, 79, 81, 84, 86];
const TEMPO = 96;
const BEAT = 60 / TEMPO;
const BAR = BEAT * 4;

export class AmbientMusic {
  private bar = 0;
  private nextBar = 0;
  private timer: number | null = null;
  private note = 3;
  constructor(private a: Ctx, private out: AudioNode) {}

  /** 마디 하나 예약 */
  private scheduleBar(t: number) {
    const ch = CHORDS[this.bar % CHORDS.length];
    const o: Out = { a: this.a, dest: this.out, t };
    // 패드: 부드럽게 깔리는 화음
    const lp = this.a.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1000;
    lp.connect(this.out);
    for (const n of ch.pad) {
      for (const [type, det] of [['triangle', -6], ['sine', 6]] as [OscillatorType, number][]) {
        const osc = this.a.createOscillator();
        const g = this.a.createGain();
        osc.type = type;
        osc.frequency.value = midi(n);
        osc.detune.value = det;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.012, t + 0.35);
        g.gain.setValueAtTime(0.012, t + BAR - 0.2);
        g.gain.linearRampToValueAtTime(0.0001, t + BAR + 0.6);
        osc.connect(g).connect(lp);
        osc.start(t);
        osc.stop(t + BAR + 0.7);
      }
    }
    // 베이스: 박자마다 짧게 튕김 (1·3박은 근음, 2·4박은 5도/옥타브)
    const bassPattern = [0, 7, 12, 7];
    for (let b = 0; b < 4; b++) {
      tone(o, b * BEAT, midi(ch.bass + bassPattern[b]), BEAT * 0.8, b === 0 ? 0.07 : 0.05, { attack: 0.01 });
    }
    // 셰이커: 엇박에 아주 작게
    for (let k = 0; k < 8; k++) {
      shaker(o, k * (BEAT / 2), k % 2 ? 0.05 : 0.02);
    }
    // 첼레스타: 8분음표 자리마다, 이전 음 근처로 걸어가듯
    for (let k = 0; k < 8; k++) {
      if (Math.random() > (k % 2 ? 0.4 : 0.65)) continue;
      this.note = Math.max(0, Math.min(MELODY.length - 1, this.note + Math.floor(Math.random() * 5) - 2));
      const f = midi(MELODY[this.note]);
      const at = k * (BEAT / 2);
      tone(o, at, f, 0.9, 0.03);
      tone(o, at, f * 2, 0.3, 0.008, { type: 'triangle' });
    }
    this.bar++;
  }

  /** 실시간 재생 */
  start() {
    if (this.timer !== null) return;
    this.nextBar = this.a.currentTime + 0.1;
    const pump = () => {
      while (this.nextBar < this.a.currentTime + 1.5) {
        this.scheduleBar(this.nextBar);
        this.nextBar += BAR;
      }
    };
    pump();
    this.timer = window.setInterval(pump, 300);
  }

  stop() {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  /** 미리듣기 녹음용: 정해진 길이만큼 한 번에 예약 */
  renderAll(seconds: number) {
    for (let t = 0.05; t < seconds; t += BAR) this.scheduleBar(t);
  }
}

/** 공간감을 위한 간단한 리버브(잔향) */
export function makeReverb(a: Ctx, seconds = 2.4): ConvolverNode {
  const len = Math.floor(a.sampleRate * seconds);
  const buf = a.createBuffer(2, len, a.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  }
  const conv = a.createConvolver();
  conv.buffer = buf;
  return conv;
}

// ───────────────────────── 실시간 재생 (교사 화면 전용) ─────────────────────────
const PREF_KEY = 'gembag-audio';
interface Prefs { music: boolean; sfx: boolean }
const loadPrefs = (): Prefs => {
  try {
    return { music: true, sfx: true, ...JSON.parse(localStorage.getItem(PREF_KEY) || '{}') };
  } catch {
    return { music: true, sfx: true };
  }
};

let enabled = false;
let prefs: Prefs = { music: true, sfx: true };
let ctx: AudioContext | null = null;
let sfxBus: GainNode | null = null;
let musicBus: GainNode | null = null;
let music: AmbientMusic | null = null;
const MUSIC_LEVEL = 1.0;
/** 자동 테스트·문제 해결용 재생 기록 */
export const audioLog: string[] = [];

function live(): AudioContext | null {
  if (!enabled) return null;
  if (!ctx) {
    try {
      ctx = new AudioContext();
    } catch {
      return null;
    }
    const master = ctx.createGain();
    master.gain.value = 0.9;
    master.connect(ctx.destination);
    const verb = makeReverb(ctx);
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    verb.connect(wet).connect(master);
    sfxBus = ctx.createGain();
    sfxBus.connect(master);
    sfxBus.connect(verb);
    musicBus = ctx.createGain();
    musicBus.gain.value = MUSIC_LEVEL;
    musicBus.connect(master);
    const mSend = ctx.createGain();
    mSend.gain.value = 1.4;
    musicBus.connect(mSend).connect(verb);
    music = new AmbientMusic(ctx, musicBus);
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

export const audio = {
  /** 교사 화면에서만 호출 */
  enable() {
    if (enabled) return;
    enabled = true;
    prefs = loadPrefs();
    (window as unknown as { __gembagAudio?: string[] }).__gembagAudio = audioLog;
    // 브라우저 자동재생 정책: 첫 클릭/터치 때 소리 켜기
    const unlock = () => {
      live();
      if (prefs.music) audio.startMusic();
    };
    window.addEventListener('pointerdown', unlock, { capture: true });
    window.addEventListener('keydown', unlock, { capture: true });
  },
  get musicOn() {
    return prefs.music;
  },
  get sfxOn() {
    return prefs.sfx;
  },
  setMusic(on: boolean) {
    prefs.music = on;
    save();
    if (on) audio.startMusic();
    else music?.stop();
  },
  setSfx(on: boolean) {
    prefs.sfx = on;
    save();
  },
  startMusic() {
    const a = live();
    if (!a || !prefs.music || !music) return;
    music.start();
    if (!audioLog.includes('music')) audioLog.push('music');
  },
  play(name: SfxName, ...args: unknown[]) {
    if (!prefs.sfx) return;
    const a = live();
    if (!a || !sfxBus) return;
    audioLog.push(name);
    if (audioLog.length > 200) audioLog.splice(0, 100);
    (SFX[name] as (o: Out, ...r: unknown[]) => void)({ a, dest: sfxBus, t: a.currentTime + 0.02 }, ...args);
  },
  /** 효과음이 잘 들리도록 배경음을 잠시 낮춤 */
  duck(seconds = 2.2) {
    if (!ctx || !musicBus) return;
    const t = ctx.currentTime;
    musicBus.gain.cancelScheduledValues(t);
    musicBus.gain.setValueAtTime(musicBus.gain.value, t);
    musicBus.gain.linearRampToValueAtTime(MUSIC_LEVEL * 0.3, t + 0.12);
    musicBus.gain.setValueAtTime(MUSIC_LEVEL * 0.3, t + seconds);
    musicBus.gain.linearRampToValueAtTime(MUSIC_LEVEL, t + seconds + 1.2);
  },
};

function save() {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
  } catch {
    /* 무시 */
  }
}
