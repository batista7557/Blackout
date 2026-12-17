// Construtor do mapa em bloco do modo sabotagem.
// JavaScript puro, sem three.js: roda no navegador (visualizador) e no Node (scripts/check-mapa.mjs).
//
// Ideia: o mundo é uma grade de colunas de 1×1 m. Cada área ocupa um intervalo vertical [piso, teto]
// nas colunas que cobre; a superfície ocupa [0, cap] em todas. Os intervalos que se tocam se fundem
// (é assim que uma rampa "corta" o chão da superfície). Tudo fora dos intervalos é rocha.
// Daí saem: pisos, tetos e paredes (onde um lado está aberto e o vizinho não), o grafo de navegação
// e as métricas de tempo de deslocamento.

export function construirMapa(M) {
  const erros = [];
  const avisos = [];
  const CAP = M.capParede;
  const S = M.superficie;
  const W = S.x1 - S.x0;
  const D = S.z1 - S.z0;
  const SUP = { id: 'superficie', nome: 'Superfície', tipo: 'superficie', ...S, piso: 0, teto: 'ceu' };
  const areas = M.areas;
  const porId = new Map(areas.map((a) => [a.id, a]));
  porId.set(SUP.id, SUP);

  // ------------------------------------------------------------ validação das áreas
  for (const a of areas) {
    if (!(a.x1 > a.x0 && a.z1 > a.z0)) erros.push(`área ${a.id}: retângulo inválido`);
    if ([a.x0, a.x1, a.z0, a.z1].some((v) => !Number.isInteger(v))) erros.push(`área ${a.id}: coordenadas precisam ser inteiras`);
    if (a.x0 < S.x0 || a.x1 > S.x1 || a.z0 < S.z0 || a.z1 > S.z1) erros.push(`área ${a.id}: fora da superfície`);
  }
  for (let i = 0; i < areas.length; i++) {
    for (let k = i + 1; k < areas.length; k++) {
      const a = areas[i], b = areas[k];
      if (a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1) erros.push(`áreas sobrepostas: ${a.id} e ${b.id}`);
    }
  }

  // ------------------------------------------------------------ colunas
  const idx = (i, j) => (i - S.x0) + (j - S.z0) * W;
  const dentro = (i, j) => i >= S.x0 && i < S.x1 && j >= S.z0 && j < S.z1;
  const brutas = Array.from({ length: W * D }, () => []);
  const adicionar = (a) => {
    for (let i = a.x0; i < a.x1; i++) {
      for (let j = a.z0; j < a.z1; j++) {
        if (!dentro(i, j)) continue;
        const [p0, p1] = pisoNaCelula(a, i, j);
        const lo = Math.min(p0, p1);
        const hi = a.teto === 'ceu' ? CAP : typeof a.teto === 'number' ? a.teto : Math.max(p0, p1) + a.teto.rel;
        brutas[idx(i, j)].push({ lo, hi, area: a });
      }
    }
  };
  adicionar(SUP);
  for (const a of areas) adicionar(a);

  // funde intervalos que se tocam; loArea = quem define o piso, hiArea = quem define o topo
  const colunas = brutas.map((lista) => {
    lista.sort((p, q) => p.lo - q.lo || (p.area === SUP) - (q.area === SUP));
    const out = [];
    for (const it of lista) {
      const ult = out[out.length - 1];
      if (ult && it.lo <= ult.hi + 1e-6) {
        if (it.hi > ult.hi) { ult.hi = it.hi; ult.hiArea = it.area; }
      } else {
        out.push({ lo: it.lo, hi: it.hi, loArea: it.area, hiArea: it.area });
      }
    }
    return out;
  });
  const coluna = (i, j) => (dentro(i, j) ? colunas[idx(i, j)] : VAZIO);

  // ------------------------------------------------------------ faces
  const faces = []; // { grupo, tipo, kind, v: [[x,y,z]x4], n: [x,y,z] }
  // pisos e tetos planos: agrupa por altura/tipo e funde em retângulos
  const grupos = new Map();
  const marcar = (chave, dados, i, j) => {
    let g = grupos.get(chave);
    if (!g) { g = { ...dados, cells: new Set() }; grupos.set(chave, g); }
    g.cells.add(idx(i, j));
  };
  for (let j = S.z0; j < S.z1; j++) {
    for (let i = S.x0; i < S.x1; i++) {
      for (const it of colunas[idx(i, j)]) {
        if (!inclinada(it.loArea)) {
          const sup = it.loArea === SUP;
          marcar(`p|${it.lo}|${it.loArea.tipo}`, { tipo: 'piso', y: it.lo, kind: it.loArea.tipo, grupo: sup ? 'chao' : 'base' }, i, j);
        }
        if (it.hi < CAP - 1e-6 && typeof it.hiArea.teto === 'number') {
          marcar(`t|${it.hi}|${it.hiArea.tipo}`, { tipo: 'teto', y: it.hi, kind: it.hiArea.tipo, grupo: 'teto' }, i, j);
        }
      }
    }
  }
  for (const g of grupos.values()) {
    for (const r of retangulos(g.cells, W)) {
      const x0 = S.x0 + r.i, z0 = S.z0 + r.j, x1 = x0 + r.w, z1 = z0 + r.h, y = g.y;
      if (g.tipo === 'piso') faces.push({ grupo: g.grupo, tipo: 'piso', kind: g.kind, v: [[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]], n: [0, 1, 0] });
      else faces.push({ grupo: 'teto', tipo: 'teto', kind: g.kind, v: [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], n: [0, -1, 0] });
    }
  }

  // paredes: o que está aberto numa coluna e fechado no vizinho
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const paredes = new Map();
  for (let j = S.z0; j < S.z1; j++) {
    for (let i = S.x0; i < S.x1; i++) {
      const c = colunas[idx(i, j)];
      for (let d = 0; d < 4; d++) {
        const [di, dj] = DIRS[d];
        for (const s of subtrair(c, coluna(i + di, j + dj), CAP)) {
          const linha = di === 1 ? i + 1 : di === -1 ? i : dj === 1 ? j + 1 : j;
          const ao = di !== 0 ? j : i; // posição ao longo da linha
          const chave = `${d}|${linha}|${s.a}|${s.b}|${s.kind}`;
          let lst = paredes.get(chave);
          if (!lst) { lst = { d, linha, a: s.a, b: s.b, kind: s.kind, pos: [] }; paredes.set(chave, lst); }
          lst.pos.push(ao);
        }
      }
    }
  }
  for (const p of paredes.values()) {
    p.pos.sort((u, v) => u - v);
    let ini = p.pos[0], fim = ini + 1;
    const emitir = () => faces.push(face(p.d, p.linha, ini, fim, p.a, p.b, p.kind));
    for (let k = 1; k < p.pos.length; k++) {
      if (p.pos[k] === fim) fim++;
      else { emitir(); ini = p.pos[k]; fim = ini + 1; }
    }
    emitir();
  }

  // rampas e dutos: piso inclinado (e teto inclinado, no duto)
  for (const a of areas.filter(inclinada)) {
    const y = (x, z) => pisoEm(a, x, z);
    faces.push({
      grupo: 'base', tipo: 'piso', kind: a.tipo, n: [0, 1, 0],
      v: [[a.x0, y(a.x0, a.z1), a.z1], [a.x1, y(a.x1, a.z1), a.z1], [a.x1, y(a.x1, a.z0), a.z0], [a.x0, y(a.x0, a.z0), a.z0]],
    });
    if (typeof a.teto === 'object') {
      // teto só nas colunas que continuam fechadas (no fim do duto ele vira uma abertura na superfície)
      const eixoX = a.piso.eixo === 'x';
      const [u0, u1] = eixoX ? [a.x0, a.x1] : [a.z0, a.z1];
      let ini = null, fim = null;
      for (let u = u0; u < u1; u++) {
        const [ci, cj] = eixoX ? [u, a.z0] : [a.x0, u];
        const fechada = coluna(ci, cj).some((it) => it.hiArea === a && it.hi < CAP - 1e-6);
        if (fechada) { if (ini === null) ini = u; fim = u + 1; }
      }
      if (ini !== null) {
        const r = a.teto.rel;
        const v = eixoX
          ? [[ini, y(ini, a.z0) + r, a.z0], [fim, y(fim, a.z0) + r, a.z0], [fim, y(fim, a.z1) + r, a.z1], [ini, y(ini, a.z1) + r, a.z1]]
          : [[a.x0, y(a.x0, ini) + r, ini], [a.x0, y(a.x0, fim) + r, fim], [a.x1, y(a.x1, fim) + r, fim], [a.x1, y(a.x1, ini) + r, ini]];
        faces.push({ grupo: 'teto', tipo: 'teto', kind: a.tipo, v, n: [0, -1, 0] });
      }
    }
  }

  // ------------------------------------------------------------ sólidos da superfície
  const emSolido = (x, z, m = 0) => M.solidos.some((s) => x > s.x0 - m && x < s.x1 + m && z > s.z0 - m && z < s.z1 + m);
  const chaoLivre = (x, z) => {
    const c = coluna(Math.floor(x), Math.floor(z));
    return c.length > 0 && c[c.length - 1].loArea === SUP;
  };
  // ponto da superfície onde dá para ficar em pé (fora de sólidos e de buracos), com folga
  const superficieLivre = (x, z, m) => {
    if (x < S.x0 + m || x > S.x1 - m || z < S.z0 + m || z > S.z1 - m) return false;
    if (emSolido(x, z, m)) return false;
    for (const [ox, oz] of [[0, 0], [m, 0], [-m, 0], [0, m], [0, -m]]) if (!chaoLivre(x + ox, z + oz)) return false;
    return true;
  };
  for (const s of M.solidos) {
    for (let x = Math.floor(s.x0); x < s.x1; x++) {
      for (let z = Math.floor(s.z0); z < s.z1; z++) {
        if (!chaoLivre(x + 0.5, z + 0.5)) { erros.push(`sólido ${s.nome ?? ''} (${s.x0},${s.z0}) em cima de um buraco/entrada`); x = Infinity; break; }
      }
    }
  }

  // ------------------------------------------------------------ grafo de navegação
  const nos = []; // { id, x, y, z, areas: [ids], tipo, nome? }
  const arestas = []; // { a, b, custo, tipo, tranca? }
  const nosDaArea = new Map(areas.map((a) => [a.id, []]));
  const novoNo = (x, y, z, tipo, areaIds = [], extra = {}) => {
    const n = { id: nos.length, x, y, z, tipo, areas: areaIds, ...extra };
    nos.push(n);
    for (const id of areaIds) nosDaArea.get(id)?.push(n);
    return n;
  };
  const ligar = (a, b, custo, tipo = 'andar', tranca, area) => arestas.push({ a: a.id, b: b.id, custo, tipo, ...(tranca ? { tranca } : {}), ...(area ? { area } : {}) });
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const R = M.ritmo;

  // portais entre áreas que se tocam com altura compatível
  for (let i = 0; i < areas.length; i++) {
    for (let k = i + 1; k < areas.length; k++) {
      const A = areas[i], B = areas[k];
      let px, pz, larg;
      const oz0 = Math.max(A.z0, B.z0), oz1 = Math.min(A.z1, B.z1);
      const ox0 = Math.max(A.x0, B.x0), ox1 = Math.min(A.x1, B.x1);
      if ((A.x1 === B.x0 || B.x1 === A.x0) && oz1 - oz0 >= 1) {
        px = A.x1 === B.x0 ? A.x1 : A.x0; pz = (oz0 + oz1) / 2; larg = oz1 - oz0;
      } else if ((A.z1 === B.z0 || B.z1 === A.z0) && ox1 - ox0 >= 1) {
        pz = A.z1 === B.z0 ? A.z1 : A.z0; px = (ox0 + ox1) / 2; larg = ox1 - ox0;
      } else continue;
      const yA = pisoEm(A, px, pz), yB = pisoEm(B, px, pz);
      const topo = Math.min(tetoEm(A, px, pz, CAP), tetoEm(B, px, pz, CAP));
      if (Math.abs(yA - yB) > 0.6) continue;
      if (topo - Math.max(yA, yB) < 1.9) { avisos.push(`passagem baixa entre ${A.id} e ${B.id}`); continue; }
      novoNo(px, Math.max(yA, yB), pz, 'portal', [A.id, B.id], { largura: larg });
    }
  }
  // pontos internos (corredores longos ganham vários)
  for (const a of areas) {
    if (a.tipo === 'porta') continue; // porta: só os dois portais (a tranca conta uma vez)
    const lx = a.x1 - a.x0, lz = a.z1 - a.z0;
    const longo = Math.max(lx, lz);
    const n = longo > 10 ? Math.ceil(longo / 8) : 1;
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const x = lx >= lz ? a.x0 + lx * t : (a.x0 + a.x1) / 2;
      const z = lx >= lz ? (a.z0 + a.z1) / 2 : a.z0 + lz * t;
      novoNo(x, pisoEm(a, x, z), z, 'nav', [a.id]);
    }
  }
  // pontos de sabotagem e reaparecimento dos defensores
  const nosSpot = new Map();
  for (const s of M.spots) {
    const a = porId.get(s.area);
    if (!a) { erros.push(`spot ${s.id}: área ${s.area} não existe`); continue; }
    nosSpot.set(s.id, novoNo(s.pos[0], pisoEm(a, s.pos[0], s.pos[1]), s.pos[1], 'spot', [a.id], { nome: s.nome, spot: s.id }));
  }
  const nosDef = [];
  for (const [x, z] of M.reaparecerDefensor) {
    const a = areas.find((ar) => x > ar.x0 && x < ar.x1 && z > ar.z0 && z < ar.z1);
    if (!a) { erros.push(`reaparecimento de defensor (${x},${z}) fora de qualquer área`); continue; }
    nosDef.push(novoNo(x, pisoEm(a, x, z), z, 'reapD', [a.id]));
  }
  // dentro de cada área (retângulo convexo) todo mundo enxerga todo mundo
  for (const a of areas) {
    const lst = nosDaArea.get(a.id);
    const vel = R.andar * (a.velocidade ?? 1);
    const tipo = a.tipo === 'duto' ? 'rastejar' : 'andar';
    for (let p = 0; p < lst.length; p++) for (let q = p + 1; q < lst.length; q++) ligar(lst[p], lst[q], dist(lst[p], lst[q]) / vel, tipo, a.tranca, a.id);
    if (lst.length === 0) erros.push(`área ${a.id} sem pontos de navegação`);
  }

  // superfície: grade de 8 m
  const PASSO = 8;
  const grade = new Map();
  const nosSup = [];
  for (let x = S.x0 + PASSO / 2; x < S.x1; x += PASSO) {
    for (let z = S.z0 + PASSO / 2; z < S.z1; z += PASSO) {
      if (!superficieLivre(x, z, 1)) continue;
      const n = novoNo(x, 0, z, 'sup');
      grade.set(`${x},${z}`, n);
      nosSup.push(n);
    }
  }
  const segmentoLivre = (a, b) => {
    const L = Math.hypot(b.x - a.x, b.z - a.z);
    const k = Math.max(1, Math.ceil(L / 0.5));
    for (let s = 0; s <= k; s++) {
      const t = s / k;
      if (!superficieLivre(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, 0.6)) return false;
    }
    return true;
  };
  for (const n of nosSup) {
    for (const [dx, dz] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
      const m = grade.get(`${n.x + dx * PASSO},${n.z + dz * PASSO}`);
      if (m && segmentoLivre(n, m)) ligar(n, m, dist(n, m) / R.andar);
    }
  }
  // entradas: ponto da superfície ligado à grade e à área de entrada
  const nosEntrada = new Map();
  for (const e of M.entradas) {
    const a = porId.get(e.area);
    if (!a) { erros.push(`entrada ${e.id}: área ${e.area} não existe`); continue; }
    const [ex, ez] = e.superficie;
    if (!superficieLivre(ex, ez, 0.4)) erros.push(`entrada ${e.id}: ponto da superfície (${ex},${ez}) bloqueado`);
    const ne = novoNo(ex, 0, ez, 'entrada', [], { nome: e.nome, entrada: e.id });
    nosEntrada.set(e.id, ne);
    let nLig = 0;
    for (const s of nosSup) {
      if (Math.hypot(s.x - ex, s.z - ez) <= 14 && segmentoLivre(ne, s)) { ligar(ne, s, dist(ne, s) / R.andar); nLig++; }
    }
    if (!nLig) erros.push(`entrada ${e.id}: nenhum caminho pela superfície até ela`);
    const alvo = nosDaArea.get(a.id).reduce((m, n) => (!m || dist(n, ne) < dist(m, ne) ? n : m), null);
    if (!alvo) continue;
    if (e.ligacao === 'escada') ligar(ne, alvo, R.escada, 'escada');
    else ligar(ne, alvo, dist(ne, alvo) / (R.andar * (a.velocidade ?? 1)), a.tipo === 'duto' ? 'rastejar' : 'andar');
  }

  // reaparecimento dos atacantes: superfície, longe da base
  const B = M.regiaoBase;
  const distBase = (x, z) => Math.hypot(Math.max(B.x0 - x, 0, x - B.x1), Math.max(B.z0 - z, 0, z - B.z1));
  const nosAtk = nosSup.filter((n) => distBase(n.x, n.z) >= M.distMinReaparecer);
  for (const n of nosAtk) n.tipo = 'reapA';
  if (!nosAtk.length) erros.push('nenhum ponto de reaparecimento para os atacantes');

  // ------------------------------------------------------------ métricas
  const adj = Array.from({ length: nos.length }, () => []);
  for (const e of arestas) { adj[e.a].push(e); adj[e.b].push(e); }
  const caminhos = (origem, time) => dijkstra(nos.length, adj, origem, (e) => e.custo + (time === 'atk' && e.tranca ? R.tranca[e.tranca] : 0));

  const metricas = { spots: [], entradas: Object.fromEntries(M.entradas.map((e) => [e.id, 0])) };
  for (const s of M.spots) {
    const ns = nosSpot.get(s.id);
    if (!ns) continue;
    const atk = caminhos(ns.id, 'atk');
    const tempos = nosAtk.map((n) => atk.dist[n.id]).filter(Number.isFinite);
    if (tempos.length < nosAtk.length) erros.push(`spot ${s.id}: inalcançável de ${nosAtk.length - tempos.length} pontos de reaparecimento`);
    // por qual entrada passa o caminho mais curto de cada ponto de reaparecimento
    const uso = {};
    for (const n of nosAtk) {
      let v = n.id, ent = null;
      while (v !== ns.id && v !== undefined && v >= 0) {
        if (nos[v].tipo === 'entrada') { ent = nos[v].entrada; break; }
        v = atk.prev[v];
      }
      if (ent) { uso[ent] = (uso[ent] ?? 0) + 1; metricas.entradas[ent]++; }
    }
    const def = caminhos(ns.id, 'def');
    const tDef = Math.min(...nosDef.map((n) => def.dist[n.id]));
    if (!Number.isFinite(tDef)) erros.push(`spot ${s.id}: defensores não chegam`);
    metricas.spots.push({
      id: s.id, nome: s.nome,
      atacante: { min: Math.min(...tempos), media: tempos.reduce((p, q) => p + q, 0) / (tempos.length || 1), max: Math.max(...tempos) },
      defensor: tDef,
      entradas: uso,
    });
  }
  for (const [id, n] of Object.entries(metricas.entradas)) if (!n) avisos.push(`entrada ${id} nunca é o caminho mais curto (pode ser usada para flanquear)`);
  // tudo conectado?
  if (nosAtk.length) {
    const alc = caminhos(nosAtk[0].id, 'atk').dist;
    const soltos = new Set(nos.filter((n) => !Number.isFinite(alc[n.id])).flatMap((n) => (n.areas.length ? n.areas : [n.tipo])));
    if (soltos.size) erros.push(`partes desconectadas do mapa: ${[...soltos].join(', ')}`);
  }

  // ------------------------------------------------------------ móveis da base
  const MOVEIS = M.moveis ?? [];
  const noMovel = (x, y, z, m = 0) => MOVEIS.find((k) => y > k.y0 - 0.1 && y < k.y0 + k.h && x > k.x0 - m && x < k.x1 + m && z > k.z0 - m && z < k.z1 + m);
  for (const k of MOVEIS) {
    const cx = (k.x0 + k.x1) / 2, cz = (k.z0 + k.z1) / 2;
    const a = areas.find((ar) => cx > ar.x0 && cx < ar.x1 && cz > ar.z0 && cz < ar.z1 && Math.abs(pisoEm(ar, cx, cz) - k.y0) < 0.05);
    if (!a) erros.push(`móvel ${k.nome} (${cx}, ${cz}) não está apoiado no piso de nenhuma área`);
  }
  for (const n of nos) { const k = noMovel(n.x, n.y + 0.5, n.z, 0.4); if (k) erros.push(`nó ${n.tipo} (${n.x}, ${n.z}) dentro do móvel ${k.nome}`); }
  for (const e of arestas) {
    const A = nos[e.a], B = nos[e.b];
    const L = Math.hypot(B.x - A.x, B.z - A.z), n = Math.ceil(L / 0.3);
    for (let k = 1; k < n; k++) {
      const t = k / n, x = A.x + (B.x - A.x) * t, z = A.z + (B.z - A.z) * t, y = A.y + (B.y - A.y) * t;
      const m = noMovel(x, y + 0.5, z, 0.4);
      if (m) { erros.push(`móvel ${m.nome} (${m.x0}, ${m.z0}) bloqueia a aresta (${A.x}, ${A.z}) → (${B.x}, ${B.z})`); break; }
    }
  }

  // ------------------------------------------------------------ consultas (simulação)
  // caixas (sólidos da superfície e móveis da base) indexadas por coluna de 1 m, para `aberto` ser rápido
  const caixasCol = new Map();
  const idxC = (i, j) => i * 4096 + j;
  for (const k of [...M.solidos.map((s) => ({ ...s, y0: -0.01, y1: s.h })), ...MOVEIS.map((m) => ({ ...m, y1: m.y0 + m.h }))]) {
    for (let i = Math.floor(k.x0); i < k.x1; i++) for (let j = Math.floor(k.z0); j < k.z1; j++) {
      const c = idxC(i, j);
      if (!caixasCol.has(c)) caixasCol.set(c, []);
      caixasCol.get(c).push(k);
    }
  }
  // ponto em espaço aberto? (dentro de algum intervalo da coluna e fora dos sólidos)
  const aberto = (x, y, z) => {
    const c = coluna(Math.floor(x), Math.floor(z));
    let ok = false;
    for (const it of c) {
      if (y > it.lo + 0.02 && (y < it.hi - 0.02 || it.hi >= CAP)) { ok = true; break; }
    }
    if (!ok) return false;
    const cx = caixasCol.get(idxC(Math.floor(x), Math.floor(z)));
    if (cx) for (const k of cx) if (y > k.y0 && y < k.y1 && x > k.x0 && x < k.x1 && z > k.z0 && z < k.z1) return false;
    return true;
  };
  // dá para ficar em pé em (x, y, z)? chão logo abaixo, espaço para o corpo e folga lateral de `r`
  const andavel = (x, y, z, r = 0.4) => {
    if (aberto(x, y - 0.25, z)) return false;
    for (const [ox, oz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) {
      if (!aberto(x + ox, y + 0.3, z + oz) || !aberto(x + ox, y + 1.7, z + oz)) return false;
    }
    return true;
  };
  // dá para andar em linha reta de A até B no mesmo piso?
  const linhaLivre = (ax, az, bx, bz, y, r = 0.35) => {
    const L = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(L / 0.3));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      if (!andavel(ax + (bx - ax) * t, y, az + (bz - az) * t, r)) return false;
    }
    return true;
  };
  // linha de visão entre dois pontos (amostrada a cada 0,35 m)
  const visao = (ax, ay, az, bx, by, bz) => {
    const L = Math.hypot(bx - ax, by - ay, bz - az);
    const n = Math.ceil(L / 0.35);
    for (let k = 1; k < n; k++) {
      const t = k / n;
      if (!aberto(ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t)) return false;
    }
    return true;
  };

  return {
    faces, nos, arestas, erros, avisos, metricas, aberto, visao, andavel, linhaLivre, moveis: MOVEIS,
    reaparecerAtacante: nosAtk.map((n) => [n.x, n.z]),
    reaparecerDefensor: nosDef.map((n) => [n.x, n.y, n.z]),
    escadas: areas.filter((a) => a.tipo === 'poco').map((a) => ({ x0: a.x0, z0: a.z0, x1: a.x1, z1: a.z1, y0: pisoEm(a, a.x0, a.z0), y1: 0 })),
    areaEm: (x, z, y) => areas.find((a) => x >= a.x0 && x <= a.x1 && z >= a.z0 && z <= a.z1 && y < tetoEm(a, x, z, CAP) + 0.5 && y > pisoEm(a, x, z) - 1.5) ?? (y > -1 ? SUP : null),
    pisoEm: (id, x, z) => pisoEm(porId.get(id), x, z),
  };
}

