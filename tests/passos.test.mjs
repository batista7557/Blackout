// Item 2 — agachar e passos como ruído (critérios 2a, 2b, 2c, 2d)
import test from 'node:test';
import assert from 'node:assert/strict';
import { nova, agente, rodar, cenario, colocar } from './util.mjs';

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// anda `metros` (no plano) com A1 sozinho; devolve os ruídos 'passo' que ele fez e o tempo gasto
function caminhar(p, a1, metros) {
  const vistos = new Set(), passos = [];
  let andou = 0, t0 = p.t, x = a1.x, z = a1.z;
  while (andou < metros && p.t - t0 < 60) {
    p.passo();
    andou += Math.hypot(a1.x - x, a1.z - z); x = a1.x; z = a1.z;
    for (const r of p.ruidos) if (r.tipo === 'passo' && r.de === a1.id && !vistos.has(r)) { vistos.add(r); passos.push(r); }
  }
  return { passos, tempo: p.t - t0, andou };
}

function sozinho(mudancas = {}) {
  const p = nova(7, mudancas);
  cenario(p, { manter: ['A1'] });
  const a1 = agente(p, 'A1');
  colocar(a1, 40);
  a1.hp = 1e6; a1.hpMax = 1e6; // um laser no caminho não interessa aqui
  return { p, a1 };
}

test('2a: 23 m em pé = 9 a 11 passos de raio 14; agachado = raio 4 e ~1,8x o tempo', () => {
  const em = sozinho({ 'agachar.distSpot': 0 }); // nunca se agacha
  const rEm = caminhar(em.p, em.a1, 23);
  assert.ok(rEm.passos.length >= 9 && rEm.passos.length <= 11, `passos em pé: ${rEm.passos.length}`);
  assert.ok(rEm.passos.every((r) => r.raio === 14));
  assert.equal(em.a1.postura, 'em_pe');

  // distSpot enorme: o bot se agacha já (posturaBot) — testa a decisão do bot e o efeito no núcleo juntos
  const ag = sozinho({ 'agachar.distSpot': 1000 });
  const rAg = caminhar(ag.p, ag.a1, 23);
  assert.equal(ag.a1.postura, 'agachado');
  assert.ok(rAg.passos.length >= 9 && rAg.passos.length <= 11, `passos agachado: ${rAg.passos.length}`);
  assert.ok(rAg.passos.every((r) => r.raio === 4));
  const razao = rAg.tempo / rEm.tempo;
  assert.ok(razao > 1.65 && razao < 2.0, `razão de tempo ${razao.toFixed(2)}`);
});

test('2a: no duto (rastejando) não há ruído de passo', () => {
  const p = nova(7);
  cenario(p, { manter: ['A1'] });
  const a1 = agente(p, 'A1');
  colocar(a1, 25);
  a1.hp = 1e6; a1.hpMax = 1e6;
  p.ir(a1, 94);
  a1.escondidoAte = Infinity; // o bot não decide nada: só segue o caminho pedido
  let n = 0, rastejou = false;
  const vistos = new Set();
  while (a1.no !== 94 && p.t < 40) {
    p.passo();
    if (a1.postura === 'rastejando') rastejou = true;
    for (const r of p.ruidos) if (r.tipo === 'passo' && !vistos.has(r)) { vistos.add(r); n++; }
  }
  assert.equal(a1.no, 94, 'não atravessou o duto');
  assert.ok(rastejou, 'a postura não virou rastejando');
  assert.equal(n, 0);
});

test('2a: com passos.ativo=false não há ruído nem agachar (A/B)', () => {
  const { p, a1 } = sozinho({ 'passos.ativo': false, 'agachar.distSpot': 1000 });
  const r = caminhar(p, a1, 15);
  assert.equal(r.passos.length, 0);
  assert.equal(a1.postura, 'em_pe');
});

