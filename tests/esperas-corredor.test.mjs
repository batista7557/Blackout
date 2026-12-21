// Item 5: esperas em corredores e anel (5b, 5c, 5d) + cache e escolha de tipo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nova, agente, cenario, colocar, rodar, mapaPronto } from './util.mjs';

const ids = (p, k) => (p.esperas[k] ?? []);

test('5b: espN/espW/espE têm esperas; cada lado do anel tem >=2; todas andáveis e com linha livre até o nó', () => {
  const p = nova(1), m = mapaPronto();
  for (const k of ['espN', 'espW', 'espE']) assert.ok(ids(p, k).length >= 1, k);
  for (const k of ['anelN', 'anelS', 'anelW', 'anelE']) assert.ok(ids(p, k).length >= 2, k);
  for (const k of ['espS1', 'espS2', 'srvW', 'genE', 'cofW', 'valE']) assert.equal(p.esperas[k], undefined, `${k} (curto) fica de fora`);
  for (const [k, lista] of Object.entries(p.esperas)) {
    for (const e of lista) {
      assert.ok(e.tipo === 'sala' || e.tipo === 'corredor');
      if (e.tipo !== 'corredor') continue;
      assert.ok(m.andavel(e.x, e.y, e.z, 0.45), `${k} andável`);
      assert.ok(m.linhaLivre(e.x, e.z, m.nos[e.no].x, m.nos[e.no].z, e.y), `${k} linha livre até o nó`);
      assert.ok(e.vigia.length >= 1);
    }
  }
  // cada canto do anel: ao menos uma espera que vigia >=2 portais
  for (const [k, canto] of [['anelN', [-25.5, -24]], ['anelN', [25.5, -24]], ['anelS', [-25.5, 24]], ['anelS', [25.5, 24]]]) {
    const perto = ids(p, k).filter((e) => Math.hypot(e.x - canto[0], e.z - canto[1]) < 4 && e.vigia.length >= 2);
    assert.ok(perto.length >= 1, `canto ${canto} de ${k}`);
  }
  // folga de portal: corredor-corredor 1 m, demais 3 m
  for (const e of ids(p, 'anelN')) for (const n of m.nos.filter((x) => x.tipo === 'portal' && x.areas.includes('anelN'))) {
    const min = n.areas.every((a) => /^(anel|esp|srv|gen|cof|val)/.test(a) && !['srvN', 'genN'].includes(a)) ? 1 : 3;
    assert.ok(Math.hypot(n.x - e.x, n.z - e.z) >= min, `portal ${n.id}`);
  }
});

test('corredores=false: nenhuma espera de corredor e as de sala continuam as mesmas; cache devolve o mesmo objeto', () => {
  const a = nova(1), b = nova(2, { 'espera.corredores': false }), c = nova(3);
  assert.ok(Object.values(b.esperas).every((l) => l.every((e) => e.tipo === 'sala')));
  for (const [k, l] of Object.entries(b.esperas)) assert.deepEqual(a.esperas[k], l, k);
  assert.equal(a.esperas, c.esperas, 'mesmo mapa e mesmas regras: cache');
  assert.notEqual(a.esperas, b.esperas);
});

// Cenário real: um atacante de verdade abre a porta (o núcleo cria a pista em #comecarAbrir) e um defensor de patrulha livre espera.
// porta: 'portaoS' (cadeado, nó 36 -> 23) ou 'portaW' (hack, nó 35 -> 24).
function cenarioPorta(porta = 'portaoS', mudancas = {}, noDef = 1) {
  const p = nova(1, mudancas);
  cenario(p, { manter: ['A1', 'D4'] });
  const a = agente(p, 'A1'), d = agente(p, 'D4');
  colocar(d, noDef); d.tarefa = null; d.proxDecisao = 0;
  colocar(a, porta === 'portaoS' ? 36 : 35);
  p.ir(a, porta === 'portaoS' ? 23 : 24);
  return { p, a, d };
}
const motivoPorta = { portaoS: 'cadeado sendo arrombado', portaW: 'porta sendo hackeada' };
const chegou = (d, lista) => d.espera && lista.includes(d.espera) && Math.hypot(d.x - d.espera.x, d.z - d.espera.z) < 1;

test('5c: atacante real arromba o portãoS (pista nasce na rampa) -> patrulha livre CHEGA a espera de corredor do anelS em <=8 s', () => {
  const { p, d } = cenarioPorta('portaoS');
  let pista = null, em = null;
  while (p.t < 8) {
    p.passo();
    pista ??= p.pistas.def.find((v) => v.motivo === 'cadeado sendo arrombado') ?? null;
    if (em === null && chegou(d, p.esperas.anelS)) em = p.t;
  }
  assert.ok(pista, 'o núcleo criou a pista do cadeado');
  assert.equal(p.mapa.areaEm(pista.x, pista.z, pista.y).id, 'rampaS', 'a pista nasce na rampa, não no anel');
  assert.ok(em !== null, 'chegou a uma espera do anelS');
  assert.equal(d.espera.tipo, 'corredor');
  assert.equal(p.stats.emboscadasPor['cadeado sendo arrombado'], 1);
});

