import * as THREE from 'three';
import { RENDER, WEAPONS, CLASSES } from './config.js';
import { onProgress, loadManifest, loadOBJ } from './assets.js';
import { Input } from './input.js';
import { Audio } from './audio.js';
import { Level } from './level.js';
import { Player } from './player.js';
import { WeaponSystem } from './weapons.js';
import { Effects } from './effects.js';
import { Enemies } from './enemies.js';
import { Hud } from './hud.js';

const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);

// ---------- Renderer ----------
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.autoClear = false;
renderer.outputColorSpace = THREE.SRGBColorSpace;
let pixelScale = RENDER.pixelScale;

const scene = new THREE.Scene();
scene.background = new THREE.Color(RENDER.fogColor);
scene.fog = new THREE.Fog(RENDER.fogColor, RENDER.fogNear, RENDER.fogFar);
const camera = new THREE.PerspectiveCamera(RENDER.fov, 1, 0.05, 600);
camera.rotation.order = 'YXZ';
scene.add(camera);

// Luz de fim de tarde nublado
scene.add(new THREE.HemisphereLight(0x9fb0d0, 0x3a332c, 1.6));
const moon = new THREE.DirectionalLight(0xffd6a8, 1.7);
moon.position.set(-40, 60, 25);
scene.add(moon);
scene.add(new THREE.AmbientLight(0x404858, 0.6));

// ---------- Sistemas ----------
const input = new Input(canvas);
const audio = new Audio();
const level = new Level(scene);
const player = new Player(camera, level, input);
const weapons = new WeaponSystem(audio);
const effects = new Effects(scene);
const enemies = new Enemies(scene, level, effects, audio);
let hud;

function resize() {
  const w = Math.max(1, Math.floor(innerWidth * pixelScale));
  const h = Math.max(1, Math.floor(innerHeight * pixelScale));
  renderer.setSize(w, h, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  weapons.setAspect(innerWidth / innerHeight);
}
addEventListener('resize', resize);

// ---------- Estado do jogo ----------
const game = {
  state: 'loading', // loading | menu | playing | paused | dead
  wave: 0,
  score: 0,
  kills: 0,
  spawnQueue: [],
  spawnTimer: 0,
  intermission: 0,
  bloom: 0,
  time: 0,
};

player.onStep = (sprint) => audio.step(sprint);

enemies.onPlayerHit = (dmg) => {
  if (game.state !== 'playing') return;
  player.damage(dmg);
  hud.hurt(dmg);
  audio.hurt();
  if (!player.alive) gameOver();
};
enemies.onKill = (e) => {
  game.score += e.cfg.score;
  game.kills++;
  const d = e.group.position.distanceTo(player.position);
  audio.explosion(d);
};
const CALIBER_NAMES = { '9mm': '9mm', '38': '.38', '50ae': '.50 AE', '12g': 'calibre 12', rifle: '5.56', auto: '.45 ACP' };

enemies.onPickup = (kind, caliber) => {
  if (kind === 'health') {
    if (player.health >= player.maxHealth) return false;
    player.health = Math.min(player.maxHealth, player.health + 35);
    hud.message('<small>+35 VIDA</small>', 1);
  } else if (caliber === 'large' || !caliber) {
    weapons.addAmmo(1);
    hud.message('<small>+MUNIÇÃO (TODAS AS ARMAS)</small>', 1.2);
  } else {
    if (!weapons.addAmmoCaliber(caliber, 1.5)) return false; // calibre de outro kit: fica no chão
    hud.message(`<small>+MUNIÇÃO ${CALIBER_NAMES[caliber] ?? caliber}</small>`, 1.2);
  }
  audio.pickup();
  return true;
};

// caixa de munição: calibre de uma das armas do kit; às vezes a caixa grande (serve para tudo)
enemies.chooseCaliber = () => {
  if (Math.random() < 0.12) return 'large';
  const cals = weapons.weapons.map((w) => w.cfg.caliber);
  return cals[Math.floor(Math.random() * cals.length)];
};

// ---------- Tiro (hitscan) ----------
const _dir = new THREE.Vector3();
const _origin = new THREE.Vector3();
const _muzzle = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();

function currentSpread() {
  const cfg = weapons.current.cfg;
  let s = weapons.aiming ? cfg.aimSpread : cfg.spread;
  if (!player.onGround) s += 0.04;
  s += Math.min(0.03, player.horizontalSpeed * 0.004) * (weapons.aiming ? 0.3 : 1);
  return s + game.bloom;
}

weapons.onFire = (cfg) => {
  camera.updateMatrixWorld(true);
  camera.getWorldPosition(_origin);
  camera.getWorldDirection(_dir);
  _right.setFromMatrixColumn(camera.matrixWorld, 0);
  _up.setFromMatrixColumn(camera.matrixWorld, 1);
  weapons.muzzleWorld(camera, _muzzle);
  effects.muzzle(_muzzle);
  const spread = currentSpread();
  let anyHit = false, anyKill = false;
  for (let i = 0; i < cfg.pellets; i++) {
    // cone de dispersão uniforme no disco
    const r = Math.sqrt(Math.random()) * spread;
    const a = Math.random() * Math.PI * 2;
    const d = _dir.clone().addScaledVector(_right, Math.cos(a) * r).addScaledVector(_up, Math.sin(a) * r).normalize();
    const wHit = level.raycast(_origin, d, cfg.range);
    const eHit = enemies.raycast(_origin, d, wHit ? wHit.distance : cfg.range);
    let end;
    if (eHit) {
      end = eHit.point;
      const normal = d.clone().negate();
      effects.enemyHit(end, normal);
      const killed = enemies.damage(eHit.enemy, cfg.damage, end);
      anyHit = true;
      anyKill ||= killed;
    } else if (wHit) {
      end = wHit.point;
      effects.impact(end, wHit.normal);
    } else {
      end = _origin.clone().addScaledVector(d, cfg.range);
    }
    if (i < 3) effects.tracer(_muzzle, end);
  }
  if (anyHit) { hud.hitmarker(anyKill); audio.hit(anyKill); }
  game.bloom = Math.min(0.06, game.bloom + cfg.spread * 0.35);
};

// ---------- Ondas ----------
function startWave(n) {
  game.wave = n;
  const drones = 2 + n * 2;
  const heavies = Math.max(0, Math.floor((n - 1) / 2));
  const q = [];
  for (let i = 0; i < drones; i++) q.push('drone');
  for (let i = 0; i < heavies; i++) q.splice(Math.floor(Math.random() * (q.length + 1)), 0, 'heavy');
  game.spawnQueue = q;
  game.spawnTimer = 0.5;
  hud.message(`ONDA ${n}<small>${drones} drones${heavies ? ` + ${heavies} pesado${heavies > 1 ? 's' : ''}` : ''}</small>`, 3);
  audio.waveStart();
}

function updateWaves(dt) {
  if (game.spawnQueue.length) {
    game.spawnTimer -= dt;
    const maxAlive = 6 + game.wave;
    if (game.spawnTimer <= 0 && enemies.alive < maxAlive) {
      // ponto de surgimento longe da direção que o jogador olha, quando possível
      const pts = level.spawnPoints;
      const p = pts[Math.floor(Math.random() * pts.length)];
      enemies.spawn(game.spawnQueue.shift(), p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 4, 0, (Math.random() - 0.5) * 4)));
      game.spawnTimer = Math.max(0.35, 1.3 - game.wave * 0.08);
    }
  } else if (enemies.alive === 0 && game.intermission <= 0) {
    // onda concluída
    game.intermission = 5;
    if (game.wave > 0) {
      player.health = Math.min(player.maxHealth, player.health + 25);
      weapons.addAmmo(2);
      hud.message(`ONDA ${game.wave} CONCLUÍDA<small>+25 vida · munição reabastecida</small>`, 3.5);
    }
  }
  if (game.intermission > 0) {
    game.intermission -= dt;
    if (game.intermission <= 0) startWave(game.wave + 1);
  }
}

