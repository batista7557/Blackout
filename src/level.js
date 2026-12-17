import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshBVH } from 'three-mesh-bvh';
import { loadGLTF, loadFBX, loadPixelTexture, pixelate } from './assets.js';
import { ARENA } from './config.js';

// Monta o mapa a partir do kit modular "Industrial_exterior_v2".
// Cada nó raiz do GLB é um "prefab"; aqui clonamos e posicionamos.

const H = ARENA.half;

// [prefab, x, z, rotY(graus), y?]  — x/z referem-se ao CENTRO do bounding box do prefab.
const LAYOUT = [
  // --- Centro: reservatório e coberturas ao redor
  ['Liquid_reservoir_1', 0, 0, 0],
  ['Roadblock', 0, -9.5, 0], ['Roadblock', 0, 9.5, 0], ['Roadblock', -9.5, 0, 90], ['Roadblock', 9.5, 0, 90],
  ['Barrel_1', 6.2, -6.4, 0], ['Barrel_2', 6.9, -5.8, 0], ['Barrel_3', 6.3, -5.4, 0],
  ['Barrel_2', -6.5, 6.2, 0], ['Barrel_1', -5.9, 6.9, 0],

  // --- Quadrante noroeste: pátio de contêineres
  ['Cargo_1_close', -22, -20, 0], ['Cargo_1_close', -22, -16.9, 0], ['Cargo_1_open', -22, -18.5, 0, 3.0],
  ['Cargo_1_open', -14, -28, 90],
  ['Box_wood', -17.2, -21.8, 0], ['Box_wood', -17.4, -20.9, 15], ['Box_wood', -17.3, -21.4, 40, 0.81],
  ['Box_wide_wood', -26.5, -22.5, 0],
  ['Palet_stack', -28, -14, 20], ['Palet_single', -29, -11.5, -10],
  ['Liquid_reservoir_2', -31, -31, 0], ['Liquid_reservoir_2', -28.6, -32, 0], ['Liquid_reservoir_2', -32, -28.5, 0],
  ['Bags_1', -8, -16, 0],

  // --- Quadrante nordeste: área de tubulação e geradores
  ['Pipes_horizontal_long', 31.5, -20, 0], ['Pipes_horizontal_short', 31.5, -8.5, 0],
  ['Pipes_arch', 18, -30, 90],
  ['Generator', 20, -16, 90], ['Generator', 24, -10, 0],
  ['Metal_cabinet_1', 34.6, -30, -90], ['Metal_cabinet_2', 34.6, -28.5, -90], ['Metal_cabinet_1', 34.6, -27, -90],
  ['Cargo_2_full', 12, -20, 0], ['Cargo_2_empty', 12, -22, 0],
  ['Bags_2', 8, -27, 90],
  ['Barrel_3', 26, -25, 0], ['Barrel_1', 26.7, -25.5, 0], ['Barrel_2', 25.8, -26, 0],
  ['Ventilation_1', 10, -35.3, 0], ['Ventilation_1', 14, -35.3, 0],

  // --- Quadrante sudeste: galpão pequeno, contêineres abertos
  ['Building_7', 25, 25, 180],
  ['Cargo_1_open', 18, 14, 90], ['Cargo_1_close', 28, 12, 0],
  ['Cargo_2_full', 10, 24, 90],
  ['Box_wide_wood', 14, 30, 0], ['Box_wood', 15.6, 30.4, 10], ['Box_wood', 15.2, 29.5, -20],
  ['Palet_stack', 31, 31, 0], ['Palet_single', 31, 28.5, 0],
  ['Concrete_miniwall_long', 5, 18, 90],
  ['Barrel_1', 22, 6, 0], ['Barrel_2', 22.6, 6.5, 0],
  ['Bags_1', 32, 3, 90],

  // --- Quadrante sudoeste: barreiras e cerca
  ['Building_13', -26, 28, 0],
  ['Concrete_miniwall_long', -18, 18, 0], ['Concrete_miniwall_short', -10, 26, 90],
  ['Concrete_stairs', -31, 18, 90],
  ['Fence_long', -30, 8, 90], ['Fence_long', -24.3, 8, 90], ['Fence_corner', -19.2, 6.9, 0],
  ['Cargo_2_full', -14, 12, 30],
  ['Roadblock', -22, 32, 0], ['Roadblock', -18, 34, 15],
  ['Generator', -33, 0, 90],
  ['Barrel_3', -6, 30, 0], ['Barrel_1', -5.4, 30.6, 0], ['Barrel_2', -6.6, 30.8, 0],
  ['Metal_cabinet_2', -34.6, 24, 90], ['Ventilation_1', -35.3, 12, 90],
  ['Bags_2', -9, 5, 90],

  // --- Corredor central norte-sul
  ['Bridges_3', 0, -24, 0],
  ['Cargo_2_full', -2, 24, 0],
];

