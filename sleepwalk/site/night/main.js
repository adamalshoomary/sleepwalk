// Starts the page: films the room, pulls the focus from the sleeper to the laptop, and joins the keys on the desk pad to the page's real links.
import * as THREE from "three";
import { createPost, clamp, smooth, V } from "./kit.js";
import { create } from "./room.js";
import { createSound } from "./sound.js";

const root = document.documentElement, canvas = document.getElementById("view");
const params = new URLSearchParams(location.search);
const still = matchMedia("(prefers-reduced-motion: reduce)").matches || params.has("still");
const card = params.has("card");                              // ?card holds one frame still, for the link preview picture
const at = card ? 9 : params.has("at") ? parseFloat(params.get("at")) || 0 : null;   // ?at=3.5 holds the shot at that second, to look at one frame of it
const held = at !== null;
const LINE = "Install the sleepwalk mod from https://github.com/adamalshoomary/sleepwalk.";

function fail(err) { root.classList.remove("live", "boot", "tall", "told"); root.classList.add("fallback"); if (err) console.error(err); }

async function start() {
  if (params.has("plain")) return fail();                       // ?plain shows the page without the room
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: "high-performance" }); }
  catch (err) { return fail(err); }
  if (!renderer.capabilities.isWebGL2) return fail();
  root.classList.add("boot");                                  // the room is on its way: hold the plain buttons back
  renderer.setPixelRatio(1); renderer.autoClear = false; renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  let lost = false;
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); lost = true; fail(); });

  if (document.fonts && document.fonts.load) await Promise.all(["600 64px Jost", "300 64px Jost"].map((f) => document.fonts.load(f).catch(() => {})));

  const post = createPost(renderer), room = create({ still: (still && !held) || card }), sound = createSound();
  const cam = new THREE.PerspectiveCamera(40, 1, .05, 2000);
  post.uniforms.uExposure.value = room.look.exposure; post.uniforms.uBloom.value = room.look.bloom; post.uniforms.uGrain.value = card ? .012 : room.look.grain;

  // ---------------------------------------------------------------- size, and how sharp to draw
  let W = 1, H = 1, px = 1, scale = 1;
  function resize() {
    W = card ? 1280 : innerWidth; H = card ? 640 : innerHeight;
    const dpr = Math.min(devicePixelRatio || 1, 2, Math.sqrt(2.4e6 / (W * H)));   // never more than about 2.4 million points
    const w = Math.max(2, Math.round(W * dpr * scale)), h = Math.max(2, Math.round(H * dpr * scale)); px = h / 720;
    renderer.setSize(w, h, false); post.resize(w, h);
    room.frame(W / H); root.classList.toggle("tall", W / H < .9);
    cam.fov = room.view.fov; cam.aspect = W / H; cam.updateProjectionMatrix();
  }
  addEventListener("resize", resize); resize();

  // ---------------------------------------------------------------- where you look
  const look = { x: 0, y: 0, sx: 0, sy: 0, up: 0 };
  let drag = null, onKey = 0;
  addEventListener("pointermove", (e) => {
    if (e.pointerType === "mouse") { look.x = clamp(e.clientX / W * 2 - 1, -1, 1); look.y = clamp(e.clientY / H * 2 - 1, -1, 1); }
    else if (drag) { look.x = clamp(drag.lx - (e.clientX - drag.x) / W * 2.4, -1, 1); look.y = clamp(drag.ly - (e.clientY - drag.y) / H * 2.4, -1, 1); }
  }, { passive: true });
  addEventListener("pointerdown", (e) => { if (e.pointerType !== "mouse") drag = { x: e.clientX, y: e.clientY, lx: look.x, ly: look.y }; }, { passive: true });
  addEventListener("pointerup", () => { drag = null; }); addEventListener("pointercancel", () => { drag = null; });
  document.addEventListener("mouseleave", () => { look.x = 0; look.y = .4; });

  // ---------------------------------------------------------------- the pad's keys are the page's real links
  const say = document.getElementById("say");
  const keys = room.keys.map((key) => ({ key, el: document.getElementById("k-" + key.id) }));
  const byId = Object.fromEntries(room.keys.map((k) => [k.id, k]));
  for (const { key, el } of keys) {
    el.addEventListener("pointerenter", () => { key.hot = true; onKey++; }); el.addEventListener("pointerleave", () => { key.hot = false; key.down = false; onKey = Math.max(0, onKey - 1); });
    el.addEventListener("focus", () => { if (el.matches(":focus-visible")) { key.hot = true; onKey++; } }); el.addEventListener("blur", () => { if (key.hot) onKey = Math.max(0, onKey - 1); key.hot = false; });
    el.addEventListener("pointerdown", () => { key.down = true; });
    for (const up of ["pointerup", "pointercancel"]) el.addEventListener(up, () => { key.down = false; });
    el.addEventListener("click", () => { sound.click(); key.flash = 1; });
  }
  document.getElementById("k-install").addEventListener("click", () => {
    byId.install.say("OPENING"); byId.copy.flash = 1;
    say.textContent = "Opening Claude Code. If nothing opens, copy the install line and paste it into Claude Code.";
  });
  document.getElementById("k-copy").addEventListener("click", async () => {
    let ok = true;
    try { await navigator.clipboard.writeText(LINE); }
    catch (err) {                                                               // an older way, for a browser that refuses the first
      const box = document.createElement("textarea"); box.value = LINE; box.setAttribute("readonly", ""); box.style.cssText = "position:fixed;left:-99px;top:0;opacity:0";
      document.body.append(box); box.select(); try { ok = document.execCommand("copy"); } catch (e) { ok = false; } box.remove();
    }
    byId.copy.say(ok ? "COPIED" : "FAILED");
    say.textContent = ok ? "Copied. Paste it into Claude Code." : "Copy failed. The line is: " + LINE;
  });
  document.getElementById("k-sound").addEventListener("click", (e) => {
    const on = sound.toggle();
    e.currentTarget.setAttribute("aria-pressed", on); byId.sound.lit = on;
    say.textContent = on ? "Sound on." : "Sound off.";
  });
  document.addEventListener("visibilitychange", () => sound.hush(document.hidden));

  // Lay each real link over its key on the pad, so a click, a tap or the Tab key reaches it.
  const p3 = V();
  function place() {
    const tall = W / H < .9;
    for (const { key, el } of keys) {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, ok = true;
      for (const q of key.world) { p3.copy(q).project(cam); if (p3.z > 1) ok = false; const x = (p3.x + 1) / 2 * W, y = (1 - p3.y) / 2 * H; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      const padY = Math.max(0, (tall ? 44 : 0) - (y1 - y0)) / 2;                // a finger needs a taller target than a mouse
      el.style.transform = ok ? `translate(${x0.toFixed(1)}px, ${(y0 - padY).toFixed(1)}px)` : "translate(-999px, -999px)";
      el.style.width = (x1 - x0).toFixed(1) + "px"; el.style.height = (y1 - y0 + padY * 2).toFixed(1) + "px";
    }
  }

  // ---------------------------------------------------------------- one frame
  // The shot: it opens on the sleeper, then the focus is pulled to the laptop as its light comes on, and the camera moves in a little.
  // After that the focus follows your eye. Look up at the sleeper and they come sharp; come back down to the desk and the keys do.
  const BLACK = .7, IN = 1.6, HOLD = 3.0, PULL = 1.5, WAKE = HOLD + .3;      // seconds: the title alone, the picture coming up, the hold on the sleeper, the pull to the laptop
  const right = V(), upv = V(), fwd = V(), eye = V(), UP = V(0, 1, 0);
  let last = performance.now(), t = held ? at : 0, frames = 0, slow = 0, fast = 0, locked = false, fade = 1, shown = false, woke = false, told = false, focus = still && !held ? 1 : 0;
  function tick(dt, raw) {
    t += dt; frames++;
    look.sx += (look.x - look.sx) * Math.min(1, dt * 2.2); look.sy += (look.y - look.sy) * Math.min(1, dt * 2.2);
    const v = room.view, moving = (still && !held) || card ? 0 : 1;
    fwd.subVectors(v.target, v.pos).normalize(); right.crossVectors(fwd, UP).normalize(); upv.crossVectors(right, fwd);
    const back = moving * (1 - smooth(clamp((t - .4) / 7.5))) * .2;             // the camera starts a little farther off and moves in
    eye.copy(v.pos).addScaledVector(fwd, -back).addScaledVector(right, look.sx * v.sway + moving * Math.sin(t * .21) * v.sway * .3).addScaledVector(upv, -look.sy * v.sway * .45 + moving * Math.sin(t * .17 + 1) * v.sway * .16);
    cam.position.copy(eye); cam.lookAt(v.target); cam.updateMatrixWorld();
    if (!woke && (held || still || t > WAKE)) { woke = true; room.wake(held ? WAKE : still ? -9 : t); }
    if (!told && t > HOLD + PULL + .3) { told = true; root.classList.add("told"); }
    // where the focus is
    if (held) focus = clamp((t - HOLD) / PULL);
    else if (!still) {
      look.up += ((look.sy < -.18 && !onKey ? 1 : 0) - look.up) * Math.min(1, dt * 5);
      const want = t < HOLD ? 0 : look.up > .6 ? 0 : 1, rate = t < HOLD + PULL + .5 ? 1 / PULL : 2.6;
      focus = clamp(focus + Math.sign(want - focus) * Math.min(Math.abs(want - focus), dt * rate));
    }
    room.update(t, dt, cam, px);
    cam.layers.set(0); renderer.setRenderTarget(post.back); renderer.clear(); renderer.render(room.scene, cam);
    cam.layers.set(1); renderer.setRenderTarget(post.front); renderer.clear(); renderer.render(room.scene, cam);
    if (held) fade = 1 - clamp((t - BLACK) / IN); else if (t > BLACK) fade = Math.max(0, fade - dt / IN);
    post.uniforms.uFade.value = fade * fade * (3 - 2 * fade);
    post.render(t, smooth(focus));
    place();
    if (!shown && frames > 3 && (!held || t > BLACK + .2)) { shown = true; root.classList.add("live"); if (held && !card) root.classList.add("cut"); }

    // Draw less sharply on a slow machine, and more sharply on a fast one.
    if (!held && frames > 40) {
      if (raw > .0215 && raw < .12) slow++; else if (raw < .0175) fast++;       // a much slower frame comes from a hidden tab, so it is left out
      if (slow > 45) { if (scale > .5) { scale = Math.max(.5, scale * .85); resize(); locked = scale < .99; } else post.setSamples(0); slow = fast = 0; }
      else if (fast > 600 && !locked && scale < 1) { scale = Math.min(1, scale / .85); resize(); slow = fast = 0; }
      if (slow + fast > 700) slow = fast = 0;
    }
  }
  function frame(now) { if (lost) return; const raw = (now - last) / 1000; last = now; tick(held ? 0 : Math.min(.05, raw), raw); requestAnimationFrame(frame); }

  if (card) root.classList.add("card");
  requestAnimationFrame((n) => { last = n; frame(n); });
  // ?debug hands the page's parts to the console, and lets a test step the shot frame by frame.
  if (params.has("debug")) window.__room = { room, cam, post, renderer, sound, look, step(n = 1, dt = 1 / 60) { for (let i = 0; i < n; i++) tick(dt, dt); }, get scale() { return scale; }, get t() { return t; }, get focus() { return focus; } };
}

start().catch(fail);