test('5c: porta de metal hackeada (rampaW) também dispara emboscada', () => {
  const { p } = cenarioPorta('portaW', {}, 8);
  rodar(p, 8);
  assert.ok((p.stats.emboscadasPor['porta sendo hackeada'] ?? 0) >= 1, JSON.stringify(p.stats.emboscadasPor));
});

test('passos não disparam emboscada por padrão; com emboscadaPassos ligado, sim', () => {
  for (const [lig, esperado] of [[false, 0], [true, 1]]) {
    const p = nova(1, { 'espera.emboscadaPassos': lig });
    cenario(p, { manter: ['D4'] });
    const d = agente(p, 'D4'); colocar(d, 1); d.tarefa = null; d.proxDecisao = 0;
    p.pistas.def.push({ x: 0, y: -8, z: 25.5, t: p.t, motivo: 'passos', de: 0 });
    rodar(p, 3);
    assert.equal(p.stats.emboscadasPor.passos ?? 0, esperado, 'emboscadaPassos=' + lig);
  }
});

test('emboscada desligada (ou corredores desligados): a patrulha não vai para o corredor por causa da pista', () => {
  for (const m of [{ 'espera.emboscadaAtiva': false }, { 'espera.corredores': false }]) {
    const { p, d } = cenarioPorta('portaoS', m);
    rodar(p, 8);
    assert.equal(p.stats.emboscadas, 0);
    assert.ok(!d.emboscada);
  }
});

test('emboscada: segura `emboscada` s e depois solta; reaparecer zera o campo', () => {
  const { p, d } = cenarioPorta('portaoS', {}, 4);
  rodar(p, 2);
  assert.ok(d.emboscada);
  const ate = d.emboscada.ate;
  assert.ok(ate - p.t <= p.R.espera.emboscada + 1e-6);
  rodar(p, p.R.espera.emboscada + 2);
  assert.ok(!d.emboscada, 'terminou');
  d.emboscada = { espera: null, ate: 99 };
  d.vivo = false; d.reaparecerEm = p.t; rodar(p, 1);
  assert.equal(d.emboscada, null);
});

test('a âncora e o responder nunca usam espera de corredor (a cada passo, 3 sementes)', () => {
  for (const seed of [1, 2, 3]) {
    const p = nova(seed);
    while (!p.fim && p.t < 150) {
      p.passo();
      for (const a of p.agentes) if (a.vivo && a.espera && (a.papel !== 'patrulha' || a.tarefa?.tipo === 'responder')) assert.equal(a.espera.tipo, 'sala', `${a.nome} t=${p.t}`);
    }
  }
});

test('o cache de esperas é congelado (ninguém pode alterar o que é compartilhado)', () => {
  const p = nova(1);
  assert.ok(Object.isFrozen(p.esperas) && Object.isFrozen(p.esperas.anelS) && Object.isFrozen(p.esperas.anelS[0]) && Object.isFrozen(p.esperas.atrio[0]));
});

test('responder tira a patrulha da emboscada', () => {
  const { p, d } = cenarioPorta('portaoS');
  rodar(p, 2);
  assert.ok(d.emboscada);
  p.spots.find((x) => x.id === 'virus').progresso = 0.1; // sabotagem de verdade (senão o responder se cancela sozinho)
  p.pistas.def.push({ x: 0, y: -8, z: 0, t: p.t, motivo: 'sabotagem', spot: 'virus' });
  rodar(p, 1);
  assert.equal(d.tarefa?.tipo, 'responder');
  assert.equal(d.emboscada, null);
  assert.notEqual(d.espera?.tipo, 'corredor');
});

test('5d: simulação (30 partidas): emboscadas de PORTA > 0 em média, nenhuma de passos, e duelos "espera-corredor>*" aparecem', () => {
  let porta = 0, passos = 0, duelos = 0;
  for (let s = 1; s <= 30; s++) {
    const p = nova(s);
    while (!p.fim) p.passo();
    for (const [k, v] of Object.entries(p.stats.emboscadasPor)) { if (k === 'passos') passos += v; else porta += v; }
    for (const [k, v] of Object.entries(p.stats.duelos)) if (k.startsWith('espera-corredor>')) duelos += v;
  }
  assert.ok(porta / 30 > 0, `emboscadas de porta/partida ${porta / 30}`);
  assert.equal(passos, 0);
  assert.ok(duelos > 0, 'duelos espera-corredor');
});
