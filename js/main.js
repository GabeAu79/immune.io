// Ties everything together: the game loop, mouse / touch / keyboard input,
// and turning simulation events into effects, sounds and pop-ups.
(function () {
  'use strict';
  var CTD = (globalThis.CTD = globalThis.CTD || {});
  var Game = CTD.Game, Draw = CTD.Draw, Sound = CTD.Sound, Modals = CTD.Modals, Hud = CTD.Hud, T = CTD.TEXT, Cutscene = CTD.Cutscene;

  var STEP = 1 / 60;
  var STAGE_W = 1070, STAGE_H = 652;
  var canvas, ctx, backing = 1;

  var App = (CTD.App = {
    g: null,
    ui: { placing: null, selected: null, hover: { x: 0, y: 0, on: false }, paused: false, speed: 1, layout: 'desk', fieldScale: 1, touch: false, dev: false },
    time: 0
  });
  var acc = 0, lastTs = 0;
  var BOOMS = ['KA-BOOM!', 'SPLAT!', 'KABLOOEY!', 'POP!'];
  var briefed = {};
  var pendingBriefing = null;
  var resistNotes = []; // species whose antibiotic resistance just rose, for one banner
  var toldTunnel = false, toldWall = false;
  var stageCards = {}; // tumor stages whose cards have been shown this game
  var foundAt = {}; // tumor antigen -> when a presenter last picked it up (for the banner)

  // ---------------------------------------------------------------- actions

  // Developer mode: every cell unlocked, unlimited ATP, and a panel to spawn any
  // enemy. Unlocked from the menu (click the neutrophil). The password is kept as
  // a hash so it is not sitting in the source in plain sight; this is a gate for
  // curious students, not real security.
  var DEV_HASH = 3687712978;
  var DEV_ATP = 999999;
  var atpBeforeDev = null;

  function hash(text) {
    var h = 5381;
    for (var i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
    return h;
  }

  App.unlockDev = function (password) {
    if (hash(String(password || '').trim().toLowerCase()) !== DEV_HASH) return false;
    App.setDev(true);
    return true;
  };

  App.setDev = function (on) {
    var g = App.g;
    if (on === App.ui.dev) return;
    App.ui.dev = on;
    if (g) {
      g.dev = on;
      if (on) atpBeforeDev = g.atp; else if (atpBeforeDev !== null) g.atp = Math.min(g.atp, atpBeforeDev);
    }
    if (!on) atpBeforeDev = null;
    Hud.setDev(on);
  };

  App.newGame = function (mode) {
    App.g = Game.create({ mode: mode, seed: 1 + Math.floor(Math.random() * 100000), dev: App.ui.dev });
    atpBeforeDev = App.ui.dev ? App.g.atp : null;
    App.started = true;
    App.ui.placing = null;
    App.ui.selected = null;
    App.ui.paused = false;
    briefed = {};
    toldTunnel = false;
    toldWall = false;
    stageCards = {};
    foundAt = {};
    Draw.clearFx();
    Hud.reset();
    brief(1);
  };

  // tube: placing a CAR-T ('cart'): the test tube it comes out of
  App.setPlacing = function (type, tube) {
    App.ui.placing = type;
    App.ui.tube = type === 'cart' ? tube : null;
    if (type) {
      App.ui.selected = null;
      // (platelets are not a cell, and a CAR-T is not in the shop)
      if (type === 'platelet') Hud.setInfo('item', type); else if (type === 'cart') Hud.setInfo('item', 'cart'); else Hud.setInfo('tower', type);
    } else {
      Hud.setInfo('wave');
    }
    canvas.classList.toggle('placing', !!type);
  };

  App.select = function (t) {
    App.ui.selected = t;
    if (t) App.setPlacing(null);
  };

  App.startWave = function () {
    if (!App.g || Modals.isOpen() || Cutscene.active()) return;
    if (Game.startWave(App.g)) {
      App.ui.paused = false;
      Sound.play('wave');
    }
  };

  // Developer mode: end the wave in progress (no rewards for what was left), or, between
  // waves, jump past the next one. Either way the next wave's briefing cards are shown.
  App.skipWave = function () {
    var g = App.g;
    if (!g || g.over) return;
    if (g.sham) { Game.devHold(g, false); return; } // (only held "in a wave": that is all there is to end)
    if (g.hold) Game.devHold(g, false);
    if (g.inWave) {
      g.queue = [];
      g.enemies.forEach(function (e) { e.dead = true; });
      CTD.Injury.forceSeal(g, true);
    } else {
      g.wave++;
      brief(g.wave + 1);
    }
  };

  // Class mode: show the cards that introduce what the next wave brings.
  function brief(wave) {
    var g = App.g;
    if (g.mode !== 'class' || briefed[wave] || !T.briefings[wave]) return;
    briefed[wave] = true;
    Modals.briefing(T.briefings[wave]);
  }

  // ---------------------------------------------------------------- events

  // How a flash-stepping eosinophil's afterimages look: like the cell itself.
  function ghostLook(t) {
    return t && Draw.looks ? CTD.Towers.look(t) : null;
  }

  function handle(ev) {
    var g = App.g, A = ev.antigen ? CTD.ANTIGENS[ev.antigen] : null;
    switch (ev.type) {
      case 'pop':
        if (ev.chunk) Draw.banner(T.ui.chunkDead, '#b8f29a');
        if (ev.huge) {
          Draw.fx({ kind: 'pop', x: ev.x, y: ev.y, color: A.color, n: 26, spread: 60, size: 6, life: 0.9, max: 0.9 });
          Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 10, r1: 70, color: A.color, lw: 6, life: 0.6, max: 0.6 });
          Draw.banner(T.ui.wormDead, '#b8f29a');
        } else if (ev.big) Draw.fx({ kind: 'pop', x: ev.x, y: ev.y, color: A.color, n: 10, spread: 22, size: 4, life: 0.45, max: 0.45 });
        else Draw.fx({ kind: 'pop', x: ev.x, y: ev.y, color: A.color, life: 0.3, max: 0.3 });
        if (ev.toxo) {
          Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 8, r1: 46, color: '#ffe08a', lw: 5, life: 0.5, max: 0.5 });
          Draw.floatText(ev.x, ev.y - 16, '+' + ev.reward + ' ATP', '#ffe08a', 18);
          Draw.banner(T.ui.toxoCaught + ' +' + ev.reward + ' ATP', '#ffe08a');
          Sound.play('meow');
          break;
        }
        if (ev.reward > 1) Draw.floatText(ev.x, ev.y - 8, '+' + ev.reward, '#ffe08a', 11);
        Sound.play('pop', 0.04);
        break;
      case 'wallInfect':
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 22, r1: 6, color: A.color, lw: 3, life: 0.35, max: 0.35 });
        Draw.floatText(ev.x, ev.y - 16, T.ui.wallInfect, '#ffd166', 13);
        if (!toldWall) { toldWall = true; Draw.banner(T.ui.wallFirst, '#ffd166'); }
        Sound.play('lock', 0.2);
        break;
      case 'wallLyse':
        Draw.shake(5);
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 10, r1: 52, color: '#ff5a3c', lw: 6, life: 0.5, max: 0.5 });
        Draw.fx({ kind: 'pop', x: ev.x, y: ev.y, color: A.color, n: 14, spread: 34, size: 3.6, life: 0.6, max: 0.6 });
        Draw.floatText(ev.x, ev.y - 20, T.ui.wallLyse, '#ff8a6b', 17);
        Draw.banner(T.ui.wallLyseBanner.replace('{n}', ev.count), '#ff9f8a');
        Sound.play('burst', 0.08);
        break;
      case 'wallRegrow':
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 4, r1: 16, color: '#b8f29a', lw: 2.5, life: 0.4, max: 0.4 });
        Draw.floatText(ev.x, ev.y - 12, T.ui.wallRegrow, '#b8f29a', 11);
        break;
      case 'toxo':
        Draw.banner(T.ui.toxo, '#ffd9a0');
        Sound.play('meow');
        try { localStorage.setItem('ctd.seen.toxo', '1'); } catch (err) { /* private browsing: it just stays secret */ }
        break;
      case 'toxoSettle':
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 20, r1: 6, color: '#f2a65a', lw: 3, life: 0.4, max: 0.4 });
        Draw.floatText(ev.x, ev.y - 16, T.ui.toxoPurr, '#ffd9a0', 13);
        Draw.banner(T.ui.toxoSettle, '#ffd9a0');
        Sound.play('meow');
        break;
      case 'burst':
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: ev.r, r1: ev.r * 2.6, color: '#ff5a3c', lw: 6, life: 0.45, max: 0.45 });
        Draw.fx({ kind: 'pop', x: ev.x, y: ev.y, color: '#f4c3a6', life: 0.5, max: 0.5 });
        Draw.floatText(ev.x, ev.y - ev.r, T.ui.burst, '#ff8a6b', 17);
        Sound.play('burst', 0.08);
        break;
      case 'clean':
        Draw.fx({ kind: 'blebs', x: ev.x, y: ev.y, r: ev.r, life: 0.7, max: 0.7 });
        Draw.floatText(ev.x, ev.y - ev.r, T.ui.clean + ' +' + ev.reward, '#b8f29a', 14);
        Sound.play('clean', 0.08);
        break;
      case 'gulp':
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 4, r1: 13, color: '#fff', lw: 2.5, life: 0.18, max: 0.18 });
        Sound.play('gulp', 0.07);
        break;
      case 'charge':
        Draw.floatText(ev.x, ev.y - 24, '!', '#ff5b4d', 26);
        Sound.play('charge', 0.1);
        break;
      case 'fuse':
        Sound.play('fuse', 0.1);
        break;
      case 'confused':
        Draw.floatText(ev.x, ev.y - 22, '?', '#dfe6f2', 22);
        break;
      case 'refund':
        Draw.floatText(ev.x, ev.y - 10, '+' + ev.amount + ' ATP', '#ffe08a', 13);
        break;
      case 'granules':
        Sound.play('pew', 0.06);
        break;
      case 'latch':
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 2, r1: 9, color: '#fff', lw: 2, life: 0.15, max: 0.15 });
        break;
      case 'granulePop':
        Draw.fx({ kind: 'flash', x: ev.x, y: ev.y, r: 11, life: 0.14, max: 0.14 });
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 4, r1: 19, color: '#ff7b6e', lw: 3.5, life: 0.28, max: 0.28 });
        Draw.fx({ kind: 'pop', x: ev.x, y: ev.y, color: '#8f2018', n: 7, spread: 15, size: 2.8, life: 0.35, max: 0.35 });
        Sound.play('snap', 0.05);
        break;
      case 'mhcMatch':
        Draw.floatText(ev.x, ev.y - 8, ev.bacteria ? T.ui.antigenMatch : T.ui.mhcMatch, A.color, 12);
        Sound.play('lock', 0.1);
        break;
      case 'noMatch':
        Draw.floatText(ev.x, ev.y - 8, T.ui.noMatch, '#dfe6f2', 11);
        break;
      case 'locked':
        Draw.floatText(ev.x, ev.y - 8, T.ui.locked, '#ff6b5e', 13);
        Sound.play('locked', 0.1);
        break;
      case 'rail':
        Draw.fx({ kind: 'rail', x: ev.x, y: ev.y, tx: ev.tx, ty: ev.ty, r: ev.r, life: 0.7, max: 0.7 });
        Draw.fx({ kind: 'flash', x: ev.x, y: ev.y, r: 13, color: '#9db6ff', alpha: 0.6, life: 0.14, max: 0.14 });
        Draw.fx({ kind: 'flash', x: ev.tx, y: ev.ty, r: ev.r * 1.2, color: '#9db6ff', alpha: 0.6, life: 0.2, max: 0.2 });
        Draw.fx({ kind: 'ring', x: ev.tx, y: ev.ty, r0: 6, r1: ev.r * 2.2, color: '#7f9cf5', lw: 4, life: 0.4, max: 0.4 });
        Sound.play('rail', 0.08);
        break;
      case 'antibody':
        Draw.fx({ kind: 'antibody', x: ev.x, y: ev.y, tx: ev.tx, ty: ev.ty, life: 0.12, max: 0.12 });
        break;
      case 'net':
        // the neutrophil's one big moment (a squad's nets land one after another: go easy)
        Draw.shake(ev.squad ? 3 : 7);
        Draw.fx({ kind: 'net', x: ev.x, y: ev.y, r: ev.r, life: ev.time, max: ev.time });
        Draw.fx({ kind: 'flash', x: ev.x, y: ev.y, r: ev.r, life: 0.22, max: 0.22 });
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 8, r1: ev.r * 1.15, color: '#ffffff', lw: 7, life: 0.35, max: 0.35 });
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 4, r1: ev.r * 1.6, color: '#ff8a6b', lw: 4, life: 0.55, max: 0.55 });
        Draw.fx({ kind: 'strands', x: ev.x, y: ev.y, r: ev.r, life: 0.7, max: 0.7 });
        Draw.fx({ kind: 'pop', x: ev.x, y: ev.y, color: Draw.COLORS.neutrophil, n: 14, spread: ev.r * 1.1, size: 4.5, life: 0.7, max: 0.7 });
        Draw.fx({ kind: 'pop', x: ev.x + 1, y: ev.y, color: '#7b5bb5', n: 9, spread: ev.r * 0.8, size: 3.5, life: 0.6, max: 0.6 });
        Draw.fx({ kind: 'ghost', x: ev.x, y: ev.y, life: 2.2, max: 2.2 });
        if (!ev.squad) Draw.floatText(ev.x, ev.y - 26, BOOMS[Math.floor(Math.random() * BOOMS.length)], '#fff27a', 24);
        Sound.play('boom', 0.05);
        break;
      case 'shed':
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 6, r1: 16, color: '#fff', lw: 2, life: 0.25, max: 0.25 });
        break;
      case 'degranulate':
        // the mast cell empties its granules
        Draw.shake(5);
        Draw.fx({ kind: 'flash', x: ev.x, y: ev.y, r: ev.r, color: '#e9c8ff', alpha: 0.7, life: 0.22, max: 0.22 });
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 8, r1: ev.r * 1.1, color: '#ffffff', lw: 6, life: 0.35, max: 0.35 });
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 4, r1: ev.r * 1.5, color: '#b06cff', lw: 4, life: 0.55, max: 0.55 });
        Draw.fx({ kind: 'pop', x: ev.x, y: ev.y, color: '#6b3fa0', n: 22, spread: ev.r * 1.05, size: 3.6, life: 0.75, max: 0.75 });
        Draw.fx({ kind: 'pop', x: ev.x + 1, y: ev.y, color: Draw.COLORS.mast, n: 10, spread: ev.r * 0.7, size: 4.5, life: 0.6, max: 0.6 });
        Draw.floatText(ev.x, ev.y - 26, T.ui.squadCall, '#e9c8ff', 15);
        Sound.play('boom', 0.05);
        Sound.play('call', 0.2);
        break;
      case 'squadArrive':
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 4, r1: 20, color: '#ffffff', lw: 3, life: 0.25, max: 0.25 });
        Sound.play('charge', 0.1);
        break;
      case 'marked':
        Draw.floatText(ev.x, ev.y - 16, T.ui.marked, '#ffb020', 16);
        Sound.play('lock', 0.1);
        break;
      case 'toss':
        Sound.play('toss', 0.08);
        break;
      case 'granuleHit':
        Draw.fx({ kind: 'flash', x: ev.x, y: ev.y, r: 9, color: '#ffb199', alpha: 0.7, life: 0.12, max: 0.12 });
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 3, r1: 15, color: '#e2553d', lw: 3, life: 0.25, max: 0.25 });
        Draw.fx({ kind: 'pop', x: ev.x, y: ev.y, color: '#e2553d', n: 6, spread: 12, size: 2.4, life: 0.3, max: 0.3 });
        Sound.play('snap', 0.05);
        break;
      case 'strikeArm':
        Draw.floatText(ev.x, ev.y - 34, T.ui.strikeArm, '#ffb020', 13);
        Sound.play('lock', 0.1);
        break;
      case 'strikeGo': // it vanishes from its post
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 16, r1: 3, color: '#ffffff', lw: 3, life: 0.16, max: 0.16 });
        Draw.fx({ kind: 'after', x: ev.x, y: ev.y, look: ghostLook(ev.tower), life: 0.36, max: 0.36 });
        Sound.play('blink');
        break;
      case 'strikeCut': // one blink of the flurry: gone from (fx, fy), a cut at (cx, cy)
        if (ev.fx !== ev.tower.x || ev.fy !== ev.tower.y) Draw.fx({ kind: 'after', x: ev.fx, y: ev.fy, look: ghostLook(ev.tower), life: 0.3, max: 0.3 });
        Draw.fx({ kind: 'streak', x: ev.fx, y: ev.fy, x1: ev.x, y1: ev.y, life: 0.14, max: 0.14 });
        // a hairline where it cut, which waits there until the cuts open
        Draw.fx({ kind: 'slash', x: ev.cx, y: ev.cy, ang: ev.ang + Math.PI / 2 + (ev.k % 2 ? -0.5 : 0.5), len: ev.r * 1.5, thin: true, life: ev.wait, max: ev.wait });
        Sound.play('slice');
        break;
      case 'strikeBack': // home again
        Draw.fx({ kind: 'after', x: ev.fx, y: ev.fy, look: ghostLook(ev.tower), life: 0.36, max: 0.36 });
        Draw.fx({ kind: 'streak', x: ev.fx, y: ev.fy, x1: ev.x, y1: ev.y, life: 0.16, max: 0.16 });
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 4, r1: 20, color: '#ffffff', lw: 3, life: 0.2, max: 0.2 });
        Sound.play('blink');
        break;
      case 'strikeHit': // every cut opens, one after another along the parasite
        Draw.shake(8);
        ev.cuts.forEach(function (c, i) {
          var wait = i * 0.045, ang = c.ang + Math.PI / 2 + (i % 2 ? -0.5 : 0.5);
          Draw.fx({ kind: 'slash', x: c.x, y: c.y, ang: ang, len: ev.r * 2.3, delay: wait, life: 0.42, max: 0.42 });
          Draw.fx({ kind: 'pop', x: c.x + i, y: c.y, color: i % 2 ? '#ffb020' : '#e2553d', n: 7, spread: ev.r * 1.1, size: 3.2, delay: wait, life: 0.5, max: 0.5 });
        });
        // a finishing cross on its head, no wider than the parasite: nothing else is hit
        var fin = ev.cuts.length * 0.045;
        Draw.fx({ kind: 'slash', x: ev.x, y: ev.y, ang: 0.8, len: ev.r * 1.5, delay: fin, life: 0.5, max: 0.5 });
        Draw.fx({ kind: 'slash', x: ev.x, y: ev.y, ang: -0.8, len: ev.r * 1.5, delay: fin + 0.05, life: 0.5, max: 0.5 });
        Draw.fx({ kind: 'pop', x: ev.x, y: ev.y, color: '#e2553d', n: 10, spread: ev.r * 1.2, size: 3.6, delay: fin + 0.05, life: 0.55, max: 0.55 });
        Draw.floatText(ev.x, ev.y - 34, T.ui.strikeHit, '#fff27a', 22);
        Sound.play('slashes', 0.05);
        break;
      case 'leak':
        Draw.fever();
        Draw.floatText(CTD.W - 70, 470 - Math.random() * 30, T.ui.fever + ' -' + ev.amount, '#ff6b5e', 17);
        Sound.play('leak', 0.15);
        break;
      case 'presenting':
        Draw.floatText(ev.x, ev.y - 24, 'Antigen ready!', A.color, 13);
        break;
      case 'relayed':
        Draw.floatText(ev.x, ev.y - 24, T.ui.relayed, A.color, 13);
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 10, r1: 34, color: A.color, lw: 3, life: 0.45, max: 0.45 });
        break;
      case 'helperActive':
        Draw.floatText(ev.x, ev.y - 24, 'Helper T activated!', A.color, 14);
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 12, r1: 60, color: A.color, lw: 4, life: 0.6, max: 0.6 });
        Sound.play('learn', 0.2);
        break;
      case 'evolve':
        var fc = Draw.COLORS[ev.tower.type];
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: ev.tower.r, r1: ev.tower.r + (ev.stage === 3 ? 44 : 28), color: '#fff6c9', lw: ev.stage === 3 ? 6 : 4, life: 0.55, max: 0.55 });
        Draw.fx({ kind: 'pop', x: ev.x, y: ev.y, color: fc, n: ev.stage === 3 ? 18 : 10, spread: ev.stage === 3 ? 46 : 30, size: 4.5, life: 0.7, max: 0.7 });
        Sound.play('learn');
        break;
      case 'learned':
        Draw.floatText(ev.x, ev.y - 24, 'Trained: ' + A.name, A.color, 13);
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 10, r1: 40, color: A.color, lw: 3, life: 0.5, max: 0.5 });
        // the trained cell glows once, in the antigen's colour...
        Draw.fx({ kind: 'flash', x: ev.x, y: ev.y, r: (ev.r || 15) * 2.1, color: A.color, alpha: 0.6, life: 0.9, max: 0.9 });
        // ...and a spell runs to it, under the cells, from each helper T-cell that taught it
        (ev.helpers || []).forEach(function (h) {
          Draw.fx({ kind: 'spell', x: h.x, y: h.y, tx: ev.x, ty: ev.y, color: A.color, life: 1.1, max: 1.1 });
        });
        Sound.play('learn', 0.2);
        break;
      case 'helperLost':
        Draw.banner(T.ui.helperLost, '#ff9fc0');
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 10, r1: 70, color: '#e0457b', lw: 6, life: 0.7, max: 0.7 });
        Sound.play('lost');
        break;
      case 'abx':
        Draw.banner(T.ui.abx, '#9fe8dc');
        if (!ev.bacteria) Draw.banner(T.ui.abxNoBacteria, '#ffd166');
        Sound.play('rain');
        break;
      case 'resist':
        resistNotes.push(A.name + ' ' + Math.round(ev.value * 100) + '%');
        break;
      case 'divide':
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 6, r1: 20, color: '#fff', lw: 2.5, life: 0.3, max: 0.3 });
        Draw.floatText(ev.x, ev.y - 14, T.ui.divide, '#fff3c4', 12);
        Sound.play('split', 0.12);
        break;
      case 'tunnelStart':
        // a Strep has turned on the wall: straight through a gap, or attacking the cell in its way
        Draw.floatText(ev.x, ev.y - 26, ev.through ? T.ui.tunnelThrough : T.ui.tunnelBreach, '#9fd8ff', 14);
        if (!toldTunnel) { toldTunnel = true; Draw.banner(ev.through ? T.ui.tunnel : T.ui.tunnelWall, '#9fd8ff'); }
        Sound.play('dig', 0.3);
        break;
      case 'wallBreach': // the wall cell is dead: now it digs
        Draw.fx({ kind: 'pop', x: ev.x, y: ev.y, color: '#f7b9aa', n: 9, spread: 20, size: 3.2, life: 0.5, max: 0.5 });
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 5, r1: 24, color: '#ff5a3c', lw: 3.5, life: 0.35, max: 0.35 });
        Draw.floatText(ev.x, ev.y - 26, T.ui.tunnelStart, '#9fd8ff', 14);
        Sound.play('burst', 0.2);
        break;
      case 'wallSaved':
        Draw.floatText(ev.x, ev.y - 20, T.ui.wallSaved, '#b8f29a', 13);
        break;
      case 'tunnelOpen':
        Draw.floatText(ev.x, ev.y - 26, T.ui.tunnelOpen, '#ff8a6b', 14);
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 8, r1: 34, color: '#ff8a6b', lw: 4, life: 0.4, max: 0.4 });
        Sound.play('burst', 0.2);
        break;
      case 'tunnelCollapse':
        Draw.floatText(ev.x, ev.y - 20, T.ui.tunnelCollapse, '#b8f29a', 13);
        break;
      case 'tunnelHealed':
        Draw.floatText(ev.x, ev.y - 12, T.ui.tunnelHealed, '#b8f29a', 13);
        break;
      case 'stab':
        Draw.floatText(ev.x, ev.y - 30, T.ui.stab, '#d9b3ff', 15);
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 6, r1: 30, color: '#b06cff', lw: 4, life: 0.35, max: 0.35 });
        Sound.play('stab', 0.2);
        break;
      case 'cloud':
        Draw.floatText(ev.x, ev.y - 34, T.ui.cloud, '#d9b3ff', 15);
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 20, r1: ev.r, color: '#7a52c4', lw: 5, life: 0.5, max: 0.5 });
        Sound.play('cloud', 0.3);
        break;
      case 'cellLost':
        Draw.banner(T.towers[ev.tower].name + (ev.by === 'needle' ? T.ui.lostNeedle : ev.by === 'tam' ? T.ui.lostTam : T.ui.lostToxin), '#ff9f8a');
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 8, r1: 50, color: '#e2574c', lw: 5, life: 0.6, max: 0.6 });
        Draw.fx({ kind: 'pop', x: ev.x, y: ev.y, color: Draw.COLORS[ev.tower], n: 10, spread: 26, size: 4, life: 0.6, max: 0.6 });
        Sound.play('lost', 0.3);
        break;
      case 'cut': {
        // the cutscene: the ground shakes (Draw does that for as long as it is opening)
        // and bits of tissue fly up all along the tear, from the middle outward
        if (ev.first) {
          Draw.banner(ev.of > 1 ? T.ui.cutTwo : T.ui.cut, '#ff8a6b');
          Draw.shake(12);
          Sound.play('rip');
        }
        var sp = ev.cut.spine, mid = (sp.length - 1) / 2;
        sp.forEach(function (p, i) {
          if (i % 2) return;
          var wait = (Math.abs(i - mid) / mid) * CTD.RULES.cutOpenTime * 0.6;
          Draw.fx({ kind: 'pop', x: p.x, y: p.y, color: i % 4 ? '#f7b9aa' : '#c2343f', n: 6, spread: 26, size: 3.6, delay: wait, life: 0.6, max: 0.6 });
        });
        App.select(null);
        break;
      }
      case 'cutOpen':
        Draw.shake(9);
        if (ev.cut === g.cuts[0]) Draw.banner(g.cuts.length > 1 ? T.ui.cutOpenTwo : T.ui.cutOpen, '#ff8a6b');
        ev.cut.segs.forEach(function (s) {
          Draw.fx({ kind: 'ring', x: s.fx, y: s.fy, r0: 6, r1: 30, color: '#ff5a3c', lw: 4, life: 0.45, max: 0.45 });
        });
        Sound.play('burst');
        break;
      case 'shove':
        Draw.floatText(ev.x, ev.y - 22, T.ui.shove, '#ffd9a0', 12);
        break;
      case 'plug':
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 26, r1: 8, color: '#fff3c4', lw: 4, life: 0.3, max: 0.3 });
        Draw.fx({ kind: 'pop', x: ev.x, y: ev.y, color: '#f3e3a1', n: 10, spread: 24, size: 3.4, life: 0.45, max: 0.45 });
        Draw.floatText(ev.x, ev.y - 20, T.ui.plug, '#fff3c4', 14);
        Sound.play('plug');
        break;
      case 'plugFall':
        Draw.fx({ kind: 'pop', x: ev.x, y: ev.y, color: '#f3e3a1', n: 8, spread: 30, size: 3, life: 0.6, max: 0.6 });
        Draw.floatText(ev.x, ev.y - 20, T.ui.plugFall, '#ff9f8a', 14);
        Sound.play('wash', 0.2);
        break;
      case 'cutSealed':
        Draw.banner(ev.left > 0 ? T.ui.cutSealedOne : T.ui.cutSealed, '#b8f29a');
        ev.cut.segs.forEach(function (s, i) {
          Draw.fx({ kind: 'ring', x: s.jx, y: s.jy, r0: 6, r1: 44, color: '#b8f29a', lw: 4, delay: i * 0.08, life: 0.5, max: 0.5 });
        });
        Draw.floatText(ev.x, ev.y - 30, T.ui.cutSealedFloat, '#b8f29a', 22);
        Sound.play('seal');
        break;
      // ---- cancer
      case 'cancer': {
        App.select(null);
        App.setPlacing(null);
        var arrive = function () {
          Draw.banner(T.ui.cancer, '#f0a6d0');
          if (ev.forgot) Draw.banner(T.ui.cancerNew, '#ffd9d9');
          Draw.shake(6);
          Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 90, r1: 14, color: '#d267a0', lw: 5, life: 0.9, max: 0.9 });
          Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 60, r1: 14, color: '#ffffff', lw: 3, delay: 0.25, life: 0.8, max: 0.8 });
          Sound.play('lost');
        };
        // the first time: the cutscene, then (in Class mode) the cards that explain it
        if (ev.first) {
          Cutscene.play('uv', { x: ev.x, y: ev.y, ang: ev.ang, done: function () {
            arrive();
            if (g.mode === 'class') Modals.briefing(T.briefings.cancer);
          } });
        } else {
          arrive();
        }
        break;
      }
      case 'tumorDivide':
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 5, r1: 18, color: '#f0a6d0', lw: 2.5, life: 0.35, max: 0.35 });
        Sound.play('split', 0.3);
        break;
      case 'tumorStage':
        if (ev.stage > ev.was) {
          Draw.banner(T.ui.tumorStage[ev.stage - 1], '#f0a6d0');
          Draw.shake(ev.stage === 4 ? 10 : 6);
          Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 20, r1: 60 + CTD.RULES.tumorField[ev.stage - 1], color: '#a04bd0', lw: 6, life: 0.9, max: 0.9 });
          Draw.floatText(ev.x, ev.y - 40, T.ui.tumorStageFloat.replace('{n}', ev.stage), '#f0a6d0', 20);
          Sound.play(ev.stage === 4 ? 'ominous' : 'cloud');
          if (g.mode === 'class' && !stageCards[ev.stage] && T.briefings['tumor' + ev.stage]) {
            stageCards[ev.stage] = true;
            Modals.briefing(T.briefings['tumor' + ev.stage]);
          }
        } else {
          Draw.banner(T.ui.tumorShrunk.replace('{n}', ev.stage), '#b8f29a');
        }
        break;
      case 'tumorFound':
        Draw.floatText(ev.x, ev.y - 26, ev.carnage ? T.ui.tumorFoundCarnage : T.ui.tumorFound, A.color, 15);
        // (one banner for each antigen, not one for each presenter that picks it up)
        if (!(App.time - (foundAt[ev.antigen] || -99) < 12)) Draw.banner(T.ui.tumorFoundBanner.replace('{a}', A.name.toLowerCase()), A.color);
        foundAt[ev.antigen] = App.time;
        Draw.fx({ kind: 'spell', x: ev.cx, y: ev.cy, tx: ev.x, ty: ev.y, color: A.color, life: 1.1, max: 1.1 });
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 10, r1: 46, color: A.color, lw: 4, life: 0.6, max: 0.6 });
        Draw.fx({ kind: 'flash', x: ev.x, y: ev.y, r: 34, color: A.color, alpha: 0.6, life: 0.9, max: 0.9 });
        Sound.play('learn');
        break;
      case 'noMhc':
        Draw.floatText(ev.x, ev.y - 8, T.ui.noMhc, '#dfe6f2', 11);
        break;
      case 'tumorPop':
        Draw.fx({ kind: 'blebs', x: ev.x, y: ev.y, r: 12, life: 0.7, max: 0.7 });
        Draw.fx({ kind: 'pop', x: ev.x, y: ev.y, color: ev.by === 'cart' ? '#c2343f' : A.color, n: ev.by === 'cart' ? 12 : 7, spread: ev.by === 'cart' ? 30 : 18, size: 3.4, life: 0.5, max: 0.5 });
        Draw.floatText(ev.x, ev.y - 12, '+' + ev.reward, '#ffe08a', 11);
        Sound.play(ev.by === 'cart' ? 'burst' : 'clean', 0.08);
        break;
      case 'tamRecruit':
        Draw.floatText(ev.x, ev.y - 26, T.ui.tamRecruit, '#c9a2ff', 15);
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 34, r1: 8, color: '#8a4bd0', lw: 4, life: 0.5, max: 0.5 });
        if (ev.first) Draw.banner(T.ui.tamFirst, '#c9a2ff');
        Sound.play('stab', 0.3);
        break;
      case 'tamFree':
        Draw.floatText(ev.x, ev.y - 26, T.ui.tamFree, '#b8f29a', 14);
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 8, r1: 34, color: '#ffb347', lw: 3, life: 0.4, max: 0.4 });
        break;
      case 'engulfed':
        Draw.floatText(ev.x, ev.y - 26, T.ui.engulfed, '#c9a2ff', 14);
        break;
      case 'chunk':
        Draw.shake(5);
        Draw.fx({ kind: 'streak', x: ev.x, y: ev.y, x1: ev.tx, y1: ev.ty, life: 0.3, max: 0.3 });
        Draw.fx({ kind: 'ring', x: ev.tx, y: ev.ty, r0: 8, r1: 40, color: '#d267a0', lw: 5, life: 0.5, max: 0.5 });
        Draw.floatText(ev.tx, ev.ty - 30, T.ui.chunk, '#f0a6d0', 16);
        Sound.play('burst', 0.3);
        break;
      case 'metLand':
        Draw.fever();
        Draw.shake(10);
        Draw.floatText(CTD.W - 90, 440, T.ui.metLand + ev.amount, '#f0a6d0', 20);
        Draw.banner(T.ui.metLandBanner.replace('{n}', CTD.RULES.metDot), '#f0a6d0');
        Sound.play('leak');
        break;
      case 'metDot':
        Draw.fever();
        Draw.banner(T.ui.metDot.replace('{n}', ev.amount), '#f0a6d0');
        Sound.play('leak', 0.15);
        break;
      case 'chemo':
        Draw.banner(T.ui.chemo.replace('{n}', ev.health), '#c8f29a');
        Draw.fx({ kind: 'chemo', x: CTD.W / 2, y: CTD.H / 2, life: 1.6, max: 1.6 });
        Sound.play('rain');
        break;
      case 'tumorCured':
        Draw.banner(T.ui.tumorCured + ' +' + ev.reward + ' ATP', '#b8f29a');
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 10, r1: 120, color: '#b8f29a', lw: 6, life: 0.9, max: 0.9 });
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 10, r1: 80, color: '#ffffff', lw: 4, delay: 0.15, life: 0.8, max: 0.8 });
        Draw.floatText(ev.x, ev.y - 30, '+' + ev.reward + ' ATP', '#ffe08a', 20);
        Sound.play('win');
        break;
      case 'tamBite':
        Draw.fx({ kind: 'pop', x: ev.x, y: ev.y, color: '#7d2bb5', n: 4, spread: 12, size: 2.6, life: 0.3, max: 0.3 });
        Sound.play('gulp', 0.12);
        break;
      case 'tumorCut':
        ev.cells.forEach(function (c) {
          Draw.fx({ kind: 'pop', x: c.x, y: c.y, color: '#c2343f', n: 9, spread: 24, size: 3.2, life: 0.5, max: 0.5 });
        });
        Draw.floatText(ev.x, ev.y - 30, T.ui.tumorCut, '#ffd9d9', 17);
        Draw.banner(ev.all ? T.ui.tumorCutAll : ev.count === 1 ? T.ui.tumorCutOne : T.ui.tumorCutBanner.replace('{n}', ev.count), '#ffd9d9');
        break;
      case 'carStart':
        Draw.floatText(ev.x, ev.y - 24, T.ui.carStart, '#ffb347', 15);
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 30, r1: 4, color: '#ffb347', lw: 4, life: 0.45, max: 0.45 });
        Draw.banner(T.ui.carStartBanner.replace('{n}', ev.tube.rounds), '#ffb347');
        Sound.play('blink');
        break;
      case 'carReady':
        Draw.banner(T.ui.carReady, '#ffb347');
        Sound.play('learn');
        break;
      case 'carPlaced':
        Draw.shake(6);
        Draw.floatText(ev.x, ev.y - 34, T.ui.carPlaced, '#ffb347', 18);
        Draw.fx({ kind: 'atfield', x: ev.x, y: ev.y, r: ev.tower.s.field, life: 0.8, max: 0.8 });
        Sound.play('powerUp');
        break;
      case 'carWind':
        Sound.play('rev', 0.3);
        break;
      case 'carArmed':
        Draw.shake(4);
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 10, r1: 46, color: '#ffb347', lw: 4, life: 0.35, max: 0.35 });
        break;
      case 'carSpot':
        Draw.floatText(ev.x, ev.y - 34, T.ui.carSpot, '#7fd0ff', 14);
        Sound.play('locked', 0.2);
        break;
      case 'carExhausted':
        Draw.floatText(ev.x, ev.y - 34, T.ui.carExhausted, '#c9a2ff', 15);
        Draw.banner(T.ui.carExhaustedBanner, '#c9a2ff');
        Sound.play('powerDown', 0.3);
        break;
      case 'carRestart':
        Draw.floatText(ev.x, ev.y - 34, T.ui.carRestart, '#ffb347', 16);
        Draw.fx({ kind: 'ring', x: ev.x, y: ev.y, r0: 6, r1: 50, color: '#ffb347', lw: 4, life: 0.5, max: 0.5 });
        Sound.play('powerUp');
        break;
      case 'waveEnd':
        Draw.banner(T.ui.waveClear + ' +' + ev.bonus + ' ATP', '#b8f29a');
        if (ev.hivMutated) Draw.banner(T.ui.hivMutated, '#ff9fc0');
        pendingBriefing = ev.wave + 1;
        break;
      case 'win':
        Sound.play('win');
        Modals.report(g, true);
        break;
      case 'gameover':
        Sound.play('lost');
        Modals.report(g, false);
        break;
    }
  }

  // ---------------------------------------------------------------- loop

  // If frames keep arriving late in the middle of a wave, draw the playfield a step
  // less sharply (never below one canvas pixel for each playfield unit). A slow frame
  // is one that took over 26 ms; a pause of a quarter of a second or more is the tab
  // being hidden, not the game being slow.
  var lowRes = 0, slow = 0, calm = 0;
  function watchSpeed(ms, busy) {
    if (!busy || ms >= 250) return;
    if (ms > 26) slow++; else if (slow > 0) slow -= 0.5;
    if (calm > 0) { calm--; slow = 0; }
    if (slow >= 45 && backing > 1) {
      lowRes += 0.5;
      slow = 0;
      calm = 120; // let it settle before judging again
      fit();
    }
  }

  function frame(ts) {
    var dt = Math.min(0.1, (ts - lastTs) / 1000 || 0);
    var held = Modals.isOpen() || Cutscene.active(); // a pop-up or a cutscene: the game waits
    watchSpeed(ts - lastTs, App.g && App.g.inWave && !App.ui.paused && !held);
    lastTs = ts;
    var g = App.g, ui = App.ui;
    App.time += dt;
    if (ui.dev && g) g.atp = DEV_ATP; // unlimited ATP

    if (g && !ui.paused && !held) {
      acc += dt * ui.speed;
      var guard = 0;
      while (acc >= STEP && guard++ < 12) {
        Game.step(g, STEP);
        acc -= STEP;
        for (var i = 0; i < g.events.length; i++) handle(g.events[i]);
        g.events.length = 0;
        if (resistNotes.length) {
          Draw.banner(T.ui.resistUp + resistNotes.join(', '), '#ffd166');
          resistNotes.length = 0;
        }
        if (Modals.isOpen() || Cutscene.active()) { acc = 0; break; }
      }
      if (guard >= 12) acc = 0;
      if (pendingBriefing && !Modals.isOpen() && !Cutscene.active()) {
        brief(pendingBriefing);
        pendingBriefing = null;
      }
    }
    if (ui.selected && ui.selected.dead) ui.selected = null;
    if (ui.placing === 'platelet' && !(g && CTD.Injury.anyOpen(g))) App.setPlacing(null); // nothing left to plug
    if (ui.placing === 'cart' && !(g && ui.tube && g.lab.indexOf(ui.tube) >= 0)) App.setPlacing(null); // its tube is gone
    if (g && !held && !ui.paused && g.inWave && g.towers.some(function (t) { return t.engaged; })) Sound.play('engage', 0.16);

    ctx.setTransform(backing, 0, 0, backing, 0, 0);
    Draw.render(ctx, g, ui, Modals.isOpen() || Cutscene.active() || ui.paused ? 0 : dt, App.time);
    if (ui.paused && g && !Modals.isOpen()) {
      ctx.fillStyle = 'rgba(59, 35, 20, 0.35)';
      ctx.fillRect(0, 0, CTD.W, CTD.H);
      ctx.font = Draw.font(40);
      ctx.textAlign = 'center';
      ctx.lineWidth = 8;
      ctx.strokeStyle = '#3b2314';
      ctx.lineJoin = 'round';
      ctx.strokeText('Paused', CTD.W / 2, CTD.H / 2);
      ctx.fillStyle = '#fff';
      ctx.fillText('Paused', CTD.W / 2, CTD.H / 2);
    }
    if (Cutscene.active()) Cutscene.frame(dt, App.time);
    Hud.update(g, ui, dt);
    requestAnimationFrame(frame);
  }

  // ---------------------------------------------------------------- input

  function toField(ev) {
    var rect = canvas.getBoundingClientRect();
    return {
      x: ((ev.clientX - rect.left) / rect.width) * CTD.W,
      y: ((ev.clientY - rect.top) / rect.height) * CTD.H
    };
  }

  // A finger is much less exact than a mouse, and on a phone the cells are small:
  // a touch picks the nearest cell within about 22 screen pixels.
  function towerAt(g, x, y, touch) {
    var best = null, bestD = Infinity;
    var slop = touch ? 22 / (App.ui.fieldScale || 1) : 0;
    g.towers.forEach(function (t) {
      var d = CTD.dist(t.x, t.y, x, y);
      if (d <= Math.max(t.r + 6, slop) && d < bestD) { best = t; bestD = d; }
    });
    return best;
  }

  // Platelets on the stretch of the cut at p. Says why not, if it cannot be done.
  function plugAt(g, p, touch) {
    var slop = touch ? 22 / (App.ui.fieldScale || 1) : 6;
    var s = CTD.Injury.segAt(g, p.x, p.y, slop), why = null;
    if (!s) why = T.ui.plugMiss;
    else if (s.plug > 0) why = T.ui.plugDone;
    else if (g.atp < CTD.RULES.plateletCost) why = 'Not enough ATP';
    if (why) {
      Sound.play('nope');
      Draw.floatText(p.x, p.y, why, '#ff8a6b', 14);
      return false;
    }
    return CTD.Injury.plug(g, s);
  }

  function onMove(ev) {
    var p = toField(ev);
    App.ui.hover.x = p.x;
    App.ui.hover.y = p.y;
    App.ui.hover.on = true;
  }

  function onDown(ev) {
    var g = App.g, ui = App.ui;
    if (!g || Modals.isOpen() || Cutscene.active()) return;
    Sound.unlock();
    if (ev.button === 2) { App.setPlacing(null); App.select(null); return; }
    onMove(ev);
    var p = toField(ev);
    var touch = ev.pointerType === 'touch';
    if (ui.placing === 'platelet') {
      // like the single-use cells: it stays picked with a mouse, and is put down after one with a finger
      if (plugAt(g, p, touch) && (ui.layout !== 'desk' || touch)) App.setPlacing(null);
      return;
    }
    if (ui.placing === 'cart') {
      // a CAR-T out of the lab: it costs nothing more
      var car = CTD.Tumor.placeCar(g, ui.tube, p.x, p.y);
      if (car) {
        Sound.play('place');
        App.setPlacing(null);
      } else {
        Sound.play('nope');
        Draw.floatText(p.x, p.y, 'Cannot place here', '#ff8a6b', 14);
      }
      return;
    }
    if (ui.placing) {
      var type = ui.placing;
      var t = Game.place(g, type, p.x, p.y);
      if (t) {
        Sound.play('place');
        Draw.fx({ kind: 'ring', x: t.x, y: t.y, r0: t.r, r1: t.r + 16, color: '#fff', lw: 3, life: 0.3, max: 0.3 });
        // single-use cells stay selected so several can be dropped in a row;
        // for the others, hold Shift to keep placing the same cell.
        // On a phone, or with a finger, it is one cell per tap on the shop: a stray
        // second touch would otherwise spend ATP on a cell nobody meant to place.
        var mobile = ui.layout !== 'desk' || ev.pointerType === 'touch';
        var keep = !mobile && (ev.shiftKey || CTD.TOWERS[type].consumable);
        if (!keep || g.atp < CTD.TOWERS[type].cost) App.setPlacing(null);
      } else {
        Sound.play('nope');
        if (g.atp < CTD.TOWERS[type].cost) Draw.floatText(p.x, p.y, 'Not enough ATP', '#ff8a6b', 14);
        else Draw.floatText(p.x, p.y, 'Cannot place here', '#ff8a6b', 14);
      }
      return;
    }
    var hit = towerAt(g, p.x, p.y, touch);
    // nothing picked in the shop: a click on an open stretch of the cut plugs it
    if (!hit && CTD.Injury.segAt(g, p.x, p.y, touch ? 22 / (ui.fieldScale || 1) : 0)) {
      App.select(null);
      plugAt(g, p, touch);
      return;
    }
    App.select(hit);
  }

  function onKey(ev) {
    var g = App.g;
    if (!g) return;
    if (Cutscene.active()) {
      if (ev.key === 'Escape') Cutscene.skip();
      if (ev.key === ' ') ev.preventDefault();
      return;
    }
    if (ev.key === 'Escape') {
      if (App.ui.placing) App.setPlacing(null); else App.select(null);
    } else if (Modals.isOpen()) {
      return;
    } else if (ev.key === ' ') {
      ev.preventDefault();
      if (g.inWave) App.ui.paused = !App.ui.paused; else App.startWave();
    } else if (ev.key >= '1' && ev.key <= '9') {
      var type = CTD.TOWER_ORDER[+ev.key - 1];
      if (Game.unlocked(g, type)) App.setPlacing(App.ui.placing === type ? null : type);
    }
  }

  // Size the stage for the window and keep the canvas sharp.
  //
  // Desktop: the fixed 1070 x 652 stage, scaled to fit. If that would shrink the
  // text too far (phones, small windows), switch to a compact layout that is laid
  // out at about the size of the screen itself, so the scale stays close to 1:
  //   land: slim top bar, playfield on the left, panel on the right
  //   port: top bar, full-width playfield, panel underneath
  // All sizes below are in stage pixels (before scaling).
  var MIN_DESK_SCALE = 0.8;
  var LAND = { h: 400, minW: 720, bar: 38, panelMin: 350, panelMax: 470 };
  var PORT = { w: 400, maxW: 640, panelMin: 345, roomy: 1.15 };

  function fit() {
    var stage = document.getElementById('stage'), body = document.body;
    // the layout viewport, which (unlike innerWidth) does not change when a phone zooms
    var root = document.documentElement;
    var vw = root.clientWidth || window.innerWidth, vh = root.clientHeight || window.innerHeight;
    var s = Math.min(vw / (STAGE_W + 6), vh / (STAGE_H + 6));
    var layout = s >= MIN_DESK_SCALE ? 'desk' : vw > vh * 1.15 ? 'land' : 'port';
    var W = STAGE_W, H = STAGE_H, cw = CTD.W, ch = CTD.H;
    body.classList.toggle('compact', layout !== 'desk');
    body.classList.toggle('land', layout === 'land');
    body.classList.toggle('port', layout === 'port');

    if (layout === 'land') {
      H = LAND.h;
      s = vh / H;
      W = vw / s;
      if (W < LAND.minW) { W = LAND.minW; s = vw / W; H = vh / s; }
      // as tall as the space under the top bar, unless the panel would get too narrow
      ch = Math.floor(Math.min(H - LAND.bar, (W - 3 - LAND.panelMin) * 0.75));
      cw = Math.round(ch * 4 / 3);
      W = Math.min(W, cw + 3 + LAND.panelMax);
    } else if (layout === 'port') {
      W = PORT.w;
      stage.style.width = W + 'px';
      var bar = document.getElementById('topbar').offsetHeight;
      var need = function (w) { return bar + w * 0.75 + 3 + PORT.panelMin; };
      s = Math.min(vw / W, vh / need(W));
      if (s > PORT.roomy) {
        // tablets: spend the spare room on a bigger playfield, not giant buttons
        W = Math.min(PORT.maxW, Math.floor(vw / PORT.roomy));
        s = Math.min(vw / W, vh / need(W));
      }
      H = vh / s;
      cw = W;
      ch = Math.round(W * 0.75);
    } else {
      s = Math.max(0.3, s);
    }
    s = Math.min(s, 2);

    stage.style.width = W + 'px';
    stage.style.height = H + 'px';
    stage.style.setProperty('--cw', cw + 'px');
    stage.style.setProperty('--ch', ch + 'px');
    stage.style.transform = 'scale(' + s + ')';
    stage.style.left = Math.max(0, (vw - W * s) / 2) + 'px';
    stage.style.top = Math.max(0, (vh - H * s) / 2) + 'px';

    // how many screen pixels one playfield unit covers
    var k = (s * cw) / CTD.W;
    App.ui.layout = layout;
    App.ui.fieldScale = k;
    App.ui.touch = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    // text drawn on the playfield shrinks with it, so make it bigger to compensate
    Draw.setTextScale(Math.max(1, Math.min(1.6, 0.85 / k)));
    // (lowRes: steps taken down from full sharpness because this device could not keep up)
    var want = Math.max(1, Math.min(3, Math.ceil(k * (window.devicePixelRatio || 1) * 2) / 2) - lowRes);
    if (want !== backing || canvas.width !== CTD.W * want) {
      backing = want;
      canvas.width = CTD.W * backing;
      canvas.height = CTD.H * backing;
      Draw.setBacking(backing);
    }
  }

  function boot() {
    canvas = document.getElementById('canvas');
    ctx = canvas.getContext('2d');
    fit();
    window.addEventListener('resize', fit);
    // phones report the new size a moment after they rotate
    window.addEventListener('orientationchange', function () { setTimeout(fit, 250); });
    if (window.visualViewport) window.visualViewport.addEventListener('resize', fit);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointerleave', function () { App.ui.hover.on = false; });
    canvas.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
    window.addEventListener('keydown', onKey);

    App.g = Game.create({ mode: 'class' });
    Draw.buildMap(App.g.path);
    Hud.init();
    Modals.menu();
    requestAnimationFrame(frame);
  }

  // Wait for the font so text drawn on the canvas uses it from the first frame.
  function start() {
    if (document.fonts && document.fonts.load) {
      Promise.all([document.fonts.load('bold 16px ' + CTD.FONT), document.fonts.load('16px ' + CTD.FONT)]).then(boot, boot);
    } else {
      boot();
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
