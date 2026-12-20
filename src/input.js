// Teclado + mouse com pointer lock.
export class Input {
  constructor(element) {
    this.el = element;
    this.keys = new Set();
    this.justPressed = new Set();
    this.mouse = { dx: 0, dy: 0, left: false, right: false, leftPressed: false, wheel: 0 };
    this.locked = false;
    this.onLockChange = () => {};

    addEventListener('keydown', (e) => {
      if (!this.locked) return;
      if (!this.keys.has(e.code)) this.justPressed.add(e.code);
      this.keys.add(e.code);
      // Ctrl+S/D etc. não devem agir na página; Ctrl+W/T o navegador não deixa bloquear (só em tela cheia com Keyboard Lock)
      if (['Space', 'Tab', 'ControlLeft'].includes(e.code) || e.ctrlKey) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.mouse.left = this.mouse.right = false; });

    addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      // alguns navegadores geram picos enormes ao travar o ponteiro
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      this.mouse.dx += e.movementX;
      this.mouse.dy += e.movementY;
    });
    addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 0) { this.mouse.left = true; this.mouse.leftPressed = true; }
      if (e.button === 2) this.mouse.right = true;
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouse.left = false;
      if (e.button === 2) this.mouse.right = false;
    });
    addEventListener('wheel', (e) => { if (this.locked) this.mouse.wheel += Math.sign(e.deltaY); }, { passive: true });
    addEventListener('contextmenu', (e) => e.preventDefault());

    // em tela cheia o navegador deixa capturar Ctrl+W & cia (Keyboard Lock); fora dela, não há como bloquear
    document.addEventListener('fullscreenchange', () => {
      if (document.fullscreenElement) navigator.keyboard?.lock?.()?.catch?.(() => {});
      else navigator.keyboard?.unlock?.();
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.el;
      if (!this.locked) { this.keys.clear(); this.mouse.left = this.mouse.right = false; }
      this.onLockChange(this.locked);
    });
  }

  lock() {
    const p = this.el.requestPointerLock?.({ unadjustedMovement: true });
    // fallback para navegadores sem unadjustedMovement
    if (p && p.catch) p.catch(() => this.el.requestPointerLock());
  }

  key(code) { return this.keys.has(code); }
  pressed(code) { return this.justPressed.has(code); }

  // chamado no fim de cada frame
  endFrame() {
    this.justPressed.clear();
    this.mouse.dx = this.mouse.dy = 0;
    this.mouse.leftPressed = false;
    this.mouse.wheel = 0;
  }
}
