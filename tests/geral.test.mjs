// Critérios gerais: G1 determinismo, G2 sem travamentos, G3 mapa válido
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { nova, detectorTravas } from './util.mjs';

function jogar(seed, mudancas = {}) {
  const p = nova(seed, mudancas);
  while (!p.fim) p.passo();
  return p;
}

test('G1: mesma semente duas vezes dá eventos idênticos (todas as mecânicas ligadas)', () => {
  for (const seed of [1, 7, 42]) {
    const a = jogar(seed), b = jogar(seed);
    assert.ok(a.eventos.length > 10);
    assert.equal(JSON.stringify(a.eventos), JSON.stringify(b.eventos), `semente ${seed}`);
    assert.equal(JSON.stringify(a.stats), JSON.stringify(b.stats), `stats, semente ${seed}`);
  }
});

test('G1: o núcleo não usa Math.random nem performance.now', async () => {
  const { readFileSync } = await import('node:fs');
  for (const f of ['partida.js', 'bots.js', 'navegacao.js']) {
    const src = readFileSync(new URL(`../src/sab/${f}`, import.meta.url), 'utf8');
    assert.ok(!/Math\.random|performance\.now|Date\.now/.test(src), f);
  }
});

test('G2: 0 travamentos em 30 partidas (sementes 1 a 30)', () => {
  const todos = [];
  for (let seed = 1; seed <= 30; seed++) {
    const p = nova(seed), d = detectorTravas(p);
    while (!p.fim) { p.passo(); d.passo(); }
    for (const t of d.travados) todos.push(`semente ${seed}: ${t}`);
  }
  assert.deepEqual(todos, []);
});

test('G3: npm run mapa termina com código 0', () => {
  const saida = execFileSync(process.execPath, [new URL('../scripts/check-mapa.mjs', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')], { encoding: 'utf8' });
  assert.match(saida, /Mapa OK/);
});
