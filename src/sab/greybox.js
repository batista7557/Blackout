// Transforma o resultado de construirMapa() em malhas three.js: geometria em bloco (com colisor BVH),
// marcadores (spots, objetos do Operador, armadilhas, entradas, reaparecimentos) e o grafo de navegação.
import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshBVH } from 'three-mesh-bvh';

// cor por tipo de área (piso); paredes e tetos são versões mais escuras
const COR = {
  superficie: 0x8f8a7e, sala: 0x8592a3, corredor: 0x738294, porta: 0xa8705c,
  esgoto: 0x66745a, poco: 0xc4a640, rampa: 0xb98040, duto: 0xd2aa2c,
};
const TOM = { piso: 1, parede: 0.82, teto: 0.62 };

export class Greybox {
  constructor(scene, mapa, dados) {
    this.scene = scene;
    this.mapa = mapa;      // resultado de construirMapa
    this.dados = dados;    // MAPA (dados brutos)
    this.root = new THREE.Group();
    scene.add(this.root);
    this.camadas = {
      chao: new THREE.Group(), teto: new THREE.Group(), solidos: new THREE.Group(), resto: new THREE.Group(),
      nav: new THREE.Group(), rotulos: new THREE.Group(), reaparecer: new THREE.Group(), marcadores: new THREE.Group(),
    };
    for (const g of Object.values(this.camadas)) this.root.add(g);
    this.textura = texturaXadrez();
    this.#geometria();
    this.#solidos();
    this.#colisor();
    this.#marcadores();
    this.#nav();
    this.camadas.nav.visible = false;
  }

  // ------------------------------------------------------------ geometria em bloco
  #geometria() {
    const lotes = new Map(); // grupo|tipo|kind -> listas de vértices
    for (const f of this.mapa.faces) {
      const camada = f.grupo === 'chao' ? 'chao' : f.grupo === 'teto' ? 'teto' : 'resto';
      const chave = `${camada}|${f.tipo}|${f.kind}`;
      let l = lotes.get(chave);
      if (!l) { l = { camada, tipo: f.tipo, kind: f.kind, pos: [], nor: [], uv: [] }; lotes.set(chave, l); }
      const [a, b, c, d] = f.v;
      for (const p of [a, b, c, a, c, d]) {
        l.pos.push(...p);
        l.nor.push(...f.n);
        // UV em metros (a textura repete a cada 2 m)
        if (f.tipo === 'parede') l.uv.push((f.n[0] !== 0 ? p[2] : p[0]) / 2, p[1] / 2);
        else l.uv.push(p[0] / 2, p[2] / 2);
      }
    }
    this.geometrias = [];
    for (const l of lotes.values()) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(l.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(l.nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(l.uv, 2));
      const cor = new THREE.Color(COR[l.kind] ?? 0x888888).multiplyScalar(TOM[l.tipo]);
      const mat = new THREE.MeshLambertMaterial({ color: cor, map: this.textura, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(g, mat);
      this.camadas[l.camada].add(mesh);
      this.geometrias.push(g);
    }
  }

  #solidos() {
    const mat = new THREE.MeshLambertMaterial({ color: 0x9a8f7c, map: this.textura });
    const matAlto = new THREE.MeshLambertMaterial({ color: 0x7d7468, map: this.textura });
    this.geoSolidos = [];
    for (const s of this.dados.solidos) {
      const w = s.x1 - s.x0, d = s.z1 - s.z0;
      const g = new THREE.BoxGeometry(w, s.h, d);
      uvEmMetros(g, w, s.h, d);
      g.translate((s.x0 + s.x1) / 2, s.h / 2, (s.z0 + s.z1) / 2);
      this.camadas.solidos.add(new THREE.Mesh(g, s.h > 4 ? matAlto : mat));
      this.geoSolidos.push(g);
    }
    // móveis da base: ficam no grupo 'resto' (continuam visíveis no raio-x)
    const matMovel = new THREE.MeshLambertMaterial({ color: 0x6f8a7a, map: this.textura });
    const matMovelAlto = new THREE.MeshLambertMaterial({ color: 0x4f6670, map: this.textura });
    for (const m of this.dados.moveis ?? []) {
      const w = m.x1 - m.x0, d = m.z1 - m.z0;
      const g = new THREE.BoxGeometry(w, m.h, d);
      uvEmMetros(g, w, m.h, d);
      g.translate((m.x0 + m.x1) / 2, m.y0 + m.h / 2, (m.z0 + m.z1) / 2);
      this.camadas.resto.add(new THREE.Mesh(g, m.h > 1.5 ? matMovelAlto : matMovel));
      this.geoSolidos.push(g);
    }
  }

