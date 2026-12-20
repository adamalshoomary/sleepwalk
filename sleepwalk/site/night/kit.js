// Parts the room is built from: numbers, shapes, paints, the sleeper, the laptop, the moon, the lit keys and the film look.
// The film look has two planes of focus: the desk in front, and the room behind it.
import * as THREE from "three";

export const C = (h) => new THREE.Color(h);
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const TAU = Math.PI * 2;
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => t * t * (3 - 2 * t);
export const sstep = (a, b, x) => smooth(clamp((x - a) / (b - a)));
export function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

// The page's colours. Lime is kept for the things you can press, and nothing else in the night uses it.
export const CORAL = "#D97757", LIME = "#d4ff3a", LIME_INK = "#1b2a02", NIGHT = "#05090f";
export const FACE = "Jost, Futura, 'Century Gothic', sans-serif";

// ---------------------------------------------------------------- shapes
// A box with rounded edges.
export function rbox(w, h, d, r, m = 2) {
  r = Math.max(.0005, Math.min(r, w / 2, h / 2, d / 2));
  const n = 2 * m + 1, g = new THREE.BoxGeometry(w, h, d, n, n, n);
  const p = g.attributes.position, nor = g.attributes.normal, H = [w / 2, h / 2, d / 2], v = [0, 0, 0], c = [0, 0, 0];
  for (let i = 0; i < p.count; i++) {
    v[0] = p.getX(i); v[1] = p.getY(i); v[2] = p.getZ(i);
    let len = 0;
    for (let a = 0; a < 3; a++) {
      const k = Math.round((v[a] + H[a]) / (2 * H[a]) * n);
      const off = k <= m ? -H[a] + r - r * Math.tan((m - k) / m * Math.PI / 4) : H[a] - r + r * Math.tan((k - m - 1) / m * Math.PI / 4);
      c[a] = clamp(off, -H[a] + r, H[a] - r); v[a] = off - c[a]; len += v[a] * v[a];
    }
    len = Math.sqrt(len) || 1;
    p.setXYZ(i, c[0] + v[0] / len * r, c[1] + v[1] / len * r, c[2] + v[2] / len * r);
    nor.setXYZ(i, v[0] / len, v[1] / len, v[2] / len);
  }
  g.computeBoundingSphere();
  return g;
}
// A cross-section carried along a path. `scale(t)` thins or thickens it on the way.
export const ring = (r, n = 10, ry = r) => Array.from({ length: n }, (_, i) => [Math.cos(i / n * TAU) * r, Math.sin(i / n * TAU) * ry]);
export function sweep(pts, sect, { up = [0, 1, 0], segs, tension = .5, scale } = {}) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => p.isVector3 ? p : V(...p)), false, "catmullrom", tension);
  const N = segs || Math.max(6, pts.length * 6), M = sect.length, pos = [], idx = [], T = V(), S = V(), U = V(), P = V(), upv = V(...up);
  for (let i = 0; i <= N; i++) {
    const t = i / N; curve.getPoint(t, P); curve.getTangent(t, T);
    S.crossVectors(T, upv).normalize(); U.crossVectors(S, T).normalize();
    const k = scale ? scale(t) : 1;
    for (let j = 0; j < M; j++) pos.push(P.x + (S.x * sect[j][0] + U.x * sect[j][1]) * k, P.y + (S.y * sect[j][0] + U.y * sect[j][1]) * k, P.z + (S.z * sect[j][0] + U.z * sect[j][1]) * k);
  }
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = i * M, b = (i + 1) * M, j2 = (j + 1) % M; idx.push(a + j, b + j, b + j2, a + j, b + j2, a + j2); }
  for (const [at, flip] of [[0, false], [N, true]]) {                       // closed ends
    const base = pos.length / 3, o = at * M; let cx = 0, cy = 0, cz = 0;
    for (let j = 0; j < M; j++) { pos.push(pos[(o + j) * 3], pos[(o + j) * 3 + 1], pos[(o + j) * 3 + 2]); cx += pos[(o + j) * 3]; cy += pos[(o + j) * 3 + 1]; cz += pos[(o + j) * 3 + 2]; }
    pos.push(cx / M, cy / M, cz / M);
    for (let j = 0; j < M; j++) { const j2 = (j + 1) % M; if (flip) idx.push(base + M, base + j2, base + j); else idx.push(base + M, base + j, base + j2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere();
  return g;
}
export const tube = (pts, r, o = {}) => sweep(pts, ring(r, o.sides || 10), o);

// A flat outline pushed out into a slab with soft edges. Points are [x, y]; the slab runs from z = 0 to z = depth.
export function slab(shape, depth, bevel = 0, holes, steps = 4) {
  const sh = shape instanceof THREE.Shape ? shape : new THREE.Shape(shape.map(([x, y]) => new THREE.Vector2(x, y)));
  if (holes) for (const h of holes) sh.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
  const g = new THREE.ExtrudeGeometry(sh, { depth: Math.max(1e-4, depth - 2 * bevel), bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: steps, curveSegments: 28 });
  g.translate(0, 0, bevel);
  return g;
}

// ---------------------------------------------------------------- paints
export function paint(w, h, draw, { srgb = true, repeat, aniso = 8, mips = true } = {}) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  t.anisotropy = aniso; t.generateMipmaps = mips; if (!mips) t.minFilter = THREE.LinearFilter;
  return t;
}
const cache = new Map();
export function mat(hex, o = {}) {
  const key = hex + JSON.stringify(o, (k, v) => v && v.isTexture ? v.uuid : v);
  let m = cache.get(key);
  if (!m) { const { glow = 0, glowHex, ...rest } = o; m = new THREE.MeshLambertMaterial({ color: C(hex), ...rest }); if (glow) { m.emissive = C(glowHex || hex); m.emissiveIntensity = glow; } cache.set(key, m); }
  return m;
}
export const lit = (hex, k = 1, o = {}) => new THREE.MeshBasicMaterial({ color: C(hex).multiplyScalar(k), ...o });   // a thing that gives its own light
// Stripes that run along a limb or round a body.
export const stripes = (a, b, n = 8, across = false) => paint(across ? 8 : 128, across ? 128 : 8, (g, w, h) => {
  g.fillStyle = a; g.fillRect(0, 0, w, h); g.fillStyle = b;
  for (let i = 0; i < n; i++) across ? g.fillRect(0, (i + .22) * h / n, w, h / n * .42) : g.fillRect((i + .22) * w / n, 0, w / n * .42, h);
}, { repeat: [1, 1] });

export function add(parent, geo, material, x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(geo, material); m.position.set(x, y, z); m.castShadow = m.receiveShadow = shadow; parent.add(m); return m;
}

// ---------------------------------------------------------------- the moon: sleepwalk's own hand-drawn crescent
const MOON = [[14.6, 3.3], [9.2, 3.1, 4.4, 7.4, 4.6, 13.2], [4.8, 18.4, 9.6, 21.4, 14.2, 20.6], [17.3, 20.1, 19.6, 18.2, 20.6, 15.9], [15.2, 17.1, 10.6, 13.4, 10.9, 8.6], [11.1, 6.4, 12.4, 4.5, 14.6, 3.3]];
// The crescent as an outline, `size` across, centred on its own middle.
export function moonShape(size = 1) {
  const k = size / 17.4, X = (x) => (x - 12.4) * k, Y = (y) => -(y - 12) * k, sh = new THREE.Shape();
  sh.moveTo(X(MOON[0][0]), Y(MOON[0][1]));
  for (let i = 1; i < MOON.length; i++) { const c = MOON[i]; sh.bezierCurveTo(X(c[0]), Y(c[1]), X(c[2]), Y(c[3]), X(c[4]), Y(c[5])); }
  return sh;
}
export function moonFlat(size) { return new THREE.ShapeGeometry(moonShape(size), 40); }

// ---------------------------------------------------------------- sky
export function makeSky({ top = "#040a14", mid = "#0c2234", low = "#1e4254", stars = 420, seed = 5, spread = 1 } = {}) {
  const group = new THREE.Group();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: C(top) }, mid: { value: C(mid) }, low: { value: C(low) } },
    vertexShader: "varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: "precision highp float; varying vec3 vD; uniform vec3 top, mid, low; void main(){ float h = normalize(vD).y; vec3 c = mix(low, mid, smoothstep(-.04, .22, h)); c = mix(c, top, smoothstep(.16, .75, h)); gl_FragColor = vec4(c, 1.); }",
  }));
  dome.renderOrder = -10; group.add(dome);
  const rnd = mulberry(seed), pos = [], aux = [];
  for (let i = 0; i < stars; i++) {
    const az = rnd() * TAU, el = Math.asin(.03 + rnd() * .95 * spread), r = 850;
    pos.push(Math.cos(az) * Math.cos(el) * r, Math.sin(el) * r, Math.sin(az) * Math.cos(el) * r);
    aux.push(Math.pow(rnd(), 3) * 2.6 + .9, rnd() * TAU, .4 + rnd() * 1.6);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); sg.setAttribute("aux", new THREE.Float32BufferAttribute(aux, 3));
  const sm = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
    uniforms: { uT: { value: 0 }, uPx: { value: 1 } },
    vertexShader: "attribute vec3 aux; uniform float uT, uPx; varying float vA; void main(){ vA = .62 + .38 * sin(uT * aux.z + aux.y); gl_PointSize = aux.x * uPx; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: "precision highp float; varying float vA; void main(){ float d = length(gl_PointCoord - .5) * 2.; float a = smoothstep(1., .2, d); gl_FragColor = vec4(vec3(1.25, 1.2, 1.05) * a * vA, 1.); }",
  });
  const pts = new THREE.Points(sg, sm); pts.frustumCulled = false; pts.renderOrder = -9; group.add(pts);
  return { group, update(t, px) { sm.uniforms.uT.value = t; sm.uniforms.uPx.value = px; } };
}
// A soft round glow, for the air round a light.
export const halo = (hex, size, strength = 1) => {
  const tex = paint(128, 128, (g) => { const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(.25, "rgba(255,255,255,.42)"); gr.addColorStop(.6, "rgba(255,255,255,.1)"); gr.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }, { mips: false });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: C(hex).multiplyScalar(strength), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  s.scale.setScalar(size); return s;
};

