// @ts-nocheck
// Suara mesin, decit, turbo, beep, benturan (WebAudio sintetis).
export const AudioSys = {
  ctx: null, muted: false, ready: false,
  eng1: null, eng2: null, engFilter: null, engGain: null,
  screechGain: null, boostGain: null,
  init() {
    if (this.ready) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.eng1 = this.ctx.createOscillator();
      this.eng2 = this.ctx.createOscillator();
      this.eng1.type = 'sawtooth';
      this.eng2.type = 'triangle';
      this.engFilter = this.ctx.createBiquadFilter();
      this.engFilter.type = 'lowpass';
      this.engFilter.frequency.value = 340;
      this.engGain = this.ctx.createGain();
      this.engGain.gain.value = 0.0001;
      this.eng1.connect(this.engFilter);
      this.eng2.connect(this.engFilter);
      this.engFilter.connect(this.engGain);
      this.engGain.connect(this.ctx.destination);
      this.eng1.start(); this.eng2.start();

      const buf = this.ctx.createBuffer(1, this.ctx.sampleRate * 2, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

      const sSrc = this.ctx.createBufferSource();
      sSrc.buffer = buf; sSrc.loop = true;
      const sF = this.ctx.createBiquadFilter();
      sF.type = 'bandpass'; sF.frequency.value = 1450; sF.Q.value = 5;
      this.screechGain = this.ctx.createGain();
      this.screechGain.gain.value = 0.0001;
      sSrc.connect(sF); sF.connect(this.screechGain); this.screechGain.connect(this.ctx.destination);
      sSrc.start();

      const bSrc = this.ctx.createBufferSource();
      bSrc.buffer = buf; bSrc.loop = true;
      const bF = this.ctx.createBiquadFilter();
      bF.type = 'bandpass'; bF.frequency.value = 460; bF.Q.value = 1.4;
      this.boostGain = this.ctx.createGain();
      this.boostGain.gain.value = 0.0001;
      bSrc.connect(bF); bF.connect(this.boostGain); this.boostGain.connect(this.ctx.destination);
      bSrc.start();
      this.ready = true;
    } catch (e) {}
  },
  close() {
    this.ready = false;
    if (this.ctx) this.ctx.close().catch(() => {});
    this.ctx = null;
  },
  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  },
  update(ratio, drift, boost, active) {
    if (!this.ready || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.muted || !active) {
      this.engGain.gain.setTargetAtTime(0.0001, now, 0.06);
      this.screechGain.gain.setTargetAtTime(0.0001, now, 0.05);
      this.boostGain.gain.setTargetAtTime(0.0001, now, 0.05);
      return;
    }
    const g = Math.min(1.25, ratio);
    const f = 60 + g * 105 + ((g * 4.5) % 1) * 44 + (boost ? 45 : 0);
    this.eng1.frequency.setTargetAtTime(f, now, 0.04);
    this.eng2.frequency.setTargetAtTime(f * 1.98, now, 0.04);
    this.engFilter.frequency.setTargetAtTime(300 + g * 950 + (boost ? 450 : 0), now, 0.05);
    this.engGain.gain.setTargetAtTime(0.026 + g * 0.04, now, 0.06);
    this.screechGain.gain.setTargetAtTime(Math.min(0.06, Math.max(0, drift - 0.14) * 0.12), now, 0.04);
    this.boostGain.gain.setTargetAtTime(boost ? 0.075 : 0.0001, now, 0.05);
  },
  beep(freq = 660, dur = 0.12, vol = 0.08, type = 'triangle') {
    if (!this.ready || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(vol, now); g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(g); g.connect(this.ctx.destination);
    o.start(now); o.stop(now + dur + 0.02);
  },
  crash(intensity = 0.5) {
    if (!this.ready || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(115, now);
    o.frequency.exponentialRampToValueAtTime(34, now + 0.16);
    g.gain.setValueAtTime(Math.min(0.14, 0.04 + intensity * 0.1), now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    o.connect(g); g.connect(this.ctx.destination);
    o.start(now); o.stop(now + 0.2);
  }
};
