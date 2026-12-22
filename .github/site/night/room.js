// The room, as one film shot. The camera sits low on the desk. The laptop is shut and light leaks from it, because the work goes on.
// Behind it, out of focus, someone sleeps in the moonlight, and the moon is in the window.
// Measures are metres. x runs right, y up from the floor, z toward you.
// Everything on the desk is on layer 1 and the room behind is on layer 0, so the two can be held in or out of focus apart.
import * as THREE from "three";
import { C, V, TAU, clamp, smooth, mulberry, rbox, tube, slab, paint, mat, lit, add, makeSky, moonFlat, halo, makeLaptop, makeKey, makeFigure } from "./kit.js";

export function create({ still }) {
  const scene = new THREE.Scene();
  const WALL_Z = -1.7, WX = .32, W0 = .9, W1 = 1.9, WW = 1.5;                   // the back wall, and the window in it

  // ---------------------------------------------------------------- light: the moon through the window, and the cold of the room
  const lights = [];
  const hemi = new THREE.HemisphereLight(C("#7397b3"), C("#1b2733"), .8); lights.push(hemi);
  const EL = 32 * Math.PI / 180, AZ = 36 * Math.PI / 180, L = V(Math.sin(AZ) * Math.cos(EL), Math.sin(EL), -Math.cos(AZ) * Math.cos(EL));
  const moonLight = new THREE.DirectionalLight(C("#d9e8ff"), 11); lights.push(moonLight);
  moonLight.target.position.set(0, .4, -.2); moonLight.position.copy(moonLight.target.position).addScaledVector(L, 9); scene.add(moonLight.target);
  moonLight.castShadow = true; moonLight.shadow.mapSize.set(2048, 2048);
  Object.assign(moonLight.shadow.camera, { left: -3.4, right: 3.4, top: 3.4, bottom: -3.4, near: 1, far: 18 }); moonLight.shadow.bias = -.0005; moonLight.shadow.normalBias = .02; moonLight.shadow.radius = 2.6; moonLight.shadow.autoUpdate = false;
  const fill = new THREE.PointLight(C("#5f93b8"), .55, 8, 1.6); fill.position.set(1.3, 2.3, 2.7); lights.push(fill);
  const face = new THREE.PointLight(C("#9fc2e6"), .5, 2.2, 1.8); face.position.set(-.55, 1.15, -.15); lights.push(face);   // moonlight off the bedclothes, onto the sleeper's face
  for (const l of lights) { l.layers.enableAll(); scene.add(l); }

  // ---------------------------------------------------------------- outside
  const sky = makeSky({ top: "#040a14", mid: "#0d2538", low: "#27506a", stars: 520, seed: 9 }); scene.add(sky.group);
  const moonAt = V(), moon = new THREE.Mesh(moonFlat(26), lit("#ff7a52", 1.5, { fog: false })); moon.rotation.z = -.2; scene.add(moon);
  const moonAir = halo("#ff6a44", 150, .3); scene.add(moonAir);
  { const rnd = mulberry(4), roof = lit("#0a1824"), g = new THREE.Group(); scene.add(g);                // the street's roofs, all asleep
    for (let i = 0; i < 16; i++) { const w = 5 + rnd() * 7, h = 3 + rnd() * 5, x = -52 + i * 7 + rnd() * 2, m = add(g, new THREE.BoxGeometry(w, h, 4), roof, x, -5.5 + h / 2 + 1.14, -62, false);
      const r = add(g, new THREE.CylinderGeometry(.01, w * .72, 2.6, 4), roof, x, m.position.y + h / 2 + 1.3, -62, false); r.rotation.y = Math.PI / 4; r.scale.z = .6;
      if (rnd() < .5) add(g, new THREE.BoxGeometry(.9, 2.2, .9), roof, x + w * .22, m.position.y + h / 2 + 1.6, -62, false); } }

  // ---------------------------------------------------------------- the room
  const wallPaint = mat("#3e4f61"), trim = mat("#cdd8e2"), wood = mat("#5b4a48"), woodDark = mat("#3f3436");
  const planks = paint(512, 512, (g, w, h) => { const rnd = mulberry(2); g.fillStyle = "#3a3136"; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 8; i++) { g.fillStyle = `rgba(${rnd() < .5 ? "235,225,215" : "10,12,20"},${.04 + rnd() * .07})`; g.fillRect(0, i * 64, w, 64); g.fillStyle = "rgba(8,10,16,.5)"; g.fillRect(0, i * 64, w, 2); const x = rnd() * w; g.fillRect(x, i * 64, 2, 64); g.fillRect((x + 260) % w, i * 64, 2, 64); } }, { repeat: [5, 5] });
  const floor = add(scene, new THREE.PlaneGeometry(12, 12), mat("#ffffff", { map: planks }), 0, 0, 0); floor.rotation.x = -Math.PI / 2; floor.castShadow = false;
  add(scene, slab([[-5, 0], [5, 0], [5, 3], [-5, 3]], .16, 0, [[[WX - WW / 2, W0], [WX - WW / 2, W1], [WX + WW / 2, W1], [WX + WW / 2, W0]]]), wallPaint, 0, 0, WALL_Z - .16);
  add(scene, new THREE.PlaneGeometry(8, 3), wallPaint, -2.45, 1.5, 0).rotation.y = Math.PI / 2;
  add(scene, new THREE.BoxGeometry(10, .1, .025), trim, 0, .05, WALL_Z + .013);
  // the window: a frame, a cross of bars and a sill
  const win = new THREE.Group(); win.position.set(WX, 0, WALL_Z); scene.add(win);
  for (const [w, h, x, y] of [[WW + .12, .06, 0, W1 + .03], [WW + .12, .06, 0, W0 - .03], [.06, W1 - W0, -WW / 2 - .03, (W0 + W1) / 2], [.06, W1 - W0, WW / 2 + .03, (W0 + W1) / 2], [.05, W1 - W0, 0, (W0 + W1) / 2], [WW, .05, 0, W0 + (W1 - W0) * .58]])
    add(win, new THREE.BoxGeometry(w, h, .07), trim, x, y, -.05);
  add(win, rbox(WW + .26, .035, .16, .012), trim, 0, W0 - .055, .05);
  { add(win, new THREE.CylinderGeometry(.055, .042, .09, 18), mat("#b56f55"), -.5, W0 + .008, .04); const leaf = mat("#2f6b5c");                  // a plant on the sill
    for (let i = 0; i < 7; i++) { const a = i / 7 * TAU, l = add(win, new THREE.SphereGeometry(.05, 12, 8), leaf, -.5 + Math.cos(a) * .045, W0 + .12 + (i % 3) * .035, .04 + Math.sin(a) * .045); l.scale.set(.5, 1.5, .28); l.rotation.set(Math.sin(a) * .5, a, Math.cos(a) * .5); } }
  // curtains: two thin ones, drawn back, that move in the air from the window
  add(scene, new THREE.CylinderGeometry(.012, .012, WW + .7, 10), trim, WX, W1 + .16, WALL_Z + .09).rotation.z = Math.PI / 2;
  const curtainMat = new THREE.MeshLambertMaterial({ color: C("#dde8f0"), emissive: C("#6f9bb8"), emissiveIntensity: .42, side: THREE.DoubleSide, transparent: true, opacity: .62 });
  const curtains = [-1, 1].map((s) => {
    const g = new THREE.PlaneGeometry(.5, 1.62, 22, 14), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), k = (.81 - y) / 1.62; p.setZ(i, Math.sin(x * 34) * .028 * (.5 + k * .5)); p.setX(i, x * (1 - .16 * Math.sin(k * Math.PI))); }
    g.computeVertexNormals(); g.translate(0, -.81, 0);
    const m = new THREE.Mesh(g, curtainMat); m.position.set(WX + s * (WW / 2 + .08), W1 + .15, WALL_Z + .09); scene.add(m); return m;
  });
  // two small pictures on the wall
  const print = paint(256, 320, (g, w, h) => { g.fillStyle = "#d9d2c4"; g.fillRect(0, 0, w, h); g.fillStyle = "#1d3a4a"; g.fillRect(22, 22, w - 44, h - 44); g.fillStyle = "#d9714f"; g.beginPath(); g.arc(w * .5, h * .46, 62, 0, 7); g.fill(); });
  for (const [x, y, w, h] of [[-1.25, 1.5, .36, .45], [-.8, 1.36, .2, .25]]) { add(scene, rbox(w + .04, h + .04, .025, .006), woodDark, x, y, WALL_Z + .014); add(scene, new THREE.PlaneGeometry(w, h), mat("#ffffff", { map: print }), x, y, WALL_Z + .028, false); }
  // a rug
  const rugTex = paint(512, 512, (g, w, h) => { g.clearRect(0, 0, w, h); for (const [r, c] of [[250, "#2c5560"], [226, "#d9d4c8"], [214, "#2c5560"], [120, "#376a76"], [108, "#2c5560"]]) { g.fillStyle = c; g.beginPath(); g.arc(256, 256, r, 0, 7); g.fill(); } });
  const rug = add(scene, new THREE.CircleGeometry(1.02, 56), mat("#ffffff", { map: rugTex }), .5, .006, .28); rug.rotation.x = -Math.PI / 2; rug.castShadow = false;
  // a tall plant in the corner
  { const g = new THREE.Group(); g.position.set(1.78, 0, -1.28); scene.add(g); add(g, new THREE.CylinderGeometry(.17, .13, .32, 22), mat("#cfd6dc"), 0, .16, 0); const leaf = mat("#2b6152"), rnd = mulberry(11);
    for (let i = 0; i < 9; i++) { const a = i / 9 * TAU + rnd(), len = .55 + rnd() * .5, tilt = .25 + rnd() * .55, tip = V(Math.cos(a) * Math.sin(tilt) * len, .32 + Math.cos(tilt) * len, Math.sin(a) * Math.sin(tilt) * len);
      add(g, tube([[0, .3, 0], [tip.x * .5, tip.y * .62, tip.z * .5], tip], .008), leaf);
      const l = add(g, new THREE.SphereGeometry(.13, 14, 10), leaf, tip.x, tip.y, tip.z); l.scale.set(1, .16, .62); l.rotation.set(0, -a, tilt * .8); } }

  // ---------------------------------------------------------------- the bed, and the one asleep in it
  const BX = -.1, BZ = -1.1, TOP = .52;
  add(scene, rbox(2.14, .2, 1.14, .03), wood, BX, .25, BZ);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(scene, rbox(.07, .16, .07, .015), woodDark, BX + sx * .98, .08, BZ + sz * .48);
  add(scene, rbox(.08, .9, 1.2, .03), mat("#2c333d"), BX - 1.08, .5, BZ);
  add(scene, rbox(2.02, .2, 1.06, .07), mat("#dfe3e6"), BX, TOP - .1, BZ);
  add(scene, rbox(.66, .16, .46, .075, 3), mat("#f2efe8"), BX - .66, TOP + .07, BZ + .04).rotation.set(.03, .06, -.04);
  add(scene, rbox(.6, .13, .42, .06, 3), mat("#b9c6d2"), BX - .74, TOP + .05, BZ - .28).rotation.set(.3, -.1, .05);

  // The duvet: a soft sheet of cloth that rises over the body under it, then hangs over the side of the bed.
  const paths = [[[-.52, -1.06, .47], [-.3, -1.07, .43], [-.06, -1.06, .42], [.16, -.9, .26], [.3, -.76, .22], [.48, -.96, .16], [.7, -1.03, .15]], [[.3, -.76, .22], [.33, -.56, .15]]];   // x, z, height: shoulder, waist, hip, thigh, knee, shin, foot; then the lower leg
  const hump = (x, z) => { let h = 0; for (const body of paths) for (let i = 0; i < body.length - 1; i++) { const a = body[i], b = body[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], k = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)), px = a[0] + dx * k, pz = a[1] + dz * k, d2 = (x - px) ** 2 + (z - pz) ** 2, hh = a[2] + (b[2] - a[2]) * k; h = Math.max(h, hh * Math.exp(-d2 / (2 * .125 * .125))); } return h; };
  const NU = 76, NV = 44, X0 = BX - .46, X1 = BX + 1.045, Z0 = BZ - .545, Z1 = BZ + .56, dpos = [], dcol = [], didx = [], cA = C("#c9d2d9"), cB = C("#efe9dd"), cc = new THREE.Color();
  for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
    const u = i / NU, v = j / NV, x = X0 + (X1 - X0) * u, flat = Math.min(1, v / .86), z = Z0 + (Z1 - Z0) * flat, hang = clamp((v - .86) / .14);
    const wr = Math.sin(x * 9 + z * 5) * .006 + Math.sin(x * 23 - z * 17) * .003, endDrop = smooth(clamp((u - .93) / .07)), lip = u < .09 ? (1 - u / .09) ** 2 : 0;   // the top edge tucks round the shoulder
    const y = TOP + .035 + hump(x, z) * (1 - .25 * hang) + wr - (hang * hang * .3 + endDrop * .06 + lip * (hump(x, z) * .5 + .012));
    dpos.push(x + endDrop * .01, y, z + hang * .035 + Math.sin(x * 14) * .012 * hang);
    cc.copy(u < .075 ? cB : cA); if (u >= .075) cc.multiplyScalar(.93 + .07 * Math.sin(x * 31 + z * 3) * Math.sin(z * 27)); dcol.push(cc.r, cc.g, cc.b);
  }
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const a = j * (NU + 1) + i, b = a + 1, c = a + NU + 1, d = c + 1; didx.push(a, c, b, b, c, d); }
  const dg = new THREE.BufferGeometry(); dg.setAttribute("position", new THREE.Float32BufferAttribute(dpos, 3)); dg.setAttribute("color", new THREE.Float32BufferAttribute(dcol, 3)); dg.setIndex(didx); dg.computeVertexNormals();
  const duvet = add(scene, dg, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));

  const person = makeFigure({ skin: "#e7ad8c", hair: "#6a4634", pj: ["#e6e9ee", "#5f86a6"] }); scene.add(person.group);
  const P = { hip: V(BX + .02, TOP + .2, BZ + .04), chest: V(BX - .47, TOP + .21, BZ + .04), side: V(0, 1, 0), face: V(.08, .2, 1), crown: V(-1, .12, .05),
    hands: [V(BX - .8, TOP + .08, BZ + .12), V(BX - .6, TOP + .19, BZ + .3)], elbows: [V(.2, -.6, 1), V(1, -.6, .2)],
    feet: [V(BX + .74, TOP + .05, BZ + .06), V(BX + .43, TOP + .03, BZ + .63)], knees: [V(0, .1, 1), V(.2, .25, 1)], toes: [V(0, 0, 1), V(.3, -.35, 1)] };
  person.pose(P);
  for (const l of person.legs) l.thigh.group.visible = l.shin.group.visible = l.foot.visible = false;      // the duvet covers them
  { const a = person.arms[0]; a.upper.group.visible = a.fore.group.visible = a.hand.visible = false; }    // and the arm they lie on

  // a small table by the bed, with a lamp that is off
  { const g = new THREE.Group(); g.position.set(BX - 1.55, 0, BZ - .2); scene.add(g); add(g, rbox(.46, .5, .42, .02), wood, 0, .27, 0);
    add(g, new THREE.CylinderGeometry(.07, .09, .03, 20), trim, .04, .535, -.04); add(g, new THREE.CylinderGeometry(.012, .012, .26, 10), trim, .04, .67, -.04);
    add(g, new THREE.CylinderGeometry(.09, .15, .2, 24, 1, true), new THREE.MeshLambertMaterial({ color: C("#d8d2c6"), side: THREE.DoubleSide }), .04, .86, -.04); }

  // dust in the moonlight
  const motes = (() => { const rnd = mulberry(21), n = 70, pos = [], ph = []; for (let i = 0; i < n; i++) { pos.push(WX - 1.5 + rnd() * 1.7, .55 + rnd() * 1.0, -1.4 + rnd() * 1.5); ph.push(rnd() * TAU); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("ph", new THREE.Float32BufferAttribute(ph, 1));
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uT: { value: 0 }, uPx: { value: 1 } },
      vertexShader: "attribute float ph; uniform float uT, uPx; varying float vA; void main(){ vec3 p = position + vec3(sin(uT * .11 + ph) * .12, sin(uT * .07 + ph * 2.) * .1, cos(uT * .09 + ph) * .1); vA = .35 + .3 * sin(uT * .6 + ph * 3.); vec4 mv = modelViewMatrix * vec4(p, 1.); gl_PointSize = uPx * 5. / -mv.z; gl_Position = projectionMatrix * mv; }",
      fragmentShader: "precision highp float; varying float vA; void main(){ float d = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vec3(.7, .9, 1.2) * smoothstep(1., .1, d) * vA, 1.); }" });
    const p = new THREE.Points(g, m); p.frustumCulled = false; scene.add(p); return m; })();

  // ---------------------------------------------------------------- the desk, close to the lens. Everything from here on is on the front layer.
  const front = new THREE.Group(); scene.add(front);
  const grain = paint(512, 256, (g, w, h) => { const rnd = mulberry(6); g.fillStyle = "#2c2322"; g.fillRect(0, 0, w, h); for (let i = 0; i < 110; i++) { g.strokeStyle = `rgba(${rnd() < .5 ? "255,220,200" : "8,6,10"},${.03 + rnd() * .07})`; g.lineWidth = 1 + rnd() * 2; const y = rnd() * h; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(w * .3, y + rnd() * 10 - 5, w * .7, y + rnd() * 10 - 5, w, y); g.stroke(); } }, { repeat: [2, 1] });
  const DY = .74; add(front, rbox(3.2, .045, 1.1, .012), mat("#ffffff", { map: grain }), 0, DY - .0225, 1.5);
  const laptop = makeLaptop({ still }); front.add(laptop.group);
  const lead = add(front, tube([[-.165, .008, -.03], [-.3, .006, -.1], [-.42, .006, -.2], [-.6, .006, -.26], [-.9, .006, -.3]], .0035, { segs: 30 }), mat("#c9d2d9"));   // its power lead
  const mug = new THREE.Group(); front.add(mug); { add(mug, new THREE.CylinderGeometry(.04, .036, .085, 24), mat("#d9dee2"), 0, .0425, 0); const hd = add(mug, new THREE.TorusGeometry(.026, .0075, 8, 18, Math.PI), mat("#d9dee2"), .04, .043, 0); hd.rotation.z = -Math.PI / 2; add(mug, new THREE.CircleGeometry(.035, 20), mat("#2a1d1c"), 0, .08, 0, false).rotation.x = -Math.PI / 2; }

  // The keys. A small tilted pad on the desk, facing you: the one lime thing in the picture.
  const pad = new THREE.Group(); front.add(pad);
  const PW = .348, PH = .108;
  add(pad, rbox(PW, PH, .03, .012), mat("#12161c"), 0, PH / 2 + .004, -.015);
  add(pad, rbox(PW, .03, .1, .012), mat("#12161c"), 0, .012, -.062).rotation.x = .5;
  const KH = .07, specs = [{ id: "install", text: "INSTALL", w: .126, main: true }, { id: "copy", text: "COPY", w: .062 }, { id: "github", text: "GITHUB", w: .08 }, { id: "sound", text: "", w: .038, note: true }];
  let kx = -(specs.reduce((a, k) => a + k.w, 0) + .009 * 3) / 2;
  const keys = specs.map((k) => { const key = makeKey({ ...k, h: KH }); key.holder.position.set(kx + k.w / 2, PH / 2 + .004, 0); kx += k.w + .009; pad.add(key.holder); return key; });
  const keyGlow = new THREE.PointLight(C("#d4ff3a"), .03, .6, 2); keyGlow.position.set(keys[0].holder.position.x, PH / 2, .09); pad.add(keyGlow);
  front.traverse((o) => { if (o.isLight) o.layers.enableAll(); else o.layers.set(1); });

  const view = { pos: V(), target: V(), fov: 33, sway: .035 };
  let born = 1e9, shadowed = 0;
  return {
    scene, view, keys, look: { exposure: 1.0, bloom: .14, grain: .04 },
    wake(t) { born = t; },                                                      // the laptop's light comes on, and the moon on its lid starts to grow
    // Where the camera sits, and where the things on the desk go. On a tall phone screen the pad comes to the front, under the laptop.
    frame(aspect) {
      const tall = aspect < .9;
      if (tall) {
        view.pos.set(-.16, DY + .2, 2.3); view.target.set(-.3, .76, 0); view.fov = clamp(54 + (.5 - aspect) * 30, 50, 62);
        laptop.group.position.set(-.235, DY, 1.22); laptop.group.rotation.y = .16; pad.position.set(-.188, DY, 1.72); pad.rotation.set(-.6, -.1, 0, "YXZ"); pad.scale.setScalar(.66); mug.position.set(.3, DY, .9);
      } else {
        view.pos.set(.1, DY + .125, 2.06); view.target.set(.0, .84, 0); view.fov = clamp(33 * 1.78 / aspect, 30, 44);
        laptop.group.position.set(-.17, DY, 1.16); laptop.group.rotation.y = .26; pad.position.set(.26, DY, 1.42); pad.rotation.set(-.52, -.3, 0, "YXZ"); pad.scale.setScalar(.6); mug.position.set(.47, DY, 1.0);
      }
      lead.position.copy(laptop.group.position); lead.rotation.y = laptop.group.rotation.y;
      moonAt.set(tall ? .2 : .56, tall ? .36 : .31, -4).normalize().multiplyScalar(300).add(view.pos); moon.position.copy(moonAt); moonAir.position.copy(moonAt);
      shadowed = 0;
    },
    update(t, dt, cam, px) {
      if (shadowed < 3) { moonLight.shadow.needsUpdate = true; shadowed++; }    // the moonlight's shadows are drawn once, then kept
      sky.update(t, px * 1.3); laptop.update(t, born); motes.uniforms.uT.value = t; motes.uniforms.uPx.value = px * 1.2;
      for (const k of keys) k.update(t, dt, still);
      if (!still) {
        const b = Math.sin(t * .95);                                           // slow breath
        P.breath = b * .03; person.pose(P); duvet.scale.y = 1 + b * .012; duvet.position.y = -b * .012 * .7;
        curtains.forEach((c, i) => { c.rotation.z = Math.sin(t * .45 + i * 1.7) * .018; c.scale.x = 1 + Math.sin(t * .6 + i) * .04; });
      }
    },
  };
}