// ---------------------------------------------------------------- the laptop, shut, with the work going on inside
// Light leaks from the seam and falls on the desk in front. Rows of it move away from the lid, as lines do up a screen.
export function makeLaptop({ still = false } = {}) {
  const group = new THREE.Group(), W = .325, D = .226, shell = mat("#5b6470"), dark = mat("#262b33");
  add(group, rbox(W, .0105, D, .005), shell, 0, .00525, 0);
  const seam = add(group, new THREE.BoxGeometry(W - .004, .0026, D - .004), lit("#ff7a4c", 2.2), 0, .0118, 0, false);
  add(group, rbox(W, .0072, D, .0034), shell, 0, .0167, 0);
  const logo = new THREE.Mesh(moonFlat(.062), lit("#ff7448", 1.3)); logo.rotation.x = -Math.PI / 2; logo.position.set(0, .0205, 0); group.add(logo);
  add(group, new THREE.BoxGeometry(.05, .0012, .004), dark, 0, .0108, D / 2 - .001, false);          // the thumb notch
  const U = { uT: { value: 0 }, uK: { value: 1 } }, SW = .62, SD = .5;
  const spill = new THREE.Mesh(new THREE.PlaneGeometry(SW, SD), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: U,
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: `precision highp float; varying vec2 vUv; uniform float uT, uK;
      float h(float n){ return fract(sin(n * 91.345) * 47453.5453); }
      void main(){
        float u = vUv.x * 2. - 1., v = 1. - vUv.y;                              // v is 0 at the seam
        float fall = exp(-v * 6.) * smoothstep(.86, .3, abs(u));
        float y = v * 24. - uT * .9, r = floor(y), fy = fract(y), x = (u * .62 + .5);
        float indent = .06 + floor(h(r + 7.) * 4.) * .06, len = .14 + .5 * h(r);
        float on = smoothstep(indent - .012, indent + .012, x) * smoothstep(indent + len + .02, indent + len - .02, x) * smoothstep(.08, .4, fy) * smoothstep(.92, .6, fy) * step(.25, h(r + 3.));
        float lum = fall * (.5 + .8 * on * smoothstep(.02, .14, v)) * uK;
        gl_FragColor = vec4(vec3(1., .47, .26) * lum * 1.7, 1.);
      }` }));
  spill.rotation.x = -Math.PI / 2; spill.position.set(0, .0008, D / 2 + SD / 2 - .004); group.add(spill);
  const glow = new THREE.PointLight(C("#ff8a5c"), .05, .9, 2); glow.position.set(0, .03, D / 2 + .05); group.add(glow);
  const air = halo("#ff7d4f", .5, .1); air.position.set(0, .02, D / 2); group.add(air);
  return {
    group, top: .0205,
    update(t, born = -9) {
      const age = clamp((t - born) / 2.4), e = still ? 1 : age < .12 ? age / .12 * .16 : .16 + .84 * smooth((age - .12) / .88);   // the moon on the lid grows from a dot, as it does in the app
      // the light is never quite steady: something inside is busy
      const busy = still ? .85 : .78 + .12 * Math.sin(t * 1.15) + .06 * Math.sin(t * 7.3) * Math.sin(t * 2.1) + .05 * Math.sin(t * 17.) * Math.max(0, Math.sin(t * .9)), k = busy * (still ? 1 : sstep(0, .5, age));
      logo.scale.setScalar(Math.max(.001, e)); logo.rotation.z = still ? 0 : Math.sin(t * 1.3) * .17 * age;
      seam.material.color.set("#ff7a4c").multiplyScalar(.25 + k * 2.6); logo.material.color.set("#ff7448").multiplyScalar(.8 + k * .8);
      glow.intensity = .012 + k * .06; air.material.color.set("#ff7d4f").multiplyScalar(.03 + k * .1);
      U.uT.value = still ? 3.3 : t; U.uK.value = k;
    },
  };
}

