// 5a (valendo desde já): as esperas de SALA não podem mudar. Referência gerada por scripts/gerar-ref-esperas.mjs
// antes de qualquer mudança nas esperas (a calibração das âncoras, cap. 9, depende delas).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nova } from './util.mjs';

const r = (v) => Math.round(v * 1000) / 1000;

test('5a: esperas de sala idênticas à referência', () => {
  const ref = JSON.parse(readFileSync(new URL('./esperas-salas.ref.json', import.meta.url), 'utf8'));
  const p = nova(1);
  for (const [area, lista] of Object.entries(ref)) {
    const atual = (p.esperas[area] ?? []).filter((e) => !e.tipo || e.tipo === 'sala')
      .map((e) => ({ x: r(e.x), y: r(e.y), z: r(e.z), no: e.no, olhar: r(e.olhar), vigia: e.vigia, spot: e.spot, nota: r(e.nota) }));
    assert.deepEqual(atual, lista, area);
  }
});
