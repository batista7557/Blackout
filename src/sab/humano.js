// O jogador humano numa partida de sabotagem.
// Reaproveita do Pátio 7 o controle em primeira pessoa (Player), as armas (WeaponSystem), os efeitos e o som.
// A partida (partida.js) continua sendo a dona das regras: aqui só traduzimos teclado/mouse em pedidos
// (mover, atirar, abrir porta, sabotar, reparar) e mostramos o resultado.
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { loadManifest } from '../assets.js';
import { Player } from '../player.js';
import { WeaponSystem } from '../weapons.js';
import { Effects } from '../effects.js';
import { Audio } from '../audio.js';
import { WEAPONS } from '../config.js';
import { criarMinigame } from './minigames.js';
import { Avisos } from './avisos.js';

// kit de armas do jogador por papel (os bots usam o modelo de chance de regras.js)
export const KITS = {
  assalto: ['M4', 'USP'],
  hackeador: ['SMG', 'GLOCK_SD'],
  ancora: ['SHOTGUN', 'PYTHON'],
  patrulha: ['M4', 'USP'],
};
const HEADSHOT = 1.8;
const $ = (id) => document.getElementById(id);

// entrada "muda": usada enquanto o minigame está aberto (as teclas vão para ele)
const MUDO = { key: () => false, pressed: () => false, mouse: { dx: 0, dy: 0, left: false, right: false, leftPressed: false, wheel: 0 } };

// Escada do bueiro (vale para o jogador e para o modo "andar" do visualizador).
// Dentro do poço você escorrega para baixo: é só andar para o buraco. Para subir, olhe para cima e segure W.
export function escadaEm(escadas, q) {
  return escadas.find((e) => q.x > e.x0 && q.x < e.x1 && q.z > e.z0 && q.z < e.z1 && q.y > e.y0 - 0.3 && q.y < e.y1 + 0.2);
}
export function usarEscada(player, input, escadas) {
  if (!escadaEm(escadas, player.position)) return;
  player.velocity.y = input.key('KeyW') && player.pitch > 0.3 ? 3.2 : -3;
}

export class Humano {
  constructor({ scene, camera, input, mapa, dados, grey, visual }) {
    Object.assign(this, { scene, camera, input, mapa, dados, grey, visual });
    this.audio = new Audio();
    this.carregado = null;
    this.ativo = false;
    this.portas = [];
    // colisor composto: mapa + portas ainda fechadas (o Player só chama bvh.shapecast).
    // O defensor tem a chave: como os bots da defesa, atravessa a porta trancada sem abri-la.
    this.colisor = {
      bvh: {
        shapecast: (cb) => {
          this.grey.bvh.shapecast(cb);
          for (const d of this.portas) if (!d.pt.aberta && this.a.time === 'atk') d.bvh.shapecast(cb);
        },
      },
    };
  }

  carregar() {
    this.carregado ??= (async () => {
      const manifest = await loadManifest();
      this.weapons = new WeaponSystem(this.audio);
      await this.weapons.load(manifest);
      this.effects = new Effects(this.scene);
      this.weapons.onFire = (cfg) => this.#tiro(cfg);
    })();
    return this.carregado;
  }

