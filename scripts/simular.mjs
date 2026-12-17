// Simula partidas bot contra bot sem gráficos e resume os resultados.
// Uso: npm run simular            (20 partidas)
//      npm run simular -- 100      (100 partidas)
//      npm run simular -- 1 --log  (uma partida, com o registro de eventos)
import { MAPA } from '../src/sab/mapa-dados.js';
import { construirMapa } from '../src/sab/mapa.js';
import { Partida } from '../src/sab/partida.js';

const args = process.argv.slice(2);
const N = Number(args.find((a) => /^\d+$/.test(a)) ?? 20);
const mostrarLog = args.includes('--log');
const semente0 = Number(args.find((a) => a.startsWith('--seed='))?.slice(7) ?? 1);

const mapa = construirMapa(MAPA);
if (mapa.erros.length) { console.error('Mapa com erros:', mapa.erros); process.exit(1); }

const res = [];
const t0 = performance.now();
for (let i = 0; i < N; i++) {
  const p = new Partida(mapa, MAPA, { seed: semente0 + i });
  while (!p.fim) p.passo();
  if (mostrarLog) for (const e of p.eventos) console.log(`${fmt(e.t).padStart(6)}  ${e.texto}`);
  res.push({
    seed: p.seed, ...p.fim, mortes: { ...p.mortes }, sabotados: p.spots.filter((s) => s.estado === 'sabotado').length,
    sabotagens: p.stats.sabotagens, reparos: p.stats.reparos, coberturas: p.stats.coberturas, entradas: p.stats.entradas, causas: p.stats.causas,
    objetos: p.objetos.filter((o) => !o.vivo).map((o) => o.tipo), minas: p.armadilhas.filter((a) => !a.ativa).length,
  });
}
const ms = performance.now() - t0;

const soma = (f) => res.reduce((s, r) => s + f(r), 0);
const media = (f) => soma(f) / res.length;
const vitAtk = res.filter((r) => r.vencedor === 'atk').length;
console.log(`\n${N} partidas em ${(ms / 1000).toFixed(1)} s (${(ms / N).toFixed(0)} ms cada)\n`);
console.log(`Vitórias: atacantes ${vitAtk} (${pct(vitAtk)}) · defensores ${N - vitAtk} (${pct(N - vitAtk)})`);
const motivos = conta(res.map((r) => r.motivo));
for (const [m, n] of motivos) console.log(`  ${m}: ${n}`);
console.log(`Duração média: ${fmt(media((r) => r.t))}`);
console.log(`Mortes por partida: atacantes ${media((r) => r.mortes.atk).toFixed(1)} · defensores ${media((r) => r.mortes.def).toFixed(1)}`);
console.log(`Spots sabotados no fim: ${media((r) => r.sabotados).toFixed(2)} de ${MAPA.spots.length} · sabotagens concluídas ${media((r) => r.sabotagens).toFixed(2)} · reparos ${media((r) => r.reparos).toFixed(2)}`);
console.log(`Idas para cobertura por partida: ${media((r) => r.coberturas).toFixed(1)}`);
console.log(`Minas detonadas: ${media((r) => r.minas).toFixed(2)} · objetos destruídos: ${linha(conta(res.flatMap((r) => r.objetos)))}`);
console.log(`Entradas usadas: ${linha(somaMapas(res.map((r) => r.entradas)))}`);
console.log(`Causas de morte: ${linha(somaMapas(res.map((r) => r.causas)))}`);

function fmt(t) { return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`; }
function pct(n) { return `${Math.round((n / N) * 100)}%`; }
function conta(l) { const m = new Map(); for (const x of l) m.set(x, (m.get(x) ?? 0) + 1); return [...m].sort((a, b) => b[1] - a[1]); }
function somaMapas(l) { const m = new Map(); for (const o of l) for (const [k, v] of Object.entries(o)) m.set(k, (m.get(k) ?? 0) + v); return [...m].sort((a, b) => b[1] - a[1]); }
function linha(pares) { return pares.map(([k, v]) => `${k} ${v}`).join(', ') || '—'; }
