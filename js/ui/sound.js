// Tiny synthesized sound effects (no audio files).
(function () {
  'use strict';
  var CTD = (globalThis.CTD = globalThis.CTD || {});
  var Sound = (CTD.Sound = { on: true });
  var ac = null;
  var last = {};

  // Browsers only allow sound after the first click or key press.
  Sound.unlock = function () {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    var AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (AC) { try { ac = new AC(); } catch (err) { ac = null; } }
  };

  function tone(freq, endFreq, dur, type, vol, delay) {
    var t0 = ac.currentTime + (delay || 0);
    var osc = ac.createOscillator(), gain = ac.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t0 + dur);
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  var SOUNDS = {
    pop: function () { tone(620 + Math.random() * 240, 240, 0.07, 'triangle', 0.07); },
    gulp: function () { tone(210, 120, 0.09, 'sine', 0.06); },
    charge: function () { tone(320, 880, 0.45, 'sawtooth', 0.05); },
    fuse: function () { tone(300, 1400, 0.62, 'square', 0.035); },
    boom: function () {
      tone(180, 35, 0.5, 'sawtooth', 0.16);
      tone(90, 30, 0.6, 'square', 0.1);
      tone(700, 120, 0.25, 'triangle', 0.08);
    },
    pew: function () { tone(520, 900, 0.07, 'triangle', 0.05); tone(560, 980, 0.07, 'triangle', 0.04, 0.06); },
    snap: function () { tone(1100, 260, 0.09, 'square', 0.04); },
    lock: function () { tone(880, 0, 0.06, 'square', 0.035); },
    locked: function () { tone(1320, 0, 0.05, 'square', 0.04); tone(1320, 0, 0.05, 'square', 0.04, 0.08); tone(1760, 0, 0.09, 'square', 0.04, 0.16); },
    rail: function () {
      tone(1800, 90, 0.35, 'sawtooth', 0.11);
      tone(240, 40, 0.45, 'square', 0.09);
      tone(3200, 600, 0.12, 'triangle', 0.05);
    },
    burst: function () { tone(140, 50, 0.3, 'sawtooth', 0.1); tone(400, 90, 0.2, 'square', 0.05); },
    clean: function () { tone(660, 0, 0.08, 'sine', 0.07); tone(990, 0, 0.12, 'sine', 0.07, 0.07); },
    leak: function () { tone(130, 70, 0.4, 'sawtooth', 0.12); },
    learn: function () { tone(523, 0, 0.1, 'triangle', 0.08); tone(659, 0, 0.1, 'triangle', 0.08, 0.09); tone(784, 0, 0.18, 'triangle', 0.08, 0.18); },
    place: function () { tone(330, 520, 0.09, 'sine', 0.08); },
    buy: function () { tone(520, 780, 0.1, 'triangle', 0.08); },
    nope: function () { tone(170, 130, 0.14, 'square', 0.05); },
    wave: function () { tone(392, 0, 0.12, 'triangle', 0.08); tone(523, 0, 0.2, 'triangle', 0.08, 0.12); },
    lost: function () { tone(300, 80, 0.6, 'sawtooth', 0.1); },
    rain: function () { for (var i = 0; i < 12; i++) tone(900 + Math.random() * 900, 300, 0.08, 'triangle', 0.035, i * 0.11 + Math.random() * 0.05); },
    meow: function () { tone(620, 980, 0.11, 'triangle', 0.07); tone(980, 520, 0.24, 'triangle', 0.07, 0.1); },
    split: function () { tone(420, 640, 0.07, 'sine', 0.05); tone(640, 420, 0.07, 'sine', 0.05, 0.07); },
    dig: function () { tone(110, 70, 0.3, 'sawtooth', 0.07); tone(150, 90, 0.25, 'square', 0.04, 0.12); },
    stab: function () { tone(1500, 200, 0.16, 'sawtooth', 0.07); tone(160, 60, 0.3, 'square', 0.06, 0.05); },
    cloud: function () { tone(220, 90, 0.7, 'sine', 0.09); tone(233, 95, 0.7, 'sine', 0.07); },
    call: function () { tone(660, 0, 0.09, 'square', 0.04, 0.25); tone(880, 0, 0.09, 'square', 0.04, 0.37); tone(1100, 0, 0.14, 'square', 0.04, 0.49); },
    toss: function () { tone(500, 760, 0.08, 'sine', 0.04); },
    blink: function () { tone(2400, 700, 0.07, 'triangle', 0.05); },
    slice: function () { tone(1700, 3400, 0.05, 'sawtooth', 0.035); tone(3000, 900, 0.08, 'triangle', 0.04, 0.02); },
    slashes: function () {
      for (var i = 0; i < 5; i++) tone(2600 - i * 180, 500, 0.11, 'sawtooth', 0.05, i * 0.045);
      tone(160, 40, 0.4, 'square', 0.09, 0.05);
    },
    rip: function () {
      // the ground tearing: a long low rumble with a ragged edge on top
      tone(70, 28, 2.2, 'sawtooth', 0.16);
      tone(95, 40, 1.8, 'square', 0.08, 0.1);
      for (var i = 0; i < 10; i++) tone(500 + Math.random() * 900, 120, 0.12, 'sawtooth', 0.04, i * 0.2 + Math.random() * 0.1);
    },
    plug: function () { tone(260, 420, 0.08, 'sine', 0.08); tone(420, 620, 0.1, 'triangle', 0.06, 0.07); },
    wash: function () { tone(520, 160, 0.3, 'sine', 0.06); },
    seal: function () { [392, 523, 659, 784].forEach(function (f, i) { tone(f, 0, 0.18, 'triangle', 0.08, i * 0.1); }); },
    // the cancer cutscene (see ui/cutscene.js)
    thud: function () { tone(150, 60, 0.18, 'square', 0.07); },
    uvRay: function () { tone(500, 2600, 0.8, 'sine', 0.05); tone(505, 2630, 0.8, 'triangle', 0.03, 0.03); },
    zap: function () { tone(2400, 300, 0.22, 'sawtooth', 0.07); tone(180, 60, 0.3, 'square', 0.06, 0.03); },
    mutate: function () { tone(700, 0, 0.05, 'square', 0.045); tone(420, 0, 0.05, 'square', 0.045, 0.07); tone(260, 180, 0.2, 'square', 0.05, 0.14); },
    ominous: function () { tone(110, 82, 1.8, 'sawtooth', 0.07); tone(116.5, 87, 1.8, 'sawtooth', 0.05); tone(55, 41, 2.0, 'sine', 0.1); },
    whoosh: function () { tone(900, 120, 0.9, 'sine', 0.05); tone(1400, 200, 0.7, 'triangle', 0.025, 0.05); },
    // a CAR-T: its saws (played over and over while it attacks a tumor cell), and its power going off and on
    engage: function () { tone(92 + Math.random() * 14, 78, 0.17, 'sawtooth', 0.035); tone(1500 + Math.random() * 500, 900, 0.1, 'square', 0.012); },
    rev: function () { tone(70, 120, 0.4, 'sawtooth', 0.04); tone(110, 230, 0.35, 'sawtooth', 0.045, 0.42); tone(1200, 2200, 0.3, 'square', 0.012, 0.45); },
    powerDown: function () { tone(520, 60, 0.9, 'sawtooth', 0.06); },
    powerUp: function () { tone(110, 660, 0.45, 'sawtooth', 0.05); tone(660, 0, 0.12, 'triangle', 0.07, 0.45); tone(990, 0, 0.18, 'triangle', 0.07, 0.56); },
    win: function () { [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0, 0.22, 'triangle', 0.09, i * 0.14); }); }
  };

  // minGap (seconds) keeps very frequent sounds from piling up.
  Sound.play = function (name, minGap) {
    if (!Sound.on || !ac || !SOUNDS[name]) return;
    var now = ac.currentTime;
    if (minGap && last[name] !== undefined && now - last[name] < minGap) return;
    last[name] = now;
    try { SOUNDS[name](); } catch (err) { /* sound is optional */ }
  };
})();
