import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { loadFBX, loadPixelTexture, loadClip, loadOBJ } from './assets.js';
import { Animator, GunAnimator } from './animator.js';
import { WEAPONS, RENDER } from './config.js';

const CM = 0.01; // os FBX do pacote estão em centímetros
const AKIMBO_OFFSET = 0.055; // afastamento lateral de cada mão nas armas duplas (m)
// Altura (cm) do corpo das armas PSX na mão, para casar com a empunhadura da Pistol_01
const PSX_BODY_HEIGHT = 12.5;
// Ajustes finos por modelo PSX: escala relativa e deslocamento (cm, espaço da mão: x=frente, y=cima, z=direita)
const PSX_FIT = {
  Beretta: { scale: 1.0, offset: [0, 0, 0] },
  Glock: { scale: 1.0, offset: [0, 0, 0] },
  HighCaliber: { scale: 1.0, offset: [0, 0, 0] },
  USP: { scale: 1.0, offset: [0, 0, 0] },
  Python: { scale: 1.0, offset: [0, 0, 0] },
  Snub: { scale: 1.0, offset: [0, 0, 0] },
  Special38: { scale: 1.0, offset: [0, 0, 0] },
};

// "Viewmodel": braços + arma renderizados numa cena própria, por cima do mundo.
//  - hands[0]: braços normais (mão direita segura a arma)
//  - hands[1]: cópia espelhada, usada só pelas armas duplas (akimbo)
export class WeaponSystem {
  constructor(audio) {
    this.audio = audio;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(RENDER.viewmodelFov, 1, 0.01, 10);
    this.scene.add(this.camera);
    this.all = {};       // todas as armas montadas, por chave de WEAPONS
    this.weapons = [];   // kit da classe atual (teclas 1..N)
    this.index = 0;
    this.state = 'idle'; // idle | drawing | hiding | reloading
    this.cooldown = 0;
    this.aiming = false;
    this.aimBlend = 0;
    this.sway = new THREE.Vector2();
    this.swayTarget = new THREE.Vector2();
    this.onFire = null; // (cfg) => void
    this.flashTime = 0;
    this.shells = [];
    this.triggerHeld = false;
    this.cancelShellReload = false;
    this.timers = [];
    this.proc = null;    // recarga procedural em andamento (PSX duplas e revólveres)
    this.procDip = 0;    // deslocamentos dos braços durante ela
    this.procPitch = 0;
  }

