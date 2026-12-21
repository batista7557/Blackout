// Núcleo da partida de sabotagem: estado e regras, sem gráficos (roda no navegador e no Node).
// Os bots só decidem para onde ir e o que fazer (bots.js); movimento, visão, ruído, combate,
// spots, armadilhas, objetos do Operador, reaparecimento e vitória ficam aqui.
import { REGRAS } from './regras.js';
import { Navegacao } from './navegacao.js';
import { iniciarBots, atualizarBots } from './bots.js';

// gerador pseudoaleatório com semente (partidas reproduzíveis)
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const OLHO = 1.6, PEITO = 1.2, CABECA = 1.6;
// pontos do corpo usados para medir cobertura: [deslocamento lateral, altura]
const CORPO = [[0, 0.5], [0, 1.0], [0, 1.5], [-1, 1.0], [1, 1.0], [-1, 1.5], [1, 1.5]];

export class Partida {
  constructor(mapa, dados, { seed = 1, regras = REGRAS, dificuldade = null } = {}) {
    this.dificuldade = dificuldade; // 'facil' | 'normal' | 'dificil': mira dos bots contra o jogador
    this.mapa = mapa;
    this.dados = dados;
    this.R = regras;
    this.seed = seed;
    this.rand = rng(seed);
    this.nav = new Navegacao(mapa);
    this.t = 0;
    this.tick = 0;
    this.fim = null;              // { vencedor, motivo, t }
    this.mortes = { atk: 0, def: 0 };
    this.eventos = [];            // { t, texto, tipo }
    this.tiros = [];              // para desenhar: { de, ate, acerto, t }
    this.ruidos = [];             // { x, y, z, raio, time, t }
    this.inimigos = { atk: new Map(), def: new Map() }; // o que cada time sabe: id -> { x, y, z, t }
    this.pistas = { atk: [], def: [] };                 // posições suspeitas: { x, y, z, t, motivo }
    this.stats = { entradas: {}, causas: {}, sabotagens: 0, reparos: 0, coberturas: 0, recuos: 0, recuosSobreviveu: 0, feridos: 0, feridosSalvos: 0, duelos: {}, detectado: {}, detCausa: {}, detSoma: {}, passosOuvidos: 0, viradas: 0, emboscadas: 0, emboscadasPor: {} };
    this.cacheExp = new Map();

    // portas trancadas (entradas da base)
    this.portas = {};
    for (const a of dados.areas) if (a.tranca) this.portas[a.id] = { id: a.id, nome: a.nome, tranca: a.tranca, aberta: false };

    this.caixas = caixasDasPortas(dados);

    // pontos de sabotagem
    this.spots = dados.spots.map((s) => {
      const no = this.nav.porSpot.get(s.id);
      const n = mapa.nos[no];
      return { ...s, no, x: n.x, y: n.y, z: n.z, estado: 'intacto', progresso: 0, reparo: 0, reparos: 0 };
    });

    // objetos do Operador (já posicionados)
    this.objetos = dados.montagens.map((m, i) => {
      const cfg = this.R.objetos[m.tipo];
      const o = {
        id: `o${i}`, ent: 'objeto', tipo: m.tipo, nome: m.nome, time: 'def', vivo: true, hp: cfg.hp,
        x: m.pos[0], y: m.pos[1], z: m.pos[2], yaw: m.yaw, arco: m.arco ?? 360, controlado: false, olho: m.tipo === 'torreta' ? 1.05 : 0,
        alvo: null, prontoEm: 0, proxTiro: 0, visiveis: [], vistoUltimo: new Map(),
      };
      if (m.tipo === 'drone') {
        o.y += cfg.altura;
        o.no = this.nav.maisProximo(m.pos[0], m.pos[1], m.pos[2]);
        o.caminho = []; o.seg = null; o.vel = cfg.vel / dados.ritmo.andar; o.voa = true;
      }
      return o;
    });

    // armadilhas: os defensores escolhem algumas das posições permitidas
    const minas = this.#sortear(dados.armadilhas.filter((a) => a.tipo === 'mina'), this.R.armadilhas.minas);
    const lasers = this.#sortear(dados.armadilhas.filter((a) => a.tipo === 'laser'), this.R.armadilhas.lasers);
    this.armadilhas = [...minas, ...lasers].map((a, i) => ({ id: `a${i}`, ...a, ativa: true }));

    // agentes
    this.agentes = [];
    for (const time of ['atk', 'def']) {
      this.R.times[time].forEach((papel, k) => {
        const P = this.R.papeis[papel];
        this.agentes.push({
          id: this.agentes.length, ent: 'agente', nome: `${time === 'atk' ? 'A' : 'D'}${k + 1}`, time, papel, k,
          hpMax: P.hp, hp: P.hp, arma: P.arma, vel: P.vel * this.R.velocidade, vivo: false, reaparecerEm: 0,
          x: 0, y: 0, z: 0, yaw: 0, no: null, seg: null, caminho: [], destino: null,
          acao: null, alvo: null, prontoEm: 0, proxTiro: 0, visiveis: [], parado: false, protegidoAte: 0,
          movendo: false, abates: 0, assistencias: 0, mortesProprias: 0, entrouPor: null,
        });
      });
    }
    this.esperas = calcularEsperas(mapa, dados, this.R.espera);
    for (const a of this.agentes) this.#reaparecer(a);
    iniciarBots(this);
    this.log('Rodada começou', 'info');
  }

  // para: time que pode ler o evento ('atk' | 'def'); null = os dois
  log(texto, tipo = 'info', para = null) { this.eventos.push({ t: this.t, texto, tipo, para }); }

