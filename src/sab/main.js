// Visualizador do mapa em bloco do modo sabotagem.
// Câmera livre (voar) ou andar com o mesmo controle do jogo; sobreposições de navegação, rótulos e raio-x.
import * as THREE from 'three';
import { montarPlacar, htmlPlacar } from './placar.js';
import { MAPA } from './mapa-dados.js';
import { construirMapa } from './mapa.js';
import { Greybox } from './greybox.js';
import { Input } from '../input.js';
import { Player } from '../player.js';
import { Partida } from './partida.js';
import { VisualPartida } from './visual-partida.js';
import { Humano, usarEscada } from './humano.js';

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------- cena
const canvas = $('tela');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xa9b8c8);
scene.add(new THREE.HemisphereLight(0xe6eeff, 0x4a4038, 1.5));
const sol = new THREE.DirectionalLight(0xfff2dd, 1.4);
sol.position.set(-40, 80, 30);
scene.add(sol);

const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 1000);
camera.rotation.order = 'YXZ';
scene.add(camera);
const camTopo = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 500);
camTopo.position.set(0, 120, 0);
camTopo.lookAt(0, 0, 0);

// ---------------------------------------------------------------- mapa
const t0 = performance.now();
const mapa = construirMapa(MAPA);
const grey = new Greybox(scene, mapa, MAPA);
console.log(`mapa construído em ${(performance.now() - t0).toFixed(0)} ms`, mapa);

// ---------------------------------------------------------------- partida (bots)
const visual = new VisualPartida(scene);
const jogo = { p: null, pausado: false, vel: 1, acum: 0, seguir: -1, seed: 0, humano: false };
const VELOCIDADES = [0.25, 0.5, 1, 2, 4, 8];

function novaPartida(seed = Math.floor(Math.random() * 1e9), dificuldade = null) {
  if (jogo.humano) sairDoJogador();
  jogo.seed = seed;
  // a dificuldade só muda a mira dos bots contra o jogador humano; bot contra bot segue a habilidade base
  jogo.p = new Partida(mapa, MAPA, { seed, dificuldade });
  jogo.acum = 0;
  jogo.pausado = false;
  visual.montar(jogo.p);
  $('inicio').classList.add('oculto');
  $('hud').classList.remove('oculto');
  $('log').classList.remove('oculto');
  $('painel').classList.add('oculto');
  atualizarAjuda();
}

function avancarPartida(dt) {
  const p = jogo.p;
  if (!p) return;
  if (!jogo.pausado && !p.fim) {
    jogo.acum += dt * (jogo.humano ? 1 : jogo.vel); // jogando: sempre em tempo real
    let n = 0;
    while (jogo.acum >= p.R.tick && n++ < 200) { visual.antesDoPasso(); p.passo(); jogo.acum -= p.R.tick; }
  }
  visual.escala = estado.topo ? 4.5 * estado.zoomTopo : 1;
  visual.atualizar(p.fim ? 1 : Math.min(1, jogo.acum / p.R.tick), performance.now() / 1000);
}

function seguirProximo(dir) {
  const p = jogo.p;
  if (!p) return;
  const n = p.agentes.length;
  let i = jogo.seguir;
  for (let k = 0; k <= n; k++) {
    i = i + dir;
    if (i >= n) i = -1;
    if (i < -1) i = n - 1;
    if (i === -1 || p.agentes[i].vivo) break;
  }
  jogo.seguir = i;
  if (i === -1) { estado.pos.copy(camera.position); estado.yaw = camera.rotation.y; estado.pitch = camera.rotation.x; }
  else if (estado.modo === 'andar') alternarAndar();
}