  // assume o agente `a` da partida `p`
  iniciar(p, a) {
    this.p = p;
    this.a = a;
    this.ativo = true;
    p.tornarHumano(a);
    this.kit = KITS[a.papel];
    this.player = new Player(this.camera, this.colisor, this.input);
    this.player.onStep = (s) => this.audio.step(s);
    // mesmo ritmo dos bots ao andar (5,2 × 1,25 = 6,5 m/s); Shift corre bem mais rápido
    const andar = this.dados.ritmo.andar * p.R.velocidade;
    this.player.speeds = { walkSpeed: andar, sprintSpeed: andar * 1.45, aimSpeed: andar * 0.5 };
    this.fovBase ??= this.camera.fov;
    this.weapons.setLoadout(this.kit);
    this.#montarPortas();
    this.#reaparecer();
    this.hpVisto = a.hp;
    this.vivoAntes = true;
    this.acaoSegurada = null;
    this.minigame = null;
    this.tirosOuvidos = new WeakSet();
    this.bloom = 0;
    this.danoFlash = 0;
    this.hitTimer = 0;
    this.avisos?.limpar();
    this.avisos = new Avisos({
      p, a, audio: this.audio, player: this.player, visual: this.visual,
      // som atrás de parede ou de porta fechada chega abafado
      abafado: (de, ate) => {
        const dir = ate.clone().sub(de), d = dir.length();
        if (d < 1) return false;
        dir.divideScalar(d);
        return !!(this.grey.raycast(de, dir, d - 0.3) || this.#raioPortas(de, dir, d - 0.3));
      },
    });
    this.visual.idHumano = a.id;
    this.visual.timeHumano = a.time;
    $('fps').classList.remove('oculto');
    $('fpsSlots').innerHTML = this.kit.map((k, i) => `<span>${i + 1} ${WEAPONS[k].name}</span>`).join('');
  }

  parar() {
    this.ativo = false;
    if (this.fovBase) { this.camera.fov = this.fovBase; this.camera.updateProjectionMatrix(); }
    this.#fecharMinigame();
    this.avisos?.limpar();
    this.visual.idHumano = null;
    this.visual.timeHumano = null;
    for (const d of this.portas) d.bvh.geometry.dispose();
    this.portas = [];
    $('fps').classList.add('oculto');
  }

  // portas trancadas viram caixas sólidas (com BVH próprio) até serem abertas
  #montarPortas() {
    this.portas = Object.values(this.p.portas).map((pt) => {
      const ar = this.dados.areas.find((x) => x.id === pt.id);
      const alto = (typeof ar.teto === 'number' ? ar.teto : ar.piso + 3) - ar.piso;
      const geo = new THREE.BoxGeometry(ar.x1 - ar.x0, alto, ar.z1 - ar.z0);
      geo.translate((ar.x0 + ar.x1) / 2, ar.piso + alto / 2, (ar.z0 + ar.z1) / 2);
      const malha = new THREE.Mesh(geo); // só para o raio do tiro (não é desenhada)
      malha.updateMatrixWorld();
      return { pt, ar, bvh: new MeshBVH(geo), malha };
    });
  }

