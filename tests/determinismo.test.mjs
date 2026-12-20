// 0.4 — mesma semente duas vezes: eventos idênticos (usa as regras padrão, com todas as chaves `ativo` ligadas)
import test from 'node:test';
import assert from 'node:assert/strict';
import { nova, rodar } from './util.mjs';

test('determinismo: 60 s de partida repetidos dão os mesmos eventos', () => {
  const a = nova(11), b = nova(11);
  rodar(a, 60); rodar(b, 60);
  assert.equal(JSON.stringify(a.eventos), JSON.stringify(b.eventos));
  assert.equal(a.agentes.map((x) => `${x.x.toFixed(4)},${x.z.toFixed(4)},${x.hp}`).join('|'), b.agentes.map((x) => `${x.x.toFixed(4)},${x.z.toFixed(4)},${x.hp}`).join('|'));
});

test('determinismo: sementes diferentes divergem', () => {
  const a = nova(11), b = nova(12);
  rodar(a, 60); rodar(b, 60);
  assert.notEqual(JSON.stringify(a.eventos), JSON.stringify(b.eventos));
});
