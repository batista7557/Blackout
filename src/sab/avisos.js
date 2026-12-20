// O que o jogador percebe além do que está na tela: a direção de onde veio o dano e os sons da partida.
// Só lê o estado da partida (a única exceção é consumir `a.golpes`, a fila de golpes recebidos).
// Alarmes globais só para quem o núcleo avisa (os defensores); o resto é ouvido por distância. Tiros, portas,
// escada, minas e passos seguem os ruídos do núcleo; sabotagem/reparo os bots não ouvem (só o jogador).
import * as THREE from 'three';

const DUR_DANO = 1.5;      // s que o indicador de dano fica na tela
const PASSADA = 2.3;       // m entre dois passos (a mesma do Player)
const ALCANCE_PASSO = 18;  // m
const ALCANCE_TRABALHO = 14; // m: sabotagem e reparo em andamento (não geram ruído no núcleo)
const ORELHA = 1.6;

// arco com uma ponta, desenhado no alto de um círculo em volta da mira; girar o SVG aponta a direção
const ARCO = '<svg viewBox="-170 -170 340 340"><path d="M -56 -131 A 142 142 0 0 1 -13 -141.4 L 0 -160 L 13 -141.4 A 142 142 0 0 1 56 -131 L 52 -121 A 132 132 0 0 0 -52 -121 Z"/></svg>';

export class Avisos {
  // abafado(de, ate): há parede ou porta fechada entre os dois pontos?
  constructor({ p, a, audio, player, visual, abafado }) {
    Object.assign(this, { p, a, audio, player, visual, abafado });
    this.tela = document.getElementById('fpsDirecao');
    this.danos = new Map(); // fonte -> { x, z, resta, el }
    this.passos = p.agentes.map(() => ({ x: null, z: null, andado: 0 }));
    this.ouvidos = new WeakSet(); // ruídos e pistas já tocados
    this.eventosLidos = p.eventos.length;
    this.proximo = new Map(); // som repetido -> instante (p.t) da próxima repetição
  }

  quadro(dt, travado) {
    this.#dano(travado || this.p.fim ? dt : 0); // no fim da rodada o mouse é solto, mas o arco termina de sumir
    this.#alertas();
    this.#eventos();
    if (this.p.fim) return;
    this.#ruidos();
    this.#trabalhos();
    if (!this.p.R.passos.ativo) this.#passosDosOutros(); // sem a mecânica no núcleo, mantém os passos contados pelo desenho
  }

