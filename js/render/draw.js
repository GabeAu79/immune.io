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
    mast: '#c9a6ec', eosinophil: '#ff9e8f', cart: '#6a4bb5'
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
      if (mood === 'sleep') {
        // both eyes shut
        ctx.beginPath();
        ctx.moveTo(x + s * ex - er, y + ey);
        ctx.quadraticCurveTo(x + s * ex, y + ey + er * 0.8, x + s * ex + er, y + ey);
        ctx.lineWidth = 2.2;
        ctx.lineCap = 'round';
        ctx.strokeStyle = INK;
        ctx.stroke();
        continue;
      }
      if (mood === 'evil') {
        // yellow eyes with a red slit, under heavy brows
        ctx.beginPath();
        ctx.arc(x + s * ex, y + ey, er, 0, TAU);
        ctx.fillStyle = '#ffe14a';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(x + s * ex + lx, y + ey + ly, er * 0.3, er * 0.68, 0, 0, TAU);
        ctx.fillStyle = '#c4122a';
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(x + s * (ex + er * 1.15), y + ey - er * 1.5);
        ctx.lineTo(x + s * (ex - er * 1.0), y + ey - er * 0.3);
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.stroke();
        continue;
      }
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
  // ---------------------------------------------------------------- upgrade looks
  //
  // A cell changes its look as it is upgraded (Towers.look, `forms` in data/towers.js):
  // look.stage 1 as placed, 2 with some details, 3 its final form; look.attack and
  // look.support for the cells that do both jobs. Everything here is drawn in the
  // cell's own colours, and none of it changes what the cell does.
  var NOLOOK = { stage: 1, attack: false, support: false, kit: false };
  Draw.looks = true; // false: every cell is drawn as placed, whatever its upgrades

  // A line with an ink edge.
  function cord(ctx, color, w) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = w + 2.6;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.lineWidth = w;
    ctx.strokeStyle = color;
    ctx.stroke();
  }

  function sparkle(ctx, x, y, s, color) {
    ctx.beginPath();
    for (var i = 0; i < 8; i++) {
      var a = (i / 8) * TAU - Math.PI / 2, d = i % 2 ? s * 0.38 : s;
      if (i) ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); else ctx.moveTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
    }
    ctx.closePath();
    paint(ctx, color, 1.2);
  }

  // The macrophage's big mouth (its attack upgrades), with teeth.
  function bigMouth(ctx, x, y, r, kind) {
    if (faceOverride) { mouth(ctx, x, y, r, kind); return; }
    var w, h, my, i;
    if (kind === 'flat') {
      // chewing, mouth shut: a wide wavy line
      ctx.beginPath();
      ctx.moveTo(x - r * 0.5, y + r * 0.46);
      ctx.quadraticCurveTo(x - r * 0.25, y + r * 0.36, x, y + r * 0.46);
      ctx.quadraticCurveTo(x + r * 0.25, y + r * 0.56, x + r * 0.5, y + r * 0.46);
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = INK;
      ctx.lineCap = 'round';
      ctx.stroke();
      return;
    }
    ctx.beginPath();
    if (kind === 'wide' || kind === 'open') {
      w = r * (kind === 'wide' ? 0.6 : 0.46);
      h = r * (kind === 'wide' ? 0.5 : 0.36);
      my = y + r * 0.42;
      ctx.ellipse(x, my, w, h, 0, 0, TAU);
    } else {
      // a grin from ear to ear
      w = r * 0.56;
      h = r * 0.42;
      my = y + r * 0.22;
      ctx.ellipse(x, my, w, h, 0, 0, Math.PI);
      ctx.closePath();
    }
    paint(ctx, '#7a1f1f', 2);
    var full = kind === 'wide' || kind === 'open';
    if (!full) {
      ctx.beginPath();
      ctx.ellipse(x, my + h * 0.66, w * 0.42, h * 0.26, 0, 0, TAU);
      ctx.fillStyle = '#e8707a';
      ctx.fill();
    }
    // teeth
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.2;
    for (i = -1; i <= 1; i += 2) {
      var tx = x + i * w * 0.38, top = full ? my - h * 0.86 : my;
      ctx.beginPath();
      ctx.moveTo(tx - w * 0.17, top);
      ctx.lineTo(tx + w * 0.17, top);
      ctx.lineTo(tx, top + h * 0.44);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      if (kind === 'wide') {
        ctx.beginPath();
        ctx.moveTo(tx - w * 0.15, my + h * 0.86);
        ctx.lineTo(tx + w * 0.15, my + h * 0.86);
        ctx.lineTo(tx, my + h * 0.46);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }
  }

  // `n` antibodies in a ring, pointing outwards, in one stroke.
  function antibodyRing(ctx, x, y, rad, n, phase, len, color, lw) {
    ctx.beginPath();
    for (var m = 0; m < n; m++) {
      var a = (m / n) * TAU + phase, c = Math.cos(a), sn = Math.sin(a);
      var px = x + c * rad, py = y + sn * rad, mx = px + c * len * 0.55, my = py + sn * len * 0.55;
      ctx.moveTo(px, py);
      ctx.lineTo(mx, my);
      ctx.lineTo(mx + Math.cos(a - 0.7) * len * 0.5, my + Math.sin(a - 0.7) * len * 0.5);
      ctx.moveTo(mx, my);
      ctx.lineTo(mx + Math.cos(a + 0.7) * len * 0.5, my + Math.sin(a + 0.7) * len * 0.5);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  // The parts of a look that never move, by cell and part. For a cell on the playfield
  // each is drawn once and kept as a picture (see gear), since a whole army in its
  // final form would otherwise cost a lot of drawing every frame. The few parts that
  // do move (signals, a headband's tails, motes, the plasma cell's outer ring) are
  // drawn in Draw.tower.
  //   has(look)                : does this look have the part?
  //   box(look)                : how far it reaches, in cell radii: [left, right, top, bottom]
  //   draw(ctx, x, y, r, look) : draw it, for a cell of radius r at (x, y)
  function atLeast(n) { return function (look) { return look.stage >= n; }; }
  function plasmaSize(look) { return look.stage >= 3 ? 1.22 : 1; } // a plasma cell is bigger...
  function plasmaFace(look) { return look.stage >= 3 ? 1.1 : 1; } // ...and so is its face
  function hasKit(look) { return look.kit; }
  var GEAR = {
    macrophage: {
      // presenting: an antenna, to broadcast what it has eaten
      antenna: {
        has: function (look) { return look.support; },
        box: function () { return [-0.05, 0.88, -2.02, -0.7]; },
        draw: function (ctx, x, y, r) {
          ctx.beginPath();
          ctx.moveTo(x + r * 0.22, y - r * 0.8);
          ctx.quadraticCurveTo(x + r * 0.1, y - r * 1.45, x + r * 0.55, y - r * 1.72);
          cord(ctx, COLORS.macrophage, 2.4);
          ctx.beginPath();
          ctx.arc(x + r * 0.55, y - r * 1.72, r * 0.2, 0, TAU);
          paint(ctx, '#e8962a', 2);
        }
      },
      // attack: the grin it wears when it is not eating
      grin: {
        has: function (look) { return look.attack; },
        box: function () { return [-0.64, 0.64, 0.14, 0.72]; },
        draw: function (ctx, x, y, r) { bigMouth(ctx, x, y, r, 'smile'); }
      }
    },
    eosinophil: {
      // support: a big scroll of remedies across its back
      scroll: {
        has: function (look) { return look.support; },
        box: function () { return [-1.78, 1.78, -0.78, 1.2]; },
        draw: function (ctx, x, y, r) {
          ctx.save();
          ctx.translate(x, y + r * 0.2);
          ctx.rotate(0.33);
          ctx.beginPath();
          ctx.moveTo(-r * 1.68, 0);
          ctx.lineTo(r * 1.68, 0);
          cord(ctx, '#5e3d94', 3.4);
          ctx.beginPath();
          ctx.roundRect(-r * 1.46, -r * 0.33, r * 2.92, r * 0.66, r * 0.12);
          paint(ctx, '#fff1e0', 2.4);
          ctx.fillStyle = '#d9432f';
          ctx.fillRect(-r * 1.3, -r * 0.33 + 1.2, r * 0.17, r * 0.66 - 2.4);
          ctx.fillRect(r * 1.13, -r * 0.33 + 1.2, r * 0.17, r * 0.66 - 2.4);
          ctx.restore();
        }
      },
      // attack: a ninja's headband (its tails are drawn by eosinophilBody)...
      band: {
        has: function (look) { return look.attack; },
        box: function () { return [-1.0, 1.1, -0.88, -0.3]; },
        draw: function (ctx, x, y, r) {
          ctx.beginPath();
          ctx.moveTo(x - r * 0.87, y - r * 0.5);
          ctx.quadraticCurveTo(x, y - r * 0.84, x + r * 0.87, y - r * 0.5);
          cord(ctx, '#5e3d94', 3.4);
          ctx.beginPath();
          ctx.arc(x + r * 0.87, y - r * 0.5, r * 0.14, 0, TAU);
          paint(ctx, '#5e3d94', 1.8);
        }
      },
      // with everything (attack and support): a ninja master's mask over the whole of
      // the lower face, its top edge rising from each cheek to a point under the eyes
      mask: {
        has: function (look) { return look.attack && look.support; },
        box: function () { return [-1.05, 1.05, 0.04, 1.06]; },
        draw: function (ctx, x, y, r) {
          var side = Math.asin(0.24);
          ctx.beginPath();
          ctx.arc(x, y, r, side, Math.PI - side);
          ctx.lineTo(x, y + r * 0.1);
          ctx.closePath();
          paint(ctx, '#5e3d94', 2.2);
          // the folds of the cloth
          ctx.beginPath();
          ctx.moveTo(x - r * 0.62, y + r * 0.46);
          ctx.quadraticCurveTo(x, y + r * 0.3, x + r * 0.62, y + r * 0.46);
          ctx.moveTo(x - r * 0.42, y + r * 0.72);
          ctx.quadraticCurveTo(x, y + r * 0.6, x + r * 0.42, y + r * 0.72);
          ctx.lineWidth = 1.5;
          ctx.lineCap = 'round';
          ctx.strokeStyle = '#8e63c7';
          ctx.stroke();
        }
      },
      // ...and a kunai in its hand, held point down
      kunai: {
        has: function (look) { return look.attack; },
        box: function () { return [-2.16, -0.72, 0.1, 1.3]; },
        draw: function (ctx, x, y, r) {
          var hx = x - r * 1.06, hy = y + r * 0.44, c = -0.82, sn = 0.57; // the way the blade points
          function at(along, side) { return [hx + c * along * r - sn * side * r, hy + sn * along * r + c * side * r]; }
          var q = at(-0.36, 0);
          ctx.beginPath();
          ctx.arc(q[0], q[1], r * 0.12, 0, TAU);
          ctx.lineWidth = 3.6;
          ctx.strokeStyle = INK;
          ctx.stroke();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = '#b9a6d9';
          ctx.stroke();
          ctx.beginPath();
          q = at(-0.24, 0); ctx.moveTo(q[0], q[1]);
          q = at(0.22, 0); ctx.lineTo(q[0], q[1]);
          cord(ctx, '#5e3d94', 2.6);
          ctx.beginPath();
          q = at(0.2, 0); ctx.moveTo(q[0], q[1]);
          q = at(0.5, 0.25); ctx.lineTo(q[0], q[1]);
          q = at(1.2, 0); ctx.lineTo(q[0], q[1]);
          q = at(0.5, -0.25); ctx.lineTo(q[0], q[1]);
          ctx.closePath();
          paint(ctx, '#efe8fa', 1.8);
          ctx.beginPath();
          q = at(0.3, 0); ctx.moveTo(q[0], q[1]);
          q = at(1.05, 0); ctx.lineTo(q[0], q[1]);
          ctx.lineWidth = 1.2;
          ctx.strokeStyle = '#b9a6d9';
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(hx, hy, r * 0.2, 0, TAU);
          paint(ctx, COLORS.eosinophil, 2);
        }
      }
    },
    nk: {
      // a trooper: war paint under the eyes and a helmet. A commando: its stripes, and
      // a bandolier of granules.
      kit: {
        has: atLeast(2),
        box: function (look) { return [-1.14, 1.14, -1.34, look.stage >= 3 ? 1.0 : 0.36]; },
        draw: function (ctx, x, y, r, look) {
          var q;
          if (look.stage >= 3) {
            ctx.beginPath();
            ctx.moveTo(x - r * 0.94, y + r * 0.34);
            ctx.lineTo(x + r * 0.57, y + r * 0.82);
            cord(ctx, '#6b1711', 3.6);
            for (q = 1; q <= 4; q++) {
              ctx.beginPath();
              ctx.arc(x - r * 0.94 + r * 1.51 * q / 5, y + r * 0.34 + r * 0.48 * q / 5, r * 0.105, 0, TAU);
              paint(ctx, '#ffb3a8', 1.2);
            }
          }
          ctx.lineCap = 'round';
          ctx.lineWidth = 2.6;
          ctx.strokeStyle = '#8f2018';
          ctx.beginPath();
          for (q = -1; q <= 1; q += 2) {
            ctx.moveTo(x + q * r * 0.2, y + r * 0.25);
            ctx.lineTo(x + q * r * 0.52, y + r * 0.25);
          }
          ctx.stroke();
          ctx.beginPath();
          ctx.ellipse(x, y - r * 0.62, r * 1.02, r * 0.66, 0, Math.PI, TAU);
          ctx.closePath();
          paint(ctx, '#8f2018', 2.6);
          ctx.beginPath();
          ctx.ellipse(x, y - r * 0.62, r * 0.8, r * 0.48, 0, Math.PI + 0.35, Math.PI + 1.0);
          ctx.lineWidth = 2;
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(x - r * 1.06, y - r * 0.62);
          ctx.lineTo(x + r * 1.06, y - r * 0.62);
          cord(ctx, '#b53a30', 2);
          if (look.stage >= 3) {
            ctx.lineWidth = 1.8;
            ctx.strokeStyle = '#ffb3a8';
            ctx.beginPath();
            for (q = 0; q < 2; q++) {
              ctx.moveTo(x - r * 0.2, y - r * (1.1 - q * 0.16));
              ctx.lineTo(x, y - r * (0.98 - q * 0.16));
              ctx.lineTo(x + r * 0.2, y - r * (1.1 - q * 0.16));
            }
            ctx.stroke();
          }
        }
      }
    },
    dc: {
      // the head librarian: hair in a bun, with a pencil through it
      bun: {
        has: atLeast(3),
        box: function () { return [-0.72, 0.72, -1.46, -0.5]; },
        draw: function (ctx, x, y, r) {
          ctx.beginPath();
          ctx.moveTo(x - r * 0.6, y - r * 1.32);
          ctx.lineTo(x + r * 0.6, y - r * 0.82);
          cord(ctx, '#ffe9a8', 1.8);
          ctx.beginPath();
          ctx.arc(x, y - r * 0.95, r * 0.4, 0, TAU);
          paint(ctx, '#1d8f7a', 2.4);
          ctx.beginPath();
          ctx.arc(x, y - r * 0.95, r * 0.22, Math.PI * 1.1, Math.PI * 1.9);
          ctx.lineWidth = 1.4;
          ctx.strokeStyle = '#0f5e50';
          ctx.stroke();
        }
      },
      // a bookworm: round glasses, and a book under one arm. The head librarian keeps
      // her glasses on a chain, and has a pile of books beside her.
      kit: {
        has: atLeast(2),
        box: function (look) { return [look.stage >= 3 ? -1.5 : -0.64, 1.46, -0.44, 1.34]; },
        draw: function (ctx, x, y, r, look) {
          var gx = r * 0.288, gy = y - r * 0.096, gr = r * 0.285, q;
          if (look.stage >= 3) {
            ctx.beginPath();
            ctx.rect(x - r * 1.42, y + r * 0.84, r * 0.8, r * 0.24);
            paint(ctx, '#1d8f7a', 1.8);
            ctx.beginPath();
            ctx.rect(x - r * 1.34, y + r * 0.6, r * 0.68, r * 0.24);
            paint(ctx, '#8fe0d0', 1.8);
            ctx.fillStyle = '#fff6da';
            ctx.fillRect(x - r * 0.78, y + r * 0.87, r * 0.13, r * 0.18);
            ctx.fillRect(x - r * 0.8, y + r * 0.63, r * 0.11, r * 0.18);
          }
          ctx.beginPath();
          ctx.arc(x - gx, gy, gr, 0, TAU);
          ctx.moveTo(x + gx + gr, gy);
          ctx.arc(x + gx, gy, gr, 0, TAU);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
          ctx.fill();
          ctx.lineWidth = 2.2;
          ctx.strokeStyle = '#083d34';
          ctx.stroke();
          if (look.stage >= 3) {
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = '#ffe9a8';
            ctx.beginPath();
            for (q = -1; q <= 1; q += 2) {
              ctx.moveTo(x + q * (gx + gr), gy);
              ctx.quadraticCurveTo(x + q * r * 0.86, y + r * 0.42, x + q * r * 0.46, y + r * 0.6);
            }
            ctx.stroke();
          }
          ctx.save();
          ctx.translate(x + r * 0.86, y + r * 0.74);
          ctx.rotate(0.28);
          ctx.beginPath();
          ctx.rect(-r * 0.33, -r * 0.42, r * 0.66, r * 0.84);
          paint(ctx, '#1d8f7a', 2);
          ctx.fillStyle = '#0f5e50';
          ctx.fillRect(-r * 0.33 + 1, -r * 0.42 + 1, r * 0.15, r * 0.84 - 2);
          ctx.fillStyle = '#fff6da';
          ctx.fillRect(-r * 0.08, -r * 0.24, r * 0.3, r * 0.2);
          ctx.restore();
        }
      }
    },
    helperT: {
      // the archmage's cape
      cape: {
        has: atLeast(3),
        box: function () { return [-1.0, 1.0, 0.04, 1.38]; },
        draw: function (ctx, x, y, r) {
          ctx.beginPath();
          ctx.moveTo(x - r * 0.92, y + r * 0.1);
          ctx.lineTo(x - r * 0.84, y + r * 1.26);
          ctx.quadraticCurveTo(x - r * 0.42, y + r * 1.08, x, y + r * 1.3);
          ctx.quadraticCurveTo(x + r * 0.42, y + r * 1.08, x + r * 0.84, y + r * 1.26);
          ctx.lineTo(x + r * 0.92, y + r * 0.1);
          ctx.closePath();
          paint(ctx, '#2f6fc4', 2.4);
        }
      },
      // an apprentice mage: the pointed hat. The archmage's has a star.
      hat: {
        has: atLeast(2),
        box: function () { return [-1.1, 1.1, -1.9, -0.4]; },
        draw: function (ctx, x, y, r, look) {
          ctx.beginPath();
          ctx.ellipse(x, y - r * 0.66, r * 1.02, r * 0.21, 0, 0, TAU);
          paint(ctx, '#2f6fc4', 2.4);
          ctx.beginPath();
          ctx.moveTo(x - r * 0.58, y - r * 0.72);
          ctx.quadraticCurveTo(x - r * 0.12, y - r * 1.3, x + r * 0.4, y - r * 1.8);
          ctx.quadraticCurveTo(x + r * 0.34, y - r * 1.2, x + r * 0.58, y - r * 0.72);
          ctx.quadraticCurveTo(x, y - r * 0.56, x - r * 0.58, y - r * 0.72);
          paint(ctx, '#2f6fc4', 2.4);
          ctx.beginPath();
          ctx.moveTo(x - r * 0.5, y - r * 0.8);
          ctx.quadraticCurveTo(x, y - r * 0.66, x + r * 0.5, y - r * 0.8);
          ctx.lineWidth = 2.6;
          ctx.strokeStyle = '#bfe0ff';
          ctx.stroke();
          if (look.stage >= 3) sparkle(ctx, x + r * 0.06, y - r * 1.14, r * 0.2, '#fff6c9');
        }
      },
      // ...and the archmage's staff, with a glowing orb
      staff: {
        has: atLeast(3),
        box: function () { return [0.76, 1.84, -1.5, 1.22]; },
        draw: function (ctx, x, y, r) {
          var sx = x + r * 1.3;
          ctx.beginPath();
          ctx.moveTo(sx, y + r * 1.1);
          ctx.lineTo(sx, y - r * 0.7);
          cord(ctx, '#1f4e96', 2.2);
          ctx.beginPath();
          ctx.arc(sx, y - r * 0.95, r * 0.5, 0, TAU);
          ctx.fillStyle = 'rgba(159, 216, 255, 0.36)';
          ctx.fill();
          ctx.beginPath();
          ctx.arc(sx, y - r * 0.95, r * 0.27, 0, TAU);
          paint(ctx, '#d4f0ff', 2);
        }
      }
    },
    bcell: {
      // a germ buster: an antibody pack on its back...
      pack: {
        has: hasKit,
        box: function (look) { var f = plasmaSize(look); return [-f - 0.5, -f + 0.56, -0.8, 0.66]; },
        draw: function (ctx, x, y, r, look) {
          var rr = r * plasmaSize(look);
          ctx.beginPath();
          ctx.roundRect(x - rr - r * 0.42, y - r * 0.72, r * 0.9, r * 1.3, r * 0.2);
          paint(ctx, '#b86a1c', 2.4);
          ctx.beginPath();
          ctx.arc(x - rr - r * 0.14, y - r * 0.36, r * 0.14, 0, TAU);
          paint(ctx, '#ffd27a', 1.4);
          ctx.fillStyle = '#8a4d12';
          ctx.fillRect(x - rr - r * 0.3, y + r * 0.05, r * 0.3, r * 0.1);
          ctx.fillRect(x - rr - r * 0.3, y + r * 0.25, r * 0.3, r * 0.1);
        }
      },
      // ...and goggles, over its eyes (which show through them)
      goggles: {
        has: hasKit,
        box: function (look) { var f = plasmaSize(look); return [-f * 1.1 - 0.06, f * 1.1 + 0.06, -0.66, 0.4]; },
        draw: function (ctx, x, y, r, look) {
          var fr = r * plasmaFace(look), edge = r * plasmaSize(look) * (look.stage >= 3 ? 1.07 : 0.99);
          var ex = fr * 0.36, ey = y - fr * 0.12, lr = fr * 0.32, q;
          ctx.beginPath();
          ctx.moveTo(x - edge, ey);
          ctx.lineTo(x - ex - lr, ey);
          ctx.moveTo(x + ex + lr, ey);
          ctx.lineTo(x + edge, ey);
          ctx.lineCap = 'butt';
          ctx.lineWidth = 5.4;
          ctx.strokeStyle = INK;
          ctx.stroke();
          ctx.lineWidth = 2.6;
          ctx.strokeStyle = '#8a4d12';
          ctx.stroke();
          for (q = -1; q <= 1; q += 2) {
            ctx.beginPath();
            ctx.arc(x + q * ex, ey, lr, 0, TAU);
            ctx.fillStyle = 'rgba(255, 190, 70, 0.4)';
            ctx.fill();
            cord(ctx, '#e39a35', 2.2);
            ctx.beginPath();
            ctx.arc(x + q * ex, ey, lr * 0.62, Math.PI * 1.1, Math.PI * 1.45);
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
            ctx.stroke();
          }
        }
      }
    },
    killerT: {
      // a field agent: collar and tie...
      suit: {
        has: atLeast(2),
        box: function () { return [-0.52, 0.52, 0.62, 1.42]; },
        draw: function (ctx, x, y, r) {
          for (var q = -1; q <= 1; q += 2) {
            ctx.beginPath();
            ctx.moveTo(x + q * r * 0.44, y + r * 0.85);
            ctx.lineTo(x + q * r * 0.04, y + r * 0.7);
            ctx.lineTo(x + q * r * 0.14, y + r * 0.98);
            ctx.closePath();
            paint(ctx, '#fff', 1.6);
          }
          ctx.beginPath();
          ctx.moveTo(x - r * 0.1, y + r * 0.74);
          ctx.lineTo(x + r * 0.1, y + r * 0.74);
          ctx.lineTo(x + r * 0.07, y + r * 0.88);
          ctx.lineTo(x + r * 0.15, y + r * 1.2);
          ctx.lineTo(x, y + r * 1.34);
          ctx.lineTo(x - r * 0.15, y + r * 1.2);
          ctx.lineTo(x - r * 0.07, y + r * 0.88);
          ctx.closePath();
          paint(ctx, '#12183f', 1.6);
        }
      },
      // ...and a hat, pulled down low
      hat: {
        has: atLeast(2),
        box: function () { return [-1.32, 1.32, -1.46, -0.36]; },
        draw: function (ctx, x, y, r) {
          ctx.beginPath();
          ctx.ellipse(x, y - r * 0.6, r * 1.22, r * 0.2, 0, 0, TAU);
          paint(ctx, '#1c2560', 2.4);
          ctx.beginPath();
          ctx.moveTo(x - r * 0.68, y - r * 0.64);
          ctx.lineTo(x - r * 0.54, y - r * 1.22);
          ctx.quadraticCurveTo(x - r * 0.27, y - r * 1.4, x, y - r * 1.2);
          ctx.quadraticCurveTo(x + r * 0.27, y - r * 1.4, x + r * 0.54, y - r * 1.22);
          ctx.lineTo(x + r * 0.68, y - r * 0.64);
          ctx.quadraticCurveTo(x, y - r * 0.5, x - r * 0.68, y - r * 0.64);
          paint(ctx, '#1c2560', 2.4);
          ctx.beginPath();
          ctx.moveTo(x - r * 0.64, y - r * 0.78);
          ctx.quadraticCurveTo(x, y - r * 0.63, x + r * 0.64, y - r * 0.78);
          ctx.lineWidth = 2.8;
          ctx.strokeStyle = '#8fa0ff';
          ctx.stroke();
        }
      },
      // a secret agent: dark glasses...
      shades: {
        has: atLeast(3),
        box: function () { return [-1.04, 1.04, -0.48, 0.22]; },
        draw: function (ctx, x, y, r) {
          var ey = y - r * 0.12, ew = r * 0.36, er = r * 0.27;
          ctx.beginPath();
          ctx.moveTo(x - r * 0.96, ey - er * 0.35);
          ctx.lineTo(x + r * 0.96, ey - er * 0.35);
          ctx.lineWidth = 2.4;
          ctx.lineCap = 'round';
          ctx.strokeStyle = INK;
          ctx.stroke();
          for (var q = -1; q <= 1; q += 2) {
            ctx.beginPath();
            ctx.ellipse(x + q * ew, ey, er * 1.3, er * 1.05, 0, 0, TAU);
            paint(ctx, '#0b1030', 2);
            ctx.beginPath();
            ctx.moveTo(x + q * ew - er * 0.7, ey - er * 0.1);
            ctx.lineTo(x + q * ew - er * 0.2, ey - er * 0.6);
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = 'rgba(190, 205, 255, 0.75)';
            ctx.stroke();
          }
        }
      },
      // ...and a silver rail gun, held in front of it at chest height. Drawn pointing
      // right from where it is held (GUN_Y below the cell's middle): Draw.tower turns
      // it to wherever the cell is aiming. v 'flip': upside down, for when it points
      // left, so that its vents and the hand under it stay underneath.
      cannon: {
        has: atLeast(3),
        box: function () { return [-0.42, 2.02, -0.5, 0.5]; },
        draw: function (ctx, x, y, r, look, v) {
          ctx.save();
          ctx.translate(x, y);
          if (v === 'flip') ctx.scale(1, -1);
          // the two rails, and the blue line of the charge between them
          ctx.fillStyle = '#39b6ff';
          ctx.fillRect(r * 1.0, -r * 0.035, r * 0.78, r * 0.07);
          ctx.beginPath();
          ctx.rect(r * 1.0, -r * 0.27, r * 0.9, r * 0.15);
          ctx.rect(r * 1.0, r * 0.12, r * 0.9, r * 0.15);
          paint(ctx, '#aeb5c4', 1.8);
          // the stock, then the body
          ctx.beginPath();
          ctx.roundRect(-r * 0.32, -r * 0.2, r * 0.44, r * 0.4, r * 0.08);
          paint(ctx, '#8d95a6', 2);
          ctx.beginPath();
          ctx.roundRect(0, -r * 0.32, r * 1.08, r * 0.64, r * 0.12);
          paint(ctx, '#c9ced8', 2.4);
          ctx.fillStyle = '#eef1f6';
          ctx.fillRect(r * 0.1, -r * 0.24, r * 0.88, r * 0.09);
          // three slanted vents
          ctx.beginPath();
          for (var i = 0; i < 3; i++) {
            var vx = r * (0.34 + i * 0.22);
            ctx.moveTo(vx, r * 0.22);
            ctx.lineTo(vx + r * 0.1, r * 0.22);
            ctx.lineTo(vx + r * 0.19, -r * 0.04);
            ctx.lineTo(vx + r * 0.09, -r * 0.04);
            ctx.closePath();
          }
          paint(ctx, '#39b6ff', 1.2);
          // the hand that holds it
          ctx.beginPath();
          ctx.arc(r * 0.16, r * 0.3, r * 0.2, 0, TAU);
          paint(ctx, COLORS.killerT, 2);
          ctx.restore();
        }
      }
    }
  };

  // Several parts in one picture, so that a cell's whole outfit is a single copy.
  // Parts that belong behind the cell are drawn first and the cell's own shape is then
  // cut out of them (`cut`: makes that shape as the current path), which leaves just
  // what shows around it: the picture can then go on top of the cell. Only for pictures.
  function outfit(behind, front, cut) {
    function each(list, look, v, fn) {
      for (var i = 0; i < list.length; i++) if (list[i].has(look, v)) fn(list[i]);
    }
    return {
      has: function (look, v) {
        var any = false;
        each(behind.concat(front), look, v, function () { any = true; });
        return any;
      },
      box: function (look, v) {
        var b = [Infinity, -Infinity, Infinity, -Infinity];
        each(behind.concat(front), look, v, function (G) {
          var o = G.box(look);
          b = [Math.min(b[0], o[0]), Math.max(b[1], o[1]), Math.min(b[2], o[2]), Math.max(b[3], o[3])];
        });
        return b;
      },
      draw: function (ctx, x, y, r, look, v) {
        var back = false;
        each(behind, look, v, function (G) { G.draw(ctx, x, y, r, look); back = true; });
        if (back) {
          ctx.globalCompositeOperation = 'destination-out';
          cut(ctx, x, y, r, look);
          ctx.fillStyle = '#000';
          ctx.fill();
          ctx.globalCompositeOperation = 'source-over';
        }
        each(front, look, v, function (G) { G.draw(ctx, x, y, r, look); });
      }
    };
  }
  // (a cell's outline is 3 wide, so its shape reaches 1.5 beyond its radius)
  function roundCut(ctx, x, y, r) {
    ctx.beginPath();
    ctx.arc(x, y, r + 1.5, 0, TAU);
  }
  GEAR.eosinophil.front = outfit([], [GEAR.eosinophil.mask, GEAR.eosinophil.kunai, GEAR.eosinophil.band]);
  GEAR.helperT.all = outfit([GEAR.helperT.cape], [GEAR.helperT.hat, GEAR.helperT.staff], roundCut);
  GEAR.bcell.all = outfit([GEAR.bcell.pack], [GEAR.bcell.goggles], function (ctx, x, y, r, look) {
    var rr = r * plasmaSize(look);
    ctx.beginPath();
    if (look.stage >= 3) ctx.ellipse(x, y, rr * 1.08 + 1.5, rr * 0.92 + 1.5, 0, 0, TAU); else ctx.arc(x, y, rr + 1.5, 0, TAU);
  });
  // (v 'bare': its dark glasses are off, for the face it makes on a plague needle or in a cloud)
  GEAR.killerT.all = outfit([], [{ has: function (look, v) { return look.stage >= 3 && v !== 'bare'; }, box: GEAR.killerT.shades.box, draw: GEAR.killerT.shades.draw }, GEAR.killerT.suit, GEAR.killerT.hat]);

  // The picture of one part of a look (made the first time it is needed).
  function gearSheet(type, part, r, look, v) {
    var key = 'gear' + type + part + look.stage + (look.attack ? 'a' : '') + (v || '');
    var s = sheets[key];
    if (!s) {
      var G = GEAR[type][part], b = G.box(look, v);
      s = sheet(key, 1, (b[1] - b[0]) / 2 * r + 3, function (c) { G.draw(c, 0, 0, r, look, v); }, (b[3] - b[2]) / 2 * r + 3, -(b[0] + b[1]) / 2 * r, -(b[2] + b[3]) / 2 * r);
    }
    return s;
  }

  // Draw one part of a cell's look, if its look has it. sprite: from a picture of it
  // (cells on the playfield, which are all one size). v: which version of the part, if
  // it has more than one.
  function gear(ctx, type, part, x, y, r, look, sprite, v) {
    var G = GEAR[type][part];
    if (!G.has(look, v)) return;
    if (!sprite) { G.draw(ctx, x, y, r, look, v); return; }
    var s = gearSheet(type, part, r, look, v);
    // put on whole canvas pixels: a plain copy, with nothing to smooth (the cell stands
    // still, so being up to half a pixel out does not show)
    ctx.drawImage(s.c, 0, 0, s.cw, s.ch, (Math.round((x - s.ox) * baseK + baseX) - baseX) / baseK, (Math.round((y - s.oy) * baseK + baseY) - baseY) / baseK, s.w, s.h);
  }

  // The same for a part that turns about (x, y) to point along `ang`.
  function gearTurned(ctx, type, part, x, y, r, look, sprite, ang, v) {
    var G = GEAR[type][part];
    if (!G.has(look, v)) return;
    if (sprite) { stampTurned(ctx, gearSheet(type, part, r, look, v), 0, x, y, ang); return; }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    G.draw(ctx, 0, 0, r, look, v);
    ctx.restore();
  }

  // A secret agent's rail gun: how far below the cell's middle it is held, and how far
  // its muzzle is from there, both in cell radii.
  var GUN_Y = 0.42, GUN_LEN = 1.92;

  // look.attack: a ninja's headband, and a kunai in its hand. look.support: a big
  // scroll on its back. Both: a mask as well, over its mouth and granules.
  function eosinophilBody(ctx, x, y, r, t, aim, busy, look, sprite) {
    var i, a, master = look.attack && look.support;
    gear(ctx, 'eosinophil', 'scroll', x, y, r, look, sprite);
    for (i = -1; i <= 1; i += 2) {
      ctx.beginPath();
      ctx.ellipse(x + i * r * 0.5, y - r * 0.78, r * 0.44, r * 0.3, i * 0.55 + Math.sin(t * 2.2) * 0.06 * i, 0, TAU);
      paint(ctx, '#8e63c7', 2.4);
    }
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    paint(ctx, COLORS.eosinophil);
    ctx.fillStyle = '#d9432f';
    for (i = 0; i < 9 && !master; i++) {
      a = 0.32 + (i / 8) * (Math.PI - 0.64);
      var d = r * (i % 2 ? 0.52 : 0.76);
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.95 + r * 0.04, r * 0.085, 0, TAU);
      ctx.fill();
    }
    eyes(ctx, x, y, r, aim, busy ? 'angry' : undefined);
    if (!master) mouth(ctx, x, y, r, busy ? 'flat' : 'smile');
    if (look.attack) {
      // the tails of the headband, streaming
      var kx = x + r * 0.87, ky = y - r * 0.5, fl = Math.sin(t * 4.2) * r * 0.12;
      ctx.beginPath();
      ctx.moveTo(kx, ky);
      ctx.quadraticCurveTo(x + r * 1.3, y - r * 0.85 + fl, x + r * 1.7, y - r * 0.62 - fl);
      ctx.moveTo(kx, ky);
      ctx.quadraticCurveTo(x + r * 1.3, y - r * 0.35 - fl, x + r * 1.6, y - r * 0.18 + fl);
      cord(ctx, '#5e3d94', 2.4);
      gear(ctx, 'eosinophil', 'front', x, y, r, look, sprite);
    }
  }

  // An eosinophil as it looked the moment it flash-stepped away (for its afterimages).
  function ghostSheet(look) {
    var r = CTD.TOWERS.eosinophil.radius;
    return sheets['ghost' + (look.attack ? 'a' : '') + (look.support ? 's' : '')] || sheet('ghost' + (look.attack ? 'a' : '') + (look.support ? 's' : ''), 1, r * 2.18 + 3, function (c) {
      eosinophilBody(c, 0, 0, r, 0, 0, true, look, false);
    }, r * 1.25 + 3, 0, 0);
  }

  // o: { t (time), aim, flash, dim, plasma, eat (macrophage lunge), sniper (killer T taking aim),
  //      look (how its upgrades show: see "upgrade looks" above; nothing = as placed),
  //      sprite (a cell on the playfield: the fixed parts of its look come from pictures),
  //      cast (an archmage helper T: the colour of the antigen its staff glows with),
  //      casting (...and it is at work on that antigen just now: an aura, rising sparks),
  //      gun, charge (a secret agent killer T: the way its rail gun points, and how far
  //      along it is in taking aim, 0 to 1),
  //      busy (eosinophil getting ready to strike a parasite, or striking it),
  //      panic (on a plague needle), woozy (in a plague cloud) }
  Draw.tower = function (ctx, type, x, y, r, o) {
    o = o || {};
    var t = o.t || 0, aim = o.aim || 0, look = o.look || NOLOOK, stage = look.stage, q;
    var sprite = !!o.sprite && Draw.sprites; // the fixed parts of its look come from pictures
    ctx.save();
    if (o.dim) ctx.globalAlpha *= 0.55;
    var alpha = ctx.globalAlpha;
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
      if (look.support) {
        // the antenna, and the signal going out from it
        gear(ctx, type, 'antenna', x, y, r, look, sprite);
        ctx.lineWidth = 1.7;
        ctx.strokeStyle = '#b8651a';
        for (q = 0; q < 2; q++) {
          var sp = (t * 0.8 + q * 0.5) % 1, sr = r * (0.34 + sp * 0.5);
          ctx.globalAlpha = alpha * (1 - sp);
          ctx.beginPath();
          ctx.arc(x + r * 0.55, y - r * 1.72, sr, -0.6, 0.6);
          ctx.moveTo(x + r * 0.55 + Math.cos(Math.PI - 0.6) * sr, y - r * 1.72 + Math.sin(Math.PI - 0.6) * sr);
          ctx.arc(x + r * 0.55, y - r * 1.72, sr, Math.PI - 0.6, Math.PI + 0.6);
          ctx.stroke();
        }
        ctx.globalAlpha = alpha;
      }
      if (o.tam) {
        // turned by a tumor: horns, a body gone dark violet, yellow eyes, and fangs
        for (q = -1; q <= 1; q += 2) {
          ctx.beginPath();
          ctx.moveTo(x + q * r * 0.36, y - r * 0.82);
          ctx.quadraticCurveTo(x + q * r * 0.62, y - r * 1.5, x + q * r * 0.98, y - r * 1.42);
          ctx.quadraticCurveTo(x + q * r * 0.86, y - r * 1.0, x + q * r * 0.78, y - r * 0.56);
          ctx.closePath();
          paint(ctx, '#3a1d5c', 2);
        }
      }
      blob(ctx, x, y, r, 5, 0.11, t * 1.6);
      paint(ctx, o.tam ? '#7a3fb0' : COLORS.macrophage);
      eyes(ctx, x, y, r, aim, o.tam ? 'evil' : undefined);
      if (o.tam && !eat) {
        // a wide grin, full of teeth
        ctx.beginPath();
        ctx.moveTo(x - r * 0.52, y + r * 0.34);
        ctx.quadraticCurveTo(x, y + r * 0.5, x + r * 0.52, y + r * 0.34);
        ctx.quadraticCurveTo(x, y + r * 0.98, x - r * 0.52, y + r * 0.34);
        paint(ctx, '#3a0f1c', 1.8);
        ctx.beginPath();
        for (q = 0; q < 4; q++) {
          var fx = x - r * 0.36 + q * r * 0.24;
          ctx.moveTo(fx - r * 0.08, y + r * 0.4 + (q === 0 || q === 3 ? -r * 0.02 : r * 0.03));
          ctx.lineTo(fx, y + r * 0.62);
          ctx.lineTo(fx + r * 0.08, y + r * 0.4 + (q === 0 || q === 3 ? -r * 0.02 : r * 0.03));
        }
        ctx.fillStyle = '#fff';
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = INK;
        ctx.stroke();
      } else if (!look.attack) mouth(ctx, x, y, r, face);
      else if (face === 'smile' && !faceOverride) gear(ctx, type, 'grin', x, y, r, look, sprite);
      else bigMouth(ctx, x, y, r, face);
    } else if (type === 'cart') {
      cartBody(ctx, x, y, r, t, aim, o, alpha);
    } else if (type === 'neutrophil') {
      neutrophilGuy(ctx, x, y + r * 0.12, r * 0.72, { state: 'idle', time: t, dir: aim });
    } else if (type === 'mast') {
      mastBody(ctx, x, y, r, t, aim, 0);
    } else if (type === 'eosinophil') {
      eosinophilBody(ctx, x, y, r, t, aim, o.busy, look, sprite);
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
      gear(ctx, type, 'kit', x, y, r, look, sprite);
    } else if (type === 'dc') {
      gear(ctx, type, 'bun', x, y, r, look, sprite);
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
      gear(ctx, type, 'kit', x, y, r, look, sprite);
    } else if (type === 'helperT') {
      if (o.casting) {
        // casting: a glow of the antigen's colour round it
        ctx.globalAlpha = alpha * (0.2 + 0.1 * Math.sin(t * 6));
        ctx.beginPath();
        ctx.arc(x, y, r * (1.75 + 0.1 * Math.sin(t * 6)), 0, TAU);
        ctx.fillStyle = o.cast;
        ctx.fill();
        ctx.globalAlpha = alpha;
      }
      if (!sprite) gear(ctx, type, 'cape', x, y, r, look);
      stubs(ctx, x, y, r, 8, t * 0.4);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      paint(ctx, COLORS.helperT);
      eyes(ctx, x, y, r, aim);
      mouth(ctx, x, y, r, 'smile');
      if (sprite) gear(ctx, type, 'all', x, y, r, look, true);
      else {
        gear(ctx, type, 'hat', x, y, r, look);
        gear(ctx, type, 'staff', x, y, r, look);
      }
      if (stage >= 3) {
        if (o.cast) {
          // the orb of its staff takes the colour of the antigen it has detected
          var ox = x + r * 1.3, oy = y - r * 0.95;
          ctx.globalAlpha = alpha * (o.casting ? 0.5 + 0.25 * Math.sin(t * 9) : 0.42);
          ctx.beginPath();
          ctx.arc(ox, oy, r * (o.casting ? 0.62 + 0.1 * Math.sin(t * 9) : 0.5), 0, TAU);
          ctx.fillStyle = o.cast;
          ctx.fill();
          ctx.globalAlpha = alpha;
          ctx.beginPath();
          ctx.arc(ox, oy, r * 0.27, 0, TAU);
          paint(ctx, mixColor(o.cast, '#ffffff', 0.35), 2);
        }
        // motes of light: going round the archmage, or streaming upwards as it casts
        ctx.beginPath();
        for (q = 0; q < (o.casting ? 6 : 3); q++) {
          var mx, my, ms;
          if (o.casting) {
            var up = (t * 0.75 + q / 6) % 1;
            mx = x + (q - 2.5) * r * 0.52 + Math.sin(t * 3 + q * 1.9) * r * 0.12;
            my = y + r * 1.05 - up * r * 2.9;
            ms = r * 0.26 * Math.sin(up * Math.PI);
          } else {
            var ma = t * 0.9 + q * TAU / 3;
            mx = x + Math.cos(ma) * r * 1.55;
            my = y + Math.sin(ma) * r * 1.2 + r * 0.1;
            ms = r * (0.2 + 0.05 * Math.sin(t * 5 + q * 2));
          }
          for (var mi = 0; mi < 8; mi++) {
            var mb = (mi / 8) * TAU - Math.PI / 2, md = mi % 2 ? ms * 0.38 : ms;
            if (mi) ctx.lineTo(mx + Math.cos(mb) * md, my + Math.sin(mb) * md); else ctx.moveTo(mx + Math.cos(mb) * md, my + Math.sin(mb) * md);
          }
          ctx.closePath();
        }
        paint(ctx, o.casting ? mixColor(o.cast, '#ffffff', 0.6) : '#dff1ff', 1.2);
      }
    } else if (type === 'bcell') {
      // look 2, a germ buster: an antibody pack on its back, and goggles.
      // look 3 (the Plasma Cell upgrade): bigger, with a second ring of glowing antibodies
      // going round it the other way; it keeps the pack and goggles if it earned them.
      var plasma = o.plasma || stage >= 3, rr = plasma ? r * 1.22 : r, fr = plasma ? r * 1.1 : r;
      if (!sprite) gear(ctx, type, 'pack', x, y, r, look);
      if (stage >= 3) {
        ctx.beginPath();
        for (q = 0; q < 8; q++) {
          var ga = (q / 8) * TAU - t * 0.45, gx = x + Math.cos(ga) * (rr + 17), gy = y + Math.sin(ga) * (rr + 17);
          ctx.moveTo(gx + 7.5, gy);
          ctx.arc(gx, gy, 7.5, 0, TAU);
        }
        ctx.fillStyle = 'rgba(255, 214, 92, ' + (0.36 + 0.14 * Math.sin(t * 3)) + ')';
        ctx.fill();
        antibodyRing(ctx, x, y, rr + 13, 8, -t * 0.45, 9, '#f2a31c', 2.5);
      }
      antibodyRing(ctx, x, y, rr, 6, t * 0.3, 8, COLORS.antibody, 2.2);
      ctx.beginPath();
      if (plasma) ctx.ellipse(x, y, rr * 1.08, rr * 0.92, 0, 0, TAU); else ctx.arc(x, y, rr, 0, TAU);
      paint(ctx, plasma ? '#ffe08a' : COLORS.bcell);
      eyes(ctx, x, y, fr, aim);
      mouth(ctx, x, y, fr, 'smile');
      gear(ctx, type, sprite ? 'all' : 'goggles', x, y, r, look, sprite);
    } else if (type === 'killerT') {
      stubs(ctx, x, y, r, 8, -t * 0.4);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      paint(ctx, COLORS.killerT);
      // a secret agent has dark glasses instead of eyes (a red glint in one of them when
      // it takes aim), unless it is making a face
      var shades = stage >= 3 && !faceOverride;
      if (!shades) eyes(ctx, x, y, r, aim, o.sniper ? 'sniper' : 'angry');
      mouth(ctx, x, y, r, o.sniper ? 'flat' : 'frown');
      if (sprite) gear(ctx, type, 'all', x, y, r, look, true, shades ? '' : 'bare');
      else {
        if (shades) gear(ctx, type, 'shades', x, y, r, look);
        gear(ctx, type, 'suit', x, y, r, look);
        gear(ctx, type, 'hat', x, y, r, look);
      }
      if (shades && o.sniper) {
        ctx.beginPath();
        ctx.arc(x + r * 0.36 + Math.cos(aim) * r * 0.1, y - r * 0.12 + Math.sin(aim) * r * 0.1, r * 0.09, 0, TAU);
        ctx.fillStyle = '#ff4d4d';
        ctx.fill();
      }
      if (stage >= 3) {
        // the rail gun, in front of everything, pointing wherever it is aiming
        var gun = o.gun === undefined ? aim : o.gun, gc = Math.cos(gun), gs = Math.sin(gun), flip = gc < 0 ? -1 : 1;
        var gpx = x, gpy = y + r * GUN_Y, charge = o.charge || 0;
        gearTurned(ctx, type, 'cannon', gpx, gpy, r, look, sprite, gun, flip < 0 ? 'flip' : '');
        if (charge > 0) railCharge(ctx, gpx, gpy, r, t, alpha, gun, charge);
      }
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

  // A rail gun charging (its mount at gpx, gpy, pointing along `gun`): the vents and
  // the rails glow blue, and sparks gather at the muzzle. charge: 0..1.
  function railCharge(ctx, gpx, gpy, r, t, alpha, gun, charge) {
    // charging: the vents and the rails glow blue, and sparks gather at the muzzle
    var gc = Math.cos(gun), gs = Math.sin(gun), flip = gc < 0 ? -1 : 1, q;
    var beat = 0.5 + 0.5 * Math.sin(t * 16), mx = gpx + gc * r * GUN_LEN, my = gpy + gs * r * GUN_LEN;
    ctx.globalAlpha = alpha * (0.3 + 0.4 * charge) * (0.7 + 0.3 * beat);
    ctx.beginPath();
    for (q = 0; q < 3; q++) {
      var va = r * (0.48 + q * 0.22), vs = r * 0.09 * flip, vx = gpx + gc * va - gs * vs, vy = gpy + gs * va + gc * vs;
      ctx.moveTo(vx + r * 0.2, vy);
      ctx.arc(vx, vy, r * 0.2, 0, TAU);
    }
    ctx.fillStyle = '#6fd4ff';
    ctx.fill();
    ctx.globalAlpha = alpha * charge;
    ctx.beginPath();
    ctx.moveTo(gpx + gc * r * 1.02, gpy + gs * r * 1.02);
    ctx.lineTo(mx, my);
    ctx.lineWidth = r * 0.13;
    ctx.lineCap = 'butt';
    ctx.strokeStyle = '#b8ecff';
    ctx.stroke();
    ctx.globalAlpha = alpha * (0.35 + 0.25 * beat);
    ctx.beginPath();
    ctx.arc(mx, my, r * (0.22 + 0.34 * charge), 0, TAU);
    ctx.fillStyle = '#5fc8ff';
    ctx.fill();
    ctx.globalAlpha = alpha;
    // (more of them, and bigger, the nearer it is to firing)
    ctx.beginPath();
    for (q = 0; q < Math.round(4 + 6 * charge); q++) {
      var ph = (t * 1.5 + q * 0.37) % 1, pa = q * 2.4 + t * 0.9, pd = (1 - ph) * r * 1.15, ps = r * (0.05 + 0.08 * ph);
      ctx.moveTo(mx + Math.cos(pa) * pd + ps, my + Math.sin(pa) * pd);
      ctx.arc(mx + Math.cos(pa) * pd, my + Math.sin(pa) * pd, ps, 0, TAU);
    }
    ctx.fillStyle = '#c8f0ff';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(mx, my, r * (0.08 + 0.18 * charge), 0, TAU);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }

  // What a CAR-T's rail gun is drawn as: the killer T-cell's, from its last outfit.
  var CARLOOK = { stage: 3, attack: true, support: true, kit: true };

  // CAR-T: still a killer T-cell (the blue body, the glare), with machine parts added:
  // a steel plate over half its face with a lens for an eye, a chest plate with its
  // core, an aerial, two jointed arms and boots. Its receptors are of two kinds, as a
  // real CAR-T's are: a couple of its own T-cell receptors still stand on its back
  // (blue, as it was born with them), and each hand is an engineered one, a CAR
  // (orange, forked like the antibody its grip is made from).
  //   o.engaged   it is attacking a tumor cell just now
  //   o.raise     0..1: its arms are going up over its head (it is getting ready)
  //   o.saw       0..1: how far its hands have turned into chainsaws (up there; they
  //               turn back when it stands down), o.sawGleam: 1..0, a glint as they lock
  //   o.swing     0..1: its arms are coming down from over its head, to point at the tumor
  //   o.dash      it is charging (streaks behind it, and its feet go like the clappers)
  //   o.hunt      it has a target (its arms reach for it)
  //   o.alert     it has found tumor: the lens is red
  //   o.gleam     1..0 from the moment it found it: the lens flares
  //   o.walk      it is walking (its boots go up and down)
  //   o.exhausted it has stopped: grey, slumped, eyes shut, lens dark
  //   o.gunUp     how far its rail gun is out (0..1: it swings down from straight up
  //               until it points along o.gun), and o.charge, how near it is to firing
  function cartBody(ctx, x, y, r, t, aim, o, alpha) {
    var out = !!o.exhausted, gunUp = Math.max(0, Math.min(1, o.gunUp || 0)), active = !out && (o.engaged || o.hunt) && gunUp <= 0, i, side, a;
    var body = out ? '#7c85ad' : COLORS.killerT, plate = out ? '#77708a' : COLORS.cart, dark = out ? '#555066' : '#46307f';
    var trim = out ? '#8f9a8a' : '#7be36a', steel = out ? '#9a9aa5' : '#c9ced8', car = out ? '#a08a70' : '#ff8a2a', tcr = out ? '#8d93ad' : '#8fa6ff';
    var alert = !out && !!o.alert, gleam = alert ? Math.max(0, Math.min(1, o.gleam || 0)) : 0;
    var saw = out ? 0 : Math.max(0, Math.min(1, o.saw || 0));
    var raise = out ? 0 : Math.max(0, Math.min(1, o.raise || 0)), swing = out ? 0 : Math.max(0, Math.min(1, o.swing || 0));
    if (out) y += r * 0.1;
    y -= r * 0.1 * raise * (1 - swing); // (it rises on its toes as its arms go up)
    if (o.dash) {
      // charging: streaks behind it
      var bc = -Math.cos(aim), bs = -Math.sin(aim);
      ctx.lineCap = 'round';
      for (i = 0; i < 4; i++) {
        var ph = (t * 3 + i * 0.25) % 1, off = (i - 1.5) * r * 0.5, d0 = r * (1.1 + ph * 0.9), d1 = d0 + r * (0.5 + 0.5 * (1 - ph));
        ctx.globalAlpha = alpha * 0.75 * (1 - ph);
        ctx.beginPath();
        ctx.moveTo(x + bc * d0 - bs * off, y + bs * d0 + bc * off);
        ctx.lineTo(x + bc * d1 - bs * off, y + bs * d1 + bc * off);
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
      }
      ctx.globalAlpha = alpha;
    }
    // boots
    for (side = -1; side <= 1; side += 2) {
      var lift = o.walk && !out ? Math.max(0, Math.sin(t * (o.dash ? 24 : 11) + (side > 0 ? Math.PI : 0))) * r * 0.22 : 0;
      ctx.beginPath();
      ctx.roundRect(x + side * r * 0.42 - r * 0.24, y + r * 0.8 - lift, r * 0.48, r * 0.4, r * 0.12);
      paint(ctx, steel, 2);
    }
    // arms: at rest they hang at its sides; with a target they reach for it. Getting
    // ready to attack, they go straight up (raise), the hands turn into chainsaws up
    // there (saw), and then they come down on the tumor cell (swing).
    for (side = -1; side <= 1; side += 2) {
      var grip = o.engaged && saw <= 0 ? 0.5 + 0.5 * Math.sin(t * 18 + side) : 0;
      var sx, sy, ex, ey, hx, hy, ha;
      if (active) {
        sx = x + Math.cos(aim + side * 1.2) * r * 0.9; sy = y + Math.sin(aim + side * 1.2) * r * 0.9;
        hx = x + Math.cos(aim + side * 0.42) * r * (1.5 + 0.14 * grip); hy = y + Math.sin(aim + side * 0.42) * r * (1.5 + 0.14 * grip);
        ex = (sx + hx) / 2 + Math.cos(aim + side * 1.5) * r * 0.3; ey = (sy + hy) / 2 + Math.sin(aim + side * 1.5) * r * 0.3;
        ha = aim - side * 0.25;
      } else {
        sx = x + side * r * 0.88; sy = y + r * 0.1;
        ex = x + side * r * (out ? 1.12 : 1.3); ey = y + r * 0.5;
        hx = x + side * r * (out ? 1.02 : 1.12); hy = y + r * (out ? 1.02 : 0.92);
        ha = Math.PI / 2;
      }
      if (raise > 0) {
        // up: hands high over its head, pointing at the sky
        var u = [x + side * r * 0.86, y - r * 0.25, x + side * r * 1.42, y - r * 0.85, x + side * r * 1.0, y - r * 1.8, -Math.PI / 2 + side * 0.24];
        var from = [sx, sy, ex, ey, hx, hy, ha], k = raise;
        if (swing > 0) {
          // ...and down: drawn in close, the saws on the tumor cell
          var cx0 = x + Math.cos(aim + side * 1.2) * r * 0.9, cy0 = y + Math.sin(aim + side * 1.2) * r * 0.9;
          var cx2 = x + Math.cos(aim + side * 0.42) * r * 1.15, cy2 = y + Math.sin(aim + side * 0.42) * r * 1.15;
          from = u;
          u = [cx0, cy0, (cx0 + cx2) / 2 + Math.cos(aim + side * 1.5) * r * 0.3, (cy0 + cy2) / 2 + Math.sin(aim + side * 1.5) * r * 0.3, cx2, cy2, aim - side * 0.2];
          k = swing;
        }
        sx = from[0] + (u[0] - from[0]) * k; sy = from[1] + (u[1] - from[1]) * k;
        ex = from[2] + (u[2] - from[2]) * k; ey = from[3] + (u[3] - from[3]) * k;
        hx = from[4] + (u[4] - from[4]) * k; hy = from[5] + (u[5] - from[5]) * k;
        var turn = u[6] - from[6];
        while (turn > Math.PI) turn -= TAU;
        while (turn < -Math.PI) turn += TAU;
        ha = from[6] + turn * k;
      }
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.lineTo(hx, hy);
      cord(ctx, steel, r * 0.2);
      ctx.beginPath();
      ctx.arc(ex, ey, r * 0.13, 0, TAU);
      paint(ctx, plate, 1.5);
      if (saw > 0.02) {
        // the hand has become a chainsaw: the bar slides out of an orange housing, and
        // the chain runs round it (fast, once it is cutting)
        ctx.save();
        ctx.translate(hx, hy);
        ctx.rotate(ha);
        if (o.engaged) ctx.translate(Math.sin(t * 70 + side) * 0.7, 0); // it judders
        var bar = r * 1.3 * saw, run = (t * (o.engaged ? 9 : 2.5)) % 1;
        ctx.beginPath();
        ctx.roundRect(r * 0.1, -r * 0.2, bar, r * 0.4, r * 0.2);
        paint(ctx, '#cfd4de', 1.8);
        // the chain's teeth, running round the bar
        ctx.beginPath();
        for (i = 0; i < 6; i++) {
          var tx = r * (0.22 + (i + run) * 0.22);
          if (tx > r * 0.1 + bar - r * 0.16) continue;
          ctx.moveTo(tx, -r * 0.2); ctx.lineTo(tx + r * 0.09, -r * 0.37); ctx.lineTo(tx + r * 0.15, -r * 0.2);
          ctx.moveTo(tx, r * 0.2); ctx.lineTo(tx - r * 0.09, r * 0.37); ctx.lineTo(tx - r * 0.15, r * 0.2);
        }
        ctx.lineJoin = 'round';
        ctx.fillStyle = '#eef1f6';
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = INK;
        ctx.stroke();
        if (bar > r * 0.5) {
          ctx.beginPath();
          ctx.moveTo(r * 0.3, 0);
          ctx.lineTo(r * 0.1 + bar - r * 0.22, 0);
          ctx.lineWidth = 1.3;
          ctx.strokeStyle = '#8d95a6';
          ctx.stroke();
        }
        // the housing (it is the CAR's colour: the hand turned into it)
        ctx.beginPath();
        ctx.roundRect(-r * 0.3, -r * 0.3, r * 0.62, r * 0.6, r * 0.12);
        paint(ctx, car, 2);
        ctx.fillStyle = INK;
        ctx.fillRect(-r * 0.16, -r * 0.14, r * 0.07, r * 0.28);
        ctx.fillRect(-r * 0.02, -r * 0.14, r * 0.07, r * 0.28);
        if (o.sawGleam > 0) {
          // a gleam at the tip as the saw locks out
          var gl = r * (0.3 + 0.9 * o.sawGleam), gw = r * 0.07 * o.sawGleam, gx = r * 0.1 + bar;
          ctx.beginPath();
          ctx.moveTo(gx - gl, 0); ctx.lineTo(gx, -gw); ctx.lineTo(gx + gl, 0); ctx.lineTo(gx, gw);
          ctx.closePath();
          ctx.moveTo(gx, -gl); ctx.lineTo(gx + gw, 0); ctx.lineTo(gx, gl); ctx.lineTo(gx - gw, 0);
          ctx.closePath();
          ctx.fillStyle = '#ffffff';
          ctx.fill();
        }
        ctx.restore();
        continue;
      }
      // the hand is a CAR: a forked grip (it opens and shuts) with a knob on each tip
      var open = 0.6 - 0.38 * grip;
      ctx.beginPath();
      ctx.moveTo(hx + Math.cos(ha - open) * r * 0.4, hy + Math.sin(ha - open) * r * 0.4);
      ctx.lineTo(hx, hy);
      ctx.lineTo(hx + Math.cos(ha + open) * r * 0.4, hy + Math.sin(ha + open) * r * 0.4);
      cord(ctx, car, r * 0.13);
      for (i = -1; i <= 1; i += 2) {
        ctx.beginPath();
        ctx.arc(hx + Math.cos(ha + i * open) * r * 0.42, hy + Math.sin(ha + i * open) * r * 0.42, r * 0.1, 0, TAU);
        paint(ctx, car, 1.4);
      }
    }
    // on its back, two of the receptors it was born with (they stand still)
    for (i = 0; i < 2; i++) {
      a = -2.62 + i * 0.5;
      var c = Math.cos(a), sn = Math.sin(a), bx = x + c * (r + r * 0.42), by = y + sn * (r + r * 0.42);
      ctx.beginPath();
      ctx.moveTo(x + c * r * 0.9, y + sn * r * 0.9);
      ctx.lineTo(bx, by);
      ctx.moveTo(bx - sn * r * 0.2, by + c * r * 0.2);
      ctx.lineTo(bx + sn * r * 0.2, by - c * r * 0.2);
      cord(ctx, tcr, r * 0.12);
    }
    // the aerial
    ctx.beginPath();
    ctx.moveTo(x + r * 0.34, y - r * 0.9);
    ctx.lineTo(x + r * 0.52, y - r * 1.5);
    cord(ctx, steel, 1.6);
    ctx.beginPath();
    ctx.arc(x + r * 0.52, y - r * 1.5, r * 0.13, 0, TAU);
    paint(ctx, out ? '#5a5466' : alert ? '#ff4d4d' : Math.sin(t * 5) > 0 ? '#7be36a' : '#3f8a3a', 1.5);
    // the body: a killer T-cell's
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    paint(ctx, body);
    var saved = faceOverride;
    faceOverride = null;
    eyes(ctx, x, y, r, aim, out ? 'sleep' : 'angry');
    mouth(ctx, x, y, r, o.engaged ? 'flat' : 'frown');
    faceOverride = saved;
    // plating, cut to the body's outline: the chest, and one side of the face
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r - 1.3, 0, TAU);
    ctx.clip();
    ctx.beginPath();
    ctx.moveTo(x - r, y + r * 0.66);
    ctx.lineTo(x - r * 0.3, y + r * 0.66);
    ctx.lineTo(x, y + r * 0.82);
    ctx.lineTo(x + r * 0.3, y + r * 0.66);
    ctx.lineTo(x + r, y + r * 0.66);
    ctx.lineTo(x + r, y + r * 1.1);
    ctx.lineTo(x - r, y + r * 1.1);
    ctx.closePath();
    paint(ctx, plate, 1.8);
    ctx.beginPath();
    ctx.moveTo(x - r, y - r);
    ctx.lineTo(x - r * 0.2, y - r);
    ctx.lineTo(x - r * 0.06, y - r * 0.2);
    ctx.lineTo(x - r * 0.3, y + r * 0.26);
    ctx.lineTo(x - r, y + r * 0.4);
    ctx.closePath();
    paint(ctx, steel, 1.8);
    ctx.fillStyle = trim;
    ctx.fillRect(x - r, y + r * 0.27, r * 0.72, r * 0.09);
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(x - r * 0.24, y - r * 0.7, r * 0.045, 0, TAU);
    ctx.arc(x - r * 0.78, y + r * 0.12, r * 0.045, 0, TAU);
    ctx.fill();
    ctx.restore();
    // the lens
    ctx.beginPath();
    ctx.arc(x - r * 0.42, y - r * 0.12, r * 0.25, 0, TAU);
    paint(ctx, dark, 1.8);
    ctx.beginPath();
    ctx.arc(x - r * 0.42 + (out ? 0 : Math.cos(aim) * r * 0.05), y - r * 0.12 + (out ? 0 : Math.sin(aim) * r * 0.05), r * 0.13, 0, TAU);
    ctx.fillStyle = out ? '#2c2838' : alert ? '#ff2a2a' : '#fff27a';
    ctx.fill();
    if (alert) {
      // it has found tumor: the lens burns red, with a glint that flares up at the
      // moment it sees it and then keeps winking
      var lx = x - r * 0.42, ly = y - r * 0.12, wink = Math.pow(0.5 + 0.5 * Math.sin(t * 3.2), 6);
      var flare = Math.max(gleam * gleam * (3 - 2 * gleam), wink * 0.45);
      ctx.save();
      ctx.globalAlpha = alpha * (0.3 + 0.3 * flare);
      ctx.beginPath();
      ctx.arc(lx, ly, r * (0.3 + 0.22 * flare), 0, TAU);
      ctx.fillStyle = '#ff3b30';
      ctx.fill();
      ctx.globalAlpha = alpha;
      if (flare > 0.03) {
        var fl = r * (0.25 + 1.1 * flare), fw = r * (0.03 + 0.06 * flare);
        ctx.beginPath();
        ctx.moveTo(lx - fl, ly); ctx.lineTo(lx, ly - fw); ctx.lineTo(lx + fl, ly); ctx.lineTo(lx, ly + fw);
        ctx.closePath();
        ctx.moveTo(lx, ly - fl * 0.6); ctx.lineTo(lx + fw, ly); ctx.lineTo(lx, ly + fl * 0.6); ctx.lineTo(lx - fw, ly);
        ctx.closePath();
        ctx.fillStyle = '#ffd0c8';
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(lx, ly, r * (0.05 + 0.05 * flare), 0, TAU);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.restore();
    }
    // the core, in the middle of the chest plate
    ctx.beginPath();
    ctx.arc(x, y + r * 0.84, r * 0.13, 0, TAU);
    paint(ctx, out ? '#6a5a4a' : '#ff8a2a', 1.5);
    // the rail gun it had as a killer T-cell: it comes up pointing at the sky, and
    // falls level until it points at its target
    if (gunUp > 0) {
      var gun = o.gun === undefined ? aim : o.gun, e = gunUp * gunUp * (3 - 2 * gunUp);
      var diff = gun + Math.PI / 2;
      while (diff > Math.PI) diff -= TAU;
      while (diff < -Math.PI) diff += TAU;
      var ang = -Math.PI / 2 + diff * e, gpx = x, gpy = y + r * GUN_Y, k = Math.min(1, gunUp * 2.5);
      ctx.save();
      ctx.globalAlpha = alpha * Math.min(1, gunUp * 4);
      ctx.translate(gpx, gpy);
      ctx.scale(k, k);
      gearTurned(ctx, 'killerT', 'cannon', 0, 0, r, CARLOOK, false, ang, Math.cos(ang) < 0 ? 'flip' : '');
      ctx.restore();
      if (gunUp >= 1 && o.charge > 0) railCharge(ctx, gpx, gpy, r, t, alpha, ang, Math.min(1, o.charge));
    }
  }

  // ---------------------------------------------------------------- cancer

  // What a tumor cell of each clone looks like: [fill, shade]. (Clone A is the mauve
  // of the tumor itself; the later clones take the colour of their antigen.)
  var TUMOR = { tumor: ['#b0567f', '#7a2f5a'], tumorB: ['#4f9f93', '#256257'], tumorC: ['#c49632', '#7d5a0c'] };
  var TUMOR_GROW = 0.5; // seconds a new tumor cell takes to bud off its parent (drawing only)

  // One tumor cell: lumpy, with a nucleus far too big for it.
  //   o.antigen  which clone (its colour)
  //   o.mhc      false: it has thrown its MHC away (bald and pale; otherwise it has
  //              little flags all round: the MHC a killer T-cell reads)
  //   o.root     the cell it all began with: two nuclei, and a face
  //   o.seed     0..1, so that no two look the same
  function tumorBody(ctx, x, y, r, o) {
    var col = TUMOR[o.antigen] || TUMOR.tumor, seed = o.seed || 0, i, a;
    if (o.mhc !== false) {
      // MHC: short pegs with a square flag
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = INK;
      ctx.beginPath();
      for (i = 0; i < 5; i++) {
        a = (i / 5) * TAU + seed * 6;
        ctx.moveTo(x + Math.cos(a) * r * 0.9, y + Math.sin(a) * r * 0.9);
        ctx.lineTo(x + Math.cos(a) * r * 1.26, y + Math.sin(a) * r * 1.26);
      }
      ctx.stroke();
      ctx.fillStyle = '#fff6d8';
      for (i = 0; i < 5; i++) {
        a = (i / 5) * TAU + seed * 6;
        ctx.fillRect(x + Math.cos(a) * r * 1.3 - 1.6, y + Math.sin(a) * r * 1.3 - 1.6, 3.2, 3.2);
        ctx.strokeRect(x + Math.cos(a) * r * 1.3 - 1.6, y + Math.sin(a) * r * 1.3 - 1.6, 3.2, 3.2);
      }
    }
    ctx.beginPath();
    for (i = 0; i <= 26; i++) {
      a = (i / 26) * TAU;
      var rr = r * (1 + 0.12 * Math.sin(3 * a + seed * 9) + 0.07 * Math.sin(5 * a + seed * 17));
      if (i === 0) ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); else ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath();
    paint(ctx, o.mhc === false ? mixColor(col[0], '#ffffff', 0.42) : col[0], 2.2);
    // the nucleus (two, in the root)
    ctx.fillStyle = o.mhc === false ? mixColor(col[1], '#ffffff', 0.25) : col[1];
    ctx.beginPath();
    if (o.root) {
      ctx.ellipse(x - r * 0.3, y - r * 0.38, r * 0.34, r * 0.26, seed * 3, 0, TAU);
      ctx.ellipse(x + r * 0.32, y - r * 0.34, r * 0.28, r * 0.24, -seed * 2, 0, TAU);
    } else {
      ctx.ellipse(x + r * 0.1 * Math.cos(seed * 7), y + r * 0.06 * Math.sin(seed * 5), r * 0.5, r * 0.38, seed * 3, 0, TAU);
    }
    ctx.fill();
    if (o.root) {
      // a face: two eyes that do not match, in its nuclei, and a crooked grin
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(x - r * 0.3, y - r * 0.38, r * 0.17, 0, TAU);
      ctx.arc(x + r * 0.32, y - r * 0.34, r * 0.11, 0, TAU);
      ctx.fill();
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(x - r * 0.27, y - r * 0.36, r * 0.07, 0, TAU);
      ctx.arc(x + r * 0.33, y - r * 0.33, r * 0.05, 0, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x - r * 0.5, y + r * 0.22);
      ctx.lineTo(x - r * 0.25, y + r * 0.42);
      ctx.lineTo(x - r * 0.05, y + r * 0.26);
      ctx.lineTo(x + r * 0.15, y + r * 0.44);
      ctx.lineTo(x + r * 0.34, y + r * 0.28);
      ctx.lineTo(x + r * 0.5, y + r * 0.4);
      ctx.lineWidth = 1.7;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = INK;
      ctx.stroke();
    }
  }

  // A piece of tumor loose in the vessel: a clump of tumor cells, the middle one scowling.
  function chunkBody(ctx, x, y, r, phase) {
    var spots = [[-0.52, -0.3, 0.5, 'tumor', 0.2], [0.5, -0.36, 0.46, 'tumorB', 0.5], [0.56, 0.34, 0.44, 'tumor', 0.8], [-0.44, 0.44, 0.48, 'tumorC', 0.35]];
    var turn = Math.sin(phase * 0.7) * 0.12;
    for (var i = 0; i < spots.length; i++) {
      var q = spots[i], ca = Math.cos(turn), sa = Math.sin(turn);
      tumorBody(ctx, x + (q[0] * ca - q[1] * sa) * r, y + (q[0] * sa + q[1] * ca) * r, r * q[2], { antigen: q[3], seed: q[4], mhc: i % 2 ? false : true });
    }
    tumorBody(ctx, x, y, r * 0.62, { antigen: 'tumor', seed: 0.61, root: true });
  }

  // A picture that is only redrawn when its key changes, covering just the part of
  // the playfield it needs: { canvas, key, x, y, w, h }.
  function layer(L, key, x0, y0, x1, y1, draw) {
    key = spriteK + '|' + key;
    if (L.key === key) return;
    var k = spriteK;
    L.key = key;
    L.x = Math.floor(x0);
    L.y = Math.floor(y0);
    L.w = Math.max(1, Math.ceil(x1) - L.x);
    L.h = Math.max(1, Math.ceil(y1) - L.y);
    if (!L.canvas) L.canvas = document.createElement('canvas');
    L.canvas.width = L.w * k;
    L.canvas.height = L.h * k;
    var c = L.canvas.getContext('2d');
    c.setTransform(k, 0, 0, k, -L.x * k, -L.y * k);
    draw(c);
  }
  var hazeLayer = { key: '' }, cellsLayer = { key: '' };

  // The tumor: the haze of its microenvironment, then its cells. The cells that are
  // fully grown are kept as one picture; the ones still budding, the antibody tags and
  // the health bars are drawn every frame.
  function drawTumor(ctx, g, time) {
    var tm = g.tumor;
    if (!tm) return;
    var cells = tm.cells, reach = CTD.Tumor.reach(g), i, c, grown = 0;
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (i = 0; i < cells.length; i++) {
      c = cells[i];
      if (c.age >= TUMOR_GROW) grown++;
      x0 = Math.min(x0, c.x); y0 = Math.min(y0, c.y); x1 = Math.max(x1, c.x); y1 = Math.max(y1, c.y);
    }
    if (reach > 0) {
      var pad = reach + 18;
      layer(hazeLayer, 'haze' + tm.id + ':' + tm.rev + ':' + tm.stage, x0 - pad, y0 - pad, x1 + pad, y1 + pad, function (hc) {
        hc.beginPath();
        for (var q = 0; q < cells.length; q++) {
          hc.moveTo(cells[q].x + reach + cells[q].radius, cells[q].y);
          hc.arc(cells[q].x, cells[q].y, reach + cells[q].radius, 0, TAU);
        }
        // the outline of the whole haze: every circle's edge, less what lies inside another
        hc.setLineDash([7, 6]);
        hc.lineWidth = 4;
        hc.strokeStyle = 'rgba(118, 48, 170, 0.75)';
        hc.stroke();
        hc.globalCompositeOperation = 'destination-out';
        hc.fill();
        hc.globalCompositeOperation = 'source-over';
        hc.fillStyle = 'rgba(128, 58, 182, 0.17)';
        hc.fill();
      });
      ctx.globalAlpha = 0.8 + 0.2 * Math.sin(time * 1.7);
      ctx.drawImage(hazeLayer.canvas, hazeLayer.x, hazeLayer.y, hazeLayer.w, hazeLayer.h);
      ctx.globalAlpha = 1;
    }
    layer(cellsLayer, 'cells' + tm.id + ':' + tm.rev + ':' + grown, x0 - 22, y0 - 22, x1 + 22, y1 + 22, function (cc) {
      for (var q = 0; q < cells.length; q++) {
        if (cells[q].age >= TUMOR_GROW) tumorBody(cc, cells[q].x, cells[q].y, cells[q].radius, cells[q]);
      }
    });
    ctx.drawImage(cellsLayer.canvas, cellsLayer.x, cellsLayer.y, cellsLayer.w, cellsLayer.h);
    for (i = 0; i < cells.length; i++) {
      c = cells[i];
      if (c.age < TUMOR_GROW) {
        // budding off its parent
        var k = smooth(c.age / TUMOR_GROW);
        tumorBody(ctx, c.fx + (c.x - c.fx) * k, c.fy + (c.y - c.fy) * k, c.radius * (0.35 + 0.65 * k), c);
        continue;
      }
      if (c.tagT > 0) {
        for (var a = 0; a < 2; a++) {
          var ta = c.seed * 6 + a * Math.PI + time * 0.6;
          antibodyY(ctx, c.x + Math.cos(ta) * (c.radius + 7), c.y + Math.sin(ta) * (c.radius + 7), ta + Math.PI, 6, COLORS.antibody, 1.7);
        }
      }
      if (c.hp < c.maxHp) {
        var w = c.radius * 1.7, f = Math.max(0, c.hp / c.maxHp);
        ctx.fillStyle = INK;
        ctx.fillRect(c.x - w / 2 - 1, c.y - c.radius - 8, w + 2, 5);
        ctx.fillStyle = f > 0.5 ? '#6cc04a' : f > 0.25 ? '#f0b429' : '#e2574c';
        ctx.fillRect(c.x - w / 2, c.y - c.radius - 7, w * f, 3);
      }
    }
  }

  // On top of the cells: which stage the tumor is at, and the grip each turned
  // macrophage has on the cell it is attacking.
  function drawTumorOver(ctx, g, time) {
    var tm = g.tumor, i, t;
    if (!tm) return;
    var top = Infinity, mx = 0;
    for (i = 0; i < tm.cells.length; i++) { top = Math.min(top, tm.cells[i].y); mx += tm.cells[i].x; }
    ctx.font = font(12);
    ctx.textAlign = 'center';
    outlined(ctx, CTD.TEXT.ui.tumorStageFloat.replace('{n}', tm.stage), mx / tm.cells.length, Math.max(14, top - 20), '#f0a6d0', 3.5);
  }

  // A CAR-T's A.T. field: concentric octagons, with a pulse running outward.
  //   lit: it is holding the tumor's microenvironment off just now
  function octagon(ctx, x, y, r, turn) {
    for (var i = 0; i <= 8; i++) {
      var a = turn + (i / 8) * TAU + Math.PI / 8;
      if (i === 0) ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r); else ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
  }
  function drawField(ctx, x, y, r, time, lit) {
    var pulse = (time * 0.55) % 1;
    ctx.beginPath();
    octagon(ctx, x, y, r, 0);
    ctx.fillStyle = 'rgba(255, 150, 40, ' + (lit ? 0.1 : 0.05) + ')';
    ctx.fill();
    ctx.lineJoin = 'round';
    ctx.lineWidth = lit ? 2.6 : 2;
    ctx.strokeStyle = 'rgba(255, 140, 30, ' + (lit ? 0.75 + 0.2 * Math.sin(time * 14) : 0.5) + ')';
    ctx.stroke();
    ctx.beginPath();
    octagon(ctx, x, y, r * 0.66, 0);
    octagon(ctx, x, y, r * 0.33, 0);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255, 170, 60, ' + (lit ? 0.4 : 0.22) + ')';
    ctx.stroke();
    ctx.beginPath();
    octagon(ctx, x, y, r * pulse, 0);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255, 200, 110, ' + (1 - pulse) * (lit ? 0.8 : 0.45) + ')';
    ctx.stroke();
  }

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

  // part: 1 = only the cell itself, 2 = only the viruses moving about inside it
  // (the sprites keep the two apart); nothing = both.
  function cellBody(ctx, x, y, r, antigen, phase, boss, part) {
    var A = CTD.ANTIGENS[antigen];
    var parts = boss ? [[-0.42, -0.22, 0.66], [0.42, -0.2, 0.62], [-0.2, 0.36, 0.64], [0.36, 0.34, 0.6]] : [[0, 0, 1]];
    var i, p;
    // outline pass then fill pass, so overlapping lobes merge into one shape
    for (i = 0; i < parts.length && part !== 2; i++) {
      p = parts[i];
      blob(ctx, x + p[0] * r, y + p[1] * r, p[2] * r, 6, 0.05, phase + i);
      ctx.lineWidth = 6;
      ctx.strokeStyle = INK;
      ctx.stroke();
    }
    for (i = 0; i < parts.length && part !== 2; i++) {
      p = parts[i];
      blob(ctx, x + p[0] * r, y + p[1] * r, p[2] * r, 6, 0.05, phase + i);
      ctx.fillStyle = '#f4c3a6';
      ctx.fill();
    }
    for (i = 0; i < parts.length; i++) {
      p = parts[i];
      var cx = x + p[0] * r, cy = y + p[1] * r, cr = p[2] * r;
      if (part !== 2) {
        ctx.beginPath();
        ctx.arc(cx - cr * 0.25, cy + cr * 0.2, cr * 0.3, 0, TAU);
        ctx.fillStyle = '#c9788a';
        ctx.fill();
      }
      // the viruses being built inside
      for (var k = 0; k < 3 && part !== 1; k++) {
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
    if (!boss && part !== 2) {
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
      if (!o.noFace) scowl(ctx, parts[4][0], parts[4][1] + r * 0.03, r * 0.56);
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
        if (!o.noFace) scowl(ctx, x + c * off, y + s * off, r * 0.6);
      } else {
        rod(ctx, x, y, len, wid, ang);
        paint(ctx, A.color, 1.6);
        if (!o.noFace) scowl(ctx, x + c * len * 0.16, y + s * len * 0.16, r * 0.66);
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
      if (!o.noFace) scowl(ctx, x + c * tl * 0.24, y + s * tl * 0.24, r * 0.5);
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

  // ---------------------------------------------------------------- vessel wall cells

  // The outline of a wall cell: a flat slab lying along x, centred on the origin.
  function slab(ctx, hl, ht) {
    var c = Math.min(hl, ht);
    ctx.beginPath();
    ctx.moveTo(-hl + c, -ht);
    ctx.lineTo(hl - c, -ht);
    ctx.quadraticCurveTo(hl, -ht, hl, 0);
    ctx.quadraticCurveTo(hl, ht, hl - c, ht);
    ctx.lineTo(-hl + c, ht);
    ctx.quadraticCurveTo(-hl, ht, -hl, 0);
    ctx.quadraticCurveTo(-hl, -ht, -hl + c, -ht);
    ctx.closePath();
  }
  var WALL_L = 10.6, WALL_T = 4.8; // half the length and half the thickness of a wall cell

  // A healthy wall cell. k: how much of its length it has grown to (1 = full size).
  // hurt (0..1) and time: a Strep is killing it. It shakes, reddens and cracks.
  function wallCell(ctx, c, k, fill, hurt, time) {
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.ang);
    if (hurt) ctx.translate(Math.sin(time * 43) * (0.5 + hurt), Math.cos(time * 37) * 0.6);
    if (k < 1) ctx.translate(-WALL_L * (1 - k), 0); // it grows out of the cell behind it
    slab(ctx, WALL_L * k, WALL_T);
    ctx.fillStyle = fill || (c.id % 2 ? '#f7b9aa' : '#f3a999');
    ctx.fill();
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = '#7d1f2b';
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, 0, WALL_L * 0.34 * k, WALL_T * 0.46, 0, 0, TAU);
    ctx.fillStyle = fill ? '#e0a05a' : '#d4737c';
    ctx.fill();
    if (hurt) {
      slab(ctx, WALL_L, WALL_T);
      ctx.fillStyle = 'rgba(214, 30, 30, ' + (0.15 + 0.55 * hurt) + ')';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#e0261c';
      ctx.stroke();
      // cracks, one more for each third of the way to dead
      ctx.lineWidth = 1.1;
      ctx.strokeStyle = INK;
      for (var q = 0; q < Math.min(3, 1 + Math.floor(hurt * 3)); q++) {
        var cx = (q - 1) * WALL_L * 0.55;
        ctx.beginPath();
        ctx.moveTo(cx - 1.5, -WALL_T);
        ctx.lineTo(cx + 1.5, -WALL_T * 0.2);
        ctx.lineTo(cx - 1, WALL_T * 0.3);
        ctx.lineTo(cx + 1, WALL_T);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // An infected wall cell: swollen, with the viruses it is making inside. o.load: how
  // many (default 5); o.lysing: it is about to break open.
  function infectedWallCell(ctx, x, y, r, antigen, phase, o) {
    var A = CTD.ANTIGENS[antigen], load = o.load === undefined ? 5 : o.load, s = r / 13;
    var swell = Math.min(1, load / 9), shake = o.lysing ? Math.sin(phase * 14) * 0.8 : 0;
    var hl = (WALL_L + 2.5 + swell * 3) * s, ht = (WALL_T + 2.5 + swell * 4) * s;
    ctx.save();
    ctx.translate(x + shake, y);
    ctx.rotate(o.ang || 0);
    slab(ctx, hl, ht);
    ctx.fillStyle = '#f4c3a6';
    ctx.fill();
    ctx.lineWidth = o.lysing ? 2.2 + Math.sin(phase * 5) * 0.8 : 2;
    ctx.strokeStyle = o.lysing ? '#e0261c' : INK;
    ctx.stroke();
    var n = Math.min(load, 14);
    for (var i = 0; i < n; i++) {
      var a = i * 2.4 + phase * 0.25, rad = Math.sqrt((i + 0.5) / n);
      ctx.beginPath();
      ctx.arc(Math.cos(a) * rad * (hl - 3.4 * s), Math.sin(a) * rad * (ht - 3 * s), 2.1 * s, 0, TAU);
      ctx.fillStyle = A.color;
      ctx.fill();
      ctx.lineWidth = 0.9;
      ctx.strokeStyle = A.dark;
      ctx.stroke();
    }
    ctx.restore();
  }

  // A cat's face, r across each way. asleep: eyes shut.
  function catFace(ctx, x, y, r, asleep, phase) {
    var i;
    for (i = -1; i <= 1; i += 2) { // ears
      ctx.beginPath();
      ctx.moveTo(x + i * r * 0.95, y - r * 0.35);
      ctx.lineTo(x + i * r * 0.8, y - r * 1.35);
      ctx.lineTo(x + i * r * 0.2, y - r * 0.85);
      ctx.closePath();
      paint(ctx, '#f2a65a', Math.max(1, r * 0.22));
    }
    ctx.beginPath();
    ctx.ellipse(x, y, r * 1.05, r * 0.92, 0, 0, TAU);
    paint(ctx, '#f2a65a', Math.max(1, r * 0.22));
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(0.8, r * 0.16);
    ctx.strokeStyle = '#c9772e'; // tabby stripes
    for (i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(x + i * r * 0.3, y - r * 0.86);
      ctx.lineTo(x + i * r * 0.26, y - r * 0.5);
      ctx.stroke();
    }
    ctx.strokeStyle = INK;
    for (i = -1; i <= 1; i += 2) {
      if (asleep) {
        ctx.beginPath();
        ctx.arc(x + i * r * 0.42, y - r * 0.08, r * 0.2, 0.15, Math.PI - 0.15);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.ellipse(x + i * r * 0.42, y - r * 0.1, r * 0.24, r * 0.28, 0, 0, TAU);
        ctx.fillStyle = '#c8f06a';
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(x + i * r * 0.42, y - r * 0.1, r * 0.07, r * 0.22, 0, 0, TAU);
        ctx.fillStyle = INK;
        ctx.fill();
      }
      // whiskers
      ctx.beginPath();
      ctx.moveTo(x + i * r * 0.5, y + r * 0.34);
      ctx.lineTo(x + i * r * 1.45, y + r * 0.2 + Math.sin(phase * 2) * r * 0.05);
      ctx.moveTo(x + i * r * 0.5, y + r * 0.46);
      ctx.lineTo(x + i * r * 1.4, y + r * 0.6);
      ctx.lineWidth = Math.max(0.6, r * 0.09);
      ctx.stroke();
      ctx.lineWidth = Math.max(0.8, r * 0.16);
    }
    ctx.beginPath(); // nose and mouth
    ctx.moveTo(x - r * 0.12, y + r * 0.2);
    ctx.lineTo(x + r * 0.12, y + r * 0.2);
    ctx.lineTo(x, y + r * 0.34);
    ctx.closePath();
    ctx.fillStyle = '#e8708a';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x - r * 0.16, y + r * 0.4, r * 0.16, 0, Math.PI);
    ctx.arc(x + r * 0.16, y + r * 0.4, r * 0.16, 0, Math.PI);
    ctx.stroke();
  }

  // Toxoplasma on the run: a crescent-shaped cell (as the real one is) that happens
  // to have a cat's head and a tail. It faces the way it is going.
  function toxoBody(ctx, x, y, r, phase, ang) {
    var flip = Math.cos(ang) < 0 ? -1 : 1, run = Math.sin(phase * 4);
    ctx.save();
    ctx.translate(x, y + run * r * 0.08);
    ctx.scale(flip, 1);
    ctx.lineCap = 'round';
    // tail
    ctx.beginPath();
    ctx.moveTo(-r * 0.8, r * 0.3);
    ctx.quadraticCurveTo(-r * 1.7, r * 0.45, -r * 1.45, -r * 0.5 + run * r * 0.18);
    ctx.strokeStyle = INK; ctx.lineWidth = r * 0.42; ctx.stroke();
    ctx.strokeStyle = '#f2a65a'; ctx.lineWidth = r * 0.22; ctx.stroke();
    // body: a crescent, back arched
    ctx.beginPath();
    ctx.moveTo(-r * 1.0, r * 0.45);
    ctx.quadraticCurveTo(-r * 0.75, -r * 0.75, r * 0.25, -r * 0.5);
    ctx.quadraticCurveTo(r * 0.9, -r * 0.3, r * 0.7, r * 0.35);
    ctx.quadraticCurveTo(r * 0.4, r * 0.7, -r * 0.1, r * 0.42);
    ctx.quadraticCurveTo(-r * 0.6, r * 0.25, -r * 1.0, r * 0.45);
    ctx.closePath();
    paint(ctx, '#f2a65a', Math.max(1.4, r * 0.2));
    ctx.strokeStyle = '#c9772e';
    ctx.lineWidth = Math.max(1, r * 0.15);
    for (var i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(-r * 0.6 + i * r * 0.3, -r * 0.42 - i * r * 0.03);
      ctx.lineTo(-r * 0.52 + i * r * 0.3, -r * 0.05);
      ctx.stroke();
    }
    catFace(ctx, r * 0.62, -r * 0.3, r * 0.52, false, phase);
    ctx.restore();
  }

  var wallCanvas = null, wallRev = -1, wallGame = null;
  var baseCanvas = null, baseRev = -2, baseGame = null;

  // The map with the healthy wall cells already on it, for when nothing lies between
  // the two (no cut, no tunnel): one picture to copy instead of two.
  function drawBase(ctx, g) {
    wallLayer(g);
    if (!baseCanvas) {
      baseCanvas = document.createElement('canvas');
      baseCanvas.width = mapCanvas.width;
      baseCanvas.height = mapCanvas.height;
      baseRev = -2;
    }
    if (baseGame !== g || baseRev !== g.wallRev) {
      baseGame = g;
      baseRev = g.wallRev;
      var bc = baseCanvas.getContext('2d');
      bc.drawImage(mapCanvas, 0, 0);
      bc.drawImage(wallCanvas, 0, 0);
    }
    ctx.drawImage(baseCanvas, 0, 0, CTD.W, CTD.H);
  }

  function wallLayer(g) {
    var k = spriteK, i, c;
    if (!wallCanvas) {
      wallCanvas = document.createElement('canvas');
      wallCanvas.width = CTD.W * k;
      wallCanvas.height = CTD.H * k;
      wallRev = -1;
    }
    if (wallGame !== g || wallRev !== g.wallRev) {
      wallGame = g;
      wallRev = g.wallRev;
      var wc = wallCanvas.getContext('2d');
      wc.setTransform(k, 0, 0, k, 0, 0);
      wc.clearRect(0, 0, CTD.W, CTD.H);
      for (i = 0; i < g.wall.length; i++) {
        c = g.wall[i];
        if (c.state === 'ok' && !c.grow && !c.hurt) wallCell(wc, c, 1);
      }
    }
  }

  // The wall cells that are simply healthy are kept as a picture, redrawn only when
  // one of them changes. The rest (gaps, new cells growing, sleeping cats) are drawn
  // every frame. Infected ones are enemies, and are drawn with the enemies.
  // merged: the healthy cells are on the canvas already (drawBase).
  function drawWall(ctx, g, time, merged) {
    var i, c, grow = CTD.RULES.wallGrowTime;
    if (!merged) {
      wallLayer(g);
      ctx.drawImage(wallCanvas, 0, 0, CTD.W, CTD.H);
    }
    for (i = 0; i < g.wall.length; i++) {
      c = g.wall[i];
      if (c.state === 'ok' && c.hurt > 0) {
        wallCell(ctx, c, 1, null, c.hurt, time);
      } else if (c.state === 'ok' && c.grow > 0) {
        var p = Math.min(1, c.grow / grow);
        wallCell(ctx, c, 0.15 + 0.85 * p * p * (3 - 2 * p));
      } else if (c.state === 'gap' && c.messy && !c.hold) { // (a tunnel's mouth is drawn by the tunnel)
        // a hole where a cell burst. If a Strep could get out through it, it glows.
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.rotate(c.ang);
        slab(ctx, WALL_L * 0.92, WALL_T * 0.9);
        ctx.fillStyle = '#3d0a13';
        ctx.fill();
        if (c.site) {
          ctx.lineWidth = 1.6;
          ctx.strokeStyle = 'rgba(255, 150, 60, ' + (0.45 + 0.4 * Math.sin(time * 5 + c.id)) + ')';
          ctx.stroke();
        }
        ctx.fillStyle = '#f4c3a6';
        for (var q = 0; q < 4; q++) {
          ctx.beginPath();
          ctx.arc(Math.sin(c.id * 3.1 + q * 2.2) * WALL_L * 1.05, Math.cos(c.id * 1.7 + q * 2.9) * WALL_T * 1.3, 1.2, 0, TAU);
          ctx.fill();
        }
        ctx.restore();
      } else if (c.state === 'cyst') {
        // a Toxoplasma asleep inside: it is not going anywhere, and it does no harm
        wallCell(ctx, c, 1, '#f8cf9c');
        catFace(ctx, c.x, c.y, 5.2, true, time);
        var z = (time * 0.5 + c.id * 0.37) % 1;
        ctx.globalAlpha = Math.sin(z * Math.PI) * 0.9;
        ctx.font = font(8 + z * 4);
        ctx.textAlign = 'center';
        outlined(ctx, 'z', c.x + 7 + z * 5, c.y - 7 - z * 10, '#ffffff', 2.5);
        ctx.globalAlpha = 1;
      }
    }
  }

  // ---------------------------------------------------------------- sprites
  //
  // A crowd of pathogens is far too many shapes to draw afresh every frame, so the
  // common ones are drawn once into a sheet of pictures (one for each step of their
  // wriggle) and stamped onto the playfield from there. Icons and the rare, more
  // changeable invaders (worm, plague, wall cells, the boss cell) are still drawn directly.

  Draw.sprites = true; // (false: draw every invader the long way, to compare)
  var spriteK = 2; // sheet pixels for each playfield unit: set to match the canvas
  var sheets = {}, textSprites = {}, textSpriteCount = 0;

  Draw.setBacking = function (k) {
    if (k === spriteK) return;
    spriteK = k;
    sheets = {};
    textSprites = {};
    textSpriteCount = 0;
    // the big layers are kept at the canvas's own size, so that putting them on it
    // is a plain copy with no scaling
    wallCanvas = null;
    baseCanvas = null;
    if (mapPath) Draw.buildMap(mapPath);
  };

  // A sheet of `n` pictures. Each reaches `half` playfield units left and right of its
  // middle and `halfY` (or `half`) up and down; the thing drawn sits `shift` units to
  // the right of the middle (for one with a long tail) and `shiftY` units below it. draw(ctx, i) draws picture i
  // around (0, 0). The tighter the box, the less there is to copy every frame.
  function sheet(key, n, half, draw, halfY, shift, shiftY) {
    var s = sheets[key];
    if (s) return s;
    var cw = Math.ceil(half * 2 * spriteK) + 2, ch = Math.ceil((halfY || half) * 2 * spriteK) + 2;
    var cols = Math.max(1, Math.min(n, Math.floor(2048 / cw)));
    var c = document.createElement('canvas');
    c.width = cols * cw;
    c.height = Math.ceil(n / cols) * ch;
    var x = c.getContext('2d');
    for (var i = 0; i < n; i++) {
      var cx = (i % cols) * cw, cy = Math.floor(i / cols) * ch;
      x.save();
      x.beginPath();
      x.rect(cx, cy, cw, ch);
      x.clip(); // nothing spills into the next picture
      x.setTransform(spriteK, 0, 0, spriteK, cx + cw / 2 + (shift || 0) * spriteK, cy + ch / 2 + (shiftY || 0) * spriteK);
      draw(x, i);
      x.restore();
    }
    s = sheets[key] = { c: c, cw: cw, ch: ch, cols: cols, w: cw / spriteK, h: ch / spriteK, ox: cw / spriteK / 2 + (shift || 0), oy: ch / spriteK / 2 + (shiftY || 0) };
    return s;
  }

  function stamp(ctx, s, i, x, y) {
    ctx.drawImage(s.c, (i % s.cols) * s.cw, ((i / s.cols) | 0) * s.ch, s.cw, s.ch, x - s.ox, y - s.oy, s.w, s.h);
  }

  // The playfield's own transform this frame (scale, and any shake): set by Draw.render.
  var baseK = 1, baseX = 0, baseY = 0;

  // The canvas is turned for this one picture and then put back EXACTLY as it was.
  // (Turning it back by rotate(-ang) leaves a rounding error behind, and everything
  // drawn afterwards, the immune cells' eyes most visibly, shimmers.)
  function stampTurned(ctx, s, i, x, y, ang) {
    var c = Math.cos(ang) * baseK, sn = Math.sin(ang) * baseK;
    ctx.setTransform(c, sn, -sn, c, baseX + x * baseK, baseY + y * baseK);
    ctx.drawImage(s.c, (i % s.cols) * s.cw, ((i / s.cols) | 0) * s.ch, s.cw, s.ch, -s.ox, -s.oy, s.w, s.h);
    ctx.setTransform(baseK, 0, 0, baseK, baseX, baseY);
  }

  // Which of n pictures shows a movement that repeats every `period` of phase.
  function frameOf(phase, period, n) {
    var f = phase / period;
    f -= Math.floor(f);
    return Math.min(n - 1, (f * n) | 0);
  }

  function stampFace(ctx, x, y, s) {
    var key = Math.round(s * 4);
    stamp(ctx, sheet('face' + key, 1, s * 0.72 + 2, function (c) { scowl(c, 0, 0, key / 4); }), 0, x, y);
  }

  function virusShade(type) {
    return type === 'commonFast' ? '#a5e08a' : type === 'commonTough' ? '#3f8f2a' : null;
  }

  // Draws one of the common invaders from its sheet. Returns false for the ones that
  // have no sheet (the caller then draws it the long way).
  function spriteEnemy(ctx, type, def, x, y, o) {
    var r = def.radius, phase = o.phase || 0, kind = def.kind, s, f, q, c, sn, ang;
    if (def.wall || def.boss || (kind !== 'virus' && kind !== 'cell' && type !== 'staph' && type !== 'strep' && type !== 'ecoli' && type !== 'tb')) return false;
    var alpha = ctx.globalAlpha;
    if (kind === 'virus') {
      if (def.detect <= 0 && !o.tagged) ctx.globalAlpha = alpha * 0.45; // stealth: hard to see
      var per = TAU / (def.antigen === 'hiv' ? 8 : 9); // the ring of spikes looks the same again after this much of a turn
      s = sheet('virus:' + type, 16, r * 1.65 + 3, function (cx, i) { virusBody(cx, 0, 0, r, def.antigen, (i / 16) * per, virusShade(type)); });
      stamp(ctx, s, frameOf(phase * 0.5, per, 16), x, y);
      if (def.shield && (o.shieldFrac === undefined || o.shieldFrac > 0)) {
        // stolen membrane + sugar shield: 8 pictures, from nearly gone to whole
        s = sheet('shield' + r, 8, r * 1.62 + 3, function (cx, i) {
          cx.beginPath();
          cx.arc(0, 0, r * 1.62, 0, TAU);
          cx.fillStyle = 'rgba(255, 200, 215, 0.2)';
          cx.fill();
          cx.lineWidth = 2.5;
          cx.strokeStyle = 'rgba(214, 92, 130, ' + (0.35 + 0.65 * ((i + 1) / 8)) + ')';
          cx.stroke();
        });
        stamp(ctx, s, o.shieldFrac === undefined ? 7 : Math.max(0, Math.min(7, Math.ceil(o.shieldFrac * 8) - 1)), x, y);
      }
    } else if (kind === 'cell') {
      if (def.detect <= 0 && !o.tagged) ctx.globalAlpha = alpha * 0.6;
      s = sheet('cell:' + type, 16, r * 1.08 + 5, function (cx, i) { cellBody(cx, 0, 0, r, def.antigen, (i / 16) * TAU, false, 1); });
      stamp(ctx, s, frameOf(phase, TAU, 16), x, y);
      // the viruses being built inside, going round (as in cellBody)
      var A = CTD.ANTIGENS[def.antigen], dot = Math.max(2.5, r * 0.16);
      s = sheet('dot:' + def.antigen + ':' + r, 1, dot + 1.5, function (cx) {
        cx.beginPath();
        cx.arc(0, 0, dot, 0, TAU);
        cx.fillStyle = A.color;
        cx.fill();
        cx.lineWidth = 1;
        cx.strokeStyle = A.dark;
        cx.stroke();
      });
      for (q = 0; q < 3; q++) {
        ang = phase * 0.7 + q * 2.1;
        stamp(ctx, s, 0, x + Math.cos(ang) * r * 0.5, y + Math.sin(ang) * r * 0.45);
      }
    } else if (type === 'staph') {
      per = TAU / 0.9;
      s = sheet('staph', 16, r * 1.12 + 4, function (cx, i) { bacteriaBody(cx, 'staph', 0, 0, r, (i / 16) * per, {}); });
      stamp(ctx, s, frameOf(phase, per, 16), x, y);
    } else {
      // the ones that point where they are going: the body turns, the face stays upright
      ang = o.ang === undefined ? -0.45 : o.ang;
      c = Math.cos(ang);
      sn = Math.sin(ang);
      if (type === 'strep') {
        per = TAU / 1.3;
        s = sheet('strep', 12, r * 1.5 + 3, function (cx, i) { bacteriaBody(cx, 'strep', 0, 0, r, (i / 12) * per, { ang: 0, noFace: true }); }, r * 0.62 + 3);
        f = frameOf(phase, per, 12);
        stampTurned(ctx, s, f, x, y, ang);
        q = Math.sin((f / 12) * per * 1.3 + 2.2) * r * 0.13; // where its head has wriggled to
        stampFace(ctx, x + c * r - sn * q, y + sn * r + c * q + r * 0.03, r * 0.56);
      } else if (type === 'ecoli') {
        per = TAU / 2.2;
        // 10 steps of its flagella, for each of 5 stages of pinching in two
        // (it is long and thin, with its flagella trailing behind)
        s = sheet('ecoli', 50, r * 1.95 + 3, function (cx, i) {
          var stage = (i / 10) | 0;
          bacteriaBody(cx, 'ecoli', 0, 0, r, ((i % 10) / 10) * per, { ang: 0, noFace: true, divide: stage ? 0.6 + 0.4 * (stage / 4) : 0 });
        }, r * 0.85 + 3, r * 0.5);
        var pinch = Math.max(0, ((o.divide || 0) - 0.6) / 0.4), stage = pinch > 0 ? Math.min(4, Math.ceil(pinch * 4)) : 0;
        stampTurned(ctx, s, stage * 10 + frameOf(phase, per, 10), x, y, ang);
        q = r * 2.2 * (stage ? 0.24 + 0.1 * (stage / 4) : 0.16);
        stampFace(ctx, x + c * q, y + sn * q, r * (stage ? 0.6 : 0.66));
      } else {
        s = sheet('tb', 1, r * 1.3 + 3, function (cx) { bacteriaBody(cx, 'tb', 0, 0, r, 0, { ang: 0, noFace: true }); }, r * 0.5 + 3);
        stampTurned(ctx, s, 0, x, y, ang);
        stampFace(ctx, x + c * r * 0.6, y + sn * r * 0.6, r * 0.5);
      }
    }
    ctx.globalAlpha = 1;
    if (o.tagged) {
      // three antibodies circling it
      var ring = r + 9;
      s = sheet('tag' + r, 24, ring + 4, function (cx, i) {
        for (var k = 0; k < 3; k++) {
          var a = (i / 24) * (TAU / 3) + (k / 3) * TAU;
          antibodyY(cx, Math.cos(a) * ring, Math.sin(a) * ring, a + Math.PI, 7, COLORS.antibody, 1.8);
        }
      });
      stamp(ctx, s, frameOf(phase * 0.3, TAU / 3, 24), x, y);
    }
    if (o.hpFrac !== undefined && o.hpFrac < 1) {
      var w = r * 1.8;
      ctx.fillStyle = INK;
      ctx.fillRect(x - w / 2 - 1, y - r - 12, w + 2, 6);
      ctx.fillStyle = o.hpFrac > 0.5 ? '#6cc04a' : o.hpFrac > 0.25 ? '#f0b429' : '#e2574c';
      ctx.fillRect(x - w / 2, y - r - 11, w * Math.max(0, o.hpFrac), 4);
    }
    ctx.globalAlpha = alpha;
    return true;
  }

  // A short piece of floating text ("+5"), drawn once and stamped from then on.
  function textSprite(text, size, color) {
    var key = text + '|' + size + '|' + color + '|' + textScale, t = textSprites[key];
    if (t) return t;
    if (textSpriteCount > 300) { textSprites = {}; textSpriteCount = 0; }
    var c = document.createElement('canvas'), x = c.getContext('2d'), px = size * textScale;
    x.font = font(size);
    var w = Math.ceil(x.measureText(text).width) + 10, h = Math.ceil(px * 1.6) + 8;
    c.width = Math.ceil(w * spriteK);
    c.height = Math.ceil(h * spriteK);
    x.setTransform(spriteK, 0, 0, spriteK, 0, 0);
    x.font = font(size);
    x.textAlign = 'center';
    outlined(x, text, w / 2, 4 + px * 1.15, color, 3.5);
    textSpriteCount++;
    t = textSprites[key] = { c: c, w: w, h: h, base: 4 + px * 1.15 };
    return t;
  }

  // o: { phase, shieldFrac, tagged, hpFrac, ang, divide, needle, load, lysing, sprite }
  // sprite: use the ready-made pictures where there are some (the playfield does).
  Draw.enemy = function (ctx, type, x, y, o) {
    o = o || {};
    var def = CTD.ENEMIES[type];
    if (o.sprite && !o.r && Draw.sprites && spriteEnemy(ctx, type, def, x, y, o)) return;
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
    } else if (def.kind === 'protist') {
      toxoBody(ctx, x, y, r, phase, o.ang || 0);
    } else if (def.chunk) {
      chunkBody(ctx, x, y, r, phase);
    } else if (def.kind === 'tumor') {
      tumorBody(ctx, x, y, r, { antigen: def.antigen, seed: 0.37, root: true });
    } else if (def.wall) {
      if (def.detect <= 0 && !o.tagged) ctx.globalAlpha *= 0.75;
      infectedWallCell(ctx, x, y, r, def.antigen, phase, o);
    } else if (def.kind === 'cell') {
      if (def.detect <= 0 && !o.tagged) ctx.globalAlpha *= 0.6;
      cellBody(ctx, x, y, r, def.antigen, phase, def.boss);
    } else {
      if (def.detect <= 0 && !o.tagged) ctx.globalAlpha *= 0.45; // stealth: hard to see
      virusBody(ctx, x, y, r, def.antigen, phase * 0.5, virusShade(type));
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
      // art[2]: the look to show it in (Towers.look), if not as placed
      Draw.tower(ctx, art[1], cx, cy, s * (art[1] === 'cart' ? 0.46 : art[2] && art[2].stage > 1 ? 0.5 : 0.62), { t: 1, look: art[2], plasma: !!art[2] && art[1] === 'bcell' && art[2].stage >= 3 });
    } else if (kind === 'enemy') {
      var def = CTD.ENEMIES[art[1]];
      var scale = def.kind === 'tumor' ? (def.chunk ? 0.5 : 0.56) : def.kind === 'cell' ? (def.boss ? 0.62 : 0.72) : def.kind === 'parasite' ? 0.56 : def.kind === 'bacteria' ? ({ staph: 0.6, ecoli: 0.46, strep: 0.5, tb: 0.58, plague: 0.46 })[art[1]] : 0.5;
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
    } else if (kind === 'platelet') {
      // a little clump of activated platelets
      platelet(ctx, cx - s * 0.3, cy + s * 0.2, s * 0.36, 0.3);
      platelet(ctx, cx + s * 0.32, cy + s * 0.24, s * 0.3, 1.1);
      platelet(ctx, cx + s * 0.02, cy - s * 0.26, s * 0.42, 0.7);
    } else if (kind === 'cut') {
      // a ragged tear in the tissue
      var zig = [[-0.8, 0.1], [-0.45, -0.2], [-0.2, 0.05], [0.1, -0.3], [0.4, -0.05], [0.8, -0.2], [0.45, 0.2], [0.15, 0.1], [-0.1, 0.38], [-0.4, 0.2]];
      ctx.beginPath();
      zig.forEach(function (q, i) { if (i === 0) ctx.moveTo(cx + q[0] * s, cy + q[1] * s); else ctx.lineTo(cx + q[0] * s, cy + q[1] * s); });
      ctx.closePath();
      ctx.lineJoin = 'round';
      ctx.lineWidth = s * 0.34;
      ctx.strokeStyle = 'rgba(226, 50, 50, 0.3)';
      ctx.stroke();
      paint(ctx, '#9a1c29', 3);
      ctx.beginPath();
      zig.forEach(function (q, i) { if (i === 0) ctx.moveTo(cx + q[0] * s * 0.55, cy + (q[1] - 0.02) * s * 0.55 + s * 0.02); else ctx.lineTo(cx + q[0] * s * 0.55, cy + (q[1] - 0.02) * s * 0.55 + s * 0.02); });
      ctx.closePath();
      ctx.fillStyle = '#2a0509';
      ctx.fill();
    } else if (kind === 'tumor') {
      // a tumor at stage art[1]: one cell, then a clump with its haze, then a bigger and more mixed one
      var st = +art[1] || 1, lay = st === 1 ? [[0, 0, 0.62, 'tumor', true, true]] :
        st === 2 ? [[-0.3, -0.22, 0.34, 'tumor', true], [0.34, -0.2, 0.32, 'tumorB', true], [0.3, 0.36, 0.3, 'tumor', false], [-0.34, 0.34, 0.3, 'tumorB', true], [0, 0.04, 0.38, 'tumor', true, true]] :
          [[-0.5, -0.34, 0.27, 'tumor', true], [0, -0.52, 0.26, 'tumorC', true], [0.5, -0.32, 0.27, 'tumorB', false], [0.56, 0.2, 0.26, 'tumor', true], [0.2, 0.54, 0.26, 'tumorC', false],
            [-0.3, 0.52, 0.27, 'tumorB', true], [-0.58, 0.14, 0.25, 'tumor', false], [0, 0, 0.36, 'tumor', true, true]];
      if (st > 1) {
        ctx.beginPath();
        ctx.arc(cx, cy, s * 0.96, 0, TAU);
        ctx.fillStyle = 'rgba(128, 58, 182, 0.18)';
        ctx.fill();
        ctx.setLineDash([5, 4]);
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(118, 48, 170, 0.7)';
        ctx.stroke();
        ctx.setLineDash([]);
      }
      lay.forEach(function (q, i) { tumorBody(ctx, cx + q[0] * s, cy + q[1] * s, q[2] * s, { antigen: q[3], mhc: q[4], root: !!q[5], seed: 0.13 + i * 0.21 }); });
    } else if (kind === 'chemo') {
      // a drip bag, its line, and a drop
      ctx.strokeStyle = INK; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx, cy - s * 0.88); ctx.lineTo(cx, cy - s * 0.66);
      ctx.moveTo(cx, cy + s * 0.3); ctx.lineTo(cx, cy + s * 0.52);
      ctx.stroke();
      ctx.beginPath();
      ctx.roundRect(cx - s * 0.4, cy - s * 0.68, s * 0.8, s * 1.0, s * 0.16);
      paint(ctx, '#f4fbe6', 2.5);
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(cx - s * 0.4, cy - s * 0.68, s * 0.8, s * 1.0, s * 0.16);
      ctx.clip();
      ctx.fillStyle = '#b6dc4a';
      ctx.fillRect(cx - s * 0.4, cy - s * 0.24, s * 0.8, s * 0.6);
      ctx.restore();
      ctx.beginPath();
      ctx.roundRect(cx - s * 0.4, cy - s * 0.68, s * 0.8, s * 1.0, s * 0.16);
      ctx.lineWidth = 2.5; ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, cy + s * 0.58);
      ctx.quadraticCurveTo(cx + s * 0.17, cy + s * 0.84, cx, cy + s * 0.92);
      ctx.quadraticCurveTo(cx - s * 0.17, cy + s * 0.84, cx, cy + s * 0.58);
      paint(ctx, '#b6dc4a', 2);
    } else if (kind === 'tube') {
      // the lab's test tube. art[2]: 1 when there is a killer T-cell asleep in it (in
      // its growth medium); art[1]: how far along that one is (0..1)
      var prog = Math.max(0, Math.min(1, +art[1] || 0)), inUse = +art[2] > 0;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(0.22);
      function glass() {
        ctx.beginPath();
        ctx.moveTo(-s * 0.36, -s * 0.8);
        ctx.lineTo(-s * 0.36, s * 0.45);
        ctx.arc(0, s * 0.45, s * 0.36, Math.PI, 0, true);
        ctx.lineTo(s * 0.36, -s * 0.8);
      }
      glass();
      ctx.fillStyle = '#eef6fb';
      ctx.fill();
      if (inUse) {
        ctx.save();
        glass();
        ctx.clip();
        ctx.fillStyle = '#ff9db4'; // growth medium
        ctx.fillRect(-s * 0.4, -s * 0.5, s * 0.8, s * 1.4);
        ctx.restore();
        var cr = s * 0.25, cyy = s * 0.28;
        ctx.beginPath();
        ctx.arc(0, cyy, cr, 0, TAU);
        paint(ctx, COLORS.killerT, 2);
        ctx.beginPath();
        ctx.moveTo(-cr * 0.62, cyy - cr * 0.2); ctx.lineTo(-cr * 0.17, cyy - cr * 0.2);
        ctx.moveTo(cr * 0.17, cyy - cr * 0.2); ctx.lineTo(cr * 0.62, cyy - cr * 0.2);
        ctx.lineWidth = 1.6; ctx.strokeStyle = INK; ctx.stroke();
        if (prog > 0.4) {
          ctx.beginPath();
          ctx.arc(0, cyy + cr * 0.4, cr * 0.32, 0, TAU);
          ctx.fillStyle = '#ff8a2a';
          ctx.fill();
        }
        ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
        ctx.beginPath();
        ctx.arc(-s * 0.14, -s * 0.22, s * 0.06, 0, TAU);
        ctx.arc(s * 0.12, -s * 0.34, s * 0.045, 0, TAU);
        ctx.fill();
      }
      glass();
      ctx.lineWidth = 2.5; ctx.strokeStyle = INK; ctx.lineJoin = 'round'; ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-s * 0.48, -s * 0.8); ctx.lineTo(s * 0.48, -s * 0.8);
      ctx.lineWidth = 3.5; ctx.lineCap = 'round'; ctx.stroke();
      ctx.restore();
    } else if (kind === 'uv') {
      // the sun, a ray of ultraviolet, and a stretch of DNA with a kink where it struck
      ctx.beginPath();
      ctx.arc(cx - s * 0.5, cy - s * 0.5, s * 0.3, 0, TAU);
      paint(ctx, '#ffd23f', 2.5);
      ctx.strokeStyle = '#8a4bd0'; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.26, cy - s * 0.26);
      for (var z = 1; z <= 5; z++) ctx.lineTo(cx - s * 0.26 + z * s * 0.11 + (z % 2 ? s * 0.07 : -s * 0.07), cy - s * 0.26 + z * s * 0.11 - (z % 2 ? s * 0.07 : -s * 0.07));
      ctx.stroke();
      ctx.strokeStyle = INK; ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.6, cy + s * 0.36); ctx.lineTo(cx + s * 0.2, cy + s * 0.36); ctx.lineTo(cx + s * 0.38, cy + s * 0.24); ctx.lineTo(cx + s * 0.8, cy + s * 0.36);
      ctx.moveTo(cx - s * 0.6, cy + s * 0.7); ctx.lineTo(cx + s * 0.8, cy + s * 0.7);
      ctx.stroke();
      ctx.lineWidth = 2;
      for (var b = 0; b < 6; b++) {
        var bx = cx - s * 0.5 + b * s * 0.24;
        ctx.strokeStyle = b === 3 || b === 4 ? '#e2574c' : ['#4a90e2', '#6cc04a', '#f0b429'][b % 3];
        ctx.beginPath();
        ctx.moveTo(bx, cy + s * (b === 3 || b === 4 ? 0.32 : 0.38)); ctx.lineTo(bx, cy + s * 0.68);
        ctx.stroke();
      }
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

  // The lab's test tubes, for the panel at the top right of the tissue (ui/hud.js).
  //   tubes  : the CAR-Ts in the making, { id, rounds (waves still to go) }
  //   slots  : how many tubes there are (the rest stand empty)
  //   rounds : how many waves the whole job takes
  // Each tube in use is full of growth medium, with bubbles rising through it and
  // tumor antigens drifting in it, and a killer T-cell fast asleep under an oxygen mask.
  // The longer it has been in, the more of its new receptors (orange, forked) it has.
  var LAB_W = 50, LAB_H = 106, LAB_GAP = 4;
  Draw.lab = function (canvas, tubes, slots, rounds, time) {
    var W = slots * LAB_W + (slots - 1) * LAB_GAP, k = Math.min(3, (globalThis.devicePixelRatio || 1) * 1.5);
    if (canvas.width !== Math.round(W * k) || canvas.height !== Math.round(LAB_H * k)) {
      canvas.width = Math.round(W * k);
      canvas.height = Math.round(LAB_H * k);
      canvas.style.width = W + 'px';
      canvas.style.height = LAB_H + 'px';
    }
    var ctx = canvas.getContext('2d'), U = CTD.TEXT.ui, i, q;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.clearRect(0, 0, W, LAB_H);
    function glass(x0) {
      ctx.beginPath();
      ctx.moveTo(x0 + 7, 9);
      ctx.lineTo(x0 + 7, 70);
      ctx.arc(x0 + 25, 70, 18, Math.PI, 0, true);
      ctx.lineTo(x0 + 43, 9);
    }
    for (i = 0; i < slots; i++) {
      var tube = tubes[i], x0 = i * (LAB_W + LAB_GAP), cx = x0 + 25, seed = tube ? tube.id * 1.7 : i;
      ctx.save();
      if (!tube) ctx.globalAlpha = 0.45;
      glass(x0);
      ctx.closePath();
      ctx.fillStyle = '#eef6fb';
      ctx.fill();
      if (tube) {
        ctx.save();
        glass(x0);
        ctx.closePath();
        ctx.clip();
        // the medium, with a surface that rocks a little
        ctx.beginPath();
        ctx.moveTo(x0, 17 + Math.sin(time * 1.3 + seed) * 0.8);
        ctx.quadraticCurveTo(cx, 15 + Math.cos(time * 1.7 + seed) * 1.2, x0 + LAB_W, 17 - Math.sin(time * 1.3 + seed) * 0.8);
        ctx.lineTo(x0 + LAB_W, 92);
        ctx.lineTo(x0, 92);
        ctx.closePath();
        ctx.fillStyle = '#ffb3c4';
        ctx.fill();
        // tumor antigens, drifting
        for (q = 0; q < 5; q++) {
          var A = CTD.ANTIGENS[q % 3 === 0 ? 'tumor' : q % 3 === 1 ? 'tumorB' : 'tumorC'];
          var ax = cx + Math.sin(time * 0.5 + q * 2.3 + seed) * 12, ay = 26 + ((q * 13.7 + seed * 5 + time * (2 + q * 0.4)) % 56), ar = time * (0.8 + q * 0.2) + q;
          ctx.save();
          ctx.translate(ax, ay);
          ctx.rotate(ar);
          ctx.beginPath();
          ctx.moveTo(0, -3); ctx.lineTo(2.6, 2); ctx.lineTo(-2.6, 2);
          ctx.closePath();
          ctx.fillStyle = A.color;
          ctx.fill();
          ctx.lineWidth = 0.8;
          ctx.strokeStyle = A.dark;
          ctx.stroke();
          ctx.restore();
        }
        // the cell, bobbing: asleep
        var r = 12.5, cy = 54 + Math.sin(time * 1.1 + seed) * 1.6, cars = Math.max(1, Math.min(4, 1 + rounds - tube.rounds));
        // its air line, from the stopper down to the mask
        ctx.beginPath();
        ctx.moveTo(cx + 6, 8);
        ctx.bezierCurveTo(cx + 15, 24, cx + 16, cy - 2, cx + 5, cy + 5);
        ctx.lineWidth = 3.4;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = '#d6dde6';
        ctx.stroke();
        stubs(ctx, cx, cy, r, 8, 0.2);
        ctx.lineCap = 'round';
        for (var pass = 0; pass < 2; pass++) {
          ctx.beginPath();
          for (q = 0; q < cars; q++) {
            var a = 0.2 + ((q * 2 + 0.5) / 8) * TAU + Math.PI, c = Math.cos(a), sn = Math.sin(a), bx = cx + c * (r + 4), by = cy + sn * (r + 4);
            ctx.moveTo(cx + c * r, cy + sn * r);
            ctx.lineTo(bx, by);
            ctx.moveTo(bx + Math.cos(a - 0.9) * 3, by + Math.sin(a - 0.9) * 3);
            ctx.lineTo(bx, by);
            ctx.lineTo(bx + Math.cos(a + 0.9) * 3, by + Math.sin(a + 0.9) * 3);
          }
          ctx.lineWidth = pass ? 1.7 : 3.6;
          ctx.strokeStyle = pass ? '#ff8a2a' : INK;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, TAU);
        paint(ctx, COLORS.killerT, 2);
        var saved = faceOverride;
        faceOverride = null;
        eyes(ctx, cx, cy, r, 0, 'sleep');
        faceOverride = saved;
        // the oxygen mask, over where its mouth is, with a strap to each side
        ctx.beginPath();
        ctx.moveTo(cx - r * 0.95, cy + r * 0.22);
        ctx.lineTo(cx - r * 0.4, cy + r * 0.36);
        ctx.moveTo(cx + r * 0.95, cy + r * 0.22);
        ctx.lineTo(cx + r * 0.4, cy + r * 0.36);
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx - r * 0.3, cy + r * 0.12);
        ctx.lineTo(cx + r * 0.3, cy + r * 0.12);
        ctx.quadraticCurveTo(cx + r * 0.62, cy + r * 0.5, cx + r * 0.36, cy + r * 0.82);
        ctx.lineTo(cx - r * 0.36, cy + r * 0.82);
        ctx.quadraticCurveTo(cx - r * 0.62, cy + r * 0.5, cx - r * 0.3, cy + r * 0.12);
        ctx.closePath();
        ctx.fillStyle = 'rgba(232, 246, 255, 0.86)';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, cy + r * 0.5, r * 0.14, 0, TAU);
        ctx.fillStyle = '#9fb3c8';
        ctx.fill();
        // bubbles, rising (most of them from the mask)
        for (q = 0; q < 7; q++) {
          var bp = (time * (0.22 + (q % 3) * 0.07) + q * 0.37 + seed) % 1;
          var bxx = (q < 4 ? cx + r * 0.5 : x0 + 12 + ((q * 7.3 + seed * 3) % 26)) + Math.sin(time * 3 + q * 1.9) * 1.6;
          var byy = (q < 4 ? cy + r * 0.4 : 86) - bp * ((q < 4 ? cy + r * 0.4 : 86) - 18), br = 1.2 + (q % 3) * 0.7 + bp;
          ctx.beginPath();
          ctx.arc(bxx, byy, br, 0, TAU);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
          ctx.fill();
          ctx.lineWidth = 0.8;
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
          ctx.stroke();
        }
        ctx.restore();
      }
      // the glass, a shine down one side, and the stopper
      ctx.beginPath();
      ctx.moveTo(x0 + 11.5, 16);
      ctx.lineTo(x0 + 11.5, 66);
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
      ctx.stroke();
      glass(x0);
      ctx.lineWidth = 2.2;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.beginPath();
      ctx.roundRect(x0 + 4, 2, 42, 8, 2.5);
      paint(ctx, tube ? '#6c7a8c' : '#b9c2cc', 1.8);
      ctx.restore();
      ctx.font = 'bold 10px ' + CTD.FONT; // (its own canvas, in screen pixels: not scaled with the field's labels)
      ctx.textAlign = 'center';
      ctx.fillStyle = INK;
      ctx.globalAlpha = tube ? 1 : 0.45;
      ctx.fillText(!tube ? '-' : tube.rounds === 1 ? U.tubeWave : U.tubeWaves.replace('{n}', tube.rounds), cx, LAB_H - 3);
      ctx.globalAlpha = 1;
    }
  };

  // ---------------------------------------------------------------- map

  function tracePath(ctx, path) {
    ctx.beginPath();
    path.pts.forEach(function (p, i) {
      if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
    });
  }

  Draw.buildMap = function (path) {
    var k = spriteK;
    mapPath = path;
    baseRev = -2; // (the map and wall together: see drawBase)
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
    label('ENTRY', 8, 57, 'left'); // clear of the wall cells along the vessel's edge
    label('VITAL ORGANS', CTD.W - 8, 492, 'right');
  };

  // ---------------------------------------------------------------- effects

  // In a huge fight the smallest effects are left out, so that drawing them does not
  // slow the game down: first the "+5" over each kill, then the small pops.
  Draw.fx = function (e) {
    if (effects.length > 320 && e.kind === 'pop' && !(e.n > 10)) return;
    effects.push(e);
  };

  Draw.floatText = function (x, y, text, color, size) {
    if (effects.length > 200 && (size || 13) <= 11) return;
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

  // Spells passing from helper T-cells to the cells they have just trained. They are
  // effects like any other (Draw.fx kind 'spell'; drawEffects counts their time down),
  // but they are drawn here, before the cells, so that they run underneath them.
  function drawSpells(ctx) {
    for (var i = 0; i < effects.length; i++) {
      var e = effects[i];
      if (e.kind !== 'spell' || e.delay > 0 || e.life <= 0) continue;
      var f = e.life / e.max, p = 1 - f, j;
      ctx.save();
      // a spell passing from a helper T-cell to the cell it has just trained: a thin
      // thread that wavers and flickers, soft at the edges, with motes drifting along it
      var sdx = e.tx - e.x, sdy = e.ty - e.y, slen = Math.sqrt(sdx * sdx + sdy * sdy) || 1;
      var snx = -sdy / slen, sny = sdx / slen, segs = Math.max(4, Math.round(slen / 11)), tick = Math.floor(p * e.max * 20);
      ctx.beginPath();
      for (j = 0; j <= segs; j++) {
        var su = j / segs, hash = Math.sin(j * 12.9898 + tick * 78.233 + e.x) * 43758.5453;
        // (still at both ends, where it leaves one cell and reaches the other)
        var soff = ((hash - Math.floor(hash) - 0.5) * 7 + Math.sin(su * 10 - p * 16) * 3) * Math.sin(su * Math.PI);
        if (j) ctx.lineTo(e.x + sdx * su + snx * soff, e.y + sdy * su + sny * soff); else ctx.moveTo(e.x, e.y);
      }
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = e.color;
      var fade = Math.min(1, f * 1.6) * Math.min(1, p * 8);
      ctx.globalAlpha = fade * 0.07;
      ctx.lineWidth = 11;
      ctx.stroke();
      ctx.globalAlpha = fade * 0.11;
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.globalAlpha = fade * 0.5;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.globalAlpha = fade * 0.6;
      ctx.fillStyle = mixColor(e.color, '#ffffff', 0.55);
      ctx.beginPath();
      for (j = 0; j < 4; j++) {
        var mu = (p * 1.2 + j * 0.27) % 1, mo = Math.sin(mu * 10 - p * 16 + j) * 4 * Math.sin(mu * Math.PI), mr = 1 + 1.1 * Math.sin(mu * Math.PI);
        ctx.moveTo(e.x + sdx * mu + snx * mo + mr, e.y + sdy * mu + sny * mo);
        ctx.arc(e.x + sdx * mu + snx * mo, e.y + sdy * mu + sny * mo, mr, 0, TAU);
      }
      ctx.fill();
      ctx.restore();
    }
  }

  function drawEffects(ctx, dt) {
    for (var i = 0; i < effects.length; i++) {
      var e = effects[i];
      if (e.delay > 0) { e.delay -= dt; continue; } // not started yet
      e.life -= dt;
      if (e.life <= 0) continue;
      var f = e.life / e.max, p = 1 - f, j, a;
      ctx.save();
      if (e.kind === 'text' && e.text.length <= 5) {
        // the little "+5" over every kill: there can be dozens at once
        var ts = textSprite(e.text, e.size, e.color);
        ctx.globalAlpha = Math.min(1, f * 2);
        ctx.drawImage(ts.c, Math.max(0, Math.min(CTD.W - ts.w, e.x - ts.w / 2)), Math.max(14 * textScale, e.y - p * 26) - ts.base, ts.w, ts.h);
      } else if (e.kind === 'text') {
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
      } else if (e.kind === 'after') {
        // the afterimages a flash-stepping eosinophil leaves behind: three of it side by
        // side, sliding apart and rippling sideways as they fade
        var gs = ghostSheet(e.look || NOLOOK), band = 4, rows = Math.ceil(gs.h / band);
        for (var gk = -1; gk <= 1; gk++) {
          ctx.globalAlpha = Math.min(1, f * 1.6) * (gk ? 0.45 : 0.7);
          for (j = 0; j < rows; j++) {
            var gsy = Math.round(j * band * spriteK), gsh = Math.min(Math.round(band * spriteK), gs.ch - gsy);
            if (gsh <= 0) break;
            ctx.drawImage(gs.c, 0, gsy, gs.cw, gsh,
              e.x - gs.ox + gk * (7 + 22 * p) + Math.sin(j * 0.95 + p * 17 + gk * 2.1) * (1 + 6 * p), e.y - gs.oy + j * band, gs.w, gsh / spriteK);
          }
        }
      } else if (e.kind === 'streak') {
        // the line it travelled along: bright at the far end, gone at the near one
        var sg = ctx.createLinearGradient(e.x, e.y, e.x1, e.y1);
        sg.addColorStop(0, 'rgba(255, 255, 255, 0)');
        sg.addColorStop(1, 'rgba(255, 255, 255, 0.95)');
        ctx.globalAlpha = f;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(e.x, e.y);
        ctx.lineTo(e.x1, e.y1);
        ctx.strokeStyle = sg;
        ctx.lineWidth = 2 + 4 * f;
        ctx.stroke();
      } else if (e.kind === 'slash') {
        // a cut: a blade of light, widest in the middle. thin = the hairline left by a
        // cut that has not opened yet.
        ctx.translate(e.x, e.y);
        ctx.rotate(e.ang);
        var sl = e.thin ? e.len : e.len * Math.min(1, 0.35 + p * 5), sw = e.thin ? 0.9 : (2.5 + e.len * 0.11) * f;
        if (!e.thin) {
          ctx.globalAlpha = Math.min(1, f * 1.6);
          ctx.beginPath();
          ctx.moveTo(-sl, 0);
          ctx.quadraticCurveTo(0, -sw * 2.1, sl, 0);
          ctx.quadraticCurveTo(0, sw * 2.1, -sl, 0);
          ctx.fillStyle = '#e2553d';
          ctx.fill();
        } else {
          ctx.globalAlpha = Math.min(1, p * 12);
          ctx.beginPath();
          ctx.moveTo(-sl, 0);
          ctx.lineTo(sl, 0);
          ctx.lineCap = 'round';
          ctx.lineWidth = 3.2;
          ctx.strokeStyle = '#b3261a';
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.moveTo(-sl, 0);
        ctx.quadraticCurveTo(0, -sw, sl, 0);
        ctx.quadraticCurveTo(0, sw, -sl, 0);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      } else if (e.kind === 'ring') {
        ctx.globalAlpha = f;
        ctx.beginPath();
        ctx.arc(e.x, e.y, Math.max(0, e.r0 + (e.r1 - e.r0) * Math.min(1, p)), 0, TAU); // (a ring may close in as well as spread)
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
      } else if (e.kind === 'chemo') {
        // chemotherapy: the whole field goes a sickly green, and drops fall through it
        ctx.globalAlpha = Math.min(1, f * 2) * 0.22;
        ctx.fillStyle = '#b6dc4a';
        ctx.fillRect(0, 0, CTD.W, CTD.H);
        ctx.globalAlpha = Math.min(1, f * 2.5);
        ctx.fillStyle = '#c9ec5c';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.2;
        for (j = 0; j < 26; j++) {
          var cxx = (j * 97 + 31) % CTD.W, cyy = ((j * 61) % 200) - 120 + p * (CTD.H + 260) * (0.7 + (j % 5) * 0.08);
          ctx.beginPath();
          ctx.moveTo(cxx, cyy - 8);
          ctx.quadraticCurveTo(cxx + 5.5, cyy + 2, cxx, cyy + 6);
          ctx.quadraticCurveTo(cxx - 5.5, cyy + 2, cxx, cyy - 8);
          ctx.fill();
          ctx.stroke();
        }
      } else if (e.kind === 'atfield') {
        // a CAR-T's field flaring as it lands: octagons spreading outward
        ctx.lineJoin = 'round';
        for (j = 0; j < 3; j++) {
          var ap = Math.min(1, p * 1.3 + j * 0.18);
          ctx.globalAlpha = Math.max(0, 1 - ap) * 0.9;
          ctx.beginPath();
          octagon(ctx, e.x, e.y, e.r * (0.3 + 1.5 * ap), 0);
          ctx.lineWidth = 4 - j;
          ctx.strokeStyle = j ? '#ffc56e' : '#ff8a1e';
          ctx.stroke();
        }
      } else if (e.kind === 'spell') {
        // (drawn by drawSpells, underneath the cells)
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

  // Helper T-cells at work this frame, by id: the antigen each is being shown by a
  // presenter, or is teaching to a B or killer T cell (set by drawLinks).
  var casting = {};

  function drawLinks(ctx, g, time) {
    var i, j, t, a;
    casting = {};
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
          if (a && !casting[t.id]) casting[t.id] = a;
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
          if (teaching) casting[h.id] = teaching;
          if (teaching) link(ctx, h, t, CTD.ANTIGENS[teaching].color, 0.95, -time * 40);
          else link(ctx, h, t, active ? '#2f6fc4' : '#7d8794', active ? 0.5 : 0.35);
        }
      }
    }
  }

  // How far above a cell its upgrade look reaches (hat, helmet, antenna...), so that the
  // bars over its head can clear it.
  function headroom(t) {
    var look = CTD.Towers.look(t), s = look.stage;
    return t.type === 'helperT' ? (s >= 2 ? 13 : 0) : t.type === 'killerT' ? (s >= 2 ? 7 : 0) : t.type === 'nk' ? (s >= 2 ? 2 : 0) :
      t.type === 'dc' ? (s >= 3 ? 7 : 0) : t.type === 'macrophage' ? (look.support ? 14 : 0) : t.type === 'bcell' ? (s >= 3 ? 16 : 0) : t.type === 'cart' ? 12 : 0;
  }

  // The strongest signal a helper T-cell can give a macrophage (its last upgrade).
  var topBoostV = 0;
  function topBoost() {
    if (!topBoostV) {
      CTD.TOWERS.helperT.upgrades.forEach(function (u) {
        if (u.set && u.set.macBoost) topBoostV = u.set.macBoost[u.set.macBoost.length - 1];
      });
    }
    return topBoostV;
  }

  function towerOpts(g, t, time) {
    var o = { t: time + t.id, aim: t.aim, flash: t.flash };
    if (t.type === 'macrophage') o.eat = t.eat;
    if (Draw.looks) o.look = CTD.Towers.look(t);
    o.sprite = true;
    if (t.type === 'bcell') o.plasma = t.levels[3] > 0;
    if (t.type === 'killerT') {
      o.sniper = !!t.lock && t.lock.state !== 'probe';
      if (t.lock && !t.lock.target.dead) {
        o.aim = Math.atan2(t.lock.target.y - t.y, t.lock.target.x - t.x);
        // (its rail gun is held a little below its middle, and aims from there)
        o.gun = Math.atan2(t.lock.target.y - t.y - t.r * GUN_Y, t.lock.target.x - t.x);
        o.charge = t.lock.state === 'aim' ? Math.max(0, Math.min(1, t.lock.p)) : t.lock.state === 'fire' ? 1 : 0;
      }
    }
    if (t.type === 'helperT' && o.look && o.look.stage >= 3) {
      // an archmage's staff: the antigen it is being shown or is teaching just now (it
      // is casting), or else the ones it is active against, turn by turn
      var a = casting[t.id];
      if (a) o.casting = true;
      else {
        var act = CTD.ANTIGEN_ORDER.filter(function (k) { return t.active[k]; });
        if (act.length) a = act[Math.floor(time / 1.6) % act.length];
      }
      if (a) o.cast = CTD.ANTIGENS[a].color;
    }
    if (t.type === 'eosinophil') o.busy = !!t.job;
    if (t.type === 'cart') {
      o.engaged = t.engaged;
      o.hunt = !!t.prey;
      o.walk = !!t.walking;
      o.exhausted = t.exhausted;
      // (its rail gun is held a little below its middle, and aims from there; it keeps
      // pointing where it last aimed while it is put away)
      if (t.gunAt) t.gunAng = Math.atan2(t.gunAt.y - t.y - t.r * GUN_Y, t.gunAt.x - t.x);
      o.gunUp = t.gunUp;
      o.gun = t.gunAng;
      o.charge = t.charge;
      // getting ready (t.wind, 0..1), the first time in a wave that it finds a tumor: up
      // go its arms, its hands turn into chainsaws over its head, and down they come,
      // pointing at the tumor: then it charges. (Later in the wave the saws just slide
      // out as it sets about a cell.) They stay out until it stands down, when they
      // fold away (drawing only: when it last took them out or put them away).
      if (!!t.armed !== !!t.armedWas) { t.armedWas = !!t.armed; t.armedT = t.armed && t.windWas ? -9 : time; }
      t.windWas = t.wind > 0;
      o.dash = !t.exhausted && t.dash > 1 && !!t.walking;
      if (t.wind > 0) {
        o.raise = smooth(t.wind / 0.3);
        o.saw = Math.max(0, Math.min(1, (t.wind - 0.34) / 0.36));
        o.swing = smooth((t.wind - 0.8) / 0.2);
        o.sawGleam = Math.max(0, 1 - Math.abs(t.wind - 0.72) / 0.1); // (a gleam on the saws as they lock)
      } else if (t.armed) {
        o.raise = o.swing = 1;
        o.saw = Math.min(1, (time - t.armedT) / 0.22);
      } else {
        o.saw = 1 - Math.min(1, (time - (t.armedT === undefined ? -9 : t.armedT)) / 0.22);
      }
      // the lens: red from the moment it finds tumor (drawing only: when that was)
      o.alert = !t.exhausted && (!!t.prey || !!t.gunAt || t.engaged);
      if (o.alert && !t.alertWas) t.gleamT = time;
      t.alertWas = o.alert;
      o.gleam = o.alert ? 1 - (time - t.gleamT) / 0.9 : 0;
    }
    o.tam = t.tam;
    o.panic = !!t.stabbedBy;
    o.woozy = (!!t.sup || t.engulfed) && !t.tam && t.type !== 'cart'; // (a turned macrophage is not dazed: it is on the tumor's side)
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
    var w = 30, frac, top = t.y - t.r - 13 - headroom(t);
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
    if (t.job && !t.job.go) {
      // eosinophil: the anti-parasite granules it is making circle it, all on one orbit
      // like planets round a sun: one for each slash to come. They appear one by one
      // and go round faster and faster; the orbit itself fills in to show how far along
      // it is. When it goes, they go with it.
      var jt = t.job.t, jp = Math.min(1, jt / t.s.armTime), orbit = t.r + 11;
      var jn = Math.max(1, Math.round(t.s.slashes));
      ctx.beginPath();
      ctx.arc(t.x, t.y, orbit, 0, TAU);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(255, 176, 32, 0.3)';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(t.x, t.y, orbit, -Math.PI / 2, -Math.PI / 2 + TAU * jp);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#ffb020';
      ctx.stroke();
      // how far round they have gone: from 2.5 radians a second up to 12.5 at the end
      var turned = 2.5 * jt + (5 * jt * jt) / t.s.armTime;
      for (i = 0; i < jn; i++) {
        var born = (i / jn) * 0.8; // the share of the making time at which this one appears
        if (jp < born) break;
        var ja = turned + i * (TAU / jn), js = Math.min(1, (jp - born) / 0.08);
        ctx.beginPath();
        ctx.arc(t.x + Math.cos(ja) * orbit, t.y + Math.sin(ja) * orbit, 3.4 * js, 0, TAU);
        paint(ctx, '#e2553d', 1.4);
        ctx.beginPath();
        ctx.arc(t.x + Math.cos(ja) * orbit - 1, t.y + Math.sin(ja) * orbit - 1, 0.9 * js, 0, TAU);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.fill();
      }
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
    if (t.type === 'cart' && (t.tired > 0.01 || t.exhausted)) {
      // its stamina: how long it can go on inside the tumor's microenvironment
      var left = Math.max(0, 1 - t.tired), sw = 34, sy = t.y - t.r - 15 - headroom(t) - (t.hp < t.maxHp ? 8 : 0);
      ctx.fillStyle = INK;
      ctx.fillRect(t.x - sw / 2 - 1, sy, sw + 2, 7);
      ctx.fillStyle = t.exhausted ? (Math.sin(time * 6) > 0 ? '#e2574c' : '#5a2020') : left > 0.5 ? '#ffb347' : left > 0.25 ? '#ff8a2a' : (Math.sin(time * 14) > 0 ? '#ff4d4d' : '#ffb347');
      ctx.fillRect(t.x - sw / 2, sy + 1, sw * (t.exhausted ? 1 : left), 5);
    }
    if (t.sup && !t.tam) {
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
    if (Draw.looks && CTD.Towers.look(t).stage >= 3) {
      // a secret agent's sight starts at the muzzle of its rail gun
      var ga = Math.atan2(e.y - t.y - t.r * GUN_Y, e.x - t.x);
      sx = t.x + Math.cos(ga) * t.r * GUN_LEN;
      sy = t.y + t.r * GUN_Y + Math.sin(ga) * t.r * GUN_LEN;
    }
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

  // ---------------------------------------------------------------- injury

  // One activated platelet: a small pale disc with spiky arms.
  function platelet(ctx, x, y, r, rot, fill) {
    ctx.beginPath();
    for (var i = 0; i < 14; i++) {
      var a = rot + (i / 14) * TAU, rr = r * (i % 2 ? 0.6 : 1.15);
      if (i === 0) ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); else ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath();
    paint(ctx, fill || '#f3e3a1', 1.4);
    ctx.beginPath();
    ctx.arc(x - r * 0.2, y - r * 0.22, r * 0.27, 0, TAU);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.fill();
  }

  // The drawing of a cut, worked out once: the ragged edges of the rift, the funnels,
  // and where the platelets of each plug sit.
  function cutArt(c) {
    if (c.art) return c.art;
    var I = CTD.Injury, rng = CTD.makeRng(c.id * 977 + 13), sp = c.spine, m = sp.length - 1, i;
    var rift = [];
    for (i = 0; i <= m; i++) {
      var a = sp[Math.max(0, i - 1)], b = sp[Math.min(m, i + 1)], len = CTD.dist(a.x, a.y, b.x, b.y) || 1;
      var u = i / m, w = I.RIFT * Math.pow(Math.sin(Math.PI * u), 0.5); // pointed at both ends
      rift.push({ x: sp[i].x, y: sp[i].y, nx: -(b.y - a.y) / len, ny: (b.x - a.x) / len, k: Math.abs(u - 0.5) * 2, wl: w * (0.55 + 0.75 * rng()), wr: w * (0.55 + 0.75 * rng()) });
    }
    var plates = [];
    var funnels = c.segs.map(function (s) {
      var dx = s.fx - s.jx, dy = s.fy - s.jy, nx = -dy / s.flen, ny = dx / s.flen, pts = [], list = [];
      var steps = Math.max(3, Math.round(s.flen / 11)), k, f, jit;
      for (k = 0; k <= steps; k++) {
        f = k / steps;
        jit = k === 0 || k === steps ? 0 : (rng() - 0.5) * 7;
        w = I.FUNNEL * (1.15 - 0.5 * f) * (0.75 + 0.5 * rng());
        pts.push({ x: s.jx + dx * f + nx * jit, y: s.jy + dy * f + ny * jit, nx: nx, ny: ny, k: f * 0.92, wl: w, wr: w });
      }
      // on through the wall, into the edge of the bloodstream
      var lin = CTD.dist(s.fx, s.fy, s.px, s.py) || 1;
      pts.push({ x: s.fx + (s.px - s.fx) / lin * 7, y: s.fy + (s.py - s.fy) / lin * 7, nx: nx, ny: ny, k: 1, wl: 4.5, wr: 4.5 });
      // the plug: platelets all along the stretch and down its funnel
      for (k = s.a; k <= s.b; k++) {
        var p = rift[k];
        for (var q = 0; q < 2; q++) {
          var off = (rng() - 0.5) * 1.5 * (q ? p.wl : p.wr);
          list.push({ x: p.x + p.nx * off + (rng() - 0.5) * 5, y: p.y + p.ny * off + (rng() - 0.5) * 5, r: 4.6 + rng() * 2.4, rot: rng() * TAU, at: rng() });
        }
      }
      for (k = 1; k < pts.length; k++) {
        list.push({ x: pts[k].x + (rng() - 0.5) * 6, y: pts[k].y + (rng() - 0.5) * 6, r: 4 + rng() * 2.2, rot: rng() * TAU, at: rng() });
      }
      plates.push(list);
      return pts;
    });
    return (c.art = { rift: rift, funnels: funnels, plates: plates });
  }

  // Add one ribbon (a strip of points, each with its own width to either side) to the
  // path being built. Only the part with p.k < open is there yet.
  function ribbon(ctx, pts, scale, open) {
    var shown = [], i, p, f;
    for (i = 0; i < pts.length; i++) if (pts[i].k < open) shown.push(pts[i]);
    if (shown.length < 2) return;
    for (i = 0; i < shown.length; i++) {
      p = shown[i];
      f = scale * Math.min(1, (open - p.k) * 7);
      if (i === 0) ctx.moveTo(p.x + p.nx * p.wl * f, p.y + p.ny * p.wl * f); else ctx.lineTo(p.x + p.nx * p.wl * f, p.y + p.ny * p.wl * f);
    }
    for (i = shown.length - 1; i >= 0; i--) {
      p = shown[i];
      f = scale * Math.min(1, (open - p.k) * 7);
      ctx.lineTo(p.x - p.nx * p.wr * f, p.y - p.ny * p.wr * f);
    }
    ctx.closePath();
  }

  function cutShape(ctx, art, scale, reveal, fun) {
    ctx.beginPath();
    ribbon(ctx, art.rift, scale, reveal);
    if (fun > 0) for (var i = 0; i < art.funnels.length; i++) ribbon(ctx, art.funnels[i], scale, fun);
  }

  // The middle line of one stretch and its funnel (for highlighting it).
  function stretchLine(ctx, c, s) {
    ctx.beginPath();
    for (var i = s.a; i <= s.b; i++) {
      if (i === s.a) ctx.moveTo(c.spine[i].x, c.spine[i].y); else ctx.lineTo(c.spine[i].x, c.spine[i].y);
    }
    ctx.moveTo(s.jx, s.jy);
    ctx.lineTo(s.fx, s.fy);
  }

  function smooth(k) { k = CTD.clamp(k, 0, 1); return k * k * (3 - 2 * k); }

  // The stretch of an open cut under the pointer, if any.
  function hoverStretch(g, ui) {
    return ui.hover.on ? CTD.Injury.segAt(g, ui.hover.x, ui.hover.y, ui.touch ? 14 : 4) : null;
  }

  function drawCuts(ctx, g, ui, time) {
    for (var i = 0; i < g.cuts.length; i++) drawCut(ctx, g, ui, time, g.cuts[i]);
  }

  function drawCut(ctx, g, ui, time, c) {
    var R = CTD.RULES, art = cutArt(c), i, s;
    var opening = c.state === 'opening', p = opening ? c.age / R.cutOpenTime : 1;
    // it tears from the middle outward, then the funnels run down to the vessel
    var reveal = opening ? smooth(p / 0.62) * 1.2 : 2, fun = opening ? smooth((p - 0.5) / 0.5) * 1.2 : 2;
    var closed = c.state === 'sealed' || c.state === 'healed';
    var shut = closed ? smooth(c.sealT / 1.6) : 0;
    var gape = (0.3 + 0.7 * smooth(p * 1.4)) * (1 - 0.5 * shut);
    ctx.save();
    ctx.globalAlpha = c.state === 'healed' ? Math.max(0, 1 - c.fade / R.cutFadeTime) : 1;
    ctx.lineJoin = 'round';

    if (!closed) {
      // inflamed tissue all around it
      var glow = ctx.globalAlpha;
      ctx.lineCap = 'round';
      ctx.beginPath();
      var started = false;
      for (i = 0; i < art.rift.length; i++) {
        if (art.rift[i].k >= reveal) continue;
        if (!started) ctx.moveTo(art.rift[i].x, art.rift[i].y); else ctx.lineTo(art.rift[i].x, art.rift[i].y);
        started = true;
      }
      if (fun > 0.5) for (i = 0; i < c.segs.length; i++) { ctx.moveTo(c.segs[i].jx, c.segs[i].jy); ctx.lineTo(c.segs[i].fx, c.segs[i].fy); }
      ctx.strokeStyle = 'rgb(226, 50, 50)';
      ctx.globalAlpha = glow * (0.11 + 0.035 * Math.sin(time * 4));
      ctx.lineWidth = 64; ctx.stroke();
      ctx.lineWidth = 38; ctx.stroke();
      ctx.globalAlpha = glow;
    }

    // torn edge, flesh, and the dark of the wound (a scab once it is sealed)
    cutShape(ctx, art, gape, reveal, fun);
    ctx.lineWidth = 5;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.fillStyle = mixColor('#9a1c29', '#8a5a48', shut);
    ctx.fill();
    cutShape(ctx, art, gape * 0.62, reveal, fun);
    ctx.fillStyle = mixColor('#4f0b14', '#74483a', shut);
    ctx.fill();
    cutShape(ctx, art, gape * 0.3, reveal, fun);
    ctx.fillStyle = mixColor('#1d0306', '#5f3a30', shut);
    ctx.fill();

    // which stretches can be plugged: all of them while platelets are picked, or the one under the pointer
    var hov = c.state === 'open' ? hoverStretch(g, ui) : null; // (of whichever cut: only this one's are drawn here)
    if (c.state === 'open') {
      ctx.lineCap = 'round';
      for (i = 0; i < c.segs.length; i++) {
        s = c.segs[i];
        if (s.plug > 0 || (ui.placing !== 'platelet' && s !== hov)) continue;
        stretchLine(ctx, c, s);
        if (s === hov) {
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
          ctx.lineWidth = 12;
          ctx.stroke();
        }
        ctx.setLineDash([7, 7]);
        ctx.lineDashOffset = -time * 34;
        ctx.strokeStyle = 'rgba(255, 255, 255, ' + (s === hov ? 1 : 0.75) + ')';
        ctx.lineWidth = s === hov ? 3.5 : 2.5;
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // plugs
    var base = ctx.globalAlpha;
    for (i = 0; i < c.segs.length; i++) {
      s = c.segs[i];
      if (!(s.plug > 0)) continue;
      var list = art.plates[i], age = closed ? 9 : R.plateletTime - s.plug, j, pl;
      // about to be washed away: it flickers
      ctx.globalAlpha = base * (!closed && s.plug < 5 ? 0.55 + 0.45 * Math.sin(time * 14) : 1);
      // the clot itself: a pale patch over the whole stretch and its funnel...
      var set = smooth(age / 0.3);
      ctx.beginPath();
      ribbon(ctx, art.rift.slice(s.a, s.b + 1).map(function (q) { return { x: q.x, y: q.y, nx: q.nx, ny: q.ny, k: 0, wl: Math.max(q.wl, 7), wr: Math.max(q.wr, 7) }; }), gape * 1.12 * set, 2);
      ribbon(ctx, art.funnels[i], gape * 1.12 * set, 2);
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.fillStyle = mixColor('#f7ecc0', '#a8584c', shut);
      ctx.fill();
      // ...fibrin threads holding it together...
      ctx.beginPath();
      for (j = 0; j + 3 < list.length; j += 2) { ctx.moveTo(list[j].x, list[j].y); ctx.lineTo(list[j + 3].x, list[j + 3].y); }
      ctx.strokeStyle = mixColor('#c9a95a', '#7c3d35', shut);
      ctx.lineWidth = 1.1;
      ctx.stroke();
      // ...and the platelets
      var tint = mixColor('#f3dc86', '#b8685a', shut);
      for (j = 0; j < list.length; j++) {
        pl = list[j];
        var grow = smooth((age - pl.at * 0.35) / 0.2); // they arrive in a quick scatter
        if (grow > 0) platelet(ctx, pl.x, pl.y, pl.r * grow * (1 - 0.2 * shut), pl.rot + (closed ? 0 : Math.sin(time * 2 + j) * 0.15), tint);
      }
      ctx.globalAlpha = base;
      if (!closed) {
        // how long it will hold
        ctx.lineCap = 'butt';
        ctx.beginPath();
        ctx.arc(s.jx, s.jy, 11, 0, TAU);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 6;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(s.jx, s.jy, 11, -Math.PI / 2, -Math.PI / 2 + TAU * Math.min(1, s.plug / R.plateletTime));
        ctx.strokeStyle = s.plug < 5 ? '#ff8a6b' : '#fff3c4';
        ctx.lineWidth = 3.2;
        ctx.stroke();
      }
    }
    // an open stretch: a faint platelet where its funnel begins, as a place to click
    if (c.state === 'open') {
      for (i = 0; i < c.segs.length; i++) {
        s = c.segs[i];
        if (s.plug > 0) continue;
        ctx.globalAlpha = base * (s === hov || ui.placing === 'platelet' ? 1 : 0.55 + 0.2 * Math.sin(time * 5 + i));
        platelet(ctx, s.jx, s.jy, 6 + (s === hov ? 1.5 : 0), time * 0.6 + i);
      }
    }
    ctx.restore();
  }

  // The box that follows the pointer over a cut: what a click there would do and cost.
  function drawCutTip(ctx, g, ui, time) {
    if (!CTD.Injury.anyOpen(g) || !ui.hover.on) return;
    var s = hoverStretch(g, ui), R = CTD.RULES, T = CTD.TEXT;
    if (ui.placing === 'platelet' && !s) {
      // platelets in hand
      ctx.save();
      ctx.globalAlpha = 0.85;
      Draw.art(ctx, ['platelet'], ui.hover.x, ui.hover.y, 30);
      ctx.restore();
    }
    if (!s) return;
    var plugged = s.plug > 0, poor = g.atp < R.plateletCost;
    var line1 = plugged ? T.ui.plugLeft.replace('{n}', Math.ceil(s.plug)) : T.ui.plateletTip, line2 = plugged ? '' : R.plateletCost + ' ATP';
    ctx.save();
    ctx.font = font(12);
    var w1 = ctx.measureText(line1).width;
    ctx.font = font(13);
    var w2 = line2 ? ctx.measureText(line2).width : 0;
    var icon = plugged ? 0 : 30 * textScale, pad = 8;
    var w = icon + Math.max(w1, w2) + pad * 2 + (icon ? 2 : 0), h = (plugged ? 26 : 40) * textScale;
    var x = CTD.clamp(ui.hover.x + 14, 4, CTD.W - w - 4), y = ui.hover.y - h - 12;
    if (y < 4) y = ui.hover.y + 18;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 8);
    ctx.fillStyle = '#fff8ea';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = INK;
    ctx.stroke();
    if (icon) Draw.art(ctx, ['platelet'], x + pad + icon / 2 - 2, y + h / 2, icon * 1.05);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = INK;
    ctx.font = font(12);
    ctx.fillText(line1, x + pad + icon + (icon ? 2 : 0), y + (plugged ? h / 2 : h * 0.32));
    if (line2) {
      ctx.font = font(13);
      ctx.fillStyle = poor ? '#c22a1e' : '#2f7d32';
      ctx.fillText(line2, x + pad + icon + 2, y + h * 0.7);
    }
    ctx.restore();
  }

  // Strep tunnels: a raw channel through the tissue, open to the vessel at each end
  // it has reached. A healing tunnel is two stubs with a pale scar between them.
  function drawTunnels(ctx, g, time) {
    var half = CTD.MAP.vesselHalfWidth, P = CTD.Path, pt = {};
    // The bloodstream, redrawn for `reach` pixels either side of distance d along the
    // vessel: it covers whatever of a tunnel's outline pokes into it, so the tunnel
    // opens out of the vessel instead of lying on top of it.
    function lumen(d, reach) {
      ctx.beginPath();
      for (var q = Math.max(0, d - reach); q <= Math.min(g.path.length, d + reach); q += 4) {
        P.posAt(g.path, q, pt);
        if (q <= Math.max(0, d - reach)) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y);
      }
      ctx.lineCap = 'butt';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#d9434e'; ctx.lineWidth = half * 2 - 2; ctx.stroke();
      ctx.strokeStyle = '#e8666c'; ctx.lineWidth = half * 2 - 22; ctx.stroke();
    }
    for (var i = 0; i < g.tunnels.length; i++) {
      var tn = g.tunnels[i];
      if (tn.dead || tn.state === 'breach') continue; // nothing is dug until the wall cell is dead
      var c = Math.cos(tn.ang), s = Math.sin(tn.ang), mid = tn.len / 2;
      // the stretches that exist, measured from the first wall cell: [from, to, starts at that cell, ends at the far one]
      var segs = tn.state === 'heal' ? [[0, mid - tn.heal, true, false], [mid + tn.heal, tn.len, false, true]] :
        [[0, tn.state === 'open' ? tn.len : Math.max(0, tn.dug), true, tn.state === 'open']];
      // unit vectors from each wall cell back toward the middle of the vessel
      var iax = (tn.inx - tn.ax) / tn.lin, iay = (tn.iny - tn.ay) / tn.lin;
      var ibx = (tn.outx - tn.bx) / tn.lout, iby = (tn.outy - tn.by) / tn.lout;
      if (tn.state === 'heal') {
        ctx.beginPath();
        ctx.moveTo(tn.ax + c * 10, tn.ay + s * 10);
        ctx.lineTo(tn.bx - c * 10, tn.by - s * 10);
        ctx.setLineDash([3, 7]);
        ctx.lineCap = 'round';
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(255, 244, 238, 0.75)';
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // One stretch, in one colour and width. It runs `into` pixels into the vessel
      // from a wall cell, and ends round wherever it stops in the tissue.
      var stroke = function (seg, lw, color, into) {
        if (seg[1] - seg[0] < 0.5 && !(seg[2] && seg[3])) return;
        ctx.strokeStyle = ctx.fillStyle = color;
        ctx.lineWidth = lw;
        ctx.lineCap = 'butt';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        if (seg[2]) ctx.moveTo(tn.ax + iax * into, tn.ay + iay * into);
        else ctx.moveTo(tn.ax + c * seg[0], tn.ay + s * seg[0]);
        if (seg[2]) ctx.lineTo(tn.ax, tn.ay);
        ctx.lineTo(tn.ax + c * seg[1], tn.ay + s * seg[1]);
        if (seg[3]) ctx.lineTo(tn.bx + ibx * into, tn.by + iby * into);
        ctx.stroke();
        if (!seg[2]) { ctx.beginPath(); ctx.arc(tn.ax + c * seg[0], tn.ay + s * seg[0], lw / 2, 0, TAU); ctx.fill(); }
        if (!seg[3]) { ctx.beginPath(); ctx.arc(tn.ax + c * seg[1], tn.ay + s * seg[1], lw / 2, 0, TAU); ctx.fill(); }
      };
      var k;
      // its outline and wall, in the vessel's own colours...
      for (k = 0; k < segs.length; k++) { stroke(segs[k], 27, INK, 12); }
      for (k = 0; k < segs.length; k++) { stroke(segs[k], 21, '#a8202f', 12); }
      // ...the vessel's bloodstream back over the ends of those...
      for (k = 0; k < segs.length; k++) {
        if (segs[k][2]) lumen(tn.dA, 40);
        if (segs[k][3]) lumen(tn.dB, 40);
      }
      // ...and then its own bloodstream, running straight out of the vessel's
      for (k = 0; k < segs.length; k++) { stroke(segs[k], 15, '#d9434e', 9); }
      for (k = 0; k < segs.length; k++) { stroke(segs[k], 5, '#e8666c', 14); }
      if (tn.state === 'dig' && tn.dug > 8) {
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
  var enemyOpts = { sprite: true };

  Draw.render = function (ctx, g, ui, dt, time) {
    var i, t, e;
    // (the map covers the whole canvas, except while it is being shaken about)
    var tearing = g ? CTD.Injury.opening(g) : null; // a cut that is opening just now
    if (!mapCanvas || shakeT > 0 || tearing) ctx.clearRect(0, 0, CTD.W, CTD.H);
    ctx.save();
    if (shakeT > 0) {
      shakeT -= dt;
      var sh = shakeAmp * Math.max(0, shakeT / 0.4);
      ctx.translate(Math.sin(time * 95) * sh, Math.cos(time * 78) * sh);
      if (shakeT <= 0) shakeAmp = 0;
    }
    if (tearing) {
      // the ground shakes for as long as the cut is tearing open
      var quake = 2.5 + 4 * Math.sin(Math.PI * Math.min(1, tearing.age / CTD.RULES.cutOpenTime));
      ctx.translate(Math.sin(time * 71) * quake, Math.cos(time * 93) * quake);
    }
    var base = ctx.getTransform(); // (for stampTurned)
    baseK = base.a;
    baseX = base.e;
    baseY = base.f;
    // nothing between the map and the vessel wall (no cut, no tunnel): they are one picture
    var merged = !!(g && mapCanvas && !g.cuts.length && !g.tunnels.length);
    if (merged) drawBase(ctx, g); else if (mapCanvas) ctx.drawImage(mapCanvas, 0, 0, CTD.W, CTD.H);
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

    drawCuts(ctx, g, ui, time);
    drawTunnels(ctx, g, time);
    drawWall(ctx, g, time, merged); // over the cut and the tunnels: each way into the vessel is exactly one missing wall cell
    drawClouds(ctx, g, time); // under the cells and invaders, so they stay readable
    drawTumor(ctx, g, time);
    // the fields of the CAR-Ts that are up and running
    for (i = 0; i < g.towers.length; i++) {
      t = g.towers[i];
      if (t.type === 'cart' && !t.exhausted) drawField(ctx, t.x, t.y, t.s.field, time + t.id, !!g.tumor && t.near <= CTD.Tumor.reach(g));
    }
    drawLinks(ctx, g, time);
    drawSpells(ctx);

    // Staph: the reach of its toxins. All of them are filled as one shape (a crowd of
    // Staph is one cloud, and one fill instead of hundreds).
    var toxic = 0;
    ctx.beginPath();
    for (i = 0; i < g.enemies.length; i++) {
      e = g.enemies[i];
      if (!e.def.toxin) continue;
      toxic++;
      ctx.moveTo(e.x + e.def.toxin.range, e.y);
      ctx.arc(e.x, e.y, e.def.toxin.range, 0, TAU);
    }
    if (toxic) {
      ctx.fillStyle = 'rgba(196, 214, 40, ' + (toxic > 3 ? 0.2 : 0.085 + 0.03 * toxic) + ')';
      ctx.fill();
    }
    var bubbles = toxic > 40 ? 1 : toxic > 15 ? 2 : 3;
    for (i = 0; i < g.enemies.length && toxic; i++) {
      e = g.enemies[i];
      if (!e.def.toxin) continue;
      var reach = e.def.toxin.range;
      ctx.fillStyle = 'rgba(160, 180, 20, 0.5)';
      for (var b = 0; b < bubbles; b++) {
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
        // a Strep killing a wall cell stays beside it in the vessel and rams it, over and over
        var ram = 0;
        if (e.tunnel && e.tunnel.state === 'breach' && e.def.tunnel && e.ts > -e.tunnel.reach - 3) {
          var beat = (time * 3.2) % 1; // pull back slowly, strike fast
          ram = beat < 0.75 ? -3.5 * Math.sin(beat / 0.75 * Math.PI) : 2.5 * Math.sin((beat - 0.75) / 0.25 * Math.PI);
        }
        // just come in through a cut: it rises out of the dark
        var rise = e.cut && e.cut.s < 14 ? e.cut.s / 14 : 1;
        if (rise < 1) ctx.globalAlpha = rise;
        var eo = enemyOpts; // (one object, used again for every invader: nothing keeps it)
        eo.trail = trail;
        eo.marked = e.marked;
        eo.load = e.wallCell ? e.load : undefined;
        eo.lysing = e.wallCell ? e.lyseT > 0 || e.rounds >= CTD.RULES.wallLoad.length - 1 : false;
        eo.phase = e.wobble;
        eo.shieldFrac = e.maxShield ? e.shield / e.maxShield : undefined;
        eo.tagged = e.tagT > 0;
        eo.hpFrac = e.kind !== 'virus' ? e.hp / e.maxHp : undefined;
        eo.ang = victim ? Math.atan2(victim.y - e.y, victim.x - e.x) : e.ang;
        eo.divide = e.def.divide && e.gen < e.def.divide.gens ? 1 - e.divT / e.def.divide.every : 0;
        eo.needle = victim;
        eo.r = e.def.chunk ? e.radius : 0; // (a piece of tumor shrinks as it is worn down)
        Draw.enemy(ctx, e.type, e.x + Math.cos(e.ang) * ram, e.y + Math.sin(e.ang) * ram + (e.kind === 'virus' ? Math.sin(e.wobble) * 1.5 : 0), eo);
        if (rise < 1) ctx.globalAlpha = 1;
      }
    }

    // (CAR-Ts last, after the tumor's label: they work right under it, and must not be hidden)
    for (var layer = 0; layer < 2; layer++) {
    if (layer === 1) drawTumorOver(ctx, g, time);
    for (i = 0; i < g.towers.length; i++) {
      t = g.towers[i];
      if ((t.type === 'cart') !== (layer === 1)) continue;
      var st = CTD.Adaptive.status(g, t);
      var o = towerOpts(g, t, time);
      o.dim = st && st.state === 'naive';
      var tx = t.x, ty = t.y;
      if (t.shove) {
        // pushed aside by a cut: it slides from where it stood
        var sl = smooth(t.shove.t / CTD.RULES.cutShoveTime);
        tx += (t.shove.x - t.x) * sl;
        ty += (t.shove.y - t.y) * sl;
      }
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
      if (t.hot > 0) {
        // in inflamed tissue near a cut, working faster: a hot glow that beats quickly
        var beatK = 0.5 + 0.5 * Math.sin(time * 9 + t.id);
        ctx.beginPath();
        ctx.arc(tx, ty, t.r + 5 + beatK * 2.5, 0, TAU);
        ctx.fillStyle = 'rgba(255, 96, 48, ' + (0.2 + 0.14 * beatK) + ')';
        ctx.fill();
      }
      if (t.tam) {
        // turned by the tumor: a sour purple glow
        var sour = 0.5 + 0.5 * Math.sin(time * 5 + t.id);
        ctx.beginPath();
        ctx.arc(tx, ty, t.r + 6 + sour * 2, 0, TAU);
        ctx.fillStyle = 'rgba(122, 52, 170, ' + (0.26 + 0.12 * sour) + ')';
        ctx.fill();
      } else if (t.type === 'macrophage' && t.boost >= topBoost()) {
        // a macrophage spurred on by a helper T-cell with the strongest signal there is:
        // a red aura, slowly breathing
        var breath = 0.5 + 0.5 * Math.sin(time * 3.2 + t.id);
        ctx.beginPath();
        ctx.arc(tx, ty, t.r + 9 + breath * 3, 0, TAU);
        ctx.fillStyle = 'rgba(232, 40, 62, ' + (0.13 + 0.07 * breath) + ')';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(tx, ty, t.r + 4.5, 0, TAU);
        ctx.fillStyle = 'rgba(232, 40, 62, ' + (0.2 + 0.1 * breath) + ')';
        ctx.fill();
      }
      if (t.job && t.job.at) {
        // an eosinophil in the middle of its flurry: only a faint outline is left at
        // its post, and the cell itself is at the parasite, lunging into the cut
        ctx.save();
        ctx.globalAlpha = 0.22;
        Draw.tower(ctx, t.type, tx, ty, t.r, o);
        ctx.restore();
        var at = t.job.at;
        o.aim = Math.atan2(at.y - at.sy, at.x - at.sx);
        tx = at.sx + Math.cos(o.aim) * 5;
        ty = at.sy + Math.sin(o.aim) * 5;
      }
      Draw.tower(ctx, t.type, tx, ty, t.r, o);
      if (t.engulfed) {
        // the tumor has grown over it: it is under a purple film
        ctx.beginPath();
        ctx.arc(tx, ty, t.r + 2, 0, TAU);
        ctx.fillStyle = 'rgba(122, 52, 150, 0.45)';
        ctx.fill();
      }
      if (t.engaged && time - (t.sparkT || 0) > 0.09) {
        // a CAR-T at work: bits fly from the tumor cell under its saws
        t.sparkT = time;
        effects.push({ kind: 'pop', x: t.x + Math.cos(t.aim) * t.r * 1.5, y: t.y + Math.sin(t.aim) * t.r * 1.5, color: Math.random() < 0.5 ? '#ffd166' : '#c2343f', n: 3, spread: 16, size: 2.4, life: 0.28, max: 0.28 });
      }
      drawTowerExtras(ctx, g, t, time);
    }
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

    drawRain(ctx, g, dt);
    drawEffects(ctx, dt);

    // placement ghost
    if (placing && placing !== 'platelet' && ui.hover.on) {
      var ok = CTD.Game.canPlace(g, placing, ui.hover.x, ui.hover.y);
      var def = CTD.TOWERS[placing];
      rangeCircle(ctx, ui.hover.x, ui.hover.y, def.stats.range, ok ? 'rgba(255, 255, 255, 1)' : 'rgba(226, 60, 60, 1)');
      ctx.save();
      ctx.globalAlpha = ok ? 0.85 : 0.45;
      Draw.tower(ctx, placing, ui.hover.x, ui.hover.y, def.radius, { t: time });
      ctx.restore();
      if (ok && placing === 'cart' && g.tumor && CTD.Tumor.carReach(g, ui.hover.x, ui.hover.y, def.stats.range) === 'no') {
        ctx.font = font(13);
        ctx.textAlign = 'center';
        outlined(ctx, CTD.TEXT.ui.carAcross, ui.hover.x, Math.max(16, ui.hover.y - def.radius - 16), '#ffb347', 3.5);
      }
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

    drawCutTip(ctx, g, ui, time);

    // clinic effects, and inflammation
    var inflamed = CTD.Injury.inflamed(g);
    if (g.serumT > 0 || g.artT > 0 || g.abxT > 0 || inflamed || g.mets > 0) {
      ctx.font = font(14);
      ctx.textAlign = 'left';
      var yy = CTD.H - 12;
      if (g.mets > 0) { outlined(ctx, CTD.TEXT.ui.metsInfo.replace('{n}', g.mets).replace('{d}', g.mets * CTD.RULES.metDot), 10, yy, '#f0a6d0', 4); yy -= 20 * textScale; }
      if (inflamed) { outlined(ctx, CTD.TEXT.ui.inflame.replace('{n}', Math.round(CTD.RULES.inflameSpeed * 100)), 10, yy, '#ffb38a', 4); yy -= 20 * textScale; }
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

    // an open cut: the whole field is flushed red at the edges (inflammation)
    if (tearing || CTD.Injury.anyOpen(g)) {
      var red = ctx.createRadialGradient(CTD.W / 2, CTD.H / 2, CTD.H * 0.4, CTD.W / 2, CTD.H / 2, CTD.W * 0.72);
      red.addColorStop(0, 'rgba(255, 60, 40, 0)');
      red.addColorStop(1, 'rgba(255, 60, 40, ' + (0.2 + 0.07 * Math.sin(time * 3)) + ')');
      ctx.fillStyle = red;
      ctx.fillRect(0, 0, CTD.W, CTD.H);
    }

    drawBanners(ctx, dt);
  };
})();
