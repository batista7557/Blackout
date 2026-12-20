// Desenha uma Partida (partida.js) sobre o mapa em bloco: bots como personagens (personagem.js), tiros, estado dos spots,
// portas, armadilhas e objetos do Operador. Só lê o estado; nunca altera a partida.
import * as THREE from 'three';
import { Personagem } from './personagem.js';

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
    // piso debaixo de um ponto; `yRef` escolhe o andar (e vale como resposta se não houver piso perto)
    this.chao = (x, z, yRef) => {
      const area = p.mapa.areaEm(x, z, yRef + 0.3);
      if (!area) return yRef;
      const y = p.mapa.pisoEm(area.id, x, z);
      return Math.abs(y - yRef) < 0.6 ? y : yRef;
    };
    this.bots = p.agentes.map((a) => {
      const corpo = new Personagem(a, this.chao, p.mapa.aberto);
      const rot = rotulo();
      rot.sprite.position.y = 2.2;
      corpo.raiz.add(rot.sprite);
      g.add(corpo.raiz);
      return { raiz: corpo.raiz, corpo, mat: corpo.material, rot, txt: '', vivo: true, yaw: null, proxTiro: 0, tiroEm: -9 };
    });
    this.tSim = null;
    this.tReal = null;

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
      // geometrias, textura e material compartilhados pelos personagens ficam para a próxima partida
      o.traverse((c) => {
        if (c.geometry && !c.geometry.userData.compartilhada) c.geometry.dispose();
        if (c.material && !c.material.userData.compartilhado) {
          if (c.material.map && !c.material.map.userData.compartilhada) c.material.map.dispose();
          c.material.dispose();
        }
      });
    }
    this.p = null;
  }

  // guarda as posições antes de um passo, para interpolar entre ticks
  antesDoPasso() { this.anteriores = this.p.agentes.map((a) => [a.x, a.y, a.z, a.yaw, a.vivo, a.seg?.tipo === 'escada']); }

  // k = fração do tick atual já decorrida (0..1)
  atualizar(k, tempo) {
    const p = this.p;
    if (!p) return;
    // a animação anda no relógio da partida (pausa e velocidade valem); no fim, no relógio de parede
    const tSim = p.t - (1 - k) * p.R.tick;
    const dt = Math.max(0, Math.min(0.2, p.fim ? tempo - (this.tReal ?? tempo) : tSim - (this.tSim ?? tSim)));
    this.tSim = tSim;
    this.tReal = tempo;
    p.agentes.forEach((a, i) => {
      const b = this.bots[i];
      b.raiz.visible = a.id !== this.idHumano; // o próprio corpo do jogador não aparece; mortos ficam caídos
      if (a.vivo && !b.vivo) { b.corpo.reiniciar(); b.yaw = null; } // reapareceu
      b.vivo = a.vivo;
      const atirou = a.proxTiro > b.proxTiro;
      b.proxTiro = a.proxTiro;
      // jogando: rótulo só dos aliados (o dos inimigos atravessaria paredes)
      b.rot.sprite.visible = a.vivo && (!this.timeHumano || a.time === this.timeHumano);
      const [x0, y0, z0, yaw0 = a.yaw, vivoAntes, escadaAntes] = this.anteriores[i];
      const salto = (a.vivo && vivoAntes === false) || Math.hypot(a.x - x0, a.z - z0) > 3; // reapareceu: não interpola
      const f = salto ? 1 : k;
      let x = x0 + (a.x - x0) * f, z = z0 + (a.z - z0) * f;
      let y = y0 + (a.y - y0) * f;
      // nas rampas o caminho reto entre dois nós pode passar acima ou abaixo do piso: assenta nele
      // Na escada do poço o corpo está no ar de propósito; morto, ele cai até o piso de baixo.
      let noChao = false;
      if (!a.vivo) {
        // a subida é em diagonal e sai do vão do poço: o corpo cai na ponta de baixo da escada
        const s = a.seg;
        if (s?.tipo === 'escada') {
          if (s.ay < s.by) { x = s.ax; y = s.ay; z = s.az; } else { x = s.bx; y = s.by; z = s.bz; }
        }
        const area = p.mapa.areaEm(x, z, y);
        if (area) { y = p.mapa.pisoEm(area.id, x, z); noChao = true; }
      } else if (a.seg?.tipo !== 'escada' && !(escadaAntes && !salto && k < 1)) {
        const piso = this.chao(x, z, y);
        noChao = Math.abs(piso - y) < 0.45;
        if (noChao) y = piso;
      }
      const dist = salto || b.yaw == null ? 0 : Math.hypot(x - b.raiz.position.x, z - b.raiz.position.z);
      b.raiz.position.set(x, y, z);
      // direção: interpola o passo e amortece as viradas bruscas do caminho
      const alvoYaw = salto ? a.yaw : yaw0 + angulo(a.yaw - yaw0) * f;
      b.yaw = b.yaw == null ? alvoYaw : b.yaw + angulo(alvoYaw - b.yaw) * (1 - Math.exp(-18 * dt));
      b.raiz.rotation.y = b.yaw;
      b.raiz.scale.setScalar(this.escala);

      if (atirou && a.vivo) { b.corpo.atirou(); b.tiroEm = tSim; }
      const alvo = a.alvo;
      const pitch = alvo ? Math.atan2(alvo.y + (alvo.ent === 'agente' ? 1.2 : alvo.olho) - (a.y + 1.35), Math.hypot(alvo.x - a.x, alvo.z - a.z)) : 0;
      const tarefa = alvo ? null : a.acao?.tipo;
      const maos = tarefa === 'tablet' ? 'tablet' : tarefa ? 'digitar' : null;
      b.corpo.animar({
        vivo: a.vivo,
        // `a.postura` (núcleo): 'agachado' e 'rastejando' (no duto) usam a pose agachada; em pé, só mexer num spot ou porta é de joelhos
        postura: a.postura === 'agachado' || a.postura === 'rastejando' || maos === 'digitar' ? 'agachado' : 'em_pe',
        maos,
        mirando: !!alvo || tSim - b.tiroEm < 0.8 || !!(a.livre && a.espera),
        pitch: Math.max(-0.7, Math.min(0.7, pitch)),
        vx: salto ? 0 : (a.x - x0) / p.R.tick, vy: salto ? 0 : (a.y - y0) / p.R.tick, vz: salto ? 0 : (a.z - z0) / p.R.tick,
        dist, tempo: tSim, rampas: noChao && this.escala === 1,
      }, dt);

      const protegido = a.vivo && p.t < a.protegidoAte;
      b.mat.emissiveIntensity = protegido ? 0.7 + 0.45 * Math.sin(tempo * 20) : a.vivo ? 0.22 : 0.08;
      if (!a.vivo) return;
      b.rot.sprite.position.y = b.corpo.centroCabeca.y + 0.58;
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

  // hitbox do personagem como está desenhado agora (para o tiro do jogador)
  hitbox(i) { return this.bots[i].corpo.hitbox(); }
}

// diferença de ângulos no intervalo [-π, π]
function angulo(d) { return Math.atan2(Math.sin(d), Math.cos(d)); }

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
