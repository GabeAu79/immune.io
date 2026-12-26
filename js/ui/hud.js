// Top bar, shop, clinic, info box and the selected-cell panel.
(function () {
  'use strict';
  var CTD = (globalThis.CTD = globalThis.CTD || {});
  var Hud = (CTD.Hud = {});
  var T = CTD.TEXT, R = CTD.RULES;

  function $(id) { return document.getElementById(id); }

  var shopBtns = {}; // tower type -> button
  var clinicBtns = {}; // item -> button
  var clinicPage = 0, clinicNext = null, clinicBack = null, cutWas = false; // the clinic is one row: an arrow pages to the rest of it
  var carBtn = null; // the shop button for CAR-Ts that are out of the lab
  var lab = null, labOpen = false, labSig = ''; // the test tubes at the top right of the tissue
  var info = { mode: 'wave', key: null, sig: '' };
  var selectSig = '';
  var selectTimer = 0;
  var last = {};

  function setText(id, value) {
    if (last[id] !== value) { last[id] = value; $(id).textContent = value; }
  }

  // ---------------------------------------------------------------- build

  Hud.init = function () {
    var App = CTD.App;

    CTD.TOWER_ORDER.forEach(function (type) {
      var def = CTD.TOWERS[type];
      var b = document.createElement('button');
      b.className = 'shop-btn';
      b.innerHTML = '<canvas></canvas><span><span class="name">' + T.towers[type].name.replace('T-Cell', '<span class="nb">T-Cell</span>') + '</span><span class="cost"></span></span>';
      CTD.Draw.icon(b.querySelector('canvas'), ['tower', type], 36);
      b.addEventListener('click', function () {
        CTD.Sound.unlock();
        if (!CTD.Game.unlocked(App.g, type)) { CTD.Sound.play('nope'); return; }
        App.setPlacing(App.ui.placing === type ? null : type);
      });
      b.addEventListener('pointerenter', function () { if (!App.ui.placing && info.mode !== 'vaccine') setInfo('tower', type); });
      b.addEventListener('pointerleave', function () { if (info.mode === 'tower' && !App.ui.placing) setInfo('wave'); });
      $(def.arm === 'innate' ? 'shop-innate' : 'shop-adaptive').appendChild(b);
      shopBtns[type] = b;
    });

    [['vaccine', 'vaccine'], ['serum', 'serum'], ['art', 'art'], ['abx', 'abx']].forEach(function (pair) {
      var item = pair[0];
      var b = document.createElement('button');
      b.className = 'shop-btn clinic-btn';
      // &shy; lets the long word break where the button is narrow
      b.innerHTML = '<canvas></canvas><span class="name">' + (item === 'art' ? 'HIV Medicine' : item === 'abx' ? 'Anti&shy;biotics' : T.items[item].name) + '</span><span class="cost"></span>';
      CTD.Draw.icon(b.querySelector('canvas'), [pair[1]], 26);
      b.addEventListener('click', function () {
        CTD.Sound.unlock();
        var g = App.g, ok = false;
        if (item === 'vaccine') {
          if (!g.inWave && CTD.Game.unlocked(g, 'helperT')) { App.setPlacing(null); setInfo(info.mode === 'vaccine' ? 'wave' : 'vaccine'); return; }
        } else if (item === 'serum') {
          ok = CTD.Game.useSerum(g);
          if (ok) CTD.Draw.banner('Antibody serum!', '#ffe08a');
        } else if (item === 'abx') {
          ok = CTD.Game.useAbx(g); // the banner comes from the game event
        } else {
          ok = CTD.Game.useArt(g);
          if (ok) CTD.Draw.banner('HIV medicine working', '#ff9fc0');
        }
        CTD.Sound.play(ok ? 'buy' : 'nope');
      });
      b.addEventListener('pointerenter', function () { if (!App.ui.placing && info.mode !== 'vaccine') setInfo('item', item); });
      b.addEventListener('pointerleave', function () { if (info.mode === 'item') setInfo('wave'); });
      $('clinic').appendChild(b);
      clinicBtns[item] = b;
    });

    // Platelets: only while a cut is open, when they take the place of the vaccine
    // button (vaccines are for between waves).
    var pb = document.createElement('button');
    pb.className = 'shop-btn clinic-btn platelet hidden';
    pb.innerHTML = '<canvas></canvas><span class="name">' + T.items.platelet.name + '</span><span class="cost"></span>';
    CTD.Draw.icon(pb.querySelector('canvas'), ['platelet'], 26);
    pb.addEventListener('click', function () {
      CTD.Sound.unlock();
      if (!CTD.Injury.anyOpen(App.g)) { CTD.Sound.play('nope'); return; }
      App.setPlacing(App.ui.placing === 'platelet' ? null : 'platelet');
    });
    pb.addEventListener('pointerenter', function () { if (!App.ui.placing && info.mode !== 'vaccine') setInfo('item', 'platelet'); });
    pb.addEventListener('pointerleave', function () { if (info.mode === 'item' && !App.ui.placing) setInfo('wave'); });
    $('clinic').insertBefore(pb, clinicBtns.vaccine);
    clinicBtns.platelet = pb;

    // Cancer: chemotherapy is on the clinic's second page. The clinic stays one row:
    // once there is a second page, a slim arrow at the end of the row turns to it.
    var cb = document.createElement('button');
    cb.className = 'shop-btn clinic-btn chemo hidden';
    cb.innerHTML = '<canvas></canvas><span class="name">Chemo&shy;therapy</span><span class="cost"></span>';
    CTD.Draw.icon(cb.querySelector('canvas'), ['chemo'], 26);
    cb.addEventListener('click', function () {
      CTD.Sound.unlock();
      CTD.Sound.play(CTD.Tumor.chemo(App.g) ? 'buy' : 'nope'); // the banner comes from the game event
    });
    cb.addEventListener('pointerenter', function () { if (!App.ui.placing && info.mode !== 'vaccine') setInfo('item', 'chemo'); });
    cb.addEventListener('pointerleave', function () { if (info.mode === 'item') setInfo('wave'); });
    $('clinic').appendChild(cb);
    clinicBtns.chemo = cb;
    function arrow(dir) {
      var ab = document.createElement('button');
      ab.className = 'clinic-arrow hidden ' + (dir > 0 ? 'next' : 'back');
      ab.title = dir > 0 ? T.ui.clinicMore : T.ui.clinicBack;
      ab.innerHTML = '<span>' + (dir > 0 ? '&#9654;' : '&#9664;') + '</span>';
      ab.addEventListener('click', function () {
        CTD.Sound.unlock();
        CTD.Sound.play('place');
        clinicPage = dir > 0 ? 1 : 0;
        if (info.mode === 'vaccine' || info.mode === 'item') setInfo('wave');
      });
      return ab;
    }
    clinicNext = arrow(1);
    clinicBack = arrow(-1);
    $('clinic').appendChild(clinicNext);
    $('clinic').insertBefore(clinicBack, $('clinic').firstChild);

    // CAR-Ts that are out of the lab: a shop button beside the killer T-cell, with how
    // many there are to place.
    carBtn = document.createElement('button');
    carBtn.className = 'shop-btn car-btn hidden';
    carBtn.innerHTML = '<canvas></canvas><span><span class="name"><span class="nb">' + T.ui.carShop + '</span></span><span class="cost"></span></span>';
    CTD.Draw.icon(carBtn.querySelector('canvas'), ['tower', 'cart'], 36);
    carBtn.addEventListener('click', function () {
      CTD.Sound.unlock();
      var ready = CTD.Tumor.ready(App.g);
      if (!ready.length) { CTD.Sound.play('nope'); return; }
      App.setPlacing(App.ui.placing === 'cart' ? null : 'cart', ready[0]);
    });
    carBtn.addEventListener('pointerenter', function () { if (!App.ui.placing && info.mode !== 'vaccine') setInfo('item', 'cart'); });
    carBtn.addEventListener('pointerleave', function () { if (info.mode === 'item' && !App.ui.placing) setInfo('wave'); });
    $('shop-adaptive').appendChild(carBtn);

    // The lab: a test tube at the top right of the tissue. Click it to see the
    // killer T-cells that are being re-engineered.
    lab = document.createElement('div');
    lab.id = 'lab';
    lab.className = 'hidden';
    lab.innerHTML = '<div id="lab-body" class="hidden"><div class="lab-title">' + T.ui.labTitle + '</div><canvas></canvas><div class="lab-note"></div></div>' +
      '<button id="lab-toggle"><canvas></canvas><span class="badge hidden"></span></button>';
    $('field').appendChild(lab);
    lab.querySelector('#lab-toggle').addEventListener('click', function () {
      CTD.Sound.unlock();
      CTD.Sound.play('place');
      Hud.openLab(!labOpen);
    });
    lab.querySelector('#lab-toggle').addEventListener('pointerenter', function () { if (!App.ui.placing && info.mode !== 'vaccine') setInfo('item', 'tube'); });
    lab.querySelector('#lab-toggle').addEventListener('pointerleave', function () { if (info.mode === 'item' && !App.ui.placing) setInfo('wave'); });

    $('btn-start').addEventListener('click', function () { CTD.Sound.unlock(); App.startWave(); });
    $('btn-speed').addEventListener('click', function () {
      App.ui.speed = App.ui.speed === 1 ? 2 : App.ui.speed === 2 ? 3 : 1;
    });
    $('btn-pause').addEventListener('click', function () { App.ui.paused = !App.ui.paused; });
    $('btn-sound').addEventListener('click', function () {
      CTD.Sound.on = !CTD.Sound.on;
      CTD.Sound.unlock();
    });
    $('btn-book').addEventListener('click', function () { CTD.Modals.book(); });
    $('btn-menu').addEventListener('click', function () { CTD.Modals.menu(); });

    // vaccine picker lives in the info box
    $('info').addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('button[data-vac]') : null;
      if (!b || b.disabled) return;
      var a = b.getAttribute('data-vac');
      if (CTD.Game.buyVaccine(App.g, a)) {
        CTD.Sound.play('learn');
        CTD.Draw.banner('Vaccinated against ' + CTD.ANTIGENS[a].name + '!', CTD.ANTIGENS[a].color);
        setInfo('wave');
      } else {
        CTD.Sound.play('nope');
      }
    });

    // selected-cell panel: act on pointerdown so frequent redraws cannot swallow a click
    $('select').addEventListener('pointerdown', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-act]') : null;
      if (!b) return;
      var act = b.getAttribute('data-act'), t = App.ui.selected, g = App.g;
      if (act === 'close') App.select(null);
      else if (!t || t.dead) return;
      else if (act === 'sell') { CTD.Game.sell(g, t); CTD.Sound.play('buy'); App.select(null); }
      else if (act === 'up') {
        var ok = CTD.Game.upgrade(g, t, +b.getAttribute('data-i'));
        CTD.Sound.play(ok ? 'buy' : 'nope');
        selectSig = '';
      } else if (act === 'book') {
        CTD.Modals.book(T.towers[t.type].name);
      } else if (act === 'car') { // a killer T-cell: off to the lab
        var made = CTD.Tumor.makeCar(g, t);
        CTD.Sound.play(made ? 'buy' : 'nope');
        if (made) App.select(null);
      } else if (act === 'restart') { // an exhausted CAR-T
        CTD.Sound.play(CTD.Tumor.restart(g, t) ? 'buy' : 'nope');
        selectSig = '';
      }
    });
  };

  // ---------------------------------------------------------------- developer tools

  var dev = { count: 1, hp: 1, built: false };
  var DEV_COUNTS = [1, 5, 20], DEV_HP = [1, 2, 4, 8];

  function buildDev() {
    var body = $('dev-body'), App = CTD.App;
    var spawns = document.createElement('div'), tools = document.createElement('div');
    spawns.className = tools.className = 'row';
    body.appendChild(spawns);
    body.appendChild(tools);
    dev.built = true;
    Object.keys(CTD.ENEMIES).forEach(function (type) {
      var b = document.createElement('button');
      b.className = 'spawn';
      b.title = 'Spawn: ' + CTD.ENEMIES[type].name;
      b.innerHTML = '<canvas></canvas>';
      CTD.Draw.icon(b.firstChild, ['enemy', type], 24);
      b.addEventListener('click', function () {
        CTD.Sound.unlock();
        CTD.Game.devSpawn(App.g, type, dev.count, dev.hp);
      });
      spawns.appendChild(b);
    });
    function cycle(label, list, key) {
      var b = document.createElement('button');
      function show() { b.textContent = label + dev[key]; }
      b.addEventListener('click', function () { dev[key] = list[(list.indexOf(dev[key]) + 1) % list.length]; show(); });
      show();
      tools.appendChild(b);
    }
    cycle('Spawn x', DEV_COUNTS, 'count');
    cycle('Enemy HP x', DEV_HP, 'hp');
    var hurt = document.createElement('button');
    hurt.textContent = 'Injury';
    hurt.title = 'Open a cut now';
    hurt.addEventListener('click', function () { CTD.Sound.unlock(); CTD.Game.devInjury(App.g); });
    tools.appendChild(hurt);
    var hurt2 = document.createElement('button');
    hurt2.textContent = 'Injury x2';
    hurt2.title = 'Open two cuts now (a double injury)';
    hurt2.addEventListener('click', function () { CTD.Sound.unlock(); CTD.Game.devInjury(App.g, 2); });
    tools.appendChild(hurt2);
    [['Cancer', 'A wall cell turns cancerous now (the cutscene plays the first time)', function (g) { CTD.Tumor.start(g); }],
      ['Tumor +3', 'The tumor divides three times', function (g) { for (var n = 0; n < 3; n++) CTD.Tumor.grow(g); }],
      ['CAR-T', 'A finished CAR-T in a test tube', function (g) { if (g.lab.length < R.carTubes) g.lab.push({ id: g.nextId++, levels: [0, 0, 0, 0], spent: 0, rounds: 0, kills: 0 }); }]
    ].forEach(function (d) {
      var b = document.createElement('button');
      b.textContent = d[0];
      b.title = d[1];
      b.addEventListener('click', function () { CTD.Sound.unlock(); d[2](App.g); });
      tools.appendChild(b);
    });
    var hold = document.createElement('button');
    hold.id = 'dev-hold';
    hold.textContent = 'In wave: off';
    hold.title = 'Act as if a wave were in progress, without starting one: cells hunt, the tumor divides, in-wave treatments work. Nothing spawns and it does not end until this is off. (Turned on during a real wave, it keeps that wave from ending.)';
    hold.addEventListener('click', function () { CTD.Sound.unlock(); CTD.Game.devHold(App.g, !App.g.hold); });
    tools.appendChild(hold);
    var skip = document.createElement('button');
    skip.textContent = 'Skip wave';
    skip.title = 'End the wave in progress, or jump past the next one';
    skip.addEventListener('click', function () { App.skipWave(); });
    tools.appendChild(skip);
    var clear = document.createElement('button');
    clear.textContent = 'Clear enemies';
    clear.addEventListener('click', function () {
      // gone without rewards, bursts or leaks
      App.g.enemies.forEach(function (e) { e.dead = true; });
    });
    tools.appendChild(clear);
    $('dev-toggle').addEventListener('click', function () { body.classList.toggle('closed'); });
  }

  Hud.setDev = function (on) {
    if (on && !dev.built) buildDev();
    $('dev').classList.toggle('hidden', !on);
  };

  // ---------------------------------------------------------------- info box

  function setInfo(mode, key) {
    info.mode = mode;
    info.key = key || null;
    info.sig = '';
  }
  Hud.setInfo = setInfo;

  function previewHtml(spec) {
    var sum = CTD.Waves.summary(spec);
    return '<div class="preview">' + Object.keys(sum).map(function (type) {
      return '<span title="' + CTD.ENEMIES[type].name + '"><canvas data-type="' + type + '"></canvas>' + (spec.injury ? '?' : 'x' + sum[type]) + '</span>';
    }).join('') + '</div>' + (spec.injury ? '<div class="hint"><b>' + (spec.injury === 2 ? T.ui.injuryPreviewTwo : T.ui.injuryPreview) + '</b></div>' : '');
  }

  // Antibiotic resistance of each species that has any.
  function resistSig(g) {
    return CTD.BACTERIA_ORDER.map(function (a) { return Math.round(CTD.Game.resistance(g, a) * 100); }).join(',');
  }

  function resistHtml(g, always) {
    var parts = CTD.BACTERIA_ORDER.filter(function (a) { return CTD.Game.resistance(g, a) > 0.005; }).map(function (a) {
      return '<span class="nb">' + dotsHtml([a]) + ' ' + CTD.ANTIGENS[a].name + ' ' + Math.round(CTD.Game.resistance(g, a) * 100) + '%</span>';
    });
    if (!parts.length && !always) return '';
    return '<div class="resist"><b>' + T.ui.resistance + ':</b> ' + (parts.length ? parts.join(' ') : 'none yet') + '</div>';
  }

  function renderInfo(g, ui) {
    var el = $('info'), html, sig;
    if (info.mode === 'tower') {
      var type = info.key, def = CTD.TOWERS[type], tx = T.towers[type];
      sig = 'tower' + type + CTD.Game.unlocked(g, type) + !!ui.placing + ui.touch;
      if (sig === info.sig) return;
      html = '<div class="title">' + tx.name + '<span class="tag ' + def.arm + '">' + T.arm[def.arm] + '</span></div>' +
        '<div>' + tx.desc + '</div>' +
        (CTD.Game.unlocked(g, type) ? '' : '<div class="hint"><b>' + T.ui.unlocks + CTD.Game.unlockWave(type) + '.</b></div>') +
        (ui.placing ? '<div class="hint">' + (ui.touch ? T.ui.hintPlaceTouch : T.ui.hintPlace) + '</div>' : '');
    } else if (info.mode === 'item') {
      sig = 'item' + info.key + (info.key === 'abx' ? resistSig(g) : '') + (ui.placing === 'cart') + ui.touch;
      if (sig === info.sig) return;
      html = '<div class="title">' + T.items[info.key].name + '</div>' +
        (ui.placing === 'cart' ? '<div class="hint"><b>' + (ui.touch ? T.ui.hintCarTouch : T.ui.hintCar) + '</b></div>' : '<div>' + T.items[info.key].desc + '</div>') +
        (info.key === 'abx' ? resistHtml(g, true) : '');
    } else if (info.mode === 'vaccine') {
      sig = 'vac' + g.atp + g.wave + JSON.stringify(g.vaccine) + CTD.Game.abxUnlocked(g) + CTD.Game.parasitesUnlocked(g);
      if (sig === info.sig) return;
      // bacteria and parasites are not listed until they have arrived
      var known = CTD.ANTIGEN_ORDER.filter(function (a) {
        // (a tumor's clones: one line for all of them, once a tumor has been seen)
        if (CTD.ANTIGENS[a].tumor) return a === 'tumor' && !!g.seen.tumorCell;
        return CTD.ANTIGENS[a].bacteria ? CTD.Game.abxUnlocked(g) : CTD.ANTIGENS[a].parasite ? CTD.Game.parasitesUnlocked(g) : true;
      });
      html = '<div class="title">Vaccinate against... <span class="tag adaptive">' + R.vaccineCost + ' ATP</span></div><div class="picks">' +
        known.filter(function (a) { return !CTD.ANTIGENS[a].noVaccine; }).map(function (a) {
          var A = CTD.ANTIGENS[a];
          var note = CTD.Game.vaccineActive(g, a) ? 'protected through wave ' + g.vaccine[a] : '';
          return '<button class="pick" data-vac="' + a + '"' + (CTD.Game.canVaccinate(g, a) ? '' : ' disabled') + '>' +
            '<span class="dot" style="background:' + A.color + '"></span><span>' + (T.items.vaccineName[a] || A.name) + (note ? '<br><small>' + note + '</small>' : '') + '</span></button>';
        }).join('') + '</div>' +
        // the ones nobody can be vaccinated against, and why
        '<div class="hint novac"><b>' + T.items.noVaccineLabel + '</b> ' + known.filter(function (a) { return CTD.ANTIGENS[a].noVaccine; }).map(function (a) {
          return '<span class="nb">' + dotsHtml(a === 'tumor' ? CTD.Tumor.CLONES : [a]) + ' ' + (a === 'tumor' ? T.ui.tumorAntigens : CTD.ANTIGENS[a].name) + '</span>' + (T.items.noVaccine[a] ? ' (' + T.items.noVaccine[a] + ')' : '');
        }).join(', ') + '.</div>';
    } else {
      var real = g.inWave && !g.sham; // (developer mode can be "in a wave" with no wave: it shows the next one)
      var spec = real ? CTD.Waves.get(g.mode, g.wave, g.seed) : CTD.Game.nextWaveSpec(g);
      var tumor = tumorHtml(g);
      sig = 'wave' + g.wave + real + ui.touch + resistSig(g) + tumor;
      if (sig !== info.sig) {
        html = '<div class="title">' + (real ? 'Wave ' + g.wave + ' <span id="left"></span>' : T.ui.nextWave + ': ' + (g.wave + 1)) + '</div>' +
          tumor + previewHtml(spec) + resistHtml(g) + (spec.injury || tumor ? '' : '<div class="hint">' + (ui.touch ? T.ui.hintIdleTouch : T.ui.hintIdle) + '</div>');
      }
    }
    if (html !== undefined) {
      el.innerHTML = html;
      info.sig = sig;
      Array.prototype.forEach.call(el.querySelectorAll('canvas[data-type]'), function (c) {
        CTD.Draw.icon(c, ['enemy', c.getAttribute('data-type')], 24);
      });
    }
    if (info.mode === 'wave' && g.inWave) {
      var left = $('left');
      // every stretch of every cut that is not yet healed
      var segs = [], unsealed = 0;
      g.cuts.forEach(function (c) {
        if (c.state === 'healed') return;
        segs = segs.concat(c.segs);
        if (c.state !== 'sealed') unsealed++;
      });
      if (left) {
        left.textContent = !segs.length ? '(' + (g.queue.length + g.enemies.length) + ' left)' :
          !unsealed ? T.ui.cutClosing.replace('{n}', g.enemies.length) :
          T.ui.cutLeft.replace('{n}', segs.filter(function (s) { return s.plug > 0; }).length).replace('{m}', segs.length);
      }
    }
  }

  // The tumor, in a line or two: its stage and size, which of its antigens have been
  // found (a presenter holds it, or a helper T-cell has been activated by it), and
  // what has spread.
  function tumorHtml(g) {
    var tm = g.tumor, html = '';
    if (tm) {
      var clones = CTD.Tumor.CLONES.filter(function (a) { return tm.cells.some(function (c) { return c.antigen === a; }); });
      html += '<div class="resist tumor"><b>' + T.ui.tumorInfo.replace('{s}', tm.stage).replace('{n}', tm.cells.length) + '</b> ' + T.ui.tumorClones +
        clones.map(function (a) {
          var found = !!g.stats.learned[a] || g.towers.some(function (t) { return CTD.Adaptive.isPresenter(t) && CTD.Adaptive.presents(t, a); });
          return '<span class="dot' + (found ? '' : ' unknown') + '" title="' + CTD.ANTIGENS[a].name + (found ? '' : ': not found yet') + '" style="background:' + (found ? CTD.ANTIGENS[a].color : '#b9aaa0') + '"></span>';
        }).join('') + '</div>';
    }
    if (g.mets > 0) html += '<div class="resist tumor"><b>' + T.ui.metsInfo.replace('{n}', g.mets).replace('{d}', g.mets * R.metDot) + '</b></div>';
    return html;
  }

  // ---------------------------------------------------------------- selected cell

  function dotsHtml(list) {
    return list.map(function (a) {
      return '<span class="dot" title="' + CTD.ANTIGENS[a].name + '" style="background:' + CTD.ANTIGENS[a].color + '"></span>';
    }).join('');
  }

  function renderSelect(g, ui, dt) {
    var el = $('select'), t = ui.selected;
    if (!t || t.dead) {
      if (!el.classList.contains('hidden')) { el.classList.add('hidden'); el.innerHTML = ''; selectSig = ''; }
      return;
    }
    selectTimer -= dt;
    var sig = t.id + ':' + t.levels.join(',');
    var rebuild = sig !== selectSig;
    if (!rebuild && selectTimer > 0) return;
    selectTimer = 0.2;
    var tx = T.towers[t.type];

    if (rebuild) {
      selectSig = sig;
      el.classList.remove('hidden');
      el.innerHTML = '<div class="head"><canvas></canvas><div><div class="title">' + tx.name + '</div>' +
        '<span class="tag ' + t.def.arm + '">' + T.arm[t.def.arm] + '</span></div>' +
        '<button class="close" data-act="close" title="Close">X</button></div>' +
        '<div class="dyn top"></div><div class="dyn ups"></div><div class="dyn foot"></div>';
      CTD.Draw.icon(el.querySelector('canvas'), ['tower', t.type, CTD.Towers.look(t)], 44);
    }

    var html = '';
    if (t.stabbedBy) html += '<div class="status bad">' + T.status.stabbed + '</div>';
    else if (t.tam) html += '<div class="status bad">' + T.status.tam + '</div>';
    else if (t.engulfed) html += '<div class="status bad">' + T.status.engulfed + '</div>';
    else if (t.sup && t.type !== 'cart') html += '<div class="status bad">' + (t.sup.tumor ? T.status.tumorSup : T.status.suppressed) + '</div>';
    else if (t.hurtT >= R.cellRegenDelay - 0.1) html += '<div class="status bad">' + (t.tamHurt ? T.status.tamHurt : T.status.hurt) + '</div>';
    if (t.shield && g.tumor && t.type !== 'cart') html += '<div class="status active">' + T.status.shielded + '</div>';
    if (t.type === 'cart') {
      var left = Math.max(0, 1 - t.tired);
      html += '<div class="status ' + (t.exhausted || (t.blocked && !t.gunAt) ? 'bad' : t.engaged || t.prey || t.gunAt ? 'priming' : 'active') + '">' +
        (t.exhausted ? T.status.carExhausted : t.gunAt && t.blocked && t.gunAt.fixed ? T.status.carSnipe : t.gunAt ? T.status.carGun : t.engaged ? T.status.carEngage : t.prey ? T.status.carHunt : t.blocked ? T.status.carBlocked : t.walking ? T.status.carHome : T.status.carIdle) + '</div>';
      html += '<div class="cd4">' + T.status.carStamina + ' <span class="bar"><span style="width:' + left * 100 + '%;background:' +
        (left > 0.5 ? '#7be36a' : left > 0.25 ? '#f0b429' : '#e2574c') + '"></span></span>' + Math.ceil(left * t.s.stamina) + ' s</div>';
      if (t.exhausted) {
        html += '<button class="up-btn restart' + (g.atp < R.carRestart ? ' poor' : '') + '" data-act="restart"><span class="n">' + T.ui.carRestartBtn + '</span>' +
          '<span class="c">' + R.carRestart + ' ATP</span></button>';
      }
    }
    if (t.hp < t.maxHp) {
      html += '<div class="cd4">' + T.ui.health + ' <span class="bar"><span style="width:' + Math.max(0, (t.hp / t.maxHp) * 100) + '%;background:' +
        (t.hp > t.maxHp * 0.5 ? '#6cc04a' : t.hp > t.maxHp * 0.25 ? '#f0b429' : '#e2574c') + '"></span></span>' + Math.max(0, Math.ceil(t.hp)) + '</div>';
    }
    if (t.healing) html += '<div class="status active">' + T.status.healing + '</div>';
    if (t.hot > 0) html += '<div class="status active">' + T.status.inflamed.replace('{n}', Math.round(t.hot * 100)) + '</div>';
    if (t.type === 'eosinophil') {
      if (t.job) html += '<div class="status priming">' + (t.job.go ? T.status.eosFlurry : T.status.eosArm + ' ' + Math.round(Math.min(1, t.job.t / t.s.armTime) * 100) + '%') + '</div>';
      html += '<div class="dots">' + T.status.eosGranules + '<b>' + t.granules + ' / ' + Math.round(t.s.stock) + '</b>' + (t.s.heal ? '' : ' &nbsp; ' + T.status.eosNoHeal) + '</div>';
    }
    if (t.plasmaBoost > 0) html += '<div class="status active">' + T.status.plasmaBoost + ' +' + Math.round(t.plasmaBoost * 100) + '%</div>';
    var st = CTD.Adaptive.status(g, t);
    if (st) {
      html += '<div class="status ' + st.state + '">' + st.text +
        (st.progressAntigen ? ' ' + Math.round(st.progress * 100) + '%' : '') + '</div>';
      html += '<div class="dots">Trained against: ' + (st.known.length ? dotsHtml(st.known) : 'nothing yet') + '</div>';
    }
    if (t.type === 'helperT') {
      html += '<div class="cd4">CD4 <span class="bar"><span style="width:' + Math.max(0, (t.cd4 / t.s.cd4) * 100) + '%;' +
        (t.drainT > 0 ? 'background:#ff5d8f' : '') + '"></span></span>' + Math.max(0, Math.ceil(t.cd4)) + '</div>';
    }
    if (CTD.Adaptive.isPresenter(t)) {
      var parts = CTD.ANTIGEN_ORDER.filter(function (a) { return t.samples[a] > 0; }).map(function (a) {
        var pct = Math.min(100, Math.round((t.samples[a] / R.sampleThreshold) * 100));
        return dotsHtml([a]) + (pct >= 100 ? 'ready' : pct + '%');
      });
      html += '<div class="dots">Antigen collected: ' + (parts.length ? parts.join(' &nbsp;') : 'none yet') + '</div>';
    }
    setDyn(el, 'top', html);
    html = '<div class="upgrades">';
    if (t.def.consumable) html += '<div class="status">' + T.ui.singleUse + '</div><div>' + tx.desc + '</div>';
    t.def.upgrades.forEach(function (u, i) {
      var ut = T.upgrades[t.type][u.key];
      if (u.special === 'car') {
        // a killer T-cell: not an upgrade, but the way into the lab
        var open = CTD.Tumor.carUnlocked(g), full = g.lab.length >= R.carTubes;
        html += '<button class="up-btn car' + (!open ? ' soon' : full || g.atp < R.carCost ? ' poor' : '') + '" data-act="car"' + (open && !full ? '' : ' disabled') + '>' +
          '<span class="n">' + ut.name + '</span><span class="c">' + (!open ? T.ui.carLocked + R.cancerWave : full ? T.ui.carLabFull : R.carCost + ' ATP') + '</span>' +
          '<span class="d">' + ut.desc.replace('{n}', R.carRounds) + '</span></button>';
        return;
      }
      if (u.locked) {
        // not in the game yet: shown greyed out
        html += '<button class="up-btn soon" disabled><span class="n">' + ut.name + '</span>' +
          '<span class="c">' + T.ui.soon + '</span><span class="d">' + ut.desc + '</span></button>';
        return;
      }
      var cost = CTD.Towers.upgradeCost(t, i);
      var pips = '';
      for (var k = 0; k < u.costs.length; k++) pips += k < t.levels[i] ? '●' : '○';
      html += '<button class="up-btn' + (cost !== null && g.atp < cost ? ' poor' : '') + '" data-act="up" data-i="' + i + '"' + (cost === null ? ' disabled' : '') + '>' +
        '<span class="n">' + ut.name + ' <span class="pips">' + pips + '</span></span>' +
        '<span class="c">' + (cost === null ? T.ui.maxed : cost + ' ATP') + '</span>' +
        '<span class="d">' + ut.desc + '</span></button>';
    });
    html += '</div>';
    setDyn(el, 'ups', html);
    html = '<button class="more" data-act="book">Learn more</button>' +
      (t.def.stats.damage || t.type === 'killerT' || t.type === 'eosinophil' ? '<span>Stopped: <b>' + t.kills + '</b></span>' : '') +
      '<button class="sell" data-act="sell">' + T.ui.sell + ' +' + CTD.Game.sellValue(t) + '</button>';
    setDyn(el, 'foot', html);
  }

  // Only touch the page when the content really changed, so buttons stay put under the pointer.
  function setDyn(el, part, html) {
    var node = el.querySelector('.dyn.' + part);
    if (node.getAttribute('data-html') === html) return;
    node.setAttribute('data-html', html);
    node.innerHTML = html;
  }

  // ---------------------------------------------------------------- every frame

  Hud.update = function (g, ui, dt) {
    if (!g) return;
    var classMode = g.mode === 'class';
    setText('wave', classMode && g.wave <= R.classWaves ? g.wave + ' / ' + R.classWaves : String(g.wave));
    setText('atp', ui.dev ? '∞' : String(Math.floor(g.atp)));
    setText('health', String(Math.ceil(g.health)));
    var hp = Math.max(0, g.health / R.startHealth) * 100;
    if (last.hp !== hp) {
      last.hp = hp;
      $('health-fill').style.width = hp + '%';
      $('health-fill').style.background = hp > 50 ? '#6cc04a' : hp > 25 ? '#f0b429' : '#e2574c';
    }

    CTD.TOWER_ORDER.forEach(function (type) {
      var b = shopBtns[type], def = CTD.TOWERS[type];
      var unlocked = CTD.Game.unlocked(g, type);
      b.classList.toggle('locked', !unlocked);
      b.classList.toggle('poor', unlocked && g.atp < def.cost);
      b.classList.toggle('selected', ui.placing === type);
      var cost = unlocked ? def.cost + ' ATP' : 'Wave ' + CTD.Game.unlockWave(type);
      var c = b.querySelector('.cost');
      if (c.textContent !== cost) c.textContent = cost;
    });

    function clinic(item, text, usable, cooling) {
      var b = clinicBtns[item], c = b.querySelector('.cost');
      if (c.textContent !== text) {
        c.textContent = text;
        c.classList.toggle('note', !/ ATP$|^\d+s$/.test(text)); // (words, not a price or a countdown: set smaller, to fit on the one line)
      }
      b.classList.toggle('poor', !usable);
      b.classList.toggle('cooling', !!cooling);
    }
    var adaptive = CTD.Game.unlocked(g, 'helperT');
    clinic('vaccine', !adaptive ? 'Wave ' + R.adaptiveUnlockWave : g.inWave ? T.ui.clinicAfter : R.vaccineCost + ' ATP',
      adaptive && !g.inWave && g.atp >= R.vaccineCost, g.inWave || !adaptive);
    clinicBtns.vaccine.classList.toggle('selected', info.mode === 'vaccine');
    // while a cut is open, platelets take the vaccine's place
    var canPlug = CTD.Injury.anyOpen(g), cutOpen = canPlug || !!CTD.Injury.opening(g);
    if (cutOpen) {
      clinic('platelet', R.plateletCost + ' ATP', canPlug && g.atp >= R.plateletCost, !canPlug);
      clinicBtns.platelet.classList.toggle('selected', ui.placing === 'platelet');
    }
    clinic('serum', g.serumCd > 0 ? Math.ceil(g.serumCd) + 's' : !g.inWave ? T.ui.clinicInWave : R.serumCost + ' ATP',
      CTD.Game.canSerum(g), g.serumCd > 0 || !g.inWave);
    var artOk = CTD.Game.artUnlocked(g);
    clinic('art', !artOk ? 'Wave ' + R.artUnlockWave : g.artCd > 0 ? Math.ceil(g.artCd) + 's' : !g.inWave ? T.ui.clinicInWave : R.artCost + ' ATP',
      CTD.Game.canArt(g), !artOk || g.artCd > 0 || !g.inWave);
    var abxOk = CTD.Game.abxUnlocked(g);
    clinic('abx', !abxOk ? 'Wave ' + R.bacteriaWave : g.abxCd > 0 ? Math.ceil(g.abxCd) + 's' : !g.inWave ? T.ui.clinicInWave : R.abxCost + ' ATP',
      CTD.Game.canAbx(g), !abxOk || g.abxCd > 0 || !g.inWave);

    if (info.mode === 'vaccine' && g.inWave) setInfo('wave');

    // cancer: chemotherapy is on the clinic's second page
    var paged = !!(g.seen.tumorCell || g.tumor || g.mets > 0);
    if (!paged) clinicPage = 0;
    if (cutOpen && !cutWas) clinicPage = 0; // a cut has just opened: the platelets are on the first page
    cutWas = cutOpen;
    var second = clinicPage === 1;
    $('clinic').classList.toggle('paged', paged);
    $('clinic').classList.toggle('second', second);
    clinicNext.classList.toggle('hidden', !paged || second);
    clinicBack.classList.toggle('hidden', !second);
    clinicBtns.vaccine.classList.toggle('hidden', cutOpen || second);
    clinicBtns.platelet.classList.toggle('hidden', !cutOpen || second);
    clinicBtns.serum.classList.toggle('hidden', second);
    clinicBtns.art.classList.toggle('hidden', second);
    clinicBtns.abx.classList.toggle('hidden', second);
    clinicBtns.chemo.classList.toggle('hidden', !second);
    if (paged) {
      var chemoOpen = CTD.Tumor.chemoUnlocked(g), chemoUse = chemoOpen && (g.mets > 0 || !!g.tumor);
      clinic('chemo', !chemoOpen ? T.ui.chemoLocked : !chemoUse ? T.ui.chemoNo : g.health <= R.chemoHealth ? T.ui.chemoWeak : R.chemoCost + ' ATP',
        CTD.Tumor.canChemo(g), !chemoUse);
      clinicNext.classList.toggle('alert', CTD.Tumor.canChemo(g)); // (chemotherapy can be bought: look this way)
    }

    // CAR-Ts ready to place, and the lab
    var ready = CTD.Tumor.ready(g), training = CTD.Tumor.training(g);
    carBtn.classList.toggle('hidden', !ready.length);
    $('shop-adaptive').classList.toggle('with-car', ready.length > 0);
    if (ready.length) {
      var count = ready.length + 'x', cc = carBtn.querySelector('.cost');
      if (cc.textContent !== count) cc.textContent = count;
      carBtn.classList.toggle('selected', ui.placing === 'cart');
    }
    var showLab = !!(g.seen.tumorCell || g.lab.length || g.tumor);
    lab.classList.toggle('hidden', !showLab);
    if (showLab) {
      var shown = labOpen && !ui.placing; // (it steps aside while a cell is being placed: it must not cover the spot)
      var sigNow = training.map(function (tube) { return tube.id + ':' + tube.rounds; }).join(',') + '|' + ready.length + '|' + labOpen + shown;
      if (sigNow !== labSig) {
        labSig = sigNow;
        var soon = training.reduce(function (a, tube) { return Math.min(a, tube.rounds); }, Infinity);
        CTD.Draw.icon(lab.querySelector('#lab-toggle canvas'), ['tube', training.length ? 1 - soon / (R.carRounds + 1) : 0, training.length ? 1 : 0], 40);
        var badge = lab.querySelector('.badge');
        badge.classList.toggle('hidden', !training.length);
        badge.textContent = training.length;
        lab.querySelector('#lab-toggle').title = labOpen ? T.ui.labClose : T.ui.labOpen;
        lab.querySelector('#lab-body').classList.toggle('hidden', !shown);
        lab.querySelector('.lab-note').innerHTML = !training.length ? (ready.length ? T.ui.labReady : T.ui.labEmpty) : '';
        lab.querySelector('.lab-note').classList.toggle('hidden', training.length > 0);
      }
      if (shown) CTD.Draw.lab(lab.querySelector('#lab-body canvas'), training, R.carTubes, R.carRounds, CTD.App.time || 0);
    }

    var start = $('btn-start');
    var label = g.over ? 'Game over' : g.inWave && !g.sham ? 'Wave ' + g.wave + ' in progress' : T.ui.startWave + ' ' + (g.wave + 1);
    if (start.textContent !== label) start.textContent = label;
    start.disabled = (g.inWave && !g.sham) || g.over;
    var hold = $('dev-hold');
    if (hold) {
      setText('dev-hold', 'In wave: ' + (g.hold ? 'on' : 'off'));
      hold.classList.toggle('on', !!g.hold);
    }

    setText('btn-speed', (ui.layout === 'land' ? '' : 'Speed ') + ui.speed + 'x');
    setText('btn-pause', ui.paused ? 'Resume' : 'Pause');
    $('btn-pause').classList.toggle('active', ui.paused);
    setText('btn-sound', CTD.Sound.on ? 'Sound on' : 'Sound off');

    renderInfo(g, ui);
    renderSelect(g, ui, dt);
  };

  Hud.reset = function () {
    setInfo('wave');
    selectSig = '';
    labSig = '-';
    clinicPage = 0;
    cutWas = false;
    Hud.openLab(false);
  };

  // Show or hide the lab's test tubes.
  Hud.openLab = function (open) {
    labOpen = !!open;
    labSig = '-';
  };
})();
