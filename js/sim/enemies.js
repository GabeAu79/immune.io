// Viruses, bacteria and infected cells: spawning, movement, damage, death.
(function () {
  'use strict';
  var CTD = (globalThis.CTD = globalThis.CTD || {});
  var Enemies = (CTD.Enemies = {});
  var tmp = {};

  Enemies.spawn = function (g, type, d, opts) {
    var def = CTD.ENEMIES[type];
    var hpMul = (opts && opts.hpMul) || 1;
    var e = {
      id: g.nextId++, type: type, def: def, kind: def.kind, antigen: def.antigen,
      hp: def.hp * hpMul, maxHp: def.hp * hpMul,
      shield: (def.shield || 0) * hpMul, maxShield: (def.shield || 0) * hpMul,
      d: d || 0, x: 0, y: 0, radius: def.radius, hpMul: hpMul,
      slowT: 0, slowMul: 1, tagT: 0,
      incoming: 0, // damage already on its way (granules in flight, killer T locks)
      seen: {}, // which innate cells recognised it (rolled once per cell)
      shedT: def.shed ? def.shed.every : 0,
      child: !!(opts && opts.child), // shed or burst from an infected cell, or a daughter bacterium
      dead: false, wobble: g.rng() * 6.28,
      ang: 0, // direction of travel (for drawing)
      tunnel: null, ts: 0, // inside a Strep tunnel: which one, and how far along it
      gen: 0, divT: 0, // E. coli: divisions so far, and seconds until the next
      stab: null, stabT: 1, // plague: the immune cell on its needle; seconds to its next try
      cloudT: def.cloud ? def.cloud.first : 0, // plague: seconds until its next cloud
      marked: false, claim: null, // parasite: marked by a mast cell; the eosinophil that is going to strike it
      homing: 0, // how far along the vessel it will slip into a wall cell (0: it will not)
      wallCell: null, // an infected wall cell: the wall cell it is (see sim/wall.js)
      cut: null, // still inside a cut: its route through it (see sim/injury.js)
      fromCut: false // it came in through a cut
    };
    if (def.divide) e.divT = def.divide.every * (0.6 + 0.8 * g.rng());
    CTD.Path.posAt(g.path, e.d, e);
    g.enemies.push(e);
    CTD.Wall.roll(g, e);
    if (def.settle) g.events.push({ type: 'toxo', x: e.x, y: e.y });
    if (!g.seen[type]) g.seen[type] = true;
    return e;
  };

  // Slow an enemy to `mul` of its speed for `time` seconds (strongest slow wins).
  Enemies.slow = function (e, mul, time) {
    if (e.slowT <= 0) e.slowMul = 1;
    e.slowMul = Math.min(e.slowMul, mul);
    e.slowT = Math.max(e.slowT, time);
  };

  // src = { kind: 'innate' | 'antibody' | 'cyto' | 'serum' | 'abx', tower, parasite }
  //   parasite: true for the attacks made for parasites (mast cells, their neutrophil
  //   squads, eosinophil granules and flurries), which get through a worm's hide.
  Enemies.damage = function (g, e, amount, src) {
    if (e.dead) return;
    if (e.kind === 'tumor') { // a tumor cell, or a piece of one: most things cannot hurt it
      amount = CTD.Tumor.hurt(g, e, amount, src);
      if (!(amount > 0)) return;
    }
    if (src.tower && src.tower.sup) amount *= src.tower.sup.damage; // inside a plague cloud
    if (e.def.armor && !src.parasite) amount *= e.def.armor;
    // TB's waxy coat blunts every innate attack (NK granules included). A macrophage
    // switched on by a helper T-cell gets through it, and so does a trained killer T-cell.
    if (e.def.waxy && (src.kind === 'innate' || (src.tower && src.tower.type === 'nk')) &&
        !(src.tower && src.tower.type === 'macrophage' && src.tower.boost > 0)) amount *= e.def.waxy;
    if (src.kind === 'innate') {
      if (e.tagT > 0) {
        amount *= 2; // antibody-tagged: phagocytes grab it easily (opsonisation)
      } else if (e.shield > 0) {
        var soak = Math.min(e.shield, amount);
        e.shield -= soak;
        amount -= soak;
      }
    }
    e.hp -= amount;
    if (e.hp <= 0) Enemies.kill(g, e, src);
  };

  Enemies.kill = function (g, e, src) {
    e.dead = true;
    if (e.fixed && e.tumor) { CTD.Tumor.cellDied(g, e, src); return; }
    var isCell = e.kind === 'cell';
    var clean = !isCell || src.kind === 'cyto';
    e.cleanDeath = clean;
    var reward = e.child ? (isCell ? e.def.reward * 0.5 : 1) : e.def.reward;
    if (isCell && clean) reward += e.child ? e.def.cleanBonus * 0.5 : e.def.cleanBonus;
    reward = Math.round(reward);
    g.atp += reward;
    g.stats.atpEarned += reward;
    var t = src.tower;
    if (t) {
      t.kills++;
      g.stats.kills[t.type] = (g.stats.kills[t.type] || 0) + 1;
      if (t.type === 'macrophage') {
        t.samples[e.antigen] = (t.samples[e.antigen] || 0) + t.s.samplePerKill;
      }
    } else if (src.kind === 'serum' || src.kind === 'abx') {
      g.stats.kills[src.kind] = (g.stats.kills[src.kind] || 0) + 1;
    }
    if (isCell && !clean) {
      g.stats.bursts++;
      Enemies.burst(g, e);
      g.events.push({ type: 'burst', x: e.x, y: e.y, r: e.radius, reward: reward, antigen: e.antigen });
    } else if (isCell) {
      g.stats.cleanKills++;
      g.events.push({ type: 'clean', x: e.x, y: e.y, r: e.radius, reward: reward, antigen: e.antigen });
    } else {
      if (e.def.settle) g.stats.toxoCaught = (g.stats.toxoCaught || 0) + 1;
      if (e.def.chunk) g.stats.chunksKilled = (g.stats.chunksKilled || 0) + 1;
      g.events.push({ type: 'pop', x: e.x, y: e.y, reward: reward, antigen: e.antigen, big: e.kind !== 'virus', huge: e.kind === 'parasite', toxo: !!e.def.settle, chunk: !!e.def.chunk });
    }
  };

  // An infected cell breaks open and releases what it was building.
  Enemies.burst = function (g, e) {
    var b = e.def.burst, count = e.wallCell ? e.load : b.count; // a wall cell: whatever is inside by now
    var spread = b.type.indexOf('cell_') === 0 ? 34 : 11;
    for (var i = 0; i < count; i++) {
      var d = e.d + (i - (count - 1) / 2) * spread;
      Enemies.spawn(g, b.type, CTD.clamp(d, 0, g.path.length - 1), { hpMul: e.hpMul, child: true });
    }
  };

  Enemies.update = function (g, dt) {
    var list = g.enemies;
    var artOn = g.artT > 0;
    for (var i = 0, n = list.length; i < n; i++) {
      var e = list[i];
      if (e.dead) continue;
      if (e.tagT > 0) e.tagT -= dt;
      var speed = e.def.speed;
      if (e.slowT > 0) { e.slowT -= dt; speed *= e.slowMul; }
      if (e.stab) speed = 0; // anchored to the cell on its needle
      e.wobble += dt * 3;
      if (e.wallCell) continue; // an infected wall cell stays in the wall
      if (e.cut) {
        CTD.Injury.advance(g, e, speed * dt);
      } else if (e.tunnel) {
        CTD.Tunnels.advance(g, e, speed * dt);
      } else {
        var was = e.d, ox = e.x, oy = e.y;
        e.d += speed * dt;
        if (e.d >= g.path.length) {
          Enemies.leak(g, e);
          continue;
        }
        if (e.homing && e.d >= e.homing) {
          CTD.Wall.arrive(g, e);
          if (e.dead) continue;
        }
        if (e.kind !== 'cell' && e.kind !== 'tumor') CTD.Tunnels.cross(g, e, was); // infected cells and pieces of tumor are too big for a tunnel
        if (!e.tunnel) {
          CTD.Path.posAt(g.path, e.d, e);
          if (e.x !== ox || e.y !== oy) e.ang = Math.atan2(e.y - oy, e.x - ox);
        }
      }

      // E. coli divides in two.
      var div = e.def.divide;
      if (div && e.gen < div.gens) {
        e.divT -= dt;
        if (e.divT <= 0 && list.length < 500) {
          e.gen++;
          e.divT = div.every * (0.85 + 0.3 * g.rng());
          var twin = Enemies.spawn(g, e.type, Math.max(0, e.d - e.radius), { hpMul: e.hpMul, child: true });
          twin.hp = e.hp;
          twin.gen = e.gen;
          twin.divT = div.every * (0.85 + 0.3 * g.rng());
          twin.slowT = e.slowT;
          twin.slowMul = e.slowMul;
          twin.fromCut = e.fromCut;
          twin.ang = e.ang;
          if (e.cut) {
            CTD.Injury.follow(e, twin);
          } else if (e.tunnel) {
            twin.tunnel = e.tunnel;
            twin.ts = Math.max(0, e.ts - e.radius);
            twin.d = e.d;
            twin.x = e.x - Math.cos(e.ang) * e.radius;
            twin.y = e.y - Math.sin(e.ang) * e.radius;
          }
          g.stats.divisions = (g.stats.divisions || 0) + 1;
          g.events.push({ type: 'divide', x: e.x, y: e.y });
        }
      }

      // Plague, attack 1: the needle.
      var nd = e.def.needle;
      if (nd) {
        var victim = e.stab;
        if (victim) {
          if (victim.dead || victim.stabbedBy !== e) {
            e.stab = null;
            e.stabT = nd.rest;
          } else {
            victim.needleRate += nd.dps;
          }
        } else {
          e.stabT -= dt;
          if (e.stabT <= 0) {
            e.stabT = 1;
            if (g.rng() < nd.chance) {
              var near = g.towers.filter(function (c) {
                return !c.dead && !c.stabbedBy && CTD.dist(c.x, c.y, e.x, e.y) <= nd.range + c.r;
              });
              if (near.length) {
                victim = near[Math.floor(g.rng() * near.length)];
                e.stab = victim;
                victim.stabbedBy = e;
                victim.eat = null; // a macrophage drops whatever it was reaching for
                CTD.Towers.release(victim);
                g.events.push({ type: 'stab', x: victim.x, y: victim.y, tower: victim.type });
              }
            }
          }
        }
      }

      // Plague, attack 2: a cloud that suppresses the immune cells inside it.
      var cl = e.def.cloud;
      if (cl) {
        e.cloudT -= dt;
        if (e.cloudT <= 0) {
          e.cloudT = cl.every;
          g.clouds.push({ x: e.x, y: e.y, r: cl.radius, t: cl.time, max: cl.time, def: cl });
          g.events.push({ type: 'cloud', x: e.x, y: e.y, r: cl.radius });
        }
      }

      // Staph toxins hurt every immune cell near it (added up here, applied in Towers.update).
      if (e.def.toxin) {
        for (var q = 0; q < g.towers.length; q++) {
          var c = g.towers[q];
          if (!c.dead && CTD.dist(c.x, c.y, e.x, e.y) <= e.def.toxin.range + c.r) c.toxRate += e.def.toxin.dps;
        }
      }

      // Infected cells keep releasing new viruses while they are alive.
      if (e.def.shed && !(artOn && e.antigen === 'hiv')) {
        e.shedT -= dt;
        if (e.shedT <= 0) {
          e.shedT += e.def.shed.every;
          Enemies.spawn(g, e.def.shed.type, e.d + e.radius * 0.6, { hpMul: e.hpMul, child: true });
          g.events.push({ type: 'shed', x: e.x, y: e.y });
        }
      }

      // HIV attacks helper T-cells within reach.
      if (e.def.drain && !artOn) {
        for (var j = 0; j < g.towers.length; j++) {
          var t = g.towers[j];
          if (t.type !== 'helperT' || t.dead) continue;
          if (CTD.dist(t.x, t.y, e.x, e.y) <= e.def.drainRange) {
            t.drainRate += e.def.drain;
          }
        }
      }
    }
  };

  // Reached the vital organs: fever and inflammation burn it off, at a cost.
  Enemies.leak = function (g, e) {
    if (e.def.chunk) { CTD.Tumor.landed(g, e); return; } // a piece of tumor: it settles (metastasis)
    e.dead = true;
    if (!e.def.leak) { // Toxoplasma: it wanders off and no harm is done
      g.events.push({ type: 'toxoGone' });
      return;
    }
    g.health -= e.def.leak;
    g.stats.leaks++;
    g.stats.healthLost += e.def.leak;
    g.stats.leakBy[e.antigen] = (g.stats.leakBy[e.antigen] || 0) + 1;
    CTD.Path.posAt(g.path, g.path.length, tmp);
    g.events.push({ type: 'leak', x: tmp.x, y: tmp.y, amount: e.def.leak });
    if (g.health <= 0) {
      g.health = 0;
      if (!g.over) {
        g.over = true;
        g.events.push({ type: 'gameover' });
      }
    }
  };
})();
