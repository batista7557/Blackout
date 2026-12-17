// Caminhos no grafo de navegação do mapa (A*), com custo definido por quem anda.
export class Navegacao {
  constructor(mapa) {
    this.nos = mapa.nos;
    this.arestas = mapa.arestas;
    this.adj = this.nos.map(() => []);
    this.porPar = new Map();
    for (const e of this.arestas) {
      this.adj[e.a].push(e);
      this.adj[e.b].push(e);
      this.porPar.set(e.a * 100000 + e.b, e);
      this.porPar.set(e.b * 100000 + e.a, e);
    }
    // aresta que sai de uma entrada (ponto da superfície) -> id da entrada
    for (const e of this.arestas) {
      const ent = this.nos[e.a].entrada ?? this.nos[e.b].entrada;
      if (ent) e.entrada = ent;
    }
    this.nosBase = this.nos.filter((n) => n.y < -1 && n.tipo !== 'entrada');
    this.porSpot = new Map(this.nos.filter((n) => n.spot).map((n) => [n.spot, n.id]));
    this.reapA = this.nos.filter((n) => n.tipo === 'reapA').map((n) => n.id);
    this.reapD = this.nos.filter((n) => n.tipo === 'reapD').map((n) => n.id);
  }

  aresta(a, b) { return this.porPar.get(a * 100000 + b); }

  maisProximo(x, y, z, filtro = null) {
    let melhor = null, md = Infinity;
    for (const n of this.nos) {
      if (filtro && !filtro(n)) continue;
      const d = (n.x - x) ** 2 + ((n.y - y) * 2) ** 2 + (n.z - z) ** 2;
      if (d < md) { md = d; melhor = n; }
    }
    return melhor?.id ?? null;
  }

  // A*: devolve a lista de nós (sem a origem) ou null. custo(e) em segundos.
  caminho(origem, destino, custo) {
    if (origem === destino) return [];
    const N = this.nos.length;
    const g = new Float64Array(N).fill(Infinity);
    const prev = new Int32Array(N).fill(-1);
    const fechado = new Uint8Array(N);
    const alvo = this.nos[destino];
    const h = (v) => Math.hypot(this.nos[v].x - alvo.x, this.nos[v].z - alvo.z) / 9; // otimista (mais rápido que correr)
    g[origem] = 0;
    const heap = [[h(origem), origem]];
    while (heap.length) {
      const [, v] = pop(heap);
      if (v === destino) break;
      if (fechado[v]) continue;
      fechado[v] = 1;
      for (const e of this.adj[v]) {
        const u = e.a === v ? e.b : e.a;
        if (fechado[u]) continue;
        const c = custo(e);
        if (!Number.isFinite(c)) continue;
        const ng = g[v] + c;
        if (ng < g[u]) { g[u] = ng; prev[u] = v; push(heap, [ng + h(u), u]); }
      }
    }
    if (!Number.isFinite(g[destino])) return null;
    const out = [];
    for (let v = destino; v !== origem; v = prev[v]) out.push(v);
    return out.reverse();
  }
}

function push(h, x) {
  h.push(x);
  let i = h.length - 1;
  while (i > 0) { const p = (i - 1) >> 1; if (h[p][0] <= h[i][0]) break; [h[p], h[i]] = [h[i], h[p]]; i = p; }
}
function pop(h) {
  const top = h[0], last = h.pop();
  if (h.length) {
    h[0] = last;
    let i = 0;
    for (;;) {
      const l = 2 * i + 1, r = l + 1;
      let m = i;
      if (l < h.length && h[l][0] < h[m][0]) m = l;
      if (r < h.length && h[r][0] < h[m][0]) m = r;
      if (m === i) break;
      [h[m], h[i]] = [h[i], h[m]];
      i = m;
    }
  }
  return top;
}
