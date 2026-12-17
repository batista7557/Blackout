import * as THREE from 'three';

// Partículas simples com pool: faíscas de impacto, poeira, explosões e traçantes.
export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.max = 600;
    // Partículas como pontos (cor e tamanho por partícula)
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(this.max * 3);
    this.col = new Float32Array(this.max * 3);
    this.size = new Float32Array(this.max);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { scale: { value: 400 } },
      vertexShader: `attribute float size; attribute vec3 color; varying vec3 vC; uniform float scale;
        void main(){ vC = color; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * scale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec3 vC; void main(){ vec2 d = gl_PointCoord - 0.5; if (max(abs(d.x),abs(d.y)) > 0.5) discard; gl_FragColor = vec4(vC, 1.0); }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
    this.parts = Array.from({ length: this.max }, () => ({
      life: 0, max: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), c: new THREE.Color(), size: 0.1, grav: 0, drag: 0,
    }));
    this.cursor = 0;

    // Fumaça/poeira opaca (pontos com blending normal)
    const dgeo = new THREE.BufferGeometry();
    this.dmax = 200;
    this.dpos = new Float32Array(this.dmax * 3);
    this.dcol = new Float32Array(this.dmax * 4);
    this.dsize = new Float32Array(this.dmax);
    dgeo.setAttribute('position', new THREE.BufferAttribute(this.dpos, 3).setUsage(THREE.DynamicDrawUsage));
    dgeo.setAttribute('color', new THREE.BufferAttribute(this.dcol, 4).setUsage(THREE.DynamicDrawUsage));
    dgeo.setAttribute('size', new THREE.BufferAttribute(this.dsize, 1).setUsage(THREE.DynamicDrawUsage));
    const dmat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { scale: { value: 400 } },
      vertexShader: `attribute float size; attribute vec4 color; varying vec4 vC; uniform float scale;
        void main(){ vC = color; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * scale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec4 vC; void main(){ vec2 d = gl_PointCoord - 0.5; if (length(d) > 0.5) discard; gl_FragColor = vC; }`,
    });
    this.dust = new THREE.Points(dgeo, dmat);
    this.dust.frustumCulled = false;
    scene.add(this.dust);
    this.dparts = Array.from({ length: this.dmax }, () => ({ life: 0, max: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), c: new THREE.Color(), a: 1, size: 0.3, grow: 1 }));
    this.dcursor = 0;

    // Traçantes
    this.tracers = [];
    const tgeo = new THREE.BufferGeometry();
    this.tmax = 40;
    this.tpos = new Float32Array(this.tmax * 6);
    tgeo.setAttribute('position', new THREE.BufferAttribute(this.tpos, 3).setUsage(THREE.DynamicDrawUsage));
    this.tracerLines = new THREE.LineSegments(tgeo, new THREE.LineBasicMaterial({ color: 0xffe0a0, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.tracerLines.frustumCulled = false;
    scene.add(this.tracerLines);
    for (let i = 0; i < this.tmax; i++) this.tracers.push({ life: 0, a: new THREE.Vector3(), b: new THREE.Vector3() });

    // Luz de explosão / clarão do mundo (sempre presente para não recompilar shaders)
    this.light = new THREE.PointLight(0xff9040, 0, 18, 1.6);
    scene.add(this.light);
    this.lightTime = 0;
    this.muzzleLight = new THREE.PointLight(0xffc080, 0, 9, 1.8);
    scene.add(this.muzzleLight);
    this.muzzleTime = 0;
  }

  spawn(p, v, color, size, life, grav = 9.8, drag = 0) {
    const s = this.parts[this.cursor];
    this.cursor = (this.cursor + 1) % this.max;
    s.p.copy(p); s.v.copy(v); s.c.set(color); s.size = size; s.life = s.max = life; s.grav = grav; s.drag = drag;
  }

  spawnDust(p, v, color, alpha, size, life, grow = 1.5) {
    const s = this.dparts[this.dcursor];
    this.dcursor = (this.dcursor + 1) % this.dmax;
    s.p.copy(p); s.v.copy(v); s.c.set(color); s.a = alpha; s.size = size; s.life = s.max = life; s.grow = grow;
  }

  impact(point, normal, { color = 0xffc070, count = 8, dust = true } = {}) {
    for (let i = 0; i < count; i++) {
      _v.copy(normal).multiplyScalar(2 + Math.random() * 3).add(_r.randomDirection().multiplyScalar(2.5));
      this.spawn(point, _v, color, 0.05 + Math.random() * 0.04, 0.25 + Math.random() * 0.25, 12);
    }
    if (dust) {
      for (let i = 0; i < 3; i++) {
        _v.copy(normal).multiplyScalar(0.6 + Math.random()).add(_r.randomDirection().multiplyScalar(0.3));
        this.spawnDust(_p.copy(point).addScaledVector(normal, 0.05), _v, 0x8a857a, 0.55, 0.18 + Math.random() * 0.15, 0.6 + Math.random() * 0.4);
      }
    }
  }

  enemyHit(point, normal) {
    this.impact(point, normal, { color: 0x80e0ff, count: 10, dust: false });
  }

  explosion(point, scale = 1) {
    for (let i = 0; i < 40 * scale; i++) {
      _v.copy(_r.randomDirection()).multiplyScalar((3 + Math.random() * 7) * scale);
      _v.y += 2;
      const c = Math.random() < 0.5 ? 0xffb040 : Math.random() < 0.5 ? 0xff5020 : 0xfff0a0;
      this.spawn(point, _v, c, (0.08 + Math.random() * 0.12) * scale, 0.4 + Math.random() * 0.6, 9, 1.5);
    }
    for (let i = 0; i < 14 * scale; i++) {
      _v.copy(_r.randomDirection()).multiplyScalar(1.5 * scale);
      this.spawnDust(point, _v, i < 5 ? 0x553a22 : 0x2a2a2a, 0.8, (0.6 + Math.random() * 0.6) * scale, 1.2 + Math.random(), 2.5);
    }
    this.light.position.copy(point);
    this.light.intensity = 40 * scale;
    this.lightTime = 0.25;
  }

  tracer(a, b) {
    const t = this.tracers.find((x) => x.life <= 0) ?? this.tracers[0];
    t.a.copy(a); t.b.copy(b); t.life = 0.05;
  }

  muzzle(pos) {
    this.muzzleLight.position.copy(pos);
    this.muzzleLight.intensity = 10;
    this.muzzleTime = 0.05;
  }

  update(dt, pixelHeight) {
    const scale = pixelHeight * 0.9;
    this.points.material.uniforms.scale.value = scale;
    this.dust.material.uniforms.scale.value = scale;

    for (let i = 0; i < this.max; i++) {
      const s = this.parts[i];
      if (s.life > 0) {
        s.life -= dt;
        s.v.y -= s.grav * dt;
        if (s.drag) s.v.multiplyScalar(Math.max(0, 1 - s.drag * dt));
        s.p.addScaledVector(s.v, dt);
        if (s.p.y < 0.02) { s.p.y = 0.02; s.v.y *= -0.3; s.v.x *= 0.6; s.v.z *= 0.6; }
        const k = Math.max(0, s.life / s.max);
        this.pos.set([s.p.x, s.p.y, s.p.z], i * 3);
        this.col.set([s.c.r * k, s.c.g * k, s.c.b * k], i * 3);
        this.size[i] = s.size;
      } else this.size[i] = 0;
    }
    const pg = this.points.geometry.attributes;
    pg.position.needsUpdate = pg.color.needsUpdate = pg.size.needsUpdate = true;

    for (let i = 0; i < this.dmax; i++) {
      const s = this.dparts[i];
      if (s.life > 0) {
        s.life -= dt;
        s.v.multiplyScalar(Math.max(0, 1 - 2 * dt));
        s.v.y += 0.3 * dt;
        s.p.addScaledVector(s.v, dt);
        const k = Math.max(0, s.life / s.max);
        this.dpos.set([s.p.x, s.p.y, s.p.z], i * 3);
        this.dcol.set([s.c.r, s.c.g, s.c.b, s.a * k], i * 4);
        this.dsize[i] = s.size * (1 + (1 - k) * s.grow);
      } else this.dsize[i] = 0;
    }
    const dg = this.dust.geometry.attributes;
    dg.position.needsUpdate = dg.color.needsUpdate = dg.size.needsUpdate = true;

    let n = 0;
    for (const t of this.tracers) {
      if (t.life > 0) {
        t.life -= dt;
        this.tpos.set([t.a.x, t.a.y, t.a.z, t.b.x, t.b.y, t.b.z], n * 6);
        n++;
      }
    }
    this.tracerLines.geometry.setDrawRange(0, n * 2);
    this.tracerLines.geometry.attributes.position.needsUpdate = true;

    this.lightTime -= dt;
    this.light.intensity = this.lightTime > 0 ? this.light.intensity * Math.max(0, 1 - dt * 8) : 0;
    this.muzzleTime -= dt;
    this.muzzleLight.intensity = this.muzzleTime > 0 ? 10 : 0;
  }
}

const _v = new THREE.Vector3();
const _p = new THREE.Vector3();
const _r = new THREE.Vector3();
