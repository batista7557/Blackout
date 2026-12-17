// Gera /dist: site estático pronto para qualquer hospedagem (GitHub Pages, Netlify, itch.io...).
// Copia public/, src/ e só os arquivos das libs (three, three-mesh-bvh) que o jogo realmente importa.
// Uso: npm run build   (depois: npm run preview)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');

// mesmo mapeamento do importmap em public/index.html
const BARE = {
  'three': 'node_modules/three/build/three.module.js',
  'three/addons/': 'node_modules/three/examples/jsm/',
  'three-mesh-bvh': 'node_modules/three-mesh-bvh/src/index.js',
};
// pasta de origem -> pasta servida
const VENDOR = [
  ['node_modules/three/', 'vendor/three/'],
  ['node_modules/three-mesh-bvh/src/', 'vendor/three-mesh-bvh/'],
];

const IMPORT_RE = /(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|import\s*['"]([^'"]+)['"]/g;

function resolveBare(spec) {
  if (BARE[spec]) return path.join(ROOT, BARE[spec]);
  for (const [k, v] of Object.entries(BARE)) if (k.endsWith('/') && spec.startsWith(k)) return path.join(ROOT, v, spec.slice(k.length));
  return null;
}

const copied = new Set();
function copyFile(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

function vendorTarget(abs) {
  const rel = path.relative(ROOT, abs).replaceAll('\\', '/');
  for (const [src, dst] of VENDOR) if (rel.startsWith(src)) return path.join(DIST, dst, rel.slice(src.length));
  return null;
}

// percorre imports a partir de um arquivo JS, copiando dependências das libs
function crawl(file) {
  if (copied.has(file)) return;
  copied.add(file);
  const code = fs.readFileSync(file, 'utf8');
  const target = vendorTarget(file);
  if (target) copyFile(file, target);
  for (const m of code.matchAll(IMPORT_RE)) {
    const spec = m[1] || m[2] || m[3];
    let dep;
    if (spec.startsWith('.')) dep = path.resolve(path.dirname(file), spec);
    else dep = resolveBare(spec);
    if (!dep) { console.warn('  ? import não resolvido:', spec, 'em', path.relative(ROOT, file)); continue; }
    if (!fs.existsSync(dep)) { console.warn('  ? arquivo ausente:', dep); continue; }
    crawl(dep);
  }
}

function copyDir(from, to, filter = () => true) {
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (!filter(a)) continue;
    if (e.isDirectory()) copyDir(a, b, filter);
    else copyFile(a, b);
  }
}

if (!fs.existsSync(path.join(ROOT, 'public/assets/manifest.json'))) {
  console.error('public/assets não encontrado. Rode antes: npm run assets');
  process.exit(1);
}

fs.rmSync(DIST, { recursive: true, force: true });
console.log('> public/ -> dist/');
copyDir(path.join(ROOT, 'public'), DIST);
console.log('> src/ -> dist/src/');
copyDir(path.join(ROOT, 'src'), path.join(DIST, 'src'));
console.log('> dependências (three, three-mesh-bvh)');
for (const f of fs.readdirSync(path.join(ROOT, 'src'), { recursive: true })) if (f.endsWith('.js')) crawl(path.join(ROOT, 'src', f));
fs.writeFileSync(path.join(DIST, '.nojekyll'), ''); // GitHub Pages

let total = 0, files = 0;
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else { total += fs.statSync(p).size; files++; } } })(DIST);
console.log(`OK — dist/ com ${files} arquivos, ${(total / 1024 / 1024).toFixed(1)} MB`);
