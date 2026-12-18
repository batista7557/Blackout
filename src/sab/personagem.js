// Personagem low-poly articulado dos agentes: modelo montado em código e animação procedural.
// Não há clipes gravados: a cada quadro a pose é calculada do estado (velocidade, direção, mira, tiro,
// morte, ação). Primeiro decidimos onde ficam quadril, pés, arma e mãos; depois a cinemática inversa
// de dois ossos dobra joelhos e cotovelos para chegar lá. Assim os pés seguem o chão (rampas inclusive)
// e uma pose nova (agachado, rastejando) começa por uma linha em POSTURAS.
// Convenção: origem nos pés, frente = -Z, metros.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const COXA = 0.43, CANELA = 0.42, TORNOZELO = 0.08;
const BRACO = 0.29, ANTEBRACO = 0.29;
const NUCA = 0.72;                 // centro da cabeça, medido do quadril ao longo do tronco (0,915 + 0,72 = 1,635)

// hitbox do tiro do jogador (humano.js), tirada da pose atual: cápsula nas pernas (mais fina), outra no
// tronco e uma esfera na cabeça
export const HITBOX = { raioPernas: 0.26, raio: 0.31, raioCabeca: 0.18 };

// quadril = altura; inclina = tronco para a frente (rad); pés em [x, z] (E, D); polos = para onde o joelho aponta
export const POSTURAS = {
  em_pe: { quadril: 0.915, inclina: 0.05, pes: [[-0.12, -0.04], [0.12, 0.06]], polos: [[0, 0, -1], [0, 0, -1]], passada: 1 },
  // ajoelhado: pé esquerdo na frente, joelho direito no chão
  agachado: { quadril: 0.5, inclina: 0.42, pes: [[-0.13, -0.2], [0.13, 0.33]], polos: [[0, 0, -1], [0, -1, -0.6]], passada: 0.5 },
};

const TIMES = {
  atk: { cor: 0xf2622f, pano: 0x6b5340, escuro: 0x3d3029 },
  def: { cor: 0x3479ee, pano: 0x3a4960, escuro: 0x252e3e },
};
const PELE = 0xc4936c, PRETO = 0x1c1b1a, METAL = 0x454a52, MADEIRA = 0x6e4a2c;

// ---------------------------------------------------------------- geometria (compartilhada entre todos)
// uma caixa: [largura, altura, prof, x, y, z, cor, afina (escala do topo)]
function peca(caixas) {
  const lista = caixas.map(([w, h, d, x, y, z, cor, afina = 1]) => {
    const g = new THREE.BoxGeometry(w, h, d);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setXYZ(i, p.getX(i) * afina, p.getY(i), p.getZ(i) * afina);
    g.translate(x, y, z);
    const c = new THREE.Color(cor), cores = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) c.toArray(cores, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(cores, 3));
    return g;
  });
  const g = mergeGeometries(lista);
  g.userData.compartilhada = true;
  for (const x of lista) x.dispose();
  return g;
}