  // ------------------------------------------------------------------ direção do dano
  #dano(dt) {
    const q = this.player.position;
    for (const g of this.a.golpes.splice(0)) {
      if (Math.hypot(g.x - q.x, g.z - q.z) < 1) continue; // em cima de você (mina no pé): não há direção, fica só o clarão
      let d = this.danos.get(g.fonte);
      if (!d) {
        const el = document.createElement('div');
        el.innerHTML = ARCO;
        this.tela.appendChild(el);
        this.danos.set(g.fonte, d = { el });
      }
      // posição no instante do golpe: o indicador não persegue quem atirou
      d.x = g.x; d.z = g.z; d.resta = DUR_DANO;
    }
    for (const [fonte, d] of this.danos) {
      d.resta -= dt;
      if (d.resta <= 0) { d.el.remove(); this.danos.delete(fonte); continue; }
      // relativo para onde se olha agora: girar o corpo gira o indicador
      const graus = -this.#angulo(d.x - q.x, d.z - q.z) * 180 / Math.PI;
      d.el.firstChild.style.transform = `rotate(${graus.toFixed(1)}deg)`;
      d.el.style.opacity = Math.min(1, d.resta / (DUR_DANO * 0.6)).toFixed(2);
    }
  }

  // ângulo da direção (dx, dz) em relação ao olhar: 0 à frente, positivo à esquerda
  #angulo(dx, dz) { return Math.atan2(-dx, -dz) - this.player.yaw; }

  limparDanos() {
    this.a.golpes.length = 0;
    for (const d of this.danos.values()) d.el.remove();
    this.danos.clear();
  }

  limpar() { this.limparDanos(); }

  // ------------------------------------------------------------------ sons com lugar
  // toca um som vindo de (x, y, z) se o jogador estiver a até `alcance` metros
  #em(x, y, z, alcance, tocar) {
    const q = this.player.position;
    const dx = x - q.x, dz = z - q.z, dist = Math.hypot(dx, y - q.y, dz);
    if (dist > alcance) return;
    const abafado = this.abafado(new THREE.Vector3(q.x, q.y + ORELHA, q.z), new THREE.Vector3(x, y + 1, z));
    const vol = Math.max(0.08, (1 - dist / alcance) ** 1.3);
    const pan = dist < 0.8 ? 0 : -Math.sin(this.#angulo(dx, dz)) * 0.9;
    this.audio.espacial({ vol, pan, abafado }, tocar);
  }

  // repete um som a cada `intervalo` s de partida enquanto a ação durar (com a partida pausada, silêncio)
  #repetir(chave, intervalo, tocar) {
    if (this.p.t < (this.proximo.get(chave) ?? 0)) return;
    this.proximo.set(chave, this.p.t + intervalo);
    tocar();
  }

  // eventos sonoros do núcleo (os mesmos que os bots ouvem). Tiros têm som próprio em humano.js
  #ruidos() {
    for (const r of this.p.ruidos) {
      if (this.ouvidos.has(r)) continue;
      this.ouvidos.add(r);
      if (r.tipo === 'escada' && r.de !== this.a.id) this.#em(r.x, r.y, r.z, r.raio, () => this.audio.escada());
      else if (r.tipo === 'explosao') this.#em(r.x, r.y, r.z, r.raio, () => this.audio.explosion(0));
      // passos dos outros: o raio vem do núcleo (em pé 14, agachado 4, correndo 22; rastejando não gera ruído)
      else if (r.tipo === 'passo' && r.de !== this.a.id) this.#em(r.x, r.y, r.z, r.raio, () => this.audio.passoDeOutro());
    }
  }

  // portas sendo forçadas, sabotagens e reparos em andamento
  #trabalhos() {
    const p = this.p;
    for (const b of p.agentes) {
      const ac = b.vivo && b.acao;
      if (!ac) continue;
      // o próprio jogador está onde está a câmera (b.x/y/z vêm dela)
      if (ac.tipo === 'abrir') {
        const tipo = p.portas[ac.porta].tranca === 'hack' ? 'hack' : 'cadeado';
        this.#repetir(`abrir${b.id}`, tipo === 'hack' ? 0.5 : 0.7, () => this.#em(b.x, b.y, b.z, p.R.ruido[tipo], () => this.audio[tipo]()));
      }
    }
    for (const s of p.spots) {
      const quem = (tipo) => p.agentes.some((b) => b.vivo && !b.alvo && b.acao?.tipo === tipo && b.acao.spot === s.id);
      if (s.estado === 'sabotando' && quem('sabotar')) this.#repetir(`sab${s.id}`, 0.6, () => this.#em(s.x, s.y, s.z, ALCANCE_TRABALHO, () => this.audio.sabotando()));
      else if (s.estado === 'sabotado' && quem('reparar')) this.#repetir(`rep${s.id}`, 0.6, () => this.#em(s.x, s.y, s.z, ALCANCE_TRABALHO, () => this.audio.reparando()));
    }
  }

  // passos dos outros: contados pela distância que o personagem desenhado andou
  #passosDosOutros() {
    this.p.agentes.forEach((b, i) => {
      const e = this.passos[i];
      if (b === this.a || !b.vivo) { e.x = null; return; }
      const pos = this.visual.posicaoBot(i);
      const d = e.x == null ? 0 : Math.hypot(pos.x - e.x, pos.z - e.z);
      e.x = pos.x; e.z = pos.z;
      if (d > 3) { e.andado = 0; return; } // reapareceu (salto)
      e.andado += d;
      if (e.andado < PASSADA) return;
      e.andado -= PASSADA;
      this.#em(pos.x, pos.y, pos.z, ALCANCE_PASSO, () => this.audio.passoDeOutro());
    });
  }

  // ------------------------------------------------------------------ avisos de time e de rodada
  // as pistas que o núcleo entrega à defesa sem depender de distância
  #alertas() {
    if (this.a.time !== 'def') return;
    for (const pista of this.p.pistas.def) {
      if (this.ouvidos.has(pista)) continue;
      this.ouvidos.add(pista);
      if (pista.motivo === 'sabotagem') this.#repetir(`alarme${pista.spot}`, 8, () => this.audio.alarme()); // sem metralhar se interromperem e voltarem
      else if (['porta sendo hackeada', 'cadeado sendo arrombado', 'laser', 'mina'].includes(pista.motivo)) this.audio.radio();
    }
  }

  // spot concluído/reparado (o placar mostra aos dois lados) e fim da rodada
  #eventos() {
    const lista = this.p.eventos;
    for (; this.eventosLidos < lista.length; this.eventosLidos++) {
      const e = lista[this.eventosLidos];
      if (e.tipo === 'sabotado') this.audio.objetivo(this.a.time === 'atk');
      else if (e.tipo === 'reparo') this.audio.objetivo(this.a.time === 'def');
      else if (e.tipo === 'fim') this.audio.fimDeRodada(this.p.fim.vencedor === this.a.time);
    }
  }
}