  // um único BVH com tudo (o Player do jogo usa level.bvh)
  #colisor() {
    const geos = [...this.geometrias, ...this.geoSolidos].map((g) => {
      let c = g.index ? g.toNonIndexed() : g.clone();
      for (const k of Object.keys(c.attributes)) if (k !== 'position') c.deleteAttribute(k);
      return c;
    });
    const merged = BufferGeometryUtils.mergeGeometries(geos, false);
    this.bvh = new MeshBVH(merged);
    this.colisor = merged;
  }

  raycast(origem, dir, longe = 200) {
    const hit = this.bvh.raycastFirst(new THREE.Ray(origem, dir), THREE.DoubleSide, 0, longe);
    return hit ?? null;
  }

  // ------------------------------------------------------------ marcadores
  #marcadores() {
    const M = this.dados;
    const add = (o, camada = 'marcadores') => { this.camadas[camada].add(o); return o; };
    const emissivo = (cor, op = 1) => new THREE.MeshBasicMaterial({ color: cor, transparent: op < 1, opacity: op, depthWrite: op >= 1 });
    const pisoEm = (area, x, z) => this.mapa.pisoEm(area, x, z);

    // pontos de sabotagem: coluna de luz amarela
    for (const s of M.spots) {
      const y = pisoEm(s.area, s.pos[0], s.pos[1]);
      const base = add(new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 0.08, 24), emissivo(0xffd040)));
      base.position.set(s.pos[0], y + 0.05, s.pos[1]);
      const feixe = add(new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 3.4, 16, 1, true), emissivo(0xffd040, 0.25)));
      feixe.position.set(s.pos[0], y + 1.7, s.pos[1]);
      const painel = add(new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.2, 0.5), new THREE.MeshLambertMaterial({ color: 0x303840 })));
      painel.position.set(s.pos[0], y + 0.6, s.pos[1]);
      this.#rotulo(`★ ${s.nome}`, '#ffd040', s.pos[0], y + 3.8, s.pos[1], 1.2);
    }

    // objetos do Operador
    for (const o of M.montagens) {
      const [x, y, z] = o.pos;
      const yaw = THREE.MathUtils.degToRad(o.yaw);
      const dir = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
      if (o.tipo === 'camera') {
        const g = add(new THREE.Group());
        g.position.set(x, y, z);
        g.rotation.y = yaw;
        const corpo = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.6), new THREE.MeshLambertMaterial({ color: 0xdddddd }));
        const lente = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), emissivo(0xff2020));
        lente.position.z = -0.32;
        g.add(corpo, lente);
        if (y > 0) { // câmera da superfície: num poste
          const poste = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, y, 6), new THREE.MeshLambertMaterial({ color: 0x555555 }));
          poste.position.set(x, y / 2, z);
          add(poste);
        }
        add(cone(new THREE.Vector3(x, y, z), dir, 14, 0.5, 0xff4040));
        this.#rotulo(`◉ ${o.nome}`, '#ff8080', x, y + 0.7, z, 0.7);
      } else if (o.tipo === 'torreta') {
        const g = add(new THREE.Group());
        g.position.set(x, y, z);
        g.rotation.y = yaw;
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 0.9, 10), new THREE.MeshLambertMaterial({ color: 0x8a5a20 }));
        base.position.y = 0.45;
        const cano = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 1.1), new THREE.MeshLambertMaterial({ color: 0x333333 }));
        cano.position.set(0, 1.05, -0.5);
        g.add(base, cano);
        // arco de tiro no chão
        const arco = THREE.MathUtils.degToRad(o.arco ?? 90);
        const leque = new THREE.Mesh(new THREE.CircleGeometry(12, 24, Math.PI / 2 - arco / 2, arco), emissivo(0xff8020, 0.18));
        leque.rotation.x = -Math.PI / 2;
        leque.position.y = 0.04;
        g.add(leque);
        this.#rotulo(`▲ ${o.nome}`, '#ffb060', x, y + 2, z, 0.7);
      } else if (o.tipo === 'drone') {
        const pad = add(new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.06, 16), emissivo(0x3080ff)));
        pad.position.set(x, y + 0.03, z);
        const drone = add(new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 8), new THREE.MeshLambertMaterial({ color: 0x5070a0 })));
        drone.position.set(x, y + 1.2, z);
        this.#rotulo(`✈ ${o.nome}`, '#80b0ff', x, y + 2, z, 0.7);
      }
    }

    // armadilhas (posições permitidas)
    for (const a of M.armadilhas) {
      if (a.tipo === 'mina') {
        const m = add(new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.08, 12), emissivo(0xd02020)));
        m.position.set(a.pos[0], a.pos[1] + 0.04, a.pos[2]);
      } else {
        const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...a.de), new THREE.Vector3(...a.ate)]);
        add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xff2020 })));
      }
    }

    // entradas
    for (const e of M.entradas) {
      const [x, z] = e.superficie;
      const pilar = add(new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 3, 6), emissivo(0x40e060)));
      pilar.position.set(x, 1.5, z);
      this.#rotulo(`⇣ ${e.nome}`, '#60ff80', x, 3.6, z, 1);
    }

    // reaparecimento: atacantes (vermelho, superfície) e defensores (azul)
    const disco = new THREE.CircleGeometry(0.6, 12).rotateX(-Math.PI / 2);
    const atk = new THREE.InstancedMesh(disco, emissivo(0xe04040, 0.55), this.mapa.reaparecerAtacante.length);
    const mtx = new THREE.Matrix4();
    this.mapa.reaparecerAtacante.forEach(([x, z], i) => atk.setMatrixAt(i, mtx.makeTranslation(x, 0.03, z)));
    this.camadas.reaparecer.add(atk);
    for (const [x, y, z] of this.mapa.reaparecerDefensor) {
      const d = new THREE.Mesh(disco, emissivo(0x4080ff, 0.7));
      d.position.set(x, y + 0.03, z);
      this.camadas.reaparecer.add(d);
    }
    // nomes das áreas
    for (const a of M.areas) {
      if (a.tipo === 'porta' || a.nome === 'Passagem') continue;
      const x = (a.x0 + a.x1) / 2, z = (a.z0 + a.z1) / 2;
      const yTeto = typeof a.teto === 'number' ? a.teto : pisoEm(a.id, x, z) + 2;
      this.#rotulo(a.nome, '#d8e4f0', x, yTeto - 0.4, z, 0.8);
    }
  }

  #rotulo(texto, cor, x, y, z, escala = 1) {
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d');
    const fonte = 'bold 28px Consolas, monospace';
    ctx.font = fonte;
    const w = Math.ceil(ctx.measureText(texto).width) + 16;
    c.width = w; c.height = 40;
    ctx.font = fonte;
    ctx.fillStyle = '#000a';
    ctx.fillRect(0, 0, w, 40);
    ctx.fillStyle = cor;
    ctx.textBaseline = 'middle';
    ctx.fillText(texto, 8, 21);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true })); // oculto atrás das paredes
    s.scale.set((w / 40) * escala, escala, 1);
    s.position.set(x, y, z);
    s.renderOrder = 10;
    this.camadas.rotulos.add(s);
  }

  // ------------------------------------------------------------ grafo de navegação
  #nav() {
    const { nos, arestas } = this.mapa;
    const cores = { andar: 0xe8e8e8, rastejar: 0xffa020, escada: 0xffe040, tranca: 0xff3030 };
    const pos = [], col = [];
    const c = new THREE.Color();
    for (const e of arestas) {
      const a = nos[e.a], b = nos[e.b];
      c.setHex(e.tranca ? cores.tranca : cores[e.tipo] ?? 0xffffff);
      pos.push(a.x, a.y + 0.3, a.z, b.x, b.y + 0.3, b.z);
      col.push(c.r, c.g, c.b, c.r, c.g, c.b);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const linhas = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.7, depthTest: false }));
    linhas.renderOrder = 5;
    this.camadas.nav.add(linhas);
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute(nos.flatMap((n) => [n.x, n.y + 0.3, n.z]), 3));
    const pontos = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0x40ffff, size: 4, sizeAttenuation: false, depthTest: false }));
    pontos.renderOrder = 6;
    this.camadas.nav.add(pontos);
  }

  // raio-x: esconde chão da superfície, tetos e sólidos para enxergar a base
  setRaioX(v) {
    this.camadas.chao.visible = !v;
    this.camadas.teto.visible = !v;
    this.camadas.solidos.visible = !v;
  }
}