// ---------------------------------------------------------------- keys you can press: a lit cap with its word on it
export function label(text, w, h, { ink = LIME_INK, arrow = false, size = .3, track = .12, weight = 600, note = false } = {}) {
  const px = Math.min(2200, 1500 / w), cw = Math.max(32, Math.round(w * px)), ch = Math.max(32, Math.round(h * px));
  return paint(cw, ch, (g, W, H) => {
    g.clearRect(0, 0, W, H); g.fillStyle = g.strokeStyle = ink; g.lineCap = "round";
    if (note) {                                                                 // a quaver, for the sound key
      const cx = W / 2, cy = H / 2, u = H * .055;
      g.beginPath(); g.ellipse(cx - u * .9, cy + u * 2.1, u * 1.25, u * .95, -.35, 0, 7); g.fill();
      g.lineWidth = u * .55; g.beginPath(); g.moveTo(cx + u * .15, cy + u * 2); g.lineTo(cx + u * .15, cy - u * 2.7); g.quadraticCurveTo(cx + u * 2.2, cy - u * 2.1, cx + u * 1.9, cy - u * .3); g.stroke();
      return;
    }
    const s = H * size; g.font = `${weight} ${s}px ${FACE}`; try { g.letterSpacing = s * track + "px"; } catch (e) { /* older browsers keep the default spacing */ }
    g.textBaseline = "middle"; g.textAlign = "left";
    const tw = g.measureText(text).width, tri = arrow ? s * .62 : 0, gap = arrow ? s * .42 : 0, x = (W - (tri + gap + tw)) / 2 + s * track / 2;
    if (arrow) { g.beginPath(); g.moveTo(x, H / 2 - tri * .6); g.lineTo(x + tri, H / 2); g.lineTo(x, H / 2 + tri * .6); g.closePath(); g.fill(); }
    g.fillText(text, x + tri + gap, H / 2 + s * .05);
  });
}
// One key. The main key is lime and lit; the others are dark with pale words.
export function makeKey({ id, text, w, h, depth = .012, main = false, note = false, r = .006, textSize }) {
  const holder = new THREE.Group();
  const cap = new THREE.MeshLambertMaterial({ color: C(main ? LIME : "#232a33"), emissive: C(main ? LIME : "#9fc4dc"), emissiveIntensity: main ? .95 : .0 });
  add(holder, rbox(w, h, depth, r), cap, 0, 0, depth / 2);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: label(text, w, h, { ink: main ? LIME_INK : "#e6edf2", arrow: main, size: textSize || (main ? .255 : .2), note }), transparent: true, depthWrite: false }));
  face.position.z = depth + .0006; holder.add(face);
  const local = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => V(sx * w / 2, sy * h / 2, depth)), world = local.map((c) => c.clone());
  const k = { id, main, holder, cap, face, world, hot: false, hover: 0, down: false, push: 0, flash: 0, until: 0 };
  const home = face.material.map, words = new Map();
  // Show another word on the key for a moment, such as COPIED. Then its own word returns.
  k.say = (word, secs = 2.2) => { let tex = words.get(word); if (!tex) words.set(word, tex = label(word, w, h, { ink: main ? LIME_INK : "#e6edf2", size: textSize || (main ? .255 : .2) })); face.material.map = tex; k.until = secs; };
  k.update = (t, dt, still) => {
    if (k.until > 0 && (k.until -= dt) <= 0) face.material.map = home;
    k.hover += ((k.hot ? 1 : 0) - k.hover) * Math.min(1, dt * 14); k.push += ((k.down ? 1 : 0) - k.push) * Math.min(1, dt * 30); k.flash = Math.max(0, k.flash - dt * 2.4);
    const pulse = still ? .5 : .5 + .5 * Math.sin(t * 2.2);
    cap.emissiveIntensity = main ? .9 + pulse * .12 + k.hover * .3 + k.flash * .4 : k.hover * .16 + k.flash * .3 + (k.lit ? .2 : 0);
    holder.children[0].position.z = depth / 2 - k.push * depth * .35; face.position.z = depth + .0006 - k.push * depth * .35;
    holder.updateWorldMatrix(true, false);
    for (let i = 0; i < 4; i++) holder.localToWorld(world[i].copy(local[i]));
  };
  return k;
}

