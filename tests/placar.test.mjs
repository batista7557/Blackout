// Placar (Tab): contadores de abates/mortes no núcleo e montarPlacar (dados puros, sem DOM)
import test from 'node:test';
import assert from 'node:assert/strict';
import { nova, agente, cenario } from './util.mjs';
import { montarPlacar } from '../src/sab/placar.js';

function duelo() {
  const p = nova(3);
  cenario(p, { manter: ['A1', 'D1'] });
  return { p, a: agente(p, 'A1'), d: agente(p, 'D1') };
}

test('placar: abate de inimigo conta abate para o autor e morte para o alvo', () => {
  const { p, a, d } = duelo();
  p.dano(d, 9999, a, 'fuzil');
  assert.equal(a.abates, 1); assert.equal(a.mortesProprias, 0);
  assert.equal(d.abates, 0); assert.equal(d.mortesProprias, 1);
  const pl = montarPlacar(p, null);
  assert.equal(pl.times.atk.abates, pl.times.def.mortes);
});

test('placar: morte sem autor (mina) e fogo amigo não pontuam abate', () => {
  const { p, a, d } = duelo();
  p.dano(a, 9999, null, 'mina');
  assert.equal(a.mortesProprias, 1);
  assert.ok(p.agentes.every((x) => x.abates === 0));
  const d2 = agente(p, 'D2'); d2.vivo = true; d2.protegidoAte = 0; d2.hp = d2.hpMax;
  p.dano(d2, 9999, d, 'fuzil'); // mesmo time
  assert.equal(d.abates, 0);
});

test('placar: morte por objeto (torreta) soma a morte e nenhum abate', () => {
  const { p, a } = duelo();
  const torreta = p.objetos.find((o) => o.tipo === 'torreta');
  p.dano(a, 9999, torreta, 'torreta');
  assert.equal(a.mortesProprias, 1);
  assert.ok(p.agentes.every((x) => x.abates === 0));
});

test('placar: abates e mortes não zeram no respawn', () => {
  const { p, a, d } = duelo();
  p.dano(d, 9999, a, 'fuzil');
  p.dano(a, 9999, d, 'fuzil');
  assert.equal(a.abates, 1); assert.equal(a.mortesProprias, 1);
  for (let i = 0; i < 200 && !a.vivo; i++) p.passo();
  assert.ok(a.vivo, 'A1 reapareceu');
  assert.equal(a.abates, 1); assert.equal(a.mortesProprias, 1);
});

test('placar: abates de um time = mortes do outro (sem armadilhas)', () => {
  const { p, a, d } = duelo();
  for (let i = 0; i < 3; i++) {
    d.vivo = true; d.hp = d.hpMax; d.protegidoAte = 0; p.dano(d, 9999, a, 'fuzil');
    a.vivo = true; a.hp = a.hpMax; a.protegidoAte = 0; p.dano(a, 9999, d, 'fuzil');
  }
  d.vivo = true; d.hp = d.hpMax; d.protegidoAte = 0; p.dano(d, 9999, a, 'fuzil');
  const pl = montarPlacar(p, null);
  assert.equal(pl.times.atk.abates, 4); assert.equal(pl.times.def.mortes, 4);
  assert.equal(pl.times.def.abates, 3); assert.equal(pl.times.atk.mortes, 3);
});

test('montarPlacar: 5+5 linhas, ordem estável, humano marcado, determinístico', () => {
  const { p, a, d } = duelo();
  p.dano(d, 9999, a, 'fuzil');
  const pl = montarPlacar(p, a.id);
  assert.equal(pl.times.atk.linhas.length, 5); assert.equal(pl.times.def.linhas.length, 5);
  assert.equal(pl.times.atk.linhas[0].nome, 'A1'); // mais abates primeiro
  const ids = pl.times.atk.linhas.slice(1).map((l) => l.id);
  assert.deepEqual(ids, [...ids].sort((x, y) => x - y)); // empates por id
  const marcados = [...pl.times.atk.linhas, ...pl.times.def.linhas].filter((l) => l.humano);
  assert.equal(marcados.length, 1); assert.equal(marcados[0].nome, 'A1');
  assert.equal(JSON.stringify(montarPlacar(p, a.id)), JSON.stringify(pl));
  // sem vazar: o time inimigo não mostra vida
  assert.equal(pl.times.def.linhas[0].hp, null); assert.notEqual(pl.times.atk.linhas[0].hp, null);
  // assistindo: tudo visível
  assert.notEqual(montarPlacar(p, null).times.def.linhas[0].hp, null);
  assert.equal(pl.humanoId, a.id);
  assert.ok(pl.spots.total > 0);
});