// D4 (patrulha) parada no nó dn; A1 parado no nó an. Devolve a partida; o ruído de passo é injetado pelo teste
function ouvinte(dn, an, mudancas = {}) {
  const p = nova(3, mudancas);
  cenario(p, { manter: ['A1', 'D4'] });
  const a1 = agente(p, 'A1'), d4 = agente(p, 'D4');
  colocar(d4, dn); colocar(a1, an);
  d4.escondidoAte = Infinity; a1.escondidoAte = Infinity; d4.protegidoAte = a1.protegidoAte = 0;
  a1.yaw = d4.yaw = 0;
  return { p, a1, d4 };
}
const passo = (p, a, raio) => p.ruidos.push({ x: a.x, y: a.y, z: a.z, raio, time: a.time, t: p.t, tipo: 'passo', de: a.id });
const passosEm = (p, de) => p.pistas.def.filter((q) => q.motivo === 'passos' && q.de === de.id);

test('2b: passo em pé a 10 m com visão livre vira pista em até 0,3 s; agachado ou atrás de parede, não', () => {
  // visão livre (átrio): nós 0 e 2, 9,9 m
  let { p, a1 } = ouvinte(0, 2);
  assert.ok(p.mapa.visao(a1.x, a1.y + 1.6, a1.z, p.agentes.find((x) => x.nome === 'D4').x, -6.4, p.agentes.find((x) => x.nome === 'D4').z));
  passo(p, a1, p.raioPasso(a1)); const t0 = p.t;
  while (p.t < t0 + 0.3 - 1e-9) p.passo();
  assert.equal(passosEm(p, a1).length, 1, 'em pé a 10 m: sem pista');

  // agachado (raio 4): nada
  ({ p, a1 } = ouvinte(0, 2));
  a1.postura = 'agachado';
  assert.equal(p.raioPasso(a1), 4);
  passo(p, a1, p.raioPasso(a1)); rodar(p, 0.4);
  assert.equal(passosEm(p, a1).length, 0, 'agachado a 10 m: pista inesperada');

  // em pé a 10,3 m atrás de parede (nós 8 e 85): raio efetivo 7
  ({ p, a1 } = ouvinte(8, 85));
  const d4 = agente(p, 'D4');
  assert.ok(dist(a1, d4) > 10, `distância ${dist(a1, d4)}`);
  assert.ok(!p.mapa.visao(a1.x, a1.y + 1.6, a1.z, d4.x, d4.y + 1.6, d4.z), 'cenário: há linha de visão');
  passo(p, a1, 14); rodar(p, 0.4);
  assert.equal(passosEm(p, a1).length, 0, 'atrás de parede a 10 m: pista inesperada');

  // atrás de parede, mas a 6 m (< 7): ouve
  ({ p, a1 } = ouvinte(43, 105));
  assert.ok(dist(a1, p.agentes.find((x) => x.nome === 'D4')) < 7);
  passo(p, a1, 14); rodar(p, 0.4);
  assert.equal(passosEm(p, a1).length, 1, 'atrás de parede a menos de 7 m deveria ouvir');
});

test('2b: andando de verdade, a pista aparece em até 0,3 s do primeiro passo à vista', () => {
  const { p, a1 } = ouvinte(0, 2);
  a1.hp = a1.hpMax = 1e6;
  p.ir(a1, 3); a1.manobra = true; // anda mesmo em combate (o defensor está à vista)
  let t1 = null, tp = null;
  while (p.t < 15 && tp == null) {
    p.passo();
    if (t1 == null) { const r = p.ruidos.find((x) => x.tipo === 'passo' && x.de === a1.id); if (r) t1 = r; }
    if (t1 && passosEm(p, a1).length) tp = p.t;
  }
  assert.ok(t1 && tp != null, 'sem passo ou sem pista');
  assert.ok(tp - t1.t <= 0.3 + 1e-9, `atraso ${tp - t1.t}`);
});

test('2c: no máximo uma pista de passos por emissor; a nova substitui a velha', () => {
  const { p, a1 } = ouvinte(0, 2);
  for (let i = 0; i < 6; i++) { passo(p, a1, 14); rodar(p, 0.4); a1.x += 0.3; }
  const l = passosEm(p, a1);
  assert.equal(l.length, 1);
  assert.ok(l[0].t > 1.5, 'não é a pista mais nova');
  assert.ok(Math.abs(l[0].x - a1.x) < 0.5);
});