const cacheCorpo = new Map();
function geometriasCorpo(time, papel) {
  const chave = `${time}-${papel}`;
  let g = cacheCorpo.get(chave);
  if (g) return g;
  const { cor, pano, escuro } = TIMES[time];
  const pesado = papel === 'ancora';

  // tronco: origem no quadril
  const tronco = [
    [0.3, 0.24, 0.18, 0, 0.14, 0, pano, 1.08],
    [0.36, 0.3, 0.2, 0, 0.39, 0, pano, 1.08],
    [0.34, 0.3, pesado ? 0.28 : 0.24, 0, 0.34, 0, cor, 1.04],      // colete na cor do time
    [0.09, 0.08, 0.08, 0, 0.56, 0, PELE],                          // pescoço
  ];
  // cabeça: origem no centro dela
  const cabeca = [
    [0.21, 0.24, 0.22, 0, -0.01, 0, PELE, 0.94],
    [0.16, 0.04, 0.02, 0, 0.01, -0.115, PRETO],                    // olhos
  ];
  if (papel === 'assalto') {
    cabeca.push([0.27, 0.11, 0.28, 0, 0.11, 0.005, cor, 0.72], [0.28, 0.035, 0.29, 0, 0.05, 0.005, escuro]); // capacete
    tronco.push([0.08, 0.1, 0.05, -0.09, 0.27, -0.14, escuro], [0.08, 0.1, 0.05, 0.02, 0.27, -0.14, escuro], [0.08, 0.1, 0.05, 0.11, 0.27, -0.14, escuro]);
  } else if (papel === 'hackeador') {
    cabeca.push([0.26, 0.14, 0.27, 0, 0.09, 0.02, escuro, 0.7], [0.25, 0.2, 0.07, 0, -0.04, 0.12, escuro],
      [0.27, 0.035, 0.28, 0, 0.075, 0.015, cor], [0.19, 0.055, 0.03, 0, 0.01, -0.12, 0x58ff9a]); // capuz e óculos verdes
    tronco.push([0.26, 0.32, 0.13, 0, 0.34, 0.18, escuro], [0.16, 0.1, 0.02, 0, 0.38, 0.25, 0x58ff9a],
      [0.018, 0.34, 0.018, 0.1, 0.66, 0.2, METAL], [0.035, 0.035, 0.035, 0.1, 0.84, 0.2, cor]);    // mochila com antena
  } else if (papel === 'operador') {
    cabeca.push([0.23, 0.08, 0.24, 0, 0.12, 0, cor, 0.85], [0.2, 0.02, 0.1, 0, 0.09, -0.15, cor],
      [0.05, 0.1, 0.09, -0.125, 0, 0, PRETO], [0.05, 0.1, 0.09, 0.125, 0, 0, PRETO], [0.02, 0.02, 0.12, -0.12, -0.06, -0.08, PRETO]); // boné e fone
    tronco.push([0.2, 0.14, 0.04, 0, 0.36, -0.14, PRETO], [0.15, 0.09, 0.02, 0, 0.36, -0.165, 0x9fe8ff]); // tela no peito
  } else if (papel === 'ancora') {
    cabeca.push([0.27, 0.15, 0.28, 0, 0.09, 0.005, escuro, 0.75], [0.28, 0.035, 0.29, 0, 0.11, 0.005, cor],
      [0.24, 0.085, 0.03, 0, 0.005, -0.13, 0x121821], [0.25, 0.1, 0.08, 0, -0.09, -0.08, escuro]);   // capacete fechado
    tronco.push([0.13, 0.08, 0.22, -0.22, 0.51, 0, cor, 0.7], [0.13, 0.08, 0.22, 0.22, 0.51, 0, cor, 0.7], // ombreiras
      [0.3, 0.1, 0.26, 0, 0.14, 0, escuro]);
  } else { // patrulha
    cabeca.push([0.25, 0.07, 0.25, 0.015, 0.13, 0, cor, 0.8], [0.22, 0.03, 0.23, 0, 0.09, 0, PRETO],
      [0.22, 0.06, 0.23, 0, -0.1, 0, escuro]);                                                       // boina e lenço
    tronco.push([0.07, 0.34, 0.26, -0.09, 0.38, 0, escuro], [0.07, 0.1, 0.05, 0.1, 0.26, -0.14, escuro]);
  }

  const grosso = pesado ? 1.15 : 1;
  g = {
    tronco: peca(tronco),
    cabeca: peca(cabeca),
    quadril: peca([[0.29, 0.16, 0.19, 0, 0, 0, escuro], [0.3, 0.05, 0.2, 0, 0.07, 0, PRETO]]),
    // membros: da junta (origem) para baixo
    coxa: peca([[0.14 * grosso, COXA + 0.02, 0.16 * grosso, 0, -COXA / 2, 0, pano, 1.05]]),
    canela: peca([[0.115 * grosso, CANELA, 0.13 * grosso, 0, -CANELA / 2, 0, pano], [0.13 * grosso, 0.2, 0.145 * grosso, 0, -CANELA + 0.08, 0, PRETO],
      [0.1, 0.08, 0.03, 0, -0.04, -0.075 * grosso, escuro]]),
    pe: peca([[0.13, 0.09, 0.25, 0, -0.035, -0.05, PRETO]]),
    braco: peca([[0.11 * grosso, BRACO + 0.02, 0.12 * grosso, 0, -BRACO / 2, 0, pano], [0.118 * grosso, 0.08, 0.128 * grosso, 0, -0.1, 0, cor]]),
    antebraco: peca([[0.09, ANTEBRACO - 0.04, 0.095, 0, -ANTEBRACO / 2 + 0.02, 0, pano], [0.075, 0.09, 0.08, 0, -ANTEBRACO, 0, PRETO]]),
  };
  cacheCorpo.set(chave, g);
  return g;
}