// ---------------------------------------------------------------- a person: soft and simple, and fast asleep
const UP = V(0, 1, 0), t1 = V(), t2 = V(), t3 = V();
export function limb(parent, r1, r2, material) {
  const g = new THREE.Group(); parent.add(g);
  const tb = new THREE.Mesh(new THREE.CylinderGeometry(r2, r1, 1, 18, 1, true), material), a = new THREE.Mesh(new THREE.SphereGeometry(r1, 18, 12), material), b = new THREE.Mesh(new THREE.SphereGeometry(r2, 18, 12), material);
  for (const m of [tb, a, b]) { m.castShadow = m.receiveShadow = true; g.add(m); }
  return { group: g, set(p, q) { t1.subVectors(q, p); const len = t1.length() || 1e-4; tb.position.addVectors(p, q).multiplyScalar(.5); tb.scale.set(1, len, 1); tb.quaternion.setFromUnitVectors(UP, t1.divideScalar(len)); a.position.copy(p); b.position.copy(q); } };
}
// Where the elbow or knee goes, given the two ends and the two lengths. `pole` is the way the joint points.
export function bend(s, t, la, lb, pole, out) {
  t1.subVectors(t, s); const len = Math.min(t1.length(), la + lb - .002); t1.normalize();
  const x = (la * la - lb * lb + len * len) / (2 * len), h = Math.sqrt(Math.max(0, la * la - x * x));
  t2.copy(pole).addScaledVector(t1, -pole.dot(t1)).normalize();
  return out.copy(s).addScaledVector(t1, x).addScaledVector(t2, h);
}
// The figure is built to a pose: where the hips and chest are, which way it faces, and where the hands and feet rest.
// Call pose() again to move it.
export function makeFigure({ skin = "#e3a988", hair = "#2a2238", pj = ["#e9e6f6", "#7f8bd6"] } = {}) {
  const group = new THREE.Group();
  const mSkin = mat(skin), mHair = mat(hair), mTop = mat("#ffffff", { map: stripes(pj[0], pj[1], 9) }), mLeg = mat("#ffffff", { map: stripes(pj[0], pj[1], 7) }), mPlain = mat(pj[0]), mDark = mat("#5a3b3a");
  const A = .27, B = .245, TH = .4, SH = .4;                                    // upper arm, forearm, thigh, shin

  const torso = new THREE.Group(); group.add(torso);
  const chest = add(torso, new THREE.CapsuleGeometry(.125, .24, 8, 24), mTop); chest.scale.set(1.3, 1, .86);
  add(torso, rbox(.33, .16, .23, .075), mLeg, 0, -.22, 0);
  const collar = add(torso, new THREE.TorusGeometry(.058, .014, 8, 22), mPlain, 0, .235, 0); collar.rotation.x = Math.PI / 2;
  add(torso, new THREE.CylinderGeometry(.04, .046, .12, 14), mSkin, 0, .28, 0);

  const head = new THREE.Group(); group.add(head);                              // the face looks along +z
  add(head, new THREE.SphereGeometry(.104, 32, 24), mSkin).scale.set(.96, 1.06, 1);
  for (const s of [-1, 1]) {
    add(head, new THREE.SphereGeometry(.02, 12, 10), mSkin, s * .098, -.012, -.012).scale.set(.4, 1, .75);
    const eye = add(head, new THREE.TorusGeometry(.019, .0038, 6, 16, Math.PI * .8), mDark, s * .04, .004, .0935, false);   // shut, and curved like a smile
    eye.rotation.set(.1, s * .38, Math.PI + Math.PI * .1);
    const cheek = add(head, new THREE.CircleGeometry(.019, 18), new THREE.MeshLambertMaterial({ color: C("#f08f7c"), transparent: true, opacity: .5 }), s * .062, -.03, .082, false); cheek.rotation.y = s * .62;
  }
  add(head, new THREE.SphereGeometry(.016, 12, 10), mSkin, 0, -.016, .103).scale.set(.9, 1, 1);
  const mouth = add(head, new THREE.TorusGeometry(.011, .003, 6, 14), mDark, 0, -.048, .094, false); mouth.rotation.x = -.25; mouth.scale.set(1, .8, 1);
  {
    for (const [x, y, z, r] of [[0, .07, -.02, .085], [0, .03, -.06, .082], [-.055, .055, -.01, .062], [.055, .055, -.01, .062], [-.078, .015, -.02, .05], [.078, .015, -.02, .05], [-.03, .088, .04, .05], [.035, .085, .045, .048], [0, .1, .01, .05], [-.07, .07, .035, .036], [.075, .062, .04, .034], [.02, .125, -.01, .03], [0, -.03, -.085, .05], [-.05, -.02, -.07, .045], [.05, -.02, -.07, .045]])
      add(head, new THREE.SphereGeometry(r, 16, 12), mHair, x, y, z);
  }

  const mk = (r1, r2, m) => limb(group, r1, r2, m);
  const arms = [-1, 1].map((s) => ({ s, upper: mk(.05, .042, mTop), fore: mk(.042, .034, mTop), hand: add(group, new THREE.SphereGeometry(.04, 16, 12), mSkin), el: V() }));
  const legs = [-1, 1].map((s) => ({ s, thigh: mk(.078, .062, mLeg), shin: mk(.062, .046, mLeg), foot: add(group, rbox(.085, .06, .2, .03), mSkin), kn: V() }));
  const X = V(), Y = V(), Z = V(), M = new THREE.Matrix4(), sh = V(), hp = V(), fwd = V();

  // hip, chest: where the body is. side: the way the right shoulder points. hands, feet: [left, right] points to reach.
  // face, crown: the way the face looks and the way the top of the head points. elbows, knees: the way those joints point.
  function pose({ hip, chest: ch, side, hands, feet: ft, face, crown, elbows, knees, toes, breath = 0 }) {
    Y.subVectors(ch, hip); const span = Y.length(); Y.normalize(); X.copy(side).addScaledVector(Y, -side.dot(Y)).normalize(); Z.crossVectors(X, Y);
    M.makeBasis(X, Y, Z); torso.quaternion.setFromRotationMatrix(M); torso.position.copy(hip).addScaledVector(Y, span * .5 + .03); torso.scale.set(1, span / .42, 1 + breath);
    const up = crown || Y, f = face || Z; t3.copy(f).addScaledVector(up, -f.dot(up)).normalize(); t2.crossVectors(up, t3).normalize();
    M.makeBasis(t2, t1.copy(up).normalize(), t3); head.quaternion.setFromRotationMatrix(M); head.position.copy(ch).addScaledVector(Y, .1).addScaledVector(t1, .085);
    fwd.copy(Z);
    arms.forEach((a, i) => {
      sh.copy(ch).addScaledVector(X, a.s * .165).addScaledVector(Y, -.035);
      const h = hands[i], pole = elbows ? elbows[i] : t3.copy(X).multiplyScalar(a.s * .5).addScaledVector(Y, -1).addScaledVector(fwd, -.3);
      bend(sh, h, A, B, pole, a.el); a.upper.set(sh, a.el); a.fore.set(a.el, h); a.hand.position.copy(h).addScaledVector(t1.subVectors(h, a.el).normalize(), .028);
    });
    legs.forEach((l, i) => {
      hp.copy(hip).addScaledVector(X, l.s * .085);
      const a = ft[i], pole = knees ? knees[i] : fwd;
      bend(hp, a, TH, SH, pole, l.kn); l.thigh.set(hp, l.kn); l.shin.set(l.kn, a);
      const toe = toes ? toes[i] : fwd; t1.subVectors(a, l.kn).normalize(); t2.copy(toe).addScaledVector(t1, -toe.dot(t1)).normalize(); t3.crossVectors(t1.negate(), t2);
      M.makeBasis(t3, t1, t2); l.foot.quaternion.setFromRotationMatrix(M); l.foot.position.copy(a).addScaledVector(t2, .055).addScaledVector(t1, -.012);
    });
  }
  return { group, head, torso, arms, legs, pose };
}