const _alvo = new THREE.Vector3(), _atras = new THREE.Vector3();
function cameraSeguir(dt) {
  const a = jogo.p.agentes[jogo.seguir];
  const b = visual.posicaoBot(jogo.seguir);
  _alvo.set(b.x, b.y + 1.6, b.z);
  _atras.set(Math.sin(a.yaw) * 4.5, 2.2, Math.cos(a.yaw) * 4.5).add(_alvo);
  // não atravessar parede: aproxima a câmera se houver obstáculo
  const dir = _atras.clone().sub(_alvo);
  const dist = dir.length();
  const hit = grey.raycast(_alvo.clone(), dir.normalize(), dist);
  if (hit) _atras.copy(_alvo).addScaledVector(dir, Math.max(0.3, hit.distance - 0.3));
  camera.position.lerp(_atras, 1 - Math.exp(-dt * 8));
  camera.lookAt(_alvo);
}

// ---------------------------------------------------------------- controle
const input = new Input(canvas);
const player = new Player(camera, { bvh: grey.bvh }, input);
const estado = {
  modo: 'livre',          // livre | andar
  topo: false,
  raioX: false,
  zoomTopo: 1,
  centroTopo: new THREE.Vector2(0, 0),
  yaw: THREE.MathUtils.degToRad(0),
  pitch: -0.55,
  pos: new THREE.Vector3(0, 45, 95),
};

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

canvas.addEventListener('click', () => { if (!input.locked) input.lock(); });
input.onLockChange = (v) => $('inicio').classList.toggle('oculto', v || !!jogo.p);

// ---------------------------------------------------------------- jogador humano
const humano = new Humano({ scene, camera, input, mapa, dados: MAPA, grey, visual });
const CAMADAS_EDITOR = ['nav', 'rotulos', 'reaparecer', 'marcadores'];
let camadasAntes = null;
const PAPEIS_JOGAVEIS = [
  { papel: 'assalto', time: 'atk', titulo: 'Assalto', desc: 'Atacante. Fuzil e pistola. Equilibrado.' },
  { papel: 'hackeador', time: 'atk', titulo: 'Hackeador', desc: 'Atacante. Submetralhadora e pistola silenciada. Hackeia portas na metade do tempo e é mais rápido.' },
  { papel: 'ancora', time: 'def', titulo: 'Âncora', desc: 'Defensor. Escopeta e revólver. Mais vida, mais lento: segura as salas.' },
  { papel: 'patrulha', time: 'def', titulo: 'Patrulha', desc: 'Defensor. Fuzil e pistola. Caça os invasores pela base.' },
];

// dificuldade: quão rápido os bots reagem, viram, assentam a mira e quão certeiros são contra você (REGRAS.habilidade)
const DIFICULDADES = [
  { id: 'facil', titulo: 'Fácil', tecla: 'KeyF', k: 'F' },
  { id: 'normal', titulo: 'Normal', tecla: 'KeyN', k: 'N' },
  { id: 'dificil', titulo: 'Difícil', tecla: 'KeyD', k: 'D' },
];
let dificuldade = 'normal';
try { const salva = localStorage.getItem('sab.dificuldade'); if (DIFICULDADES.some((d) => d.id === salva)) dificuldade = salva; } catch { /* sem armazenamento */ }

function escolherDificuldade(id) {
  dificuldade = id;
  try { localStorage.setItem('sab.dificuldade', id); } catch { /* armazenamento bloqueado: vale só nesta sessão */ }
  for (const el of $('menuDificuldade').querySelectorAll('.dif')) el.classList.toggle('sel', el.dataset.id === id);
}

function montarMenu() {
  $('menuDificuldade').innerHTML = '<span>Bots:</span>' + DIFICULDADES.map((d) => `<span class="dif" data-id="${d.id}"><kbd>${d.k}</kbd> ${d.titulo}</span>`).join('');
  for (const el of $('menuDificuldade').querySelectorAll('.dif')) el.addEventListener('click', () => escolherDificuldade(el.dataset.id));
  escolherDificuldade(dificuldade);
  $('menuPapeis').innerHTML = PAPEIS_JOGAVEIS.map((x, i) => `
    <div class="papel ${x.time}" data-i="${i}"><div class="pt"><kbd>${i + 1}</kbd> ${x.titulo}</div><div class="pd">${x.desc}</div></div>`).join('');
  for (const el of $('menuPapeis').children) el.addEventListener('click', () => jogarComo(PAPEIS_JOGAVEIS[+el.dataset.i].papel));
}

