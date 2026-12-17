import * as THREE from 'three';
import { ENEMIES, ARENA } from './config.js';

// Inimigos: drones-sentinela voadores (procedurais, o pacote não tem personagens).
// Eles entram voando por cima do muro, orbitam o jogador e atiram projéteis lentos (desviáveis).

// textura radial para brilhos (evita sprites quadrados)
let glowTex = null;
export function getGlowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

function makeDroneMesh(type, mats) {
  const g = new THREE.Group();
  const heavy = type === 'heavy';
  const s = heavy ? 2.1 : 1.35;
  const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42 * s, 0), mats.body);
  body.scale.set(1, 0.8, 1);
  g.add(body);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55 * s, 0.06 * s, 4, 8), mats.metal);
  ring.rotation.x = Math.PI / 2;
  g.add(ring);
  // "olho"
  const eye = new THREE.Mesh(new THREE.OctahedronGeometry(0.13 * s, 0), mats.eye);
  eye.name = 'eye';
  eye.position.set(0, 0.02 * s, 0.36 * s); // lookAt aponta +Z para o alvo
  g.add(eye);
  const eyeGlow = new THREE.Sprite(mats.glow);
  eyeGlow.name = 'glow';
  eyeGlow.scale.setScalar(0.5 * s);
  eye.add(eyeGlow);
  // hastes + rotores
  const rotors = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08 * s, 0.05 * s, 0.5 * s), mats.metal);
    arm.position.set(Math.cos(a) * 0.45 * s, 0.12 * s, Math.sin(a) * 0.45 * s);
    arm.rotation.y = -a + Math.PI / 2;
    g.add(arm);
    const rotor = new THREE.Mesh(new THREE.BoxGeometry(0.5 * s, 0.015, 0.06 * s), mats.metal);
    rotor.position.set(Math.cos(a) * 0.7 * s, 0.2 * s, Math.sin(a) * 0.7 * s);
    rotor.name = 'rotor';
    g.add(rotor);
    rotors.push(rotor);
  }
  if (heavy) {
    // blindagem extra
    for (const x of [-1, 1]) {
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.5, 0.7), mats.body);
      plate.position.set(x * 0.6, -0.1, 0);
      g.add(plate);
      const gun = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.6, 5), mats.metal);
      gun.rotation.x = Math.PI / 2;
      gun.position.set(x * 0.4, -0.35, 0.35);
      g.add(gun);
    }
  }
  const light = new THREE.Mesh(new THREE.SphereGeometry(0.05 * s, 4, 3), mats.eye);
  light.name = 'blink';
  light.position.set(0, 0.36 * s, -0.1);
  g.add(light);
  return g;
}

// Instancia um drone a partir do template (geometrias compartilhadas, materiais do olho próprios)
function instantiate(template) {
  const group = template.clone(true);
  const eye = group.getObjectByName('eye');
  eye.material = eye.material.clone();
  const eyeGlow = eye.getObjectByName('glow');
  eyeGlow.material = eyeGlow.material.clone();
  const rotors = [];
  group.traverse((o) => o.name === 'rotor' && rotors.push(o));
  return { group, eye, eyeGlow, rotors, blink: group.getObjectByName('blink') };
}

// Geometrias/materiais dos itens (compartilhados)
const PICK = {
  healthBox: new THREE.BoxGeometry(0.45, 0.3, 0.45),
  healthMat: new THREE.MeshLambertMaterial({ color: 0xe8e8e8 }),
  cross: new THREE.BoxGeometry(0.3, 0.32, 0.09),
  crossMat: new THREE.MeshBasicMaterial({ color: 0xff2030 }),
  ammoBox: new THREE.BoxGeometry(0.5, 0.28, 0.32),
  ammoMat: new THREE.MeshLambertMaterial({ color: 0x4a5a32 }),
  stripe: new THREE.BoxGeometry(0.52, 0.06, 0.34),
  stripeMat: new THREE.MeshBasicMaterial({ color: 0xffc020 }),
};