// ------------------------------------------------------------------ utilitários

const VAZIO = [];

function inclinada(a) { return typeof a.piso === 'object'; }

// altura do piso num ponto (rampas interpolam ao longo do eixo)
function pisoEm(a, x, z) {
  if (typeof a.piso === 'number') return a.piso;
  const { eixo, y0, y1 } = a.piso;
  const t = eixo === 'x' ? (x - a.x0) / (a.x1 - a.x0) : (z - a.z0) / (a.z1 - a.z0);
  return y0 + (y1 - y0) * Math.min(1, Math.max(0, t));
}

function tetoEm(a, x, z, cap) {
  if (a.teto === 'ceu') return cap;
  if (typeof a.teto === 'number') return a.teto;
  return pisoEm(a, x, z) + a.teto.rel;
}

// piso nas duas bordas da célula, ao longo do eixo da rampa
function pisoNaCelula(a, i, j) {
  if (typeof a.piso === 'number') return [a.piso, a.piso];
  return a.piso.eixo === 'x' ? [pisoEm(a, i, j + 0.5), pisoEm(a, i + 1, j + 0.5)] : [pisoEm(a, i + 0.5, j), pisoEm(a, i + 0.5, j + 1)];
}

// partes dos intervalos de A que não estão cobertas por B (limitadas a cap)
function subtrair(A, B, cap) {
  const out = [];
  for (const it of A) {
    let pecas = [[it.lo, Math.min(it.hi, cap)]];
    for (const b of B) {
      const nov = [];
      for (const [a0, a1] of pecas) {
        if (b.hi <= a0 || b.lo >= a1) { nov.push([a0, a1]); continue; }
        if (b.lo > a0) nov.push([a0, b.lo]);
        if (b.hi < a1) nov.push([b.hi, a1]);
      }
      pecas = nov;
    }
    for (const [a, b] of pecas) if (b - a > 0.01) out.push({ a: round(a), b: round(b), kind: it.loArea.tipo });
  }
  return out;
}

