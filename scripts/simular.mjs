// Simula partidas bot contra bot sem gráficos e resume os resultados.
// Uso: npm run simular            (20 partidas)
//      npm run simular -- 100      (100 partidas)
//      npm run simular -- 1 --log  (uma partida, com o registro de eventos)
//      npm run simular -- 400 --regra=recuo.ativo=false   (muda uma regra; repetível; valor em JSON)
//      npm run simular -- 400 --json                       (resumo como objeto JSON, para comparar rodadas)
import { REGRAS } from '../src/sab/regras.js';
import { MAPA } from '../src/sab/mapa-dados.js';
import { construirMapa } from '../src/sab/mapa.js';
import { Partida } from '../src/sab/partida.js';

const args = process.argv.slice(2);
const N = Number(args.find((a) => /^\d+$/.test(a)) ?? 20);
const mostrarLog = args.includes('--log');
const semente0 = Number(args.find((a) => a.startsWith('--seed='))?.slice(7) ?? 1);
const json = args.includes('--json');

// --regra=caminho=valor: copia as regras e muda uma chave (ex.: recuo.ativo=false, objetos.drone.hp=60)
const regras = structuredClone(REGRAS);
for (const a of args.filter((x) => x.startsWith('--regra='))) {
  const [caminho, ...resto] = a.slice(8).split('=');
  const bruto = resto.join('=');
  let valor; try { valor = JSON.parse(bruto); } catch { valor = bruto; }
  const chaves = caminho.split('.');
  let o = regras;
  for (const c of chaves.slice(0, -1)) { if (o[c] == null || typeof o[c] !== 'object') { console.error('Regra inexistente:', caminho); process.exit(1); } o = o[c]; }
  if (!(chaves.at(-1) in o)) { console.error('Regra inexistente:', caminho); process.exit(1); }
  o[chaves.at(-1)] = valor;
}

const mapa = construirMapa(MAPA);
if (mapa.erros.length) { console.error('Mapa com erros:', mapa.erros); process.exit(1); }

const res = [];
const t0 = performance.now();
for (let i = 0; i < N; i++) {
  const p = new Partida(mapa, MAPA, { seed: semente0 + i, regras });
  while (!p.fim) p.passo();
  if (mostrarLog) for (const e of p.eventos) console.log(`${fmt(e.t).padStart(6)}  ${e.texto}`);
  res.push({
    seed: p.seed, ...p.fim, mortes: { ...p.mortes }, sabotados: p.spots.filter((s) => s.estado === 'sabotado').length,
    sabotagens: p.stats.sabotagens, reparos: p.stats.reparos, coberturas: p.stats.coberturas, entradas: p.stats.entradas, causas: p.stats.causas,
    recuos: p.stats.recuos, recuosSobreviveu: p.stats.recuosSobreviveu, feridos: p.stats.feridos, feridosSalvos: p.stats.feridosSalvos, duelos: p.stats.duelos, detectado: p.stats.detectado, detCausa: p.stats.detCausa, detSoma: p.stats.detSoma, passosOuvidos: p.stats.passosOuvidos, viradas: p.stats.viradas, emboscadas: p.stats.emboscadas, emboscadasPor: p.stats.emboscadasPor,
    objetos: p.objetos.filter((o) => !o.vivo).map((o) => o.tipo), minas: p.armadilhas.filter((a) => !a.ativa).length,
  });
}
const ms = performance.now() - t0;

