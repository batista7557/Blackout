// Interface (DOM) por cima do canvas.
const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.el = {
      hud: $('hud'), wave: $('wave'), left: $('left'), score: $('score'),
      healthFill: $('healthFill'), healthNum: $('healthNum'),
      weaponName: $('weaponName'), mag: $('mag'), reserve: $('reserve'), slots: $('slots'),
      crosshair: $('crosshair'), hit: $('hitmarker'), damage: $('damage'), message: $('message'), fps: $('fps'),
    };
    this.slotEls = [];
    this.hitTimer = 0;
    this.damageLevel = 0;
    this.msgTimer = 0;
    this.cache = {};
  }

  setSlots(names) {
    this.el.slots.innerHTML = names.map((n, i) => `<span title="${n}">${i + 1}</span>`).join('');
    this.slotEls = [...this.el.slots.children];
    this.cache.index = undefined;
  }

  show(v) { this.el.hud.classList.toggle('hidden', !v); }

  #set(key, el, value) {
    if (this.cache[key] === value) return;
    this.cache[key] = value;
    el.textContent = value;
  }

  hitmarker(kill) {
    this.el.hit.classList.remove('show', 'kill');
    void this.el.hit.offsetWidth;
    this.el.hit.classList.add('show');
    if (kill) this.el.hit.classList.add('kill');
    this.hitTimer = kill ? 0.25 : 0.1;
  }

  hurt(amount) { this.damageLevel = Math.min(1, this.damageLevel + amount / 30); }

  message(html, seconds = 2.5) {
    this.el.message.innerHTML = html;
    this.el.message.classList.add('show');
    this.msgTimer = seconds;
  }

  update(dt, { wave, left, score, health, maxHealth, weapon, index, aiming, spread, fps }) {
    this.#set('wave', this.el.wave, wave || '–');
    this.#set('left', this.el.left, left);
    this.#set('score', this.el.score, score);
    const hp = Math.ceil(health);
    if (this.cache.hp !== hp) {
      this.cache.hp = hp;
      this.el.healthNum.textContent = hp;
      this.el.healthFill.style.width = `${(health / maxHealth) * 100}%`;
      this.el.healthFill.classList.toggle('low', health < 35);
    }
    this.#set('wname', this.el.weaponName, weapon.cfg.name);
    this.#set('mag', this.el.mag, weapon.mag);
    this.el.mag.classList.toggle('empty', weapon.mag === 0);
    this.#set('reserve', this.el.reserve, `/ ${weapon.reserve}`);
    if (this.cache.index !== index) {
      this.cache.index = index;
      this.slotEls.forEach((s, i) => s.classList.toggle('on', i === index));
    }
    this.el.crosshair.classList.toggle('aim', aiming);
    this.el.crosshair.style.setProperty('--gap', `${Math.round(5 + spread * 320)}px`);

    if (this.hitTimer > 0) { this.hitTimer -= dt; if (this.hitTimer <= 0) this.el.hit.classList.remove('show', 'kill'); }
    this.damageLevel = Math.max(0, this.damageLevel - dt * 0.8);
    const lowHp = health < 30 ? 0.35 + Math.sin(performance.now() / 180) * 0.1 : 0;
    this.el.damage.style.opacity = Math.max(this.damageLevel, lowHp).toFixed(2);
    if (this.msgTimer > 0) { this.msgTimer -= dt; if (this.msgTimer <= 0) this.el.message.classList.remove('show'); }
    if (fps !== undefined) this.#set('fps', this.el.fps, `${fps} fps`);
  }
}