test('montarPlacar: não altera a partida (determinismo preservado)', () => {
  const x = nova(5), y = nova(5);
  for (let i = 0; i < 300; i++) { x.passo(); montarPlacar(x, 0); y.passo(); }
  assert.equal(JSON.stringify(x.eventos), JSON.stringify(y.eventos));
});

// ---------------------------------------------------------------- assistências
import { htmlPlacar } from '../src/sab/placar.js';

function trio() {
  const p = nova(3);
  cenario(p, { manter: ['A1', 'A2', 'D1', 'D2'] });
  return { p, a1: agente(p, 'A1'), a2: agente(p, 'A2'), d1: agente(p, 'D1'), d2: agente(p, 'D2') };
}
const reviver = (x) => { x.vivo = true; x.hp = x.hpMax; x.protegidoAte = 0; };

test('assistência: A2 fere D1 e A1 mata -> A2 ganha 1, A1 não', () => {
  const { p, a1, a2, d1 } = trio();
  p.dano(d1, 40, a2, 'fuzil'); p.dano(d1, 9999, a1, 'fuzil');
  assert.equal(a2.assistencias, 1); assert.equal(a1.assistencias, 0); assert.equal(a1.abates, 1); assert.equal(a2.abates, 0);
});

test('assistência: dano abaixo do mínimo não conta; no mínimo conta', () => {
  const { p, a1, a2, d1 } = trio();
  const m = p.R.placar.minAssist;
  p.dano(d1, m - 1, a2, 'fuzil'); p.dano(d1, 9999, a1, 'fuzil');
  assert.equal(a2.assistencias, 0);
  reviver(d1); p.dano(d1, m, a2, 'fuzil'); p.dano(d1, 9999, a1, 'fuzil');
  assert.equal(a2.assistencias, 1);
});

test('assistência: dano fora da janela não conta', () => {
  const { p, a1, a2, d1 } = trio();
  p.dano(d1, 40, a2, 'fuzil');
  p.t += p.R.placar.janelaAssist + 1;
  p.dano(d1, 9999, a1, 'fuzil');
  assert.equal(a2.assistencias, 0);
});

test('assistência: torreta, drone, mina e laser não geram assistência; abate por objeto/armadilha não gera a ninguém', () => {
  const { p, a1, d1 } = trio();
  const torreta = p.objetos.find((o) => o.tipo === 'torreta');
  p.dano(a1, 40, torreta, 'torreta'); p.dano(a1, 40, null, 'mina'); p.dano(a1, 15, null, 'laser'); // A1 quase morto por objetos/armadilhas
  assert.ok(a1.vivo);
  p.dano(a1, 9999, d1, 'fuzil'); // D1 mata A1: o dano da torreta/mina/laser não rende assistência
  assert.ok(p.agentes.every((x) => x.assistencias === 0));
  // objeto (do time atacante) fere D2 e A1 mata: sem assistência a ninguém
  const { p: q, a1: b1, a2: b2, d1: e1 } = trio();
  const drone = { ent: 'objeto', tipo: 'drone', time: 'atk', id: 999, nome: 'drone', x: 0, y: 0, z: 0 };
  q.dano(e1, 40, drone, 'drone'); q.dano(e1, 9999, b1, 'fuzil');
  assert.ok(q.agentes.every((x) => x.assistencias === 0));
  // abate por objeto: alvo ferido por A2, morto por torreta/mina -> ninguém
  reviver(e1); q.dano(e1, 40, b2, 'fuzil'); q.dano(e1, 9999, drone, 'drone');
  reviver(e1); q.dano(e1, 40, b2, 'fuzil'); q.dano(e1, 9999, null, 'mina');
  assert.ok(q.agentes.every((x) => x.assistencias === 0 && (x.id === b1.id ? x.abates === 1 : x.abates === 0)));
});

test('assistência: fogo amigo (mesmo time do morto) não gera assistência', () => {
  const { p, a1, d1, d2 } = trio();
  p.dano(d1, 40, d2, 'fuzil'); p.dano(d1, 9999, a1, 'fuzil');
  assert.equal(d2.assistencias, 0);
});

