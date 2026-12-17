// Prepara os assets de /Assets para a web em /public/assets.
//  - Malhas FBX (braços, armas, FX) são copiadas e carregadas no browser com FBXLoader.
//  - Animações FBX (pesadas, até 39 MB) são lidas aqui com o FBXLoader do three.js
//    e salvas como clipes JSON compactos (AnimationClip.toJSON otimizado).
//  - Cenário GLB é copiado como está.
// Uso: npm run assets            (pula clipes já convertidos)
//      npm run assets -- --force  (refaz tudo do zero, ~10 min)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Shims mínimos para o FBXLoader rodar no Node (ele tenta criar <img> para texturas).
globalThis.self = globalThis;
globalThis.document = {
  createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, style: {}, set src(v) {} }),
};

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const THREE = await import(pathToFileURL(path.join(ROOT, 'node_modules/three/build/three.module.js')).href);
const { FBXLoader } = await import(pathToFileURL(path.join(ROOT, 'node_modules/three/examples/jsm/loaders/FBXLoader.js')).href);

const SRC = path.join(ROOT, 'Assets');
const OUT = path.join(ROOT, 'public', 'assets');
const PACK = path.join(SRC, 'Armas', 'Assets', 'RetroWeaponsPack');

const mkdir = (d) => fs.mkdirSync(d, { recursive: true });
const copy = (from, to) => { mkdir(path.dirname(to)); fs.copyFileSync(from, to); };
let count = 0;
const log = (s) => console.log(`  [${++count}] ${s}`);

function parseFBX(file) {
  const buf = fs.readFileSync(file);
  return new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
}

const FPS = 30;
const EPS = 2e-4; // tolerância da redução de keys (unidades de quaternion / posição)

// Reamostra a faixa a FPS fixo e remove keys que a interpolação linear dos vizinhos já reproduz.
function resampleTrack(track, duration) {
  const size = track.getValueSize();
  const interp = track.createInterpolant();
  const n = Math.max(1, Math.round(duration * FPS)) + 1;
  const times = [], values = [];
  for (let i = 0; i < n; i++) {
    const t = Math.min(duration, i / FPS);
    const v = interp.evaluate(t);
    times.push(t);
    for (let k = 0; k < size; k++) values.push(v[k]);
  }
  const isQuat = track.name.endsWith('.quaternion');
  if (isQuat) { // garante hemisfério contínuo
    for (let i = 1; i < n; i++) {
      let d = 0; for (let k = 0; k < 4; k++) d += values[i * 4 + k] * values[(i - 1) * 4 + k];
      if (d < 0) for (let k = 0; k < 4; k++) values[i * 4 + k] *= -1;
    }
  }
  // redução gulosa
  const keep = [0];
  for (let i = 1; i < n - 1; i++) {
    const a = keep[keep.length - 1], b = i + 1;
    let ok = true;
    for (let j = a + 1; j <= i && ok; j++) {
      const u = (times[j] - times[a]) / (times[b] - times[a]);
      for (let k = 0; k < size; k++) {
        const lerp = values[a * size + k] + (values[b * size + k] - values[a * size + k]) * u;
        if (Math.abs(lerp - values[j * size + k]) > EPS) { ok = false; break; }
      }
    }
    if (!ok) keep.push(i);
  }
  if (n > 1) keep.push(n - 1);
  // canal constante -> 1 key
  const constant = keep.length === 2 && values.slice(0, size).every((v, k) => Math.abs(v - values[(n - 1) * size + k]) < EPS);
  const idx = constant ? [0] : keep;
  const r = (v) => Math.round(v * 1e5) / 1e5;
  return {
    times: idx.map((i) => Math.round(times[i] * 1e4) / 1e4),
    values: idx.flatMap((i) => Array.from({ length: size }, (_, k) => r(values[i * size + k]))),
  };
}

// Reaproveita o JSON se já existir e for mais novo que o FBX (a conversão é lenta).
function clipCached(fbxFile, outFile, name) {
  if (!FORCE && fs.existsSync(outFile) && fs.statSync(outFile).mtimeMs >= fs.statSync(fbxFile).mtimeMs) return fs.statSync(outFile).size;
  return exportClip(fbxFile, outFile, name);
}

// Extrai o primeiro clipe do FBX e salva como JSON compacto.
function exportClip(fbxFile, outFile, name) {
  const obj = parseFBX(fbxFile);
  const clip = obj.animations[0];
  if (!clip) throw new Error('sem animação: ' + fbxFile);
  const tracks = [];
  for (const t of clip.tracks) {
    // escala sempre ~1 nesses rigs: descarta
    if (t.name.endsWith('.scale') && t.values.every((v) => Math.abs(v - 1) < 1e-3)) continue;
    const { times, values } = resampleTrack(t, clip.duration);
    tracks.push({ name: t.name, type: t.ValueTypeName, times, values });
  }
  const json = { name, duration: +clip.duration.toFixed(4), tracks };
  mkdir(path.dirname(outFile));
  fs.writeFileSync(outFile, JSON.stringify(json));
  return fs.statSync(outFile).size;
}

