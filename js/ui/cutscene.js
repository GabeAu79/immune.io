// Cutscenes that play over the playfield, on a canvas of their own laid over the game's.
//   Cutscene.play(name, { x, y, ang, done })  start it; done() is called once, when it ends or is skipped
//   Cutscene.active()                         true while one is playing (the game is paused)
//   Cutscene.frame(dt, time)                  called by the page every animation frame while active
//   Cutscene.skip()                           end it now
//
// 'uv': how a cell turns cancerous. A ray of ultraviolet light leaves the Sun (the one
// real photograph in the game, pasted in as badly as possible), crosses space, reaches
// a person's skin, goes into a cell, into its nucleus and into its DNA. Two thymines
// bond (a dimer), the damage is copied wrongly (a mutation), more mutations follow, the
// cell goes wrong, and the view pulls back to the playfield, where that cell is the
// vessel wall cell at (x, y). Every scene is drawn in playfield units (800 x 600).
//
// Each scene: { dur, draw(c, lt, p, st), caps: [[from, to, text]...], cues: [[at, sound]...],
//               zin / zout: how much bigger it is drawn as it fades in / out (a zoom),
//               fin / fout: the point that zoom is about, tin / tout: how long it takes }.
(function () {
  'use strict';
  var CTD = (globalThis.CTD = globalThis.CTD || {});
  var Cutscene = (CTD.Cutscene = {});

  var W = CTD.W || 800, H = CTD.H || 600, TAU = Math.PI * 2;
  var INK = '#3b2314', UV = '#b06cff';
  var cv = null, ctx = null, skipBtn = null, game = null;
  var cur = null; // the cutscene playing now
  var textScale = 1;

  // The photograph (NASA / SDO). If it cannot be loaded, a painted sun stands in.
  var sun = null, sunOk = false;
  if (typeof Image !== 'undefined') {
    sun = new Image();
    sun.onload = function () { sunOk = true; };
    sun.src = 'assets/sun.jpg';
  }

  // ---------------------------------------------------------------- helpers

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function ease(k) { k = clamp01(k); return k * k * (3 - 2 * k); }
  function lerp(a, b, k) { return a + (b - a) * k; }
  function span(t, a, b) { return clamp01((t - a) / (b - a)); } // 0 before a, 1 after b

  function mix(a, b, k) {
    var pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
    function ch(s) { return Math.round(lerp((pa >> s) & 255, (pb >> s) & 255, k)); }
    return 'rgb(' + ch(16) + ',' + ch(8) + ',' + ch(0) + ')';
  }

  function font(px, plain) { return (plain ? '' : 'bold ') + px + 'px ' + (CTD.FONT || 'cursive'); }

  function paint(c, fill, lw) {
    c.fillStyle = fill;
    c.fill();
    c.lineWidth = lw === undefined ? 4 : lw;
    c.strokeStyle = INK;
    c.lineJoin = 'round';
    c.stroke();
  }

  function outlined(c, text, x, y, fill, lw) {
    c.lineJoin = 'round';
    c.lineWidth = lw || 5;
    c.strokeStyle = INK;
    c.strokeText(text, x, y);
    c.fillStyle = fill || '#fff';
    c.fillText(text, x, y);
  }

  // A lumpy closed shape.
  function blob(c, x, y, r, lobes, amp, phase) {
    c.beginPath();
    for (var i = 0; i <= 36; i++) {
      var a = (i / 36) * TAU, rr = r * (1 + amp * Math.sin(a * lobes + phase) + amp * 0.5 * Math.sin(a * (lobes - 2) - phase * 1.7));
      if (i) c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); else c.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    c.closePath();
  }

  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.lineTo(x + w - r, y);
    c.quadraticCurveTo(x + w, y, x + w, y + r);
    c.lineTo(x + w, y + h - r);
    c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    c.lineTo(x + r, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - r);
    c.lineTo(x, y + r);
    c.quadraticCurveTo(x, y, x + r, y);
    c.closePath();
  }

  // A four-pointed star.
  function sparkle(c, x, y, s) {
    c.beginPath();
    for (var i = 0; i < 8; i++) {
      var a = (i / 8) * TAU, r = i % 2 ? s * 0.32 : s;
      if (i) c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); else c.moveTo(x + r, y);
    }
    c.closePath();
  }

  // The ray of ultraviolet light: a wavy violet line from (x0, y0) towards (x1, y1), drawn
  // as far as `grow` of the way, with a bright tip.
  function ray(c, x0, y0, x1, y1, grow, time, w, amp) {
    var dx = x1 - x0, dy = y1 - y0, len = Math.sqrt(dx * dx + dy * dy) || 1, ux = dx / len, uy = dy / len;
    var reach = len * clamp01(grow), n = Math.max(2, Math.ceil(reach / 5)), i, s, off, tx = x0, ty = y0;
    if (reach < 2) return;
    w = w || 5;
    amp = amp === undefined ? 7 : amp;
    c.beginPath();
    for (i = 0; i <= n; i++) {
      s = (i / n) * reach;
      off = Math.sin(s * 0.21 - time * 16) * amp * Math.min(1, s / 24) * Math.min(1, (reach - s) / 18 + 0.15);
      tx = x0 + ux * s - uy * off;
      ty = y0 + uy * s + ux * off;
      if (i) c.lineTo(tx, ty); else c.moveTo(tx, ty);
    }
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.strokeStyle = INK;
    c.lineWidth = w + 5;
    c.stroke();
    c.strokeStyle = UV;
    c.lineWidth = w;
    c.stroke();
    c.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    c.lineWidth = w * 0.3;
    c.stroke();
    c.beginPath();
    c.arc(tx, ty, w * 1.3, 0, TAU);
    paint(c, '#f1e2ff', 3);
  }

  // Break a caption into lines no wider than maxW.
  function wrap(c, text, maxW) {
    var words = text.split(' '), lines = [], line = '';
    for (var i = 0; i < words.length; i++) {
      var next = line ? line + ' ' + words[i] : words[i];
      if (line && c.measureText(next).width > maxW) { lines.push(line); line = words[i]; } else line = next;
    }
    if (line) lines.push(line);
    return lines;
  }

  function caption(c, text, alpha) {
    if (alpha <= 0) return;
    var px = Math.round(21 * textScale);
    c.save();
    c.globalAlpha = alpha;
    c.font = font(px);
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    var lines = wrap(c, text, W - 110), lh = px * 1.28, boxH = lines.length * lh + 18, top = H - 16 - boxH, wide = 0, i;
    for (i = 0; i < lines.length; i++) wide = Math.max(wide, c.measureText(lines[i]).width);
    roundRect(c, W / 2 - wide / 2 - 20, top, wide + 40, boxH, 14);
    c.fillStyle = 'rgba(30, 16, 10, 0.78)';
    c.fill();
    c.lineWidth = 3;
    c.strokeStyle = INK;
    c.stroke();
    for (i = 0; i < lines.length; i++) outlined(c, lines[i], W / 2, top + 9 + lh * (i + 0.78), '#fff', 4);
    c.restore();
  }

  // Stars: the same ones every time.
  var STARS = [];
  (function () {
    var rng = CTD.makeRng ? CTD.makeRng(77) : Math.random;
    for (var i = 0; i < 70; i++) STARS.push({ x: rng() * W, y: rng() * H, s: 2 + rng() * 5, big: rng() < 0.25, z: 0.3 + rng() * 0.7, ph: rng() * 6 });
  })();

  function stars(c, time, drift) {
    for (var i = 0; i < STARS.length; i++) {
      var s = STARS[i], x = s.x - (drift || 0) * s.z, tw = 0.75 + 0.25 * Math.sin(time * 3 + s.ph);
      x = ((x % W) + W) % W;
      if (drift) {
        // going fast: each star is a streak
        c.beginPath();
        c.moveTo(x, s.y);
        c.lineTo(x + 26 * s.z + s.s * 3, s.y);
        c.lineCap = 'round';
        c.lineWidth = s.s * 0.45;
        c.strokeStyle = s.big ? '#fff3a6' : '#ffffff';
        c.globalAlpha = 0.5 + 0.5 * s.z;
        c.stroke();
        c.globalAlpha = 1;
      } else if (s.big) {
        sparkle(c, x, s.y, s.s * 1.5 * tw);
        c.fillStyle = '#fff3a6';
        c.fill();
      } else {
        c.beginPath();
        c.arc(x, s.y, s.s * 0.38 * tw, 0, TAU);
        c.fillStyle = '#ffffff';
        c.fill();
      }
    }
  }

  // ---------------------------------------------------------------- the Sun, badly pasted in

  // The edge somebody cut round it along: mostly outside the disc (so bits of the
  // photo's black sky came with it), once well inside it.
  var LASSO = [1.1, 1.17, 1.06, 1.13, 1.24, 1.09, 0.9, 1.07, 1.16, 1.1, 1.3, 1.12, 1.05, 1.19, 1.1, 0.94, 1.08, 1.21];

  function lasso(c, r) {
    c.beginPath();
    for (var i = 0; i < LASSO.length; i++) {
      var a = (i / LASSO.length) * TAU + 0.3, rr = r * LASSO[i];
      if (i) c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else c.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    c.closePath();
  }

  // size: the width of the whole photo. (Its disc is 0.87 of that across.)
  //   o.plain: only the cut-out and its white edge (for the small ones later on)
  function sunPhoto(c, x, y, size, rot, time, o) {
    var half = size / 2, disc = half * 0.87, plain = o && o.plain;
    c.save();
    c.translate(x, y);
    c.rotate(rot);
    if (!plain) {
      // a drop shadow, which a sun does not have
      c.save();
      c.translate(size * 0.05, size * 0.06);
      lasso(c, disc);
      c.fillStyle = 'rgba(0, 0, 0, 0.55)';
      c.fill();
      c.restore();
    }
    lasso(c, disc);
    c.fillStyle = '#000';
    c.fill();
    c.save();
    c.clip();
    if (sunOk) {
      c.drawImage(sun, -half, -half, size, size);
    } else {
      var g = c.createRadialGradient(-disc * 0.2, -disc * 0.2, disc * 0.1, 0, 0, disc);
      g.addColorStop(0, '#ffd27a');
      g.addColorStop(0.7, '#e2531a');
      g.addColorStop(1, '#8a1c08');
      c.beginPath();
      c.arc(0, 0, disc, 0, TAU);
      c.fillStyle = g;
      c.fill();
    }
    c.restore();
    // the white fringe left by a careless cut-out
    lasso(c, disc);
    c.lineJoin = 'miter';
    c.lineWidth = Math.max(2, size * 0.016);
    c.strokeStyle = '#ffffff';
    c.stroke();
    if (!plain) {
      // still selected: marching ants and handles
      var b = half + 12, i;
      c.lineWidth = 2;
      c.setLineDash([7, 7]);
      c.lineDashOffset = -time * 24;
      c.strokeStyle = '#ffffff';
      c.strokeRect(-b, -b, b * 2, b * 2);
      c.lineDashOffset = -time * 24 + 7;
      c.strokeStyle = '#000000';
      c.strokeRect(-b, -b, b * 2, b * 2);
      c.setLineDash([]);
      for (i = 0; i < 8; i++) {
        var hx = [-1, 0, 1, 1, 1, 0, -1, -1][i] * b, hy = [-1, -1, -1, 0, 1, 1, 1, 0][i] * b;
        c.fillStyle = '#ffffff';
        c.fillRect(hx - 4, hy - 4, 8, 8);
        c.lineWidth = 1.5;
        c.strokeStyle = '#000000';
        c.strokeRect(hx - 4, hy - 4, 8, 8);
      }
      // the layer's name
      c.font = font(12, true);
      c.textAlign = 'left';
      c.textBaseline = 'alphabetic';
      var tag = 'Layer 1 copy (sun_FINAL_v2.jpg)', tw = c.measureText(tag).width;
      c.fillStyle = '#e4e4e4';
      c.fillRect(-b, -b - 20, tw + 12, 18);
      c.lineWidth = 1;
      c.strokeStyle = '#555';
      c.strokeRect(-b, -b - 20, tw + 12, 18);
      c.fillStyle = '#222';
      c.fillText(tag, -b + 6, -b - 7);
      // the mouse pointer, still on the corner handle
      c.translate(b + 3, b + 3);
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(0, 19);
      c.lineTo(5, 14.5);
      c.lineTo(9, 23);
      c.lineTo(12.5, 21.5);
      c.lineTo(8.5, 13);
      c.lineTo(15, 13);
      c.closePath();
      c.fillStyle = '#ffffff';
      c.fill();
      c.lineWidth = 1.5;
      c.strokeStyle = '#000000';
      c.stroke();
    }
    c.restore();
  }

  // The cheapest lens flare there is.
  function lensFlare(c, x, y, tx, ty, time) {
    var spots = [[0.3, 22, '120, 255, 170'], [0.48, 11, '255, 150, 220'], [0.62, 36, '130, 190, 255'], [0.8, 16, '255, 230, 120'], [1, 54, '255, 140, 110']];
    for (var i = 0; i < spots.length; i++) {
      var s = spots[i], px = lerp(x, tx, s[0]), py = lerp(y, ty, s[0]);
      c.beginPath();
      if (i === 2) {
        for (var k = 0; k < 6; k++) c.lineTo(px + Math.cos(k * TAU / 6) * s[1], py + Math.sin(k * TAU / 6) * s[1]);
        c.closePath();
      } else {
        c.arc(px, py, s[1], 0, TAU);
      }
      c.fillStyle = 'rgba(' + s[2] + ', 0.26)';
      c.fill();
      c.lineWidth = 1.5;
      c.strokeStyle = 'rgba(' + s[2] + ', 0.5)';
      c.stroke();
    }
    c.save();
    c.translate(x, y);
    c.rotate(0.35 + Math.sin(time * 0.7) * 0.03);
    c.lineCap = 'round';
    for (var q = 0; q < 3; q++) {
      c.rotate(TAU / 6);
      c.beginPath();
      c.moveTo(-150, 0);
      c.lineTo(150, 0);
      c.lineWidth = q ? 3 : 6;
      c.strokeStyle = 'rgba(255, 255, 255, ' + (q ? 0.55 : 0.75) + ')';
      c.stroke();
    }
    c.beginPath();
    c.arc(0, 0, 20, 0, TAU);
    c.fillStyle = 'rgba(255, 255, 255, 0.85)';
    c.fill();
    c.restore();
  }

  // ---------------------------------------------------------------- scene 1: the Sun

  var SKY = '#141833';
  var SUN_X = 285, SUN_Y = 262, SUN_SIZE = 318;

  function sceneSun(c, lt, p, st) {
    var time = st.t;
    c.fillStyle = SKY;
    c.fillRect(0, 0, W, H);
    stars(c, time, 0);
    // it is dropped in, and bounces
    var k = span(lt, 0.25, 0.75), pop = k < 1 ? 1 + Math.sin(k * Math.PI) * 0.12 - (1 - k) * 0.5 : 1;
    if (lt >= 0.25) {
      sunPhoto(c, SUN_X, SUN_Y, SUN_SIZE * pop, -0.1, time);
      if (lt > 0.8) {
        c.save();
        c.globalAlpha = span(lt, 0.8, 1.1);
        lensFlare(c, SUN_X - 78, SUN_Y - 84, 660, 505, time);
        c.restore();
      }
    }
    if (lt > 1) {
      // the title, and an arrow in case anyone missed it
      c.save();
      c.translate(-8, 46); // below the Skip button, which is large on a phone
      c.globalAlpha = span(lt, 1, 1.25);
      c.textAlign = 'center';
      c.textBaseline = 'alphabetic';
      c.font = font(40);
      outlined(c, 'THE SUN', 625, 118, '#ffe45c', 8);
      c.font = font(19);
      outlined(c, '(actual photo)', 625, 146, '#ffffff', 5);
      c.beginPath();
      c.moveTo(560, 160);
      c.quadraticCurveTo(520, 185, 478, 196);
      c.lineCap = 'round';
      c.lineWidth = 8;
      c.strokeStyle = INK;
      c.stroke();
      c.lineWidth = 4;
      c.strokeStyle = '#ffe45c';
      c.stroke();
      c.beginPath();
      c.moveTo(470, 198);
      c.lineTo(492, 182);
      c.lineTo(494, 206);
      c.closePath();
      paint(c, '#ffe45c', 3);
      c.restore();
    }
    c.font = font(11, true);
    c.textAlign = 'left';
    c.fillStyle = 'rgba(255, 255, 255, 0.5)';
    if (sunOk) c.fillText('Photo: NASA / SDO', 8, 16);
    // the ray sets off
    if (lt > 2.1) {
      var go = span(lt, 2.1, 3.05);
      ray(c, SUN_X + 126, SUN_Y + 44, 860, 440, go, time, 6, 8);
      c.save();
      c.globalAlpha = span(lt, 2.3, 2.6);
      c.font = font(24);
      c.textAlign = 'center';
      outlined(c, 'UV', 505, 352, '#e3c4ff', 6);
      c.restore();
    }
  }

  // ---------------------------------------------------------------- scene 2: across space

  function earth(c, x, y, r, spin) {
    c.save();
    c.beginPath();
    c.arc(x, y, r, 0, TAU);
    c.fillStyle = '#3f8fe0';
    c.fill();
    c.clip();
    var lands = [[-0.5, -0.35, 0.42, 5, 1], [0.35, -0.1, 0.36, 4, 2.2], [-0.15, 0.5, 0.3, 5, 4], [0.75, 0.55, 0.26, 4, 0.7], [-1.25, 0.2, 0.34, 5, 3.1], [1.35, -0.45, 0.3, 4, 5]];
    for (var i = 0; i < lands.length; i++) {
      var l = lands[i], lx = ((l[0] + spin + 1.6) % 3.2 + 3.2) % 3.2 - 1.6;
      blob(c, x + lx * r, y + l[1] * r, l[2] * r, l[3], 0.16, l[4]);
      c.fillStyle = '#62c257';
      c.fill();
      c.lineWidth = Math.max(1.5, r * 0.025);
      c.strokeStyle = '#2f7a35';
      c.stroke();
    }
    c.fillStyle = 'rgba(255, 255, 255, 0.85)';
    for (i = 0; i < 4; i++) {
      var cx = ((i * 0.9 + spin * 1.6 + 1.7) % 3.4) - 1.7;
      c.beginPath();
      c.ellipse(x + cx * r, y + (i % 2 ? 0.28 : -0.52) * r + i * r * 0.06, r * 0.3, r * 0.07, 0, 0, TAU);
      c.fill();
    }
    // the night side
    c.beginPath();
    c.arc(x + r * 0.55, y + r * 0.2, r * 1.25, 0, TAU);
    c.rect(x + r * 2, y - r * 2, -r * 4, r * 4);
    c.fillStyle = 'rgba(10, 16, 60, 0.28)';
    c.fill('evenodd');
    c.restore();
    c.beginPath();
    c.arc(x, y, r, 0, TAU);
    c.lineWidth = Math.max(3, r * 0.05);
    c.strokeStyle = INK;
    c.stroke();
  }

  function sceneSpace(c, lt, p, st) {
    var time = st.t, k = ease(span(lt, 0.2, 2.0));
    c.fillStyle = SKY;
    c.fillRect(0, 0, W, H);
    stars(c, time, lt * 900);
    // the Sun, left far behind
    sunPhoto(c, lerp(120, 46, ease(p)), lerp(130, 96, ease(p)), lerp(120, 34, ease(p)), -0.1, time, { plain: true });
    var ex = lerp(980, 610, k), er = lerp(26, 150, k * k);
    earth(c, ex, 300, er, time * 0.25);
    ray(c, -30, 300, Math.min(lerp(380, 520, span(lt, 0, 1.2)), ex - er - 4 + 60 * span(lt, 1.9, 2.3)), 300, 1, time, 6, 9);
  }

  // ---------------------------------------------------------------- scene 3: a person outside

  var PX = 480, GY = 468, HIT_X = 452, HIT_Y = 356;

  function scenePerson(c, lt, p, st) {
    var time = st.t, i;
    c.fillStyle = '#8fd3ff';
    c.fillRect(0, 0, W, H);
    // the ozone layer, high up: most of the UV-B stops there
    c.fillStyle = 'rgba(255, 255, 255, 0.28)';
    c.fillRect(0, 96, W, 30);
    c.setLineDash([12, 9]);
    c.lineWidth = 2;
    c.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    c.beginPath();
    c.moveTo(0, 96); c.lineTo(W, 96);
    c.moveTo(0, 126); c.lineTo(W, 126);
    c.stroke();
    c.setLineDash([]);
    c.font = font(15);
    c.textAlign = 'right';
    outlined(c, 'ozone layer', W - 14, 117, '#ffffff', 4);
    // clouds
    c.fillStyle = '#ffffff';
    for (i = 0; i < 2; i++) {
      var cx = (i ? 640 : 250) + Math.sin(time * 0.3 + i) * 8, cy = i ? 190 : 215;
      c.beginPath();
      c.arc(cx, cy, 24, 0, TAU);
      c.arc(cx + 28, cy - 10, 30, 0, TAU);
      c.arc(cx + 62, cy, 22, 0, TAU);
      c.rect(cx, cy, 62, 24);
      c.fill();
    }
    // the same Sun, the same cut-out
    sunPhoto(c, 86, 50, 150, -0.1, time, { plain: true });
    // the ground
    c.beginPath();
    c.moveTo(-10, GY + 10);
    c.quadraticCurveTo(W / 2, GY - 34, W + 10, GY + 6);
    c.lineTo(W + 10, H + 10);
    c.lineTo(-10, H + 10);
    c.closePath();
    paint(c, '#7bc96a', 5);
    c.strokeStyle = '#4f9a45';
    c.lineWidth = 3;
    c.lineCap = 'round';
    for (i = 0; i < 9; i++) {
      var gx = 40 + i * 92 + (i % 2) * 20, gy = GY + 40 + (i % 3) * 28;
      c.beginPath();
      c.moveTo(gx, gy); c.lineTo(gx - 4, gy - 11);
      c.moveTo(gx + 7, gy); c.lineTo(gx + 9, gy - 13);
      c.stroke();
    }
    // rays the ozone stops
    var others = [330, 470, 640];
    for (i = 0; i < others.length; i++) {
      var g2 = span(lt, 0.15 + i * 0.15, 0.7 + i * 0.2);
      ray(c, 150 + i * 4, 62 + i * 3, others[i], 110, g2, time + i * 1.7, 3.5, 5);
      if (g2 >= 1) {
        var puff = 0.5 + 0.5 * Math.sin(time * 9 + i * 2);
        c.beginPath();
        c.arc(others[i], 110, 10 + puff * 4, 0, TAU);
        c.fillStyle = 'rgba(241, 226, 255, ' + (0.55 + 0.25 * puff) + ')';
        c.fill();
      }
    }
    // the stick person: out for a walk, waving
    var bob = Math.sin(time * 2.2) * 2, top = GY - 14 + bob;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.strokeStyle = INK;
    c.lineWidth = 7;
    c.beginPath();
    c.moveTo(PX, top - 146); c.lineTo(PX, top - 70); // body
    c.moveTo(PX, top - 70); c.lineTo(PX - 24, top); // legs
    c.moveTo(PX, top - 70); c.lineTo(PX + 24, top);
    c.moveTo(PX, top - 128); c.lineTo(PX - 46, top - 88); // the arm the ray reaches
    var wave = 0.55 + Math.sin(time * 7) * 0.4; // the other arm waves
    c.moveTo(PX, top - 128); c.lineTo(PX + 40, top - 122);
    c.lineTo(PX + 40 + Math.sin(wave) * 40, top - 122 - Math.cos(wave) * 40);
    c.stroke();
    c.beginPath();
    c.arc(PX, top - 176, 30, 0, TAU);
    paint(c, '#ffffff', 7);
    c.fillStyle = INK;
    c.beginPath();
    c.arc(PX - 10, top - 181, 3.6, 0, TAU);
    c.arc(PX + 10, top - 181, 3.6, 0, TAU);
    c.fill();
    c.beginPath();
    c.arc(PX, top - 172, 13, 0.2, Math.PI - 0.2);
    c.lineWidth = 4;
    c.stroke();
    // the ray that gets through
    var go = span(lt, 0.5, 1.5);
    ray(c, 150, 70, HIT_X, HIT_Y + bob, go, time, 5, 7);
    if (go >= 1) {
      var beat = 0.5 + 0.5 * Math.sin(time * 10);
      c.beginPath();
      c.arc(HIT_X, HIT_Y + bob, 14 + beat * 6, 0, TAU);
      c.fillStyle = 'rgba(227, 196, 255, ' + (0.45 + 0.2 * beat) + ')';
      c.fill();
    }
  }

  // ---------------------------------------------------------------- scene 4: skin, cell, nucleus

  // The cell the ray ends in is at the middle of this little world.
  function sceneSkin(c, lt, p, st) {
    var time = st.t, z = Math.pow(7.5, ease(span(lt, 0.8, 2.85))), i, j;
    var TX = 400, TY = 330;
    c.fillStyle = '#f6c9a8';
    c.fillRect(0, 0, W, H);
    c.save();
    c.translate(W / 2, 300);
    c.scale(z, z);
    c.translate(-TX, -TY);
    // air above the skin
    c.fillStyle = '#8fd3ff';
    c.fillRect(-400, -400, 1600, 520);
    // the dead, flat cells of the surface
    c.fillStyle = '#e0a97f';
    c.fillRect(-400, 104, 1600, 34);
    c.lineWidth = 2;
    c.strokeStyle = '#b97f55';
    for (i = -5; i < 16; i++) {
      c.beginPath();
      c.ellipse(i * 78 + 20, 114, 36, 5, 0, 0, TAU);
      c.stroke();
      c.beginPath();
      c.ellipse(i * 78 + 58, 128, 36, 5, 0, 0, TAU);
      c.stroke();
    }
    c.beginPath();
    c.moveTo(-400, 104);
    c.lineTo(1200, 104);
    c.lineWidth = 5;
    c.strokeStyle = INK;
    c.stroke();
    // living cells underneath
    for (j = 0; j < 7; j++) {
      for (i = -3; i < 13; i++) {
        var x = i * 76 + (j % 2 ? 38 : 0) + 20 - 0, y = 178 + j * 76;
        var me = Math.abs(x - TX) < 20 && Math.abs(y - TY) < 20;
        if (me) { x = TX; y = TY; }
        blob(c, x, y, 35, 5, 0.05, i * 1.3 + j * 2.1);
        c.fillStyle = (i + j) % 2 ? '#fbd9c2' : '#f8ccb2';
        c.fill();
        c.lineWidth = 2.5;
        c.strokeStyle = '#c98f6c';
        c.stroke();
        if (me) continue;
        c.beginPath();
        c.arc(x + 3, y + 2, 11, 0, TAU);
        c.fillStyle = '#eba58c';
        c.fill();
      }
    }
    // the one cell: an outline in ink once we are close, and its nucleus, with the DNA in it
    blob(c, TX, TY, 35, 5, 0.05, 5 * 1.3 + 2 * 2.1);
    c.lineWidth = 2.5 + 1.5 / z;
    c.strokeStyle = INK;
    c.stroke();
    c.beginPath();
    c.arc(TX, TY, 13, 0, TAU);
    c.fillStyle = '#e58f7d';
    c.fill();
    c.lineWidth = 1.6;
    c.strokeStyle = INK;
    c.stroke();
    c.lineWidth = 0.9;
    c.lineCap = 'round';
    c.strokeStyle = '#8c3a4c';
    for (i = 0; i < 7; i++) {
      var a = i * 0.9, r0 = 2 + (i % 3) * 3;
      c.beginPath();
      c.moveTo(TX + Math.cos(a) * r0, TY + Math.sin(a) * r0);
      c.bezierCurveTo(TX + Math.cos(a + 1) * 9, TY + Math.sin(a + 1) * 9, TX + Math.cos(a + 2.2) * 4, TY + Math.sin(a + 2.2) * 4, TX + Math.cos(a + 3) * (8 - (i % 2) * 3), TY + Math.sin(a + 3) * (8 - (i % 2) * 3));
      c.stroke();
    }
    c.restore();
    // the ray, in front of it all: from the sky into the middle of the nucleus
    var sx = W / 2 + (250 - TX) * z, sy = 300 + (-60 - TY) * z;
    ray(c, sx, sy, W / 2, 300, span(lt, 0.1, 1), time, 5, 7);
    // labels, once there is something to point at
    c.textAlign = 'center';
    c.font = font(19);
    var la = span(lt, 1.3, 1.6) * (1 - span(lt, 2.1, 2.4));
    if (la > 0) { c.globalAlpha = la; outlined(c, 'a cell', W / 2 + 150, 300 - 35 * z - 10, '#ffffff', 5); c.globalAlpha = 1; }
    la = span(lt, 2.5, 2.8);
    if (la > 0) { c.globalAlpha = la; outlined(c, 'nucleus', W / 2, 300 - 13 * z - 14, '#ffffff', 5); c.globalAlpha = 1; }
  }

  // ---------------------------------------------------------------- scene 5: the DNA

  var SEQ = 'GCATCGACGTTGCATCGAG'; // the top strand on screen; the two T in the middle are the ones hit
  var PAIR = { A: 'T', T: 'A', G: 'C', C: 'G' };
  var BASE = { A: '#6cc04a', T: '#f0683a', G: '#f2c12e', C: '#45aee6' };
  var DX0 = -14, DSTEP = 46, HIT_I = 9, DMID = 290;
  var HITX = DX0 + DSTEP * (HIT_I + 0.5);

  function baseAt(i) {
    if (i >= 0 && i < SEQ.length) return SEQ[i];
    return 'ATGC'[(((i * 7 + 3) % 4) + 4) % 4];
  }

  // One base: a tile from the backbone (yb) to the middle (ym), with its letter.
  function tile(c, x, yb, ym, letter, o) {
    var top = Math.min(yb, ym), h = Math.abs(ym - yb);
    c.save();
    if (o && o.tilt) { c.translate(x, yb); c.rotate(o.tilt); c.translate(-x, -yb); }
    roundRect(c, x - 15, top, 30, h, 6);
    c.fillStyle = (o && o.fill) || BASE[letter];
    c.fill();
    c.lineWidth = 3;
    c.strokeStyle = (o && o.edge) || INK;
    c.stroke();
    if (!o || !o.bare) {
      c.font = font(24);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = INK;
      c.fillText(letter, x, top + h / 2 + 1);
      c.textBaseline = 'alphabetic';
    }
    c.restore();
  }

  function backbone(c, y, from, to, wave, bump, color) {
    c.beginPath();
    for (var x = from; x <= to; x += 12) {
      var yy = y + wave(x) - (bump ? bump(x) : 0);
      if (x === from) c.moveTo(x, yy); else c.lineTo(x, yy);
    }
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.lineWidth = 16;
    c.strokeStyle = INK;
    c.stroke();
    c.lineWidth = 10;
    c.strokeStyle = color;
    c.stroke();
  }

  // A red star where a mutation is.
  function scar(c, x, y, s) {
    c.beginPath();
    for (var i = 0; i < 16; i++) {
      var a = (i / 16) * TAU + 0.2, r = i % 2 ? s * 0.55 : s;
      if (i) c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); else c.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    c.closePath();
    paint(c, '#ff4136', 3);
  }

  function stamp(c, text, x, y, rot, k) {
    if (k <= 0) return;
    var s = 1 + (1 - ease(k)) * 1.6;
    c.save();
    c.translate(x, y);
    c.rotate(rot);
    c.scale(s, s);
    c.globalAlpha = Math.min(1, k * 2);
    c.font = font(Math.round(25 * Math.min(textScale, 1.25)));
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    var w = c.measureText(text).width + 22;
    roundRect(c, -w / 2, -21, w, 42, 6);
    c.fillStyle = 'rgba(255, 244, 240, 0.92)';
    c.fill();
    c.lineWidth = 4;
    c.strokeStyle = '#d0261c';
    c.stroke();
    c.fillStyle = '#d0261c';
    c.fillText(text, 0, 2);
    c.restore();
  }

  function sceneDna(c, lt, p, st) {
    var time = st.t, i;
    var dimer = ease(span(lt, 0.75, 1.4)); // the two T bond, and the strand kinks
    var apart = ease(span(lt, 2.8, 3.3)); // copying: the old partner strand comes away...
    var made = span(lt, 3.3, 4.4); // ...and a new one is built, left to right
    var out = ease(span(lt, 5.3, 5.9)); // then pull back: this is one small stretch of it
    var z = lerp(1, 0.45, out);
    function wave(x) { return Math.sin(x * 0.011 + time * 1.3) * 6; }
    function bump(x) { var q = (x - HITX) / 44; return 16 * dimer * Math.exp(-q * q); }

    c.fillStyle = '#2b1740';
    c.fillRect(0, 0, W, H);
    // the inside of the nucleus: soft shapes drifting
    c.fillStyle = 'rgba(255, 255, 255, 0.045)';
    for (i = 0; i < 6; i++) {
      c.beginPath();
      c.arc((i * 173 + time * 9) % (W + 200) - 100, 90 + (i * 97) % 420, 60 + (i % 3) * 30, 0, TAU);
      c.fill();
    }

    c.save();
    c.translate(W / 2, DMID);
    c.scale(z, z);
    c.translate(-W / 2, -DMID);
    var lo = out > 0 ? -12 : -1, hi = out > 0 ? 30 : SEQ.length, from = DX0 + DSTEP * lo - 30, to = DX0 + DSTEP * hi + 30;
    var bare = z < 0.7;

    // the genes this is about, marked on the long view
    if (out > 0) {
      c.globalAlpha = out;
      c.fillStyle = 'rgba(120, 220, 255, 0.2)';
      c.fillRect(DX0 + DSTEP * -8.5, DMID - 128, DSTEP * 8, 256);
      c.fillStyle = 'rgba(255, 214, 102, 0.2)';
      c.fillRect(DX0 + DSTEP * 18.5, DMID - 128, DSTEP * 8, 256);
      c.globalAlpha = 1;
    }

    // the bottom strand: the old one, which comes away, then the new one
    var drop = apart * 150;
    if (apart < 1) {
      c.globalAlpha = 1 - apart;
      for (i = lo; i <= hi; i++) {
        var x0 = DX0 + DSTEP * i, split = i === HIT_I || i === HIT_I + 1 ? 9 * dimer : 0;
        tile(c, x0, DMID + 90 + wave(x0) + drop, DMID + 3 + wave(x0) + split + drop, PAIR[baseAt(i)], { bare: bare });
      }
      backbone(c, DMID + 90 + drop, from, to, wave, null, '#8fb4e8');
      c.globalAlpha = 1;
    }
    if (made > 0) {
      var upTo = lerp(lo - 1, hi + 1, made);
      for (i = lo; i <= hi && i <= upTo; i++) {
        var x1 = DX0 + DSTEP * i, grown = ease(clamp01(upTo - i)), wrong = i === HIT_I + 1;
        var letter = wrong ? 'G' : PAIR[baseAt(i)]; // opposite the second T of the dimer, the wrong base goes in
        var shake = wrong && lt < 5.3 ? Math.sin(time * 40) * 1.5 : 0;
        tile(c, x1 + shake, DMID + 90 + wave(x1), DMID + 90 + wave(x1) - (87 - (i === HIT_I || wrong ? 9 * dimer : 0)) * grown, letter,
          { bare: bare, edge: wrong ? '#d0261c' : null, fill: wrong ? '#ff9c8f' : null });
      }
      backbone(c, DMID + 90, from, Math.min(to, DX0 + DSTEP * upTo + 20), wave, null, '#ffd27a');
    }

    // the top strand: the one the ray hit
    for (i = lo; i <= hi; i++) {
      var x2 = DX0 + DSTEP * i, hitL = i === HIT_I, hitR = i === HIT_I + 1, lift = bump(x2);
      tile(c, x2 + (hitL ? 3 : hitR ? -3 : 0) * dimer, DMID - 90 + wave(x2) - lift, DMID - 3 + wave(x2) - lift - (hitL || hitR ? 6 * dimer : 0), baseAt(i),
        { bare: bare, tilt: (hitL ? -0.06 : hitR ? 0.06 : 0) * dimer });
    }
    backbone(c, DMID - 90, from, to, wave, bump, '#8fb4e8');
    if (dimer > 0) {
      // the bond between the two T: they are stuck to each other now, not to their partners
      var by = DMID - 36 + wave(HITX) - bump(HITX);
      c.lineCap = 'round';
      for (i = 0; i < 2; i++) {
        c.beginPath();
        c.moveTo(HITX - 7 * dimer, by + i * 13);
        c.lineTo(HITX + 7 * dimer, by + i * 13);
        c.lineWidth = 9;
        c.strokeStyle = INK;
        c.stroke();
        c.lineWidth = 5;
        c.strokeStyle = '#e3a6ff';
        c.stroke();
      }
    }
    // mutations: the first one, then (on the long view) one in each gene
    if (lt > 4.4) scar(c, DX0 + DSTEP * (HIT_I + 1), DMID + 118 + wave(HITX), 15 * ease(span(lt, 4.4, 4.65)) / Math.max(z, 0.6));
    if (lt > 6.1) scar(c, DX0 + DSTEP * -4.5, DMID, 34 * ease(span(lt, 6.1, 6.3)));
    if (lt > 6.75) scar(c, DX0 + DSTEP * 22.5, DMID, 34 * ease(span(lt, 6.75, 6.95)));
    c.restore();

    // the ray comes in, and the flash where it lands
    if (lt < 1.7) {
      c.save();
      c.globalAlpha = 1 - span(lt, 1.1, 1.7);
      ray(c, -30, -60, HITX, DMID - 104, span(lt, 0, 0.7), time, 6, 8);
      c.restore();
    }
    var fl = span(lt, 0.7, 1.05);
    if (fl > 0 && fl < 1) {
      c.beginPath();
      c.arc(HITX, DMID - 80, 20 + fl * 120, 0, TAU);
      c.fillStyle = 'rgba(241, 226, 255, ' + (0.8 * (1 - fl)) + ')';
      c.fill();
    }

    // labels, not shrunk with the DNA
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    var a1 = span(lt, 1.3, 1.6) * (1 - span(lt, 2.5, 2.8));
    if (a1 > 0) {
      c.globalAlpha = a1;
      c.font = font(Math.round(23 * Math.min(textScale, 1.3)));
      outlined(c, 'thymine dimer', HITX, DMID - 142, '#e3c4ff', 6);
      c.globalAlpha = 1;
    }
    var a2 = span(lt, 4.4, 4.7) * (1 - out);
    if (a2 > 0) {
      c.globalAlpha = a2;
      c.font = font(Math.round(23 * Math.min(textScale, 1.3)));
      outlined(c, 'mutation!', HITX + 118, DMID + 152, '#ff8a7a', 6);
      c.globalAlpha = 1;
    }
    if (out > 0) {
      var gx1 = W / 2 + (DX0 + DSTEP * -4.5 - W / 2) * z, gx2 = W / 2 + (DX0 + DSTEP * 22.5 - W / 2) * z, big = Math.round(21 * Math.min(textScale, 1.3)), small = Math.round(15 * Math.min(textScale, 1.3));
      c.globalAlpha = out;
      c.font = font(big);
      outlined(c, 'p53 gene', gx1, DMID - 106, '#9fe4ff', 5);
      outlined(c, 'RAS gene', gx2, DMID - 106, '#ffe08a', 5);
      c.font = font(small);
      outlined(c, 'the brakes on dividing', Math.max(gx1, 110), DMID - 80, '#ffffff', 4);
      outlined(c, 'a "divide now" signal', Math.min(gx2, W - 110), DMID - 80, '#ffffff', 4);
      c.globalAlpha = 1;
      stamp(c, 'BROKEN', gx1, DMID + 104, -0.12, span(lt, 6.25, 6.55));
      stamp(c, 'STUCK ON', gx2, DMID + 104, 0.1, span(lt, 6.9, 7.2));
    }
  }

  // ---------------------------------------------------------------- scene 6: the cell goes wrong

  var ZOOM = 8, CX = 400, CY = 262; // how close we are to the wall cell, and where it sits on screen
  var WALL_L = 10.6, WALL_T = 4.8; // as in render/draw.js

  function slab(c, hl, ht) {
    var k = Math.min(hl, ht);
    c.beginPath();
    c.moveTo(-hl + k, -ht);
    c.lineTo(hl - k, -ht);
    c.quadraticCurveTo(hl, -ht, hl, 0);
    c.quadraticCurveTo(hl, ht, hl - k, ht);
    c.lineTo(-hl + k, ht);
    c.quadraticCurveTo(-hl, ht, -hl, 0);
    c.quadraticCurveTo(-hl, -ht, -hl + k, -ht);
    c.closePath();
  }

  // The outline of the cell as it changes from a wall cell (m = 0) to a cancer cell (1).
  function morphPath(c, m, time, scale) {
    c.beginPath();
    for (var i = 0; i <= 48; i++) {
      var a = (i / 48) * TAU, ca = Math.abs(Math.cos(a)), sa = Math.abs(Math.sin(a));
      var rs = 1 / Math.pow(Math.pow(ca / WALL_L, 4) + Math.pow(sa / WALL_T, 4), 0.25);
      var rb = 12.5 * (1 + 0.13 * Math.sin(a * 5 + 1.2) + 0.07 * Math.sin(a * 3 - time * 2.4) + 0.04 * Math.sin(a * 9 + time * 3));
      var r = lerp(rs, rb, m) * scale;
      if (i) c.lineTo(Math.cos(a) * r, Math.sin(a) * r); else c.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    c.closePath();
  }

  // The wall cell and its surroundings, in playfield units about the cell (the caller
  // has already moved and scaled the canvas). m: how far it has changed.
  //   only: just the cell itself, with nothing round it
  function cellWorld(c, st, m, time, only) {
    c.save();
    c.rotate(st.ang);
    c.scale(1, st.side); // the vessel is always on the +y side from here on
    if (!only) cellSurroundings(c);
    cellItself(c, st, m, time);
    c.restore();
  }

  function cellSurroundings(c) {
    var i;
    // tissue, with a few of its cells
    c.fillStyle = '#f9cfc4';
    c.fillRect(-120, -120, 240, 240);
    var cells = [[-34, -36, 27, 0.5], [22, -40, 25, 2.1], [-4, -76, 26, 4], [66, -64, 27, 1.2], [-78, -66, 26, 3.3], [76, -22, 24, 5], [-84, -22, 24, 2.6]];
    for (i = 0; i < cells.length; i++) {
      blob(c, cells[i][0], cells[i][1], cells[i][2], 5, 0.08, cells[i][3]);
      c.fillStyle = i % 2 ? '#fbd9cf' : '#f7c8bc';
      c.fill();
      c.lineWidth = 1.5;
      c.strokeStyle = '#eeb3a6';
      c.stroke();
      c.beginPath();
      c.arc(cells[i][0] + 4, cells[i][1] - 3, 6, 0, TAU);
      c.fillStyle = '#f1b5a8';
      c.fill();
    }
    // the vessel
    c.fillStyle = INK;
    c.fillRect(-120, -4, 240, 130);
    c.fillStyle = '#a8202f';
    c.fillRect(-120, -1, 240, 130);
    c.fillStyle = '#d9434e';
    c.fillRect(-120, 3, 240, 130);
    c.fillStyle = '#e8666c';
    c.fillRect(-120, 13, 240, 130);
    c.beginPath();
    c.ellipse(21, 17, 8, 6, 0.4, 0, TAU);
    c.fillStyle = '#c93040';
    c.fill();
    c.beginPath();
    c.ellipse(21, 17, 3.5, 2.5, 0.4, 0, TAU);
    c.fillStyle = '#b02535';
    c.fill();
    // its neighbours in the wall
    for (i = -5; i <= 5; i++) {
      if (!i) continue;
      c.save();
      c.translate(i * 22, 0);
      slab(c, WALL_L, WALL_T);
      c.fillStyle = i % 2 ? '#f7b9aa' : '#f3a999';
      c.fill();
      c.lineWidth = 1.3;
      c.strokeStyle = '#7d1f2b';
      c.stroke();
      c.beginPath();
      c.ellipse(0, 0, WALL_L * 0.34, WALL_T * 0.46, 0, 0, TAU);
      c.fillStyle = '#d4737c';
      c.fill();
      c.restore();
    }
  }

  function cellItself(c, st, m, time) {
    var i;
    c.save();
    var jit = Math.sin(m * Math.PI) * 0.35;
    c.translate(Math.sin(time * 37) * jit, Math.cos(time * 31) * jit);
    morphPath(c, m, time, 1);
    c.fillStyle = mix('#f7b9aa', '#7a2f5a', m);
    c.fill();
    c.save();
    c.clip();
    c.translate(-1.3 * m, -1.3 * m * st.side);
    morphPath(c, m, time, lerp(1, 0.86, m));
    c.fillStyle = mix('#f7b9aa', '#b0567f', m);
    c.fill();
    c.restore();
    morphPath(c, m, time, 1);
    c.lineJoin = 'round';
    c.lineWidth = lerp(1.3, 2.2, m);
    c.strokeStyle = mix('#7d1f2b', INK, m);
    c.stroke();
    // its nucleus: bigger, darker, misshapen, and soon two of them
    var two = ease(span(m, 0.72, 1)), nr = lerp(1, 0, m);
    for (i = 0; i < (two > 0 ? 2 : 1); i++) {
      var off = (i ? 1 : -1) * 3.3 * two;
      c.beginPath();
      if (m < 0.02) {
        c.ellipse(0, 0, WALL_L * 0.34, WALL_T * 0.46, 0, 0, TAU);
      } else {
        for (var q = 0; q <= 24; q++) {
          var a = (q / 24) * TAU;
          var rx = lerp(WALL_L * 0.34, 5.6 - 1.5 * two, m), ry = lerp(WALL_T * 0.46, 4.9 - 1.2 * two, m);
          var lump = 1 + (1 - nr) * (0.16 * Math.sin(a * 3 + i * 2 + 0.6) + 0.08 * Math.sin(a * 5 + time * 2));
          var px = off + Math.cos(a) * rx * lump, py = (i ? 0.8 : -0.5) * two + Math.sin(a) * ry * lump;
          if (q) c.lineTo(px, py); else c.moveTo(px, py);
        }
        c.closePath();
      }
      c.fillStyle = mix('#d4737c', '#4a1d3f', m);
      c.fill();
      if (m > 0.3) {
        c.lineWidth = 0.9 * m;
        c.strokeStyle = INK;
        c.stroke();
      }
    }
    c.restore();
  }

  function sceneCell(c, lt, p, st) {
    var m = ease(span(lt, 0.5, 2.1));
    c.fillStyle = '#f9cfc4';
    c.fillRect(0, 0, W, H);
    c.save();
    c.translate(CX, CY);
    c.scale(ZOOM, ZOOM);
    cellWorld(c, st, m, st.t);
    c.restore();
  }

  // ---------------------------------------------------------------- scene 7: back to the playfield

  // The last picture of scene 6, kept, so that it can fade over the live playfield as
  // the view pulls back.
  function keepCell(st) {
    if (!st.keep) st.keep = document.createElement('canvas');
    var k = st.keep;
    if (k.width !== cv.width || k.height !== cv.height) { k.width = cv.width; k.height = cv.height; }
    var c = k.getContext('2d'), s = cv.width / W;
    c.setTransform(s, 0, 0, s, 0, 0);
    sceneCell(c, 99, 1, st);
  }

  function sceneBack(c, lt, p, st) {
    var e = ease(Math.min(1, p / 0.9)), s = Math.pow(ZOOM, 1 - e), k = (s - 1) / (ZOOM - 1);
    var fx = lerp(st.x, CX, k), fy = lerp(st.y, CY, k); // where the cell is on screen just now
    c.fillStyle = '#f9cfc4';
    c.fillRect(0, 0, W, H);
    c.save();
    c.translate(fx, fy);
    c.scale(s, s);
    c.translate(-st.x, -st.y);
    if (game && game.width) {
      c.imageSmoothingEnabled = true;
      c.drawImage(game, 0, 0, W, H);
    }
    c.restore();
    var a = ease(span(s, 2.4, ZOOM * 0.8));
    if (a > 0 && st.keep) {
      c.save();
      c.globalAlpha = a;
      c.translate(fx, fy);
      c.scale(s / ZOOM, s / ZOOM);
      c.translate(-CX, -CY);
      c.drawImage(st.keep, 0, 0, W, H);
      c.restore();
    }
    // the cell itself stays until the view is nearly all the way out, so the eye can
    // follow it to where it is on the playfield; then it gives way to the game's own
    a = ease(span(s, 1.12, 2.2)) * (1 - span(p, 0.86, 1));
    if (a > 0) {
      c.save();
      c.globalAlpha = a;
      c.translate(fx, fy);
      c.scale(s, s);
      cellWorld(c, st, 1, st.t, true);
      c.restore();
    }
    // ...and a ring closes in on it, to show where it is
    var ring = span(p, 0.55, 1);
    if (ring > 0 && ring < 1) {
      c.beginPath();
      c.arc(fx, fy, lerp(90, 20, ease(ring)), 0, TAU);
      c.lineWidth = 5;
      c.strokeStyle = 'rgba(255, 255, 255, ' + Math.sin(ring * Math.PI) * 0.9 + ')';
      c.stroke();
      c.lineWidth = 2;
      c.strokeStyle = 'rgba(122, 47, 90, ' + Math.sin(ring * Math.PI) + ')';
      c.stroke();
    }
  }

  // ---------------------------------------------------------------- the running order

  var UVSCENES = [
    // fade to black, over the playfield
    { dur: 0.7, raw: true, draw: function (c, lt, p) {
      c.clearRect(0, 0, W, H);
      c.fillStyle = 'rgba(0, 0, 0, ' + ease(p) + ')';
      c.fillRect(0, 0, W, H);
    } },
    { dur: 3.3, draw: sceneSun, tin: 0.3, tout: 0.4, zin: 1, zout: 2.6, fout: [700, 400], cues: [[0.3, 'thud'], [2.1, 'uvRay']],
      caps: [[0.9, 3.2, 'The Sun gives off ultraviolet (UV) light.']] },
    { dur: 2.4, draw: sceneSpace, tin: 0.3, tout: 0.35, zin: 0.8, zout: 3, fout: [610, 300],
      caps: [[0.3, 2.3, 'About 8 minutes later, it reaches the Earth.']] },
    { dur: 3.1, draw: scenePerson, tin: 0.3, tout: 0.4, zin: 0.75, zout: 5, fout: [HIT_X, HIT_Y],
      caps: [[0.3, 3.0, 'The ozone layer stops most UV-B. Some reaches the skin.']] },
    { dur: 3.2, draw: sceneSkin, tin: 0.3, tout: 0.35, zin: 0.75, zout: 3, fout: [400, 300],
      caps: [[0.3, 3.1, 'It passes into a cell, and into the nucleus, where the DNA is.']] },
    { dur: 7.8, draw: sceneDna, tin: 0.3, tout: 0.35, zin: 0.7, zout: 0.5, fout: [400, 290], cues: [[0.7, 'zap'], [4.4, 'mutate'], [6.1, 'mutate'], [6.75, 'mutate']],
      caps: [
        [0.3, 2.7, 'UV-B makes two thymines (T) bond together: a thymine dimer.'],
        [2.85, 5.25, 'Most are repaired. This one is missed, and copied wrongly: a mutation.'],
        [5.4, 7.7, 'Over the years, more mutations hit genes that control cell division.']
      ] },
    { dur: 2.8, draw: sceneCell, tin: 0.35, tout: 0, zin: 1.8, zout: 1, fin: [CX, CY], cues: [[0.5, 'ominous']],
      caps: [[0.35, 2.65, 'Now the cell divides without being told to. This is cancer.']] },
    { dur: 2.2, raw: true, draw: sceneBack, enter: keepCell, cues: [[0, 'whoosh']] }
  ];
  var SHOWS = { uv: UVSCENES };

  // Scenes with a caption play at this speed, so that there is time to read it. (Their
  // timings above are written for full speed: `dur`, the captions and the cues all
  // stretch together. The scenes without one, the fade at the start and the pull back
  // at the end, play as written.)
  var PACE = 0.75;
  function pace(sc) { return sc.caps ? PACE : 1; }

  // How long the whole thing takes to watch, in seconds.
  Cutscene.length = function (name) {
    var total = 0;
    (SHOWS[name] || []).forEach(function (s) { total += s.dur / pace(s); });
    return total;
  };

  // ---------------------------------------------------------------- the overlay

  function ensure() {
    if (cv) return true;
    if (typeof document === 'undefined') return false;
    var field = document.getElementById('field');
    game = document.getElementById('canvas');
    if (!field || !game) return false;
    cv = document.createElement('canvas');
    cv.id = 'cutscene';
    cv.style.display = 'none';
    field.appendChild(cv);
    ctx = cv.getContext('2d');
    skipBtn = document.createElement('button');
    skipBtn.id = 'cutscene-skip';
    skipBtn.type = 'button';
    skipBtn.textContent = 'Skip \u25B6';
    skipBtn.style.display = 'none';
    skipBtn.addEventListener('pointerdown', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      if (CTD.Sound) CTD.Sound.unlock();
      Cutscene.skip();
    });
    field.appendChild(skipBtn);
    // nothing underneath is to be clicked while it plays
    cv.addEventListener('pointerdown', function (ev) { ev.preventDefault(); ev.stopPropagation(); if (CTD.Sound) CTD.Sound.unlock(); });
    cv.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
    return true;
  }

  // Keep the overlay exactly over the game's canvas, and as sharp.
  function sync() {
    if (cv.width !== game.width || cv.height !== game.height) {
      cv.width = game.width;
      cv.height = game.height;
      if (cur && cur.keep && cur.i === cur.scenes.length - 1) keepCell(cur);
    }
    var left = game.offsetLeft + game.clientLeft, top = game.offsetTop + game.clientTop, w = game.clientWidth, h = game.clientHeight;
    if (cv._l !== left || cv._t !== top || cv._w !== w || cv._h !== h) {
      cv._l = left; cv._t = top; cv._w = w; cv._h = h;
      cv.style.left = left + 'px';
      cv.style.top = top + 'px';
      cv.style.width = w + 'px';
      cv.style.height = h + 'px';
      skipBtn.style.left = 'auto';
      skipBtn.style.right = Math.max(0, game.offsetParent ? game.offsetParent.clientWidth - left - w : 0) + 8 + 'px';
      skipBtn.style.top = top + 8 + 'px';
    }
    var k = CTD.App && CTD.App.ui && CTD.App.ui.fieldScale;
    textScale = k ? Math.max(1, Math.min(1.6, 0.85 / k)) : 1;
  }

  function finish() {
    var st = cur;
    if (!st) return;
    cur = null;
    if (cv) {
      cv.style.display = 'none';
      skipBtn.style.display = 'none';
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
    }
    if (st.done) st.done();
  }

  // ---------------------------------------------------------------- the API

  Cutscene.play = function (name, opts) {
    opts = opts || {};
    if (cur) finish(); // (one at a time: the one before ends here)
    var scenes = SHOWS[name];
    if (!scenes || !ensure()) { if (opts.done) opts.done(); return; }
    var x = opts.x === undefined ? W / 2 : opts.x, y = opts.y === undefined ? H / 2 : opts.y, ang = opts.ang || 0, side = 1;
    // which side of the wall cell the vessel is on
    var g = CTD.App && CTD.App.g;
    if (g && g.path && CTD.Path) {
      var mid = CTD.Path.posAt(g.path, CTD.Path.nearest(g.path, x, y).d);
      if ((mid.x - x) * -Math.sin(ang) + (mid.y - y) * Math.cos(ang) < 0) side = -1;
    }
    cur = { name: name, scenes: scenes, t: 0, i: -1, cue: 0, x: x, y: y, ang: ang, side: side, done: opts.done || null, keep: null };
    cv.style.display = 'block';
    skipBtn.style.display = 'block';
    sync();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
  };

  Cutscene.active = function () { return !!cur; };

  Cutscene.skip = function () { finish(); };

  Cutscene.frame = function (dt) {
    var st = cur;
    if (!st) return;
    sync();
    // st.t: seconds since it began (what the drifting and wobbling in the scenes run on);
    // st.lt: how far into the scene it is, which goes by more slowly in a captioned one
    var step = Math.max(0, Math.min(dt || 0, 0.1)), scenes = st.scenes;
    st.t += step;
    if (st.i < 0) {
      st.i = 0;
      st.lt = 0;
      st.cue = 0;
      if (scenes[0].enter) scenes[0].enter(st);
    }
    st.lt += step * pace(scenes[st.i]);
    while (st.lt >= scenes[st.i].dur) {
      var over = (st.lt - scenes[st.i].dur) / pace(scenes[st.i]); // (real seconds into the next one)
      if (st.i >= scenes.length - 1) { finish(); return; }
      st.i++;
      st.lt = over * pace(scenes[st.i]);
      st.cue = 0;
      if (scenes[st.i].enter) scenes[st.i].enter(st);
    }
    var sc = scenes[st.i], t = st.lt;
    while (sc.cues && st.cue < sc.cues.length && sc.cues[st.cue][0] <= t) {
      if (CTD.Sound) CTD.Sound.play(sc.cues[st.cue][1]);
      st.cue++;
    }
    var k = cv.width / W, p = t / sc.dur, c = ctx;
    c.setTransform(k, 0, 0, k, 0, 0);
    c.globalAlpha = 1;
    if (sc.raw) {
      sc.draw(c, t, p, st);
      return;
    }
    // a scene fades in from black and out to black, and zooms a little as it does
    var veil = 0, z = 1, f = null, q;
    if (sc.tin && t < sc.tin) {
      q = 1 - ease(t / sc.tin);
      veil = q;
      z = lerp(1, sc.zin || 1, q);
      f = sc.fin;
    } else if (sc.tout && t > sc.dur - sc.tout) {
      q = ease((t - (sc.dur - sc.tout)) / sc.tout);
      veil = q;
      z = lerp(1, sc.zout || 1, q);
      f = sc.fout;
    }
    c.fillStyle = '#000';
    c.fillRect(0, 0, W, H);
    c.save();
    if (z !== 1) {
      var fx = f ? f[0] : W / 2, fy = f ? f[1] : H / 2;
      c.translate(fx, fy);
      c.scale(z, z);
      c.translate(-fx, -fy);
    }
    c.beginPath();
    c.rect(0, 0, W, H);
    c.clip();
    sc.draw(c, t, p, st);
    c.restore();
    for (var n = 0; sc.caps && n < sc.caps.length; n++) {
      var cap = sc.caps[n];
      if (t > cap[0] && t < cap[1]) caption(c, cap[2], Math.min(1, (t - cap[0]) / 0.25, (cap[1] - t) / 0.25));
    }
    if (veil > 0) {
      c.fillStyle = 'rgba(0, 0, 0, ' + veil + ')';
      c.fillRect(0, 0, W, H);
    }
  };
})();