  // ------------------------------------------------------------------ carga
  async load(manifest) {
    const [arms, armsTex, projFbx, projTex, flashTex] = await Promise.all([
      loadFBX('assets/arms/FP_Arms.fbx'),
      loadPixelTexture('assets/arms/FPS_Arms_Albedo.png'),
      loadFBX('assets/fx/Projectiles.fbx'),
      loadPixelTexture('assets/fx/Projectiles_Albedo.png'),
      loadPixelTexture('assets/fx/MuzzleFlash.png'),
    ]);
    this.projMat = new THREE.MeshLambertMaterial({ map: projTex });

    // --- braços (mão principal + cópia espelhada)
    this.#retexture(arms, new THREE.MeshLambertMaterial({ map: armsTex }));
    const armsB = SkeletonUtils.clone(arms);
    this.hands = [arms, armsB].map((a, i) => {
      a.scale.set(CM, CM, i === 0 ? CM : -CM); // espelha no eixo lateral (Z do rig)
      this.scene.add(a);
      return {
        arms: a,
        animator: new Animator(a),
        handItem: a.getObjectByName('hand_item_r'),
        cameraBone: a.getObjectByName('camera'),
        upperArmL: a.getObjectByName('upperArm_l'),
        handR: a.getObjectByName('hand_r'),
        lowerArmR: a.getObjectByName('lowerArm_r'),
      };
    });
    this.hands[1].arms.visible = false;
    // correção: o rig olha para +X; a câmera do three olha para -Z
    this.camCorr = new THREE.Matrix4().makeRotationY(-Math.PI / 2).multiply(new THREE.Matrix4().makeScale(1 / CM, 1 / CM, 1 / CM));
    this.rootBase = new THREE.Matrix4().makeScale(CM, CM, CM);

    // --- luz do viewmodel
    this.scene.add(new THREE.HemisphereLight(0xb8c4e0, 0x3a3530, 2.2));
    const dir = new THREE.DirectionalLight(0xffe2c0, 1.6);
    dir.position.set(1, 2, 1);
    this.scene.add(dir);
    this.flashLight = new THREE.PointLight(0xffb060, 0, 4, 1.5);
    this.scene.add(this.flashLight);

    // --- cápsulas (efeito de ejeção)
    this.shellMeshes = {};
    projFbx.traverse((o) => { if (o.isMesh) this.shellMeshes[o.name] = o; });

    // --- clarão do cano
    this.flash = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: flashTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, color: 0xffd8a0 }),
    );
    this.flash.visible = false;
    this.flash.renderOrder = 10;
    this.scene.add(this.flash);

    // --- rigs de animação (RetroWeaponsPack)
    const rigIds = new Set(['Pistol_01']);
    for (const cfg of Object.values(WEAPONS)) if (cfg.kind === 'rigged') rigIds.add(cfg.rig);
    this.rigs = {};
    await Promise.all([...rigIds].map(async (id) => { this.rigs[id] = await this.#loadRig(id, manifest.weapons[id]); }));

    // --- modelos PSX
    const psxIds = new Set(Object.values(WEAPONS).filter((c) => c.kind === 'psx').map((c) => c.model));
    this.psxModels = {};
    await Promise.all([...psxIds].map(async (id) => { this.psxModels[id] = await loadOBJ('assets/' + manifest.psxGuns[id]); }));

    // --- monta todas as armas
    for (const [key, cfg] of Object.entries(WEAPONS)) this.all[key] = this.#buildWeapon(key, cfg);
  }

  async #loadRig(id, m) {
    const base = `assets/weapons/${id}/`;
    const clipNames = Object.keys(m.arms);
    const gunNames = Object.keys(m.gun);
    const [gun, tex, extra, armClips, gunClips] = await Promise.all([
      loadFBX(base + m.mesh),
      loadPixelTexture(base + m.texture),
      m.extra ? loadFBX(base + m.extra) : null,
      Promise.all(clipNames.map((k) => loadClip(base + m.arms[k], k))),
      Promise.all(gunNames.map((k) => loadClip(base + m.gun[k], k))),
    ]);
    // As animações da arma também gravam a rotação da raiz do esqueleto (<Arma>_Armature).
    // Na escopeta elas usam o eixo "normal" enquanto a malha veio girada 180°, o que
    // desalinha ossos e malha. A raiz é estática: removemos essas faixas.
    for (const c of gunClips) c.tracks = c.tracks.filter((t) => !t.name.startsWith(`${id}_Armature.`));
    const mat = new THREE.MeshLambertMaterial({ map: tex });
    this.#retexture(gun, mat);
    this.#normalizeOrientation(gun);
    this.#attachMagazine(gun, extra, mat);
    return {
      id, gun,
      clips: Object.fromEntries(clipNames.map((k, i) => [k, armClips[i]])),
      gunClips: Object.fromEntries(gunNames.map((k, i) => [k, gunClips[i]])),
    };
  }

  #buildWeapon(key, cfg) {
    const w = { key, cfg, mag: cfg.mag, reserve: cfg.reserve, units: [], nextUnit: 0 };
    if (cfg.kind === 'rigged') {
      w.rig = this.rigs[cfg.rig];
      const unit = { hand: this.hands[0], gun: w.rig.gun, gunAnim: new GunAnimator(w.rig.gun) };
      unit.hand.handItem.add(unit.gun);
      unit.gun.visible = false;
      this.#computeMuzzle(unit);
      w.units.push(unit);
    } else {
      w.rig = this.rigs.Pistol_01; // animações de braço de pistola
      const hands = cfg.akimbo ? this.hands : [this.hands[0]];
      for (const hand of hands) w.units.push(this.#buildPsxUnit(cfg, hand));
    }
    return w;
  }

  // Monta uma arma PSX (OBJ estático) na mão, alinhada à empunhadura da Pistol_01.
  #buildPsxUnit(cfg, hand) {
    const model = this.psxModels[cfg.model].clone(true);
    const show = new Set(cfg.parts.show);
    model.traverse((o) => { if (o.isMesh) { o.visible = show.has(o.name); o.frustumCulled = false; } });
    const fit = PSX_FIT[cfg.model] ?? { scale: 1, offset: [0, 0, 0] };
    const body = model.getObjectByName(cfg.parts.body);
    const box = new THREE.Box3().setFromObject(body);
    const s = (PSX_BODY_HEIGHT / (box.max.y - box.min.y)) * fit.scale;
    model.scale.setScalar(s);
    // traseira do corpo em x=-3.5 cm, base da empunhadura em y=0, centrado em z
    model.position.set(-3.5 - box.min.x * s + fit.offset[0], -box.min.y * s + fit.offset[1], -((box.min.z + box.max.z) / 2) * s + fit.offset[2]);
    const holder = new THREE.Group();
    holder.add(model);
    hand.handItem.add(holder);
    holder.visible = false;
    model.updateMatrix();

    const unit = { hand, gun: holder, model, parts: [] };
    // proxy: Pistol_01 invisível cujos ossos Slide/Magazine guiam as peças do modelo
    const proxy = SkeletonUtils.clone(this.rigs.Pistol_01.gun);
    proxy.traverse((o) => { if (o.isMesh) o.visible = false; });
    hand.handItem.add(proxy);
    proxy.updateMatrixWorld(true);
    unit.proxy = proxy;
    unit.gunAnim = new GunAnimator(proxy);
    const A = model.matrix.clone();
    const Ainv = A.clone().invert();
    const proxyInv = new THREE.Matrix4().copy(proxy.matrixWorld).invert();
    for (const [partKey, boneName] of [['slide', 'Slide'], ['mag', 'Magazine']]) {
      const mesh = cfg.parts[partKey] && model.getObjectByName(cfg.parts[partKey]);
      const bone = proxy.getObjectByName(boneName);
      if (!mesh || !bone) continue;
      const restInv = proxyInv.clone().multiply(bone.matrixWorld).invert();
      mesh.matrixAutoUpdate = false;
      unit.parts.push({ key: partKey, mesh, bone, restInv, A, Ainv });
    }
    // revólver: tambor gira em torno do eixo do cano (X do modelo), pelo centro do tambor
    if (cfg.parts.cylinder) {
      const cyl = model.getObjectByName(cfg.parts.cylinder);
      const c = new THREE.Box3().setFromObject(cyl.clone()).getCenter(new THREE.Vector3());
      const pivot = new THREE.Group();
      pivot.position.copy(c);
      model.add(pivot);
      cyl.position.sub(c);
      pivot.add(cyl);
      unit.cylinder = { pivot, angle: 0, target: 0 };
    }
    unit.topPart = model.getObjectByName(cfg.parts.slide ?? cfg.parts.body);
    this.#computeMuzzle(unit);
    return unit;
  }

  // Altura da linha de mira: a pose de mira (aimIdle) alinha o topo da Pistol_01 ao centro da tela;
  // a diferença para o topo do modelo PSX vira um deslocamento da câmera ao mirar.
  // Medido com a arma já na mão (matrizes e esqueleto atualizados).
  #measureSight(u) {
    const h = u.hand.handItem;
    h.updateWorldMatrix(true, true);
    const v = new THREE.Vector3();
    let proxyTop = -Infinity;
    u.proxy.traverse((o) => {
      if (!o.isMesh) return;
      o.skeleton?.update();
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        o.getVertexPosition(i, v);
        proxyTop = Math.max(proxyTop, h.worldToLocal(o.localToWorld(v)).y);
      }
    });
    const pos = u.topPart.geometry.attributes.position;
    let modelTop = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      modelTop = Math.max(modelTop, h.worldToLocal(u.topPart.localToWorld(v)).y);
    }
    u.sightDrop = Number.isFinite(proxyTop - modelTop) ? proxyTop - modelTop : 0;
  }

  #retexture(root, mat) {
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = false; // malhas skinned mudam de lugar com a animação
      if (Array.isArray(o.material)) {
        // índice 0 = textura da arma, índice 1 = textura de projéteis (ver Readme do pacote)
        o.material = o.material.map((_, i) => (i === 0 ? mat : this.projMat));
      } else o.material = mat;
    });
  }

  // Alguns FBX do pacote (a escopeta) foram exportados com outro eixo frontal:
  // os nós de topo vêm com rotação (-90°, 0, 180°) em vez de (-90°, 0, 0).
  #normalizeOrientation(gun) {
    const ref = gun.children.find((c) => c.isSkinnedMesh || c.isMesh) ?? gun.children[0];
    if (!ref) return;
    const expected = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    const fix = expected.multiply(ref.quaternion.clone().invert());
    if (Math.abs(fix.w) > 0.9999) return;
    gun.quaternion.premultiply(fix);
    gun.updateMatrixWorld(true);
  }

  // Encaixa o carregador (que vem num FBX separado) no osso "Magazine" da arma.
  #attachMagazine(gun, extra, mat) {
    if (!extra) return;
    const bone = gun.getObjectByName('Magazine');
    if (!bone) return;
    let mag = null;
    extra.traverse((o) => { if (o.isMesh && !mag && /Full|2\+Bullets|Magazine2/i.test(o.name)) mag = o; });
    if (!mag) return;
    this.#retexture(mag, mat);
    gun.add(mag);
    gun.updateMatrixWorld(true);
    bone.attach(mag);
  }

  // Ponta do cano: fatia mais à frente (+X) das malhas visíveis, no espaço de hand_item_r.
  #computeMuzzle(unit) {
    const { hand, gun } = unit;
    const wasVisible = gun.visible;
    hand.arms.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(hand.handItem.matrixWorld).invert();
    const pts = [];
    const v = new THREE.Vector3();
    gun.traverse((o) => {
      if (!o.isMesh || !o.visible || (o !== gun && !isVisibleChain(o, gun))) return;
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        o.getVertexPosition(i, v);
        v.applyMatrix4(o.matrixWorld).applyMatrix4(inv);
        pts.push(v.clone());
      }
    });
    gun.visible = wasVisible;
    let maxX = -Infinity;
    for (const p of pts) maxX = Math.max(maxX, p.x);
    const box = new THREE.Box3();
    for (const p of pts) if (p.x > maxX - 1.2) box.expandByPoint(p);
    const c = box.getCenter(new THREE.Vector3());
    unit.muzzle = new THREE.Object3D();
    unit.muzzle.position.set(maxX + 1.5, c.y, c.z);
    hand.handItem.add(unit.muzzle);
    const all = new THREE.Box3().setFromPoints(pts);
    unit.ejector = new THREE.Object3D();
    unit.ejector.position.set(all.min.x + (all.max.x - all.min.x) * 0.45, all.max.y - 1, c.z);
    hand.handItem.add(unit.ejector);
  }

  // ------------------------------------------------------------------ kit / estado
  get current() { return this.weapons[this.index]; }

  setAspect(a) { this.camera.aspect = a; this.camera.updateProjectionMatrix(); }

  // Define o kit (lista de chaves de WEAPONS) e recarrega tudo.
  setLoadout(keys) {
    this.#clearTimers();
    this.#endProc();
    for (const w of Object.values(this.all)) for (const u of w.units) u.gun.visible = false;
    this.weapons = keys.map((k) => this.all[k]);
    for (const w of this.weapons) { w.mag = w.cfg.mag; w.reserve = w.cfg.reserve; w.nextUnit = 0; }
    this.index = 0;
    this.lastIndex = undefined;
    this.#equip();
    this.#draw();
  }

  #equip() {
    const w = this.current;
    for (const u of w.units) u.gun.visible = true;
    const akimbo = !!w.cfg.akimbo;
    // nas armas duplas cada rig mostra só o braço direito (o esquerdo é "recolhido")
    for (const h of this.hands) h.upperArmL.scale.setScalar(akimbo ? 0.001 : 1);
    this.hands[0].arms.visible = true; // pode ter ficado oculto por uma recarga interrompida
    this.hands[1].arms.visible = akimbo;
    this.hands[0].arms.position.z = akimbo ? AKIMBO_OFFSET : 0;
    this.hands[1].arms.position.z = akimbo ? -AKIMBO_OFFSET : 0;
  }

  get #activeHands() { return this.current.cfg.akimbo ? this.hands : [this.hands[0]]; }

  // toca uma animação de braço em todas as mãos ativas (callback só na principal)
  #playArms(name, opts = {}) {
    const clip = this.current.rig.clips[name];
    this.#activeHands.forEach((h, i) => h.animator.playOnce(clip, i === 0 ? opts : { ...opts, onDone: null }));
  }

  #later(ms, fn) { const id = setTimeout(fn, ms); this.timers.push(id); }
  #clearTimers() { this.timers.forEach(clearTimeout); this.timers = []; }

  #draw() {
    const w = this.current;
    this.state = 'drawing';
    for (const u of w.units) u.gunAnim.stop();
    this.#playArms('draw', { fade: 0.01, timeScale: 1.4, onDone: () => { this.state = 'idle'; } });
    this.audio.click(0.7);
  }

  switchTo(i) {
    if (i === this.index || i < 0 || i >= this.weapons.length) return;
    if (this.state === 'hiding') { this.pendingIndex = i; return; }
    this.#clearTimers();
    this.#endProc();
    this.pendingIndex = i;
    this.lastIndex = this.index;
    this.state = 'hiding';
    this.aiming = false;
    this.#playArms('hide', {
      fade: 0.05, timeScale: 1.8,
      onDone: () => {
        for (const u of this.current.units) u.gun.visible = false;
        this.index = this.pendingIndex;
        this.#equip();
        this.#draw();
      },
    });
  }

  reload() {
    const w = this.current;
    const cfg = w.cfg;
    if (this.state !== 'idle' || w.mag >= cfg.mag || w.reserve <= 0) return;
    this.state = 'reloading';
    this.aiming = false;
    const refill = () => {
      const take = Math.min(cfg.mag - w.mag, w.reserve);
      w.mag += take;
      w.reserve -= take;
    };

    if (cfg.shellReload) {
      this.cancelShellReload = false;
      this.#playArms('reloadStart', { onDone: () => this.#shellStep() });
      return;
    }
    if (cfg.revolver || cfg.akimbo) {
      // armas PSX duplas e revólveres não têm clipe de recarga: animação procedural
      this.proc = { w, t: 0, dur: cfg.revolver ? 1.75 : 1.5, refill, events: new Set() };
      return;
    }
    for (const u of w.units) u.gunAnim.play(w.rig.gunClips.reload, { clamp: false });
    this.#playArms('reload', { onDone: () => { refill(); this.state = 'idle'; } });
    this.audio.click(0.9);
    this.#later(600, () => this.audio.click(1.1));
  }

  #shellStep() {
    const w = this.current;
    const u = w.units[0];
    if (this.cancelShellReload || w.mag >= w.cfg.mag || w.reserve <= 0) {
      u.gunAnim.play(w.rig.gunClips.reloadEnd);
      this.#playArms('reloadEnd', { onDone: () => { this.state = 'idle'; } });
      return;
    }
    u.gunAnim.play(w.rig.gunClips.reloadStep);
    this.#playArms('reloadStep', {
      fade: 0.04,
      onDone: () => {
        w.mag++; w.reserve--;
        this.audio.click(1.3);
        this.#shellStep();
      },
    });
  }

  // ------------------------------------------------------------------ recarga procedural
  // Pistolas duplas: giram para dentro, o carregador cai, as mãos descem, carregador novo sobe.
  // Revólveres: cano para cima, cápsulas caem, cano para baixo, 3 cartuchos, fecha.
  #updateProc(dt) {
    const p = this.proc;
    const w = p.w;
    p.t += dt;
    const t = p.t;
    const ss = (a, b) => THREE.MathUtils.smoothstep(t, a, b); // 0→1 entre a e b
    const once = (name, at, fn) => { if (t >= at && !p.events.has(name)) { p.events.add(name); fn(); } };
    let roll = 0, pitch = 0;
    if (w.cfg.revolver) {
      const k = w.cfg.akimbo ? 0.65 : 1; // duplas: movimento menor (as mãos ficam perto das bordas)
      roll = 0.35 * k * (ss(0.05, 0.3) - ss(1.15, 1.45));
      pitch = k * (0.5 * ss(0, 0.3) - 0.85 * ss(0.4, 0.65) + 0.35 * ss(1.15, 1.45));
      this.procDip = 0;
      this.procPitch = 0;
      once('open', 0.15, () => this.audio.click(0.8));
      once('dump', 0.32, () => { for (const u of w.units) for (let k = 0; k < 3; k++) this.#ejectShell(u, w.cfg, true); });
      for (const [k, at] of [[0, 0.75], [1, 0.9], [2, 1.05]]) {
        once('load' + k, at, () => {
          this.audio.click(1.5);
          for (const u of w.units) if (u.cylinder) u.cylinder.target += Math.PI / 3;
        });
      }
      once('refill', 1.05, p.refill);
      once('close', 1.3, () => this.audio.click(0.7));
    } else {
      roll = 0.75 * (ss(0, 0.25) - ss(1.05, 1.35));
      pitch = 0.15 * (ss(0, 0.25) - ss(1.05, 1.35));
      this.procDip = -0.015 * (ss(0.35, 0.6) - ss(0.85, 1.1));
      this.procPitch = 0;
      const drop = ss(0.22, 0.42), insert = ss(0.8, 0.98);
      for (const u of w.units) {
        u.magOffset = -2.5 * (t < 0.7 ? drop : 1 - insert);
        u.magHidden = t >= 0.42 && t < 0.8;
      }
      once('drop', 0.22, () => this.audio.click(0.8));
      once('refill', 0.8, p.refill);
      once('insert', 0.98, () => this.audio.click(1.1));
      once('rack', 1.2, () => this.audio.click(0.9));
    }
    p.roll = roll;
    p.pitch = pitch;
    if (t >= p.dur) { this.#endProc(); this.state = 'idle'; }
  }

  // Gira antebraço (60%) e punho (40%) em torno dos eixos da arma na mão (x = cano, z = lateral),
  // depois da animação base. Contas relativas à raiz do rig, sem a escala espelhada das armas duplas.
  #twistArm(h, roll, pitch) {
    h.arms.updateMatrixWorld(true);
    _pinv.copy(h.arms.matrixWorld).invert();
    _m.multiplyMatrices(_pinv, h.handItem.matrixWorld).decompose(_v, _qa, _s);
    for (const [bone, k] of [[h.lowerArmR, 0.6], [h.handR, 0.4]]) {
      _qb.setFromEuler(_e.set(roll * k, 0, pitch * k));
      _qb.premultiply(_qa).multiply(_qc.copy(_qa).invert()); // rotação nos eixos da arma, em espaço da raiz
      _m.multiplyMatrices(_pinv, bone.parent.matrixWorld).decompose(_v, _qc, _s);
      _qb.premultiply(_qd.copy(_qc).invert()).multiply(_qc);   // para o espaço do pai do osso
      bone.quaternion.premultiply(_qb);
      bone.updateMatrixWorld(true);
    }
  }

  #endProc() {
    if (this.proc) {
      for (const u of this.proc.w.units) { u.magOffset = 0; u.magHidden = false; }
    }
    this.proc = null;
    this.procDip = 0;
    this.procPitch = 0;
  }

  // munição: por calibre (caixas que os drones largam) ou para todas
  addAmmoCaliber(caliber, mags = 1) {
    let any = false;
    for (const w of this.weapons) if (!caliber || w.cfg.caliber === caliber) { w.reserve += Math.ceil(w.cfg.mag * mags); any = true; }
    return any;
  }

  addAmmo(mags) { this.addAmmoCaliber(null, mags); }

  // ------------------------------------------------------------------ frame
  update(dt, input, player) {
    if (!this.weapons.length) return;
    const w = this.current;
    const cfg = w.cfg;
    this.cooldown = Math.max(0, this.cooldown - dt);

    // troca de arma
    for (let i = 0; i < this.weapons.length; i++) if (input.pressed('Digit' + (i + 1))) this.switchTo(i);
    if (input.mouse.wheel) this.switchTo((this.index + input.mouse.wheel + this.weapons.length) % this.weapons.length);
    if (input.pressed('KeyQ') && this.lastIndex !== undefined) this.switchTo(this.lastIndex);

    if (input.pressed('KeyR')) this.reload();

    // mira (armas duplas não têm mira pela alça)
    this.aiming = input.mouse.right && this.state === 'idle' && !player.sprinting && player.alive && !cfg.akimbo;
    player.aiming = this.aiming;
    this.aimBlend += ((this.aiming ? 1 : 0) - this.aimBlend) * Math.min(1, dt * 12);

    // disparo
    const trigger = input.mouse.left && player.alive;
    const pressed = input.mouse.leftPressed;
    if (this.state === 'reloading' && cfg.shellReload && pressed && w.mag > 0) this.cancelShellReload = true;
    if (trigger && this.state === 'idle' && this.cooldown <= 0 && (cfg.auto || pressed || !this.triggerHeld)) {
      if (w.mag > 0) this.#fire(w, player);
      else if (pressed) { this.audio.dryFire(); this.cooldown = 0.25; if (w.reserve > 0) this.reload(); }
    }
    this.triggerHeld = trigger;

    // loop base de animação
    const moving = player.moving && player.onGround;
    const c = w.rig.clips;
    let base = c.idle;
    if (this.aiming) base = moving ? c.aimWalk : c.aimIdle;
    else if (player.sprinting && moving) base = c.run;
    else if (moving) base = c.walk;
    const ts = base === c.walk || base === c.aimWalk ? THREE.MathUtils.clamp(player.horizontalSpeed / 4.5, 0.6, 1.4) : 1;
    for (const h of this.#activeHands) h.animator.setBase(base, 0.18, ts);

    // balanço (sway) do viewmodel com o mouse
    const swayAmt = this.aiming ? 0.15 : 1;
    this.swayTarget.set(
      THREE.MathUtils.clamp(-input.mouse.dx * 0.0009, -0.05, 0.05) * swayAmt,
      THREE.MathUtils.clamp(input.mouse.dy * 0.0009, -0.05, 0.05) * swayAmt,
    );
    this.sway.lerp(this.swayTarget, Math.min(1, dt * 10));
    if (this.proc) this.#updateProc(dt);
    for (const h of this.hands) {
      h.arms.rotation.set(0, this.sway.x, this.sway.y + this.procPitch); // rig olha para +X
      h.arms.position.y = this.procDip;
    }

    for (const h of this.#activeHands) {
      h.animator.update(dt);
      if (this.proc && (this.proc.roll || this.proc.pitch)) this.#twistArm(h, this.proc.roll, this.proc.pitch);
    }
    for (const u of w.units) {
      u.gunAnim.update(dt);
      if (u.parts) this.#updatePsxParts(u);
      if (u.cylinder) {
        const cy = u.cylinder;
        cy.angle += (cy.target - cy.angle) * Math.min(1, dt * 25);
        cy.pivot.rotation.x = cy.angle;
      }
    }
    this.#syncCamera();

    // FOV
    this.camera.fov = RENDER.viewmodelFov - this.aimBlend * 12;
    this.camera.updateProjectionMatrix();

    // clarão
    this.flashTime -= dt;
    this.flash.visible = this.flashTime > 0;
    this.flashLight.intensity = this.flashTime > 0 ? 6 : 0;

    this.#updateShells(dt);
  }

  // Câmera do viewmodel no osso "camera" da mão principal, ignorando a raiz do rig
  // (deslocamento das armas duplas e balanço). Assim o balanço move os braços na tela.
  #syncCamera() {
    const h = this.hands[0];
    h.arms.updateMatrixWorld(true);
    _m.copy(h.arms.matrixWorld).invert().multiply(h.cameraBone.matrixWorld);
    _m.premultiply(this.rootBase).multiply(this.camCorr);
    _m.decompose(this.camera.position, this.camera.quaternion, this.camera.scale);
    // armas PSX: desce a câmera ao mirar para a alça do modelo ficar no centro
    const u0 = this.current?.units[0];
    if (u0?.proxy && this.aimBlend > 0.001) {
      if (u0.sightDrop === undefined) this.#measureSight(u0);
      this.camera.translateY(-u0.sightDrop * CM * this.aimBlend);
    }
    this.camera.updateMatrixWorld(true);
    if (this.hands[1].arms.visible) this.hands[1].arms.updateMatrixWorld(true);
  }

  // peças das armas PSX seguem o deslocamento dos ossos da Pistol_01 invisível
  #updatePsxParts(u) {
    u.proxy.updateMatrixWorld(true);
    _pinv.copy(u.proxy.matrixWorld).invert();
    for (const p of u.parts) {
      // D = (osso agora) * (osso em repouso)^-1, no espaço da mão
      _d.copy(_pinv).multiply(p.bone.matrixWorld).multiply(p.restInv);
      p.mesh.matrix.copy(p.Ainv).multiply(_d).multiply(p.A);
      if (p.key === 'mag' && u.magOffset) p.mesh.matrix.premultiply(_t.makeTranslation(0, u.magOffset, 0));
      if (p.key === 'mag') p.mesh.visible = !u.magHidden;
      p.mesh.matrixWorldNeedsUpdate = true;
    }
  }

  #fire(w, player) {
    const cfg = w.cfg;
    w.mag--;
    this.cooldown = 60 / cfg.rpm;
    // armas duplas alternam a mão
    const ui = w.nextUnit % w.units.length;
    w.nextUnit++;
    const u = w.units[ui];
    const clips = w.rig.clips;
    const clip = this.aiming ? (clips.aimFire ?? clips.fire) : clips.fire;
    const ts = Math.max(1, (clip.duration * 0.85) / Math.max(this.cooldown, 0.001));
    u.hand.animator.playOnce(clip, { fade: 0.03, timeScale: cfg.auto ? Math.min(ts, 3) : 1 });
    if (w.mag === 0 && w.rig.gunClips.empty && cfg.kind === 'rigged') u.gunAnim.play(w.rig.gunClips.empty, { clamp: true });
    else u.gunAnim.play(w.rig.gunClips.fire, { timeScale: cfg.auto ? Math.min(ts, 3) : 1 });
    if (u.cylinder) u.cylinder.target += Math.PI / 3;
    this.audio.shot(cfg.sound);
    player.addRecoil(cfg.recoil);
    if (!cfg.suppressed) this.#muzzleFlash(u, cfg);
    if (!cfg.revolver) this.#ejectShell(u, cfg);
    this.lastMuzzleUnit = u;
    this.onFire?.(cfg, this.aiming);
  }

  #muzzleFlash(u, cfg) {
    u.muzzle.updateMatrixWorld(true);
    const p = u.muzzle.getWorldPosition(new THREE.Vector3());
    this.flash.position.copy(p);
    this.flash.quaternion.copy(this.camera.getWorldQuaternion(new THREE.Quaternion()));
    this.flash.rotateZ(Math.random() * Math.PI * 2);
    const s = (cfg.pellets > 1 || cfg.damage > 60 ? 0.5 : 0.32) * (0.8 + Math.random() * 0.4);
    this.flash.scale.setScalar(s);
    this.flashLight.position.copy(p);
    this.flashTime = 0.045;
  }

  #ejectShell(u, cfg, dump = false) {
    if (cfg.shellReload) return; // escopeta: cápsula sai na ação manual (ignorado)
    const name = cfg.rig === 'Rifle_01' ? '556mm_Shell_Mesh' : '9mm_Shell_Mesh';
    const src = this.shellMeshes[name];
    if (!src) return;
    let s = this.shells.find((x) => !x.alive);
    if (!s) {
      if (this.shells.length > 24) return;
      const mesh = src.clone();
      mesh.material = this.projMat;
      this.scene.add(mesh);
      s = { mesh, vel: new THREE.Vector3(), spin: new THREE.Vector3(), alive: false, t: 0 };
      this.shells.push(s);
    } else if (s.mesh.geometry !== src.geometry) {
      s.mesh.geometry = src.geometry;
    }
    if (!src.geometry.boundingBox) src.geometry.computeBoundingBox();
    const size = src.geometry.boundingBox.getSize(new THREE.Vector3());
    s.scale = 0.035 / Math.max(size.x, size.y, size.z);
    const from = dump && u.cylinder ? u.cylinder.pivot : u.ejector;
    from.updateWorldMatrix(true, false);
    from.getWorldPosition(s.mesh.position);
    s.mesh.scale.setScalar(s.scale);
    s.mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    // direção: para fora (direita na mão principal, esquerda na espelhada) e para cima
    const side = u.hand === this.hands[1] ? -1 : 1;
    const q = this.camera.getWorldQuaternion(new THREE.Quaternion());
    if (dump) s.vel.set(side * (Math.random() - 0.5) * 0.6, -0.4 - Math.random() * 0.5, (Math.random() - 0.5) * 0.4).applyQuaternion(q);
    else s.vel.set(side * (1.6 + Math.random() * 0.6), 0.9 + Math.random() * 0.4, 0.3).applyQuaternion(q);
    s.spin.set(Math.random() * 20, Math.random() * 20, Math.random() * 20);
    s.alive = true;
    s.t = 0;
    s.mesh.visible = true;
  }

  #updateShells(dt) {
    for (const s of this.shells) {
      if (!s.alive) continue;
      s.t += dt;
      s.vel.y -= 9 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.x += s.spin.x * dt;
      s.mesh.rotation.y += s.spin.y * dt;
      if (s.t > 0.7) { s.alive = false; s.mesh.visible = false; }
    }
  }

  // posição do cano (do último tiro) convertida para o mundo, para os traçantes
  muzzleWorld(worldCamera, out) {
    const u = this.lastMuzzleUnit ?? this.current.units[0];
    u.muzzle.updateMatrixWorld(true);
    const p = u.muzzle.getWorldPosition(new THREE.Vector3());
    p.applyMatrix4(this.camera.matrixWorldInverse);
    return out.copy(p).applyMatrix4(worldCamera.matrixWorld);
  }
}

function isVisibleChain(o, root) {
  for (let p = o; p && p !== root; p = p.parent) if (!p.visible) return false;
  return true;
}

const _m = new THREE.Matrix4();
const _d = new THREE.Matrix4();
const _pinv = new THREE.Matrix4();
const _t = new THREE.Matrix4();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _qc = new THREE.Quaternion();
const _qd = new THREE.Quaternion();