// Animações dos braços por arma (nome lógico -> caminho dentro de <Arma>_Animations)
const ARM_ANIMS = {
  idle: 'Cycles/FP_Arms_{W}_Breathing.fbx',
  walk: 'Cycles/FP_Arms_{W}_Walk.fbx',
  run: 'Cycles/FP_Arms_{W}_Run.fbx',
  aimIdle: 'Cycles/FP_Arms_{W}_Breathing_Aiming.fbx',
  aimWalk: 'Cycles/FP_Arms_{W}_Walk_Aiming.fbx',
  fire: 'OneTimeAnimations/FP_Arms_{W}_Fire.fbx',
  aimFire: 'OneTimeAnimations/FP_Arms_{W}_Fire_Aiming.fbx',
  reload: 'OneTimeAnimations/FP_Arms_{W}_Reload.fbx',
  reloadStart: 'OneTimeAnimations/FP_Arms_{W}_ReloadStart.fbx',
  reloadStep: 'OneTimeAnimations/FP_Arms_{W}_ReloadStep.fbx',
  reloadEnd: 'OneTimeAnimations/FP_Arms_{W}_ReloadEnd.fbx',
  draw: 'TransitionAnimations/FP_Arms_{W}_Draw.fbx',
  hide: 'TransitionAnimations/FP_Arms_{W}_Hide.fbx',
};
const GUN_ANIMS = { fire: 'Fire', reload: 'Reload', reloadStep: 'ReloadStep', reloadEnd: 'ReloadEnd', empty: 'EmptyMagazine' };
const WEAPONS = ['Pistol_01', 'SMG_01', 'Rifle_01', 'Shotgun_01'];

const findDir = (base, ...names) => names.map((n) => path.join(base, n)).find((p) => fs.existsSync(p));

const FORCE = process.argv.includes('--force');
if (FORCE) fs.rmSync(OUT, { recursive: true, force: true });
const manifest = { weapons: {} };

console.log('> Braços');
copy(path.join(PACK, 'FP_Arms/FBX_Files/FP_Arms.fbx'), path.join(OUT, 'arms/FP_Arms.fbx')); log('FP_Arms.fbx');
copy(path.join(PACK, 'FP_Arms/Texture/FPS_Arms_Albedo.png'), path.join(OUT, 'arms/FPS_Arms_Albedo.png')); log('FPS_Arms_Albedo.png');

for (const W of WEAPONS) {
  console.log(`> ${W}`);
  const gunDir = path.join(PACK, 'Guns', W);
  const fbxDir = findDir(gunDir, 'FbxFiles', 'Fbx_Files');
  const out = path.join(OUT, 'weapons', W);
  const entry = { mesh: `${W}.fbx`, extra: null, texture: `${W}_Albedo.png`, arms: {}, gun: {} };

  copy(path.join(fbxDir, `${W}.fbx`), path.join(out, `${W}.fbx`)); log(`${W}.fbx`);
  const extra = path.join(fbxDir, `${W}_AdditionalMeshes.fbx`);
  if (fs.existsSync(extra)) { copy(extra, path.join(out, `${W}_Extra.fbx`)); entry.extra = `${W}_Extra.fbx`; log(`${W}_Extra.fbx`); }
  copy(path.join(gunDir, 'Textures', `${W}_Albedo.png`), path.join(out, `${W}_Albedo.png`)); log(`${W}_Albedo.png`);

  for (const [key, suffix] of Object.entries(GUN_ANIMS)) {
    const f = path.join(fbxDir, 'Animations', `${W}_${suffix}.fbx`);
    if (!fs.existsSync(f)) continue;
    const size = clipCached(f, path.join(out, `gun_${key}.json`), key);
    entry.gun[key] = `gun_${key}.json`; log(`gun_${key}.json (${(size / 1024).toFixed(0)} KB)`);
  }
  const armDir = path.join(PACK, 'FP_Arms/FBX_Files/Animations', `${W}_Animations`);
  for (const [key, rel] of Object.entries(ARM_ANIMS)) {
    const f = path.join(armDir, rel.replaceAll('{W}', W));
    if (!fs.existsSync(f)) continue;
    const size = clipCached(f, path.join(out, `arms_${key}.json`), key);
    entry.arms[key] = `arms_${key}.json`; log(`arms_${key}.json (${(size / 1024).toFixed(0)} KB)`);
  }
  manifest.weapons[W] = entry;
}

console.log('> FX');
const projDir = path.join(PACK, 'Guns/AdditionalMeshes/Projectiles');
copy(path.join(projDir, 'FbxFile/Projectiles.fbx'), path.join(OUT, 'fx/Projectiles.fbx')); log('Projectiles.fbx');
copy(path.join(projDir, 'Texture/Projectiles_Albedo.png'), path.join(OUT, 'fx/Projectiles_Albedo.png')); log('Projectiles_Albedo.png');
for (const t of ['MuzzleFlash.png', 'LowRes_Noise.png']) { copy(path.join(PACK, 'FX/Textures', t), path.join(OUT, 'fx', t)); log(t); }

