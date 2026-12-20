// Utilidades dos testes headless (node:test): partidas pequenas e controladas, sem gráficos.
import { MAPA } from '../src/sab/mapa-dados.js';
import { construirMapa } from '../src/sab/mapa.js';
import { Partida } from '../src/sab/partida.js';
import { REGRAS } from '../src/sab/regras.js';

let cache = null;
export function mapaPronto() {
  if (!cache) {
    cache = construirMapa(MAPA);
    if (cache.erros.length) throw new Error('Mapa com erros: ' + cache.erros.join('; '));
  }
  return cache;
}

// Cópia das regras com alterações por caminho: regrasCom({ 'recuo.ativo': false })
export function regrasCom(mudancas = {}) {
  const r = structuredClone(REGRAS);
  for (const [caminho, valor] of Object.entries(mudancas)) {
    const c = caminho.split('.');
    let o = r;
    for (const k of c.slice(0, -1)) o = o[k];
    if (!(c.at(-1) in o)) throw new Error('Regra inexistente: ' + caminho);
    o[c.at(-1)] = valor;
  }
  return r;
}

export function nova(seed = 1, mudancas = {}) {
  return new Partida(mapaPronto(), MAPA, { seed, regras: regrasCom(mudancas) });
}

export function agente(p, nome) { return p.agentes.find((a) => a.nome === nome); }

// roda `seg` segundos de partida (ou até o fim)
export function rodar(p, seg) {
  const ate = p.t + seg - 1e-9;
  while (!p.fim && p.t < ate) p.passo();
}

// deixa vivos só os agentes da lista (por nome ou id); os outros ficam mortos para sempre
export function cenario(p, { manter = [] } = {}) {
  for (const a of p.agentes) {
    if (manter.includes(a.nome) || manter.includes(a.id)) continue;
    a.vivo = false; a.reaparecerEm = Infinity; a.visiveis = []; a.alvo = null;
  }
  for (const m of manter) { const a = typeof m === 'number' ? p.agentes[m] : agente(p, m); a.protegidoAte = 0; }
  p.inimigos.atk.clear(); p.inimigos.def.clear(); p.pistas.atk.length = 0; p.pistas.def.length = 0;
}

// põe o agente num nó do grafo (id) ou num ponto { x, y, z, no }
export function colocar(a, onde) {
  const ponto = typeof onde === 'number' ? mapaPronto().nos[onde] : onde;
  const no = typeof onde === 'number' ? onde : onde.no;
  Object.assign(a, {
    x: ponto.x, y: ponto.y, z: ponto.z, no, seg: null, caminho: [], destino: null, pontoFinal: null, manobra: false,
    livre: typeof onde !== 'number', acao: null, alvo: null, visiveis: [], parado: false, espera: null, olhar: null,
    ux: ponto.x, uz: ponto.z, vx: 0, vz: 0, recuando: null, trilha: [], ultimoDano: -99, querRecuar: null, ultimaSab: null,
  });
}

// vigia bots parados sem motivo: chame `d.passo()` depois de cada `p.passo()`; `d.travados` lista os nomes
export function detectorTravas(p, limite = 15) {
  const ref = new Map();
  const travados = new Set();
  return {
    travados,
    passo() {
      for (const a of p.agentes) {
        const motivo = !a.vivo || a.humano || a.papel === 'operador' || a.acao || a.espera || a.alvo
          || a.y >= -1 || p.t < (a.escondidoAte ?? 0) || a.recuando;
        const r = ref.get(a.id);
        if (motivo || !r || Math.hypot(a.x - r.x, a.z - r.z) > 0.3 || a.seg) { ref.set(a.id, { x: a.x, z: a.z, t: p.t }); continue; }
        if (p.t - r.t > limite) travados.add(`${a.nome}@${a.no} t=${r.t.toFixed(0)}`);
      }
    },
  };
}
