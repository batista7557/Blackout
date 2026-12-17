// Minigames de sabotagem, todos no teclado (o mouse continua preso ao jogo).
// Cada minigame é uma sequência de ETAPAS; cada etapa concluída vale 1/etapas da sabotagem.
// Errar não tira progresso: bloqueia por um instante e recomeça a etapa atual. O jogador
// continua vulnerável o tempo todo; levar dano fecha o minigame (o progresso fica no spot).
//
// Interface comum: { titulo, ajuda, etapas, tecla(code) -> 'etapa' | 'erro' | null, atualizar(dt), html() }

const LETRAS = 'ABCDEFGHJKLMNPRSTUVXZ';
const SETAS = { KeyW: '↑', KeyA: '←', KeyS: '↓', KeyD: '→' };

export function criarMinigame(id, rand = Math.random) {
  const F = { virus: Virus, energia: Energia, cofre: Cofre, valvulas: Valvulas }[id];
  return new F(rand);
}

class Base {
  constructor(rand) { this.rand = rand; this.bloqueio = 0; this.etapa = 0; this.erroFlash = 0; }
  atualizar(dt) { this.bloqueio = Math.max(0, this.bloqueio - dt); this.erroFlash = Math.max(0, this.erroFlash - dt); }
  errar(t = 0.5) { this.bloqueio = t; this.erroFlash = 0.35; this.reiniciarEtapa(); return 'erro'; }
  concluir() { this.etapa++; this.reiniciarEtapa(); return 'etapa'; }
  pick(s) { return s[Math.floor(this.rand() * s.length)]; }
}

// Instalar vírus: digitar códigos de 4 letras
class Virus extends Base {
  titulo = 'INSTALAR VÍRUS';
  ajuda = 'Digite o código mostrado.';
  etapas = 2;
  constructor(r) { super(r); this.reiniciarEtapa(); }
  reiniciarEtapa() { this.codigo = Array.from({ length: 4 }, () => this.pick(LETRAS)); this.digitado = 0; }
  tecla(code) {
    if (this.bloqueio || !code.startsWith('Key')) return null;
    if (code.slice(3) !== this.codigo[this.digitado]) return this.errar();
    if (++this.digitado === this.codigo.length) return this.concluir();
    return null;
  }
  html() {
    return `<div class="mg-codigo">${this.codigo.map((c, i) => `<span class="${i < this.digitado ? 'ok' : ''}">${c}</span>`).join('')}</div>`;
  }
}

// Desligar energia: repetir a sequência de disjuntores (1–4) que acende
class Energia extends Base {
  titulo = 'DESLIGAR ENERGIA';
  ajuda = 'Observe os disjuntores acenderem e repita a ordem com 1–4.';
  etapas = 2;
  constructor(r) { super(r); this.reiniciarEtapa(); }
  reiniciarEtapa() {
    if (!this.seq || this.seq.etapa !== this.etapa) this.seq = { etapa: this.etapa, l: Array.from({ length: 3 }, () => 1 + Math.floor(this.rand() * 4)) };
    this.mostrando = 0; this.relogio = -0.4; this.digitado = 0;
  }
  atualizar(dt) {
    super.atualizar(dt);
    if (this.bloqueio) return;
    if (this.mostrando < this.seq.l.length) {
      this.relogio += dt;
      if (this.relogio >= 0.45) { this.relogio = 0; this.mostrando++; }
    }
  }
  get aceso() { return this.mostrando < this.seq.l.length && this.relogio >= 0 && this.relogio < 0.32 ? this.seq.l[this.mostrando] : 0; }
  tecla(code) {
    if (this.bloqueio || this.mostrando < this.seq.l.length) return null;
    const n = { Digit1: 1, Digit2: 2, Digit3: 3, Digit4: 4 }[code];
    if (!n) return null;
    if (n !== this.seq.l[this.digitado]) return this.errar(0.7);
    if (++this.digitado === this.seq.l.length) return this.concluir();
    return null;
  }
  html() {
    const vez = this.mostrando >= this.seq.l.length;
    return `<div class="mg-disj">${[1, 2, 3, 4].map((n) => `<span class="${this.aceso === n ? 'aceso' : ''}">${n}</span>`).join('')}</div>
      <div class="mg-sub">${vez ? `sua vez: ${this.digitado}/${this.seq.l.length}` : 'observe…'}</div>`;
  }
}

// Abrir cofre: apertar Espaço quando o ponteiro passa pela marca (a marca encolhe)
class Cofre extends Base {
  titulo = 'ABRIR COFRE';
  ajuda = 'Aperte Espaço quando o ponteiro estiver na faixa verde.';
  etapas = 3;
  constructor(r) { super(r); this.pos = 0; this.dir = 1; this.reiniciarEtapa(); }
  reiniciarEtapa() { this.largura = 16 - this.etapa * 2.5; this.centro = 15 + this.rand() * 70; }
  atualizar(dt) {
    super.atualizar(dt);
    this.pos += this.dir * dt * (70 + this.etapa * 12);
    if (this.pos > 100) { this.pos = 100; this.dir = -1; }
    if (this.pos < 0) { this.pos = 0; this.dir = 1; }
  }
  tecla(code) {
    if (this.bloqueio || code !== 'Space') return null;
    return Math.abs(this.pos - this.centro) <= this.largura / 2 ? this.concluir() : this.errar(0.6);
  }
  html() {
    return `<div class="mg-barra"><div class="zona" style="left:${this.centro - this.largura / 2}%;width:${this.largura}%"></div><div class="ponteiro" style="left:${this.pos}%"></div></div>`;
  }
}

// Sobrecarregar válvulas: fechar as válvulas na sequência de setas (WASD)
class Valvulas extends Base {
  titulo = 'SOBRECARREGAR VÁLVULAS';
  ajuda = 'Gire as válvulas na ordem com W A S D.';
  etapas = 2;
  constructor(r) { super(r); this.reiniciarEtapa(); }
  reiniciarEtapa() { this.seq = Array.from({ length: 5 }, () => this.pick(Object.keys(SETAS))); this.digitado = 0; }
  tecla(code) {
    if (this.bloqueio || !SETAS[code]) return null;
    if (code !== this.seq[this.digitado]) return this.errar();
    if (++this.digitado === this.seq.length) return this.concluir();
    return null;
  }
  html() {
    return `<div class="mg-codigo">${this.seq.map((c, i) => `<span class="${i < this.digitado ? 'ok' : ''}">${SETAS[c]}</span>`).join('')}</div>`;
  }
}