  #reaparecer() {
    const a = this.a;
    this.player.reset(new THREE.Vector3(a.x, a.y + 0.05, a.z), { hp: a.hpMax, speed: this.p.R.papeis[a.papel].vel ?? 1 });
    this.velBase = this.player.speedMul;
    this.player.eyeOffset = 0;
    // atacante: de frente para a base; defensor: virado para a saída norte do quartel (átrio)
    this.player.yaw = a.time === 'atk' ? Math.atan2(a.x, a.z) : 0;
    this.weapons.setLoadout(this.kit);
    this.danoFlash = 0;
    this.avisos?.limparDanos();
  }

  // ------------------------------------------------------------------ quadro
  quadro(dt, travado) {
    const p = this.p, a = this.a;
    this.effects.update(dt, innerHeight);
    // sons e direção do dano: antes do teste de morte (morto também ouve, e vê de onde veio o tiro fatal)
    this.avisos.quadro(dt, travado);
    // morte e reaparecimento são decididos pela partida
    if (!a.vivo) {
      if (this.vivoAntes) { this.vivoAntes = false; this.#fecharMinigame(); this.player.alive = false; this.audio.hurt(); }
      this.#hud();
      return;
    }
    if (!this.vivoAntes) { this.vivoAntes = true; this.#reaparecer(); this.hpVisto = a.hp; }

    const inp = travado && !this.minigame ? this.input : MUDO;
    this.agachado = false;
    if (travado) {
      if (!this.minigame) this.player.look(this.input.mouse.dx, this.input.mouse.dy);
      this.player.input = inp;
      if (!this.minigame) usarEscada(this.player, this.input, this.mapa.escadas);
      // Ctrl (segurar; C é a alternativa porque Ctrl+W fecha a aba): agachar. Só lê o estado da tecla; Input já solta tudo no keyup, no blur e ao perder o pointer lock. Olho mais baixo, mais devagar, sem correr; os passos viram ruído de raio menor (núcleo)
      const agachado = !this.minigame && this.p.R.passos.ativo && (this.input.key('ControlLeft') || this.input.key('ControlRight') || this.input.key('KeyC'));
      this.player.eyeOffset += ((agachado ? -0.55 : 0) - this.player.eyeOffset) * Math.min(1, dt * 12);
      this.player.speedMul = this.velBase * (agachado ? this.p.R.postura.agachado.vel : 1);
      this.agachado = agachado;
      this.player.update(dt, !this.input.mouse.left && !agachado);
      this.weapons.update(dt, inp, this.player);
    }
    // correndo: a visão abre um pouco (sensação de velocidade)
    const fovAlvo = this.fovBase + (this.player.sprinting && this.player.horizontalSpeed > 1 ? 9 : 0);
    if (Math.abs(this.camera.fov - fovAlvo) > 0.05) { this.camera.fov += (fovAlvo - this.camera.fov) * Math.min(1, dt * 8); this.camera.updateProjectionMatrix(); }
    const pos = this.player.position;
    p.moverHumano(a, pos.x, pos.y, pos.z, this.player.yaw, this.player.moving, {
      postura: this.agachado ? 'agachado' : 'em_pe',
      correndo: this.player.sprinting && this.player.horizontalSpeed > 1,
    });

    // dano recebido
    if (a.hp < this.hpVisto - 0.01) { this.danoFlash = Math.min(1, this.danoFlash + (this.hpVisto - a.hp) / 40); this.player.shake = Math.min(1, this.player.shake + 0.4); this.audio.hurt(); }
    this.hpVisto = a.hp;
    this.danoFlash = Math.max(0, this.danoFlash - dt * 1.2);
    this.bloom = Math.max(0, this.bloom - dt * 0.12);
    this.hitTimer = Math.max(0, this.hitTimer - dt);

    this.#somDosBots();
    if (travado) this.#interacoes(dt);
    if (this.minigame && travado) this.minigame.jogo.atualizar(dt);
    this.#hud();
  }

  // ------------------------------------------------------------------ interação (E)
  // Descobre o que dá para fazer aqui e mostra o aviso. Portas e reparo: segurar E. Sabotagem: E abre o minigame.
  #oQueFazer() {
    const p = this.p, a = this.a, q = this.player.position;
    for (const d of this.portas) {
      if (d.pt.aberta) continue;
      const ar = d.ar;
      const dx = Math.max(ar.x0 - q.x, 0, q.x - ar.x1), dz = Math.max(ar.z0 - q.z, 0, q.z - ar.z1);
      if (Math.hypot(dx, dz) < 1.4 && Math.abs(q.y - ar.piso) < 1.5) {
          if (a.time === 'def') return { tipo: null, texto: 'Porta trancada: você tem a chave, é só passar' };
          const base = this.dados.ritmo.tranca[d.pt.tranca] * (d.pt.tranca === 'hack' ? (p.R.papeis[a.papel].hack ?? 1) : 1);
          return { tipo: 'abrir', porta: d.pt.id, texto: `Segure <kbd>E</kbd> para ${d.pt.tranca === 'hack' ? 'hackear a porta' : 'arrombar o cadeado'} (${base.toFixed(0)} s, faz barulho)` };
      }
    }
    for (const s of p.spots) {
      if (Math.hypot(q.x - s.x, q.z - s.z) > 2 || Math.abs(q.y - s.y) > 1) continue;
      if (a.time === 'atk' && s.estado !== 'sabotado') return { tipo: 'sabotar', spot: s.id, texto: `<kbd>E</kbd> ${s.nome.toLowerCase()} (minigame · avisa os defensores)` };
      if (a.time === 'def' && s.estado === 'sabotado') {
        if (s.reparos >= p.R.reparosPorSpot) return { tipo: null, texto: `Este spot já foi reparado ${p.R.reparosPorSpot === 1 ? 'uma vez' : p.R.reparosPorSpot + ' vezes'} (limite).` };
        return { tipo: 'reparar', spot: s.id, texto: `Segure <kbd>E</kbd> para reparar (${p.R.reparo} s)` };
      }
    }
    const e = escadaEm(this.mapa.escadas, q);
    if (e && q.y < e.y1 - 1) return { tipo: null, texto: 'Escada: olhe para cima e segure <kbd>W</kbd> para subir' };
    return null;
  }

  #interacoes() {
    const p = this.p, a = this.a, inp = this.input;
    if (this.minigame) { this.#minigame(); return; }
    this.alvoE = this.#oQueFazer();
    // ação segurada: soltou E, saiu de perto ou a partida a cancelou (dano)
    if (this.acaoSegurada) {
      const longe = !this.alvoE || this.alvoE.tipo !== this.acaoSegurada.tipo;
      if (!inp.key('KeyE') || longe || !a.acao) { if (a.acao) p.cancelarAcao(a); this.acaoSegurada = null; }
      return;
    }
    if (!this.alvoE?.tipo || !inp.pressed('KeyE')) return;
    if (!p.iniciarAcao(a, this.alvoE)) return;
    if (this.alvoE.tipo === 'sabotar') {
      this.minigame = { id: this.alvoE.spot, jogo: criarMinigame(this.alvoE.spot) };
      this.audio.click(1.2);
    } else {
      this.acaoSegurada = { tipo: this.alvoE.tipo };
    }
  }

  #minigame() {
    const p = this.p, a = this.a, mg = this.minigame;
    const s = p.spots.find((x) => x.id === mg.id);
    // fechou por fora: levou dano, morreu, spot concluído
    if (a.acao?.tipo !== 'sabotar' || s.estado === 'sabotado') { this.#fecharMinigame(s.estado === 'sabotado' ? 'SABOTADO!' : 'interrompido'); return; }
    if (this.input.pressed('KeyQ')) { p.cancelarAcao(a); this.#fecharMinigame('você saiu'); return; }
    for (const code of this.input.justPressed) {
      const r = mg.jogo.tecla(code);
      if (r === 'etapa') { p.contribuir(a, mg.id, 1 / mg.jogo.etapas); this.audio.click(1.6); }
      else if (r === 'erro') this.audio.dryFire();
    }
  }

  #fecharMinigame(motivo) {
    if (!this.minigame) return;
    this.minigame = null;
    this.avisoMinigame = motivo ? { texto: motivo, ate: performance.now() + 1500 } : null;
  }

  // ------------------------------------------------------------------ tiro (raio)
  #tiro(cfg) {
    const p = this.p, a = this.a, cam = this.camera;
    cam.updateMatrixWorld(true);
    const origem = cam.getWorldPosition(new THREE.Vector3());
    const frente = cam.getWorldDirection(new THREE.Vector3());
    const dir = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
    const cima = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    const boca = this.weapons.muzzleWorld(cam, new THREE.Vector3());
    this.effects.muzzle(boca);
    // barulho: a Glock com silenciador é ouvida bem mais perto
    p.ruidoHumano(a, cfg.suppressed ? 10 : undefined);

    let spread = this.weapons.aiming ? cfg.aimSpread : cfg.spread;
    if (!this.player.onGround) spread += 0.04;
    spread += Math.min(0.03, this.player.horizontalSpeed * 0.004) * (this.weapons.aiming ? 0.3 : 1) + this.bloom;

    const danos = new Map(); // alvo -> dano somado dos chumbos
    let cabeca = false;
    for (let i = 0; i < cfg.pellets; i++) {
      const r = Math.sqrt(Math.random()) * spread, ang = Math.random() * Math.PI * 2;
      const d = frente.clone().addScaledVector(dir, Math.cos(ang) * r).addScaledVector(cima, Math.sin(ang) * r).normalize();
      let parede = this.grey.raycast(origem, d, cfg.range);
      const porta = this.#raioPortas(origem, d, parede ? parede.distance : cfg.range);
      let acerto = this.#raioAlvos(origem, d, parede ? parede.distance : cfg.range);
      // porta fechada segura o tiro, menos contra quem está dentro do vão (a mesma regra da visão dos bots)
      if (porta && (!acerto || (porta.distance < acerto.dist && !p.naPorta(porta.id, acerto.alvo)))) { parede = porta; acerto = null; }
      let fim;
      if (acerto) {
        fim = origem.clone().addScaledVector(d, acerto.dist);
        this.effects.enemyHit(fim, d.clone().negate());
        const mult = acerto.cabeca ? HEADSHOT : 1;
        cabeca ||= acerto.cabeca;
        danos.set(acerto.alvo, (danos.get(acerto.alvo) ?? 0) + cfg.damage * mult);
      } else if (parede) {
        fim = parede.point;
        this.effects.impact(fim, parede.normal ?? d.clone().negate());
      } else fim = origem.clone().addScaledVector(d, cfg.range);
      if (i < 3) this.effects.tracer(boca, fim);
    }
    let matou = false;
    for (const [alvo, dano] of danos) {
      p.dano(alvo, dano, a, WEAPONS[this.weapons.current.key].name);
      matou ||= !alvo.vivo;
    }
    if (danos.size) { this.hitTimer = matou ? 0.3 : 0.12; this.matou = matou; this.audio.hit(matou || cabeca); }
    this.bloom = Math.min(0.06, this.bloom + cfg.spread * 0.35);
  }

  // porta fechada mais próxima no caminho do raio (por dentro do vão as faces não contam)
  #raioPortas(o, d, longe) {
    const rc = new THREE.Raycaster(o, d, 0, longe);
    let melhor = null;
    for (const porta of this.portas) {
      if (porta.pt.aberta) continue;
      const h = rc.intersectObject(porta.malha)[0];
      if (h && (!melhor || h.distance < melhor.distance)) melhor = { id: porta.pt.id, distance: h.distance, point: h.point, normal: h.face?.normal };
    }
    return melhor;
  }

  // inimigos (hitbox da pose desenhada: corpo e cabeça) e objetos do Operador (esferas)
  #raioAlvos(o, d, longe) {
    const p = this.p, a = this.a;
    let melhor = null;
    p.agentes.forEach((b, i) => {
      if (!b.vivo || b.time === a.time || b === a) return;
      const acerto = raioPersonagem(o, d, this.visual.hitbox(i));
      if (acerto && acerto.dist < longe && (!melhor || acerto.dist < melhor.dist)) melhor = { alvo: b, ...acerto };
    });
    if (a.time === 'atk') for (const ob of p.objetos) {
      if (!ob.vivo) continue;
      const cy = ob.y + (ob.tipo === 'drone' ? 0 : 0.7);
      const t = raioEsfera(o, d, ob.x, cy, ob.z, 0.5);
      if (t != null && t < longe && (!melhor || t < melhor.dist)) melhor = { alvo: ob, dist: t, cabeca: false };
    }
    return melhor;
  }

  // som dos tiros dos bots (com direção) para o jogador se orientar
  #somDosBots() {
    const q = this.player.position;
    for (const s of this.p.tiros) {
      if (this.tirosOuvidos.has(s)) continue;
      this.tirosOuvidos.add(s);
      const dx = s.de[0] - q.x, dz = s.de[2] - q.z, dist = Math.hypot(dx, s.de[1] - q.y, dz);
      if (dist > 50 || dist < 0.5) continue;
      // estéreo: lado do som em relação para onde o jogador olha
      const ang = Math.atan2(-dx, -dz) - this.player.yaw;
      this.audio.enemyShot(Math.max(-1, Math.min(1, -Math.sin(ang))), dist);
    }
  }

  // ------------------------------------------------------------------ HUD
  #hud() {
    const p = this.p, a = this.a;
    const w = this.weapons.current;
    $('fpsVida').style.width = `${Math.max(0, (a.hp / a.hpMax) * 100)}%`;
    $('fpsVidaNum').textContent = Math.max(0, Math.ceil(a.hp));
    $('fpsArma').textContent = w ? w.cfg.name : '';
    $('fpsMun').innerHTML = w ? `<b>${w.mag}</b> / ${w.reserve}` : '';
    $('fpsPapel').textContent = `${a.nome} · ${a.time === 'atk' ? 'ATACANTE' : 'DEFENSOR'} · ${a.papel}${p.dificuldade ? ` · bots: ${{ facil: 'fácil', normal: 'normal', dificil: 'difícil' }[p.dificuldade]}` : ''}`;
    $('fpsDano').style.opacity = this.danoFlash.toFixed(2);
    $('fpsHit').className = this.hitTimer > 0 ? (this.matou ? 'show kill' : 'show') : '';
    $('fpsMira').classList.toggle('oculto', !!this.minigame || this.weapons.aiming);
    const protegido = p.t < a.protegidoAte;
    $('fpsProtegido').classList.toggle('oculto', !protegido || !a.vivo);

    // morte
    $('fpsMorte').classList.toggle('oculto', a.vivo);
    if (!a.vivo) $('fpsMorte').innerHTML = `VOCÊ CAIU<small>volta em ${Math.max(0, a.reaparecerEm - p.t).toFixed(1)} s ${a.time === 'atk' ? '(num ponto aleatório da superfície)' : '(no quartel)'}</small>`;

    // aviso de interação e barra de progresso
    let aviso = '', prog = null;
    if (this.minigame) {
      const mg = this.minigame.jogo, s = p.spots.find((x) => x.id === this.minigame.id);
      $('fpsMinigame').innerHTML = `<h3>${mg.titulo}</h3><div class="mg-ajuda">${mg.ajuda}</div>${mg.html()}
        <div class="mg-prog"><div style="width:${(s.progresso * 100).toFixed(0)}%"></div></div>
        <div class="mg-sub">etapa ${Math.min(mg.etapa + 1, mg.etapas)} de ${mg.etapas} · progresso do spot ${(s.progresso * 100).toFixed(0)}% · <kbd>Q</kbd> sair</div>`;
      $('fpsMinigame').classList.toggle('erro', mg.erroFlash > 0);
    } else if (a.vivo) {
      if (a.acao?.tipo === 'abrir') { aviso = 'Abrindo… (solte <kbd>E</kbd> para parar)'; prog = 1 - a.acao.resta / a.acao.total; }
      else if (a.acao?.tipo === 'reparar') { const s = p.spots.find((x) => x.id === a.acao.spot); aviso = 'Reparando…'; prog = s.reparo; }
      else if (this.alvoE) aviso = this.alvoE.texto;
      if (this.avisoMinigame && performance.now() < this.avisoMinigame.ate) aviso = `<b>${this.avisoMinigame.texto}</b>`;
    }
    $('fpsMinigame').classList.toggle('oculto', !this.minigame);
    $('fpsAviso').innerHTML = aviso;
    $('fpsAviso').classList.toggle('oculto', !aviso);
    $('fpsBarra').classList.toggle('oculto', prog == null);
    if (prog != null) $('fpsBarra').firstElementChild.style.width = `${(prog * 100).toFixed(0)}%`;
  }

  // a arma é desenhada por cima do mundo, numa cena própria
  desenharArma(renderer) {
    if (!this.ativo || !this.a.vivo) return;
    renderer.clearDepth();
    renderer.render(this.weapons.scene, this.weapons.camera);
  }

  setAspect(r) { this.weapons?.setAspect(r); }
}

