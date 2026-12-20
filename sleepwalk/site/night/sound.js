// The sound of the room, all made here in the browser. Nothing is downloaded.
// A music box plays a slow tune in three time, over the hush of a quiet room at night.
// Under it, very quietly, keys are being typed inside the shut laptop. It all starts only when you press the sound key.

const BEAT = 60 / 63, BAR = BEAT * 3;
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
// Eight bars. Each bar: the low note, then the tune as [beat, length in beats, note].
const BARS = [
  [55, [[0, 1, 74], [1, 1, 71], [2, 1, 67]]], [50, [[0, 2, 69], [2, 1, 71]]], [52, [[0, 1, 74], [1, 1, 76], [2, 1, 74]]], [55, [[0, 3, 71]]],
  [48, [[0, 1, 79], [1, 1, 76], [2, 1, 74]]], [50, [[0, 2, 71], [2, 1, 69]]], [48, [[0, 1, 67], [1, 1, 69], [2, 1, 71]]], [43, [[0, 3, 67]]],
];

export function createSound() {
  let ac = null, master, music, room, keysBus, noise, timer = null, on = false, bar = 0, nextBar = 0, nextKey = 0, seed = 11;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

  function init() {
    if (ac) return;
    ac = new (window.AudioContext || window.webkitAudioContext)();
    master = ac.createGain(); master.gain.value = .8; master.connect(ac.destination);
    // the music box, with a little of the room round it
    music = ac.createGain(); music.gain.value = 0;
    const soft = ac.createBiquadFilter(); soft.type = "lowpass"; soft.frequency.value = 5200;
    const echo = ac.createDelay(1), back = ac.createGain(), wet = ac.createGain(); echo.delayTime.value = BEAT * .75; back.gain.value = .28; wet.gain.value = .22;
    music.connect(soft); soft.connect(master); soft.connect(echo); echo.connect(back); back.connect(echo); echo.connect(wet); wet.connect(master);
    // the hush of the room: soft low noise that rises and falls like slow breath
    const len = ac.sampleRate * 3, buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0); let last = 0;
    for (let i = 0; i < len; i++) { last = (last + (Math.random() * 2 - 1) * .02) / 1.02; d[i] = last * 3.2; }
    const src = ac.createBufferSource(); src.buffer = buf; src.loop = true;
    const low = ac.createBiquadFilter(); low.type = "lowpass"; low.frequency.value = 420;
    room = ac.createGain(); room.gain.value = 0;
    const breath = ac.createOscillator(), depth = ac.createGain(); breath.frequency.value = .15; depth.gain.value = .05; breath.connect(depth); depth.connect(room.gain); breath.start();
    src.connect(low); low.connect(room); room.connect(master); src.start();
    // the typing inside the laptop: short ticks, dulled by the shut lid
    const kl = ac.sampleRate * .5, kb = ac.createBuffer(1, kl, ac.sampleRate), kd = kb.getChannelData(0); for (let i = 0; i < kl; i++) kd[i] = Math.random() * 2 - 1; noise = kb;
    keysBus = ac.createGain(); keysBus.gain.value = 0; const lid = ac.createBiquadFilter(); lid.type = "lowpass"; lid.frequency.value = 1500; keysBus.connect(lid); lid.connect(master);
  }
  function key(when) {
    const s = ac.createBufferSource(), band = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = noise; band.type = "bandpass"; band.frequency.value = 900 + rnd() * 900; band.Q.value = 1.4;
    g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(.5 + rnd() * .4, when + .002); g.gain.exponentialRampToValueAtTime(.001, when + .035);
    s.connect(band); band.connect(g); g.connect(keysBus); s.start(when, rnd() * .4, .05);
  }

  // One note of the music box: a clear tone with a bright start that dies away.
  function pluck(when, note, secs, level) {
    const f = hz(note) * (1 + (rnd() - .5) * .002), g = ac.createGain();
    g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(level, when + .004); g.gain.exponentialRampToValueAtTime(.0008, when + secs);
    for (const [mult, amt, type] of [[1, 1, "sine"], [2.003, .32, "sine"], [3.01, .1, "triangle"], [5.4, .05, "sine"]]) {
      const o = ac.createOscillator(), a = ac.createGain(); o.type = type; o.frequency.value = f * mult; a.gain.value = amt;
      if (mult > 1) { a.gain.setValueAtTime(amt, when); a.gain.exponentialRampToValueAtTime(amt * .05, when + secs * .35); }
      o.connect(a); a.connect(g); o.start(when); o.stop(when + secs + .05);
    }
    g.connect(music);
  }
  function low(when, note) {
    const o = ac.createOscillator(), g = ac.createGain(); o.type = "sine"; o.frequency.value = hz(note);
    g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(.16, when + .08); g.gain.exponentialRampToValueAtTime(.001, when + BAR * .95);
    o.connect(g); g.connect(music); o.start(when); o.stop(when + BAR);
  }
  function schedule() {
    while (nextBar < ac.currentTime + .4) {
      const [bass, tune] = BARS[bar % BARS.length];
      low(nextBar, bass);
      for (const [beat, beats, note] of tune) pluck(nextBar + beat * BEAT + rnd() * .012, note, 1.3 + beats * .7, .2);
      if (bar % 2) pluck(nextBar + BEAT * 1.5, tune[0][2] - 12, 1.6, .07);      // a quiet answer, an octave down
      bar++; nextBar += BAR;
    }
    // a run of keys, then a pause, as someone typing does
    while (nextKey < ac.currentTime + .4) { const run = 3 + Math.floor(rnd() * 9); for (let i = 0; i < run; i++) { key(nextKey); nextKey += .07 + rnd() * .09; } nextKey += .35 + rnd() * 1.5; }
  }

  return {
    get on() { return on; },
    toggle() {
      init(); on = !on;
      if (ac.state === "suspended") ac.resume();
      const now = ac.currentTime;
      music.gain.cancelScheduledValues(now); music.gain.setTargetAtTime(on ? .7 : 0, now, on ? .25 : .5); keysBus.gain.cancelScheduledValues(now); keysBus.gain.setTargetAtTime(on ? .11 : 0, now, .4);
      room.gain.cancelScheduledValues(now); room.gain.setTargetAtTime(on ? .16 : 0, now, .6);
      if (on) { nextBar = now + .15; nextKey = now + .6; timer = setInterval(schedule, 120); schedule(); } else { clearInterval(timer); timer = null; }
      return on;
    },
    // A soft tick when a key is pressed, once the sound is on.
    click() {
      if (!ac || !on) return;
      const o = ac.createOscillator(), g = ac.createGain(), now = ac.currentTime; o.type = "triangle"; o.frequency.setValueAtTime(520, now); o.frequency.exponentialRampToValueAtTime(180, now + .05);
      g.gain.setValueAtTime(.12, now); g.gain.exponentialRampToValueAtTime(.001, now + .08); o.connect(g); g.connect(master); o.start(now); o.stop(now + .1);
    },
    hush(hidden) { if (ac && on) master.gain.setTargetAtTime(hidden ? 0 : .8, ac.currentTime, .2); },
  };
}
