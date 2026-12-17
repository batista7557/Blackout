// Desenha uma Partida (partida.js) sobre o mapa em bloco: bots como cápsulas, tiros, estado dos spots,
// portas, armadilhas e objetos do Operador. Só lê o estado; nunca altera a partida.
import * as THREE from 'three';

const COR = { atk: 0xff6a3d, def: 0x3d8bff };
const COR_SPOT = { intacto: 0xf0f0f0, sabotando: 0xffa020, sabotado: 0xff2020 };

export class VisualPartida {
  constructor(scene) {
    this.scene = scene;
    this.grupo = new THREE.Group();
    this.grupo.name = 'partida';
    scene.add(this.grupo);
    this.escala = 1;
  }

  // troca a partida mostrada (descarta os objetos da anterior)
  montar(p) {
    this.limpar();
    this.p = p;
    const g = this.grupo;
    const capsula = new THREE.CapsuleGeometry(0.35, 1.1, 4, 10);
    capsula.translate(0, 0.9, 0);
    const nariz = new THREE.BoxGeometry(0.18, 0.18, 0.45);
    nariz.translate(0, 1.5, -0.35);

    this.bots = p.agentes.map((a) => {
      const raiz = new THREE.Group();
      const mat = new THREE.MeshLambertMaterial({ color: COR[a.time], emissive: COR[a.time], emissiveIntensity: 0.25 });
      raiz.add(new THREE.Mesh(capsula, mat), new THREE.Mesh(nariz, mat));
      const rot = rotulo();
      rot.sprite.position.y = 2.5;
      raiz.add(rot.sprite);
      g.add(raiz);
      return { raiz, mat, rot, txt: '' };
    });

    // spots: anel no chão que muda de cor e uma barra de progresso
    this.spots = p.spots.map((s) => {
      const anel = new THREE.Mesh(new THREE.RingGeometry(1.2, 1.6, 32), new THREE.MeshBasicMaterial({ color: COR_SPOT.intacto, side: THREE.DoubleSide, transparent: true, opacity: 0.9 }));
      anel.rotation.x = -Math.PI / 2;
      anel.position.set(s.x, s.y + 0.06, s.z);
      const barra = new THREE.Mesh(new THREE.BoxGeometry(2, 0.12, 0.12), new THREE.MeshBasicMaterial({ color: 0xff2020 }));
      barra.geometry.translate(1, 0, 0);
      barra.position.set(s.x - 1, s.y + 3, s.z);
      g.add(anel, barra);
      return { anel, barra };
    });

    // portas trancadas: placa vermelha enquanto fechadas
    this.portas = Object.values(p.portas).map((pt) => {
      const a = p.dados.areas.find((x) => x.id === pt.id);
      const w = a.x1 - a.x0, d = a.z1 - a.z0;
      const placa = new THREE.Mesh(new THREE.BoxGeometry(w < d ? w : 0.15, 2.2, w < d ? 0.15 : d), new THREE.MeshLambertMaterial({ color: pt.tranca === 'hack' ? 0x8899aa : 0xaa7744, emissive: 0x331111 }));
      placa.position.set((a.x0 + a.x1) / 2, a.piso + 1.1, (a.z0 + a.z1) / 2);
      g.add(placa);
      return { pt, placa };
    });

    // armadilhas sorteadas nesta partida
    this.armadilhas = p.armadilhas.map((tr) => {
      let obj;
      if (tr.tipo === 'mina') {
        obj = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.12, 12), new THREE.MeshBasicMaterial({ color: 0xff3030 }));
        obj.position.set(tr.pos[0], tr.pos[1] + 0.07, tr.pos[2]);
      } else {
        const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...tr.de), new THREE.Vector3(...tr.ate)]);
        obj = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xff0000 }));
      }
      g.add(obj);
      return { tr, obj };
    });

    // objetos do Operador: esfera indicadora (verde = ativo, amarelo = controlado, cinza = destruído)
    this.objetos = p.objetos.map((o) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(o.tipo === 'drone' ? 0.45 : 0.35, 12, 8), new THREE.MeshBasicMaterial({ color: 0x40ff60 }));
      g.add(m);
      return { o, m };
    });

    // tiros
    this.maxTiros = 256;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.maxTiros * 6), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.maxTiros * 6), 3));
    this.linhas = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85 }));
    this.linhas.frustumCulled = false;
    g.add(this.linhas);

    this.anteriores = p.agentes.map((a) => [a.x, a.y, a.z]);
    this.atuais = this.anteriores.map((v) => [...v]);
  }

  limpar() {
    for (const o of [...this.grupo.children]) {
      this.grupo.remove(o);
      o.traverse((c) => { c.geometry?.dispose(); c.material?.map?.dispose(); c.material?.dispose(); });
    }
    this.p = null;
  }

  // guarda as posições antes de um passo, para interpolar entre ticks
  antesDoPasso() { this.anteriores = this.p.agentes.map((a) => [a.x, a.y, a.z]); }

  // k = fração do tick atual já decorrida (0..1)
  atualizar(k, tempo) {
    const p = this.p;
    if (!p) return;
    p.agentes.forEach((a, i) => {
      const b = this.bots[i];
      b.raiz.visible = a.vivo && a.id !== this.idHumano; // o próprio corpo do jogador não aparece
      if (!b.raiz.visible) return;
      // jogando: rótulo só dos aliados (o dos inimigos atravessaria paredes)
      b.rot.sprite.visible = !this.timeHumano || a.time === this.timeHumano;
      const [x0, y0, z0] = this.anteriores[i];
      const salto = Math.hypot(a.x - x0, a.z - z0) > 3; // reapareceu: não interpola
      const f = salto ? 1 : k;
      b.raiz.position.set(x0 + (a.x - x0) * f, y0 + (a.y - y0) * f, z0 + (a.z - z0) * f);
      b.raiz.rotation.y = a.yaw;
      b.raiz.scale.setScalar(this.escala);
      const protegido = p.t < a.protegidoAte;
      b.mat.emissiveIntensity = protegido ? 0.6 + 0.3 * Math.sin(tempo * 20) : a.acao?.tipo === 'tablet' ? 0.7 : 0.25;
      const pose = a.livre ? (a.espera ? '◢' : '▣') : a.manobra ? '»' : ''; // ◢ em espera · ▣ em cobertura · » indo para cobertura
      const acao = (a.acao ? { abrir: '🔓', sabotar: '⚙', reparar: '🔧', tablet: '📱' }[a.acao.tipo] : a.alvo ? '✹' : '') + pose;
      const txt = `${a.nome} ${papelCurto(a.papel)} ${Math.max(0, Math.ceil(a.hp))} ${acao}`;
      if (txt !== b.txt) { b.txt = txt; b.rot.escrever(txt, a.time === 'atk' ? '#ffb090' : '#a0c4ff'); }
    });

    p.spots.forEach((s, i) => {
      const v = this.spots[i];
      v.anel.material.color.setHex(COR_SPOT[s.estado]);
      if (s.estado === 'sabotando') v.anel.material.opacity = 0.6 + 0.4 * Math.sin(tempo * 10);
      else v.anel.material.opacity = 0.9;
      const prog = s.estado === 'sabotado' && s.reparo > 0 ? 1 - s.reparo : s.progresso;
      v.barra.visible = prog > 0;
      v.barra.scale.x = Math.max(0.01, prog);
      v.barra.material.color.setHex(s.reparo > 0 ? 0x40ff60 : 0xff2020);
    });

    for (const { pt, placa } of this.portas) placa.visible = !pt.aberta;
    // minas ficam escondidas para quem ataca (lasers são feixes visíveis)
    for (const { tr, obj } of this.armadilhas) obj.visible = tr.ativa && !(tr.tipo === 'mina' && this.timeHumano === 'atk');
    for (const { o, m } of this.objetos) {
      m.position.set(o.x, o.y + (o.tipo === 'drone' ? 0 : 0.7), o.z);
      m.material.color.setHex(!o.vivo ? 0x333333 : o.controlado ? 0xffe040 : 0x40ff60);
      m.scale.setScalar(this.escala);
    }

    const pos = this.linhas.geometry.attributes.position, cor = this.linhas.geometry.attributes.color;
    const n = Math.min(this.maxTiros, p.tiros.length);
    for (let i = 0; i < n; i++) {
      const s = p.tiros[i];
      pos.setXYZ(i * 2, ...s.de); pos.setXYZ(i * 2 + 1, ...s.ate);
      const c = new THREE.Color(s.time === 'atk' ? 0xffc060 : 0x80d0ff);
      if (!s.acerto) c.multiplyScalar(0.5);
      cor.setXYZ(i * 2, c.r, c.g, c.b); cor.setXYZ(i * 2 + 1, c.r, c.g, c.b);
    }
    this.linhas.geometry.setDrawRange(0, n * 2);
    pos.needsUpdate = true; cor.needsUpdate = true;
  }

  // posição interpolada de um bot (para a câmera seguir)
  posicaoBot(i) { return this.bots[i].raiz.position; }
}

function papelCurto(p) { return { assalto: 'ASL', hackeador: 'HCK', operador: 'OPR', ancora: 'ANC', patrulha: 'PTR' }[p] ?? p; }

function rotulo() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 48;
  const ctx = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sprite.scale.set(2.6, 0.5, 1);
  sprite.renderOrder = 10;
  return {
    sprite,
    escrever(txt, cor) {
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.fillStyle = '#000a';
      ctx.fillRect(0, 4, c.width, 40);
      ctx.font = 'bold 26px Consolas, monospace';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = cor;
      ctx.fillText(txt, c.width / 2, 25);
      tex.needsUpdate = true;
    },
  };
}