// Árvores secas (Retro Tree Pack) e objetos do Street Furniture espalhados pelo pátio.
// [prefab, x, z, rotY, y?]
const SCATTER = [
  // árvores
  ['tree_dead_1', -32, -22, 0], ['tree_dead_1', 31, 8, 140],
  ['tree_dead_2', -8, 20, 30], ['tree_dead_2', 15, -6, 200], ['tree_dead_2', -24, 2, 90],
  ['tree_small', 6, 32, 0], ['tree_small', -28, 14, 60], ['tree_small', 28, -32, 0], ['tree_small', -2, -33, 0],
  // caçambas de lixo encostadas no muro, com sacos e garrafas ao redor
  ['sf_TrashCan', -12, 34.6, 0], ['sf_GarbageBag', -10.2, 34.8, 20], ['sf_GarbageBag', -10.1, 33.9, 70], ['sf_GarbageBag', -13.9, 33.6, 0],
  ['sf_Bottles', -11, 33.1, 0], ['sf_Cardboard', -13, 32.3, 25],
  ['sf_TrashCan', 35.2, -4, 90], ['sf_GarbageBag', 34.9, -1.9, 10], ['sf_GarbageBag', 34.2, -1.3, 50], ['sf_Bottles', 33.6, -5.5, 0],
  ['sf_TrashCan', 3, -35.2, 0], ['sf_GarbageBag', 5, -35, 30], ['sf_GarbageBag', 5.6, -34.3, 80], ['sf_Cardboard', 6, -32.8, 60],
  // caixas
  ['sf_Box', 18.2, 32.2, 10], ['sf_Box', 18.9, 32.3, -15], ['sf_Box', 18.5, 32.2, 30, 0.6], ['sf_Bottles', 17.2, 31.6, 0],
  ['sf_Box', -30, -6, 0], ['sf_Box', -30.7, -5.3, 25], ['sf_Cardboard', -28.6, -7.2, 10],
  ['sf_Box', 9, 13, 5], ['sf_Cardboard', 2, 12, 40], ['sf_Cardboard', -16, -8, 120], ['sf_Cardboard', 25, 0, 200],
  // tambores de óleo
  ['sf_Barrel', -3, -30, 0], ['sf_Barrel', -2.1, -30.5, 0], ['sf_Barrel', 29, 15.4, 0], ['sf_Barrel', 29.9, 15.8, 0], ['sf_Barrel', -20, 24, 0],
  // aparelhos de ar-condicionado no muro
  ['sf_Conditioner', -35.4, -8, 90], ['sf_Conditioner', -35.4, 5.5, 90], ['sf_Conditioner', 35.4, 18, -90], ['sf_Conditioner', 22, 35.4, 180],
];