test('2c: com dois emissores, uma pista por emissor', () => {
  const p = nova(3);
  cenario(p, { manter: ['A1', 'A2', 'D4'] });
  const [a1, a2, d4] = ['A1', 'A2', 'D4'].map((n) => agente(p, n));
  colocar(d4, 0); colocar(a1, 2); colocar(a2, 3);
  for (const x of [a1, a2, d4]) { x.escondidoAte = Infinity; x.protegidoAte = 0; }
  for (let i = 0; i < 5; i++) { passo(p, a1, 14); passo(p, a2, 14); rodar(p, 0.4); }
  assert.equal(p.pistas.def.filter((q) => q.motivo === 'passos').length, 2);
});

test('2d: âncora em espera ouve passos e vira o olhar para a pista em 0,6 s', () => {
  const p = nova(3);
  cenario(p, { manter: ['A1', 'D2'] });
  const a1 = agente(p, 'A1'), d2 = agente(p, 'D2'); // D2 = âncora
  assert.equal(d2.papel, 'ancora');
  const sala = Object.keys(p.esperas)[0];
  const esp = p.esperas[sala][0];
  colocar(d2, { x: esp.x, y: esp.y, z: esp.z, no: esp.no });
  d2.espera = esp; d2.olhar = esp.olhar; d2.yaw = esp.olhar; d2.livre = true;
  d2.escondidoAte = Infinity; d2.protegidoAte = 0;
  // A1 a ~8 m, em direção bem diferente da espera
  colocar(a1, p.mapa.nos.reduce((m, n) => (Math.abs(n.y - esp.y) < 0.1 && p.mapa.visao(esp.x, esp.y + 1.6, esp.z, n.x, n.y + 1.2, n.z) && Math.hypot(n.x - esp.x, n.z - esp.z) > 6 && Math.hypot(n.x - esp.x, n.z - esp.z) < 12 && Math.abs(Math.atan2(-(n.x - esp.x), -(n.z - esp.z)) - esp.olhar) > 1.2 ? n : m), p.mapa.nos[esp.no]).id);
  a1.escondidoAte = Infinity; a1.protegidoAte = 0;
  const alvoYaw = Math.atan2(-(a1.x - d2.x), -(a1.z - d2.z));
  const ang = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  assert.ok(ang(d2.yaw, alvoYaw) > 1.0, 'cenário: a espera já olhava para o atacante');
  passo(p, a1, 14);
  const t0 = p.t;
  // para no tick em que a âncora começa a escutar: nesse instante ainda não há alvo, então a virada é pelo som
  while (!d2.ouvindo && p.t < t0 + 0.6 - 1e-9) p.passo();
  assert.ok(d2.ouvindo, 'não começou a escutar em 0,6 s');
  assert.equal(d2.alvo, null, 'já estava em combate: a virada não prova o som');
  assert.equal(p.stats.viradas, 1);
  assert.ok(ang(d2.yaw, alvoYaw) <= (20 * Math.PI) / 180, `yaw a ${(ang(d2.yaw, alvoYaw) * 180 / Math.PI).toFixed(0)} graus da pista`);
  assert.equal(d2.espera, esp, 'saiu da espera');
  assert.equal(p.stats.viradas, 1);
});

test('2d: sem a mecânica (passos.ativo=false) a âncora não vira', () => {
  const p = nova(3, { 'passos.ativo': false });
  cenario(p, { manter: ['D2'] });
  const d2 = agente(p, 'D2');
  const esp = p.esperas[Object.keys(p.esperas)[0]][0];
  colocar(d2, { x: esp.x, y: esp.y, z: esp.z, no: esp.no });
  d2.espera = esp; d2.olhar = esp.olhar; d2.escondidoAte = Infinity;
  p.pistas.def.push({ x: esp.x + 5, y: esp.y, z: esp.z + 5, t: p.t, motivo: 'passos', de: 0 });
  rodar(p, 0.6);
  assert.equal(d2.ouvindo, null);
});