// armas: origem no punho, cano para -Z. `boca` = ponta do cano; `apoio` = mão esquerda
const ARMAS = {
  fuzil: { boca: -0.6, apoio: [0, 0.03, -0.25], caixas: [[0.06, 0.1, 0.34, 0, 0.05, -0.08, METAL], [0.05, 0.07, 0.18, 0, 0.04, 0.17, PRETO], [0.05, 0.06, 0.2, 0, 0.05, -0.34, PRETO], [0.025, 0.025, 0.18, 0, 0.065, -0.51, METAL], [0.04, 0.16, 0.07, 0, -0.06, -0.13, PRETO], [0.035, 0.1, 0.05, 0, -0.04, 0.02, PRETO], [0.02, 0.05, 0.06, 0, 0.12, -0.05, PRETO]] },
  smg: { boca: -0.42, apoio: [0, 0.02, -0.2], caixas: [[0.065, 0.11, 0.3, 0, 0.05, -0.1, METAL], [0.03, 0.03, 0.14, 0, 0.065, -0.32, PRETO], [0.035, 0.21, 0.045, 0, -0.09, -0.15, PRETO], [0.035, 0.1, 0.05, 0, -0.04, 0.02, PRETO], [0.02, 0.04, 0.16, 0, 0.06, 0.12, PRETO]] },
  escopeta: { boca: -0.62, apoio: [0, 0.01, -0.27], caixas: [[0.065, 0.09, 0.22, 0, 0.05, -0.04, METAL], [0.05, 0.09, 0.22, 0, 0.02, 0.17, MADEIRA], [0.035, 0.035, 0.46, 0, 0.075, -0.38, PRETO], [0.035, 0.035, 0.36, 0, 0.033, -0.33, METAL], [0.065, 0.065, 0.15, 0, 0.03, -0.28, MADEIRA], [0.035, 0.09, 0.05, 0, -0.035, 0.02, MADEIRA]] },
  pistola: { boca: -0.2, apoio: [-0.04, -0.03, 0], caixas: [[0.045, 0.06, 0.22, 0, 0.055, -0.08, METAL], [0.04, 0.12, 0.055, 0, -0.02, 0.01, PRETO]] },
};
const cacheArma = new Map();
function geometriaArma(arma) {
  let g = cacheArma.get(arma);
  if (!g) cacheArma.set(arma, g = peca(ARMAS[arma].caixas));
  return g;
}

const geoTablet = peca([[0.3, 0.2, 0.02, 0, 0, 0, PRETO], [0.26, 0.16, 0.005, 0, 0, 0.012, 0x9fe8ff]]);
const geoClarao = new THREE.OctahedronGeometry(0.07);
geoClarao.scale(1, 1, 2);
geoClarao.userData.compartilhada = true;
const matClarao = new THREE.MeshBasicMaterial({ color: 0xffd070, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
matClarao.userData.compartilhado = true;

// textura de ruído bem pequena, sem filtro: o "grão" PSX
const grao = (() => {
  const n = 8, d = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) { const v = 205 + ((i * 97 + (i >> 3) * 57) % 51); d.set([v, v, v, 255], i * 4); }
  const t = new THREE.DataTexture(d, n, n);
  t.colorSpace = THREE.SRGBColorSpace;
  t.userData.compartilhada = true;
  t.needsUpdate = true;
  return t;
})();

// um material por agente (para o pisca da proteção). O brilho próprio multiplica a cor da peça,
// senão nos túneis escuros ninguém se distingue do fundo.
function materialAgente() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, map: grao, flatShading: true, emissive: 0xffffff, emissiveIntensity: 0.22 });
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= diffuseColor.rgb;');
  };
  m.customProgramCacheKey = () => 'agente';
  return m;
}

// ---------------------------------------------------------------- matemática da pose
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _u = V(), _v = V(), _x = V(), _y = V(), _z = V(), _m = new THREE.Matrix4(), _e = new THREE.Euler(), _q = new THREE.Quaternion();
const { lerp, clamp: limitar } = THREE.MathUtils;
const suave = (k) => k * k * (3 - 2 * k);
const aprox = (atual, alvo, taxa, dt) => atual + (alvo - atual) * (1 - Math.exp(-taxa * dt));