// tamanho real dos objetos do Street Furniture (os FBX vêm em escalas diferentes)
const FURNITURE = {
  Barrel: { height: 0.95 }, Box: { height: 0.6 }, TrashCan: { height: 1.4 }, GarbageBag: { height: 0.55, collide: false },
  Bottles: { height: 0.32, collide: false }, Conditioner: { height: 0.9 }, Cardboard: { width: 1.0, collide: false },
};
// árvores do Retro Tree Pack, com escala para alturas de ~7,5 m, ~5,5 m e ~2,6 m
const TREES = {
  tree_dead_1: { file: 'dead_tree_rt_1', scale: 1.15, trunk: 0.3 },
  tree_dead_2: { file: 'dead_tree_rt_2', scale: 1.75, trunk: 0.25 },
  tree_small: { file: 'small_tree_rt_1', scale: 2.1, trunk: 0.12 },
};

// Prédios fora do muro (cenário de fundo, também bloqueiam visão)
const BACKDROP = [
  ['Building_9', -18, -47, 0], ['Building_8', 19, -48, 0],
  ['Building_10', -17, 50, 180], ['Building_11', 21, 46, 180],
  ['Building_6', -46, -16, 90], ['Building_1', -44, 12, 0], ['Building_3', -46, 33, 90],
  ['Building_2', 44, -24, 0], ['Building_4', 43, 0, 0], ['Building_12', 46, 22, 90],
  ['Cooling_tower', 40, 40, 0], ['Cooling_tower', 45, 36, 0], ['Cooling_tower', -42, -42, 0],
  ['Building_5', 42, -40, 0],
];