// ---------- Fluxo de jogo ----------
let selectedClass = CLASSES[0];

function newGame() {
  enemies.clear();
  player.reset(new THREE.Vector3(3, 0.1, 17), selectedClass);
  weapons.setLoadout(selectedClass.weapons);
  hud.setSlots(selectedClass.weapons.map((k) => WEAPONS[k].name));
  game.wave = 0; game.score = 0; game.kills = 0; game.spawnQueue = []; game.intermission = 2.5;
  $('result').classList.add('hidden');
}

function gameOver() {
  game.state = 'dead';
  document.exitPointerLock?.();
  $('result').innerHTML = `<h2>VOCÊ CAIU</h2>Onda <b>${game.wave}</b> · <b>${game.kills}</b> drones destruídos · <b>${game.score}</b> pontos`;
  $('result').classList.remove('hidden');
  $('play').textContent = 'JOGAR DE NOVO';
  $('classes').classList.remove('hidden');
  $('overlay').classList.remove('hidden');
  hud.show(false);
}

$('play').addEventListener('click', () => {
  audio.init();
  if (game.state === 'menu' || game.state === 'dead') newGame();
  input.lock();
});

input.onLockChange = (locked) => {
  if (locked) {
    game.state = 'playing';
    $('overlay').classList.add('hidden');
    $('classes').classList.add('hidden');
    hud.show(true);
  } else if (game.state === 'playing') {
    game.state = 'paused';
    $('play').textContent = 'CONTINUAR';
    $('overlay').classList.remove('hidden');
  }
};

addEventListener('keydown', (e) => {
  if (e.code === 'KeyP') { pixelScale = pixelScale < 1 ? 1 : RENDER.pixelScale; resize(); }
});

// ---------- Loop ----------
let last = performance.now();
let fpsAcc = 0, fpsFrames = 0, fpsShown = 0;

