// Item 1 — atacantes recuam com pouca vida (critérios 1a, 1b, 1c)
import test from 'node:test';
import assert from 'node:assert/strict';
import { nova, agente, rodar, cenario, colocar } from './util.mjs';

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// A1 no corredor norte (nó 40), com trilha vinda do anel; D4 parado no átrio a ~15 m, em linha reta
function duelo(mudancas = {}) {
  const p = nova(3, mudancas);
  cenario(p, { manter: ['A1', 'D4'] });
  const a1 = agente(p, 'A1'), d4 = agente(p, 'D4');
  colocar(a1, 40);
  a1.trilha = [57, 56, 55, 54, 6, 40];
  a1.hp = 30; a1.ultimoDano = p.t;
  a1.escondidoAte = p.t + 0.5; // sem decidir nada por 0,5 s: dá tempo de ver o defensor antes de andar para o objetivo
  a1.yaw = Math.PI; // olha para o sul (+z), em direção ao átrio
  a1.protegidoAte = p.t + 4; // para o teste: o duelo não mata o recuo antes de medir
  colocar(d4, { x: 0, y: -8, z: -6.2, no: 0 });
  d4.yaw = 0; d4.parado = true; d4.escondidoAte = Infinity; // D4 fica parado (não persegue)
  d4.proxCobertura = Infinity; d4.protegidoAte = p.t + 60;
  return { p, a1, d4 };
}

test('1a: atacante com 30% de vida que vê um defensor a 15 m recua pela trilha', () => {
  const { p, a1, d4 } = duelo();
  const d0 = dist(a1, d4);
  assert.ok(d0 > 14 && d0 < 16, `distância inicial ${d0}`);
  const trilha0 = [...a1.trilha];
  let t1 = null;
  while (p.t < 1.5 && t1 == null) { p.passo(); if (a1.recuando) t1 = p.t; }
  assert.ok(t1 != null, 'não começou a recuar em 1,5 s');
  while (p.t < t1 + 2 - 1e-9) p.passo(); // 2 s depois do INÍCIO do recuo
  assert.ok(dist(a1, d4) > d0, `distância não aumentou: ${dist(a1, d4)} vs ${d0}`);
  rodar(p, 4);
  assert.ok(trilha0.includes(a1.no) && !a1.seg, `parou fora da trilha (nó ${a1.no})`);
  assert.ok(a1.no !== 40, 'não saiu do lugar');
});

test('1a: com recuo.ativo=false não recua (comparação A/B)', () => {
  const { p, a1 } = duelo({ 'recuo.ativo': false });
  rodar(p, 3);
  assert.equal(a1.recuando, null);
});

test('1b: sabotando com progresso 0,9 não recua', () => {
  const p = nova(3);
  cenario(p, { manter: ['A1', 'D4'] });
  const a1 = agente(p, 'A1'), d4 = agente(p, 'D4');
  const spot = p.spots.find((s) => s.id === 'virus');
  colocar(a1, spot.no);
  a1.hp = 30; a1.protegidoAte = p.t + 4;
  a1.acao = { tipo: 'sabotar', spot: spot.id };
  spot.progresso = 0.9; spot.estado = 'sabotando';
  a1.yaw = Math.atan2(-(-12 - a1.x), 0); // olha para leste, onde fica o D4
  colocar(d4, 78); // -12,-15: a 3 m
  d4.yaw = Math.PI / 2; d4.protegidoAte = p.t + 60;
  rodar(p, 2);
  assert.ok(a1.alvo, 'o cenário precisa ter combate');
  assert.equal(a1.recuando, null);
  assert.equal(a1.acao?.tipo, 'sabotar');
});

test('1c: sem dano nem alvo, a vida sobe até 70% e não passa', () => {
  const p = nova(5);
  cenario(p, { manter: ['A1'] });
  const a1 = agente(p, 'A1');
  colocar(a1, 41);
  a1.hp = 30; a1.ultimoDano = p.t;
  a1.escondidoAte = Infinity; // parado: o bot não decide nada (senão cruzaria o laser do corredor)
  rodar(p, 5.5);
  assert.equal(a1.hp, 30, 'regenerou antes do atraso');
  rodar(p, 3);
  assert.ok(a1.hp > 30 && a1.hp < 70, `hp ${a1.hp}`);
  rodar(p, 8);
  assert.ok(Math.abs(a1.hp - 70) < 1e-6, `hp ${a1.hp}`);
  rodar(p, 10);
  assert.ok(Math.abs(a1.hp - 70) < 1e-6, `passou de 70%: ${a1.hp}`);
});

test('1c: defensores não regeneram', () => {
  const p = nova(5);
  cenario(p, { manter: ['D4'] });
  const d4 = agente(p, 'D4');
  d4.hp = 30; d4.ultimoDano = p.t;
  rodar(p, 15);
  assert.equal(d4.hp, 30);
});

