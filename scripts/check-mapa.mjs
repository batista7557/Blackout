// Verifica o mapa em bloco do modo sabotagem e mostra métricas de deslocamento.
// Uso: npm run mapa      (sai com código 1 se houver erro)
import { MAPA } from '../src/sab/mapa-dados.js';
import { construirMapa } from '../src/sab/mapa.js';

const t0 = performance.now();
const m = construirMapa(MAPA);
const ms = performance.now() - t0;

const s = (v) => (Number.isFinite(v) ? `${v.toFixed(1)} s` : '—');
console.log(`${MAPA.nome}: ${m.faces.length} faces, ${m.nos.length} nós, ${m.arestas.length} arestas (${ms.toFixed(0)} ms)`);
console.log(`reaparecimento: ${m.reaparecerAtacante.length} pontos para atacantes (≥ ${MAPA.distMinReaparecer} m da base), ${m.reaparecerDefensor.length} para defensores\n`);

console.log('Tempo até cada ponto de sabotagem (andando, sem correr; atacante inclui abrir trancas)');
console.log('spot'.padEnd(26), 'atacante mín/méd/máx'.padEnd(28), 'defensor'.padEnd(10), 'entradas usadas');
for (const p of m.metricas.spots) {
  const ent = Object.entries(p.entradas).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ');
  console.log(p.nome.padEnd(26), `${s(p.atacante.min)} / ${s(p.atacante.media)} / ${s(p.atacante.max)}`.padEnd(28), s(p.defensor).padEnd(10), ent);
}
console.log('\nEntrada mais curta (soma de todos os spots × pontos de reaparecimento):');
for (const [k, v] of Object.entries(m.metricas.entradas)) console.log(`  ${k.padEnd(10)} ${v}`);

for (const a of m.avisos) console.log('AVISO:', a);
for (const e of m.erros) console.log('ERRO:', e);
console.log(m.erros.length ? `\n${m.erros.length} erro(s).` : '\nMapa OK.');
process.exit(m.erros.length ? 1 : 0);
