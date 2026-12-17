import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';

// Carregamento centralizado com barra de progresso.
export const manager = new THREE.LoadingManager();
const gltfLoader = new GLTFLoader(manager);
const fbxLoader = new FBXLoader(manager);
const texLoader = new THREE.TextureLoader(manager);
const fileLoader = new THREE.FileLoader(manager);
fileLoader.setResponseType('json');

// O FBX referencia texturas com caminhos do autor (às vezes vazios, o que gerava
// um GET 404 em "assets/arms/"). Ignoramos todas e aplicamos as nossas depois:
// qualquer URL que não seja o próprio .fbx vira um PNG 1x1 embutido.
const BLANK_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==';
fbxLoader.manager = new THREE.LoadingManager();
fbxLoader.manager.setURLModifier((url) => (/\.fbx$/i.test(url) ? url : BLANK_PNG));

// Aviso inofensivo do FBXLoader (vértices dos braços com >4 ossos; o excesso é descartado).
const warn = console.warn.bind(console);
console.warn = (...args) => {
  if (typeof args[0] === 'string' && args[0].includes('more than 4 skinning weights')) return;
  warn(...args);
};

let progressCb = () => {};
manager.onProgress = (_url, loaded, total) => progressCb(loaded / total);
export const onProgress = (cb) => { progressCb = cb; };

export const loadGLTF = (url) => gltfLoader.loadAsync(url);

export async function loadFBX(url) {
  manager.itemStart(url);
  try { return await fbxLoader.loadAsync(url); }
  finally { manager.itemEnd(url); }
}

// Texturas estilo retrô: filtro "nearest", sem mipmap borrado.
export async function loadPixelTexture(url) {
  const t = await texLoader.loadAsync(url);
  pixelate(t);
  return t;
}

export function pixelate(t) {
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestMipmapLinearFilter;
  t.anisotropy = 1;
  if (t.image) t.needsUpdate = true; // ainda carregando: o loader marca ao terminar
  return t;
}

// OBJ + MTL (pacotes PSX). Converte os materiais para Lambert com texturas "nearest";
// mapas de transparência (map_d) viram alphaTest (recorte), que dispensa ordenação.
const objCache = new Map();
export function loadOBJ(url) {
  if (!objCache.has(url)) objCache.set(url, loadOBJUncached(url));
  return objCache.get(url).then((o) => o.clone(true));
}

async function loadOBJUncached(url) {
  const dir = url.slice(0, url.lastIndexOf('/') + 1);
  const text = await new THREE.FileLoader(manager).loadAsync(url);
  const mtlName = /^mtllib\s+(.+)$/m.exec(text)?.[1].trim();
  const objLoader = new OBJLoader(manager);
  if (mtlName) {
    const mtl = await new MTLLoader(manager).setPath(dir).loadAsync(mtlName);
    mtl.preload();
    objLoader.setMaterials(mtl);
  }
  const obj = objLoader.parse(text);
  const cache = new Map();
  const convert = (m) => {
    if (cache.has(m)) return cache.get(m);
    if (m.map) pixelate(m.map);
    const lm = new THREE.MeshLambertMaterial({
      name: m.name, map: m.map ?? null, color: m.map ? 0xffffff : m.color,
      alphaTest: m.alphaMap || m.transparent ? 0.5 : 0, side: THREE.DoubleSide,
    });
    cache.set(m, lm);
    return lm;
  };
  obj.traverse((o) => {
    if (!o.isMesh) return;
    o.material = Array.isArray(o.material) ? o.material.map(convert) : convert(o.material);
  });
  return obj;
}

export async function loadClip(url, name) {
  const json = await fileLoader.loadAsync(url);
  const clip = THREE.AnimationClip.parse(json);
  // sem uuid no JSON o mixer confundiria todos os clipes (cache por uuid)
  clip.uuid = THREE.MathUtils.generateUUID();
  if (name) clip.name = name;
  return clip;
}

export async function loadManifest() {
  return fileLoader.loadAsync('assets/manifest.json');
}