const soma = (f) => res.reduce((s, r) => s + f(r), 0);
const media = (f) => soma(f) / res.length;
const vitAtk = res.filter((r) => r.vencedor === 'atk').length;
if (json) {
  const duelos = Object.fromEntries(somaMapas(res.map((r) => r.duelos)));
  console.log(JSON.stringify({
    N, seed0: semente0, regras: args.filter((x) => x.startsWith('--regra=')), msPorPartida: ms / N,
    vitAtk, pctAtk: vitAtk / N, duracao: media((r) => r.t),
    mortesAtk: media((r) => r.mortes.atk), mortesDef: media((r) => r.mortes.def),
    sabotados: media((r) => r.sabotados), sabotagens: media((r) => r.sabotagens), reparos: media((r) => r.reparos),
    recuos: media((r) => r.recuos), recuosSobreviveu: media((r) => r.recuosSobreviveu),
    feridos: media((r) => r.feridos), feridosSalvos: media((r) => r.feridosSalvos),
    passosOuvidos: media((r) => r.passosOuvidos), viradas: media((r) => r.viradas), emboscadas: media((r) => r.emboscadas), emboscadasPor: Object.fromEntries(somaMapas(res.map((r) => r.emboscadasPor))),
    entradas: Object.fromEntries(somaMapas(res.map((r) => r.entradas))), detectado: Object.fromEntries(somaMapas(res.map((r) => r.detectado))), detCausa: somaAninhado(res.map((r) => r.detCausa)), detSoma: somaAninhado(res.map((r) => r.detSoma)), duelos,
  }, null, 1));
  process.exit(0);
}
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
const nRec = soma((r) => r.recuos);
if (nRec) console.log(`Recuos por partida: ${(nRec / N).toFixed(2)} · sobreviveu ${soma((r) => r.recuosSobreviveu)}/${nRec} (${Math.round((soma((r) => r.recuosSobreviveu) / nRec) * 100)}%)`);
const nFer = soma((r) => r.feridos);
console.log(`Feridos (cruzaram o limite de vida) por partida: ${(nFer / N).toFixed(2)} · salvos ${soma((r) => r.feridosSalvos)}/${nFer} (${Math.round((soma((r) => r.feridosSalvos) / (nFer || 1)) * 100)}%)`);
const ent = Object.fromEntries(somaMapas(res.map((r) => r.entradas))), det = Object.fromEntries(somaMapas(res.map((r) => r.detectado)));
console.log(`Detectados antes do spot, por entrada: ${Object.keys(ent).map((k) => `${k} ${det[k] ?? 0}/${ent[k]} (${Math.round(((det[k] ?? 0) / ent[k]) * 100)}%)`).join(', ')}`);
const dc = somaAninhado(res.map((r) => r.detCausa)), ds = somaAninhado(res.map((r) => r.detSoma));
for (const k of Object.keys(ent)) { const n = det[k] ?? 0; console.log(`  1ª detecção ${k}: ${Object.entries(dc[k] ?? {}).map(([c, v]) => `${c} ${v}`).join(', ')} · a ${((ds[k]?.dist ?? 0) / (n || 1)).toFixed(1)} m do spot, ${((ds[k]?.seg ?? 0) / (n || 1)).toFixed(0)} s após entrar`); }
console.log(`Emboscadas (patrulha segura espera de corredor) por partida: ${media((r) => r.emboscadas).toFixed(2)} (por motivo, total: ${linha(somaMapas(res.map((r) => r.emboscadasPor)))})`);
console.log(`Passos ouvidos (pistas) por partida: ${media((r) => r.passosOuvidos).toFixed(1)} · âncora virou o olhar ${media((r) => r.viradas).toFixed(1)}x`);
// duelos: quem abateu quem, por estado (abatedor>abatido). Mostra o que cada situação rende.
const duelos = somaMapas(res.map((r) => r.duelos));
console.log('Duelos (abatedor>abatido, abates por partida):');
for (const [k, v] of duelos.slice(0, 14)) console.log(`  ${k.padEnd(28)} ${(v / N).toFixed(2)}`);

function fmt(t) { return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`; }
function pct(n) { return `${Math.round((n / N) * 100)}%`; }
function somaAninhado(l) { const o = {}; for (const x of l) for (const [k, v] of Object.entries(x ?? {})) { o[k] ??= {}; for (const [c, n] of Object.entries(v)) o[k][c] = (o[k][c] ?? 0) + n; } return o; }
function conta(l) { const m = new Map(); for (const x of l) m.set(x, (m.get(x) ?? 0) + 1); return [...m].sort((a, b) => b[1] - a[1]); }
function somaMapas(l) { const m = new Map(); for (const o of l) for (const [k, v] of Object.entries(o)) m.set(k, (m.get(k) ?? 0) + v); return [...m].sort((a, b) => b[1] - a[1]); }
function linha(pares) { return pares.map(([k, v]) => `${k} ${v}`).join(', ') || '—'; }