test('1a: ferido por um tiro (evento), o recuo começa na hora e o primeiro passo é para trás', () => {
  // A1 está andando para o sul pelo corredor norte quando cruza 40% de vida: não pode terminar o trecho em direção ao inimigo
  const p = nova(3);
  cenario(p, { manter: ['A1', 'D4'] });
  const a1 = agente(p, 'A1'), d4 = agente(p, 'D4');
  colocar(a1, 41);
  a1.trilha = [57, 56, 55, 54, 6, 40, 41];
  a1.yaw = Math.PI;
  a1.escondidoAte = p.t + 0.3;
  colocar(d4, { x: 0, y: -8, z: -6.2, no: 0 });
  d4.yaw = 0; d4.escondidoAte = Infinity; d4.proxCobertura = Infinity; d4.protegidoAte = p.t + 60;
  a1.caminho = [42]; a1.destino = 42; // a meio de um trecho rumo ao inimigo
  rodar(p, 0.25);
  const z0 = a1.z;
  p.dano(a1, 65, d4, 'fuzil'); // 100 -> 35
  assert.ok(a1.querRecuar, 'o dano não marcou o gatilho');
  const t0 = p.t;
  while (!a1.recuando && p.t < t0 + 0.3) p.passo();
  assert.ok(a1.recuando, 'não recuou em até 0,3 s do tiro');
  rodar(p, 0.5);
  assert.ok(a1.z < z0, `começou avançando: z ${z0} -> ${a1.z}`);
});

test('1b (variante real): sem invulnerabilidade, sabotando com progresso 0,9 não recua mesmo ferido', () => {
  const p = nova(3);
  cenario(p, { manter: ['A1', 'D4'] });
  const a1 = agente(p, 'A1'), d4 = agente(p, 'D4');
  const spot = p.spots.find((s) => s.id === 'virus');
  colocar(a1, spot.no);
  a1.hp = 45; a1.acao = { tipo: 'sabotar', spot: spot.id };
  spot.progresso = 0.9; spot.estado = 'sabotando';
  a1.yaw = Math.PI / 2 * -1;
  colocar(d4, 78);
  d4.yaw = Math.PI / 2; d4.escondidoAte = Infinity; d4.proxCobertura = Infinity;
  let cruzou = false, ticksVivoDepois = 0;
  for (let i = 0; i < 40 && a1.vivo; i++) {
    p.passo();
    if (a1.hp < 40) cruzou = true;
    if (cruzou && a1.vivo) ticksVivoDepois++;
    assert.equal(a1.recuando, null, `recuou em t=${p.t.toFixed(1)}`);
  }
  assert.ok(cruzou, 'o cenário precisa ter cruzado o limite de vida');
  assert.ok(ticksVivoDepois >= 1, 'precisa de ao menos um tick vivo depois de cruzar');
});

test('escada: o recuo nunca leva o atacante da base para a superfície pela escada', () => {
  const p = nova(3);
  cenario(p, { manter: ['A1', 'D4'] });
  const a1 = agente(p, 'A1'), d4 = agente(p, 'D4');
  const sup = p.mapa.nos.find((n) => n.tipo === 'entrada' && n.entrada === 'bueiro');
  assert.ok(sup.y > -1);
  colocar(a1, 91); // esgoto, a base
  a1.trilha = [sup.id, 89, 90, 91]; // 2 passos atrás = 89 (poço, na base), 3 atrás = a superfície
  a1.hp = 30; a1.ultimoDano = p.t; a1.yaw = 0; a1.protegidoAte = p.t + 8;
  a1.escondidoAte = p.t + 0.5;
  colocar(d4, 89);
  d4.yaw = Math.PI; d4.escondidoAte = Infinity; d4.proxCobertura = Infinity; d4.protegidoAte = p.t + 60;
  const d0 = dist(a1, d4);
  for (let i = 0; i < 80; i++) {
    p.passo();
    assert.ok(a1.y < -1, `subiu: y=${a1.y} em t=${p.t.toFixed(1)}`);
    assert.ok(![...a1.caminho, a1.destino].includes(sup.id), 'a rota passa pela superfície');
    // o plano C não pode levar o atacante até o inimigo (o destino 89 é onde está o D4)
    if (a1.recuando) assert.notEqual(a1.destino, d4.no, 'recuou para a posição do inimigo');
    assert.ok(dist(a1, d4) > d0 - 1, `aproximou-se do inimigo: ${dist(a1, d4)} vs ${d0}`);
  }
});

test('reaparecer zera recuando, trilha, ultimoDano e querRecuar', () => {
  const p = nova(3);
  cenario(p, { manter: ['A1'] });
  const a1 = agente(p, 'A1');
  colocar(a1, 40);
  a1.escondidoAte = Infinity;
  a1.trilha = [57, 56, 55]; a1.recuando = { ate: 99 }; a1.querRecuar = { t: 0, de: null };
  p.dano(a1, 1000, null, 'teste');
  assert.ok(!a1.vivo && a1.ultimoDano === p.t);
  while (!a1.vivo && p.t < 20) p.passo();
  assert.ok(a1.vivo, 'não reapareceu');
  assert.equal(a1.recuando, null);
  assert.deepEqual(a1.trilha, []);
  assert.ok(a1.ultimoDano < 0);
  assert.equal(a1.querRecuar, null);
});

test('feridos: contados com recuo ligado ou desligado; salvo = chegou a regenAte ou viveu 15 s', () => {
  for (const ativo of [true, false]) {
    const p = nova(3, { 'recuo.ativo': ativo });
    cenario(p, { manter: ['A1'] });
    const a1 = agente(p, 'A1');
    colocar(a1, 41);
    a1.escondidoAte = Infinity;
    p.dano(a1, 65, null, 'teste'); // 100 -> 35
    assert.equal(p.stats.feridos, 1);
    assert.equal(!!a1.querRecuar, ativo); // o gatilho só existe com recuo ligado (sem ameaça conhecida, o bot não recua)
    rodar(p, 14);
    assert.equal(p.stats.feridosSalvos, ativo ? 1 : 0, `ativo=${ativo} aos 14 s`);
    rodar(p, 2);
    assert.equal(p.stats.feridosSalvos, 1);
  }
});
