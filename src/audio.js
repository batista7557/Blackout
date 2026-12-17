// Sons sintetizados com WebAudio (o pacote de assets não tem áudio).
export class Audio {
  constructor() {
    this.ctx = null;
    this.volume = 0.6;
  }

  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    this.ctx = new AudioContext();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    const comp = this.ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(this.ctx.destination);
    // buffer de ruído branco reutilizável
    const len = this.ctx.sampleRate * 1.5;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  get ok() { return !!this.ctx; }

  #noise(t, dur, { type = 'lowpass', freq = 1000, q = 0.7, gain = 0.5, attack = 0.002, pan = 0 } = {}) {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = c.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = src.connect(f).connect(g);
    if (pan) { const p = c.createStereoPanner(); p.pan.value = pan; node = node.connect(p); }
    node.connect(this.master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
    return f;
  }

  #tone(t, dur, { type = 'sine', from = 200, to = 50, gain = 0.5, pan = 0 } = {}) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, to), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = o.connect(g);
    if (pan) { const p = c.createStereoPanner(); p.pan.value = pan; node = node.connect(p); }
    node.connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  shot(s) {
    if (!this.ok) return;
    const t = this.ctx.currentTime;
    const f = this.#noise(t, s.decay, { freq: s.freq * 4, gain: s.gain, q: 0.5 });
    f.frequency.exponentialRampToValueAtTime(s.freq, t + s.decay);
    this.#tone(t, s.decay * 0.8, { from: s.body * 2, to: s.body * 0.4, gain: s.gain * 0.8 });
    this.#noise(t + 0.01, s.decay * 2.5, { type: 'bandpass', freq: 600, gain: s.gain * 0.12, q: 0.4 }); // cauda/eco
  }

  dryFire() {
    if (!this.ok) return;
    this.#tone(this.ctx.currentTime, 0.04, { type: 'square', from: 2400, to: 1800, gain: 0.08 });
  }

  click(pitch = 1) {
    if (!this.ok) return;
    const t = this.ctx.currentTime;
    this.#noise(t, 0.05, { type: 'highpass', freq: 2500 * pitch, gain: 0.25 });
    this.#tone(t, 0.03, { type: 'square', from: 900 * pitch, to: 500 * pitch, gain: 0.06 });
  }

  hit(kill = false) {
    if (!this.ok) return;
    const t = this.ctx.currentTime;
    this.#tone(t, kill ? 0.18 : 0.06, { type: 'triangle', from: kill ? 1400 : 1800, to: kill ? 500 : 1500, gain: 0.18 });
  }

  enemyShot(pan = 0, dist = 10) {
    if (!this.ok) return;
    const t = this.ctx.currentTime;
    const g = Math.max(0.05, 0.4 - dist * 0.008);
    this.#tone(t, 0.22, { type: 'sawtooth', from: 700, to: 90, gain: g, pan });
    this.#noise(t, 0.12, { type: 'bandpass', freq: 1800, gain: g * 0.5, pan });
  }

  explosion(dist = 10, pan = 0) {
    if (!this.ok) return;
    const t = this.ctx.currentTime;
    const g = Math.max(0.12, 0.9 - dist * 0.015);
    this.#noise(t, 0.9, { freq: 900, gain: g, q: 0.3, pan });
    this.#tone(t, 0.6, { from: 140, to: 30, gain: g * 0.9, pan });
  }

  hurt() {
    if (!this.ok) return;
    const t = this.ctx.currentTime;
    this.#tone(t, 0.25, { type: 'sawtooth', from: 220, to: 70, gain: 0.25 });
    this.#noise(t, 0.15, { freq: 500, gain: 0.3 });
  }

  step(sprint) {
    if (!this.ok) return;
    this.#noise(this.ctx.currentTime, sprint ? 0.09 : 0.07, { freq: 350, gain: sprint ? 0.16 : 0.1, q: 1.2 });
  }

  pickup() {
    if (!this.ok) return;
    const t = this.ctx.currentTime;
    this.#tone(t, 0.12, { type: 'square', from: 600, to: 600, gain: 0.07 });
    this.#tone(t + 0.08, 0.16, { type: 'square', from: 900, to: 900, gain: 0.07 });
  }

  waveStart() {
    if (!this.ok) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < 3; i++) this.#tone(t + i * 0.18, 0.3, { type: 'sawtooth', from: 160, to: 150, gain: 0.12 });
  }
}