  #sortear(lista, n) {
    const l = [...lista];
    for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(this.rand() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; }
    return l.slice(0, n);
  }

  get vivos() { return this.agentes.filter((a) => a.vivo); }

  // ------------------------------------------------------------------ passo
  passo() {
    if (this.fim) return;
    const dt = this.R.tick;
    this.t += dt;
    this.tick++;

    for (const a of this.agentes) if (!a.vivo && this.t >= a.reaparecerEm) this.#reaparecer(a);
    if (this.tick % 2 === 0) this.#percepcao();
    atualizarBots(this);
    for (const a of this.agentes) {
      // o jogador já foi movido pela interface antes do passo: o "de onde veio" dele é a posição do passo anterior
      const salto = a.ux == null || Math.hypot(a.x - a.ux, a.z - a.uz) > 1.5; // reapareceu
      a.px = a.humano && !salto ? a.ux : a.x; a.pz = a.humano && !salto ? a.uz : a.z;
      // velocidade desde o último passo (bots e jogador): usada para o erro contra alvo em movimento
      a.vx = a.ux == null || !a.vivo ? 0 : (a.x - a.ux) / dt; a.vz = a.uz == null || !a.vivo ? 0 : (a.z - a.uz) / dt;
      if (Math.hypot(a.vx, a.vz) > 15) { a.vx = 0; a.vz = 0; } // reapareceu (salto)
      this.#passada(a, salto);
      a.ux = a.x; a.uz = a.z;
      a.spray = Math.max(0, (a.spray ?? 0) - this.R.mira.recuperacao * dt);
    }
    // regeneração (só atacantes): um tempo sem dano e sem alvo e a vida volta até `regenAte` da máxima
    const RC = this.R.recuo;
    // ferido "salvo": chegou a regenAte da vida ou sobreviveu 15 s depois de cruzar o limite
    for (const a of this.agentes) {
      if (a.ferido && a.vivo && (a.hp >= a.hpMax * RC.regenAte || this.t - a.ferido.t >= 15)) { this.stats.feridosSalvos++; a.ferido = null; }
    }
    if (RC.ativo && RC.regen) {
      for (const a of this.agentes) {
        if (!a.vivo || a.time !== 'atk' || a.alvo || this.t - a.ultimoDano <= RC.regenAtraso) continue;
        const teto = a.hpMax * RC.regenAte;
        if (a.hp < teto) a.hp = Math.min(teto, a.hp + RC.regenTaxa * dt);
      }
    }
    for (const o of this.objetos) o.spray = Math.max(0, (o.spray ?? 0) - this.R.mira.recuperacao * dt);
    for (const a of this.agentes) {
      if (!a.vivo) continue;
      if (a.humano) { this.#acao(a, dt); continue; } // quem controla é o jogador: posição e tiros vêm de fora
      this.#combate(a, dt); this.#acao(a, dt); this.#mover(a, dt);
    }
    for (const o of this.objetos) if (o.vivo && o.controlado) { this.#combateObjeto(o); if (o.voa) this.#mover(o, dt); }
    this.#armadilhas();
    this.#spots(dt);
    this.#limpar();
    this.#vitoria();
  }

  // ------------------------------------------------------------------ reaparecer
  #reaparecer(a) {
    const lista = a.time === 'atk' ? this.nav.reapA : this.nav.reapD;
    const no = lista[Math.floor(this.rand() * lista.length)];
    const n = this.mapa.nos[no];
    Object.assign(a, {
      vivo: true, hp: a.hpMax, no, seg: null, caminho: [], destino: null, acao: null, alvo: null, visiveis: [],
      x: n.x, y: n.y, z: n.z, parado: false, protegidoAte: this.t + this.R.protecao, entrouPor: null, tarefa: null,
      livre: false, pontoFinal: null, manobra: false, olhar: null, espera: null, proxCobertura: 0, golpes: [],
      postura: 'em_pe', andado: 0, correndo: false, detectado: false, sabotou: false, ouvindo: null,
      recuando: null, emboscada: null, trilha: [], ultimoDano: -99, entrouEm: -99, querRecuar: null, ultimaSab: null, ferido: null,
      danoDe: {}, // assistências: autorId -> {dano, t}; zera a cada vida
    });
    a.yaw = Math.atan2(-n.x, -n.z); // olhando para o centro do mapa
    a.vies = {}; // preferência aleatória por entrada (cada vida escolhe um caminho um pouco diferente)
    for (const e of this.dados.entradas) a.vies[e.id] = this.rand() * 18;
  }

  // ------------------------------------------------------------------ movimento pelo grafo
  // Também serve para o drone (o.voa).
  custoPara(a) {
    const tranca = this.dados.ritmo.tranca;
    const fatorHack = this.R.papeis[a.papel]?.hack ?? 1;
    return (e) => {
      let c = e.custo;
      if (a.time === 'atk') {
        if (e.tranca && !this.portas[e.area]?.aberta) c += tranca[e.tranca] * (e.tranca === 'hack' ? fatorHack : 1);
        if (e.entrada) c += a.vies?.[e.entrada] ?? 0;
        // 2e (opcional): o atacante prefere o que faz menos barulho (escada e cadeado são ruidosos; o duto é silencioso)
        const CR = this.R.custoRuido;
        if (CR.ativo) { if (e.tipo === 'escada') c += CR.escada; if (e.tranca === 'cadeado') c += CR.cadeado; }
      }
      if (a.voa && e.tipo === 'escada') c *= 0.5;
      return c;
    };
  }

  // vai até um nó do grafo
  ir(a, destino) {
    if (destino == null) return false;
    a.pontoFinal = null;
    a.manobra = false;
    if (a.destino === destino && (a.caminho.length || a.seg)) return true;
    const origem = a.seg?.para ?? a.no;
    if (origem === destino) { a.destino = destino; a.caminho = []; return true; }
    const c = this.nav.caminho(origem, destino, this.custoPara(a));
    if (!c) return false;
    a.caminho = c;
    a.destino = destino;
    return true;
  }

  // vai até um ponto fora do grafo ({ x, y, z, no }: `no` é um nó de onde se chega em linha reta)
  irPonto(a, ponto, { manobra = false } = {}) {
    if (a.pontoFinal === ponto) return true;
    if (Math.hypot(a.x - ponto.x, a.z - ponto.z) < 0.2 && !a.seg) { a.pontoFinal = null; a.livre = true; a.no = ponto.no; return true; }
    // perto e em linha reta: vai direto (sem voltar ao grafo)
    if ((a.livre || a.seg?.livre || manobra) && Math.abs(a.y - ponto.y) < 0.3 && this.mapa.linhaLivre(a.x, a.z, ponto.x, ponto.z, ponto.y)) {
      this.#segLivre(a, ponto, ponto.no);
      a.caminho = []; a.destino = null; a.pontoFinal = null; a.manobra = manobra;
      return true;
    }
    if (!this.ir(a, ponto.no)) return false;
    a.pontoFinal = ponto;
    a.manobra = manobra;
    return true;
  }

  // Faz meia-volta: troca o trecho em andamento por um trecho reto até o nó de onde o agente veio (`a.no`)
  // e calcula o caminho a partir dele. Sem isso, `ir` parte do nó à frente (`seg.para`) e o recuo começava avançando.
  voltarAoNo(a) {
    if (a.seg) {
      const n = this.mapa.nos[a.no];
      const s = a.seg, ay = a.y - (a.voa ? this.R.objetos.drone.altura : 0);
      // herda tipo e velocidade do trecho original (no duto continua rastejando, na escada continua na escada)
      const v0 = Math.hypot(s.bx - s.ax, s.by - s.ay, s.bz - s.az) / s.dur;
      const v = v0 > 1e-6 ? v0 : this.dados.ritmo.andar * a.vel;
      const d = Math.hypot(n.x - a.x, n.y - ay, n.z - a.z);
      a.seg = { ax: a.x, ay, az: a.z, bx: n.x, by: n.y, bz: n.z, t: 0, dur: Math.max(0.05, d / v), tipo: s.tipo, para: a.no };
    }
    a.caminho = []; a.destino = null; a.pontoFinal = null; a.manobra = false;
  }

  voltar(a, destino) {
    if (destino == null) return false;
    this.voltarAoNo(a);
    return this.ir(a, destino);
  }

  parar(a) { a.caminho = []; a.destino = null; a.pontoFinal = null; a.manobra = false; }

  #comecarAbrir(a, porta) {
    const base = this.dados.ritmo.tranca[porta.tranca];
    const fator = porta.tranca === 'hack' ? (this.R.papeis[a.papel].hack ?? 1) : 1;
    a.acao = { tipo: 'abrir', porta: porta.id, resta: base * fator, total: base * fator };
    const barulho = porta.tranca === 'hack' ? 'hack' : 'cadeado';
    this.#ruido(a, this.R.ruido[barulho], barulho);
    this.pistas.def.push({ x: a.x, y: a.y, z: a.z, t: this.t, motivo: porta.tranca === 'hack' ? 'porta sendo hackeada' : 'cadeado sendo arrombado' });
    this.log(`${a.nome} começou a ${porta.tranca === 'hack' ? 'hackear' : 'arrombar'}: ${porta.nome}`, 'porta');
  }

  #segLivre(a, ponto, ancora) {
    const d = Math.hypot(ponto.x - a.x, ponto.z - a.z);
    a.seg = { ax: a.x, ay: a.y - (a.voa ? this.R.objetos.drone.altura : 0), az: a.z, bx: ponto.x, by: ponto.y, bz: ponto.z, t: 0, dur: Math.max(0.05, d / (this.dados.ritmo.andar * a.vel)), tipo: 'andar', para: null, livre: true };
    a.no = ancora;
    a.livre = false;
  }

  #mover(a, dt) {
    a.movendo = false;
    if (a.acao || (a.parado && !a.manobra && !a.recuando)) { this.#posicionar(a); return; } // recuando: anda para trás atirando
    // postura: o duto é sempre rastejando; agachado anda mais devagar (só vale com `passos.ativo`)
    if (a.seg?.tipo === 'rastejar') a.postura = 'rastejando';
    let resta = dt * (this.R.passos.ativo && a.postura === 'agachado' ? this.R.postura.agachado.vel : 1);
    const nos = this.mapa.nos;
    while (resta > 1e-6) {
      if (!a.seg) {
        // fora do grafo e com destino: volta em linha reta para o nó âncora
        if (a.livre && (a.caminho.length || a.destino != null || a.pontoFinal)) {
          const n = nos[a.no];
          a.seg = { ax: a.x, ay: n.y, az: a.z, bx: n.x, by: n.y, bz: n.z, t: 0, dur: Math.max(0.05, Math.hypot(n.x - a.x, n.z - a.z) / (this.dados.ritmo.andar * a.vel)), tipo: 'andar', para: a.no, livre: true };
          a.livre = false;
          continue;
        }
        if (!a.caminho.length) {
          // chegou ao nó de destino de um ponto livre: último trecho em linha reta
          if (a.pontoFinal && a.no === a.pontoFinal.no && !a.livre) { const p = a.pontoFinal; a.pontoFinal = null; this.#segLivre(a, p, p.no); continue; }
          break;
        }
        const prox = a.caminho[0];
        const e = this.nav.aresta(a.no, prox);
        if (!e) { a.caminho = []; break; }
        const porta = e.tranca && this.portas[e.area];
        if (porta && !porta.aberta && a.time === 'atk' && !a.voa) { this.#comecarAbrir(a, porta); break; }
        a.caminho.shift();
        const p = nos[a.no], q = nos[prox];
        a.seg = { ax: p.x, ay: p.y, az: p.z, bx: q.x, by: q.y, bz: q.z, t: 0, dur: Math.max(0.05, e.custo / a.vel), tipo: e.tipo, para: prox };
        if (e.tipo === 'escada' && !a.voa) this.#ruido(a, this.R.ruido.escada, 'escada');
      }
      const s = a.seg;
      const falta = s.dur - s.t;
      if (resta < falta) { s.t += resta; resta = 0; }
      else {
        s.t = s.dur; resta -= falta; a.seg = null;
        if (s.para != null) { a.no = s.para; this.#chegou(a); }
        else { a.livre = true; a.manobra = false; a.x = s.bx; a.z = s.bz; }
      }
      a.movendo = true;
    }
    this.#posicionar(a);
  }

  #posicionar(a) {
    const alt = a.voa ? this.R.objetos.drone.altura : 0;
    const s = a.seg;
    if (s) {
      const k = s.t / s.dur;
      a.x = s.ax + (s.bx - s.ax) * k; a.y = s.ay + (s.by - s.ay) * k + alt; a.z = s.az + (s.bz - s.az) * k;
      if (!a.alvo && (Math.abs(s.bx - s.ax) + Math.abs(s.bz - s.az) > 0.01)) a.yaw = Math.atan2(-(s.bx - s.ax), -(s.bz - s.az));
    } else if (a.livre) {
      a.y = this.mapa.nos[a.no].y + alt;
      if (!a.alvo && a.olhar != null) a.yaw = a.olhar; // em espera: olha para onde vigia
    } else if (a.no != null) {
      const n = this.mapa.nos[a.no];
      a.x = n.x; a.y = n.y + alt; a.z = n.z;
      if (!a.alvo && a.olhar != null && !a.caminho.length) a.yaw = a.olhar;
    }
  }

  #chegou(a) {
    const n = this.mapa.nos[a.no];
    // trilha: por onde o atacante passou (o recuo volta por ela); durante o recuo não anota
    if (a.time === 'atk' && !a.voa && !a.recuando && a.trilha && a.trilha[a.trilha.length - 1] !== a.no) {
      a.trilha.push(a.no);
      if (a.trilha.length > this.R.recuo.trilha) a.trilha.shift();
    }
    if (n.entrada && a.time === 'atk' && !a.voa && !a.entrouPor) {
      a.entrouPor = n.entrada;
      a.entrouEm = this.t;
      this.stats.entradas[n.entrada] = (this.stats.entradas[n.entrada] ?? 0) + 1;
    }
  }

  // ------------------------------------------------------------------ ações (abrir porta, sabotar, reparar, tablet)
  #acao(a, dt) {
    const ac = a.acao;
    if (!ac) return;
    if (a.alvo && ac.tipo !== 'tablet') return; // em combate: pausa a ação
    if (ac.tipo === 'abrir') {
      ac.resta -= dt;
      if (ac.resta <= 0) {
        const porta = this.portas[ac.porta];
        porta.aberta = true;
        a.acao = null;
        this.log(`${porta.nome} aberta por ${a.nome}`, 'porta', 'atk');
      }
    } else if (ac.tipo === 'reparar') {
      const s = this.spots.find((x) => x.id === ac.spot);
      if (s.estado !== 'sabotado') { a.acao = null; return; }
      s.reparo += dt / this.R.reparo;
      if (s.reparo >= 1) {
        s.estado = 'intacto'; s.progresso = 0; s.reparo = 0; s.reparos++;
        this.stats.reparos++;
        a.acao = null;
        this.log(`${a.nome} reparou: ${s.nome}`, 'reparo');
      }
    }
    // 'sabotar' é contado em #spots (vários atacantes somam); 'tablet' é controlado pelos bots
  }

  // ------------------------------------------------------------------ passos
  // postura efetiva: no duto (trecho 'rastejar') é sempre rastejando; o humano não tem trecho, então vale a área
  posturaDe(a) {
    if (a.seg?.tipo === 'rastejar') return 'rastejando';
    if (a.humano && this.mapa.areaEm(a.x, a.z, a.y)?.id === 'duto') return 'rastejando';
    return a.postura === 'agachado' ? 'agachado' : 'em_pe';
  }

  raioPasso(a) {
    const r = this.R.passos.raio, po = this.posturaDe(a);
    return po === 'rastejando' ? r.rastejando : po === 'agachado' ? r.agachado : a.correndo ? r.correndo : r.em_pe;
  }

  // a cada `passada` metros andados (no plano; saltos de reaparecimento não contam) o agente faz um ruído 'passo'
  #passada(a, salto) {
    const PS = this.R.passos;
    if (!PS.ativo || !a.vivo || salto) { a.andado = 0; return; }
    a.andado += Math.hypot(a.x - a.ux, a.z - a.uz);
    if (a.andado < PS.passada) return;
    a.andado = Math.min(a.andado - PS.passada, PS.passada);
    this.#ruido(a, this.raioPasso(a), 'passo');
  }

  // atacante que a defesa ficou sabendo (visto ou ouvido) antes de chegar ao spot: conta por entrada (stats.detectado)
  // `causa` da PRIMEIRA detecção ('visão', 'câmera', 'passos', 'dano', 'laser'); também soma a distância ao spot mais
  // próximo e os segundos desde que entrou na base, por entrada (para dizer onde e quando a entrada é denunciada)
  #detectar(b, causa) {
    if (b.detectado || b.sabotou || !b.entrouPor) return;
    b.detectado = true;
    const e = b.entrouPor, S = this.stats;
    S.detectado[e] = (S.detectado[e] ?? 0) + 1;
    const c = (S.detCausa[e] ??= {});
    c[causa] = (c[causa] ?? 0) + 1;
    const dSpot = Math.min(...this.spots.map((s) => Math.hypot(s.x - b.x, s.z - b.z)));
    const m = (S.detSoma[e] ??= { dist: 0, seg: 0 });
    m.dist += dSpot; m.seg += this.t - b.entrouEm;
  }

  // ------------------------------------------------------------------ percepção
  // linha de visão (e de tiro): a do mapa, mais as portas que ainda estão fechadas
  #visao(ax, ay, az, bx, by, bz) {
    return this.mapa.visao(ax, ay, az, bx, by, bz)
      && !this.caixas.some((c) => !this.portas[c.id].aberta && portaBarra(c, ax, ay, az, bx, by, bz));
  }

  // o peito de `ent` está dentro do vão da porta `id`? (só o defensor entra numa porta fechada)
  naPorta(id, ent) { return dentroDaCaixa(this.caixas.find((c) => c.id === id), ent.x, ent.y + PEITO, ent.z); }

  #ve(obs, alvo, yaw, fov, alcance, olho = OLHO) {
    const dx = alvo.x - obs.x, dz = alvo.z - obs.z;
    const ay = alvo.y + (alvo.ent === 'agente' ? PEITO : alvo.olho);
    const oy = obs.y + (obs.ent === 'agente' ? olho : obs.olho);
    const d = Math.hypot(dx, ay - oy, dz);
    if (d > alcance) return false;
    if (d > this.R.visao.perto) {
      const ang = Math.atan2(-dx, -dz) - yaw;
      const diff = Math.abs(Math.atan2(Math.sin(ang), Math.cos(ang)));
      if (diff > (fov * Math.PI) / 360) return false;
    }
    if (this.#visao(obs.x, oy, obs.z, alvo.x, ay, alvo.z)) return true;
    // atrás de uma mureta o peito some, mas a cabeça aparece
    return alvo.ent === 'agente' && this.#visao(obs.x, oy, obs.z, alvo.x, alvo.y + CABECA, alvo.z);
  }

  // quanto do corpo de quem está em (x, y, z) aparece para um olho em `de` (0 = coberto, 1 = exposto)
  exposicaoEm(x, y, z, de) {
    const dx = x - de.x, dz = z - de.z, L = Math.hypot(dx, dz) || 1;
    const px = -dz / L * 0.28, pz = dx / L * 0.28; // perpendicular à linha de tiro
    let vistos = 0;
    for (const [lat, h] of CORPO) {
      if (this.#visao(de.x, de.y, de.z, x + px * lat, y + h, z + pz * lat)) vistos++;
    }
    return vistos / CORPO.length;
  }

  #exposicao(alvo, atirador) {
    const chave = atirador.id + ':' + alvo.id;
    const c = this.cacheExp.get(chave);
    if (c && c.t === this.tick >> 1) return c.v;
    const oy = atirador.y + (atirador.ent === 'agente' ? OLHO : atirador.olho);
    const v = this.exposicaoEm(alvo.x, alvo.y, alvo.z, { x: atirador.x, y: oy, z: atirador.z });
    this.cacheExp.set(chave, { t: this.tick >> 1, v });
    return v;
  }

  #percepcao() {
    const V = this.R.visao;
    const vivos = this.vivos;
    for (const a of vivos) {
      a.visiveis = [];
      if (a.acao?.tipo === 'tablet') continue; // olhando o tablet: não vê o mundo
      for (const b of vivos) {
        if (b.time === a.time) continue;
        if (this.#ve(a, b, a.yaw, V.fov, V.alcance)) a.visiveis.push(b);
      }
      if (a.time === 'atk') for (const o of this.objetos) if (o.vivo && this.#ve(a, o, a.yaw, V.fov, o.tipo === 'camera' ? 18 : V.alcance)) a.visiveis.push(o);
      for (const b of a.visiveis) if (b.ent === 'agente') this.#saber(a.time, b);
    }
    // câmeras marcam atacantes para o time todo; torreta/drone controlados também enxergam
    for (const o of this.objetos) {
      if (!o.vivo) continue;
      o.visiveis = [];
      if (o.tipo === 'drone' && !o.controlado) continue;
      const cfg = this.R.objetos.camera;
      const yaw = (o.yaw * Math.PI) / 180;
      const fov = o.tipo === 'camera' ? cfg.fov : o.tipo === 'torreta' ? o.arco : 360;
      const alcance = o.tipo === 'camera' ? cfg.alcance : this.R.armas[o.tipo].alcance;
      if (o.tipo === 'torreta' && !o.controlado) continue;
      for (const b of vivos) {
        if (b.time !== 'atk') continue;
        if (this.#ve(o, b, o.tipo === 'drone' ? Math.atan2(-(b.x - o.x), -(b.z - o.z)) : yaw, fov, alcance)) {
          o.visiveis.push(b);
          this.#saber('def', b, o.tipo === 'camera' ? 'câmera' : 'visão');
          if (o.tipo === 'camera' && (this.t - (o.vistoUltimo.get(b.id) ?? -99)) > 8) this.log(`${o.nome} avistou ${b.nome}`, 'camera', 'def');
          o.vistoUltimo.set(b.id, this.t);
        }
      }
    }
    // ruídos: o time inimigo ouve dentro do raio. Passos: atrás de parede o raio cai (paredeFator), e a pista
    // 'passos' é uma só por emissor (a nova substitui a anterior): segue quem anda sem inundar a lista.
    for (const r of this.ruidos) {
      if (r.ouvido) continue;
      r.ouvido = true;
      const outro = r.time === 'atk' ? 'def' : 'atk';
      const passo = r.tipo === 'passo';
      const fator = this.R.passos.paredeFator;
      const ouviu = vivos.some((b) => {
        if (b.time !== outro) return false;
        const d = Math.hypot(b.x - r.x, b.y - r.y, b.z - r.z);
        if (d > r.raio) return false;
        return !passo || d <= r.raio * fator || this.#visao(r.x, r.y + PEITO, r.z, b.x, b.y + OLHO, b.z);
      });
      if (!ouviu) continue;
      if (!passo) { this.pistas[outro].push({ x: r.x, y: r.y, z: r.z, t: this.t, motivo: 'ruído' }); continue; }
      const lista = this.pistas[outro], pista = { x: r.x, y: r.y, z: r.z, t: this.t, motivo: 'passos', de: r.de };
      const i = lista.findIndex((q) => q.motivo === 'passos' && q.de === r.de);
      if (i >= 0) lista[i] = pista; else lista.push(pista);
      this.stats.passosOuvidos++;
      if (r.time === 'atk') this.#detectar(this.agentes[r.de], 'passos');
    }
  }

  #saber(time, b, causa = 'visão') {
    this.inimigos[time].set(b.id, { x: b.x, y: b.y, z: b.z, t: this.t });
    if (time === 'def' && b.time === 'atk') this.#detectar(b, causa);
  }

  // `tipo` e `de` não mudam nada nas regras: servem para a interface escolher o som que o jogador ouve
  #ruido(a, raio, tipo = 'tiro') { if (raio > 0) this.ruidos.push({ x: a.x, y: a.y, z: a.z, raio, time: a.time, t: this.t, tipo, de: a.id }); }

  // ------------------------------------------------------------------ combate
  // habilidade do atirador contra este alvo: o nível escolhido vale só contra o jogador
  #hab(alvo) {
    const H = this.R.habilidade;
    return alvo?.humano && this.dificuldade ? H[this.dificuldade] : H.base;
  }

  #combate(a, dt) {
    if (a.acao?.tipo === 'tablet') { a.alvo = null; a.parado = true; return; }
    // pessoas primeiro; objetos (câmeras, torreta, drone) só quando não há ninguém à vista
    let alvo = null, md = Infinity, pessoa = false;
    for (const b of a.visiveis) {
      if (!b.vivo) continue;
      const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      const ehPessoa = b.ent === 'agente';
      if ((ehPessoa && !pessoa) || (ehPessoa === pessoa && d < md)) { md = d; alvo = b; pessoa = ehPessoa; }
    }
    const H = this.#hab(alvo);
    if (alvo !== a.alvo) {
      a.alvo = alvo;
      if (alvo) {
        let r = H.reacao[0] + this.rand() * (H.reacao[1] - H.reacao[0]);
        const ang = Math.atan2(-(alvo.x - a.x), -(alvo.z - a.z)) - a.yaw;
        if (Math.abs(Math.atan2(Math.sin(ang), Math.cos(ang))) < this.R.mira.angulo * Math.PI / 180) r *= this.R.mira.reacao; // já mirando ali
        a.prontoEm = this.t + r;
        a.miraDesde = this.t; // a mira começa a assentar agora
      }
    }
    a.parado = !!alvo;
    if (!alvo) return;
    // virar leva tempo: gira no máximo `giro` °/s em direção ao alvo
    const desejado = Math.atan2(-(alvo.x - a.x), -(alvo.z - a.z));
    let diff = Math.atan2(Math.sin(desejado - a.yaw), Math.cos(desejado - a.yaw));
    const passo = (H.giro * Math.PI / 180) * dt;
    a.yaw += Math.max(-passo, Math.min(passo, diff));
    diff = Math.atan2(Math.sin(desejado - a.yaw), Math.cos(desejado - a.yaw));
    if (Math.abs(diff) > this.R.mira.tolerancia * Math.PI / 180) return; // ainda virando
    // rajada: solta o gatilho quando o recuo passa do limite para essa distância, volta quando assenta
    const limite = this.R.mira.rajada.find(([d]) => md <= d)[1];
    if (a.spray >= limite) a.soltou = true;
    if (a.soltou && a.spray > 0.04) return;
    a.soltou = false;
    this.#atirar(a, alvo, this.R.armas[a.arma], md, H);
  }

  #combateObjeto(o) {
    // torreta e drone controlados pelo Operador
    let alvo = null, md = Infinity;
    for (const b of o.visiveis) {
      if (!b.vivo) continue;
      const d = Math.hypot(b.x - o.x, b.y - o.y, b.z - o.z);
      if (d < md) { md = d; alvo = b; }
    }
    if (alvo !== o.alvo) { o.alvo = alvo; if (alvo) o.prontoEm = this.t + 0.4; }
    o.parado = !!alvo;
    if (alvo) this.#atirar(o, alvo, this.R.armas[o.tipo], md, null);
  }

  // H: habilidade do atirador (null para torreta/drone, que não assentam mira)
  #atirar(a, alvo, arma, dist, H) {
    if (this.t < a.prontoEm || this.t < a.proxTiro || dist > arma.alcance) return;
    a.proxTiro = this.t + arma.cadencia * (0.9 + this.rand() * 0.2);
    const M = this.R.mira;
    let p = arma.precisao * Math.max(0.05, 1 - arma.queda * dist);
    if (H) {
      // mira assentando: de `inicio` até 1 ao longo de `assentar` segundos com o alvo à vista
      const k = Math.min(1, (this.t - a.miraDesde) / H.assentar);
      const inicio = Math.max(H.inicio, arma.inicioMin ?? 0);
      p *= H.precisao * (inicio + (1 - inicio) * k);
    }
    // alvo em movimento: o que pesa é a velocidade angular (cruzar a frente de perto é o mais difícil)
    const dx = alvo.x - a.x, dz = alvo.z - a.z, d = Math.hypot(dx, dz) || 1;
    const vx = alvo.vx ?? 0, vz = alvo.vz ?? 0;
    const lateral = Math.abs(vx * (-dz / d) + vz * (dx / d)), radial = Math.abs(vx * (dx / d) + vz * (dz / d));
    p /= 1 + M.angular * (lateral / Math.max(d, 1.5));
    if (radial > 1) p *= M.radial;
    if (a.movendo) p *= M.andando;                         // atirando enquanto anda
    if (this.t < (a.sustoAte ?? 0)) p *= M.susto.fator;    // acabou de tomar tiro
    const chaveArma = a.ent === 'objeto' ? a.tipo : a.arma;
    p *= Math.max(0.3, 1 - (a.spray ?? 0) * 1.2);           // recuo acumulado
    a.spray = (a.spray ?? 0) + (M.recuo[chaveArma] ?? 0);
    if (alvo.ent === 'agente') p *= this.#exposicao(alvo, a); // parte do corpo coberta
    const acerto = this.rand() < Math.max(0.02, Math.min(0.95, p));
    const oy = a.y + (a.ent === 'agente' ? OLHO - 0.2 : a.olho);
    const ay = alvo.y + (alvo.ent === 'agente' ? PEITO : alvo.olho);
    this.tiros.push({ de: [a.x, oy, a.z], ate: [alvo.x + (acerto ? 0 : (this.rand() - 0.5) * 1.5), ay + (acerto ? 0 : (this.rand() - 0.5)), alvo.z], acerto, t: this.t, time: a.time });
    if (a.ent === 'agente') this.#ruido(a, this.R.ruido.tiro);
    if (!acerto) return;
    const dano = a.arma === 'escopeta' ? arma.dano * (1 - 0.6 * dist / arma.alcance) : arma.dano;
    this.dano(alvo, dano, a, a.ent === 'objeto' ? a.tipo : a.arma);
  }

  // origem: de onde veio o golpe (armadilhas não têm autor, mas têm lugar)
  dano(alvo, d, autor, causa, origem = autor) {
    if (!alvo.vivo) return;
    if (alvo.ent === 'agente' && this.t < alvo.protegidoAte) return;
    const estAlvo = this.estadoDe(alvo); // antes de cancelar a ação abaixo (senão nunca aparece *>sabotando)
    const hpAntes = alvo.hp;
    alvo.hp -= d;
    alvo.ultimoDano = this.t;
    // assistências (placar): só dano de agente inimigo ao agente (objeto, armadilha e fogo amigo não contam)
    if (alvo.ent === 'agente' && autor?.ent === 'agente' && autor.time !== alvo.time && autor !== alvo) {
      const r = alvo.danoDe[autor.id];
      if (r && this.t - r.t <= this.R.placar.janelaAssist) { r.dano += d; r.t = this.t; } else alvo.danoDe[autor.id] = { dano: d, t: this.t };
    }
    // só para o indicador de direção do jogador: a interface consome a lista a cada quadro
    if (alvo.humano && origem) alvo.golpes.push({ x: origem.x, y: origem.y, z: origem.z, fonte: origem.id, causa, t: this.t });
    if (alvo.ent === 'agente') {
      alvo.sustoAte = this.t + this.R.mira.susto.dur;
      // o atacado percebe de onde veio
      if (autor) { if (autor.ent === 'agente') this.#saber(alvo.time, autor, 'dano'); else this.pistas[alvo.time].push({ x: autor.x, y: autor.y, z: autor.z, t: this.t, motivo: causa }); }
      if (alvo.acao?.tipo === 'tablet') this.sairTablet(alvo, this.R.tabletSaida);
      if (alvo.acao?.tipo === 'sabotar') alvo.ultimaSab = { spot: alvo.acao.spot, t: this.t }; // a regra "terminar a sabotagem" lembra
      if (alvo.acao?.tipo === 'sabotar' || alvo.acao?.tipo === 'reparar') alvo.acao = null;
      // gatilho do recuo: cruzou o limite de vida neste golpe (evento único; os bots reagem em atualizarBots)
      // (o ferido é contado também com recuo.ativo=false, para comparar a fração de salvos no A/B)
      const lim = alvo.hpMax * this.R.recuo.vida;
      if (alvo.time === 'atk' && hpAntes >= lim && alvo.hp < lim && alvo.hp > 0 && !alvo.ferido) {
        alvo.ferido = { t: this.t };
        this.stats.feridos++;
      }
      if (alvo.time === 'atk' && this.R.recuo.ativo && hpAntes >= lim && alvo.hp < lim && alvo.hp > 0 && !alvo.recuando) {
        alvo.querRecuar = { t: this.t, de: origem ? { x: origem.x, y: origem.y, z: origem.z, agente: origem.ent === 'agente' } : null };
      }
    }
    if (alvo.hp > 0) return;
    alvo.vivo = false;
    if (alvo.ent === 'objeto') {
      this.log(`${alvo.nome} destruída por ${autor?.nome ?? '?'}`, 'objeto');
      if (alvo.controlado) { const op = this.agentes.find((x) => x.acao?.obj === alvo); if (op) this.sairTablet(op, 0); }
      return;
    }
    alvo.mortesProprias++;
    const danoDe = alvo.danoDe; alvo.danoDe = {}; // vida acabada: o registro não vale mais
    alvo.reaparecerEm = this.t + this.R.reaparecer[alvo.time];
    this.mortes[alvo.time]++;
    if (autor?.ent === 'agente') {
      if (autor.time !== alvo.time) {
        for (const [id, r] of Object.entries(danoDe)) { // assistências: 1 por agente, nunca o autor do abate
          const x = this.agentes.find((y) => y.id === +id);
          if (x && x !== autor && x.time === autor.time && this.t - r.t <= this.R.placar.janelaAssist && r.dano >= this.R.placar.minAssist) x.assistencias++;
        }
      }
      if (autor.time !== alvo.time) autor.abates++; // placar (Tab): só inimigo conta (proteção defensiva: fogo amigo nem chega aqui); objeto (torreta/drone), armadilha e dano sem autor não pontuam
      const k = `${this.estadoDe(autor)}>${estAlvo}`; // mecanismo: quem estava fazendo o quê
      this.stats.duelos[k] = (this.stats.duelos[k] ?? 0) + 1;
    }
    this.stats.causas[causa] = (this.stats.causas[causa] ?? 0) + 1;
    this.inimigos[alvo.time === 'atk' ? 'def' : 'atk'].delete(alvo.id);
    this.log(`${autor?.nome ?? causa} → ${alvo.nome} (${causa})`, alvo.time === 'atk' ? 'morteAtk' : 'morteDef');
  }

  // o que o agente estava fazendo (para a tabela de duelos: quem vence o quê)
  estadoDe(a) {
    if (a.ent !== 'agente') return 'objeto';
    if (a.recuando) return 'recuando';
    if (a.acao?.tipo === 'sabotar') return 'sabotando';
    if (a.acao?.tipo === 'reparar') return 'reparando';
    if (a.espera) return a.espera.tipo === 'corredor' ? 'espera-corredor' : 'espera';
    if (a.time === 'atk' && this.t - a.entrouEm < 10) return 'entrando';
    return 'andando';
  }

  // ------------------------------------------------------------------ cobertura
  // Procura, perto de `a`, um ponto onde ele fique coberto das ameaças ({ x, y, z } dos olhos inimigos).
  //   modo 'combater': continua vendo a ameaça principal, mas com o corpo protegido
  //   modo 'esconder': nenhuma ameaça o vê
  // Devolve { x, y, z, no, exp } ou null.
  buscarCobertura(a, ameacas, modo) {
    if (!ameacas.length || a.voa) return null;
    const C = this.R.cobertura, m = this.mapa, y = a.y;
    if (a.seg && Math.abs(a.seg.ay - a.seg.by) > 0.05) return null; // em rampa/escada: não procura
    const principal = ameacas[0];
    const expDe = (x, z) => Math.max(...ameacas.map((t) => this.exposicaoEm(x, y, z, t)));
    const atual = expDe(a.x, a.z);
    const cands = [];
    for (const r of [1.2, 2.4, 3.6, 5, C.raio]) {
      for (let k = 0; k < 12; k++) {
        const ang = (k / 12) * Math.PI * 2 + r;
        const x = a.x + Math.cos(ang) * r, z = a.z + Math.sin(ang) * r;
        if (!m.andavel(x, y, z)) continue;
        const exp = expDe(x, z);
        if (modo === 'esconder' ? exp > 0 : exp > 0.6) continue;
        if (modo === 'combater' && !this.#visao(x, y + OLHO, z, principal.x, principal.y - 0.4, principal.z)) continue;
        cands.push({ x, y, z, exp, nota: exp * 3 + r * 0.15 });
      }
    }
    cands.sort((u, v) => u.nota - v.nota);
    for (const c of cands.slice(0, 6)) {
      if (modo === 'combater' && atual - c.exp < C.ganhoMin) break;
      if (!m.linhaLivre(a.x, a.z, c.x, c.z, y)) continue;
      const no = this.ancora(c.x, c.y, c.z);
      if (no == null) continue;
      return { ...c, no };
    }
    return null;
  }

  // nó do grafo alcançável em linha reta a partir de um ponto
  ancora(x, y, z) {
    const perto = this.nav.nos.filter((n) => Math.abs(n.y - y) < 0.3 && Math.hypot(n.x - x, n.z - z) < 14)
      .sort((u, v) => Math.hypot(u.x - x, u.z - z) - Math.hypot(v.x - x, v.z - z));
    for (const n of perto.slice(0, 5)) if (this.mapa.linhaLivre(x, z, n.x, n.z, y)) return n.id;
    return null;
  }

  // está parado exatamente num nó (não num ponto livre nem andando)?
  noNo(a, no) { return a.no === no && !a.seg && !a.livre; }

  // ------------------------------------------------------------------ Operador
  entrarTablet(op, obj) {
    op.acao = { tipo: 'tablet', obj };
    obj.controlado = true;
    op.parado = true;
    this.parar(op);
    this.log(`${op.nome} assumiu: ${obj.nome}`, 'objeto', 'def');
  }

  sairTablet(op, bloqueio) {
    const obj = op.acao?.obj;
    if (obj) { obj.controlado = false; obj.alvo = null; obj.visiveis = []; if (obj.voa) { obj.caminho = []; obj.destino = null; } }
    op.acao = null;
    op.parado = false;
    op.tabletBloqueadoAte = this.t + bloqueio;
  }

  // ------------------------------------------------------------------ armadilhas
  #armadilhas() {
    const A = this.R.armadilhas;
    for (const tr of this.armadilhas) {
      if (!tr.ativa) continue;
      for (const a of this.agentes) {
        if (!a.vivo || a.time !== 'atk') continue;
        if (tr.tipo === 'mina') {
          const [x, y, z] = tr.pos;
          if (Math.hypot(a.x - x, a.z - z) < A.mina.raio && Math.abs(a.y - y) < 1) {
            tr.ativa = false;
            this.ruidos.push({ x, y, z, raio: this.R.ruido.explosao, time: 'def', t: this.t, tipo: 'explosao' });
            this.pistas.def.push({ x, y, z, t: this.t, motivo: 'mina' });
            this.log(`Mina explodiu em ${a.nome}`, 'armadilha');
            this.dano(a, A.mina.dano, null, 'mina', { id: tr.id, x, y, z });
            break;
          }
        } else if (Math.abs(a.y - tr.de[1]) < 1.2 && (distSegmento(a, tr.de, tr.ate) < 0.3 || cruza(a.px, a.pz, a.x, a.z, tr.de[0], tr.de[2], tr.ate[0], tr.ate[2]))) {
          tr.ativa = false;
          this.pistas.def.push({ x: a.x, y: a.y, z: a.z, t: this.t, motivo: 'laser' });
          this.#saber('def', a, 'laser');
          this.log(`${a.nome} disparou um laser`, 'armadilha');
          this.dano(a, A.laser.dano, null, 'laser', { id: tr.id, x: tr.de[0], y: tr.de[1], z: tr.de[2] }); // lado do emissor
          break;
        }
      }
    }
  }

  // ------------------------------------------------------------------ spots
  #spots(dt) {
    for (const s of this.spots) {
      if (s.estado === 'sabotado') continue;
      const quem = this.agentes.filter((a) => a.vivo && a.acao?.tipo === 'sabotar' && a.acao.spot === s.id && !a.alvo);
      if (!quem.length) { if (s.estado === 'sabotando') s.estado = 'intacto'; continue; }
      this.#comecouSabotagem(s);
      for (const a of quem) a.sabotou = true;
      // bots avançam pelo tempo; o humano avança resolvendo o minigame (contribuir)
      const n = quem.filter((a) => !a.acao.manual).length;
      if (!n) continue;
      s.progresso += (dt / this.R.minigame[s.id]) * (quem.length >= 2 ? this.R.bonusEquipe : 1) * (n / quem.length);
      if (s.progresso >= 1) this.#concluirSabotagem(s);
    }
  }

  #comecouSabotagem(s) {
    if (s.estado !== 'intacto') return;
    s.estado = 'sabotando';
    this.pistas.def.push({ x: s.x, y: s.y, z: s.z, t: this.t, motivo: 'sabotagem', spot: s.id });
    if (s.progresso === 0) this.log(`ALERTA: sabotagem começou em ${s.nome}`, 'alerta');
  }

  #concluirSabotagem(s) {
    s.progresso = 1;
    s.estado = 'sabotado';
    this.stats.sabotagens++;
    for (const a of this.agentes) if (a.acao?.tipo === 'sabotar' && a.acao.spot === s.id) a.acao = null;
    this.log(`SABOTADO: ${s.nome}`, 'sabotado');
  }

  // ------------------------------------------------------------------ jogador humano
  // O jogador controla um agente: a interface escreve posição e direção a cada quadro, atira por raio
  // e pede ações. As regras (tempo de tranca, alerta, ruído, dano, reaparecimento) continuam aqui.
  tornarHumano(a) {
    a.humano = true;
    a.golpes = [];
    this.parar(a);
    a.acao = null; a.alvo = null; a.parado = false; a.livre = false; a.seg = null;
  }

  // extra (opcional): { postura: 'em_pe' | 'agachado', correndo } — vira o raio do ruído dos passos
  moverHumano(a, x, y, z, yaw, movendo, { postura = 'em_pe', correndo = false } = {}) {
    if (!a.vivo) return;
    a.x = x; a.y = y; a.z = z; a.yaw = yaw; a.movendo = movendo;
    a.postura = postura; a.correndo = correndo;
    if (this.t - (a.noEm ?? -9) > 0.5) { a.no = this.nav.maisProximo(x, y, z); a.noEm = this.t; }
  }

  // tiro do jogador que acertou `alvo` (agente ou objeto); o tiro sempre faz barulho
  tiroHumano(a, alvo, dano, causa) {
    this.#ruido(a, this.R.ruido.tiro);
    if (alvo && alvo.time !== a.time) this.dano(alvo, dano, a, causa);
  }

  ruidoHumano(a, raio = this.R.ruido.tiro) { this.#ruido(a, raio); }

  // pede uma ação; devolve true se começou. { tipo: 'abrir', porta } | { tipo: 'sabotar', spot } | { tipo: 'reparar', spot }
  iniciarAcao(a, pedido) {
    if (!a.vivo || a.acao) return false;
    if (pedido.tipo === 'abrir') {
      const porta = this.portas[pedido.porta];
      if (!porta || porta.aberta || a.time !== 'atk') return false;
      this.#comecarAbrir(a, porta);
      return true;
    }
    const s = this.spots.find((x) => x.id === pedido.spot);
    if (!s || Math.hypot(a.x - s.x, a.z - s.z) > 2.2 || Math.abs(a.y - s.y) > 1) return false;
    if (pedido.tipo === 'sabotar' && a.time === 'atk' && s.estado !== 'sabotado') {
      a.acao = { tipo: 'sabotar', spot: s.id, manual: true };
      return true;
    }
    if (pedido.tipo === 'reparar' && a.time === 'def' && s.estado === 'sabotado' && s.reparos < this.R.reparosPorSpot) {
      a.acao = { tipo: 'reparar', spot: s.id };
      return true;
    }
    return false;
  }

  cancelarAcao(a) { a.acao = null; }

  // o jogador resolveu uma etapa do minigame: avança a sabotagem
  contribuir(a, spotId, fracao) {
    const s = this.spots.find((x) => x.id === spotId);
    if (!s || s.estado === 'sabotado' || a.acao?.tipo !== 'sabotar' || a.acao.spot !== spotId) return;
    this.#comecouSabotagem(s);
    const outros = this.agentes.some((o) => o !== a && o.vivo && o.acao?.tipo === 'sabotar' && o.acao.spot === spotId);
    s.progresso = Math.min(1, s.progresso + fracao * (outros ? this.R.bonusEquipe / 2 + 0.5 : 1));
    if (s.progresso >= 1) this.#concluirSabotagem(s);
  }

  // ------------------------------------------------------------------ limpeza e vitória
  #limpar() {
    const m = this.R.memoria;
    for (const time of ['atk', 'def']) {
      for (const [id, v] of this.inimigos[time]) if (this.t - v.t > m) this.inimigos[time].delete(id);
      this.pistas[time] = this.pistas[time].filter((p) => this.t - p.t <= m);
    }
    this.ruidos = this.ruidos.filter((r) => this.t - r.t < 1);
    if (this.tick % 2 === 0) this.cacheExp.clear();
    this.tiros = this.tiros.filter((s) => this.t - s.t < 0.15);
  }

  #vitoria() {
    if (this.spots.every((s) => s.estado === 'sabotado')) this.#terminar('atk', 'todos os spots sabotados');
    else if (this.mortes.atk >= this.R.nMortes) this.#terminar('def', `${this.R.nMortes} atacantes eliminados`);
    else if (this.t >= this.R.duracao) this.#terminar('def', 'tempo esgotado');
  }

  #terminar(vencedor, motivo) {
    this.fim = { vencedor, motivo, t: this.t };
    this.log(`FIM: ${vencedor === 'atk' ? 'ATACANTES' : 'DEFENSORES'} vencem (${motivo})`, 'fim');
  }

  // para cada spot, quantos ainda faltam
  get faltam() { return this.spots.filter((s) => s.estado !== 'sabotado').length; }
}