console.log('> Cenário');
copy(path.join(SRC, 'Cenário', 'Industrial_exterior_v2.glb'), path.join(OUT, 'level/industrial.glb')); log('industrial.glb');

// ---------------------------------------------------------------------------
// Pacotes PSX (OBJ + MTL): pistolas, revólveres e caixas de munição.
// O MTL é reescrito para apontar para tex/<arquivo> (alguns tinham caminhos absolutos "D:/...").
function copyObj(objFile, outDir) {
  const srcDir = path.dirname(objFile);
  const objText = fs.readFileSync(objFile, 'utf8');
  const mtlName = /^mtllib\s+(.+)$/m.exec(objText)?.[1].trim();
  mkdir(outDir);
  const base = path.basename(objFile);
  fs.writeFileSync(path.join(outDir, base), objText);
  if (mtlName && fs.existsSync(path.join(srcDir, mtlName))) {
    const mtl = fs.readFileSync(path.join(srcDir, mtlName), 'utf8').replace(/^(\s*map_\w+)\s+(.+)$/gm, (_m, key, ref) => {
      const file = path.basename(ref.trim().replaceAll('\\', '/'));
      // procura a textura nas subpastas do modelo (Textures/, textures/, Texture/)
      const found = ['Textures', 'textures', 'Texture', 'texture', '.'].map((d) => path.join(srcDir, d, file)).find((f) => fs.existsSync(f));
      if (!found) return `# ${key} ${file} (ausente)`;
      copy(found, path.join(outDir, 'tex', file));
      return `${key} tex/${file}`;
    });
    fs.writeFileSync(path.join(outDir, mtlName), mtl);
  }
  log(path.relative(OUT, path.join(outDir, base)));
}

console.log('> Pistolas e revólveres (PSX)');
const PISTOLS = path.join(SRC, 'Armas', 'PSXPistolPack[FIXED]', 'Files');
const REVOLVERS = path.join(SRC, 'Armas', 'PSXRevolverPack[FIXED]', 'Files');
const PSX_GUNS = {
  Beretta: path.join(PISTOLS, 'Baretta9M/Baretta9M.obj'),
  Glock: path.join(PISTOLS, 'Glock 17/Glock17.obj'),
  HighCaliber: path.join(PISTOLS, 'HighCalibler/HighCalibler.obj'),
  USP: path.join(PISTOLS, 'USP/USP.obj'),
  Python: path.join(REVOLVERS, 'Colt Python/ColtPyton.obj'),
  Snub: path.join(REVOLVERS, '38SpecialRevolver/StubNose38SpecialRevolver.obj'),
  Special38: path.join(REVOLVERS, '38SpecialRevolver/38SpecialRevolver.obj'),
};
manifest.psxGuns = {};
for (const [id, f] of Object.entries(PSX_GUNS)) {
  copyObj(f, path.join(OUT, 'guns', id));
  manifest.psxGuns[id] = `guns/${id}/${path.basename(f)}`;
}

console.log('> Caixas de munição');
const AMMO = path.join(SRC, 'Armas', 'PSXAmmoBoxes');
const AMMO_BOXES = {
  '9mm': '9mm/9mm_240.obj', '38': '38 SPECIAL/38S_240.obj', '50ae': '50AE/50AE_240.obj',
  '12g': '12g/12g_red_240.obj', rifle: 'Rifle Ammo/RifleAmmo_240.obj', auto: 'Automatic Ammo/Auto_Ammo_240.obj',
  large: 'Large Ammo Box/large_ammo_box_240.obj',
};
manifest.ammo = {};
for (const [id, rel] of Object.entries(AMMO_BOXES)) {
  copyObj(path.join(AMMO, rel), path.join(OUT, 'ammo', id));
  manifest.ammo[id] = `ammo/${id}/${path.basename(rel)}`;
}

console.log('> Street Furniture');
const FURN = path.join(SRC, 'Cenário', 'Street Furniture');
manifest.props = {};
for (const name of ['Barrel', 'Box', 'Cardboard', 'GarbageBag', 'TrashCan', 'Bottles', 'Conditioner']) {
  const dir = path.join(FURN, name);
  const png = fs.readdirSync(dir).find((f) => /\.png$/i.test(f));
  copy(path.join(dir, `${name}.fbx`), path.join(OUT, 'props', name, `${name}.fbx`));
  copy(path.join(dir, png), path.join(OUT, 'props', name, `${name}.png`));
  manifest.props[name] = { mesh: `props/${name}/${name}.fbx`, texture: `props/${name}/${name}.png` };
  log(`props/${name}`);
}

console.log('> Árvores');
const TREES = path.join(SRC, 'Cenário', 'Retro Tree Pack v1.0', 'Retro Tree Pack', 'Models', 'Low Res', 'GLB');
manifest.trees = {};
for (const t of ['dead_tree_rt_1', 'dead_tree_rt_2', 'small_tree_rt_1']) {
  copy(path.join(TREES, `${t}.glb`), path.join(OUT, 'trees', `${t}.glb`));
  manifest.trees[t] = `trees/${t}.glb`;
  log(`trees/${t}.glb`);
}

fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(`OK — ${count} arquivos em public/assets`);
