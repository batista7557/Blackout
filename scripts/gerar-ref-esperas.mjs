// Gera tests/esperas-salas.ref.json: as posições de espera das SALAS (critério 5a: não podem mudar
// quando surgirem esperas de corredor). Rode só quando a mudança for intencional.
import { writeFileSync } from 'node:fs';
import { MAPA } from '../src/sab/mapa-dados.js';
import { construirMapa } from '../src/sab/mapa.js';
import { Partida } from '../src/sab/partida.js';

const p = new Partida(construirMapa(MAPA), MAPA, { seed: 1 });
const r = (v) => Math.round(v * 1000) / 1000;
const ref = {};
for (const [area, lista] of Object.entries(p.esperas)) {
  if (lista.some((e) => e.tipo && e.tipo !== 'sala')) continue;
  ref[area] = lista.map((e) => ({ x: r(e.x), y: r(e.y), z: r(e.z), no: e.no, olhar: r(e.olhar), vigia: e.vigia, spot: e.spot, nota: r(e.nota) }));
}
writeFileSync(new URL('../tests/esperas-salas.ref.json', import.meta.url), JSON.stringify(ref, null, 1));
console.log('salas:', Object.keys(ref).join(', '), '· esperas:', Object.values(ref).flat().length);