// os segmentos PQ e AB se cruzam (no plano xz)?
function cruza(px, pz, qx, qz, ax, az, bx, bz) {
  const o = (x1, z1, x2, z2, x3, z3) => Math.sign((x2 - x1) * (z3 - z1) - (z2 - z1) * (x3 - x1));
  return o(px, pz, qx, qz, ax, az) !== o(px, pz, qx, qz, bx, bz) && o(ax, az, bx, bz, px, pz) !== o(ax, az, bx, bz, qx, qz);
}

function distSegmento(p, a, b) {
  const abx = b[0] - a[0], abz = b[2] - a[2];
  const t = Math.max(0, Math.min(1, ((p.x - a[0]) * abx + (p.z - a[2]) * abz) / (abx * abx + abz * abz || 1)));
  return Math.hypot(p.x - (a[0] + abx * t), p.z - (a[2] + abz * t));
}

// volume de cada porta trancada (do piso à verga)
function caixasDasPortas(dados) {
  return dados.areas.filter((a) => a.tranca).map((a) => ({
    id: a.id, x0: a.x0, x1: a.x1, z0: a.z0, z1: a.z1, y0: a.piso, y1: typeof a.teto === 'number' ? a.teto : a.piso + 3,
  }));
}

function dentroDaCaixa(c, x, y, z) {
  return x > c.x0 && x < c.x1 && y > c.y0 && y < c.y1 && z > c.z0 && z < c.z1;
}

