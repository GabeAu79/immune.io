// Pop-ups: main menu, briefing cards, encyclopedia, report card.
// The game is paused while any of these is open.
(function () {
  'use strict';
  var CTD = (globalThis.CTD = globalThis.CTD || {});
  var Modals = (CTD.Modals = {});
  var T = CTD.TEXT;

  function $(id) { return document.getElementById(id); }

  Modals.isOpen = function () {
    return !$('modal').classList.contains('hidden');
  };

  function open(html, cls) {
    var card = $('modal-card');
    card.className = cls || '';
    card.innerHTML = html;
    $('modal').classList.remove('hidden');
    return card;
  }

  Modals.close = function () {
    $('modal').classList.add('hidden');
    $('modal-card').innerHTML = '';
  };

  function drawArt(card) {
    Array.prototype.forEach.call(card.querySelectorAll('canvas[data-art]'), function (c) {
      CTD.Draw.icon(c, c.getAttribute('data-art').split(','), +c.getAttribute('data-size'));
    });
  }

  function artTag(art, size) {
    return '<canvas data-art="' + art.join(',') + '" data-size="' + size + '"></canvas>';
  }

  // ---------------------------------------------------------------- menu

  Modals.menu = function () {
    var App = CTD.App;
    var running = App.started && App.g && !App.g.over;
    // every cell and every invader, drifting past in a loop. The strip holds the
    // line-up twice, so sliding it left by half its width loops without a jump.
    var lineup = CTD.TOWER_ORDER.map(function (t) { return ['tower', t]; }).concat(
      ['common', 'cloaked', 'stealth', 'hiv', 'cell_common', 'staph', 'ecoli', 'strep', 'tb', 'plague', 'worm', 'chunk'].map(function (e) { return ['enemy', e]; }));
    var once = lineup.map(function (a) { return artTag(a, 54); }).join('');
    var cast = '<div class="strip">' + once + '<span class="again" aria-hidden="true">' + once + '</span></div>';
    var card = open(
      '<h1>' + T.title + '</h1>' +
      '<div class="cast">' + cast + '</div>' +
      '<p class="tagline">' + T.tagline + '</p>' +
      '<div class="mode">' +
      '<div><button class="btn" data-act="class">Class Mode</button><small>' + CTD.RULES.classWaves + ' waves, about 50 minutes: viruses, then bacteria, a parasite, an injury and a tumor. Introduces one idea at a time. Start here.</small></div>' +
      '<div><button class="btn" data-act="freeplay">Freeplay</button><small>Endless random waves with every cell unlocked. For when you have finished Class Mode.</small></div>' +
      '</div>' +
      '<div class="btn-row">' +
      (running ? '<button class="btn plain" data-act="resume">Back to game</button>' : '') +
      '<button class="btn plain" data-act="book">Encyclopedia</button>' +
      '</div>' +
      // developer mode: opened by clicking the neutrophil above
      '<div class="devgate hidden"><input type="password" autocomplete="off" placeholder="Password" maxlength="32">' +
      '<button class="btn plain" data-act="dev">Enter</button><div class="msg"></div></div>', 'menu');
    Array.prototype.forEach.call(card.querySelectorAll('.cast canvas'), function (c) {
      c.style.background = 'none';
      c.style.border = 'none';
    });
    drawArt(card);
    var gate = card.querySelector('.devgate'), field = gate.querySelector('input'), msg = gate.querySelector('.msg');
    function tryPassword() {
      if (App.unlockDev(field.value)) {
        field.classList.add('hidden');
        gate.querySelector('button').classList.add('hidden');
        msg.textContent = T.ui.devOn;
        CTD.Sound.play('learn');
      } else {
        msg.textContent = T.ui.devWrong;
        field.value = '';
        gate.classList.remove('shake');
        void gate.offsetWidth; // restart the shake
        gate.classList.add('shake');
        CTD.Sound.play('nope');
      }
    }
    field.onkeydown = function (ev) { if (ev.key === 'Enter') tryPassword(); };
    card.onclick = function (ev) {
      var act = ev.target.getAttribute && ev.target.getAttribute('data-act');
      if (ev.target.getAttribute && ev.target.getAttribute('data-art') === 'tower,neutrophil') {
        CTD.Sound.unlock();
        gate.classList.remove('hidden');
        if (App.ui.dev) {
          // already on: clicking again turns it off
          App.setDev(false);
          field.classList.add('hidden');
          gate.querySelector('button').classList.add('hidden');
          msg.textContent = T.ui.devOff;
        } else {
          field.classList.remove('hidden');
          gate.querySelector('button').classList.remove('hidden');
          msg.textContent = '';
          field.focus();
        }
        return;
      }
      if (!act) return;
      CTD.Sound.unlock();
      if (act === 'dev') tryPassword();
      else if (act === 'resume') Modals.close();
      else if (act === 'book') Modals.book(null, Modals.menu);
      else { Modals.close(); App.newGame(act); }
    };
  };

  // ---------------------------------------------------------------- briefing cards

  Modals.briefing = function (cards, done) {
    var i = 0;
    function show() {
      var c = cards[i];
      var last = i === cards.length - 1;
      var card = open(
        '<div class="row">' + artTag(c.art, 130) +
        '<div><h2>' + c.title + '</h2><p>' + c.body + '</p></div></div>' +
        '<div class="btn-row"><button class="btn" data-act="next">' + (last ? 'Got it!' : 'Next') + '</button></div>' +
        (cards.length > 1 ? '<div class="count">' + (i + 1) + ' of ' + cards.length + '</div>' : ''), 'card');
      drawArt(card);
      card.onclick = function (ev) {
        if (ev.target.getAttribute('data-act') !== 'next') return;
        CTD.Sound.unlock();
        if (last) { Modals.close(); if (done) done(); } else { i++; show(); }
      };
    }
    show();
  };

  // ---------------------------------------------------------------- encyclopedia

  Modals.book = function (title, onClose) {
    var entries = T.encyclopedia;
    var current = 0;
    if (title) entries.forEach(function (e, i) { if (e.title === title) current = i; });

    // a secret entry is only listed once that invader has been met (on this device)
    function listed(e) {
      if (!e.secret) return true;
      var App = CTD.App;
      if (App && ((App.g && App.g.seen[e.secret]) || App.ui.dev)) return true;
      try { return !!localStorage.getItem('ctd.seen.' + e.secret); } catch (err) { return false; }
    }
    var list = T.encyclopediaGroups.map(function (grp) {
      return '<h4>' + grp + '</h4>' + entries.map(function (e, i) {
        return e.group === grp && listed(e) ? '<button data-i="' + i + '">' + e.title + '</button>' : '';
      }).join('');
    }).join('');

    var card = open(
      '<div class="top"><h2>Encyclopedia</h2><button class="btn" data-act="close">Close</button></div>' +
      '<div class="cols"><div class="list">' + list + '</div><div class="entry"></div></div>', 'book');

    function show(i) {
      current = i;
      var e = entries[i];
      card.querySelector('.entry').innerHTML =
        '<div class="hero">' + artTag(e.art, 96) + '<h2>' + e.title + '</h2></div>' +
        '<h4>In the game</h4><div>' + e.game + '</div>' +
        '<h4>In real life</h4><div>' + e.real + '</div>' +
        '<div class="versus"><h4>Game vs. real life</h4><div>' + e.versus + '</div></div>';
      card.querySelector('.entry').scrollTop = 0;
      drawArt(card);
      Array.prototype.forEach.call(card.querySelectorAll('.list button'), function (b) {
        b.classList.toggle('on', +b.getAttribute('data-i') === i);
      });
    }
    show(current);

    card.onclick = function (ev) {
      var t = ev.target;
      if (t.getAttribute('data-act') === 'close') {
        Modals.close();
        if (onClose) onClose();
      } else if (t.getAttribute('data-i') !== null && t.tagName === 'BUTTON') {
        show(+t.getAttribute('data-i'));
      }
    };
  };

  // ---------------------------------------------------------------- report card

  Modals.report = function (g, won) {
    var R = T.report, s = g.stats;
    var rank = '';
    if (won) {
      for (var i = 0; i < R.ranks.length; i++) {
        if (g.health >= R.ranks[i][0]) { rank = R.ranks[i][1]; break; }
      }
    }
    function row(label, value) { return '<tr><td>' + label + '</td><td>' + value + '</td></tr>'; }
    function dots(list) {
      return list.length ? list.map(function (a) {
        return '<span class="dot" title="' + CTD.ANTIGENS[a].name + '" style="background:' + CTD.ANTIGENS[a].color + '"></span>';
      }).join(' ') : 'none';
    }
    var kills = CTD.TOWER_ORDER.filter(function (t) { return s.kills[t]; }).map(function (t) {
      return row(T.towers[t].name, s.kills[t]);
    }).join('') || row('No kills yet', '0');
    var leaked = CTD.ANTIGEN_ORDER.filter(function (a) { return s.leakBy[a]; });
    var leakText = leaked.length ? leaked.map(function (a) { return CTD.ANTIGENS[a].name + ' ' + s.leakBy[a]; }).join(', ') : 'none';

    var card = open(
      '<h2>' + (won ? R.titleWin : R.titleLose) + '</h2>' +
      (won ? '<div class="rank">' + rank + '</div>' : '<p style="text-align:center">' + R.loseBody + '</p>') +
      '<div class="two"><div><table>' +
      row('Waves survived', won ? g.wave : g.wave - 1) +
      row('Body Health left', Math.round(g.health)) +
      row('Infected cells killed cleanly', s.cleanKills) +
      row('Infected cells that burst', s.bursts) +
      row('Helper T-cells lost to HIV', s.helpersLost) +
      (g.wave >= CTD.RULES.bacteriaWave || s.abxDoses || s.cellsLost ?
        row('Cells lost to bacteria', s.cellsLost - (s.cellsLostTam || 0)) + row('Antibiotic doses used', s.abxDoses) : '') +
      (g.wave >= CTD.RULES.parasiteWave || s.strikes || s.mastBursts ?
        row('Mast cells used / eosinophil flurries', (s.mastBursts || 0) + ' / ' + (s.strikes || 0)) : '') +
      (s.cuts ? row('Cuts sealed / platelet plugs used', (s.cutsSealed || 0) + ' of ' + s.cuts + ' / ' + (s.platelets || 0)) : '') +
      (s.wallInfected ? row('Wall cells infected / burst by themselves', s.wallInfected + ' / ' + (s.wallLysed || 0)) : '') +
      (s.toxoCaught || s.toxoCysts ? row('Toxoplasma caught / asleep in the wall', (s.toxoCaught || 0) + ' / ' + (s.toxoCysts || 0)) : '') +
      (s.tumors ? row('Tumors destroyed / highest stage reached', (s.tumorsCured || 0) + ' of ' + s.tumors + ' / stage ' + (s.tumorStage || 1)) +
        row('Pieces of tumor that spread / chemotherapy doses', (s.mets || 0) + ' / ' + (s.chemo || 0)) +
        row('Cells lost to turned macrophages', s.cellsLostTam || 0) +
        row('CAR-T cells made', s.cars || 0) : '') +
      row('Antigens learned', dots(CTD.ANTIGEN_ORDER.filter(function (a) { return s.learned[a]; }))) +
      row('Got through', leakText) +
      '</table></div><div><table>' + '<tr><td colspan="2"><b>Stopped by</b></td></tr>' + kills + '</table></div></div>' +
      '<b>What your immune system just did:</b><ul>' + R.recap.map(function (r) { return '<li>' + r + '</li>'; }).join('') + '</ul>' +
      '<div class="btn-row">' +
      (won ? '<button class="btn" data-act="keep">Keep going (Freeplay)</button>' : '<button class="btn" data-act="retry">Try again</button>') +
      '<button class="btn plain" data-act="menu">Main menu</button></div>', 'report');

    card.onclick = function (ev) {
      var act = ev.target.getAttribute && ev.target.getAttribute('data-act');
      if (act === 'keep') Modals.close();
      else if (act === 'retry') { Modals.close(); CTD.App.newGame(g.mode); }
      else if (act === 'menu') Modals.menu();
    };
  };
})();