export class Level {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.name = 'Level';
    scene.add(this.root);
    this.prefabs = new Map();
    this.colliderMeshes = [];
    this.spinners = []; // hélices de ventilação
    this.spawnPoints = [];
  }

  async load(manifest) {
    const gltf = await loadGLTF('assets/level/industrial.glb');
    const materialCache = new Map();
    for (const node of [...gltf.scene.children]) {
      node.position.set(0, 0, 0);
      node.rotation.set(0, 0, 0);
      node.updateMatrixWorld(true);
      node.traverse((o) => {
        if (!o.isMesh) return;
        o.material = this.#retroMaterial(o.material, materialCache);
      });
      this.prefabs.set(node.name, node);
    }
    this.#buildGround();
    this.#buildPerimeter();
    for (const p of LAYOUT) this.place(...p);
    for (const p of BACKDROP) this.place(...p);
    if (manifest) {
      await this.#loadExtraPrefabs(manifest);
      for (const p of SCATTER) this.place(...p);
    }
    this.#buildSky();
    this.#buildCollider();
    this.#makeSpawnPoints();
  }

  #retroMaterial(src, cache) {
    if (cache.has(src)) return cache.get(src);
    if (src.map) pixelate(src.map);
    const m = new THREE.MeshLambertMaterial({
      name: src.name,
      map: src.map ?? null,
      color: src.map ? 0xffffff : src.color,
      transparent: false,
      alphaTest: src.alphaTest || (src.transparent ? 0.5 : 0),
      side: src.side,
    });
    if (src.name === 'Fence' || src.name === 'Fence_metal') { m.alphaTest = 0.5; m.side = THREE.DoubleSide; }
    cache.set(src, m);
    return m;
  }

  // Árvores (GLB) e Street Furniture (FBX) viram prefabs normalizados para tamanho real.
  async #loadExtraPrefabs(manifest) {
    const jobs = Object.entries(FURNITURE).map(async ([name, spec]) => {
      const entry = manifest.props?.[name];
      if (!entry) return;
      const [fbx, tex] = await Promise.all([loadFBX('assets/' + entry.mesh), loadPixelTexture('assets/' + entry.texture)]);
      const mat = new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide, alphaTest: 0.5 });
      fbx.traverse((o) => { if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(() => mat) : mat; });
      const box = new THREE.Box3().setFromObject(fbx);
      const size = box.getSize(new THREE.Vector3());
      const k = spec.height ? spec.height / size.y : spec.width / Math.max(size.x, size.z);
      fbx.scale.multiplyScalar(k);
      const g = new THREE.Group();
      g.add(fbx);
      g.userData.collide = spec.collide !== false;
      this.prefabs.set('sf_' + name, g);
    });
    const treeJobs = Object.entries(TREES).map(async ([key, { file, scale, trunk }]) => {
      const url = manifest.trees?.[file] && 'assets/' + manifest.trees[file];
      if (!url) return;
      const gltf = await loadGLTF(url);
      gltf.scene.traverse((o) => {
        if (!o.isMesh) return;
        const conv = (m) => {
          if (m.map) pixelate(m.map);
          return new THREE.MeshLambertMaterial({ map: m.map, alphaTest: 0.5, side: THREE.DoubleSide });
        };
        o.material = Array.isArray(o.material) ? o.material.map(conv) : conv(o.material);
      });
      gltf.scene.scale.multiplyScalar(scale);
      const g = new THREE.Group();
      g.add(gltf.scene);
      g.userData.collide = false;
      g.userData.trunk = trunk; // colisor cilíndrico só no tronco
      this.prefabs.set(key, g);
    });
    await Promise.all([...jobs, ...treeJobs]);
  }

  // Clona um prefab e posiciona pelo centro do bounding box (x,z) com base no chão (y).
  place(name, x, z, rotDeg = 0, y = 0, { collide } = {}) {
    const prefab = this.prefabs.get(name);
    collide ??= prefab?.userData.collide ?? true;
    if (!prefab) { console.warn('prefab ausente', name); return null; }
    const obj = prefab.clone(true);
    obj.rotation.y = THREE.MathUtils.degToRad(rotDeg);
    obj.updateMatrixWorld(true);
    if (prefab.userData.trunk) {
      // árvore: a origem do modelo é a base do tronco; colisor cilíndrico invisível
      obj.position.set(x, y, z);
      const r = prefab.userData.trunk;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 4, 8), _invisible);
      trunk.position.set(x, y + 2, z);
      this.root.add(trunk);
      trunk.updateMatrixWorld(true);
      this.colliderMeshes.push(trunk);
    } else {
      const box = new THREE.Box3().setFromObject(obj);
      const c = box.getCenter(new THREE.Vector3());
      obj.position.set(x - c.x, y - box.min.y, z - c.z);
    }
    this.root.add(obj);
    obj.updateMatrixWorld(true);
    obj.traverse((o) => {
      if (o.isMesh && collide) this.colliderMeshes.push(o);
      if (/_blades$/.test(o.name)) this.spinners.push(o);
    });
    return obj;
  }

  #buildGround() {
    // Piso de asfalto 16x16 do kit, repetido em grade
    const tile = this.prefabs.get('Alphalt_Floor');
    const size = 16;
    const n = Math.ceil((H + 30) / size);
    for (let i = -n; i < n; i++) {
      for (let j = -n; j < n; j++) {
        const t = tile.clone(true);
        t.position.set(i * size + size / 2, 0, j * size + size / 2);
        t.rotation.y = ((i * 7 + j * 3) % 4) * Math.PI / 2; // quebra a repetição
        this.root.add(t);
        t.updateMatrixWorld(true);
        t.traverse((o) => o.isMesh && this.colliderMeshes.push(o));
      }
    }
  }

  #buildPerimeter() {
    // Muro de concreto ao redor da arena, com colunas nas juntas.
    const wall = this.prefabs.get('Wall');
    const len = new THREE.Box3().setFromObject(wall).getSize(new THREE.Vector3()).x;
    const count = Math.ceil((H * 2) / len);
    const span = count * len;
    const start = -span / 2 + len / 2;
    const edge = span / 2 + 0.25;
    for (let i = 0; i < count; i++) {
      const p = start + i * len;
      this.place('Wall', p, -edge, 0);
      this.place('Wall', p, edge, 180);
      this.place('Wall', -edge, p, 90);
      this.place('Wall', edge, p, -90);
    }
    for (let i = 0; i <= count; i++) {
      const p = -span / 2 + i * len;
      this.place('Wall_column', p, -edge, 0);
      this.place('Wall_column', p, edge, 0);
      this.place('Wall_column', -edge, p, 0);
      this.place('Wall_column', edge, p, 0);
    }
    // Barreira invisível alta (impede sair da arena pulando de objetos)
    // altura 8 m: o jogador não alcança, e os drones entram voando por cima
    const g = new THREE.BoxGeometry(1, 8, span + 4);
    const inv = new THREE.MeshBasicMaterial({ visible: false });
    for (const [x, z, ry] of [[-edge - 0.6, 0, 0], [edge + 0.6, 0, 0], [0, -edge - 0.6, 90], [0, edge + 0.6, 90]]) {
      const m = new THREE.Mesh(g, inv);
      m.position.set(x, 4, z);
      m.rotation.y = THREE.MathUtils.degToRad(ry);
      this.root.add(m);
      m.updateMatrixWorld(true);
      this.colliderMeshes.push(m);
    }
    this.wallHeight = new THREE.Box3().setFromObject(wall).getSize(new THREE.Vector3()).y;
  }

  #buildSky() {
    // Cúpula com gradiente (anoitecer industrial)
    const geo = new THREE.SphereGeometry(400, 24, 12);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        top: { value: new THREE.Color(0x0b0f1c) },
        mid: { value: new THREE.Color(0x3a4256) },
        bottom: { value: new THREE.Color(0x2a2f3a) },
      },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; varying vec3 vP;
        void main(){ float h = vP.y; vec3 c = h > 0.0 ? mix(mid, top, smoothstep(0.0, 0.55, h)) : bottom;
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
        }`,
    });
    const sky = new THREE.Mesh(geo, mat);
    sky.renderOrder = -1;
    sky.frustumCulled = false;
    this.sky = sky;
    this.scene.add(sky);
  }

  #buildCollider() {
    const geos = [];
    for (const m of this.colliderMeshes) {
      let g = m.geometry.clone();
      // remove atributos desnecessários para poder mesclar
      for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
      g.morphAttributes = {};
      g.applyMatrix4(m.matrixWorld);
      if (g.index) g = g.toNonIndexed();
      geos.push(g);
    }
    const merged = BufferGeometryUtils.mergeGeometries(geos, false);
    merged.boundsTree = new MeshBVH(merged);
    this.collider = new THREE.Mesh(merged, new THREE.MeshBasicMaterial({ wireframe: true, color: 0x00ff00 }));
    this.collider.visible = false;
    this.scene.add(this.collider);
    this.bvh = merged.boundsTree;
  }

  #makeSpawnPoints() {
    // Inimigos surgem fora do muro, no alto, e entram voando
    const r = H + 8;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      this.spawnPoints.push(new THREE.Vector3(Math.cos(a) * r, 11 + (i % 3), Math.sin(a) * r));
    }
  }

  update(dt) {
    for (const s of this.spinners) s.rotation.z += dt * 6;
  }

  // Raio contra o mapa. Retorna {point, normal, distance} ou null.
  raycast(origin, dir, far) {
    _ray.origin.copy(origin);
    _ray.direction.copy(dir);
    const hit = this.bvh.raycastFirst(_ray, THREE.DoubleSide, 0, far);
    if (!hit) return null;
    const normal = hit.face ? hit.face.normal.clone() : new THREE.Vector3(0, 1, 0);
    if (normal.dot(dir) > 0) normal.negate();
    return { point: hit.point, normal, distance: hit.distance };
  }

  // Altura do chão sob um ponto (raio para baixo)
  groundHeight(x, z, fromY = 30) {
    const hit = this.raycast(_v.set(x, fromY, z), _down, 60);
    return hit ? hit.point.y : 0;
  }
}

const _invisible = new THREE.MeshBasicMaterial({ visible: false });
const _ray = new THREE.Ray();
const _v = new THREE.Vector3();
const _down = new THREE.Vector3(0, -1, 0);
