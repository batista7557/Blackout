import * as THREE from 'three';
import { PLAYER } from './config.js';

// Controlador em primeira pessoa com colisão de cápsula contra o BVH do mapa
// (baseado no exemplo "characterMovement" do three-mesh-bvh).
export class Player {
  constructor(camera, level, input) {
    this.camera = camera;
    this.level = level;
    this.input = input;
    this.position = new THREE.Vector3(0, 0, 20); // pés
    this.velocity = new THREE.Vector3();
    this.yaw = 0;   // olhando para o centro (-Z)
    this.pitch = 0;
    this.onGround = false;
    this.maxHealth = PLAYER.maxHealth;
    this.speedMul = 1;
    this.speeds = null; // velocidades próprias { walkSpeed, sprintSpeed, aimSpeed } (senão, as de PLAYER)
    this.health = PLAYER.maxHealth;
    this.alive = true;
    this.sprinting = false;
    this.aiming = false;
    this.moving = false;
    this.eyeOffset = 0; // m somados à altura do olho (agachar no modo Sabotagem); 0 = igual ao Pátio 7
    this.bobTime = 0;
    this.recoil = new THREE.Vector2(); // recuo pendente (pitch,yaw)
    this.shake = 0;
    this.stepTimer = 0;
    this.onStep = null; // callback de passo (som)
    this.segment = new THREE.Line3(
      new THREE.Vector3(0, PLAYER.radius, 0),
      new THREE.Vector3(0, PLAYER.height - PLAYER.radius, 0),
    );
  }

  // cls: classe escolhida (vida e multiplicador de velocidade)
  reset(pos, cls) {
    if (cls) { this.maxHealth = cls.hp; this.speedMul = cls.speed; }
    this.position.copy(pos);
    this.velocity.set(0, 0, 0);
    this.health = this.maxHealth;
    this.alive = true;
    this.yaw = 0;
    this.pitch = 0;
  }

  get eye() {
    return _eye.copy(this.position).setY(this.position.y + PLAYER.eye + this.eyeOffset);
  }

  look(dx, dy) {
    const s = PLAYER.mouseSensitivity * (this.aiming ? 0.6 : 1);
    this.yaw -= dx * s;
    this.pitch -= dy * s;
    this.pitch = THREE.MathUtils.clamp(this.pitch, -1.5, 1.5);
  }

  addRecoil(amount) {
    this.recoil.x += amount * (this.aiming ? 0.6 : 1);
    this.recoil.y += (Math.random() - 0.5) * amount * 0.6;
  }

  update(dt, canSprint) {
    const inp = this.input;
    // --- Recuo amortecido
    const rk = Math.min(1, dt * 18);
    this.pitch = THREE.MathUtils.clamp(this.pitch + this.recoil.x * rk, -1.5, 1.5);
    this.yaw += this.recoil.y * rk;
    this.recoil.multiplyScalar(1 - rk);

    // --- Intenção de movimento
    const f = (inp.key('KeyW') ? 1 : 0) - (inp.key('KeyS') ? 1 : 0);
    const r = (inp.key('KeyD') ? 1 : 0) - (inp.key('KeyA') ? 1 : 0);
    const wish = _wish.set(r, 0, -f);
    this.moving = wish.lengthSq() > 0 && this.alive;
    if (this.moving) wish.normalize().applyAxisAngle(_up, this.yaw);
    this.sprinting = this.moving && f > 0 && canSprint && (inp.key('ShiftLeft') || inp.key('ShiftRight')) && !this.aiming;
    const V = this.speeds ?? PLAYER;
    const speed = (this.aiming ? V.aimSpeed : this.sprinting ? V.sprintSpeed : V.walkSpeed) * this.speedMul;

    const accel = this.onGround ? 14 : 3;
    const k = Math.min(1, accel * dt);
    this.velocity.x += (wish.x * speed - this.velocity.x) * k;
    this.velocity.z += (wish.z * speed - this.velocity.z) * k;

    if (this.onGround && inp.pressed('Space') && this.alive) {
      this.velocity.y = PLAYER.jumpSpeed;
      this.onGround = false;
    }

    // --- Física com subpassos
    const steps = 4;
    const h = dt / steps;
    for (let i = 0; i < steps; i++) this.#step(h);

    // segurança: se cair do mapa, volta
    if (this.position.y < -10) { this.position.set(0, 2, 20); this.velocity.set(0, 0, 0); }

    // --- Balanço da câmera / passos
    const hs = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.onGround && hs > 0.5) {
      this.bobTime += dt * hs * 1.45;
      this.stepTimer += dt * hs;
      if (this.stepTimer > 2.3) { this.stepTimer = 0; this.onStep?.(this.sprinting); }
    } else {
      this.bobTime += dt * 0.5;
    }
    this.shake = Math.max(0, this.shake - dt * 3);