export class Enemies {
  constructor(scene, level, effects, audio, textures) {
    this.scene = scene;
    this.level = level;
    this.effects = effects;
    this.audio = audio;
    this.list = [];
    this.projectiles = [];
    this.pickups = [];
    const metalTex = textures?.metal ?? null;
    this.mats = {
      body: new THREE.MeshLambertMaterial({ color: 0x9aa3ad, map: metalTex, flatShading: true, emissive: 0x1a1c22 }),
      metal: new THREE.MeshLambertMaterial({ color: 0x4a4e56, flatShading: true }),
      eye: new THREE.MeshBasicMaterial({ color: 0xff3020 }),
      glow: new THREE.SpriteMaterial({ map: getGlowTexture(), color: 0xff3020, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }),
    };
    this.projGeo = new THREE.OctahedronGeometry(0.16, 0);
    this.projMat = new THREE.MeshBasicMaterial({ color: 0xff5030 });
    this.projGlow = new THREE.SpriteMaterial({ map: getGlowTexture(), color: 0xff5020, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
    this.pickupGlow = new THREE.SpriteMaterial({ map: getGlowTexture(), color: 0xffc040, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.55 });
    this.ammoModels = null;   // definido pelo main: calibre -> Object3D
    this.chooseCaliber = null; // () => calibre
    this.templates = { drone: makeDroneMesh('drone', this.mats), heavy: makeDroneMesh('heavy', this.mats) };
    this.onPlayerHit = null;
    this.onKill = null;
  }

  get alive() { return this.list.filter((e) => e.alive).length; }

  spawn(type, at) {
    const cfg = ENEMIES[type];
    const { group, eye, eyeGlow, rotors, blink } = instantiate(this.templates[type]);
    group.position.copy(at);
    this.scene.add(group);
    const e = {
      type, cfg, group, eye, eyeGlow, rotors, blink,
      hp: cfg.hp, alive: true,
      vel: new THREE.Vector3(),
      radius: cfg.radius,
      fireTimer: THREE.MathUtils.randFloat(...cfg.fireCooldown) + 1.5,
      charge: 0, burstLeft: 0, burstTimer: 0,
      orbitDir: Math.random() < 0.5 ? 1 : -1,
      orbitDist: THREE.MathUtils.randFloat(9, 16),
      altitude: THREE.MathUtils.randFloat(2.2, 4.5),
      bob: Math.random() * 10,
      losTimer: 0, hasLOS: false,
      flash: 0,
      entering: true,
    };
    this.list.push(e);
    return e;
  }

  clear() {
    for (const e of this.list) if (e.alive) this.#release(e);
    for (const p of this.projectiles) this.scene.remove(p.mesh);
    for (const p of this.pickups) this.scene.remove(p.mesh);
    this.list = []; this.projectiles = []; this.pickups = [];
  }

  // teste raio x esfera dos inimigos. Retorna {enemy, distance, point}
  raycast(origin, dir, far) {
    let best = null;
    for (const e of this.list) {
      if (!e.alive) continue;
      _oc.subVectors(origin, e.group.position);
      const b = _oc.dot(dir);
      const c = _oc.lengthSq() - e.radius * e.radius;
      const disc = b * b - c;
      if (disc < 0) continue;
      const t = -b - Math.sqrt(disc);
      if (t < 0 || t > far) continue;
      if (!best || t < best.distance) best = { enemy: e, distance: t, point: origin.clone().addScaledVector(dir, t) };
    }
    return best;
  }

  damage(e, amount, point) {
    if (!e.alive) return false;
    e.hp -= amount;
    e.flash = 0.08;
    // empurrão
    if (point) e.vel.addScaledVector(_v.subVectors(e.group.position, point).normalize(), amount * 0.08);
    if (e.hp <= 0) { this.#kill(e); return true; }
    return false;
  }

  #release(e) {
    this.scene.remove(e.group);
    e.eye.material.dispose();
    e.eyeGlow.material.dispose();
  }

  #kill(e) {
    e.alive = false;
    this.#release(e);
    const p = e.group.position;
    this.effects.explosion(p, e.type === 'heavy' ? 1.6 : 1);
    this.onKill?.(e);
    // chance de largar item
    const r = Math.random();
    if (r < (e.type === 'heavy' ? 0.9 : 0.3)) this.#dropPickup(p, r < 0.15 || (e.type === 'heavy' && r < 0.45) ? 'health' : 'ammo');
  }

  #dropPickup(pos, kind) {
    const g = new THREE.Group();
    let caliber = null;
    let lift = 0.35;
    if (kind === 'ammo' && this.ammoModels) {
      // caixa de munição do pacote PSX, do calibre de uma das armas do jogador
      caliber = this.chooseCaliber?.() ?? '9mm';
      const model = this.ammoModels[caliber] ?? this.ammoModels['9mm'];
      g.add(model.clone(true));
      const glow = new THREE.Sprite(this.pickupGlow);
      glow.scale.setScalar(0.9);
      glow.position.y = 0.15;
      g.add(glow);
      lift = 0.12;
    } else if (kind === 'health') {
      const box = new THREE.Mesh(PICK.healthBox, PICK.healthMat);
      const c1 = new THREE.Mesh(PICK.cross, PICK.crossMat);
      const c2 = c1.clone(); c2.rotation.y = Math.PI / 2;
      g.add(box, c1, c2);
    } else {
      const box = new THREE.Mesh(PICK.ammoBox, PICK.ammoMat);
      const stripe = new THREE.Mesh(PICK.stripe, PICK.stripeMat);
      g.add(box, stripe);
    }
    const ground = this.level.groundHeight(pos.x, pos.z, Math.min(pos.y, 20));
    g.position.set(pos.x, pos.y, pos.z);
    this.scene.add(g);
    this.pickups.push({ kind, caliber, mesh: g, ground: ground + lift, t: 0, vy: 2 });
  }