function abrirMenu(v = true) {
  $('menuJogo').classList.toggle('oculto', !v);
  if (v) { mostrarPlacar(false); $('pausa').classList.add('oculto'); $('inicio').classList.add('oculto'); }
}

async function jogarComo(papel, { travar = true, seed } = {}) {
  if (travar) input.lock(); // precisa acontecer dentro do clique
  humano.audio.init();
  $('menuStatus').textContent = 'carregando armas…';
  await humano.carregar();
  $('menuStatus').textContent = '';
  novaPartida(seed, dificuldade);
  const a = jogo.p.agentes.find((x) => x.papel === papel);
  humano.iniciar(jogo.p, a);
  jogo.humano = true;
  jogo.seguir = -1;
  estado.topo = false; estado.raioX = false; grey.setRaioX(false);
  abrirMenu(false);
  for (const id of ['ajuda', 'painel', 'mira', 'local']) $(id).classList.add('oculto');
  // camadas de editor (rótulos, reaparecimentos, grafo, marcadores com posição de minas e câmeras) entregariam informação
  camadasAntes = Object.fromEntries(CAMADAS_EDITOR.map((k) => [k, grey.camadas[k].visible]));
  for (const k of CAMADAS_EDITOR) grey.camadas[k].visible = false;
  humano.setAspect(innerWidth / innerHeight);
  document.body.classList.add('jogando');
  // sem o mouse preso (o navegador recusou), começa pausado esperando um clique
  if (travar && !input.locked) { jogo.pausado = true; $('pausa').classList.remove('oculto'); }
}

function sairDoJogador() {
  humano.parar();
  jogo.humano = false;
  if (camadasAntes) for (const k of CAMADAS_EDITOR) grey.camadas[k].visible = camadasAntes[k];
  document.body.classList.remove('jogando');
  for (const id of ['ajuda', 'mira', 'local']) $(id).classList.remove('oculto');
  $('pausa').classList.add('oculto');
  estado.pos.copy(camera.position); estado.yaw = camera.rotation.y; estado.pitch = camera.rotation.x;
  if (input.locked) document.exitPointerLock?.();
}

addEventListener('resize', () => humano.setAspect(innerWidth / innerHeight));
montarMenu();

input.onLockChange = (v) => {
  if (!jogo.humano) { $('inicio').classList.toggle('oculto', v || !!jogo.p); return; }
  // jogando: soltar o mouse pausa a partida
  if (v) { jogo.pausado = false; $('pausa').classList.add('oculto'); abrirMenu(false); }
  else if (!jogo.p.fim) { jogo.pausado = true; if ($('menuJogo').classList.contains('oculto')) $('pausa').classList.remove('oculto'); }
};

function aleatorio(lista) { return lista[Math.floor(Math.random() * lista.length)]; }

function andarEm(x, y, z, yaw = 0) {
  estado.modo = 'andar';
  player.reset(new THREE.Vector3(x, y + 0.1, z));
  player.yaw = yaw;
  atualizarAjuda();
}

function alternarAndar() {
  if (estado.modo === 'andar') {
    estado.modo = 'livre';
    estado.pos.copy(camera.position);
    estado.yaw = player.yaw;
    estado.pitch = player.pitch;
    atualizarAjuda();
    return;
  }
  // pousa no chão abaixo da câmera livre
  const hit = grey.raycast(camera.position.clone(), new THREE.Vector3(0, -1, 0), 300);
  if (hit) andarEm(hit.point.x, hit.point.y, hit.point.z, estado.yaw);
  else { const [x, z] = aleatorio(mapa.reaparecerAtacante); andarEm(x, 0, z, Math.atan2(x, z)); }
}

