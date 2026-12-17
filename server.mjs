// Servidor estático mínimo (sem dependências nativas).
// Serve /public, /src e as libs de /node_modules (three, three-mesh-bvh) via importmap.
// Uso: npm start  ->  http://localhost:5173
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 5173;
const DIST = process.argv.includes('--dist');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml',
};

// Mapeia URL -> pasta no disco
const MOUNTS = DIST
  ? [['/', path.join(ROOT, 'dist')]]
  : [
      ['/vendor/three/', path.join(ROOT, 'node_modules/three/')],
      ['/vendor/three-mesh-bvh/', path.join(ROOT, 'node_modules/three-mesh-bvh/src/')],
      ['/src/', path.join(ROOT, 'src/')],
      ['/', path.join(ROOT, 'public/')],
    ];

function resolve(urlPath) {
  for (const [prefix, dir] of MOUNTS) {
    if (!urlPath.startsWith(prefix)) continue;
    const file = path.normalize(path.join(dir, urlPath.slice(prefix.length)));
    if (!file.startsWith(path.normalize(dir))) return null; // bloqueia path traversal
    return file;
  }
  return null;
}

http.createServer((req, res) => {
  let urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (urlPath.endsWith('/')) urlPath += 'index.html';
  const file = resolve(urlPath);
  fs.stat(file ?? '', (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); res.end('404'); return; }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(file).pipe(res);
  });
}).listen(PORT, () => console.log(`FPS de teste rodando em http://localhost:${PORT}${DIST ? '  (dist)' : ''}`));