  update(dt, player, time) {
    const target = _t.copy(player.position);
    target.y += 1.3;
    const H = ARENA.half;

    for (const e of this.list) {
      if (!e.alive) continue;
      const pos = e.group.position;
      const cfg = e.cfg;

      // linha de visão (checada algumas vezes por segundo)
      e.losTimer -= dt;
      if (e.losTimer <= 0) {
        e.losTimer = 0.25 + Math.random() * 0.1;
        _d.subVectors(target, pos);
        const dist = _d.length();
        _d.divideScalar(dist);
        const hit = this.level.raycast(pos, _d, dist);
        e.hasLOS = !hit;
      }

      // entrando na arena: desce depois de passar o muro
      const inside = Math.abs(pos.x) < H - 1 && Math.abs(pos.z) < H - 1;
      if (e.entering && inside) e.entering = false;

      // --- objetivo de posição: orbitar o jogador a uma certa distância
      _d.subVectors(pos, target); _d.y = 0;
      let flatDist = _d.length();
      if (flatDist < 0.01) { _d.set(1, 0, 0); flatDist = 1; }
      _d.divideScalar(flatDist);
      const tangent = _tan.set(-_d.z, 0, _d.x).multiplyScalar(e.orbitDir);
      const desired = _des.copy(_d).multiplyScalar(e.hasLOS ? e.orbitDist : Math.max(4, e.orbitDist * 0.5)).add(target);
      desired.addScaledVector(tangent, 4);
      const groundY = 0;
      let alt = e.entering ? 11 : groundY + e.altitude + (e.hasLOS ? 0 : 4.5);
      desired.y = alt + Math.sin(time * 1.3 + e.bob) * 0.4;

      const steer = _st.subVectors(desired, pos);
      const sd = steer.length();
      if (sd > 0.001) steer.multiplyScalar(Math.min(cfg.speed, sd * 1.5) / sd);

      // separação entre drones
      for (const o of this.list) {
        if (o === e || !o.alive) continue;
        _v.subVectors(pos, o.group.position);
        const dd = _v.length();
        const min = e.radius + o.radius + 1.2;
        if (dd < min && dd > 0.001) steer.addScaledVector(_v, ((min - dd) / dd) * 3);
      }

      e.vel.lerp(steer, Math.min(1, dt * 2.5));
      pos.addScaledVector(e.vel, dt);
      this.#collide(e);
      if (pos.y < 0.8) { pos.y = 0.8; e.vel.y = Math.max(0, e.vel.y); }

      // --- orientação: olha para o jogador, inclina com a velocidade
      e.group.lookAt(target);
      e.group.rotateX(THREE.MathUtils.clamp(-e.vel.length() * 0.03, -0.3, 0.3));
      for (const r of e.rotors) r.rotation.y += dt * 40;
      e.blink.visible = Math.sin(time * 8 + e.bob) > 0;

      // --- tiro
      if (!e.entering) e.fireTimer -= dt;
      const distToPlayer = pos.distanceTo(target);
      if (e.fireTimer <= 0.45 && e.fireTimer > 0) e.charge = 1 - e.fireTimer / 0.45; else e.charge = 0;
      if (e.fireTimer <= 0) {
        if (e.hasLOS && distToPlayer < 40 && player.alive) {
          if (cfg.burst) { e.burstLeft = cfg.burst; e.burstTimer = 0; }
          else this.#shoot(e, target, player);
        }
        e.fireTimer = THREE.MathUtils.randFloat(...cfg.fireCooldown);
      }
      if (e.burstLeft > 0) {
        e.burstTimer -= dt;
        if (e.burstTimer <= 0) { this.#shoot(e, target, player); e.burstLeft--; e.burstTimer = 0.14; }
      }

      // cor do olho: carregando tiro / levando dano
      const eyeMat = e.eye.material;
      if (e.flash > 0) { e.flash -= dt; eyeMat.color.setRGB(1, 1, 1); }
      else eyeMat.color.setRGB(1, 0.15 + e.charge * 0.7, 0.1 + e.charge * 0.3);
      e.eye.scale.setScalar(1 + e.charge * 0.8);
      e.eyeGlow.material.color.copy(eyeMat.color);
      e.eyeGlow.material.opacity = 0.5 + e.charge * 0.5;
    }
    this.list = this.list.filter((e) => e.alive);

    this.#updateProjectiles(dt, player);
    this.#updatePickups(dt, player);
  }

  #collide(e) {
    const pos = e.group.position;
    const r = e.radius;
    _sphere.center.copy(pos);
    _sphere.radius = r;
    this.level.bvh.shapecast({
      intersectsBounds: (box) => box.intersectsSphere(_sphere),
      intersectsTriangle: (tri) => {
        tri.closestPointToPoint(_sphere.center, _cp);
        const d = _cp.distanceTo(_sphere.center);
        if (d < r && d > 1e-6) {
          _v.subVectors(_sphere.center, _cp).multiplyScalar((r - d) / d);
          _sphere.center.add(_v);
        }
      },
    });
    _v.subVectors(_sphere.center, pos);
    if (_v.lengthSq() > 0) {
      pos.copy(_sphere.center);
      // remove componente da velocidade contra a parede e sobe um pouco para contornar
      const n = _v.normalize();
      e.vel.addScaledVector(n, -Math.min(0, e.vel.dot(n)));
      e.vel.y += 0.6;
    }
  }