addEventListener('keydown', (e) => {
  // menu de papéis
  if (!$('menuJogo').classList.contains('oculto')) {
    const n = Number(e.key);
    if (n >= 1 && n <= PAPEIS_JOGAVEIS.length) jogarComo(PAPEIS_JOGAVEIS[n - 1].papel);
    const d = DIFICULDADES.find((x) => x.tecla === e.code);
    if (d) escolherDificuldade(d.id);
    if (e.code === 'Escape' || e.code === 'KeyJ') abrirMenu(false);
    return;
  }
  if (e.code === 'KeyJ') {
    // também no meio do jogo: solta o mouse (a partida pausa) e abre o menu de papéis
    abrirMenu(true);
    if (input.locked) document.exitPointerLock?.();
    return;
  }
  // jogando: as teclas são do jogo (armas, E, minigame); fora do mouse preso só P/J/H valem
  if (jogo.humano && (input.locked || !['KeyP', 'KeyH'].includes(e.code))) return;
  switch (e.code) {
    case 'KeyV': alternarAndar(); break;
    case 'Digit1': { const [x, z] = aleatorio(mapa.reaparecerAtacante); andarEm(x, 0, z, Math.atan2(x, z)); break; } // olhando para a base
    case 'Digit2': { const [x, y, z] = aleatorio(mapa.reaparecerDefensor); andarEm(x, y, z, Math.PI); break; }
    case 'KeyN': grey.camadas.nav.visible = !grey.camadas.nav.visible; break;
    case 'KeyL': grey.camadas.rotulos.visible = !grey.camadas.rotulos.visible; break;
    case 'KeyR': grey.camadas.reaparecer.visible = !grey.camadas.reaparecer.visible; break;
    case 'KeyX': estado.raioX = !estado.raioX; grey.setRaioX(estado.raioX || estado.topo); break;
    case 'KeyM': estado.topo = !estado.topo; grey.setRaioX(estado.raioX || estado.topo); break;
    case 'KeyH': $('painel').classList.toggle('oculto'); break;
    case 'KeyP': novaPartida(); break;
    case 'KeyK': if (jogo.p) jogo.pausado = !jogo.pausado; break;
    case 'BracketRight': jogo.vel = VELOCIDADES[Math.min(VELOCIDADES.length - 1, VELOCIDADES.indexOf(jogo.vel) + 1)]; break;
    case 'BracketLeft': jogo.vel = VELOCIDADES[Math.max(0, VELOCIDADES.indexOf(jogo.vel) - 1)]; break;
    case 'KeyF': seguirProximo(e.shiftKey ? -1 : 1); break;
    case 'KeyG': if (jogo.p) { jogo.seguir = jogo.seguir === -1 ? 0 : -1; seguirProximo(0); } break;
    default: return;
  }
  atualizarAjuda();
});
addEventListener('wheel', (e) => {
  if (estado.topo) estado.zoomTopo = THREE.MathUtils.clamp(estado.zoomTopo * (e.deltaY > 0 ? 1.12 : 0.89), 0.2, 1.5);
}, { passive: true });

// ---------------------------------------------------------------- laço
const _f = new THREE.Vector3(), _r = new THREE.Vector3();
let ultimo = performance.now();

