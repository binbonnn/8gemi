let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let enabled = true;

function ensure(): AudioContext | null {
  if (ctx) { if (ctx.state === 'suspended') void ctx.resume(); return ctx; }
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  try {
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.16;
    master.connect(ctx.destination);
  } catch { ctx = null; }
  return ctx;
}

interface ToneOpts { type?: OscillatorType; gain?: number; endFreq?: number }
function tone(freq: number, dur: number, o: ToneOpts = {}): void {
  if (!enabled) return;
  const c = ensure();
  if (!c || !master) return;
  const t0 = c.currentTime;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(freq, t0);
  if (o.endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.endFreq), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(o.gain ?? 0.5, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g); g.connect(master);
  osc.start(t0); osc.stop(t0 + dur + 0.03);
}
const later = (ms: number, fn: () => void) => setTimeout(fn, ms);

export const audio = {
  setEnabled(v: boolean) {
    enabled = v;
    document.documentElement.dataset.sound = v ? 'on' : 'off';
    if (master) master.gain.value = v ? 0.16 : 0;
  },
  isEnabled: () => enabled,
  click: () => tone(520, 0.05, { type: 'triangle', gain: 0.22 }),
  correct() { tone(660, 0.1, { type: 'triangle', gain: 0.34 }); later(90, () => tone(990, 0.16, { type: 'triangle', gain: 0.3 })); },
  wrong() { tone(190, 0.18, { type: 'sawtooth', gain: 0.22, endFreq: 120 }); later(100, () => tone(140, 0.2, { type: 'sawtooth', gain: 0.16, endFreq: 90 })); },
  hint: () => tone(880, 0.08, { gain: 0.22 }),
  /** Nada bebas (Memo · Echo Chamber): frekuensi & gelombang dari data ronde. */
  note: (freq: number, dur = 0.3, type: OscillatorType = 'sine') => tone(freq, dur, { type, gain: 0.4 }),
  win() { [523, 659, 784, 1047].forEach((f, i) => later(i * 90, () => tone(f, 0.18, { type: 'triangle', gain: 0.3 }))); },
  lose() { [392, 330, 262].forEach((f, i) => later(i * 110, () => tone(f, 0.2, { type: 'triangle', gain: 0.22 }))); }
};