test('reaparecer zera postura, andado, ouvindo e detectado', () => {
  const p = nova(3);
  cenario(p, { manter: ['A1'] });
  const a1 = agente(p, 'A1');
  a1.postura = 'agachado'; a1.andado = 1.7; a1.detectado = true; a1.sabotou = true; a1.ouvindo = { yaw: 1, ate: 99 };
  a1.escondidoAte = Infinity;
  p.dano(a1, 1000, null, 'teste');
  while (!a1.vivo && p.t < 20) p.passo();
  assert.ok(a1.vivo);
  assert.equal(a1.postura, 'em_pe'); assert.equal(a1.andado, 0);
  assert.equal(a1.detectado, false); assert.equal(a1.sabotou, false); assert.equal(a1.ouvindo, null);
});

test('humano: moverHumano com o 3º argumento opcional define a postura do ruído', () => {
  const p = nova(3);
  cenario(p, { manter: ['A1'] });
  const a1 = agente(p, 'A1');
  p.tornarHumano(a1);
  const n = p.mapa.nos[40];
  p.moverHumano(a1, n.x, n.y, n.z, 0, false); // sem o argumento: continua funcionando
  assert.equal(a1.postura, 'em_pe');
  const raios = (extra, pos) => {
    p.ruidos.length = 0; a1.andado = 0;
    p.moverHumano(a1, n.x, n.y, n.z, 0, true, extra); p.passo();
    let x = n.x;
    for (let i = 0; i < 12; i++) { x += pos; p.moverHumano(a1, x, n.y, n.z, 0, true, extra); p.passo(); }
    return p.ruidos.filter((r) => r.tipo === 'passo').map((r) => r.raio);
  };
  assert.deepEqual(new Set(raios({}, 0.5)), new Set([14]));
  assert.deepEqual(new Set(raios({ postura: 'agachado' }, 0.5)), new Set([4]));
  assert.deepEqual(new Set(raios({ correndo: true }, 0.5)), new Set([22]));
});

test('humano no duto: passos silenciosos (rastejando pela área)', () => {
  const p = nova(3);
  cenario(p, { manter: ['A1'] });
  const a1 = agente(p, 'A1');
  p.tornarHumano(a1);
  const n = p.mapa.nos[93];
  p.moverHumano(a1, n.x, n.y, n.z, 0, true);
  assert.equal(p.posturaDe(a1), 'rastejando');
  assert.equal(p.raioPasso(a1), 0);
});

test('2e (detecção): stats.detectado conta o atacante visto antes de chegar ao spot, uma vez', () => {
  const p = nova(3);
  cenario(p, { manter: ['A1', 'D4'] });
  const a1 = agente(p, 'A1'), d4 = agente(p, 'D4');
  colocar(d4, 0); colocar(a1, 2);
  a1.entrouPor = 'duto';
  for (const x of [a1, d4]) { x.escondidoAte = Infinity; x.protegidoAte = 0; }
  rodar(p, 2);
  assert.equal(p.stats.detectado.duto, 1);
  rodar(p, 2);
  assert.equal(p.stats.detectado.duto, 1);
});

test('2e (causa): a primeira detecção registra a causa, a distância ao spot e o tempo; só uma vez', () => {
  const p = nova(3);
  cenario(p, { manter: ['A1', 'D4'] });
  const a1 = agente(p, 'A1'), d4 = agente(p, 'D4');
  colocar(d4, 0); colocar(a1, 2);
  a1.entrouPor = 'duto'; a1.entrouEm = p.t;
  for (const x of [a1, d4]) { x.escondidoAte = Infinity; x.protegidoAte = 0; }
  rodar(p, 3);
  assert.deepEqual(p.stats.detCausa.duto, { 'visão': 1 });
  assert.ok(p.stats.detSoma.duto.dist > 0 && p.stats.detSoma.duto.seg >= 0);
});

test('determinismo com custoRuido ligado', () => {
  const a = nova(11, { 'custoRuido.ativo': true }), b = nova(11, { 'custoRuido.ativo': true });
  rodar(a, 60); rodar(b, 60);
  assert.equal(JSON.stringify(a.eventos), JSON.stringify(b.eventos));
});
