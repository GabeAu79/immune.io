// All canvas drawing. Every picture is drawn in code: no image files.
(function () {
  'use strict';
  var CTD = (globalThis.CTD = globalThis.CTD || {});
  var Draw = (CTD.Draw = {});

  var INK = '#3b2314'; // outline colour for everything
  var TAU = Math.PI * 2;
  var COLORS = {
    macrophage: '#f6c445', neutrophil: '#cfeaf8', nk: '#e2574c', dc: '#2fb8a0',
    helperT: '#4a90e2', bcell: '#fff3c4', killerT: '#3d4fb8', antibody: '#b86a1c',
    mast: '#c9a6ec', eosinophil: '#ff9e8f'
  };
  Draw.COLORS = COLORS;

  var mapCanvas = null;
  var pills = []; // antibiotics falling: { x, y, land, rot, spin, hit }
  var rainT = 0;
  var effects = [];
  var banners = [];
  var feverT = 0;
  var shakeT = 0, shakeAmp = 0;

  // On a phone the playfield is shown at about half size, so text drawn on it is
  // scaled up (main.js sets this) to stay readable.
  var textScale = 1;
  var mapPath = null;

  function font(px, bold) {
    return (bold === false ? '' : 'bold ') + Math.round(px * textScale * 10) / 10 + 'px ' + CTD.FONT;
  }
  Draw.font = font;

  Draw.setTextScale = function (v) {
    v = Math.round(v * 20) / 20;
    if (v === textScale) return;
    textScale = v;
    if (mapPath) Draw.buildMap(mapPath); // the map has labels baked in
  };

  // ---------------------------------------------------------------- shapes

  function blob(ctx, x, y, r, lobes, amp, phase) {
    ctx.beginPath();
    for (var i = 0; i <= 40; i++) {
      var a = (i / 40) * TAU;
      var rr = r * (1 + amp * Math.sin(lobes * a + phase));
      var px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  function paint(ctx, fill, lw) {
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = lw || 3;
    ctx.strokeStyle = INK;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  // Set while drawing a cell that is on a plague needle ('panic') or in a plague
  // cloud ('woozy'): it replaces whatever face the cell would normally have.
  var faceOverride = null, faceTime = 0;

  // Googly eyes that look toward `aim`. mood: 'angry' | 'happy' | 'sniper' | undefined
  function eyes(ctx, x, y, r, aim, mood) {
    var ex = r * 0.36, ey = -r * 0.12, er = r * 0.27;
    var lx = Math.cos(aim || 0) * er * 0.4, ly = Math.sin(aim || 0) * er * 0.4;
    var s;
    if (faceOverride === 'panic') {
      // huge white eyes, pin-prick pupils darting about, eyebrows up in the middle
      er *= 1.22;
      for (s = -1; s <= 1; s += 2) {
        ctx.beginPath();
        ctx.arc(x + s * ex, y + ey - er * 0.1, er, 0, TAU);
        ctx.fillStyle = '#fff';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x + s * ex + Math.sin(faceTime * 31 + s) * er * 0.3, y + ey - er * 0.1 + Math.cos(faceTime * 27) * er * 0.25, er * 0.24, 0, TAU);
        ctx.fillStyle = INK;
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(x + s * (ex + er * 1.05), y + ey - er * 1.05);
        ctx.lineTo(x + s * (ex - er * 0.7), y + ey - er * 1.75);
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      return;
    }
    if (faceOverride === 'woozy') {
      // heavy eyelids, looking at the floor
      for (s = -1; s <= 1; s += 2) {
        ctx.beginPath();
        ctx.arc(x + s * ex, y + ey, er, 0, TAU);
        ctx.fillStyle = '#fff';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x + s * ex, y + ey + er * 0.45, er * 0.42, 0, TAU);
        ctx.fillStyle = INK;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x + s * ex, y + ey, er, Math.PI * 1.02, Math.PI * 1.98);
        ctx.closePath();
        ctx.fillStyle = '#8f7fb0';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x + s * ex, y + ey, er, 0, TAU);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = INK;
        ctx.stroke();
      }
      return;
    }
    for (s = -1; s <= 1; s += 2) {
      if (mood === 'sniper' && s === -1) {
        // one eye shut, taking aim
        ctx.beginPath();
        ctx.moveTo(x - ex - er, y + ey);
        ctx.quadraticCurveTo(x - ex, y + ey + er * 0.8, x - ex + er, y + ey);
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = INK;
        ctx.stroke();
        continue;
      }
      ctx.beginPath();
      ctx.arc(x + s * ex, y + ey, er, 0, TAU);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x + s * ex + lx, y + ey + ly, er * 0.5, 0, TAU);
      ctx.fillStyle = INK;
      ctx.fill();
      if (mood === 'angry' || mood === 'sniper') {
        ctx.beginPath();
        ctx.moveTo(x + s * (ex + er), y + ey - er * 1.25);
        ctx.lineTo(x + s * (ex - er * 0.9), y + ey - er * 0.45);
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }
    }
  }

  function mouth(ctx, x, y, r, kind) {
    ctx.beginPath();
    if (faceOverride === 'panic') {
      // a wobbling scream
      ctx.ellipse(x, y + r * 0.5, r * (0.24 + 0.04 * Math.sin(faceTime * 40)), r * (0.3 + 0.05 * Math.cos(faceTime * 33)), 0, 0, TAU);
      ctx.fillStyle = '#7a1f1f';
      ctx.fill();
    } else if (faceOverride === 'woozy') {
      ctx.moveTo(x - r * 0.32, y + r * 0.48);
      ctx.quadraticCurveTo(x - r * 0.16, y + r * 0.36, x, y + r * 0.48);
      ctx.quadraticCurveTo(x + r * 0.16, y + r * 0.6, x + r * 0.32, y + r * 0.48);
    } else if (kind === 'open' || kind === 'wide') {
      var big = kind === 'wide' ? 1.5 : 1;
      ctx.ellipse(x, y + r * 0.42, r * 0.3 * big, r * 0.26 * big, 0, 0, TAU);
      ctx.fillStyle = '#7a1f1f';
      ctx.fill();
    } else if (kind === 'flat') {
      ctx.moveTo(x - r * 0.3, y + r * 0.45);
      ctx.lineTo(x + r * 0.3, y + r * 0.45);
    } else if (kind === 'frown') {
      ctx.arc(x, y + r * 0.62, r * 0.28, Math.PI * 1.15, Math.PI * 1.85);
    } else {
      ctx.arc(x, y + r * 0.22, r * 0.34, Math.PI * 0.15, Math.PI * 0.85);
    }
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  // A little Y-shaped antibody with its stem at (x, y) pointing along `ang`.
  function antibodyY(ctx, x, y, ang, len, color, lw) {
    var c = Math.cos(ang), s = Math.sin(ang);
    var mx = x + c * len * 0.55, my = y + s * len * 0.55;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(mx, my);
    ctx.lineTo(mx + Math.cos(ang - 0.7) * len * 0.5, my + Math.sin(ang - 0.7) * len * 0.5);
    ctx.moveTo(mx, my);
    ctx.lineTo(mx + Math.cos(ang + 0.7) * len * 0.5, my + Math.sin(ang + 0.7) * len * 0.5);
    ctx.strokeStyle = color || COLORS.antibody;
    ctx.lineWidth = lw || 2;
    ctx.lineCap = 'round';
    ctx.stroke();
  }
  Draw.antibodyY = antibodyY;

  // Short receptor stubs around a T-cell.
  function stubs(ctx, x, y, r, n, phase) {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    for (var i = 0; i < n; i++) {
      var a = phase + (i / n) * TAU;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      ctx.lineTo(x + Math.cos(a) * (r + 4), y + Math.sin(a) * (r + 4));
      ctx.stroke();
    }
  }

  function mixColor(a, b, k) {
    var out = '#';
    for (var i = 1; i < 7; i += 2) {
      var v = Math.round(parseInt(a.substr(i, 2), 16) * (1 - k) + parseInt(b.substr(i, 2), 16) * k);
      out += (v < 16 ? '0' : '') + v.toString(16);
    }
    return out;
  }

  // The neutrophil: a little round cell on legs. (x, y) is where it stands; b is body radius.
  // o.state: 'idle' waiting at its post | 'windup' revving up | 'run' charging |
  //          'fuse' clinging on and swelling (o.k = 0..1) | 'return' trudging home
  function neutrophilGuy(ctx, x, y, b, o) {
    var state = o.state || 'idle', age = o.age || 0, time = o.time || 0;
    var dir = o.dir || 0;
    var face = Math.cos(dir) >= 0 ? 1 : -1;
    var k = state === 'fuse' ? CTD.clamp(o.k || 0, 0, 1) : 0;
    var size = b * (1 + 1.9 * Math.pow(k, 0.8));
    var squash = state === 'windup' ? 0.8 : 1;
    var bounce = state === 'run' ? Math.abs(Math.sin(age * 24)) * b * 0.4
      : state === 'return' ? Math.abs(Math.sin(age * 9)) * b * 0.12
        : state === 'idle' ? Math.sin(time * 3) * b * 0.05 : 0;
    var jx = k ? Math.sin(time * 97) * (0.6 + 2.6 * k) : state === 'windup' ? Math.sin(time * 80) * 1.2 : 0;
    var jy = k ? Math.cos(time * 83) * (0.6 + 2.6 * k) : 0;
    var lean = state === 'run' ? face * size * 0.18 : state === 'windup' ? -face * size * 0.12 : 0;
    var cx = x + jx, cy = y - b * 0.35 - bounce + jy + (1 - squash) * b * 0.7;
    var footY = y + b * 0.95, hipY = cy + size * squash * 0.8;
    var i, a;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = INK;
    ctx.fillStyle = INK;

    // legs
    ctx.lineWidth = 2.2;
    if (state === 'run' || state === 'windup') {
      // cartoon leg-wheel
      ctx.save();
      ctx.globalAlpha *= 0.25;
      ctx.beginPath();
      ctx.arc(cx, hipY + b * 0.25, b * 0.75, 0, TAU);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.restore();
      for (i = 0; i < 4; i++) {
        a = age * 40 * face + (i / 4) * TAU;
        var lx = cx + Math.cos(a) * b * 0.8, ly = hipY + b * 0.25 + Math.sin(a) * b * 0.7;
        ctx.beginPath();
        ctx.moveTo(cx, hipY - b * 0.1);
        ctx.lineTo(lx, ly);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(lx + face * 1.5, ly, 2.6, 1.6, 0, 0, TAU);
        ctx.fill();
      }
    } else if (state === 'fuse') {
      for (i = -1; i <= 1; i += 2) {
        a = Math.PI / 2 + i * 0.7 + Math.sin(time * 40 + i) * 0.25;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * size * 0.95, cy + Math.sin(a) * size * 0.95);
        ctx.lineTo(cx + Math.cos(a) * (size + b * 0.55), cy + Math.sin(a) * (size + b * 0.55));
        ctx.stroke();
      }
    } else {
      var swing = state === 'return' ? Math.sin(age * 9) * b * 0.45 : 0;
      for (i = -1; i <= 1; i += 2) {
        var fx = cx + i * b * 0.4 + i * swing * face;
        ctx.beginPath();
        ctx.moveTo(cx + i * b * 0.35, hipY - b * 0.1);
        ctx.lineTo(fx, footY);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(fx + face * 1.5, footY, 2.8, 1.7, 0, 0, TAU);
        ctx.fill();
      }
    }

    // arms
    ctx.lineWidth = 2;
    for (i = -1; i <= 1; i += 2) {
      var sx = cx + i * size * 0.92, sy = cy + size * 0.05;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      if (state === 'run') {
        ctx.lineTo(cx + i * size * 0.95 + Math.sin(age * 30 + i) * b * 0.35, cy - size * 1.75);
      } else if (state === 'windup') {
        ctx.lineTo(sx - face * b * 0.8, sy + b * 0.45);
      } else if (state === 'fuse') {
        ctx.lineTo(sx + i * b * 0.6, sy + Math.sin(time * 45 + i) * b * 0.3);
      } else if (state === 'return') {
        ctx.lineTo(sx + i * b * 0.1, sy + b * 0.8);
      } else {
        // hands on hips
        ctx.lineTo(sx + i * b * 0.45, sy + b * 0.3);
        ctx.lineTo(sx - i * b * 0.05, sy + b * 0.6);
      }
      ctx.stroke();
    }

    // body: turns red and flashes as it swells
    var color = COLORS.neutrophil;
    if (k) {
      color = mixColor(COLORS.neutrophil, '#ff5b4d', Math.min(1, k * 1.2));
      if (k > 0.25 && Math.sin(k * k * 70) > 0.35) color = '#fff3ef';
    }
    ctx.beginPath();
    ctx.ellipse(cx, cy, size * (2 - squash), size * squash, 0, 0, TAU);
    paint(ctx, color, 2.4);

    // its lobed nucleus, worn like a hairdo
    ctx.fillStyle = '#7b5bb5';
    for (i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.arc(cx + lean * 0.5 + i * size * 0.36, cy - size * squash * (i === 0 ? 0.62 : 0.5), size * 0.2, 0, TAU);
      ctx.fill();
    }

    // face
    var er = size * (state === 'fuse' ? 0.3 : state === 'run' ? 0.27 : 0.23);
    var pr = er * (state === 'fuse' ? 0.22 : state === 'run' ? 0.34 : 0.48);
    var ey = cy + size * 0.02;
    for (i = -1; i <= 1; i += 2) {
      var ex = cx + lean + i * size * 0.34;
      ctx.beginPath();
      ctx.arc(ex, ey, er, 0, TAU);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ex + Math.cos(dir) * er * 0.35, ey + Math.sin(dir) * er * 0.35, pr, 0, TAU);
      ctx.fillStyle = INK;
      ctx.fill();
      // eyebrows: determined, or droopy on the walk home
      var slant = state === 'return' ? -1 : 1;
      ctx.beginPath();
      ctx.moveTo(ex + i * er * 1.1, ey - er * (1.25 + 0.25 * slant));
      ctx.lineTo(ex - i * er * 0.8, ey - er * (1.25 - 0.4 * slant));
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }
    var mx = cx + lean, my = cy + size * 0.5;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    if (state === 'run') {
      ctx.ellipse(mx, my, size * 0.26, size * 0.3, 0, 0, TAU);
      ctx.fillStyle = '#7a1f1f';
      ctx.fill();
      ctx.stroke();
    } else if (state === 'fuse') {
      ctx.arc(mx, my, size * 0.08, 0, TAU);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 120, 150, 0.7)';
      for (i = -1; i <= 1; i += 2) {
        ctx.beginPath();
        ctx.arc(mx + i * size * 0.5, my - size * 0.08, size * 0.17, 0, TAU);
        ctx.fill();
      }
    } else if (state === 'return') {
      ctx.arc(mx, my + size * 0.25, size * 0.24, Math.PI * 1.2, Math.PI * 1.8);
      ctx.stroke();
    } else if (state === 'windup') {
      ctx.moveTo(mx - size * 0.28, my);
      ctx.lineTo(mx + size * 0.28, my);
      ctx.stroke();
    } else {
      ctx.arc(mx, my - size * 0.18, size * 0.28, Math.PI * 0.2, Math.PI * 0.8);
      ctx.stroke();
    }

    // sweat flying off as it swells
    if (k) {
      ctx.fillStyle = '#7fd0ff';
      for (i = 0; i < 5; i++) {
        var q = (time * 2.2 + i * 0.2) % 1;
        a = i * 1.26 - 2.5;
        ctx.globalAlpha = 1 - q;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * size * (1.15 + q * 0.9), cy + Math.sin(a) * size * (1.15 + q * 0.9), 2, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- defenders

  // Mast cell: a lumpy lilac cell packed with dark granules. k (0..1): swelling up
  // before it bursts.
  function mastBody(ctx, x, y, r, t, aim, k) {
    var rr = r * (1 + 0.85 * Math.pow(k, 0.8));
    if (k) { x += Math.sin(t * 97) * (0.5 + 2.2 * k); y += Math.cos(t * 83) * (0.5 + 2.2 * k); }
    blob(ctx, x, y, rr, 9, 0.045, t * 1.3);
    paint(ctx, k ? mixColor(COLORS.mast, '#ff9bd6', k * 0.7) : COLORS.mast);
    ctx.fillStyle = '#6b3fa0';
    for (var i = 0; i < 16; i++) {
      var a = i * 2.39996 + 0.6, d = rr * 0.84 * Math.sqrt((i + 0.6) / 16);
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, rr * (0.085 + 0.02 * ((i * 7) % 3)), 0, TAU);
      ctx.fill();
    }
    eyes(ctx, x, y, rr, aim, k ? 'angry' : undefined);
    mouth(ctx, x, y, rr, k > 0.5 ? 'open' : k ? 'flat' : 'smile');
  }

  // Eosinophil: salmon pink, red granules, and the two-lobed nucleus it is known for
  // (worn on top, like a bow).
  function eosinophilBody(ctx, x, y, r, t, aim, busy) {
    var i, a;
    for (i = -1; i <= 1; i += 2) {
      ctx.beginPath();
      ctx.ellipse(x + i * r * 0.5, y - r * 0.78, r * 0.44, r * 0.3, i * 0.55 + Math.sin(t * 2.2) * 0.06 * i, 0, TAU);
      paint(ctx, '#8e63c7', 2.4);
    }
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    paint(ctx, COLORS.eosinophil);
    ctx.fillStyle = '#d9432f';
    for (i = 0; i < 9; i++) {
      a = 0.32 + (i / 8) * (Math.PI - 0.64);
      var d = r * (i % 2 ? 0.52 : 0.76);
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.95 + r * 0.04, r * 0.085, 0, TAU);
      ctx.fill();
    }
    eyes(ctx, x, y, r, aim, busy ? 'angry' : undefined);
    mouth(ctx, x, y, r, busy ? 'flat' : 'smile');
  }

  // A rocket granule: a fat red capsule with fins, nose along `ang`. s = scale.
  function rocketGranule(ctx, x, y, ang, s, flame, time) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.scale(s, s);
    if (flame) {
      var f = 9 + Math.sin(time * 60) * 3;
      ctx.beginPath();
      ctx.moveTo(-8, -3.5);
      ctx.quadraticCurveTo(-8 - f * 1.4, 0, -8, 3.5);
      ctx.closePath();
      ctx.fillStyle = '#ffb020';
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-8, -2);
      ctx.quadraticCurveTo(-8 - f * 0.8, 0, -8, 2);
      ctx.closePath();
      ctx.fillStyle = '#fff3a0';
      ctx.fill();
    }
    ctx.beginPath();
    ctx.moveTo(-9, -7); ctx.lineTo(-3, -3.5); ctx.lineTo(-3, 3.5); ctx.lineTo(-9, 7); ctx.lineTo(-7, 0);
    ctx.closePath();
    paint(ctx, '#8e63c7', 1.8);
    ctx.beginPath();
    ctx.moveTo(-7, -4.5);
    ctx.lineTo(4, -4.5);
    ctx.quadraticCurveTo(12, -3.5, 13, 0);
    ctx.quadraticCurveTo(12, 3.5, 4, 4.5);
    ctx.lineTo(-7, 4.5);
    ctx.closePath();
    paint(ctx, '#e2553d', 2);
    ctx.beginPath();
    ctx.arc(3, -1.4, 1.5, 0, TAU);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.fill();
    ctx.restore();
  }

  // o: { t (time), aim, flash, dim, plasma, eat (macrophage lunge), sniper (killer T taking aim),
  //      busy (eosinophil building a rocket),
  //      panic (on a plague needle), woozy (in a plague cloud) }
  Draw.tower = function (ctx, type, x, y, r, o) {
    o = o || {};
    var t = o.t || 0, aim = o.aim || 0;
    ctx.save();
    if (o.dim) ctx.globalAlpha *= 0.55;
    faceOverride = o.panic ? 'panic' : o.woozy ? 'woozy' : null;
    faceTime = t;
    if (o.panic) {
      // trembling
      x += Math.sin(t * 61) * 1.3;
      y += Math.cos(t * 53) * 0.9;
    }
    if (type === 'macrophage') {
      // o.eat: the lunge in progress. It stretches toward its prey, then wobbles as it chews.
      var eat = o.eat, face = 'smile';
      if (eat) {
        var out = eat.phase === 'out';
        var p = Math.min(1, eat.t / (out ? eat.out : eat.back));
        var ang = Math.abs(eat.cx) + Math.abs(eat.cy) > 1 ? Math.atan2(eat.cy, eat.cx) : aim;
        var s = out ? 0.08 + 0.2 * Math.sin(p * Math.PI) : eat.ate ? 0.16 * (1 - p) * Math.cos(p * 20) : 0;
        ctx.translate(x, y);
        ctx.rotate(ang);
        ctx.scale(1 + s, 1 - s * 0.4);
        ctx.rotate(-ang);
        ctx.translate(-x, -y);
        face = out ? 'wide' : !eat.ate ? 'smile' : Math.sin(p * 26) > 0 ? 'flat' : 'open';
      }
      blob(ctx, x, y, r, 5, 0.11, t * 1.6);
      paint(ctx, COLORS.macrophage);
      eyes(ctx, x, y, r, aim);
      mouth(ctx, x, y, r, face);
    } else if (type === 'neutrophil') {
      neutrophilGuy(ctx, x, y + r * 0.12, r * 0.72, { state: 'idle', time: t, dir: aim });
    } else if (type === 'mast') {
      mastBody(ctx, x, y, r, t, aim, 0);
    } else if (type === 'eosinophil') {
      eosinophilBody(ctx, x, y, r, t, aim, o.busy);
    } else if (type === 'nk') {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      paint(ctx, COLORS.nk);
      ctx.fillStyle = '#8f2018';
      for (var k = 0; k < 5; k++) {
        ctx.beginPath();
        ctx.arc(x + Math.cos(k * 1.3 + 2.4) * r * 0.62, y + r * 0.3 + Math.sin(k * 2.1) * r * 0.3, r * 0.1, 0, TAU);
        ctx.fill();
      }
      eyes(ctx, x, y, r, aim, 'angry');
    } else if (type === 'dc') {
      ctx.beginPath();
      var arms = 7;
      for (var j = 0; j < arms * 2; j++) {
        var ang = (j / (arms * 2)) * TAU + Math.sin(t * 1.2 + j) * 0.06;
        var rad = j % 2 === 0 ? r * 1.25 : r * 0.62;
        var px = x + Math.cos(ang) * rad, py = y + Math.sin(ang) * rad;
        if (j === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      paint(ctx, COLORS.dc);
      eyes(ctx, x, y, r * 0.8, aim);
      mouth(ctx, x, y, r * 0.8, 'smile');
    } else if (type === 'helperT') {
      stubs(ctx, x, y, r, 8, t * 0.4);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      paint(ctx, COLORS.helperT);
      eyes(ctx, x, y, r, aim);
      mouth(ctx, x, y, r, 'smile');
    } else if (type === 'bcell') {
      var rr = o.plasma ? r * 1.08 : r;
      for (var m = 0; m < 6; m++) {
        var aa = (m / 6) * TAU + t * 0.3;
        antibodyY(ctx, x + Math.cos(aa) * rr, y + Math.sin(aa) * rr, aa, 8, COLORS.antibody, 2.2);
      }
      ctx.beginPath();
      if (o.plasma) ctx.ellipse(x, y, rr * 1.08, rr * 0.92, 0, 0, TAU); else ctx.arc(x, y, rr, 0, TAU);
      paint(ctx, o.plasma ? '#ffe08a' : COLORS.bcell);
      eyes(ctx, x, y, r, aim);
      mouth(ctx, x, y, r, 'smile');
    } else if (type === 'killerT') {
      stubs(ctx, x, y, r, 8, -t * 0.4);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      paint(ctx, COLORS.killerT);
      eyes(ctx, x, y, r, aim, o.sniper ? 'sniper' : 'angry');
      mouth(ctx, x, y, r, o.sniper ? 'flat' : 'frown');
    }
    if (o.panic) {
      // sweat flying off
      for (var d = 0; d < 4; d++) {
        var dp = (t * 1.7 + d * 0.25) % 1, da = -Math.PI / 2 + (d - 1.5) * 0.55;
        var dx = x + Math.cos(da) * r * (0.95 + dp * 0.9), dy = y + Math.sin(da) * r * (0.95 + dp * 0.9) + dp * dp * 5;
        ctx.globalAlpha = 1 - dp;
        ctx.beginPath();
        ctx.moveTo(dx, dy - 3.2);
        ctx.quadraticCurveTo(dx + 2.6, dy + 1, dx, dy + 2.4);
        ctx.quadraticCurveTo(dx - 2.6, dy + 1, dx, dy - 3.2);
        ctx.fillStyle = '#bfe6ff';
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = INK;
        ctx.stroke();
      }
    }
    faceOverride = null;
    ctx.restore();
  };

  // ---------------------------------------------------------------- invaders

  function spikes(ctx, x, y, r, n, len, phase, knob) {
    ctx.strokeStyle = INK;
    ctx.fillStyle = INK;
    ctx.lineWidth = 1.6;
    for (var i = 0; i < n; i++) {
      var a = phase + (i / n) * TAU;
      var c = Math.cos(a), s = Math.sin(a);
      ctx.beginPath();
      ctx.moveTo(x + c * r, y + s * r);
      ctx.lineTo(x + c * (r + len), y + s * (r + len));
      ctx.stroke();
      if (knob) {
        ctx.beginPath();
        ctx.arc(x + c * (r + len), y + s * (r + len), knob, 0, TAU);
        ctx.fill();
      }
    }
  }

  function virusBody(ctx, x, y, r, antigen, phase, shade) {
    var A = CTD.ANTIGENS[antigen];
    spikes(ctx, x, y, r, antigen === 'hiv' ? 8 : 9, r * 0.42, phase, antigen === 'hiv' ? r * 0.2 : r * 0.13);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    paint(ctx, shade || A.color, 2);
    if (antigen === 'hiv') {
      // the cone-shaped core HIV is known for
      ctx.beginPath();
      ctx.moveTo(x - r * 0.45, y + r * 0.45);
      ctx.lineTo(x + r * 0.1, y - r * 0.55);
      ctx.lineTo(x + r * 0.5, y - r * 0.2);
      ctx.closePath();
      ctx.fillStyle = A.dark;
      ctx.fill();
    } else if (r >= 7) {
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(x - r * 0.33, y - r * 0.08, r * 0.13, 0, TAU);
      ctx.arc(x + r * 0.33, y - r * 0.08, r * 0.13, 0, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x - r * 0.58, y - r * 0.42);
      ctx.lineTo(x - r * 0.14, y - r * 0.2);
      ctx.moveTo(x + r * 0.58, y - r * 0.42);
      ctx.lineTo(x + r * 0.14, y - r * 0.2);
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }

  function cellBody(ctx, x, y, r, antigen, phase, boss) {
    var A = CTD.ANTIGENS[antigen];
    var parts = boss ? [[-0.42, -0.22, 0.66], [0.42, -0.2, 0.62], [-0.2, 0.36, 0.64], [0.36, 0.34, 0.6]] : [[0, 0, 1]];
    var i, p;
    // outline pass then fill pass, so overlapping lobes merge into one shape
    for (i = 0; i < parts.length; i++) {
      p = parts[i];
      blob(ctx, x + p[0] * r, y + p[1] * r, p[2] * r, 6, 0.05, phase + i);
      ctx.lineWidth = 6;
      ctx.strokeStyle = INK;
      ctx.stroke();
    }
    for (i = 0; i < parts.length; i++) {
      p = parts[i];
      blob(ctx, x + p[0] * r, y + p[1] * r, p[2] * r, 6, 0.05, phase + i);
      ctx.fillStyle = '#f4c3a6';
      ctx.fill();
    }
    for (i = 0; i < parts.length; i++) {
      p = parts[i];
      var cx = x + p[0] * r, cy = y + p[1] * r, cr = p[2] * r;
      ctx.beginPath();
      ctx.arc(cx - cr * 0.25, cy + cr * 0.2, cr * 0.3, 0, TAU);
      ctx.fillStyle = '#c9788a';
      ctx.fill();
      // the viruses being built inside
      for (var k = 0; k < 3; k++) {
        var a = phase * 0.7 + k * 2.1 + i;
        var vx = cx + Math.cos(a) * cr * 0.5, vy = cy + Math.sin(a) * cr * 0.45;
        ctx.beginPath();
        ctx.arc(vx, vy, Math.max(2.5, cr * 0.16), 0, TAU);
        ctx.fillStyle = A.color;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = A.dark;
        ctx.stroke();
      }
    }
    if (!boss) {
      // dizzy face
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.8;
      ctx.lineCap = 'round';
      for (var s = -1; s <= 1; s += 2) {
        var ex = x + s * r * 0.34, ey = y - r * 0.3, q = r * 0.12;
        ctx.beginPath();
        ctx.moveTo(ex - q, ey - q); ctx.lineTo(ex + q, ey + q);
        ctx.moveTo(ex + q, ey - q); ctx.lineTo(ex - q, ey + q);
        ctx.stroke();
      }
    }
  }

  // ---- bacteria

  // A small scowling face, `s` across.
  function scowl(ctx, x, y, s, eye) {
    ctx.fillStyle = eye || INK;
    ctx.beginPath();
    ctx.arc(x - s * 0.33, y - s * 0.02, s * 0.15, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x + s * 0.33, y - s * 0.02, s * 0.15, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x - s * 0.62, y - s * 0.42);
    ctx.lineTo(x - s * 0.12, y - s * 0.17);
    ctx.moveTo(x + s * 0.62, y - s * 0.42);
    ctx.lineTo(x + s * 0.12, y - s * 0.17);
    ctx.lineWidth = Math.max(1.3, s * 0.12);
    ctx.strokeStyle = INK;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  // A rod with rounded ends, `len` long and `w` thick, pointing along `ang`.
  function rod(ctx, x, y, len, w, ang) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.roundRect(-len / 2, -w / 2, len, w, w / 2);
    ctx.restore();
  }

  // A set of balls merged into one outlined shape. parts: [x, y, radius] in pixels.
  function balls(ctx, parts, fill, lw) {
    var i;
    ctx.beginPath();
    for (i = 0; i < parts.length; i++) {
      ctx.moveTo(parts[i][0] + parts[i][2], parts[i][1]);
      ctx.arc(parts[i][0], parts[i][1], parts[i][2], 0, TAU);
    }
    ctx.lineWidth = lw * 2;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  // The parasitic worm: a long ringed body. pts: points along it from the head back,
  // evenly spaced. r: half its thickness.
  function wormBody(ctx, pts, r, phase, antigen) {
    var A = CTD.ANTIGENS[antigen], n = pts.length, i, k;
    var out = [];
    for (i = 0; i < n; i++) {
      var a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      var len = CTD.dist(a.x, a.y, b.x, b.y) || 1;
      var f = i / (n - 1);
      // a slow wriggle that grows toward the tail; the tail tapers
      var sway = Math.sin(i * 0.55 - phase * 1.2) * r * 0.22 * Math.min(1, f * 3);
      out.push({
        x: pts[i].x - ((b.y - a.y) / len) * sway, y: pts[i].y + ((b.x - a.x) / len) * sway,
        nx: -(b.y - a.y) / len, ny: (b.x - a.x) / len,
        r: r * (i < 2 ? 0.92 + i * 0.04 : f > 0.7 ? 1 - (f - 0.7) * 2.1 : 1)
      });
    }
    ctx.save();
    ctx.lineCap = 'round';
    for (k = 0; k < 2; k++) {
      ctx.fillStyle = k ? A.color : INK;
      ctx.beginPath();
      for (i = n - 1; i >= 0; i--) {
        ctx.moveTo(out[i].x + out[i].r, out[i].y);
        ctx.arc(out[i].x, out[i].y, out[i].r + (k ? 0 : 2.6), 0, TAU);
      }
      ctx.fill();
    }
    // rings
    ctx.strokeStyle = A.dark;
    ctx.globalAlpha *= 0.4;
    ctx.lineWidth = Math.max(1, r * 0.09);
    ctx.beginPath();
    for (i = 3; i < n - 1; i += 2) {
      ctx.moveTo(out[i].x + out[i].nx * out[i].r * 0.82, out[i].y + out[i].ny * out[i].r * 0.82);
      ctx.lineTo(out[i].x - out[i].nx * out[i].r * 0.82, out[i].y - out[i].ny * out[i].r * 0.82);
    }
    ctx.stroke();
    ctx.globalAlpha /= 0.4;
    // head: a scowl and a round mouth full of teeth
    var h = out[0], ang = Math.atan2(out[0].y - out[1].y, out[0].x - out[1].x);
    ctx.translate(h.x, h.y);
    ctx.rotate(ang + Math.PI / 2);
    scowl(ctx, 0, r * 0.28, r * 0.95);
    ctx.beginPath();
    ctx.arc(0, -r * 0.42, r * 0.36, 0, TAU);
    paint(ctx, '#5a1f2a', Math.max(1.4, r * 0.1));
    ctx.fillStyle = '#fff';
    for (i = 0; i < 6; i++) {
      var ta = (i / 6) * TAU + phase * 0.4;
      ctx.beginPath();
      ctx.arc(Math.cos(ta) * r * 0.25, -r * 0.42 + Math.sin(ta) * r * 0.25, r * 0.075, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  // o: { ang (direction of travel), divide (E. coli: 0..1 toward its next split),
  //      needle: { x, y } (plague: the cell it has stabbed) }
  function bacteriaBody(ctx, type, x, y, r, phase, o) {
    var A = CTD.ANTIGENS[CTD.ENEMIES[type].antigen];
    var ang = o.ang === undefined ? -0.45 : o.ang;
    var c = Math.cos(ang), s = Math.sin(ang), i, parts;
    if (type === 'staph') {
      // a bunch of golden grapes
      var lay = [[0, 0, 0.5], [0.6, 0.08, 0.4], [0.16, 0.6, 0.4], [-0.52, 0.4, 0.4], [-0.6, -0.26, 0.4], [0.02, -0.62, 0.4], [0.56, -0.5, 0.34]];
      parts = lay.map(function (p, k) {
        var w = k ? Math.sin(phase * 0.9 + k * 1.7) * 0.05 : 0;
        return [x + (p[0] + w) * r, y + (p[1] - w) * r, p[2] * r];
      });
      balls(ctx, parts, A.color, 1.6);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      for (i = 0; i < parts.length; i++) {
        ctx.beginPath();
        ctx.arc(parts[i][0] - parts[i][2] * 0.35, parts[i][1] - parts[i][2] * 0.38, parts[i][2] * 0.26, 0, TAU);
        ctx.fill();
      }
      scowl(ctx, x, y + r * 0.04, r * 0.62);
    } else if (type === 'strep') {
      // a wriggling chain; the head leads
      parts = [];
      for (i = -2; i <= 2; i++) {
        var wig = Math.sin(phase * 1.3 + i * 1.1) * r * 0.13;
        parts.push([x + c * i * r * 0.5 - s * wig, y + s * i * r * 0.5 + c * wig, r * (i === 2 ? 0.44 : 0.34)]);
      }
      balls(ctx, parts, A.color, 1.6);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
      for (i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.arc(parts[i][0] - parts[i][2] * 0.3, parts[i][1] - parts[i][2] * 0.35, parts[i][2] * 0.28, 0, TAU);
        ctx.fill();
      }
      scowl(ctx, parts[4][0], parts[4][1] + r * 0.03, r * 0.56);
    } else if (type === 'ecoli') {
      // a rod with whip-like flagella trailing behind and short hairs (pili) on its sides
      var len = r * 2.2, wid = r * 1.12, bx = x - c * len * 0.46, by = y - s * len * 0.46;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.5;
      ctx.lineCap = 'round';
      for (i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.moveTo(bx, by);
        for (var q = 1; q <= 8; q++) {
          var along = q * r * 0.17, side = Math.sin(phase * 2.2 + q * 0.9 + i) * r * 0.16 + i * q * r * 0.05;
          ctx.lineTo(bx - c * along - s * side, by - s * along + c * side);
        }
        ctx.stroke();
      }
      for (i = -3; i <= 3; i++) {
        for (var sd = -1; sd <= 1; sd += 2) {
          var hx = x + c * i * len * 0.11, hy = y + s * i * len * 0.11;
          ctx.beginPath();
          ctx.moveTo(hx - s * sd * wid * 0.45, hy + c * sd * wid * 0.45);
          ctx.lineTo(hx - s * sd * (wid * 0.5 + r * 0.22), hy + c * sd * (wid * 0.5 + r * 0.22));
          ctx.stroke();
        }
      }
      var pinch = Math.max(0, ((o.divide || 0) - 0.6) / 0.4);
      if (pinch > 0) {
        // about to split: two short rods pulling apart
        var half = len * (0.52 + 0.06 * pinch), off = len * (0.24 + 0.1 * pinch);
        rod(ctx, x - c * off, y - s * off, half, wid, ang);
        ctx.lineWidth = 3.2; ctx.strokeStyle = INK; ctx.stroke();
        rod(ctx, x + c * off, y + s * off, half, wid, ang);
        ctx.stroke();
        ctx.fillStyle = A.color;
        ctx.fill();
        rod(ctx, x - c * off, y - s * off, half, wid, ang);
        ctx.fill();
        scowl(ctx, x + c * off, y + s * off, r * 0.6);
      } else {
        rod(ctx, x, y, len, wid, ang);
        paint(ctx, A.color, 1.6);
        scowl(ctx, x + c * len * 0.16, y + s * len * 0.16, r * 0.66);
      }
    } else if (type === 'tb') {
      // a thin rod in a thick waxy coat
      var tl = r * 2.5, tw = r * 0.92;
      rod(ctx, x, y, tl, tw, ang);
      paint(ctx, '#efe3b5', 1.8);
      rod(ctx, x, y, tl - r * 0.42, tw - r * 0.42, ang);
      ctx.fillStyle = A.color;
      ctx.fill();
      ctx.lineWidth = 1.1;
      ctx.strokeStyle = A.dark;
      ctx.stroke();
      ctx.fillStyle = A.dark;
      for (i = -2; i <= 0; i++) {
        ctx.beginPath();
        ctx.arc(x + c * (i * tl * 0.2 - tl * 0.02), y + s * (i * tl * 0.2 - tl * 0.02), r * 0.1, 0, TAU);
        ctx.fill();
      }
      scowl(ctx, x + c * tl * 0.24, y + s * tl * 0.24, r * 0.5);
    } else if (type === 'plague') {
      // a fat dark rod with darker ends (the "safety pin" look), glowing eyes and a needle
      var pl = r * 2.25, pw = r * 1.3;
      var fx = x + c * pl * 0.5, fy = y + s * pl * 0.5;
      // the needle: resting it points ahead; stabbing it reaches all the way to its victim
      var nx = fx + c * r * 1.05, ny = fy + s * r * 1.05;
      if (o.needle) { nx = o.needle.x; ny = o.needle.y; }
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x + c * pl * 0.3, y + s * pl * 0.3);
      ctx.lineTo(nx, ny);
      ctx.strokeStyle = INK; ctx.lineWidth = Math.max(3.4, r * 0.2); ctx.stroke();
      ctx.strokeStyle = '#d5dbe3'; ctx.lineWidth = Math.max(1.4, r * 0.08); ctx.stroke();
      if (o.needle) {
        // what it is pumping in
        var nl = CTD.dist(fx, fy, nx, ny), na = Math.atan2(ny - fy, nx - fx);
        for (i = 0; i < 3; i++) {
          var np = (phase * 0.5 + i / 3) % 1;
          ctx.beginPath();
          ctx.arc(fx + Math.cos(na) * nl * np, fy + Math.sin(na) * nl * np, 2.6, 0, TAU);
          ctx.fillStyle = '#b06cff';
          ctx.fill();
          ctx.lineWidth = 1; ctx.strokeStyle = INK; ctx.stroke();
        }
      }
      rod(ctx, x, y, pl, pw, ang);
      paint(ctx, A.color, 2.2);
      ctx.save();
      rod(ctx, x, y, pl, pw, ang);
      ctx.clip();
      ctx.fillStyle = A.dark;
      for (i = -1; i <= 1; i += 2) {
        ctx.beginPath();
        ctx.arc(x + c * i * pl * 0.52, y + s * i * pl * 0.52, pw * 0.56, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
      rod(ctx, x, y, pl, pw, ang);
      ctx.lineWidth = 2.2; ctx.strokeStyle = INK; ctx.stroke();
      // the hub where the needle leaves the body
      ctx.beginPath();
      ctx.arc(x + c * pl * 0.47, y + s * pl * 0.47, r * 0.2, 0, TAU);
      paint(ctx, '#9aa3b0', 1.5);
      var ex = x + c * pl * 0.08, ey = y + s * pl * 0.08;
      ctx.beginPath();
      ctx.arc(ex - r * 0.3, ey - r * 0.02, r * 0.2, 0, TAU);
      ctx.arc(ex + r * 0.3, ey - r * 0.02, r * 0.2, 0, TAU);
      ctx.fillStyle = '#ffe14a';
      ctx.fill();
      scowl(ctx, ex, ey, r * 0.9);
      ctx.beginPath();
      ctx.moveTo(ex - r * 0.28, ey + r * 0.34);
      ctx.lineTo(ex - r * 0.14, ey + r * 0.26);
      ctx.lineTo(ex, ey + r * 0.34);
      ctx.lineTo(ex + r * 0.14, ey + r * 0.26);
      ctx.lineTo(ex + r * 0.28, ey + r * 0.34);
      ctx.lineWidth = 1.5; ctx.strokeStyle = INK; ctx.lineJoin = 'round'; ctx.stroke();
    }
  }

  // o: { phase, shieldFrac, tagged, hpFrac, ang, divide, needle }
  Draw.enemy = function (ctx, type, x, y, o) {
    o = o || {};
    var def = CTD.ENEMIES[type];
    var r = o.r || def.radius, phase = o.phase || 0;
    ctx.save();
    if (def.kind === 'parasite') {
      // o.trail: where its body lies, from the head back. Without one (icons) it
      // is drawn curled in an S, centred on (x, y).
      var trail = o.trail, half = r; // fatter than the vessel: it bulges the walls
      if (!trail) {
        trail = [];
        half = r * 0.42;
        for (var w = 0; w <= 26; w++) {
          var wf = w / 26;
          trail.push({ x: x + r * 1.5 - wf * r * 3, y: y - r * 0.2 + Math.sin(wf * 6.6 + 0.4) * r * 0.75 });
        }
      }
      wormBody(ctx, trail, half, phase, def.antigen);
      if (o.marked) crosshair(ctx, x, y, r + 9 + Math.sin(phase * 2) * 1.5, phase * 0.5, '#ffb020', 3);
    } else if (def.kind === 'bacteria') {
      bacteriaBody(ctx, type, x, y, r, phase, o);
    } else if (def.kind === 'cell') {
      if (def.detect <= 0 && !o.tagged) ctx.globalAlpha *= 0.6;
      cellBody(ctx, x, y, r, def.antigen, phase, def.boss);
    } else {
      if (def.detect <= 0 && !o.tagged) ctx.globalAlpha *= 0.45; // stealth: hard to see
      var shade = type === 'commonFast' ? '#a5e08a' : type === 'commonTough' ? '#3f8f2a' : null;
      virusBody(ctx, x, y, r, def.antigen, phase * 0.5, shade);
      if (def.shield && (o.shieldFrac === undefined || o.shieldFrac > 0)) {
        // stolen membrane + sugar shield
        ctx.beginPath();
        ctx.arc(x, y, r * 1.62, 0, TAU);
        ctx.fillStyle = 'rgba(255, 200, 215, 0.2)';
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = 'rgba(214, 92, 130, ' + (0.35 + 0.65 * (o.shieldFrac === undefined ? 1 : o.shieldFrac)) + ')';
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    if (o.tagged) {
      for (var i = 0; i < 3; i++) {
        var a = phase * 0.3 + (i / 3) * TAU;
        antibodyY(ctx, x + Math.cos(a) * (r + 9), y + Math.sin(a) * (r + 9), a + Math.PI, 7, COLORS.antibody, 1.8);
      }
    }
    if (o.hpFrac !== undefined && o.hpFrac < 1) {
      var w = r * 1.8;
      ctx.fillStyle = INK;
      ctx.fillRect(x - w / 2 - 1, y - r - 12, w + 2, 6);
      ctx.fillStyle = o.hpFrac > 0.5 ? '#6cc04a' : o.hpFrac > 0.25 ? '#f0b429' : '#e2574c';
      ctx.fillRect(x - w / 2, y - r - 11, w * Math.max(0, o.hpFrac), 4);
    }
    ctx.restore();
  };

  // ---------------------------------------------------------------- icons

  // Pictures for briefing cards, the shop and the encyclopedia. art: ['tower'|'enemy', type] or [name]
  Draw.art = function (ctx, art, cx, cy, size) {
    var kind = art[0], s = size / 2;
    if (kind === 'tower') {
      Draw.tower(ctx, art[1], cx, cy, s * 0.62, { t: 1 });
    } else if (kind === 'enemy') {
      var def = CTD.ENEMIES[art[1]];
      var scale = def.kind === 'cell' ? (def.boss ? 0.62 : 0.72) : def.kind === 'parasite' ? 0.56 : def.kind === 'bacteria' ? ({ staph: 0.6, ecoli: 0.46, strep: 0.5, tb: 0.58, plague: 0.46 })[art[1]] : 0.5;
      Draw.enemy(ctx, art[1], cx, cy, { r: s * scale, phase: 1 });
    } else if (kind === 'fever') {
      ctx.lineWidth = 3; ctx.strokeStyle = INK;
      ctx.beginPath();
      ctx.roundRect(cx - s * 0.14, cy - s * 0.75, s * 0.28, s * 1.1, s * 0.14);
      paint(ctx, '#fff');
      ctx.fillStyle = '#e2574c';
      ctx.fillRect(cx - s * 0.06, cy - s * 0.4, s * 0.12, s * 0.8);
      ctx.beginPath();
      ctx.arc(cx, cy + s * 0.5, s * 0.28, 0, TAU);
      paint(ctx, '#e2574c');
    } else if (kind === 'vaccine') {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-Math.PI / 4);
      ctx.beginPath();
      ctx.rect(-s * 0.45, -s * 0.16, s * 0.75, s * 0.32);
      paint(ctx, '#d9f3ff');
      ctx.fillStyle = '#58b7e8';
      ctx.fillRect(-s * 0.1, -s * 0.12, s * 0.38, s * 0.24);
      ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(s * 0.3, 0); ctx.lineTo(s * 0.78, 0);
      ctx.moveTo(-s * 0.45, 0); ctx.lineTo(-s * 0.72, 0);
      ctx.moveTo(-s * 0.72, -s * 0.2); ctx.lineTo(-s * 0.72, s * 0.2);
      ctx.stroke();
      ctx.restore();
    } else if (kind === 'serum') {
      ctx.beginPath();
      ctx.roundRect(cx - s * 0.32, cy - s * 0.45, s * 0.64, s * 1.05, s * 0.12);
      paint(ctx, '#fff6d6');
      ctx.beginPath();
      ctx.rect(cx - s * 0.22, cy - s * 0.68, s * 0.44, s * 0.24);
      paint(ctx, '#b0b7c3');
      antibodyY(ctx, cx, cy + s * 0.42, -Math.PI / 2, s * 0.62, COLORS.antibody, 3);
    } else if (kind === 'art') {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-0.6);
      ctx.beginPath();
      ctx.roundRect(-s * 0.7, -s * 0.28, s * 1.4, s * 0.56, s * 0.28);
      paint(ctx, '#fff');
      ctx.save();
      ctx.clip();
      ctx.fillStyle = '#e0457b';
      ctx.fillRect(-s * 0.7, -s * 0.3, s * 0.7, s * 0.6);
      ctx.restore();
      ctx.beginPath();
      ctx.roundRect(-s * 0.7, -s * 0.28, s * 1.4, s * 0.56, s * 0.28);
      ctx.lineWidth = 3; ctx.strokeStyle = INK; ctx.stroke();
      ctx.restore();
    } else if (kind === 'abx') {
      // a two-colour capsule and a round tablet
      ctx.save();
      ctx.translate(cx - s * 0.08, cy - s * 0.1);
      ctx.rotate(-0.6);
      ctx.beginPath();
      ctx.roundRect(-s * 0.62, -s * 0.25, s * 1.24, s * 0.5, s * 0.25);
      paint(ctx, '#fff');
      ctx.save();
      ctx.clip();
      ctx.fillStyle = '#2bb3a3';
      ctx.fillRect(0, -s * 0.3, s * 0.7, s * 0.6);
      ctx.restore();
      ctx.beginPath();
      ctx.roundRect(-s * 0.62, -s * 0.25, s * 1.24, s * 0.5, s * 0.25);
      ctx.lineWidth = 3; ctx.strokeStyle = INK; ctx.stroke();
      ctx.restore();
      ctx.beginPath();
      ctx.arc(cx + s * 0.4, cy + s * 0.46, s * 0.27, 0, TAU);
      paint(ctx, '#ffe08a');
      ctx.beginPath();
      ctx.moveTo(cx + s * 0.22, cy + s * 0.46);
      ctx.lineTo(cx + s * 0.58, cy + s * 0.46);
      ctx.lineWidth = 2; ctx.stroke();
    } else if (kind === 'antigens') {
      var n = CTD.ANTIGEN_ORDER.length, cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols);
      var gap = (s * 1.7) / cols;
      CTD.ANTIGEN_ORDER.forEach(function (a, i) {
        ctx.beginPath();
        ctx.arc(cx + ((i % cols) - (cols - 1) / 2) * gap, cy + (Math.floor(i / cols) - (rows - 1) / 2) * gap, gap * 0.34, 0, TAU);
        paint(ctx, CTD.ANTIGENS[a].color, 2.5);
      });
    }
  };

  // Fill a small <canvas> element with a picture (shop buttons, cards).
  Draw.icon = function (canvas, art, size) {
    var k = Math.min(3, (globalThis.devicePixelRatio || 1) * 1.5);
    canvas.width = size * k;
    canvas.height = size * k;
    canvas.style.width = size + 'px';
    canvas.style.height = size + 'px';
    var ctx = canvas.getContext('2d');
    ctx.setTransform(k, 0, 0, k, 0, 0);
    Draw.art(ctx, art, size / 2, size / 2, size);
  };

  // ---------------------------------------------------------------- map

  function tracePath(ctx, path) {
    ctx.beginPath();
    path.pts.forEach(function (p, i) {
      if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
    });
  }

  Draw.buildMap = function (path) {
    var k = 2;
    mapPath = path;
    mapCanvas = document.createElement('canvas');
    mapCanvas.width = CTD.W * k;
    mapCanvas.height = CTD.H * k;
    var ctx = mapCanvas.getContext('2d');
    ctx.setTransform(k, 0, 0, k, 0, 0);
    var rng = CTD.makeRng(42);

    // tissue: a pavement of soft pink cells
    ctx.fillStyle = '#f9cfc4';
    ctx.fillRect(0, 0, CTD.W, CTD.H);
    for (var gy = -20; gy < CTD.H + 40; gy += 46) {
      for (var gx = -20; gx < CTD.W + 40; gx += 52) {
        var x = gx + (rng() - 0.5) * 22 + ((gy / 46) % 2 ? 26 : 0), y = gy + (rng() - 0.5) * 18;
        blob(ctx, x, y, 24 + rng() * 6, 5, 0.08, rng() * 6);
        ctx.fillStyle = rng() < 0.5 ? '#fbd9cf' : '#f7c8bc';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#eeb3a6';
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x + (rng() - 0.5) * 10, y + (rng() - 0.5) * 10, 5 + rng() * 2, 0, TAU);
        ctx.fillStyle = '#f1b5a8';
        ctx.fill();
      }
    }

    // the blood vessel
    var w = CTD.MAP.vesselHalfWidth * 2;
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'round';
    tracePath(ctx, path);
    ctx.strokeStyle = INK; ctx.lineWidth = w + 12; ctx.stroke();
    ctx.strokeStyle = '#a8202f'; ctx.lineWidth = w + 6; ctx.stroke();
    ctx.strokeStyle = '#d9434e'; ctx.lineWidth = w - 2; ctx.stroke();
    ctx.strokeStyle = '#e8666c'; ctx.lineWidth = w - 22; ctx.stroke();

    // red blood cells drifting along
    var tmp = {};
    for (var d = 30; d < path.length; d += 70 + rng() * 60) {
      CTD.Path.posAt(path, d, tmp);
      var ox = (rng() - 0.5) * 20, oy = (rng() - 0.5) * 20;
      ctx.beginPath();
      ctx.ellipse(tmp.x + ox, tmp.y + oy, 8, 6, rng() * 3, 0, TAU);
      ctx.fillStyle = '#c93040';
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(tmp.x + ox, tmp.y + oy, 3.5, 2.5, 0, 0, TAU);
      ctx.fillStyle = '#b02535';
      ctx.fill();
    }

    // labels
    function label(text, x, y, align) {
      ctx.font = font(15);
      ctx.textAlign = align;
      ctx.lineWidth = 5;
      ctx.strokeStyle = INK;
      ctx.lineJoin = 'round';
      ctx.strokeText(text, x, y);
      ctx.fillStyle = '#fff';
      ctx.fillText(text, x, y);
    }
    label('ENTRY', 8, 68, 'left');
    label('VITAL ORGANS', CTD.W - 8, 492, 'right');
  };

  // ---------------------------------------------------------------- effects

  Draw.fx = function (e) { effects.push(e); };

  Draw.floatText = function (x, y, text, color, size) {
    effects.push({ kind: 'text', x: x, y: y, text: text, color: color || '#fff', size: size || 13, life: 1, max: 1 });
  };

  Draw.banner = function (text, color) {
    banners.push({ text: text, color: color || '#fff', life: 2.6, max: 2.6 });
    if (banners.length > 3) banners.shift();
  };

  Draw.fever = function () { feverT = 0.7; };

  // Shake the whole playfield for a moment (big explosions).
  Draw.shake = function (amount) { shakeT = 0.4; shakeAmp = Math.max(shakeAmp, amount); };

  Draw.clearFx = function () { effects.length = 0; banners.length = 0; pills.length = 0; feverT = 0; shakeT = 0; shakeAmp = 0; };

  function outlined(ctx, text, x, y, fill, lw) {
    ctx.lineWidth = lw || 4;
    ctx.strokeStyle = INK;
    ctx.lineJoin = 'round';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = fill;
    ctx.fillText(text, x, y);
  }

  function drawEffects(ctx, dt) {
    for (var i = 0; i < effects.length; i++) {
      var e = effects[i];
      e.life -= dt;
      if (e.life <= 0) continue;
      var f = e.life / e.max, p = 1 - f, j, a;
      ctx.save();
      if (e.kind === 'text') {
        ctx.globalAlpha = Math.min(1, f * 2);
        ctx.font = font(e.size);
        ctx.textAlign = 'center';
        // keep the whole word on the playfield, even right at the edge
        var half = ctx.measureText(e.text).width / 2 + 5;
        var tx = half * 2 >= CTD.W ? CTD.W / 2 : Math.max(half, Math.min(CTD.W - half, e.x));
        outlined(ctx, e.text, tx, Math.max(14 * textScale, e.y - p * 26), e.color, 3.5);
      } else if (e.kind === 'pop') {
        ctx.globalAlpha = f;
        ctx.fillStyle = e.color;
        var count = e.n || 6, spread = e.spread || 16, dot = e.size || 2.6;
        for (j = 0; j < count; j++) {
          a = j * (TAU / count) * 1.003 + e.x;
          var fly = spread * (0.55 + 0.45 * ((j * 7) % 5) / 4) * (1 - f * f);
          ctx.beginPath();
          ctx.arc(e.x + Math.cos(a) * fly, e.y + Math.sin(a) * fly, dot * f + 0.5, 0, TAU);
          ctx.fill();
        }
      } else if (e.kind === 'puff') {
        ctx.globalAlpha = f * 0.7;
        ctx.beginPath();
        ctx.arc(e.x, e.y - p * 4, 2 + p * 5, 0, TAU);
        ctx.fillStyle = '#fff6ee';
        ctx.fill();
      } else if (e.kind === 'flash') {
        ctx.globalAlpha = f * (e.alpha || 0.9);
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r * (0.45 + 0.75 * p), 0, TAU);
        ctx.fillStyle = e.color || '#ffffff';
        ctx.fill();
      } else if (e.kind === 'strands') {
        // strings of DNA flung outward
        ctx.globalAlpha = f;
        ctx.strokeStyle = '#a58be0';
        ctx.lineWidth = 2.2;
        ctx.lineCap = 'round';
        for (j = 0; j < 9; j++) {
          a = j * (TAU / 9) + e.x;
          var c = Math.cos(a), s = Math.sin(a);
          var r1 = e.r * (0.15 + 0.6 * (1 - f * f));
          ctx.beginPath();
          for (var q = 0; q <= 6; q++) {
            var rr2 = r1 + (q / 6) * e.r * 0.4;
            var wig = Math.sin(q * 1.6 + j) * 5;
            var px = e.x + c * rr2 - s * wig, py = e.y + s * rr2 + c * wig;
            if (q === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.stroke();
        }
      } else if (e.kind === 'ghost') {
        // the spent neutrophil floats off
        var gx = e.x + Math.sin(p * 9) * 7, gy = e.y - 10 - p * 70;
        ctx.globalAlpha = Math.min(1, f * 2.5) * Math.min(1, p * 6) * 0.85;
        ctx.fillStyle = '#ffffff';
        for (j = -1; j <= 1; j += 2) {
          ctx.beginPath();
          ctx.ellipse(gx + j * 11, gy - 1 + Math.sin(p * 40) * 2, 6, 3.5, j * -0.5, 0, TAU);
          ctx.fill();
          ctx.lineWidth = 1.2;
          ctx.strokeStyle = INK;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(gx, gy, 8, 0, TAU);
        paint(ctx, '#eef8ff', 1.8);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = INK;
        for (j = -1; j <= 1; j += 2) {
          ctx.beginPath();
          ctx.arc(gx + j * 3, gy - 1, 1.8, Math.PI * 1.1, Math.PI * 1.9);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(gx, gy + 1.5, 2.6, Math.PI * 0.15, Math.PI * 0.85);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(gx, gy - 13, 7, 2.6, 0, 0, TAU);
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = '#ffcf33';
        ctx.stroke();
      } else if (e.kind === 'ring') {
        ctx.globalAlpha = f;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r0 + (e.r1 - e.r0) * p, 0, TAU);
        ctx.lineWidth = e.lw || 4;
        ctx.strokeStyle = e.color;
        ctx.stroke();
      } else if (e.kind === 'net') {
        // the sticky net stays on the vessel for as long as it slows things down
        ctx.globalAlpha = Math.min(1, f * 3) * 0.9;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.8;
        var rr = e.r * Math.min(1, 0.3 + (e.max - e.life) * 6);
        for (j = 0; j < 10; j++) {
          a = j * (TAU / 10) + e.x;
          ctx.beginPath();
          ctx.moveTo(e.x, e.y);
          ctx.lineTo(e.x + Math.cos(a) * rr, e.y + Math.sin(a) * rr);
          ctx.stroke();
        }
        for (j = 1; j <= 3; j++) {
          ctx.beginPath();
          ctx.arc(e.x, e.y, (rr * j) / 3, 0, TAU);
          ctx.stroke();
        }
      } else if (e.kind === 'rail') {
        // the killer T-cell's shot: a beam whose rounded nose stops on the target (it hits
        // that one cell and nothing behind it), and the last of the gathered rings flying
        // off the muzzle
        var ra = Math.atan2(e.ty - e.y, e.tx - e.x);
        var len = Math.sqrt((e.tx - e.x) * (e.tx - e.x) + (e.ty - e.y) * (e.ty - e.y)) + (e.r || 0) * 0.35;
        var thick = 0.25 + 0.75 * f;
        ctx.globalAlpha = Math.min(0.9, f * 1.5);
        // it leaves from the muzzle, not from the middle of the cell's face
        var mx = e.x + Math.cos(ra) * 13, my = e.y + Math.sin(ra) * 13;
        len -= 13;
        // blue, with a dark edge like the rest of the art, and a pale (not white) core
        beam(ctx, mx, my, ra, len + 2, 9.5 * thick + 1.6, 'rgba(34, 44, 120, 0.5)');
        beam(ctx, mx, my, ra, len, 9.5 * thick, 'rgba(66, 104, 232, 0.6)');
        beam(ctx, mx, my, ra, len - 5, 5 * thick, '#5f86f2');
        beam(ctx, mx, my, ra, len - 9, 1.9 * thick, '#c3d4ff');
        ctx.strokeStyle = '#a9bdff';
        ctx.lineWidth = 1.8;
        for (j = 0; j < 3; j++) {
          var out = Math.min(1, p * 3.2 + j * 0.12); // they burst outward in the first moments
          ctx.globalAlpha = Math.max(0, 1 - out) * 0.95;
          ctx.beginPath();
          ctx.ellipse(e.x + Math.cos(ra) * (12 + j * 9 + out * 10), e.y + Math.sin(ra) * (12 + j * 9 + out * 10), 2 + out * 4, 5 + out * 13, ra, 0, TAU);
          ctx.stroke();
        }
      } else if (e.kind === 'line') {
        ctx.globalAlpha = f;
        ctx.beginPath();
        ctx.moveTo(e.x, e.y);
        ctx.lineTo(e.tx, e.ty);
        ctx.lineWidth = e.lw || 3;
        ctx.strokeStyle = e.color;
        ctx.lineCap = 'round';
        if (e.dash) ctx.setLineDash(e.dash);
        ctx.stroke();
      } else if (e.kind === 'antibody') {
        var ax = e.x + (e.tx - e.x) * p, ay = e.y + (e.ty - e.y) * p;
        antibodyY(ctx, ax, ay, Math.atan2(e.ty - e.y, e.tx - e.x), 9, COLORS.antibody, 2.2);
      } else if (e.kind === 'blebs') {
        // an infected cell shutting down neatly: it shrinks into small sealed bags
        ctx.globalAlpha = f;
        for (j = 0; j < 7; j++) {
          a = j * 0.9 + e.x;
          ctx.beginPath();
          ctx.arc(e.x + Math.cos(a) * e.r * (0.3 + p * 0.5), e.y + Math.sin(a) * e.r * (0.3 + p * 0.5), e.r * 0.22 * f + 1, 0, TAU);
          ctx.fillStyle = '#f4c3a6';
          ctx.fill();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = INK;
          ctx.stroke();
        }
      }
      ctx.restore();
    }
    effects = effects.filter(function (e) { return e.life > 0; });
  }

  function drawBanners(ctx, dt) {
    var y = 22 / textScale;
    for (var i = 0; i < banners.length; i++) {
      var b = banners[i];
      b.life -= dt;
      if (b.life <= 0) continue;
      ctx.save();
      ctx.globalAlpha = Math.min(1, b.life * 2, (b.max - b.life) * 4);
      ctx.font = font(26);
      ctx.textAlign = 'center';
      // long banners shrink to fit the playfield
      var wide = ctx.measureText(b.text).width, px = 26;
      if (wide > CTD.W - 30) { px = (26 * (CTD.W - 30)) / wide; ctx.font = font(px); }
      // stack downward from the top edge, each line as tall as its own text
      y += px * textScale * 0.85;
      outlined(ctx, b.text, CTD.W / 2, y, b.color, 6);
      y += px * textScale * 0.55;
      ctx.restore();
    }
    banners = banners.filter(function (b) { return b.life > 0; });
  }

  // ---------------------------------------------------------------- frame

  function rangeCircle(ctx, x, y, r, color, dashed) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fillStyle = color.replace('1)', '0.13)');
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = color.replace('1)', '0.75)');
    if (dashed) ctx.setLineDash([6, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function link(ctx, a, b, color, alpha, dashOffset) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineWidth = 3;
    ctx.strokeStyle = color;
    if (dashOffset !== undefined) {
      ctx.setLineDash([7, 6]);
      ctx.lineDashOffset = dashOffset;
    }
    ctx.stroke();
    ctx.restore();
  }

  // The antigen a presenter is handing to a helper right now (first one not yet active).
  function handingOver(p, h) {
    for (var i = 0; i < CTD.ANTIGEN_ORDER.length; i++) {
      var a = CTD.ANTIGEN_ORDER[i];
      if (!h.active[a] && CTD.Adaptive.presents(p, a)) return a;
    }
    return null;
  }

  function drawLinks(ctx, g, time) {
    var i, j, t, a;
    for (i = 0; i < g.towers.length; i++) {
      t = g.towers[i];
      if (t.type === 'dc') {
        // dendritic cells in range of each other: antigen flows along the chain
        for (j = 0; j < t.presenters.length; j++) {
          var from = t.presenters[j];
          a = null;
          for (var q = 0; q < CTD.ANTIGEN_ORDER.length && !a; q++) {
            var an = CTD.ANTIGEN_ORDER[q];
            if (CTD.Adaptive.presents(from, an) && !CTD.Adaptive.presents(t, an)) a = an;
          }
          if (a) link(ctx, from, t, CTD.ANTIGENS[a].color, 0.95, -time * 40);
          else if (from.id < t.id) link(ctx, from, t, '#1d8f7a', 0.4);
        }
      } else if (t.type === 'helperT') {
        for (j = 0; j < t.presenters.length; j++) {
          a = handingOver(t.presenters[j], t);
          if (a) link(ctx, t.presenters[j], t, CTD.ANTIGENS[a].color, 0.95, -time * 40);
          else if (t.presenters[j].type === 'dc') link(ctx, t.presenters[j], t, '#1d8f7a', 0.4);
        }
      } else if (CTD.Adaptive.isEffector(t)) {
        for (j = 0; j < t.helpers.length; j++) {
          var h = t.helpers[j], active = false, teaching = null;
          for (var k = 0; k < CTD.ANTIGEN_ORDER.length; k++) {
            a = CTD.ANTIGEN_ORDER[k];
            if (h.active[a]) { active = true; if (!t.learned[a]) teaching = a; }
          }
          if (teaching) link(ctx, h, t, CTD.ANTIGENS[teaching].color, 0.95, -time * 40);
          else link(ctx, h, t, active ? '#2f6fc4' : '#7d8794', active ? 0.5 : 0.35);
        }
      }
    }
  }

  function towerOpts(g, t, time) {
    var o = { t: time + t.id, aim: t.aim, flash: t.flash };
    if (t.type === 'macrophage') o.eat = t.eat;
    if (t.type === 'bcell') o.plasma = t.levels[3] > 0;
    if (t.type === 'killerT') o.sniper = !!t.lock && t.lock.state !== 'probe';
    if (t.type === 'eosinophil') o.busy = !!t.job;
    o.panic = !!t.stabbedBy;
    o.woozy = !!t.sup;
    return o;
  }

  function drawTowerExtras(ctx, g, t, time) {
    var st = CTD.Adaptive.status(g, t);
    var i;
    if (st) {
      // learned antigens: coloured dots underneath
      var n = st.known.length;
      for (i = 0; i < n; i++) {
        ctx.beginPath();
        ctx.arc(t.x + (i - (n - 1) / 2) * 9, t.y + t.r + 8, 3.6, 0, TAU);
        ctx.fillStyle = CTD.ANTIGENS[st.known[i]].color;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = INK;
        ctx.stroke();
      }
      // training progress ring
      if (st.progressAntigen && st.progress > 0) {
        ctx.beginPath();
        ctx.arc(t.x, t.y, t.r + 5, -Math.PI / 2, -Math.PI / 2 + TAU * Math.min(1, st.progress));
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = CTD.ANTIGENS[st.progressAntigen].color;
        ctx.stroke();
      }
      if (st.state === 'naive' || st.state === 'weak') {
        ctx.font = font(st.state === 'naive' ? 13 : 12);
        ctx.textAlign = 'center';
        outlined(ctx, st.state === 'naive' ? 'zzz' : '25%', t.x + t.r * 0.8, t.y - t.r - 3 + Math.sin(time * 2 + t.id) * 2, st.state === 'naive' ? '#dfe6f2' : '#ffd166', 3);
      }
    }
    if (t.type === 'dc' || t.type === 'macrophage') {
      // antigen it is ready to present
      var ready = CTD.ANTIGEN_ORDER.filter(function (a) { return CTD.Adaptive.presents(t, a); });
      if (t.type === 'dc' || ready.length) {
        for (i = 0; i < ready.length; i++) {
          ctx.beginPath();
          ctx.rect(t.x + (i - (ready.length - 1) / 2) * 9 - 3, t.y + t.r + (t.type === 'dc' ? 9 : 5), 6, 6);
          ctx.fillStyle = CTD.ANTIGENS[ready[i]].color;
          ctx.fill();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = INK;
          ctx.stroke();
        }
      }
    }
    var w = 30, frac, top = t.y - t.r - 13;
    if (t.type === 'helperT' && (t.cd4 < t.s.cd4 || g.seen.hiv)) {
      frac = Math.max(0, t.cd4 / t.s.cd4);
      ctx.fillStyle = INK;
      ctx.fillRect(t.x - w / 2 - 1, top, w + 2, 7);
      ctx.fillStyle = t.drainT > 0 ? (Math.sin(time * 20) > 0 ? '#ff5d8f' : '#ffd1df') : '#7fd0ff';
      ctx.fillRect(t.x - w / 2, top + 1, w * frac, 5);
      top -= 8;
    }
    if (t.hp < t.maxHp) {
      // health: only bacteria (Staph toxins, the plague's needle) take it away
      frac = Math.max(0, t.hp / t.maxHp);
      var hurting = t.hurtT >= CTD.RULES.cellRegenDelay - 0.1;
      ctx.fillStyle = INK;
      ctx.fillRect(t.x - w / 2 - 1, top, w + 2, 7);
      ctx.fillStyle = hurting && Math.sin(time * 20) > 0 ? '#fff' : frac > 0.5 ? '#6cc04a' : frac > 0.25 ? '#f0b429' : '#e2574c';
      ctx.fillRect(t.x - w / 2, top + 1, w * frac, 5);
    }
    if (t.healing) {
      // an eosinophil is healing it: green plus signs drifting up
      ctx.save();
      ctx.lineCap = 'round';
      for (i = 0; i < 2; i++) {
        var hp = (time * 0.7 + i * 0.5 + t.id * 0.37) % 1;
        var hx = t.x + (i ? 1 : -1) * t.r * 0.75, hy = t.y - t.r * 0.2 - hp * 16;
        ctx.globalAlpha = 1 - hp;
        for (var pass = 0; pass < 2; pass++) {
          ctx.strokeStyle = pass ? '#7be36a' : INK;
          ctx.lineWidth = pass ? 2.4 : 4.6;
          ctx.beginPath();
          ctx.moveTo(hx - 3.5, hy); ctx.lineTo(hx + 3.5, hy);
          ctx.moveTo(hx, hy - 3.5); ctx.lineTo(hx, hy + 3.5);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
    if (t.job) {
      // eosinophil: the rocket granule it is building, held overhead
      var jp = Math.min(1, t.job.t / t.s.armTime);
      var jy = t.y - t.r - 15 - jp * 5;
      ctx.beginPath();
      ctx.arc(t.x, jy, 13, -Math.PI / 2, -Math.PI / 2 + TAU * jp);
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#ffb020';
      ctx.stroke();
      rocketGranule(ctx, t.x + Math.sin(time * 70) * jp * 1.2, jy, -Math.PI / 2, 0.45 + 0.4 * jp, false, time);
    }
    if (t.plasmaBoost > 0) {
      // a plasma cell kept busy by an eosinophil: a small pink arrow pointing up
      var bx = t.x + t.r * 0.9, by = t.y - t.r - 2 + Math.sin(time * 5 + t.id) * 2;
      ctx.beginPath();
      ctx.moveTo(bx - 5, by + 4);
      ctx.lineTo(bx + 5, by + 4);
      ctx.lineTo(bx, by - 5);
      ctx.closePath();
      paint(ctx, COLORS.eosinophil, 1.8);
    }
    if (t.sup) {
      // suppressed by a plague cloud: a purple arrow pointing down
      var ax = t.x - t.r * 0.9, ay = t.y - t.r - 4 + Math.sin(time * 5 + t.id) * 2;
      ctx.beginPath();
      ctx.moveTo(ax - 5, ay - 5);
      ctx.lineTo(ax + 5, ay - 5);
      ctx.lineTo(ax, ay + 4);
      ctx.closePath();
      paint(ctx, '#b06cff', 1.8);
    }
  }

  function crosshair(ctx, x, y, r, rot, color, lw) {
    for (var pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = pass ? color : INK;
      ctx.lineWidth = pass ? lw : lw + 2.6;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.stroke();
      ctx.beginPath();
      for (var j = 0; j < 4; j++) {
        var a = rot + (j * TAU) / 4, c = Math.cos(a), s = Math.sin(a);
        ctx.moveTo(x + c * (r - 6), y + s * (r - 6));
        ctx.lineTo(x + c * (r + 7), y + s * (r + 7));
      }
      ctx.stroke();
    }
  }

  // A beam from (x, y) along `ang`: rounded at the back, with a long rounded nose.
  function beam(ctx, x, y, ang, len, half, color) {
    var nose = Math.min(len * 0.5, half * 3.4), body = len - nose;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(0, -half);
    ctx.lineTo(body, -half);
    ctx.bezierCurveTo(body + nose * 0.7, -half, body + nose, -half * 0.5, body + nose, 0);
    ctx.bezierCurveTo(body + nose, half * 0.5, body + nose * 0.7, half, body, half);
    ctx.lineTo(0, half);
    ctx.arc(0, 0, half, Math.PI / 2, Math.PI * 1.5);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }

  // The killer T-cell charging its shot: rings and specks drawn in toward the muzzle.
  // k: 0..1, how far along the charge is.
  function gather(ctx, x, y, ang, k, time) {
    var c = Math.cos(ang), s = Math.sin(ang), j, ph;
    ctx.save();
    ctx.strokeStyle = '#b4c6ff';
    ctx.lineWidth = 2.3;
    for (j = 0; j < 3; j++) {
      ph = (time * 2.4 + j / 3) % 1; // 0 = far out and wide, 1 = pulled in tight
      ctx.globalAlpha = k * Math.min(1, ph * 3) * 0.95;
      ctx.beginPath();
      ctx.ellipse(x + c * (4 + (1 - ph) * 24), y + s * (4 + (1 - ph) * 24), 1.5 + (1 - ph) * 5, 3 + (1 - ph) * 14, ang, 0, TAU);
      ctx.stroke();
    }
    for (j = 0; j < 9; j++) {
      ph = (time * 2 + j * 0.37) % 1;
      var a = ang + (j - 4) * 0.42 + Math.sin(j * 7.1) * 0.3, far = (1 - ph) * (22 + (j % 3) * 9);
      ctx.globalAlpha = k * ph;
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * far, y + Math.sin(a) * far, 1 + ph * 1.3, 0, TAU);
      ctx.fillStyle = j % 2 ? '#cbd8ff' : '#7f9cf5';
      ctx.fill();
    }
    ctx.globalAlpha = k * 0.5;
    ctx.beginPath();
    ctx.arc(x, y, 5 + k * 6, 0, TAU);
    ctx.fillStyle = '#4f74ea';
    ctx.fill();
    ctx.globalAlpha = k * 0.9;
    ctx.beginPath();
    ctx.arc(x, y, 1.5 + k * 3, 0, TAU);
    ctx.fillStyle = '#c3d4ff';
    ctx.fill();
    ctx.restore();
  }

  // A killer T-cell working on its target (see act.killerT in sim/towers.js).
  //   probe : reading the cell's MHC, drawn as a scanner sweeping over it
  //   aim   : laser sight, and a crosshair closing in as the lock builds (CD28)
  //   fire  : crosshair locked and flashing just before the shot
  function drawLock(ctx, t, time) {
    var c = t.lock, e = c.target;
    if (e.dead) return;
    var p = Math.max(0, Math.min(1, c.p)), R = e.radius, j;
    var ang = Math.atan2(e.y - t.y, e.x - t.x);
    var sx = t.x + Math.cos(ang) * t.r * 0.9, sy = t.y + Math.sin(ang) * t.r * 0.9;
    ctx.save();
    ctx.lineCap = 'round';
    if (c.state === 'probe') {
      ctx.setLineDash([3, 6]);
      ctx.lineDashOffset = -time * 60;
      ctx.strokeStyle = 'rgba(210, 240, 255, 0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(e.x, e.y);
      ctx.stroke();
      ctx.setLineDash([]);
      // scanner brackets circling the cell
      for (var pass = 0; pass < 2; pass++) {
        ctx.strokeStyle = pass ? '#dff5ff' : INK;
        ctx.lineWidth = pass ? 2.6 : 5;
        for (j = 0; j < 4; j++) {
          ctx.beginPath();
          ctx.arc(e.x, e.y, R + 6, time * 4 + (j * TAU) / 4, time * 4 + (j * TAU) / 4 + 0.75);
          ctx.stroke();
        }
      }
      // the reader sweeping up and down across it
      var off = Math.sin(time * 10) * R * 0.85;
      var half = Math.sqrt(Math.max(0, R * R - off * off));
      ctx.strokeStyle = 'rgba(150, 235, 255, 0.95)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(e.x - half, e.y + off);
      ctx.lineTo(e.x + half, e.y + off);
      ctx.stroke();
    } else {
      var locked = c.state === 'fire';
      var blink = locked && Math.sin(time * 55) > 0;
      // laser sight: a soft glow with a thin bright line down the middle
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(e.x, e.y);
      ctx.strokeStyle = 'rgba(255, 60, 60, ' + (locked ? 0.45 : 0.22) + ')';
      ctx.lineWidth = locked ? 8 : 5.5;
      ctx.stroke();
      ctx.strokeStyle = locked ? (blink ? '#ffffff' : '#ff2a2a') : 'rgba(255, 40, 40, ' + (0.75 + 0.25 * Math.sin(time * 34)) + ')';
      ctx.lineWidth = locked ? 2.8 : 1.8;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(e.x, e.y, locked ? 3.6 : 2.6, 0, TAU);
      ctx.fillStyle = locked && blink ? '#ffffff' : '#ff2a2a';
      ctx.fill();
      // crosshair: wide and spinning at first, tight and still when locked
      var rr = locked ? R + 4 : R + 4 + (1 - p) * 26;
      var color = locked ? (blink ? '#ffffff' : '#ff2a2a') : mixColor('#ffd94a', '#ff3b30', p);
      crosshair(ctx, e.x, e.y, rr, locked ? 0 : (1 - p) * 3, color, locked ? 3.4 : 2.4);
      // the shot charges up at the muzzle from late in the aim until it fires
      if (locked) gather(ctx, sx, sy, ang, 0.55 + 0.45 * p, time);
      else if (p > 0.55) gather(ctx, sx, sy, ang, ((p - 0.55) / 0.45) * 0.55, time);
    }
    ctx.restore();
  }

  // An NK cell's granule: flying in, then latched on and swelling before it bursts.
  function drawGranule(ctx, s, time) {
    if (s.delay > 0) return;
    ctx.save();
    var r = 4.2, fill = '#8f2018';
    if (s.state === 'fly' || s.state === 'fizzle') {
      if (s.state === 'fizzle') ctx.globalAlpha = Math.max(0, s.timer / 0.35);
      for (var k = 3; k >= 1; k--) {
        ctx.beginPath();
        ctx.arc(s.x - Math.cos(s.dir) * k * 5, s.y - Math.sin(s.dir) * k * 5, r - k * 0.8, 0, TAU);
        ctx.fillStyle = 'rgba(226, 87, 76, ' + (0.5 - k * 0.12) + ')';
        ctx.fill();
      }
    } else {
      var grow = 1 - Math.max(0, s.timer) / s.fuse;
      r += grow * 3;
      if (grow > 0.45 && Math.sin(time * 45) > 0) fill = '#ffffff';
      ctx.beginPath();
      ctx.arc(s.x, s.y, r + 3 + grow * 2, 0, TAU);
      ctx.strokeStyle = 'rgba(255, 90, 70, ' + (0.35 + 0.5 * grow) + ')';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(s.x, s.y, r, 0, TAU);
    paint(ctx, fill, 1.8);
    ctx.beginPath();
    ctx.arc(s.x - r * 0.3, s.y - r * 0.3, r * 0.28, 0, TAU);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.fill();
    ctx.restore();
  }

  // Strep tunnels: a raw channel through the tissue, open to the vessel at each end
  // it has reached. A healing tunnel is two stubs with a pale scar between them.
  function drawTunnels(ctx, g, time) {
    var LAYERS = [[30, 24, INK], [24, 17, '#a8323f'], [17, 17, '#cf525a'], [7, 17, '#e58080']];
    for (var i = 0; i < g.tunnels.length; i++) {
      var tn = g.tunnels[i];
      if (tn.dead) continue;
      var c = Math.cos(tn.ang), s = Math.sin(tn.ang), mid = tn.len / 2;
      var segs = tn.state === 'heal' ? [[0, mid - tn.heal, true, false], [mid + tn.heal, tn.len, false, true]] :
        [[0, tn.state === 'open' ? tn.len : tn.dug, true, tn.state === 'open']];
      if (tn.state === 'heal') {
        ctx.beginPath();
        ctx.moveTo(tn.ax + c * 24, tn.ay + s * 24);
        ctx.lineTo(tn.bx - c * 24, tn.by - s * 24);
        ctx.setLineDash([3, 7]);
        ctx.lineCap = 'round';
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(255, 244, 238, 0.75)';
        ctx.stroke();
        ctx.setLineDash([]);
      }
      for (var L = 0; L < LAYERS.length; L++) {
        var lw = LAYERS[L][0], inset = LAYERS[L][1];
        ctx.fillStyle = ctx.strokeStyle = LAYERS[L][2];
        ctx.lineWidth = lw;
        ctx.lineCap = 'butt';
        for (var k = 0; k < segs.length; k++) {
          var a = segs[k][2] ? Math.max(segs[k][0], inset) : segs[k][0];
          var b = segs[k][3] ? Math.min(segs[k][1], tn.len - inset) : segs[k][1];
          if (b - a < 0.5) continue;
          ctx.beginPath();
          ctx.moveTo(tn.ax + c * a, tn.ay + s * a);
          ctx.lineTo(tn.ax + c * b, tn.ay + s * b);
          ctx.stroke();
          // a rounded end wherever the tunnel stops in the tissue
          if (!segs[k][2]) { ctx.beginPath(); ctx.arc(tn.ax + c * a, tn.ay + s * a, lw / 2, 0, TAU); ctx.fill(); }
          if (!segs[k][3]) { ctx.beginPath(); ctx.arc(tn.ax + c * b, tn.ay + s * b, lw / 2, 0, TAU); ctx.fill(); }
        }
      }
      if (tn.state === 'dig' && tn.dug > 26) {
        // bits of tissue flying off the digging front
        for (var q = 0; q < 4; q++) {
          var p = (time * 1.6 + q * 0.25) % 1, ang = tn.ang + (q - 1.5) * 0.7;
          ctx.globalAlpha = 1 - p;
          ctx.beginPath();
          ctx.arc(tn.ax + c * tn.dug + Math.cos(ang) * (10 + p * 16), tn.ay + s * tn.dug + Math.sin(ang) * (10 + p * 16), 3 - p * 1.5, 0, TAU);
          paint(ctx, '#f7c8bc', 1.2);
        }
        ctx.globalAlpha = 1;
      }
    }
  }

  // Plague clouds: a purple haze. Cells inside it are suppressed.
  function drawClouds(ctx, g, time) {
    for (var i = 0; i < g.clouds.length; i++) {
      var cl = g.clouds[i];
      var grow = Math.min(1, (cl.max - cl.t) / 0.45), fade = Math.min(1, cl.t / 0.9);
      var r = cl.r * (0.35 + 0.65 * grow);
      ctx.save();
      ctx.globalAlpha = 0.13 * fade;
      ctx.fillStyle = '#5a3f86';
      for (var k = 0; k < 9; k++) {
        var a = (k / 9) * TAU + time * 0.25 + i, rr = r * (0.5 + 0.06 * Math.sin(time * 1.3 + k * 2));
        ctx.beginPath();
        ctx.arc(cl.x + Math.cos(a) * rr, cl.y + Math.sin(a) * rr, r * 0.5, 0, TAU);
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(cl.x, cl.y, r * 0.6, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 0.55 * fade;
      ctx.beginPath();
      ctx.arc(cl.x, cl.y, r, 0, TAU);
      ctx.setLineDash([5, 8]);
      ctx.lineDashOffset = time * 14;
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#7a52c4';
      ctx.stroke();
      ctx.restore();
    }
  }

  // Antibiotics: capsules raining down, most of them onto bacteria.
  function drawRain(ctx, g, dt) {
    var i, p;
    if (g.abxT > 0 && dt > 0) {
      rainT += dt;
      while (rainT > 0.022) {
        rainT -= 0.022;
        var land = 30 + Math.random() * (CTD.H - 40);
        pills.push({ x: Math.random() * CTD.W, y: land - 160 - Math.random() * 220, land: land, rot: Math.random() * TAU, spin: (Math.random() - 0.5) * 9, hit: false });
      }
      for (i = 0; i < g.enemies.length; i++) {
        var e = g.enemies[i];
        if (e.kind !== 'bacteria' || Math.random() > dt * 5) continue;
        pills.push({ x: e.x + (Math.random() - 0.5) * e.radius, y: e.y - 190, land: e.y, rot: Math.random() * TAU, spin: (Math.random() - 0.5) * 9, hit: true });
      }
      ctx.fillStyle = 'rgba(90, 215, 200, 0.07)';
      ctx.fillRect(0, 0, CTD.W, CTD.H);
    }
    for (i = pills.length - 1; i >= 0; i--) {
      p = pills[i];
      p.y += 560 * dt;
      p.rot += p.spin * dt;
      if (p.y >= p.land) {
        effects.push({ kind: 'ring', x: p.x, y: p.land, r0: 2, r1: p.hit ? 13 : 7, color: p.hit ? '#eafffb' : 'rgba(255, 255, 255, 0.6)', lw: p.hit ? 2.5 : 1.5, life: 0.22, max: 0.22 });
        pills.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.beginPath();
      ctx.roundRect(-5.5, -2.6, 11, 5.2, 2.6);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.fillStyle = '#2bb3a3';
      ctx.fillRect(0, -3, 6, 6);
      ctx.restore();
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.restore();
    }
  }

  // ui: { placing, hover: {x, y, on}, selected }
  Draw.render = function (ctx, g, ui, dt, time) {
    var i, t, e;
    ctx.clearRect(0, 0, CTD.W, CTD.H);
    ctx.save();
    if (shakeT > 0) {
      shakeT -= dt;
      var sh = shakeAmp * Math.max(0, shakeT / 0.4);
      ctx.translate(Math.sin(time * 95) * sh, Math.cos(time * 78) * sh);
      if (shakeT <= 0) shakeAmp = 0;
    }
    if (mapCanvas) ctx.drawImage(mapCanvas, 0, 0, CTD.W, CTD.H);
    if (!g) { ctx.restore(); return; }

    // ranges of partner cells while placing something that needs a partner
    var placing = ui.placing;
    if (placing) {
      for (i = 0; i < g.towers.length; i++) {
        t = g.towers[i];
        if ((placing === 'helperT' && CTD.Adaptive.isPresenter(t)) || (placing === 'dc' && t.type === 'dc')) {
          rangeCircle(ctx, t.x, t.y, CTD.Adaptive.presentRange(t), 'rgba(29, 143, 122, 1)', true);
        } else if ((placing === 'bcell' || placing === 'killerT') && t.type === 'helperT') {
          rangeCircle(ctx, t.x, t.y, CTD.Towers.range(t), 'rgba(47, 111, 196, 1)', true);
        }
      }
    }

    var sel = ui.selected;
    if (sel && !sel.dead) {
      rangeCircle(ctx, sel.x, sel.y, CTD.Towers.range(sel), 'rgba(255, 255, 255, 1)');
      if (sel.type === 'macrophage') rangeCircle(ctx, sel.x, sel.y, sel.s.presentRange, 'rgba(29, 143, 122, 1)', true);
    }

    drawTunnels(ctx, g, time);
    drawClouds(ctx, g, time); // under the cells and invaders, so they stay readable
    drawLinks(ctx, g, time);

    // Staph: the reach of its toxins
    for (i = 0; i < g.enemies.length; i++) {
      e = g.enemies[i];
      if (!e.def.toxin) continue;
      var reach = e.def.toxin.range;
      ctx.beginPath();
      ctx.arc(e.x, e.y, reach, 0, TAU);
      ctx.fillStyle = 'rgba(196, 214, 40, 0.085)';
      ctx.fill();
      ctx.fillStyle = 'rgba(160, 180, 20, 0.5)';
      for (var b = 0; b < 3; b++) {
        var bp = (time * 0.5 + b / 3 + e.id * 0.37) % 1, ba = e.id + b * 2.1;
        ctx.globalAlpha = 1 - bp;
        ctx.beginPath();
        ctx.arc(e.x + Math.cos(ba) * reach * bp, e.y + Math.sin(ba) * reach * bp, 2.2, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    // Strep tunnels an eosinophil is repairing: green plus signs along them
    for (i = 0; i < g.tunnels.length; i++) {
      var tn = g.tunnels[i];
      if (!(tn.fix > 1) || tn.dead) continue;
      ctx.save();
      ctx.lineCap = 'round';
      for (var q = 0; q < 3; q++) {
        var qf = (time * 0.35 + q / 3) % 1;
        var qx = tn.ax + (tn.bx - tn.ax) * qf, qy = tn.ay + (tn.by - tn.ay) * qf - 13;
        ctx.globalAlpha = Math.sin(qf * Math.PI);
        for (var qp = 0; qp < 2; qp++) {
          ctx.strokeStyle = qp ? '#7be36a' : INK;
          ctx.lineWidth = qp ? 2.4 : 4.6;
          ctx.beginPath();
          ctx.moveTo(qx - 3.5, qy); ctx.lineTo(qx + 3.5, qy);
          ctx.moveTo(qx, qy - 3.5); ctx.lineTo(qx, qy + 3.5);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // eosinophil granules lying on the vessel
    for (i = 0; i < g.granules.length; i++) {
      var gr = g.granules[i];
      if (!gr.down) continue;
      var gs = 3.1 + Math.sin(time * 3 + gr.seed * 20) * 0.35;
      ctx.beginPath();
      ctx.arc(gr.x, gr.y, gs, 0, TAU);
      paint(ctx, '#e2553d', 1.5);
      ctx.beginPath();
      ctx.arc(gr.x - 0.9, gr.y - 0.9, 0.9, 0, TAU);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
      ctx.fill();
    }

    // enemies (infected cells underneath, viruses and bacteria on top)
    for (var pass = 0; pass < 2; pass++) {
      for (i = 0; i < g.enemies.length; i++) {
        e = g.enemies[i];
        if ((e.kind === 'cell') !== (pass === 0)) continue;
        var victim = e.stab && !e.stab.dead ? e.stab : null;
        var trail = null;
        if (e.kind === 'parasite') {
          // its body lies along the vessel behind its head
          trail = [];
          for (var seg = 0; seg * 6 <= e.def.length; seg++) trail.push(CTD.Path.posAt(g.path, e.d - seg * 6));
        }
        Draw.enemy(ctx, e.type, e.x, e.y + (e.kind === 'virus' ? Math.sin(e.wobble) * 1.5 : 0), {
          trail: trail, marked: e.marked,
          phase: e.wobble,
          shieldFrac: e.maxShield ? e.shield / e.maxShield : undefined,
          tagged: e.tagT > 0,
          hpFrac: e.kind !== 'virus' ? e.hp / e.maxHp : undefined,
          ang: victim ? Math.atan2(victim.y - e.y, victim.x - e.x) : e.ang,
          divide: e.def.divide && e.gen < e.def.divide.gens ? 1 - e.divT / e.def.divide.every : 0,
          needle: victim
        });
      }
    }

    for (i = 0; i < g.towers.length; i++) {
      t = g.towers[i];
      var st = CTD.Adaptive.status(g, t);
      var o = towerOpts(g, t, time);
      o.dim = st && st.state === 'naive';
      var tx = t.x, ty = t.y;
      if (o.eat) {
        // the macrophage has left home: it stays attached by a stretchy foot
        tx += o.eat.cx;
        ty += o.eat.cy;
        if (Math.abs(o.eat.cx) + Math.abs(o.eat.cy) > 5) {
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(t.x, t.y);
          ctx.lineTo(tx, ty);
          ctx.strokeStyle = INK;
          ctx.lineWidth = t.r * 0.42 + 5;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(t.x, t.y, t.r * 0.5, 0, TAU);
          paint(ctx, COLORS.macrophage);
          ctx.beginPath();
          ctx.moveTo(t.x, t.y);
          ctx.lineTo(tx, ty);
          ctx.strokeStyle = COLORS.macrophage;
          ctx.lineWidth = t.r * 0.42;
          ctx.stroke();
        }
      }
      if (t.hurtT >= CTD.RULES.cellRegenDelay - 0.1 && !t.stabbedBy) {
        // being hurt by toxins: a shiver
        tx += Math.sin(time * 47 + t.id) * 0.9;
      }
      if (t.flash > 0 && (t.type === 'nk' || t.type === 'killerT')) {
        // kick back from the shot
        var kick = t.type === 'nk' ? (t.flash / 0.15) * 2.5 : (t.flash / 0.3) * 7;
        tx -= Math.cos(t.aim) * kick;
        ty -= Math.sin(t.aim) * kick;
      }
      Draw.tower(ctx, t.type, tx, ty, t.r, o);
      drawTowerExtras(ctx, g, t, time);
    }
    for (i = 0; i < g.towers.length; i++) if (g.towers[i].lock) drawLock(ctx, g.towers[i], time);
    for (i = 0; i < g.shots.length; i++) drawGranule(ctx, g.shots[i], time);

    // neutrophils on their one charge
    for (i = 0; i < g.units.length; i++) {
      var u = g.units[i], ub = u.tower.r * 0.72;
      var swell = u.state === 'fuse' ? 1 - u.timer / u.s.fuse : 0;
      if (u.state === 'fuse') {
        // where the net is about to land
        ctx.save();
        ctx.beginPath();
        ctx.arc(u.x, u.y, u.s.blast, 0, TAU);
        ctx.fillStyle = 'rgba(255, 70, 60, ' + (0.08 + 0.14 * swell) + ')';
        ctx.fill();
        ctx.setLineDash([8, 6]);
        ctx.lineDashOffset = -time * 60;
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = 'rgba(255, 70, 60, ' + (0.5 + 0.5 * swell) + ')';
        ctx.stroke();
        ctx.restore();
      } else if (u.state !== 'return' && time - (u.puffT || 0) > 0.07) {
        u.puffT = time;
        effects.push({ kind: 'puff', x: u.x - Math.cos(u.dir) * 6, y: u.y + ub * 0.9, life: 0.35, max: 0.35 });
      }
      if (u.mast) {
        var hop = u.state === 'run' ? Math.abs(Math.sin(u.age * 22)) * 5 : 0;
        mastBody(ctx, u.x, u.y - hop, u.tower.r, time + u.tower.id, u.dir, swell);
      } else {
        neutrophilGuy(ctx, u.x, u.y + (u.state === 'fuse' ? 0 : u.tower.r * 0.12), ub, { state: u.state, age: u.age, dir: u.dir, k: swell, time: time });
      }
      if (u.state === 'run' && !u.mast) {
        ctx.font = font(12);
        ctx.textAlign = 'center';
        outlined(ctx, 'AAAAH!', u.x + Math.sin(time * 60) * 1.5, u.y - ub * 2.6, '#fff27a', 3);
      }
    }

    // eosinophil granules in the air
    for (i = 0; i < g.granules.length; i++) {
      var fl = g.granules[i];
      if (fl.down) continue;
      var fp = fl.t / fl.fly;
      ctx.beginPath();
      ctx.arc(fl.x0 + (fl.x - fl.x0) * fp, fl.y0 + (fl.y - fl.y0) * fp - Math.sin(fp * Math.PI) * 30, 3.4, 0, TAU);
      paint(ctx, '#e2553d', 1.5);
    }

    // rocket granules: straight up off the field, then down onto the parasite
    for (i = 0; i < g.rockets.length; i++) {
      var rk = g.rockets[i], rp = rk.t / rk.flight, rx, ry, ra;
      if (rp < 0.45) {
        var up = rp / 0.45;
        rx = rk.sx; ry = rk.sy - 22 - up * up * (rk.sy + 60); ra = -Math.PI / 2;
      } else {
        var dn = (rp - 0.45) / 0.55;
        rx = rk.tx; ry = -60 + (rk.ty + 60) * dn * dn; ra = Math.PI / 2;
        // where it is about to land
        ctx.save();
        ctx.beginPath();
        ctx.arc(rk.tx, rk.ty, rk.blast * (1.5 - 0.5 * dn), 0, TAU);
        ctx.setLineDash([7, 5]);
        ctx.lineDashOffset = -time * 70;
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = 'rgba(255, 110, 40, ' + (0.4 + 0.6 * dn) + ')';
        ctx.stroke();
        ctx.restore();
      }
      if (time - (rk.puffT || 0) > 0.04) {
        rk.puffT = time;
        effects.push({ kind: 'puff', x: rx, y: ry - Math.sin(ra) * 12, life: 0.4, max: 0.4 });
      }
      rocketGranule(ctx, rx, ry, ra, 1.25, true, time);
    }

    drawRain(ctx, g, dt);
    drawEffects(ctx, dt);

    // placement ghost
    if (placing && ui.hover.on) {
      var ok = CTD.Game.canPlace(g, placing, ui.hover.x, ui.hover.y);
      var def = CTD.TOWERS[placing];
      rangeCircle(ctx, ui.hover.x, ui.hover.y, def.stats.range, ok ? 'rgba(255, 255, 255, 1)' : 'rgba(226, 60, 60, 1)');
      ctx.save();
      ctx.globalAlpha = ok ? 0.85 : 0.45;
      Draw.tower(ctx, placing, ui.hover.x, ui.hover.y, def.radius, { t: time });
      ctx.restore();
      if (ok) {
        // show which partners this spot would connect to
        var ghost = { x: ui.hover.x, y: ui.hover.y };
        for (i = 0; i < g.towers.length; i++) {
          t = g.towers[i];
          var d = CTD.dist(t.x, t.y, ghost.x, ghost.y);
          if (placing === 'helperT' && CTD.Adaptive.isPresenter(t) && d <= CTD.Adaptive.presentRange(t)) link(ctx, t, ghost, '#1d8f7a', 0.9);
          if (placing === 'helperT' && CTD.Adaptive.isEffector(t) && d <= def.stats.range) link(ctx, ghost, t, '#2f6fc4', 0.9);
          if ((placing === 'bcell' || placing === 'killerT') && t.type === 'helperT' && d <= CTD.Towers.range(t)) link(ctx, t, ghost, '#2f6fc4', 0.9);
          if (placing === 'dc' && t.type === 'helperT' && d <= def.stats.range) link(ctx, ghost, t, '#1d8f7a', 0.9);
          if (placing === 'dc' && t.type === 'dc' && d <= Math.max(def.stats.range, t.s.range)) link(ctx, t, ghost, '#1d8f7a', 0.9);
        }
      }
    }

    ctx.restore(); // end of screen shake

    // clinic effects
    if (g.serumT > 0 || g.artT > 0 || g.abxT > 0) {
      ctx.font = font(14);
      ctx.textAlign = 'left';
      var yy = CTD.H - 12;
      if (g.serumT > 0) { outlined(ctx, 'Antibody serum: ' + Math.ceil(g.serumT) + 's', 10, yy, '#ffe08a', 4); yy -= 20 * textScale; }
      if (g.artT > 0) { outlined(ctx, 'HIV medicine: ' + Math.ceil(g.artT) + 's', 10, yy, '#ff9fc0', 4); yy -= 20 * textScale; }
      if (g.abxT > 0) outlined(ctx, CTD.TEXT.ui.abxActive + ': ' + Math.ceil(g.abxT) + 's', 10, yy, '#9fe8dc', 4);
    }

    // fever flash when something reaches the vital organs
    if (feverT > 0) {
      feverT -= dt;
      var grad = ctx.createRadialGradient(CTD.W / 2, CTD.H / 2, CTD.H * 0.35, CTD.W / 2, CTD.H / 2, CTD.W * 0.7);
      grad.addColorStop(0, 'rgba(255, 40, 40, 0)');
      grad.addColorStop(1, 'rgba(255, 40, 40, ' + 0.55 * Math.max(0, feverT / 0.7) + ')');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, CTD.W, CTD.H);
    }

    drawBanners(ctx, dt);
  };
})();