function quadro() {
  const agora = performance.now();
  const dt = Math.min(0.05, (agora - ultimo) / 1000);
  ultimo = agora;

  if (estado.topo) {
    // vista de cima: WASD move, roda do mouse dá zoom
    const v = 60 * estado.zoomTopo * dt;
    if (input.key('KeyW')) estado.centroTopo.y -= v;
    if (input.key('KeyS')) estado.centroTopo.y += v;
    if (input.key('KeyA')) estado.centroTopo.x -= v;
    if (input.key('KeyD')) estado.centroTopo.x += v;
    const meio = 108 * estado.zoomTopo, asp = innerWidth / innerHeight;
    camTopo.left = -meio * asp; camTopo.right = meio * asp; camTopo.top = meio; camTopo.bottom = -meio;
    camTopo.position.set(estado.centroTopo.x, 120, estado.centroTopo.y);
    camTopo.updateProjectionMatrix();
  } else if (jogo.humano) {
    humano.quadro(dt, input.locked && !jogo.p.fim);
    if (jogo.p.fim && input.locked) document.exitPointerLock?.();
  } else if (jogo.p && jogo.seguir >= 0) {
    if (!jogo.p.agentes[jogo.seguir].vivo) seguirProximo(1);
    if (jogo.seguir >= 0) cameraSeguir(dt);
  } else if (estado.modo === 'livre') {
    estado.yaw -= input.mouse.dx * 0.0022;
    estado.pitch = THREE.MathUtils.clamp(estado.pitch - input.mouse.dy * 0.0022, -1.55, 1.55);
    camera.rotation.set(estado.pitch, estado.yaw, 0);
    const vel = (input.key('ShiftLeft') ? 40 : 14) * dt;
    camera.getWorldDirection(_f);
    _r.crossVectors(_f, camera.up).normalize();
    if (input.key('KeyW')) estado.pos.addScaledVector(_f, vel);
    if (input.key('KeyS')) estado.pos.addScaledVector(_f, -vel);
    if (input.key('KeyD')) estado.pos.addScaledVector(_r, vel);
    if (input.key('KeyA')) estado.pos.addScaledVector(_r, -vel);
    if (input.key('Space') || input.key('KeyE')) estado.pos.y += vel;
    if (input.key('KeyQ') || input.key('KeyC')) estado.pos.y -= vel;
    camera.position.copy(estado.pos);
  } else {
    player.look(input.mouse.dx, input.mouse.dy);
    atualizarAndar(dt);
  }

  avancarPartida(dt);
  atualizarInfo();
  if (jogo.humano) {
    // jogador: mundo e depois a arma por cima (cena própria, sem misturar profundidade)
    renderer.autoClear = false;
    renderer.clear();
    renderer.render(scene, camera);
    humano.desenharArma(renderer);
  } else {
    renderer.autoClear = true;
    renderer.render(scene, estado.topo ? camTopo : camera);
  }
  input.endFrame();
  requestAnimationFrame(quadro);
}

function atualizarAndar(dt) {
  usarEscada(player, input, mapa.escadas);
  player.update(dt, true);
}

// ---------------------------------------------------------------- interface
function atualizarAjuda() {
  const on = (v) => (v ? '<b class="on">sim</b>' : 'não');
  $('ajuda').innerHTML = `
    <div><b>${estado.topo ? 'VISTA DE CIMA' : estado.modo === 'andar' ? 'ANDANDO' : 'CÂMERA LIVRE'}</b></div>
    <div><kbd>WASD</kbd> mover · ${estado.modo === 'livre' ? '<kbd>Espaço</kbd>/<kbd>Q</kbd> subir/descer · <kbd>Shift</kbd> rápido' : '<kbd>Shift</kbd> correr · <kbd>Espaço</kbd> pular · na escada: olhar para cima + <kbd>W</kbd> sobe'}</div>
    <div><kbd>V</kbd> voar/andar · <kbd>1</kbd> reaparecer atacante · <kbd>2</kbd> reaparecer defensor</div>
    <div><kbd>M</kbd> vista de cima ${on(estado.topo)} · <kbd>X</kbd> raio-x ${on(estado.raioX)} · <kbd>N</kbd> navegação ${on(grey.camadas.nav.visible)}</div>
    <div><kbd>L</kbd> rótulos ${on(grey.camadas.rotulos.visible)} · <kbd>R</kbd> reaparecimentos ${on(grey.camadas.reaparecer.visible)} · <kbd>H</kbd> painel</div>
    <div style="margin-top:4px"><b>JOGAR</b> <kbd>J</kbd> escolher papel e entrar na partida (você no lugar de um bot)</div>
    <div><b>PARTIDA</b> <kbd>P</kbd> ${jogo.p ? 'nova' : 'começar'} bot × bot${jogo.p ? ` · <kbd>K</kbd> pausa · <kbd>[</kbd><kbd>]</kbd> velocidade · <kbd>F</kbd> seguir bot (<kbd>Shift</kbd>+F volta) · <kbd>G</kbd> parar de seguir` : ''}</div>
    ${jogo.p ? '<div style="opacity:.8">rótulo: ⚙ sabotando · 🔧 reparando · 🔓 abrindo · 📱 tablet · ✹ atirando · ◢ em espera · ▣ em cobertura · » indo para cobertura</div>' : ''}`;
}

