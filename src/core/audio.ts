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
  /** Hitung mundur 3-2-1: bip yang sama tiap angka. */
  countTick() { tone(440, 0.22, { type: 'square', gain: 0.22 }); tone(440, 0.22, { type: 'sine', gain: 0.6 }); },
  /** "Mulai!": bip satu oktaf lebih tinggi, lebih panjang, dengan akor. */
  countGo() { tone(880, 0.6, { type: 'square', gain: 0.2 }); [880, 1109, 1319].forEach((f) => tone(f, 0.65, { type: 'sine', gain: 0.4 })); },
  /** Skor berhasil tersimpan: dua lonceng naik ("ting-ting!"). */
  saved() { tone(988, 0.12, { type: 'triangle', gain: 0.5 }); later(110, () => { tone(1319, 0.45, { type: 'triangle', gain: 0.5 }); tone(2637, 0.3, { gain: 0.12 }); }); },
  /** Akhir permainan, dibunyikan bersamaan dengan modal hasil. */
  finish(r: 'win' | 'lose' | 'draw') {
    const brass = (at: number, f: number, dur: number, endFreq?: number) => later(at, () => { tone(f, dur, { type: 'sawtooth', gain: 0.12, endFreq }); tone(f, dur, { type: 'triangle', gain: 0.34, endFreq }); });
    if (r === 'win') {
      // Fanfare: naik cepat, lalu akor mayor panjang + kilau.
      brass(0, 523, 0.14); brass(130, 659, 0.14); brass(260, 784, 0.14); brass(390, 1047, 0.22);
      [523, 659, 784, 1047].forEach((f) => brass(640, f, 0.9));
      [1568, 2093, 2637].forEach((f, i) => later(760 + i * 110, () => tone(f, 0.16, { gain: 0.16 })));
    } else if (r === 'lose') {
      // "Wah wah wah waaah": turun setengah nada, nada terakhir melorot.
      brass(0, 392, 0.3, 370); brass(340, 370, 0.3, 349); brass(680, 349, 0.3, 330); brass(1020, 330, 1.0, 220);
    } else { brass(0, 523, 0.2); brass(240, 523, 0.35); }
  },
  win() { [523, 659, 784, 1047].forEach((f, i) => later(i * 90, () => tone(f, 0.18, { type: 'triangle', gain: 0.3 }))); },
  lose() { [392, 330, 262].forEach((f, i) => later(i * 110, () => tone(f, 0.2, { type: 'triangle', gain: 0.22 }))); }
};
