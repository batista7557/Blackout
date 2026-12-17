// Decisões dos bots: para onde ir e o que fazer. O combate (mirar e atirar em quem está à vista)
// é automático no núcleo (partida.js); aqui só entra a parte "tática".
//
// Atacantes: dois esquadrões, cada um com um spot-alvo; chegam, sabotam, passam para o próximo.
// Defensores:
//   Operador  — fica escondido no quartel e assume a torreta ou o drone pelo tablet quando há inimigos por perto
//   Âncoras   — guardam um par de spots cada
//   Patrulhas — circulam pela base e caçam o que o time sabe (câmeras, ruídos, alertas)
//   Comandante — manda alguém responder a cada alerta e reparar spots sabotados

const DECISAO = 0.5; // s entre decisões de um bot

export function iniciarBots(p) {
  const ids = p.spots.map((s) => s.id);
  for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(p.rand() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  p.cmdAtk = { ordem: ids, alvos: [] };
  p.cmdDef = {};
  const ancoras = p.agentes.filter((a) => a.papel === 'ancora');
  ancoras.forEach((a, i) => { a.guarda = p.spots.filter((_, k) => k % ancoras.length === i).map((s) => s.id); });
  for (const a of p.agentes) {
    a.proxDecisao = p.rand() * DECISAO;
    if (a.time === 'atk') a.esquadrao = a.k % 2;
    if (a.papel === 'operador') a.esconderijo = p.nav.maisProximo(0, -8, 17, (n) => n.areas.includes('quartel'));
  }
  comandantes(p);
}

export function atualizarBots(p) {
  if (p.tick % 5 === 0) comandantes(p);
  for (const a of p.agentes) {
    if (!a.vivo || a.humano) continue;
    if (a.alvo?.ent === 'agente' && p.t >= a.proxCobertura && (!a.acao || a.acao.tipo === 'sabotar' || a.acao.tipo === 'reparar')) taticaCombate(p, a);
    if (p.t < (a.escondidoAte ?? 0)) continue; // escondido: espera um pouco antes de voltar
    const ocioso = !a.caminho.length && !a.seg && !a.acao;
    if (p.t < a.proxDecisao && !ocioso) continue;
    a.proxDecisao = p.t + DECISAO;
    if (a.time === 'atk') atacante(p, a);
    else if (a.papel === 'operador') operador(p, a);
    else defensor(p, a);
  }
}

// ------------------------------------------------------------------ comandantes
function comandantes(p) {
  // atacantes: os dois primeiros spots que faltam, na ordem sorteada
  const resta = p.cmdAtk.ordem.filter((id) => p.spots.find((s) => s.id === id).estado !== 'sabotado');
  p.cmdAtk.alvos = [resta[0], resta[1] ?? resta[0]];

  // defensores: responder a alertas de sabotagem e reparar
  const def = p.agentes.filter((a) => a.vivo && a.time === 'def' && a.papel !== 'operador' && !a.humano);
  const livres = () => def.filter((a) => !a.tarefa && !a.alvo);
  for (const pista of p.pistas.def) {
    if (pista.motivo !== 'sabotagem' || pista.respondida) continue;
    pista.respondida = true;
    for (const a of maisPerto(livres(), pista, 2)) a.tarefa = { tipo: 'responder', spot: pista.spot, ate: p.t + 20 };
  }
  for (const s of p.spots) {
    if (s.estado !== 'sabotado' || s.reparos >= p.R.reparosPorSpot) continue;
    if (def.some((a) => a.tarefa?.tipo === 'reparar' && a.tarefa.spot === s.id)) continue;
    const [a] = maisPerto(livres(), s, 1);
    if (a) a.tarefa = { tipo: 'reparar', spot: s.id };
  }
}

// ------------------------------------------------------------------ combate: cobertura
// Em troca de tiros, procura um ponto perto de onde continue atirando com o corpo coberto.
// Com pouca vida, procura um ponto onde ninguém o veja e fica lá uns segundos.
function taticaCombate(p, a) {
  const C = p.R.cobertura;
  a.proxCobertura = p.t + C.intervalo * (0.8 + 0.4 * p.rand());
  if (a.manobra) return;
  const ameacas = a.visiveis.filter((b) => b.ent === 'agente' && b.vivo)
    .sort((u, v) => Math.hypot(u.x - a.x, u.z - a.z) - Math.hypot(v.x - a.x, v.z - a.z))
    .slice(0, 3).map((b) => ({ x: b.x, y: b.y + 1.6, z: b.z }));
  if (!ameacas.length) return;
  const fugir = a.hp < a.hpMax * C.vidaFugir;
  const c = p.buscarCobertura(a, ameacas, fugir ? 'esconder' : 'combater');
  if (!c) return;
  if (a.acao) a.acao = null; // larga a sabotagem/reparo para se proteger; volta depois
  soltar(a);
  p.irPonto(a, c, { manobra: true });
  p.stats.coberturas++;
  a.coberto = true;
  if (fugir) a.escondidoAte = p.t + 3 + p.rand() * 2;
}

// ------------------------------------------------------------------ posições de espera
// Ocupa uma posição de espera livre da lista (as melhores primeiro) e fica olhando para a porta que ela vigia.
function segurar(p, a, lista) {
  if (!lista?.length) return false;
  if (!(a.espera && lista.includes(a.espera))) {
    const livres = lista.filter((e) => !p.agentes.some((o) => o !== a && o.vivo && o.time === a.time && o.espera === e));
    if (!livres.length) return false;
    a.espera = livres[Math.floor(p.rand() * Math.min(3, livres.length))];
  }
  a.olhar = a.espera.olhar;
  a.coberto = false;
  p.irPonto(a, a.espera);
  return true;
}

function soltar(a) { a.espera = null; a.olhar = null; }

// ------------------------------------------------------------------ atacantes
function atacante(p, a) {
  if (a.alvo || a.acao?.tipo === 'abrir') return;
  const id = p.cmdAtk.alvos[a.esquadrao];
  const s = p.spots.find((x) => x.id === id);
  if (!s) return;
  if (a.acao?.tipo === 'sabotar') {
    if (a.acao.spot === s.id && s.estado !== 'sabotado') return;
    a.acao = null;
  }
  if (s.estado === 'sabotado') { soltar(a); p.ir(a, s.no); return; }
  // dois sabotam (o bônus de equipe vai até 2); os outros do esquadrão vigiam as portas da sala
  const sabotando = p.agentes.filter((o) => o !== a && o.vivo && o.time === 'atk' && o.acao?.tipo === 'sabotar' && o.acao.spot === s.id).length;
  const perto = Math.hypot(a.x - s.x, a.z - s.z) < 15 && Math.abs(a.y - s.y) < 1;
  if (sabotando >= 2 && perto && segurar(p, a, p.esperas[s.area])) return;
  soltar(a);
  if (p.noNo(a, s.no)) { p.parar(a); a.acao = { tipo: 'sabotar', spot: s.id }; return; }
  p.ir(a, s.no);
}

// ------------------------------------------------------------------ defensores
function defensor(p, a) {
  if (a.alvo || a.acao) return;
  const t = a.tarefa;
  if (t?.tipo === 'reparar') {
    const s = p.spots.find((x) => x.id === t.spot);
    if (s.estado !== 'sabotado' || s.reparos >= p.R.reparosPorSpot) a.tarefa = null;
    else if (p.noNo(a, s.no)) { p.parar(a); a.acao = { tipo: 'reparar', spot: s.id }; return; }
    else { soltar(a); p.ir(a, s.no); return; }
  }
  if (t?.tipo === 'responder') {
    // vai para a sala atacada e segura uma posição de onde vê o spot e as portas
    const s = p.spots.find((x) => x.id === t.spot);
    if (p.t > t.ate || (s.estado === 'intacto' && s.progresso === 0)) a.tarefa = null;
    else if (segurar(p, a, p.esperas[s.area])) return;
    else { p.ir(a, s.no); return; }
  }
  // caçar: patrulha vai atrás de qualquer pista; âncora só de inimigo visto bem perto (prefere segurar o ângulo)
  const alvo = a.papel === 'patrulha' ? interesse(p, a, Infinity, true) : interesse(p, a, 10, false);
  if (alvo) { soltar(a); p.ir(a, p.nav.maisProximo(alvo.x, alvo.y, alvo.z, (n) => n.y < -1)); return; }
  if (a.papel === 'ancora') {
    // segura uma posição de espera na sala de um dos spots que guarda; troca de sala de tempos em tempos
    const i = Math.floor(p.t / p.R.espera.troca + a.k) % a.guarda.length;
    const s = p.spots.find((x) => x.id === a.guarda[i]);
    if (!segurar(p, a, p.esperas[s.area])) p.ir(a, s.no);
    return;
  }
  // patrulha: anda pela base e às vezes para um tempo numa posição de espera
  if (a.espera && p.t < a.esperaAte) { segurar(p, a, [a.espera]); return; }
  const ocioso = !a.caminho.length && !a.seg && !a.pontoFinal;
  if (!ocioso && !a.espera) return;
  soltar(a);
  const salas = Object.keys(p.esperas);
  if (p.rand() < 0.45 && salas.length) {
    const lista = p.esperas[salas[Math.floor(p.rand() * salas.length)]];
    if (segurar(p, a, lista)) { a.esperaAte = p.t + 10 + p.rand() * 8; return; }
  }
  const base = p.nav.nosBase;
  p.ir(a, base[Math.floor(p.rand() * base.length)].id);
}

// posição mais próxima que o time conhece de um inimigo (visto ou suspeito), até `raio`
function interesse(p, a, raio, comPistas = true) {
  let melhor = null, md = raio;
  const considerar = (v, idade) => {
    if (p.t - v.t > idade || v.y > -0.5) return; // só dentro da base
    const d = Math.hypot(v.x - a.x, v.y - a.y, v.z - a.z);
    if (d < md) { md = d; melhor = v; }
  };
  for (const v of p.inimigos.def.values()) considerar(v, 6);
  if (comPistas) for (const v of p.pistas.def) considerar(v, 8);
  return melhor;
}

// ------------------------------------------------------------------ operador
function operador(p, a) {
  if (a.alvo) return;
  const ac = a.acao;
  if (ac?.tipo === 'tablet') {
    const o = ac.obj;
    if (!o.vivo) { p.sairTablet(a, 0); return; }
    const perto = conhecidoPerto(p, o, o.voa ? 60 : 24, 4);
    if (!perto) {
      a.tabletOcioso = (a.tabletOcioso ?? 0) + DECISAO;
      if (a.tabletOcioso > 6) p.sairTablet(a, 0);
    } else {
      a.tabletOcioso = 0;
      if (o.voa && !o.alvo) p.ir(o, p.nav.maisProximo(perto.x, perto.y, perto.z));
    }
    return;
  }
  if (!p.noNo(a, a.esconderijo)) { p.ir(a, a.esconderijo); return; }
  if (p.t < (a.tabletBloqueadoAte ?? 0)) return;
  const torreta = p.objetos.find((o) => o.vivo && o.tipo === 'torreta' && conhecidoPerto(p, o, 22, 3));
  if (torreta) { p.entrarTablet(a, torreta); return; }
  const drone = p.objetos.find((o) => o.vivo && o.tipo === 'drone' && conhecidoPerto(p, o, 60, 3));
  if (drone) p.entrarTablet(a, drone);
}

function conhecidoPerto(p, o, raio, idade) {
  let melhor = null, md = raio;
  for (const v of p.inimigos.def.values()) {
    if (p.t - v.t > idade) continue;
    const d = Math.hypot(v.x - o.x, v.y - o.y, v.z - o.z);
    if (d < md) { md = d; melhor = v; }
  }
  return melhor;
}

function maisPerto(lista, ponto, n) {
  return lista
    .map((a) => [a, Math.hypot(a.x - ponto.x, a.y - ponto.y, a.z - ponto.z)])
    .sort((u, v) => u[1] - v[1])
    .slice(0, n)
    .map(([a]) => a);
}