// a porta fechada corta o segmento? (método das fatias). Quem está dentro do vão vê e é visto: vale para os dois lados
function portaBarra(c, ax, ay, az, bx, by, bz) {
  if (dentroDaCaixa(c, ax, ay, az) || dentroDaCaixa(c, bx, by, bz)) return false;
  let t0 = 0, t1 = 1;
  for (const [o, d, min, max] of [[ax, bx - ax, c.x0, c.x1], [ay, by - ay, c.y0, c.y1], [az, bz - az, c.z0, c.z1]]) {
    if (d === 0) { if (o <= min || o >= max) return false; continue; }
    const u = (min - o) / d, v = (max - o) / d;
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
  }
  return t1 - t0 > 1e-6; // só encostar na face não conta
}

// Posições de espera. Salas (como sempre) e, com R.espera.corredores, também corredores compridos (cap. 15).
// Pontos encostados (parede ou móvel), fora da frente das portas, de onde se vigia o máximo possível dentro de
// um leque de ~100°. { [areaId]: [{ tipo: 'sala'|'corredor', x, y, z, no, olhar, vigia: [ids], spot, nota }] }
// O resultado só depende do mapa e destes parâmetros: fica em cache (as esperas são só lidas, nunca mudadas).
const cacheEsperas = new WeakMap();
const LEQUE = (100 * Math.PI) / 180;
function calcularEsperas(mapa, dados, E = REGRAS.espera) {
  const chave = JSON.stringify([E.corredores, E.corredorMin, E.porCorredor, E.porAnel, E.folgaPortaSala, E.folgaPortaCorredor, E.separacao, E.dIdeal]);
  let porChave = cacheEsperas.get(mapa);
  if (!porChave) cacheEsperas.set(mapa, (porChave = new Map()));
  if (porChave.has(chave)) return porChave.get(chave);
  const res = {};
  const nos = mapa.nos;
  const caixas = caixasDasPortas(dados);
  const ehCorredor = new Map(dados.areas.map((a) => [a.id, a.tipo === 'corredor']));
  for (const area of dados.areas) {
    if (typeof area.piso !== 'number') continue;
    const portas = nos.filter((n) => n.tipo === 'portal' && n.areas.includes(area.id));
    let lista;
    if (area.tipo === 'sala') {
      const spot = nos.find((n) => n.tipo === 'spot' && n.areas.includes(area.id));
      lista = esperasDaArea(mapa, area, caixas, {
        tipo: 'sala', portas, alvos: [...portas, ...(spot ? [spot] : [])], spot, folga: () => E.folgaPortaSala, dIdeal: 7, max: 6, sep: 2.5,
      });
    } else if (area.tipo === 'corredor' && E.corredores && Math.max(area.x1 - area.x0, area.z1 - area.z0) >= E.corredorMin) {
      // alvos de visão: portais da área e das áreas de corredor vizinhas (1 salto)
      const alvos = [...portas];
      for (const pt of portas) {
        for (const viz of pt.areas) {
          if (viz === area.id || !ehCorredor.get(viz)) continue;
          for (const n of nos) if (n.tipo === 'portal' && n.areas.includes(viz) && !alvos.includes(n)) alvos.push(n);
        }
      }
      alvos.sort((u, v) => u.id - v.id);
      lista = esperasDaArea(mapa, area, caixas, {
        tipo: 'corredor', portas, alvos, spot: null,
        folga: (pt) => (pt.areas.every((id) => ehCorredor.get(id)) ? E.folgaPortaCorredor : E.folgaPortaSala),
        dIdeal: E.dIdeal, max: area.id.startsWith('anel') ? E.porAnel : E.porCorredor, sep: E.separacao,
      });
    } else continue;
    if (lista.length) res[area.id] = lista;
  }
  for (const l of Object.values(res)) { for (const e of l) { Object.freeze(e.vigia); Object.freeze(e); } Object.freeze(l); }
  Object.freeze(res);
  porChave.set(chave, res);
  return res;
}