let ultimoInfo = 0;
function atualizarInfo() {
  const agora = performance.now();
  if (agora - ultimoInfo < 150) return;
  ultimoInfo = agora;
  if (jogo.p) atualizarHud();
  atualizarPlacar();
  const p = estado.modo === 'andar' ? player.position : camera.position;
  const area = mapa.areaEm(p.x, p.z, p.y);
  $('local').textContent = `${area ? area.nome : 'rocha'} · x ${p.x.toFixed(1)}  y ${p.y.toFixed(1)}  z ${p.z.toFixed(1)}`;
}

// Placar (Tab): segurar mostra, soltar esconde. O HTML só é gerado enquanto visível (atualizarInfo roda a cada 150 ms).
const placarEl = $('placarTab');
let placarVisivel = false;
function atualizarPlacar() {
  if (!placarVisivel || !jogo.p) return;
  placarEl.innerHTML = htmlPlacar(montarPlacar(jogo.p, jogo.humano ? humano.a.id : null));
}
function mostrarPlacar(v) {
  v = v && !!jogo.p && $('menuJogo').classList.contains('oculto');
  if (v === placarVisivel) return;
  placarVisivel = v;
  placarEl.classList.toggle('oculto', !v);
  if (v) atualizarPlacar();
}
addEventListener('keydown', (e) => {
  if (e.code !== 'Tab') return;
  e.preventDefault(); // o navegador não deve mover o foco
  mostrarPlacar(true);
});
addEventListener('keyup', (e) => { if (e.code === 'Tab') { e.preventDefault(); mostrarPlacar(false); } });
addEventListener('blur', () => mostrarPlacar(false));
document.addEventListener('pointerlockchange', () => { if (jogo.humano && !document.pointerLockElement) mostrarPlacar(false); });

const NOME_TIPO = { alerta: 'alerta', sabotado: 'sabotado', reparo: 'reparo', morteAtk: 'morteAtk', morteDef: 'morteDef', fim: 'fim' };
function atualizarHud() {
  const p = jogo.p;
  const resta = Math.max(0, p.R.duracao - p.t);
  const relogio = `${Math.floor(resta / 60)}:${String(Math.floor(resta % 60)).padStart(2, '0')}`;
  const spots = p.spots.map((s) => {
    const pct = s.estado === 'sabotado' ? (s.reparo > 0 ? `reparando ${Math.round(s.reparo * 100)}%` : 'SABOTADO') : s.progresso > 0 ? `${Math.round(s.progresso * 100)}%` : 'ok';
    return `<span class="spot ${s.estado}">${s.nome}<br><small>${pct}${s.reparos ? ' · reparado' : ''}</small></span>`;
  }).join('');
  const vivos = (t) => p.agentes.filter((a) => a.time === t && a.vivo).length;
  const seg = jogo.seguir >= 0 ? (() => { const a = p.agentes[jogo.seguir]; return ` · seguindo <b>${a.nome}</b> (${a.papel})`; })() : '';
  $('hud').innerHTML = `
    <div class="placar"><span class="atk">ATACANTES ${vivos('atk')}/5 vivos</span><span class="relogio">${relogio}</span><span class="def">DEFENSORES ${vivos('def')}/5 vivos</span></div>
    <div class="sub">baixas atacantes <b>${p.mortes.atk}/${p.R.nMortes}</b> · baixas defensoras <b>${p.mortes.def}</b> · velocidade ${jogo.vel}×${jogo.pausado ? ' · <b>PAUSADO</b>' : ''} · semente ${jogo.seed}${seg}</div>
    <div class="spots">${spots}</div>
    ${p.fim ? `<div class="fim ${p.fim.vencedor}">${p.fim.vencedor === 'atk' ? 'ATACANTES' : 'DEFENSORES'} VENCEM — ${p.fim.motivo}<br><small><kbd>J</kbd> jogar de novo · <kbd>P</kbd> só bots</small></div>` : ''}`;
  // jogando, só o que o seu time pode saber; assistindo, tudo
  const meu = jogo.humano ? humano.a.time : null;
  $('log').innerHTML = p.eventos.filter((e) => !meu || !e.para || e.para === meu).slice(-14).map((e) => {
    const t = `${Math.floor(e.t / 60)}:${String(Math.floor(e.t % 60)).padStart(2, '0')}`;
    return `<div class="ev ${NOME_TIPO[e.tipo] ?? ''}"><span>${t}</span> ${e.texto}</div>`;
  }).join('');
}