function frame() {
  const now = performance.now();
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  game.time += dt;
  fpsAcc += dt; fpsFrames++;
  if (fpsAcc > 0.5) { fpsShown = Math.round(fpsFrames / fpsAcc); fpsAcc = 0; fpsFrames = 0; }

  if (game.state === 'playing') {
    player.look(input.mouse.dx, input.mouse.dy);
    player.update(dt, !input.mouse.left);
    weapons.update(dt, input, player);
    enemies.update(dt, player, game.time);
    updateWaves(dt);
    game.bloom = Math.max(0, game.bloom - dt * 0.12);
  } else if (game.state !== 'loading') {
    // menu/pausa: câmera lenta girando se ainda não começou
    if (game.state === 'menu') {
      const t = game.time * 0.05;
      camera.position.set(Math.sin(t) * 26, 7, Math.cos(t) * 26);
      camera.lookAt(0, 2, 0);
    }
    weapons.update(0, input, player);
  }
  if (game.state !== 'loading') level.update(dt);
  effects.update(dt, renderer.domElement.height);
  level.sky?.position.copy(camera.position);

  if (hud && weapons.weapons.length && game.state !== 'loading') {
    hud.update(dt, {
      wave: game.wave, left: enemies.alive + game.spawnQueue.length, score: game.score,
      health: player.health, maxHealth: player.maxHealth,
      weapon: weapons.current, index: weapons.index, aiming: weapons.aiming,
      spread: currentSpread(), fps: fpsShown,
    });
  }

  renderer.clear();
  renderer.render(scene, camera);
  if ((game.state === 'playing' || game.state === 'paused') && weapons.weapons.length) {
    renderer.clearDepth();
    renderer.render(weapons.scene, weapons.camera);
  }
  input.endFrame();
  requestAnimationFrame(frame);
}

// ---------- Seleção de classe ----------
function selectClass(cls) {
  selectedClass = cls;
  for (const el of $('classes').children) el.classList.toggle('on', el.dataset.id === cls.id);
}

function buildClassMenu() {
  const box = $('classes');
  box.innerHTML = '';
  CLASSES.forEach((cls, i) => {
    const el = document.createElement('div');
    el.className = 'class';
    el.dataset.id = cls.id;
    const speed = Math.round((cls.speed - 1) * 100);
    el.innerHTML = `<div class="cname"><kbd>${i + 1}</kbd> ${cls.name}</div>
      <div class="kit">${cls.weapons.map((k) => `<span>${WEAPONS[k].name}</span>`).join('')}</div>
      <div class="stats"><span>VIDA <b>${cls.hp}</b></span><span>VELOC. <b>${speed > 0 ? '+' : ''}${speed}%</b></span></div>
      <div class="desc">${cls.desc}</div>`;
    el.addEventListener('click', () => selectClass(cls));
    el.addEventListener('dblclick', () => $('play').click());
    box.appendChild(el);
  });
  selectClass(selectedClass);
  addEventListener('keydown', (e) => {
    if (game.state !== 'menu' && game.state !== 'dead') return;
    const n = Number(e.key);
    if (n >= 1 && n <= CLASSES.length) selectClass(CLASSES[n - 1]);
  });
}

// caixas de munição PSX: normalizadas para ~40 cm, base no chão, centradas
async function loadAmmoModels(manifest) {
  const out = {};
  await Promise.all(Object.entries(manifest.ammo ?? {}).map(async ([cal, url]) => {
    const obj = await loadOBJ('assets/' + url);
    const box = new THREE.Box3().setFromObject(obj);
    const size = box.getSize(new THREE.Vector3());
    const s = (cal === 'large' ? 0.7 : 0.55) / Math.max(size.x, size.y, size.z);
    const c = box.getCenter(new THREE.Vector3());
    obj.scale.setScalar(s);
    obj.position.set(-c.x * s, -box.min.y * s, -c.z * s);
    const g = new THREE.Group();
    g.add(obj);
    out[cal] = g;
  }));
  return out;
}

// ---------- Inicialização ----------
async function init() {
  onProgress((p) => { $('loadFill').style.width = `${Math.round(p * 100)}%`; });
  resize();
  requestAnimationFrame(frame);
  const manifest = await loadManifest();
  const [, , ammoModels] = await Promise.all([level.load(manifest), weapons.load(manifest), loadAmmoModels(manifest)]);
  enemies.ammoModels = ammoModels;
  hud = new Hud();
  resize();
  game.state = 'menu';
  $('loading').classList.add('hidden');
  buildClassMenu();
  $('play').classList.remove('hidden');
  $('classes').classList.remove('hidden');

  // modo de teste automatizado: ?autostart joga sem pointer lock
  if (params.has('autostart')) {
    const c = CLASSES.find((c) => c.id === params.get('class'));
    if (c) selectClass(c);
    newGame();
    input.locked = true;
    game.state = 'playing';
    $('overlay').classList.add('hidden');
    hud.show(true);
  }
  window.__game = { THREE, game, player, weapons, enemies, level, input, camera, renderer, startWave };
  window.__done = true;
}

init().catch((err) => {
  console.error(err);
  $('loadText').textContent = 'Erro ao carregar: ' + err.message;
});