// Candidatas de uma área (grade de 0,75 m), notas e escolha das melhores. `P`: tipo, portas (da área), alvos (o que se quer
// ver), spot, folga(portal) (distância mínima de cada portal), dIdeal, max (quantas) e sep (separação mínima entre escolhidas).
function esperasDaArea(mapa, area, caixas, P) {
  const nos = mapa.nos;
  const y = area.piso;
  const { portas, alvos, spot } = P;
  const doArea = nos.filter((n) => n.areas.includes(area.id) && Math.abs(n.y - y) < 0.3);
  const cands = [];
  for (let x = area.x0 + 0.75; x < area.x1 - 0.5; x += 0.75) {
    for (let z = area.z0 + 0.75; z < area.z1 - 0.5; z += 0.75) {
      if (!mapa.andavel(x, y, z, 0.45)) continue;
      // na frente de uma porta (quem entra dá de cara): descarta
      if (portas.some((pt) => Math.hypot(pt.x - x, pt.z - z) < P.folga(pt))) continue;
      let encosto = 0;
      for (let k = 0; k < 8; k++) { const t = (k / 8) * Math.PI * 2; if (!mapa.aberto(x + Math.cos(t) * 0.9, y + 1, z + Math.sin(t) * 0.9)) encosto++; }
      // o que se vê daqui, e em que direção
      const vistos = alvos.filter((n) => mapa.visao(x, y + OLHO, z, n.x, n.y + PEITO, n.z)
        && !caixas.some((c) => portaBarra(c, x, y + OLHO, z, n.x, n.y + PEITO, n.z))) // começo de rodada: tudo fechado
        .map((n) => ({ n, ang: Math.atan2(-(n.x - x), -(n.z - z)), d: Math.hypot(n.x - x, n.z - z) }));
      if (!vistos.length) continue;
      // melhor leque de 100° (centrado em cada alvo visto, conta quantos cabem)
      let melhor = null;
      for (const c of vistos) {
        for (const desloc of [-LEQUE / 2 + 0.05, 0, LEQUE / 2 - 0.05]) {
          const centro = c.ang + desloc;
          const dentro = vistos.filter((v) => Math.abs(Math.atan2(Math.sin(v.ang - centro), Math.cos(v.ang - centro))) <= LEQUE / 2);
          if (!melhor || dentro.length > melhor.dentro.length) melhor = { centro, dentro };
        }
      }
      const temSpot = !!spot && melhor.dentro.some((v) => v.n === spot);
      const nPortas = melhor.dentro.length - (temSpot ? 1 : 0);
      const dMedia = melhor.dentro.reduce((t, v) => t + v.d, 0) / melhor.dentro.length;
      const nota = nPortas * 6 + (temSpot ? 4 : 0) + Math.min(encosto, 4) * 0.8 - Math.abs(dMedia - P.dIdeal) * 0.3;
      cands.push({ tipo: P.tipo, x, y, z, nota, olhar: melhor.centro, vigia: melhor.dentro.map((v) => v.n.id), spot: temSpot });
    }
  }
  cands.sort((u, v) => v.nota - u.nota);
  const escolhidas = [];
  for (const c of cands) {
    if (escolhidas.length >= P.max) break;
    if (escolhidas.some((e) => Math.hypot(e.x - c.x, e.z - c.z) < P.sep)) continue;
    const ancora = doArea.sort((u, v) => Math.hypot(u.x - c.x, u.z - c.z) - Math.hypot(v.x - c.x, v.z - c.z))
      .find((n) => mapa.linhaLivre(c.x, c.z, n.x, n.z, y));
    if (!ancora) continue;
    escolhidas.push({ ...c, no: ancora.id });
  }
  return escolhidas;
}
