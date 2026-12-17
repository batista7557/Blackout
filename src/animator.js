import * as THREE from 'three';

// Mixer com duas "camadas": um loop base (idle/walk/run/aim) e uma animação única por cima
// (fire/reload/draw...). Os pesos são normalizados para somar 1, evitando que a
// pose de bind "vaze" durante as transições.
export class Animator {
  constructor(root) {
    this.mixer = new THREE.AnimationMixer(root);
    this.entries = new Map(); // clip -> {action, weight, layer}
    this.base = null;
    this.shot = null;
    this.baseFade = 0.2;
    this.shotFade = 0.08;
    this.mixer.addEventListener('finished', (e) => {
      const entry = this.shot;
      if (entry && e.action === entry.action) {
        this.shot = null;
        const cb = entry.onDone;
        entry.onDone = null;
        cb?.();
      }
    });
  }

  #entry(clip, layer) {
    let e = this.entries.get(clip);
    if (!e) {
      e = { action: this.mixer.clipAction(clip), weight: 0, layer, onDone: null };
      this.entries.set(clip, e);
    }
    e.layer = layer;
    return e;
  }

  setBase(clip, fade = 0.2, timeScale = 1) {
    if (!clip) return;
    const e = this.#entry(clip, 'base');
    e.action.timeScale = timeScale;
    if (this.base === e) return;
    this.baseFade = fade;
    if (!e.action.isRunning()) e.action.reset().setLoop(THREE.LoopRepeat, Infinity).play();
    this.base = e;
  }

  playOnce(clip, { fade = 0.08, timeScale = 1, onDone = null, startAt = 0 } = {}) {
    if (!clip) { onDone?.(); return; }
    const e = this.#entry(clip, 'shot');
    if (this.shot && this.shot !== e) this.shot.onDone = null;
    e.action.reset();
    e.action.setLoop(THREE.LoopOnce, 1);
    e.action.clampWhenFinished = true;
    e.action.timeScale = timeScale;
    e.action.time = startAt;
    e.action.play();
    e.onDone = onDone;
    this.shotFade = fade;
    this.shot = e;
    // se já estava visível (ex.: tiro repetido) mantém o peso para não "piscar"
  }

  stopShot() {
    if (this.shot) { this.shot.onDone = null; this.shot = null; }
  }

  get busy() { return !!this.shot; }

  update(dt) {
    let sum = 0;
    for (const e of this.entries.values()) {
      const goal = e === this.shot ? 1 : e === this.base ? (this.shot ? 0 : 1) : 0;
      const fade = e === this.shot || (this.shot === null && e.layer === 'shot') ? this.shotFade : this.baseFade;
      const step = dt / Math.max(0.001, fade);
      e.weight = goal > e.weight ? Math.min(goal, e.weight + step) : Math.max(goal, e.weight - step);
      if (e.weight <= 0 && goal === 0) {
        if (e.action.isRunning() || e.action.enabled) e.action.stop();
      } else if (!e.action.isScheduled()) {
        e.action.play();
      }
      sum += e.weight;
    }
    // normaliza
    for (const e of this.entries.values()) {
      if (e.weight > 0) e.action.setEffectiveWeight(sum > 0 ? e.weight / sum : 0);
    }
    this.mixer.update(dt);
  }
}

// Animações simples da arma (sem camadas): toca uma vez e opcionalmente segura o último quadro.
export class GunAnimator {
  constructor(root) {
    this.mixer = new THREE.AnimationMixer(root);
    this.current = null;
  }

  play(clip, { clamp = false, timeScale = 1 } = {}) {
    if (!clip) return;
    if (this.current) this.current.stop();
    const a = this.mixer.clipAction(clip);
    a.reset().setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = clamp;
    a.timeScale = timeScale;
    a.play();
    this.current = a;
  }

  stop() { if (this.current) { this.current.stop(); this.current = null; } }

  update(dt) { this.mixer.update(dt); }
}
