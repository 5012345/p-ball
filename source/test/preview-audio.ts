// 효과음·배경음을 WAV 파일로 녹음(오프라인 렌더) — 미리듣기용
import { AmbientMusic, SFX, makeReverb, type Out } from '../src/sound';

function wav(buf: AudioBuffer): string {
  const ch = buf.numberOfChannels, len = buf.length, sr = buf.sampleRate;
  const data = new DataView(new ArrayBuffer(44 + len * ch * 2));
  const w = (o: number, s: string) => [...s].forEach((c, i) => data.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); data.setUint32(4, 36 + len * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  data.setUint32(16, 16, true); data.setUint16(20, 1, true); data.setUint16(22, ch, true);
  data.setUint32(24, sr, true); data.setUint32(28, sr * ch * 2, true); data.setUint16(32, ch * 2, true); data.setUint16(34, 16, true);
  w(36, 'data'); data.setUint32(40, len * ch * 2, true);
  let peak = 0;
  for (let c = 0; c < ch; c++) for (const v of buf.getChannelData(c)) peak = Math.max(peak, Math.abs(v));
  const norm = peak > 0.95 ? 0.95 / peak : 1;
  let o = 44;
  for (let i = 0; i < len; i++) for (let c = 0; c < ch; c++) { data.setInt16(o, Math.max(-1, Math.min(1, buf.getChannelData(c)[i] * norm)) * 32767, true); o += 2; }
  let s = ''; const u = new Uint8Array(data.buffer); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

async function render(seconds: number, fill: (o: Out, a: OfflineAudioContext, bus: GainNode) => void) {
  const a = new OfflineAudioContext(2, Math.ceil(44100 * seconds), 44100);
  const bus = a.createGain();
  const verb = makeReverb(a); const wet = a.createGain(); wet.gain.value = 0.35;
  bus.connect(a.destination); bus.connect(verb); verb.connect(wet).connect(a.destination);
  fill({ a, dest: bus, t: 0.05 }, a, bus);
  const buf = await a.startRendering();
  let peak = 0; for (const v of buf.getChannelData(0)) peak = Math.max(peak, Math.abs(v));
  return { b64: wav(buf), peak };
}

(window as any).renderPreviews = async () => {
  const out: Record<string, { b64: string; peak: number }> = {};
  // 실제 게임 흐름 그대로: 두구두구(0.72초) → 정체 공개
  out['1_꺼내기_두구두구_짜잔(다이아)'] = await render(2.6, (o) => { SFX.drumroll(o); SFX.tada({ ...o, t: o.t + 0.72 }, 'D'); });
  out['2_꺼내기_두구두구_짜잔(황금)'] = await render(2.8, (o) => { SFX.drumroll(o); SFX.tada({ ...o, t: o.t + 0.72 }, 'G'); });
  out['3_꺼내기_두구두구_수은_무너짐'] = await render(3.2, (o) => { SFX.drumroll(o); SFX.collapse({ ...o, t: o.t + 0.72 }); });
  out['4_멈추기_금고_띠링'] = await render(2.2, (o) => SFX.register(o));
  out['5_루비_에메랄드_방어_콤보'] = await render(4.5, (o) => {
    SFX.ruby(o); SFX.shieldOn({ ...o, t: o.t + 0.9 }); SFX.blocked({ ...o, t: o.t + 2.0 }); SFX.combo({ ...o, t: o.t + 3.0 });
  });
  out['6_배경음_40초'] = await render(40, (_o, a, bus) => {
    const g = a.createGain(); g.gain.value = 1.0; g.connect(bus);
    new AmbientMusic(a, g).renderAll(38);
  });
  return out;
};