    // --- Aplica na câmera
    const bobAmt = this.aiming ? 0.008 : 0.03;
    const bob = this.onGround ? Math.sin(this.bobTime * 2) * bobAmt * Math.min(1, hs / 5) : 0;
    this.camera.position.copy(this.position);
    this.camera.position.y += PLAYER.eye + this.eyeOffset + bob;
    const sh = this.shake * this.shake;
    this.camera.rotation.set(
      this.pitch + (Math.random() - 0.5) * sh * 0.06,
      this.yaw + (Math.random() - 0.5) * sh * 0.06,
      0, 'YXZ',
    );
    this.horizontalSpeed = hs;
  }

  #step(dt) {
    const estavaNoChao = this.onGround;
    if (this.onGround) this.velocity.y = Math.max(this.velocity.y, -1);
    this.velocity.y += PLAYER.gravity * dt;
    this.position.addScaledVector(this.velocity, dt);

    const delta = _empurrao.copy(this.#empurrao()); // cópia: #empurrao devolve sempre o mesmo vetor
    this.onGround = delta.y > Math.abs(dt * this.velocity.y * 0.25);

    // descendo uma rampa o chão "foge" de baixo dos pés: se estava no chão (e não pulou), encosta de novo.
    // Sem isso o jogador desce a rampa inteira "no ar": não pula, não faz passo e atira com a imprecisão do pulo.
    if (estavaNoChao && !this.onGround && this.velocity.y <= 0) {
      _antes.copy(this.position);
      this.position.add(delta);
      this.position.y -= Math.hypot(this.velocity.x, this.velocity.z) * dt + 0.001; // cobre rampas de até 45°
      const apoio = this.#empurrao();
      // o limiar descarta ruído de ponto flutuante
      if (apoio.y > 1e-5) { this.position.y += apoio.y; this.onGround = true; this.velocity.y = 0; return; }
      this.position.copy(_antes); // era uma beirada: segue caindo
    }

    const offset = Math.max(0, delta.length() - 1e-5);
    delta.normalize().multiplyScalar(offset);
    this.position.add(delta);

    if (!this.onGround) {
      delta.normalize();
      this.velocity.addScaledVector(delta, -delta.dot(this.velocity));
    } else {
      this.velocity.y = 0;
    }
  }

  // quanto a cápsula, na posição atual, precisa ser empurrada para sair do cenário
  #empurrao() {
    // Cápsula em coordenadas de mundo (o colisor já está em espaço de mundo)
    _seg.copy(this.segment);
    _seg.start.add(this.position);
    _seg.end.add(this.position);
    _box.makeEmpty();
    _box.expandByPoint(_seg.start);
    _box.expandByPoint(_seg.end);
    _box.min.addScalar(-PLAYER.radius);
    _box.max.addScalar(PLAYER.radius);

    this.level.bvh.shapecast({
      intersectsBounds: (box) => box.intersectsBox(_box),
      intersectsTriangle: (tri) => {
        const distance = tri.closestPointToSegment(_seg, _triPoint, _capPoint);
        if (distance < PLAYER.radius) {
          const depth = PLAYER.radius - distance;
          const dir = _capPoint.sub(_triPoint).normalize();
          _seg.start.addScaledVector(dir, depth);
          _seg.end.addScaledVector(dir, depth);
        }
      },
    });

    const newPos = _newPos.copy(_seg.start).sub(this.segment.start);
    return _delta.subVectors(newPos, this.position);
  }

  damage(amount) {
    if (!this.alive) return;
    this.health = Math.max(0, this.health - amount);
    this.shake = Math.min(1, this.shake + 0.5);
    if (this.health <= 0) this.alive = false;
  }

  // distância de um ponto ao segmento da cápsula (para projéteis inimigos)
  distanceTo(point) {
    _seg.copy(this.segment);
    _seg.start.add(this.position);
    _seg.end.add(this.position);
    _seg.closestPointToPoint(point, true, _tmp);
    return _tmp.distanceTo(point);
  }
}

const _up = new THREE.Vector3(0, 1, 0);
const _wish = new THREE.Vector3();
const _eye = new THREE.Vector3();
const _seg = new THREE.Line3();
const _box = new THREE.Box3();
const _triPoint = new THREE.Vector3();
const _capPoint = new THREE.Vector3();
const _newPos = new THREE.Vector3();
const _delta = new THREE.Vector3();
const _empurrao = new THREE.Vector3();
const _antes = new THREE.Vector3();
const _tmp = new THREE.Vector3();