const round = (v) => Math.round(v * 1000) / 1000;

// face de parede na fronteira entre colunas; a normal aponta para o lado aberto
function face(d, linha, ini, fim, a, b, kind) {
  let v, n;
  if (d === 0) { v = [[linha, a, ini], [linha, a, fim], [linha, b, fim], [linha, b, ini]]; n = [-1, 0, 0]; }
  else if (d === 1) { v = [[linha, a, fim], [linha, a, ini], [linha, b, ini], [linha, b, fim]]; n = [1, 0, 0]; }
  else if (d === 2) { v = [[fim, a, linha], [ini, a, linha], [ini, b, linha], [fim, b, linha]]; n = [0, 0, -1]; }
  else { v = [[ini, a, linha], [fim, a, linha], [fim, b, linha], [ini, b, linha]]; n = [0, 0, 1]; }
  return { grupo: b > 0.01 && a >= -0.01 ? 'parede-sup' : 'base', tipo: 'parede', kind, v, n };
}

// funde células (índices da grade, largura W) em retângulos
function retangulos(cells, W) {
  const usados = new Set();
  const out = [];
  for (const k of [...cells].sort((p, q) => p - q)) {
    if (usados.has(k)) continue;
    const i = k % W, j = (k - i) / W;
    let w = 1;
    while (i + w < W && cells.has(k + w) && !usados.has(k + w)) w++;
    let h = 1;
    for (;;) {
      let ok = true;
      for (let t = 0; t < w; t++) { const kk = k + t + h * W; if (!cells.has(kk) || usados.has(kk)) { ok = false; break; } }
      if (!ok) break;
      h++;
    }
    for (let s = 0; s < h; s++) for (let t = 0; t < w; t++) usados.add(k + t + s * W);
    out.push({ i, j, w, h });
  }
  return out;
}

// Dijkstra simples (grafo pequeno): devolve distâncias e predecessores
function dijkstra(n, adj, origem, custo) {
  const dist = new Array(n).fill(Infinity);
  const prev = new Array(n).fill(-1);
  const feito = new Uint8Array(n);
  dist[origem] = 0;
  const heap = [[0, origem]];
  while (heap.length) {
    const [d, v] = heapPop(heap);
    if (feito[v]) continue;
    feito[v] = 1;
    for (const e of adj[v]) {
      const u = e.a === v ? e.b : e.a;
      const nd = d + custo(e);
      if (nd < dist[u]) { dist[u] = nd; prev[u] = v; heapPush(heap, [nd, u]); }
    }
  }
  return { dist, prev };
}

function heapPush(h, x) {
  h.push(x);
  let i = h.length - 1;
  while (i > 0) { const p = (i - 1) >> 1; if (h[p][0] <= h[i][0]) break; [h[p], h[i]] = [h[i], h[p]]; i = p; }
}
function heapPop(h) {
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
