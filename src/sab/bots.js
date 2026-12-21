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
    posturaBot(p, a);
    ouvirPassos(p, a);
    if (a.querRecuar) gatilhoRecuo(p, a); // evento: acabou de cruzar o limite de vida (uma vez, na hora)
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
    for (const a of maisPerto(livres(), pista, 2)) { a.tarefa = { tipo: 'responder', spot: pista.spot, ate: p.t + 20 }; largarEmboscada(a); }
  }
  for (const s of p.spots) {
    if (s.estado !== 'sabotado' || s.reparos >= p.R.reparosPorSpot) continue;
    if (def.some((a) => a.tarefa?.tipo === 'reparar' && a.tarefa.spot === s.id)) continue;
    const [a] = maisPerto(livres(), s, 1);
    if (a) { a.tarefa = { tipo: 'reparar', spot: s.id }; largarEmboscada(a); }
  }
}

// ------------------------------------------------------------------ combate: cobertura
// Em troca de tiros, procura um ponto perto de onde continue atirando com o corpo coberto.
// Com pouca vida, procura um ponto onde ninguém o veja e fica lá uns segundos.
function taticaCombate(p, a) {
  const C = p.R.cobertura;
  a.proxCobertura = p.t + C.intervalo * (0.8 + 0.4 * p.rand());
  const RC = p.R.recuo;
  const recuo = a.time === 'atk' && RC.ativo && a.hp < a.hpMax * RC.vida;
  if (a.manobra && !recuo) return;
  const ameacas = a.visiveis.filter((b) => b.ent === 'agente' && b.vivo)
    .sort((u, v) => Math.hypot(u.x - a.x, u.z - a.z) - Math.hypot(v.x - a.x, v.z - a.z))
    .slice(0, 3).map((b) => ({ x: b.x, y: b.y + 1.6, z: b.z }));
  if (!ameacas.length) return;
  if (recuo) {
    // quase pronto para concluir a sabotagem: não recua. Na prática o 1º tiro já cancelou a ação (dano) e, com alvo, a
    // sabotagem não progride: vira "fica parado no spot e briga"; ao acabar o combate o bot volta a sabotar.
    if (sabotagemQuaseNoFim(p, a)) return;
    recuar(p, a, ameacas);
    return;
  }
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

// ------------------------------------------------------------------ recuo
// sabotando (ou foi interrompido por um tiro há menos de 4 s) um spot com progresso >= terminarSabotagem?
function sabotagemQuaseNoFim(p, a) {
  const id = a.acao?.tipo === 'sabotar' ? a.acao.spot : (a.ultimaSab && p.t - a.ultimaSab.t < 4 ? a.ultimaSab.spot : null);
  const s = id && p.spots.find((x) => x.id === id);
  return !!s && s.progresso >= p.R.recuo.terminarSabotagem && s.estado !== 'sabotado';
}

// Gatilho por evento: `dano()` marcou `querRecuar` quando o atacante cruzou o limite. Recua UMA vez, agora; as
// reavaliações seguintes seguem o ritmo de `proxCobertura` (taticaCombate). Ameaças: o que ele vê, ou o autor do tiro.
function gatilhoRecuo(p, a) {
  const q = a.querRecuar;
  a.querRecuar = null;
  if (a.recuando || !p.R.recuo.ativo || a.humano || a.acao?.tipo === 'tablet') return;
  if (sabotagemQuaseNoFim(p, a)) return;
  let ameacas = a.visiveis.filter((b) => b.ent === 'agente' && b.vivo)
    .sort((u, v) => Math.hypot(u.x - a.x, u.z - a.z) - Math.hypot(v.x - a.x, v.z - a.z))
    .slice(0, 3).map((b) => ({ x: b.x, y: b.y + 1.6, z: b.z }));
  if (!ameacas.length && q.de) ameacas = [{ x: q.de.x, y: q.de.y + (q.de.agente ? 1.6 : 0.4), z: q.de.z }];
  if (!ameacas.length) return;
  a.proxCobertura = p.t + p.R.cobertura.intervalo * (0.8 + 0.4 * p.rand());
  recuar(p, a, ameacas);
}

// Atacante com pouca vida volta pela trilha por onde veio, até um nó (2 a 5 passos atrás) que as ameaças não vejam,
// e lá fica se regenerando (a regeneração mora no núcleo). Sem trilha, esconde-se na cobertura mais próxima.
function recuar(p, a, ameacas) {
  const RC = p.R.recuo;
  const naBase = a.y < -1;
  let escolhido = null;
  for (let k = RC.passosAtras[0]; k <= RC.passosAtras[1]; k++) {
    const i = a.trilha.length - 1 - k;
    if (i < 0) break;
    const n = p.mapa.nos[a.trilha[i]];
    if (naBase && n.y > -1) continue; // nunca recua para a superfície pela escada
    if (ameacas.every((t) => p.exposicaoEm(n.x, n.y, n.z, t) === 0)) { escolhido = { n, i }; break; }
  }
  let cobertura = null;
  if (!escolhido) {
    cobertura = p.buscarCobertura(a, ameacas, 'esconder');
    if (!cobertura) {
      // plano C: nem nó escondido nem cobertura. Foge pela trilha só para um nó MAIS LONGE de todas as ameaças do que
      // a posição atual (nunca em direção a elas); se não houver, fica e briga, sem recuar.
      const dMin = (x, z) => Math.min(...ameacas.map((t) => Math.hypot(t.x - x, t.z - z)));
      const atual = dMin(a.x, a.z);
      for (let k = RC.passosAtras[1]; k >= RC.passosAtras[0]; k--) {
        const i = a.trilha.length - 1 - k;
        if (i < 0) continue;
        const n = p.mapa.nos[a.trilha[i]];
        if (naBase && n.y > -1) continue;
        if (dMin(n.x, n.z) > atual + 1) { escolhido = { n, i }; break; }
      }
      if (!escolhido) return;
    }
  }
  if (!a.recuando) { a.recuando = { ate: p.t + RC.maxDur }; p.stats.recuos++; }
  soltar(a);
  a.acao = null;
  if (escolhido) { a.trilha.length = escolhido.i + 1; p.voltar(a, escolhido.n.id); }
  else { p.voltarAoNo(a); p.irPonto(a, cobertura, { manobra: true }); } // meia-volta, não avança até o nó da frente
  a.coberto = true;
}

// terminou o recuo? (vida recuperada, tempo, ou calmaria com aliado por perto)
function recuoTerminou(p, a) {
  const RC = p.R.recuo;
  if (a.hp >= a.hpMax * RC.regenAte - 1e-6 || p.t > a.recuando.ate) return true;
  // p.inimigos.atk é o conhecimento do TIME atacante (visto por qualquer um ou avisado), não só o que este bot vê
  for (const v of p.inimigos.atk.values()) if (p.t - v.t <= 4) return false;
  return p.agentes.some((o) => o !== a && o.vivo && o.time === 'atk' && Math.hypot(o.x - a.x, o.y - a.y, o.z - a.z) < 12);
}

// ------------------------------------------------------------------ postura e passos
// Atacante na base, perto do spot-alvo e sem contato recente: anda agachado (mais lento, passos de raio 4 em vez de 14).
// Qualquer alvo, recuo ou inimigo conhecido por perto: de pé de novo (reage e foge na velocidade normal).
function posturaBot(p, a) {
  const G = p.R.agachar;
  let agachar = false;
  if (p.R.passos.ativo && a.time === 'atk' && !a.voa && a.y < -1 && !a.alvo && !a.recuando) {
    const s = p.spots.find((x) => x.id === p.cmdAtk.alvos[a.esquadrao]);
    if (s && Math.abs(a.y - s.y) < 2 && Math.hypot(a.x - s.x, a.z - s.z) < G.distSpot) {
      agachar = true;
      for (const v of p.inimigos.atk.values()) {
        if (p.t - v.t <= G.semContato && Math.hypot(v.x - a.x, v.y - a.y, v.z - a.z) < G.distContato) { agachar = false; break; }
      }
    }
  }
  if (agachar) a.postura = 'agachado';
  else if (a.postura !== 'em_pe' && a.seg?.tipo !== 'rastejar') a.postura = 'em_pe';
}

// Âncora em espera que ouve passos (pista 'passos' recente e perto) vira o olhar para lá por `olharDur` s.
// Só `a.olhar` muda: a espera, o alvo e a decisão continuam os mesmos (a patrulha já caça pistas por `interesse`).
function ouvirPassos(p, a) {
  const PS = p.R.passos;
  if (!PS.ativo || a.papel !== 'ancora' || !a.espera || a.alvo || a.acao) return;
  if (a.ouvindo && p.t < a.ouvindo.ate) { a.olhar = a.ouvindo.yaw; return; }
  if (a.ouvindo) { a.ouvindo = null; a.olhar = a.espera.olhar; } // acabou de escutar: volta a vigiar a porta
  let melhor = null, md = PS.olharDist;
  for (const v of p.pistas.def) {
    if (v.motivo !== 'passos' || p.t - v.t > PS.pistaIdade) continue;
    const d = Math.hypot(v.x - a.x, v.y - a.y, v.z - a.z);
    if (d < md) { md = d; melhor = v; }
  }
  if (!melhor) return;
  const yaw = Math.atan2(-(melhor.x - a.x), -(melhor.z - a.z));
  a.ouvindo = { yaw, ate: p.t + PS.olharDur };
  a.olhar = yaw;
  p.stats.viradas++;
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
  a.olhar = a.ouvindo && p.t < a.ouvindo.ate ? a.ouvindo.yaw : a.espera.olhar;
  a.coberto = false;
  p.irPonto(a, a.espera);
  return true;
}

function soltar(a) { a.espera = null; a.olhar = null; }

// Tarefa nova (responder/reparar) cancela a emboscada e solta a espera de corredor (responder só usa esperas de sala).
function largarEmboscada(a) {
  a.emboscada = null;
  if (a.espera?.tipo === 'corredor') soltar(a);
}

// Chaves de `p.esperas` por tipo, em ordem fixa (a das áreas do mapa): nada de iterar objeto em ordem sorteada.
function chavesDeEspera(p, tipo) {
  p.chavesEspera ??= { sala: [], corredor: [] };
  if (!p.chavesEspera.feito) {
    for (const k of Object.keys(p.esperas)) p.chavesEspera[p.esperas[k][0].tipo === 'corredor' ? 'corredor' : 'sala'].push(k);
    p.chavesEspera.feito = true;
  }
  return p.chavesEspera[tipo];
}

// Emboscada (item 5): patrulha livre que sabe de uma porta sendo forçada ou de passos no anel vai a uma espera de corredor
// que vigia um portal perto da pista e fica lá `emboscada` s. Devolve true enquanto estiver emboscando (a patrulha não caça).
const PISTAS_PORTA = ['porta sendo hackeada', 'cadeado sendo arrombado'];
function emboscada(p, a) {
  const E = p.R.espera;
  if (!E.corredores || !E.emboscadaAtiva) return false;
  // gatilho: porta/cadeado; passos só com emboscadaPassos (A/B: o time já conhece o inimigo e a patrulha o caçaria de qualquer jeito)
  const gatilhos = E.emboscadaPassos ? [...PISTAS_PORTA, 'passos'] : PISTAS_PORTA;
  if (a.emboscada) {
    if (p.t < a.emboscada.ate && a.espera === a.emboscada.espera) { segurar(p, a, [a.espera]); return true; }
    a.emboscada = null;
    return false;
  }
  let pista = null;
  for (const v of p.pistas.def) {
    // sem teste de área: a pista de porta nasce na rampa (atacante ainda do lado de fora); decidem as distâncias abaixo
    if (!gatilhos.includes(v.motivo) || p.t - v.t > E.emboscadaIdade || v.y > -1) continue;
    if (!pista || v.t > pista.t) pista = v;
  }
  if (!pista) return false;
  let melhor = null, md = Infinity;
  for (const k of chavesDeEspera(p, 'corredor')) {
    for (const e of p.esperas[k]) {
      const d = Math.hypot(e.x - pista.x, e.z - pista.z);
      if (d >= E.emboscadaDist || d >= md || Math.abs(e.y - pista.y) > 1.5) continue;
      if (!e.vigia.some((id) => { const n = p.mapa.nos[id]; return Math.hypot(n.x - pista.x, n.z - pista.z) < E.emboscadaPortal; })) continue;
      if (p.agentes.some((o) => o !== a && o.vivo && o.time === a.time && o.espera === e)) continue;
      md = d; melhor = e;
    }
  }
  if (!melhor) return false;
  soltar(a);
  a.espera = melhor; // segurar() mantém a espera se ela estiver na lista
  a.emboscada = { espera: melhor, ate: p.t + E.emboscada };
  p.stats.emboscadas++;
  p.stats.emboscadasPor[pista.motivo] = (p.stats.emboscadasPor[pista.motivo] ?? 0) + 1;
  segurar(p, a, [melhor]);
  return true;
}

// ------------------------------------------------------------------ atacantes
function atacante(p, a) {
  if (a.recuando) {
    if (!recuoTerminou(p, a)) return; // recuando: não persegue o objetivo
    a.recuando = null;
    p.stats.recuosSobreviveu++;
  }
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
  if (a.papel === 'patrulha' && !a.tarefa && emboscada(p, a)) return;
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
  if (p.rand() < 0.45 && chavesDeEspera(p, 'sala').length) {
    // com esperas de corredor ligadas, `chanceCorredor` das paradas são num corredor/anel (um sorteio a mais só nesse caso)
    const E = p.R.espera;
    const chaves = chavesDeEspera(p, E.corredores && chavesDeEspera(p, 'corredor').length && p.rand() < E.chanceCorredor ? 'corredor' : 'sala');
    const lista = p.esperas[chaves[Math.floor(p.rand() * chaves.length)]];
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