// cone de visão (linhas) para câmeras
function cone(origem, dir, alcance, abertura, cor) {
  const lado = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
  const cima = new THREE.Vector3(0, 1, 0);
  const fim = origem.clone().addScaledVector(dir, alcance);
  const r = alcance * Math.tan(abertura / 2);
  const cantos = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => fim.clone().addScaledVector(lado, a * r).addScaledVector(cima, b * r * 0.6));
  const pts = [];
  for (const k of cantos) pts.push(origem, k);
  for (let i = 0; i < 4; i++) pts.push(cantos[i], cantos[(i + 1) % 4]);
  return new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: cor, transparent: true, opacity: 0.6 }));
}

// textura xadrez clássica de greybox (gerada em código)
function texturaXadrez() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f2f2f2'; ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#d6d6d6'; ctx.fillRect(0, 0, 32, 32); ctx.fillRect(32, 32, 32, 32);
  ctx.strokeStyle = '#9a9a9a'; ctx.lineWidth = 2; ctx.strokeRect(1, 1, 62, 62);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// BoxGeometry com UV proporcional ao tamanho de cada face (2 m por repetição)
function uvEmMetros(g, w, h, d) {
  const uv = g.attributes.uv;
  const tam = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; // ordem das faces da BoxGeometry
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) {
    const i = f * 4 + k;
    uv.setXY(i, (uv.getX(i) * tam[f][0]) / 2, (uv.getY(i) * tam[f][1]) / 2);
  }
}