// ---------------------------------------------------------------- the last step of every frame: focus, glow, then a night film look
// The room behind and the desk in front are drawn apart, each into its own picture. One of them is in focus and the other is soft, as through a lens.
const VS = "varying vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }";
const pass = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader, uniforms, depthTest: false, depthWrite: false });
export function createPost(renderer) {
  const ext = renderer.extensions, float = ext.has("EXT_color_buffer_float") || ext.has("EXT_color_buffer_half_float");
  const type = float ? THREE.HalfFloatType : THREE.UnsignedByteType, LEVELS = 6;
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const tri = new THREE.Mesh(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)));
  tri.frustumCulled = false; scene.add(tri);
  const rt = (depth, samples = 0) => new THREE.WebGLRenderTarget(4, 4, { type, depthBuffer: depth, samples, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
  let samples = 4, back = rt(true, samples), front = rt(true, samples);
  const softBack = rt(false), softFront = rt(false), joined = rt(false);
  const down = Array.from({ length: LEVELS }, () => rt(false)), up = Array.from({ length: LEVELS - 1 }, () => rt(false));
  // Out of focus, every point of light spreads into a small disc. Bright points keep their shape.
  const mSoft = pass(`
    precision highp float; uniform sampler2D t; uniform vec2 px; uniform float radius; varying vec2 vUv;
    void main(){
      vec4 acc = vec4(0.); float sum = 0., turn = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) * 6.2832;   // each point turns the ring of samples its own way, so no pattern shows
      for (int i = 0; i < 56; i++) {
        float fi = float(i) + .5, r = sqrt(fi / 56.) * radius, a = fi * 2.39996323 + turn;
        vec4 s = texture2D(t, vUv + vec2(cos(a), sin(a)) * r * px);
        float w = 1. + min(dot(s.rgb, vec3(.6)), 6.) * 1.6;
        acc += s * w; sum += w;
      }
      gl_FragColor = acc / sum;
    }`, { t: { value: null }, px: { value: new THREE.Vector2() }, radius: { value: 0 } });
  const mJoin = pass(`
    precision highp float; uniform sampler2D backSharp, backSoft, frontSharp, frontSoft; uniform float kBack, kFront; varying vec2 vUv;
    void main(){
      vec4 b = mix(texture2D(backSharp, vUv), texture2D(backSoft, vUv), kBack), f = mix(texture2D(frontSharp, vUv), texture2D(frontSoft, vUv), kFront);
      gl_FragColor = vec4(f.rgb + b.rgb * (1. - clamp(f.a, 0., 1.)), 1.);
    }`, { backSharp: { value: null }, backSoft: { value: null }, frontSharp: { value: null }, frontSoft: { value: null }, kBack: { value: 0 }, kFront: { value: 0 } });
  const mDown = pass(`
    precision highp float; uniform sampler2D t; uniform vec2 px; uniform float first; varying vec2 vUv;
    void main(){
      vec3 c = texture2D(t, vUv).rgb * 4.;
      c += texture2D(t, vUv + px * vec2(-1., -1.)).rgb + texture2D(t, vUv + px * vec2(1., -1.)).rgb + texture2D(t, vUv + px * vec2(-1., 1.)).rgb + texture2D(t, vUv + px * vec2(1., 1.)).rgb;
      c /= 8.;
      if (first > .5) { c = min(c, vec3(24.)); float l = max(c.r, max(c.g, c.b)); c *= smoothstep(.85, 2.2, l); }
      gl_FragColor = vec4(c, 1.);
    }`, { t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 } });
  const mUp = pass(`
    precision highp float; uniform sampler2D lo, here; uniform vec2 px; varying vec2 vUv;
    void main(){
      vec3 c = texture2D(lo, vUv + px * vec2(-2., 0.)).rgb + texture2D(lo, vUv + px * vec2(2., 0.)).rgb + texture2D(lo, vUv + px * vec2(0., 2.)).rgb + texture2D(lo, vUv + px * vec2(0., -2.)).rgb;
      c += 2. * (texture2D(lo, vUv + px * vec2(-1., 1.)).rgb + texture2D(lo, vUv + px * vec2(1., 1.)).rgb + texture2D(lo, vUv + px * vec2(-1., -1.)).rgb + texture2D(lo, vUv + px * vec2(1., -1.)).rgb);
      gl_FragColor = vec4(c / 12. + texture2D(here, vUv).rgb, 1.);
    }`, { lo: { value: null }, here: { value: null }, px: { value: new THREE.Vector2() } });
  const U = { tScene: { value: null }, tBloom: { value: null }, uRes: { value: new THREE.Vector2() }, uTime: { value: 0 }, uExposure: { value: 1 }, uBloom: { value: .12 }, uFade: { value: 1 }, uGrain: { value: .03 }, uFadeTo: { value: C(NIGHT) } };
  const mOut = pass(`
    precision highp float; uniform sampler2D tScene, tBloom; uniform vec2 uRes; uniform vec3 uFadeTo; uniform float uTime, uExposure, uBloom, uFade, uGrain; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    vec3 aces(vec3 x){ return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
    void main(){
      vec2 d = vUv - .5; float r2 = dot(d, d);
      vec2 ca = d * r2 * .006;                                        // colours part a little at the edges, as in a lens
      vec3 c = vec3(texture2D(tScene, vUv + ca).r, texture2D(tScene, vUv).g, texture2D(tScene, vUv - ca).b);
      vec3 b = texture2D(tBloom, vUv).rgb / ${LEVELS}.;
      c = mix(c, b * 3., .06) + b * uBloom;
      c = aces(c * uExposure);
      float l = dot(c, vec3(.2126, .7152, .0722));
      c = mix(vec3(l), c, 1.14);
      c = mix(c, c * vec3(.9, 1.01, 1.1), (1. - smoothstep(0., .5, l)) * .6);   // the shadows lean to teal, the lights stay warm
      c = c * .96 + vec3(.006, .013, .02);                            // the dark is deep, never dead black
      c *= mix(.5, 1., smoothstep(1.35, .25, length(d * vec2(1.05, 1.)) * 1.7));
      c = pow(max(c, 0.), vec3(1. / 2.2));
      c += (h(vUv * uRes + fract(uTime) * 91.) - .5) * uGrain;
      gl_FragColor = vec4(mix(c, uFadeTo, uFade), 1.);
    }`, U);
  const run = (m, to) => { tri.material = m; renderer.setRenderTarget(to); renderer.render(scene, cam); };
  let W = 4, H = 4;
  return {
    get back() { return back; }, get front() { return front; }, float, uniforms: U,
    setSamples(n) { if (samples === n) return; samples = n; back.dispose(); front.dispose(); back = rt(true, n); front = rt(true, n); back.setSize(W, H); front.setSize(W, H); },
    resize(w, h) {
      W = w; H = h; back.setSize(w, h); front.setSize(w, h); joined.setSize(w, h); U.uRes.value.set(w, h);
      const sw = Math.max(2, Math.round(w / 2)), sh = Math.max(2, Math.round(h / 2)); softBack.setSize(sw, sh); softFront.setSize(sw, sh);
      for (let i = 0; i < LEVELS; i++) { const k = 2 << i, lw = Math.max(2, Math.round(w / k)), lh = Math.max(2, Math.round(h / k)); down[i].setSize(lw, lh); if (i < LEVELS - 1) up[i].setSize(lw, lh); }
    },
    // focus: 1 holds the desk sharp and the room soft; 0 holds the room sharp and the desk soft.
    render(t, focus) {
      U.uTime.value = t;
      const rBack = focus * H * .021, rFront = (1 - focus) * H * .03;
      mSoft.uniforms.px.value.set(1 / W, 1 / H);
      if (rBack > .4) { mSoft.uniforms.t.value = back.texture; mSoft.uniforms.radius.value = rBack; run(mSoft, softBack); }
      if (rFront > .4) { mSoft.uniforms.t.value = front.texture; mSoft.uniforms.radius.value = rFront; run(mSoft, softFront); }
      const j = mJoin.uniforms; j.backSharp.value = back.texture; j.backSoft.value = softBack.texture; j.frontSharp.value = front.texture; j.frontSoft.value = softFront.texture;
      j.kBack.value = sstep(.4, 2.4, rBack); j.kFront.value = sstep(.4, 2.4, rFront);
      run(mJoin, joined);
      for (let i = 0; i < LEVELS; i++) { const src = i ? down[i - 1] : joined; mDown.uniforms.t.value = src.texture; mDown.uniforms.px.value.set(1 / src.width, 1 / src.height); mDown.uniforms.first.value = i ? 0 : 1; run(mDown, down[i]); }
      for (let i = LEVELS - 2; i >= 0; i--) { const lo = i === LEVELS - 2 ? down[i + 1] : up[i + 1]; mUp.uniforms.lo.value = lo.texture; mUp.uniforms.here.value = down[i].texture; mUp.uniforms.px.value.set(.5 / lo.width, .5 / lo.height); run(mUp, up[i]); }
      U.tScene.value = joined.texture; U.tBloom.value = up[0].texture;
      run(mOut, null);
    },
  };
}