test('assistência: dois assistentes ganham 1 cada; o mesmo agente ferindo duas vezes ganha só 1', () => {
  const { p, a1, a2, d1 } = trio();
  const a3 = agente(p, 'A3'); reviver(a3);
  p.dano(d1, 20, a2, 'fuzil'); p.dano(d1, 20, a2, 'fuzil'); p.dano(d1, 30, a3, 'fuzil'); p.dano(d1, 9999, a1, 'fuzil');
  assert.equal(a2.assistencias, 1); assert.equal(a3.assistencias, 1); assert.equal(a1.assistencias, 0);
});

test('assistência: dano acumulado de vários golpes pequenos soma para o mínimo', () => {
  const { p, a1, a2, d1 } = trio();
  p.dano(d1, 15, a2, 'fuzil'); p.dano(d1, 15, a2, 'fuzil'); p.dano(d1, 9999, a1, 'fuzil');
  assert.equal(a2.assistencias, 1);
});

test('assistência: registro zera ao morrer e no respawn (dano antigo não vale)', () => {
  const { p, a1, a2, d1 } = trio();
  p.dano(d1, 40, a2, 'fuzil'); p.dano(d1, 9999, a2, 'fuzil'); // A2 ferira e matou: sem assistência a si
  assert.equal(a2.assistencias, 0);
  assert.deepEqual(d1.danoDe, {});
  // dano em D1 morto não registra
  p.dano(d1, 40, a1, 'fuzil'); assert.deepEqual(d1.danoDe, {});
  // novo ciclo: D1 reaparece de verdade e só A1 mata
  for (let i = 0; i < 200 && !d1.vivo; i++) { p.t += 0.1; if (p.t >= d1.reaparecerEm) break; }
  d1.reaparecerEm = p.t; p.passo(); assert.ok(d1.vivo, 'D1 reapareceu');
  d1.protegidoAte = 0;
  p.dano(d1, 9999, a1, 'fuzil');
  assert.equal(a2.assistencias, 0);
});

test('assistência: assistências não zeram no respawn do assistente', () => {
  const { p, a1, a2, d1 } = trio();
  p.dano(d1, 40, a2, 'fuzil'); p.dano(d1, 9999, a1, 'fuzil');
  p.dano(a2, 9999, null, 'mina');
  assert.equal(a2.assistencias, 1);
  a2.reaparecerEm = p.t; p.passo();
  assert.ok(a2.vivo); assert.equal(a2.assistencias, 1);
});

test('montarPlacar/htmlPlacar: assistências por linha e por time, sem NaN/undefined', () => {
  const { p, a1, a2, d1 } = trio();
  p.dano(d1, 40, a2, 'fuzil'); p.dano(d1, 9999, a1, 'fuzil');
  const pl = montarPlacar(p, a1.id);
  for (const t of ['atk', 'def']) {
    assert.equal(pl.times[t].assistencias, pl.times[t].linhas.reduce((s, l) => s + l.assistencias, 0));
    assert.ok(pl.times[t].linhas.every((l) => Number.isInteger(l.assistencias)));
  }
  assert.equal(pl.times.atk.assistencias, 1);
  assert.equal(pl.times.atk.linhas[0].nome, 'A1'); // abate primeiro
  assert.equal(pl.times.atk.linhas[1].nome, 'A2'); // depois assistência
  const html = htmlPlacar(pl);
  assert.ok(!/NaN|undefined/.test(html)); assert.match(html, /Assist/);
});

test('assistência: janela deslizante - lacuna >8 s entre golpes do mesmo autor reinicia a soma', () => {
  const { p, a1, a2, d1 } = trio();
  p.dano(d1, 20, a2, 'fuzil'); p.t += 9; p.dano(d1, 20, a2, 'fuzil');
  p.dano(d1, 9999, a1, 'fuzil');
  assert.equal(a2.assistencias, 0);
});

test('assistência: janela deslizante - golpes de 10 a cada 7 s somando 30 contam', () => {
  const { p, a1, a2, d1 } = trio();
  p.dano(d1, 10, a2, 'fuzil'); p.t += 7; p.dano(d1, 10, a2, 'fuzil'); p.t += 7; p.dano(d1, 10, a2, 'fuzil');
  p.dano(d1, 9999, a1, 'fuzil');
  assert.equal(a2.assistencias, 1);
});