// distância ao longo do raio (o, d unitário) até a cápsula vertical em (x, y0..y1, z) de raio r, ou null
export function raioCapsula(o, d, x, y0, z, y1, r) {
  // ponto mais próximo entre o raio e o eixo da cápsula (segmento vertical)
  const wx = o.x - x, wy = o.y - y0, wz = o.z - z;
  const a = 1, b = d.y, c = 1, dd = d.x * wx + d.y * wy + d.z * wz, e = wy;
  const den = a * c - b * b;
  let t, s;
  if (den < 1e-6) { t = 0; s = e; } else { t = (b * e - c * dd) / den; s = (a * e - b * dd) / den; }
  s = Math.max(0, Math.min(y1 - y0, s));
  t = Math.max(0, b * s - dd); // reprojeta t com s limitado…
  s = Math.max(0, Math.min(y1 - y0, e + b * t)); // …e s com o novo t
  const px = o.x + d.x * t - x, py = o.y + d.y * t - (y0 + s), pz = o.z + d.z * t - z;
  if (px * px + py * py + pz * pz > r * r) return null;
  return t;
}

// o raio contra a hitbox de um personagem (personagem.js): { dist, cabeca } ou null
export function raioPersonagem(o, d, { corpo, cabeca }) {
  let tc = null;
  for (const c of corpo) {
    const t = raioCapsula(o, d, c.x, c.de + c.r, c.z, c.ate - c.r, c.r);
    if (t != null && (tc == null || t < tc)) tc = t;
  }
  const testa = raioEsfera(o, d, cabeca.x, cabeca.y, cabeca.z, cabeca.r);
  // o tronco é mais largo que a cabeça e pode vir "antes" dela no raio: a cabeça ganha se estiver logo atrás
  if (testa != null && (tc == null || testa < tc + 0.3)) return { dist: Math.min(testa, tc ?? testa), cabeca: true };
  return tc == null ? null : { dist: tc, cabeca: false };
}

export function raioEsfera(o, d, x, y, z, r) {
  const wx = x - o.x, wy = y - o.y, wz = z - o.z;
  const t = wx * d.x + wy * d.y + wz * d.z;
  if (t < 0) return null;
  const px = wx - d.x * t, py = wy - d.y * t, pz = wz - d.z * t;
  return px * px + py * py + pz * pz <= r * r ? t : null;
}