  #shoot(e, target, player) {
    const from = e.eye.getWorldPosition(_f);
    // mira com um pouco de antecipação e imprecisão
    const lead = _l.copy(target).addScaledVector(player.velocity, from.distanceTo(target) / e.cfg.projectileSpeed * 0.5);
    lead.x += (Math.random() - 0.5) * 1.2;
    lead.y += (Math.random() - 0.5) * 0.8;
    lead.z += (Math.random() - 0.5) * 1.2;
    const dir = lead.sub(from).normalize();
    const mesh = new THREE.Mesh(this.projGeo, this.projMat);
    const glow = new THREE.Sprite(this.projGlow);
    glow.scale.setScalar(1.3);
    mesh.add(glow);
    mesh.position.copy(from);
    this.scene.add(mesh);
    this.projectiles.push({ mesh, vel: dir.clone().multiplyScalar(e.cfg.projectileSpeed), life: 4, damage: e.cfg.damage });
    const toP = _v.subVectors(from, player.position);
    const pan = THREE.MathUtils.clamp(toP.dot(_right.set(Math.cos(player.yaw), 0, -Math.sin(player.yaw))) / Math.max(1, toP.length()), -1, 1);
    this.audio.enemyShot(pan, toP.length());
  }

  #updateProjectiles(dt, player) {
    for (const p of this.projectiles) {
      if (p.life <= 0) continue;
      p.life -= dt;
      const step = p.vel.length() * dt;
      _d.copy(p.vel).normalize();
      const hit = this.level.raycast(p.mesh.position, _d, step);
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += dt * 10;
      p.mesh.rotation.y += dt * 7;
      if (player.alive && player.distanceTo(p.mesh.position) < 0.5) {
        p.life = 0;
        this.onPlayerHit?.(p.damage, p.mesh.position);
      } else if (hit) {
        p.life = 0;
        this.effects.impact(hit.point, hit.normal, { color: 0xff5020, count: 10, dust: false });
      }
      if (p.life <= 0) this.scene.remove(p.mesh);
    }
    this.projectiles = this.projectiles.filter((p) => p.life > 0);
  }

  #updatePickups(dt, player) {
    for (const k of this.pickups) {
      k.t += dt;
      const m = k.mesh;
      if (m.position.y > k.ground) { k.vy -= 12 * dt; m.position.y = Math.max(k.ground, m.position.y + k.vy * dt); }
      else m.position.y = k.ground + Math.sin(k.t * 3) * 0.08;
      m.rotation.y += dt * 1.5;
      const dx = m.position.x - player.position.x, dz = m.position.z - player.position.z;
      const dy = m.position.y - (player.position.y + 0.5);
      if (player.alive && dx * dx + dz * dz < 1.3 && Math.abs(dy) < 1.4) {
        if (this.onPickup?.(k.kind, k.caliber) !== false) { k.taken = true; this.scene.remove(m); }
      }
      if (k.t > 40) { k.taken = true; this.scene.remove(m); }
    }
    this.pickups = this.pickups.filter((k) => !k.taken);
  }
}

const _oc = new THREE.Vector3();
const _v = new THREE.Vector3();
const _t = new THREE.Vector3();
const _d = new THREE.Vector3();
const _tan = new THREE.Vector3();
const _des = new THREE.Vector3();
const _st = new THREE.Vector3();
const _f = new THREE.Vector3();
const _l = new THREE.Vector3();
const _cp = new THREE.Vector3();
const _right = new THREE.Vector3();
const _sphere = new THREE.Sphere();