// cinemática inversa de dois ossos: posiciona `sup` (a partir de `raiz`) e `inf` para a ponta chegar em
// `alvo`, com a junta do meio apontando para o lado de `polo`. Devolve onde a ponta ficou.
function doisOssos(sup, inf, raiz, alvo, a, b, polo) {
  _u.subVectors(alvo, raiz);
  const d = limitar(_u.length(), Math.abs(a - b) + 0.001, a + b - 0.001);
  _u.normalize();
  _v.copy(polo).addScaledVector(_u, -polo.dot(_u)).normalize();
  const cos = limitar((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  const junta = V().copy(raiz).addScaledVector(_u, a * cos).addScaledVector(_v, a * Math.sqrt(1 - cos * cos));
  const ponta = V().copy(raiz).addScaledVector(_u, d);
  apontar(sup, raiz, junta, polo);
  apontar(inf, junta, ponta, polo);
  return ponta;
}
// coloca a peça em `de` com o eixo -Y virado para `ate` (a frente, -Z, fica do lado do polo)
function apontar(obj, de, ate, polo) {
  obj.position.copy(de);
  _y.subVectors(de, ate).normalize();
  _z.copy(polo).negate().addScaledVector(_y, polo.dot(_y));
  if (_z.lengthSq() < 1e-6) _z.set(1, 0, 0).addScaledVector(_y, -_y.x);
  _z.normalize();
  _x.crossVectors(_y, _z);
  obj.quaternion.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}

// poses da arma no espaço do tronco (origem no quadril): [x, y, z, rotX, rotY]
const PORTE = {
  longa: { pronto: [0.11, 0.27, -0.2, -0.5, 0.55], mira: [0.07, 0.43, -0.22, 0, 0], corrida: [0.12, 0.32, -0.19, 0.45, 0.95] },
  curta: { pronto: [0.2, 0.1, -0.2, -0.9, 0], mira: [0.03, 0.45, -0.45, 0, 0], corrida: [0.24, 0.16, -0.14, -0.6, 0] },
};

export class Personagem {
  // `chao(x, z, yRef)` = altura do piso (yRef se não houver piso perto); `aberto(x, y, z)` = não é rocha
  constructor({ time, papel, arma }, chao, aberto) {
    this.chao = chao;
    this.aberto = aberto;
    this.arma = ARMAS[arma] ? arma : 'fuzil';
    this.material = materialAgente();
    this.raiz = new THREE.Group();   // posição nos pés e direção (quem usa o personagem mexe aqui)
    this.corpo = new THREE.Group();  // gira inteiro na queda
    this.raiz.add(this.corpo);

    const g = geometriasCorpo(time, papel);
    const malha = (geo, pai = this.corpo) => { const m = new THREE.Mesh(geo, this.material); pai.add(m); return m; };
    this.tronco = new THREE.Group();
    this.corpo.add(this.tronco);
    malha(g.tronco, this.tronco);
    this.cabeca = malha(g.cabeca, this.tronco);
    this.cabeca.position.set(0, NUCA, -0.015);
    this.quadril = malha(g.quadril);
    this.pernas = [-1, 1].map((lado) => ({ lado, coxa: malha(g.coxa), canela: malha(g.canela), pe: malha(g.pe) }));
    this.bracos = [-1, 1].map((lado) => ({ lado, braco: malha(g.braco), antebraco: malha(g.antebraco) }));
    this.armaObj = malha(geometriaArma(this.arma));
    this.clarao = new THREE.Mesh(geoClarao, matClarao);
    this.clarao.position.set(0, 0.06, ARMAS[this.arma].boca - 0.08);
    this.armaObj.add(this.clarao);
    this.tablet = malha(geoTablet);
    this.centroCabeca = V(0, 1.62, 0);
    this.reiniciar();
  }

  // estado de animação do zero (começo e reaparecimento)
  reiniciar() {
    this.fase = 0; this.vel = 0; this.frente = 0; this.lado = 0;
    this.quadrilY = POSTURAS.em_pe.quadril; this.inclina = POSTURAS.em_pe.inclina;
    this.pesos = { mira: 0, corrida: 0, maos: 0, andar: 0 };
    this.pes = null;
    this.pitch = 0; this.recuo = 0; this.morto = 0; this.queda = null;
    this.corpo.quaternion.identity();
    this.corpo.position.set(0, 0, 0);
  }

  atirou() { this.recuo = 1; }

  // e = { vivo, postura, maos: null | 'digitar' | 'tablet', mirando, pitch, vx, vz, vy, dist, tempo, rampas }
  animar(e, dt) {
    const P = POSTURAS[e.postura] ?? POSTURAS.em_pe;
    const pos = this.raiz.position, yaw = this.raiz.rotation.y;
    const sen = Math.sin(yaw), cos = Math.cos(yaw);
    if (!e.vivo) { this.queda ??= this.#escolherQueda(); this.morto += dt; } else { this.morto = 0; this.queda = null; }
    const m = e.vivo ? 0 : suave(Math.min(1, this.morto / 0.65));
    const w = this.pesos;

    // velocidade no referencial do corpo (frente e lado), amortecida
    const v = e.vivo ? Math.hypot(e.vx, e.vz) : 0;
    this.vel = aprox(this.vel, v, 10, dt);
    this.frente = aprox(this.frente, e.vivo ? -(e.vx * sen + e.vz * cos) : 0, 10, dt);
    this.lado = aprox(this.lado, e.vivo ? e.vx * cos - e.vz * sen : 0, 10, dt);
    const corre = limitar((this.vel - 2.5) / 2.5, 0, 1);
    w.andar = aprox(w.andar, e.vivo ? limitar((this.vel - 0.15) / 0.8, 0, 1) : 0, 12, dt);
    w.corrida = aprox(w.corrida, e.mirando || e.maos ? 0 : corre, 9, dt);
    w.mira = aprox(w.mira, e.mirando ? 1 : 0, 14, dt);
    w.maos = aprox(w.maos, e.maos ? 1 : 0, 10, dt);
    this.pitch = aprox(this.pitch, e.mirando ? e.pitch : 0, 12, dt);
    this.recuo *= Math.exp(-dt * 18);

    // ciclo dos passos: avança pela distância percorrida (o pé de apoio quase não escorrega)
    const passada = lerp(1.35, 2.4, corre) * P.passada;
    const apoio = lerp(0.6, 0.3, corre);            // fração do ciclo com o pé no chão
    if (e.vivo) this.fase = (this.fase + (e.dist + Math.abs(e.vy) * dt) / passada) % 1;
    const amp = apoio * passada / 2;
    const nl = Math.hypot(this.lado, this.frente) || 1;
    const dirX = (this.lado / nl) * 0.6, dirZ = -this.frente / nl; // passo lateral é mais curto

    // quadril e inclinação
    const balanco = w.andar * lerp(0.018, 0.035, corre) * Math.cos(this.fase * Math.PI * 4);
    this.quadrilY = aprox(this.quadrilY, P.quadril - 0.03 * corre + balanco, 14, dt);
    this.inclina = aprox(this.inclina, P.inclina + corre * 0.18 * Math.sign(this.frente), 10, dt);
    let quadrilY = this.quadrilY;

    // pés: posição no ciclo + altura do chão debaixo de cada um
    this.pes ??= P.pes.map((p) => [...p]);
    const pes = this.pernas.map((perna, i) => {
      // troca de postura (em pé <-> agachado): o pé parado desliza até o lugar novo
      const base = this.pes[i];
      base[0] = aprox(base[0], P.pes[i][0], 12, dt);
      base[1] = aprox(base[1], P.pes[i][1], 12, dt);
      const u = (this.fase + i * 0.5) % 1;
      let s, alto = 0;
      if (u < apoio) s = amp * (1 - 2 * u / apoio);
      else {
        const k = (u - apoio) / (1 - apoio);
        s = amp * (2 * suave(k) - 1);
        alto = Math.sin(Math.PI * k) * lerp(0.09, 0.24, corre);
      }
      const x = lerp(base[0], perna.lado * 0.11 + dirX * s, w.andar);
      const z = lerp(base[1], dirZ * s, w.andar);
      alto *= w.andar;
      let y = 0, inclPe = 0;
      if (e.vivo && e.rampas) {
        const wx = pos.x + x * cos + z * sen, wz = pos.z - x * sen + z * cos;
        y = limitar(this.chao(wx, wz, pos.y) - pos.y, -0.45, 0.45);
        const aFrente = this.chao(wx - sen * 0.12, wz - cos * 0.12, pos.y), atras = this.chao(wx + sen * 0.12, wz + cos * 0.12, pos.y);
        inclPe = limitar(Math.atan2(aFrente - atras, 0.24), -0.6, 0.6);
      }
      const alvo = V(x, y + TORNOZELO + alto, z);
      // a perna não estica além do comprimento: o quadril desce até o pé mais baixo alcançar o chão
      const h = Math.hypot(x - perna.lado * 0.095, z);
      quadrilY = Math.min(quadrilY, alvo.y - alto + Math.sqrt(Math.max(0.04, (COXA + CANELA - 0.005) ** 2 - h * h)));
      return { alvo, inclPe: inclPe - alto * 1.5 };
    });
    if (!e.vivo) quadrilY = lerp(quadrilY, 0.84, m);

    this.tronco.position.set(0, quadrilY, 0);
    // o tronco gira um pouco acompanhando os passos; a cabeça continua olhando para a frente
    const giro = w.andar * 0.09 * Math.sin(this.fase * Math.PI * 2) * (1 - w.mira);
    this.tronco.rotation.set(-this.inclina * (1 - m), giro, 0);
    this.quadril.position.set(0, quadrilY, 0);
    this.quadril.rotation.set(0, -giro, 0);
    this.cabeca.rotation.set((this.inclina * 0.7 + this.pitch * 0.6 - w.maos * 0.35) * (1 - m), -giro, m * 0.45);

    this.pernas.forEach((perna, i) => {
      const junta = V(perna.lado * 0.095, quadrilY, 0);
      const polo = V(...P.polos[i]).lerp(V(perna.lado * 0.5, 0, -1), m).normalize();
      const ponta = doisOssos(perna.coxa, perna.canela, junta, pes[i].alvo, COXA, CANELA, polo);
      perna.pe.position.copy(ponta);
      perna.pe.rotation.set(pes[i].inclPe, -perna.lado * 0.08, 0);
    });

    this.#armaEBracos(e, m, corre);

    // queda: o corpo gira em torno dos pés até deitar (ou encostar na rampa)
    if (this.queda) {
      this.corpo.quaternion.setFromAxisAngle(this.queda.eixo, m * this.queda.angulo);
      this.corpo.position.y = 0.13 * m;
    } else { this.corpo.quaternion.identity(); this.corpo.position.y = 0; }

    this.centroCabeca.set(0, NUCA, -0.015).applyQuaternion(this.tronco.quaternion).add(this.tronco.position);
    this.clarao.visible = e.vivo && this.recuo > 0.3;
    if (this.clarao.visible) this.clarao.rotation.z = e.tempo * 90;
  }

  #armaEBracos(e, m, corre) {
    const w = this.pesos, arma = ARMAS[this.arma];
    const curta = this.arma === 'pistola';
    const porte = PORTE[curta ? 'curta' : 'longa'];
    const p = porte.pronto.map((v, i) => lerp(lerp(v, porte.corrida[i], w.corrida), porte.mira[i], w.mira));
    const passo = Math.sin(this.fase * Math.PI * 2) * w.andar;
    const quat = this.tronco.quaternion;
    // ponto dado no espaço do tronco -> espaço do corpo
    const noTronco = (ponto) => ponto.applyQuaternion(quat).add(this.tronco.position);

    // mãos ocupadas: a arma vai para as costas (a pistola some no coldre)
    const guardada = !!e.maos;
    this.armaObj.visible = !(guardada && curta);
    if (guardada) {
      this.armaObj.position.copy(noTronco(V(0.05, 0.3, 0.19)));
      this.armaObj.quaternion.copy(quat).multiply(_q.setFromEuler(_e.set(1.1, 1.3, 0)));
    } else {
      // inclinada em torno dos ombros pela mira vertical
      const pivo = V(0, 0.45, 0);
      const local = V(p[0], p[1], p[2]).sub(pivo).applyAxisAngle(_x.set(1, 0, 0), this.pitch).add(pivo);
      local.z += this.recuo * 0.06;
      local.y += passo * passo * 0.015;
      this.armaObj.position.copy(noTronco(local));
      // mirando, o cano não herda a inclinação nem o giro do tronco
      _e.set(p[3] + this.pitch + this.recuo * 0.14 + this.inclina * w.mira, p[4] - this.tronco.rotation.y * w.mira, 0, 'YXZ');
      this.armaObj.quaternion.copy(quat).multiply(_q.setFromEuler(_e));
      _e.order = 'XYZ';
    }

    this.tablet.visible = e.vivo && e.maos === 'tablet';
    if (this.tablet.visible) {
      this.tablet.position.copy(noTronco(V(0, 0.34, -0.38)));
      this.tablet.quaternion.copy(quat).multiply(_q.setFromEuler(_e.set(-0.5, 0, 0)));
    }

    for (const b of this.bracos) {
      const direito = b.lado > 0;
      const ombro = noTronco(V(b.lado * 0.215, 0.47, 0));
      // mão na arma
      const alvo = V(...(direito ? [0, -0.02, 0.01] : arma.apoio)).applyQuaternion(this.armaObj.quaternion).add(this.armaObj.position);
      if (!direito && curta) { // pistola abaixada: braço esquerdo solto, balançando
        const solto = noTronco(V(-0.27, -0.03, -0.04 + passo * lerp(0.16, 0.26, corre)));
        alvo.lerp(solto, 1 - w.mira);
      }
      if (w.maos > 0.01) {
        const tecla = e.maos === 'digitar' ? Math.sin(e.tempo * 14 + (direito ? 2 : 0)) : 0;
        const ocupada = e.maos === 'tablet'
          ? V(b.lado * 0.15, 0.3, -0.36)
          : V(b.lado * 0.1 + tecla * 0.02, 0.14 + Math.abs(tecla) * 0.025, -0.46);
        alvo.lerp(noTronco(ocupada), guardada ? 1 : w.maos);
      }
      if (m > 0) alvo.lerp(noTronco(V(b.lado * 0.4, direito ? -0.02 : 0.2, -0.05)), m);
      const mao = doisOssos(b.braco, b.antebraco, ombro, alvo, BRACO, ANTEBRACO, V(b.lado * 0.7, -1, 0.35).normalize());
      if (m > 0 && direito) { // a arma acompanha a mão que caiu
        this.armaObj.position.lerp(mao, m);
        this.armaObj.quaternion.slerp(_q.setFromEuler(_e.set(0.3, -0.9, 1.5)), m);
      }
    }
  }

  // para onde cair sem atravessar parede: de costas, de bruços ou de lado
  #escolherQueda() {
    const pos = this.raiz.position, yaw = this.raiz.rotation.y;
    let melhor = null;
    for (const d of [Math.PI, 0, Math.PI / 2, -Math.PI / 2]) {
      const lx = -Math.sin(d), lz = -Math.cos(d); // direção no referencial do corpo
      const wx = -Math.sin(yaw + d), wz = -Math.cos(yaw + d);
      let livre = 0;
      for (const r of [0.6, 1.2, 1.8]) {
        const x = pos.x + wx * r, z = pos.z + wz * r;
        if (!this.aberto(x, this.chao(x, z, pos.y) + 0.25, z)) break;
        livre++;
      }
      if (!melhor || livre > melhor.livre) {
        const sobe = Math.atan2(this.chao(pos.x + wx * 1.4, pos.z + wz * 1.4, pos.y) - pos.y, 1.4);
        melhor = { livre, eixo: V(lz, 0, -lx), angulo: Math.PI / 2 - limitar(sobe, -0.6, 0.6) };
      }
      if (livre === 3) break;
    }
    return melhor;
  }

  // hitbox da pose atual, em coordenadas do mundo (o corpo acompanha de leve a cabeça quando se inclina)
  hitbox() {
    const pos = this.raiz.position, yaw = this.raiz.rotation.y, c = this.centroCabeca;
    const x = pos.x + c.x * Math.cos(yaw) + c.z * Math.sin(yaw), z = pos.z - c.x * Math.sin(yaw) + c.z * Math.cos(yaw);
    const quadril = this.tronco.position.y;
    const tx = lerp(pos.x, x, 0.35), tz = lerp(pos.z, z, 0.35);
    return {
      // cápsulas verticais: { x, z, de, ate (alturas do mundo, pontas incluídas), r }
      corpo: [
        { x: pos.x, z: pos.z, de: pos.y, ate: pos.y + quadril + 0.1, r: HITBOX.raioPernas + Math.max(0, 0.9 - quadril) * 0.25 }, // ajoelhado abre mais
        { x: tx, z: tz, de: pos.y + quadril - 0.15, ate: pos.y + c.y - 0.02, r: HITBOX.raio },
      ],
      cabeca: { x, y: pos.y + c.y, z, r: HITBOX.raioCabeca },
    };
  }
}