function montarPainel() {
  const s = (v) => (Number.isFinite(v) ? `${v.toFixed(0)} s` : '—');
  const linhas = mapa.metricas.spots.map((p) => `<tr><td>${p.nome}</td><td>${s(p.atacante.min)} · ${s(p.atacante.media)} · ${s(p.atacante.max)}</td><td>${s(p.defensor)}</td></tr>`).join('');
  const ent = Object.entries(mapa.metricas.entradas).map(([k, v]) => `${MAPA.entradas.find((e) => e.id === k).nome}: <b>${v}</b>`).join('<br>');
  const problemas = [...mapa.erros.map((e) => `<div class="erro">ERRO: ${e}</div>`), ...mapa.avisos.map((a) => `<div class="aviso">${a}</div>`)].join('');
  $('painel').innerHTML = `
    <h3>${MAPA.nome}</h3>
    <p>Tempo andando até cada ponto (atacante: mín · média · máx entre os ${mapa.reaparecerAtacante.length} pontos de reaparecimento, incluindo abrir trancas).</p>
    <table><tr><th>Spot</th><th>Atacante</th><th>Defensor</th></tr>${linhas}</table>
    <p>Entrada do caminho mais curto (spots × reaparecimentos):<br>${ent}</p>
    ${problemas || '<div class="ok">Mapa válido.</div>'}
    <p class="legenda"><span style="color:#ffd040">★ spot</span> · <span style="color:#ff8080">◉ câmera</span> · <span style="color:#ffb060">▲ torreta</span> · <span style="color:#80b0ff">✈ drone</span> · <span style="color:#ff4040">● mina / — laser</span> · <span style="color:#60ff80">⇣ entrada</span> · <span style="color:#e06060">○ reaparece atacante</span> · <span style="color:#6090ff">○ defensor</span></p>
    <p class="legenda">Navegação: branco andar · <span style="color:#ffa020">laranja rastejar</span> · <span style="color:#ffe040">amarelo escada</span> · <span style="color:#ff3030">vermelho tranca</span></p>`;
}

camera.position.copy(estado.pos);
montarPainel();
atualizarAjuda();
requestAnimationFrame(quadro);
// testes automatizados: simula o modo de andar em passos fixos, sem depender do FPS
const simular = (segundos) => { for (let t = 0; t < segundos; t += 1 / 60) atualizarAndar(1 / 60); return player.position.toArray(); };
// passo do modo jogador em tempo fixo, sem desenhar (testes automatizados)
const passoJogador = (segundos, dt = 1 / 30) => {
  for (let t = 0; t < segundos; t += dt) { humano.quadro(dt, true); avancarPartida(dt); input.endFrame(); }
};
window.__sab = { THREE, mapa, grey, estado, player, camera, renderer, scene, input, andarEm, simular, jogo, novaPartida, seguirProximo, atualizarHud, humano, jogarComo, passoJogador };
window.__pronto = true;
