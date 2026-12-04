/* ==========================================================================
   die.js – Signatur: SP-17, Fahrt in den Chip (Szene S1)
   --------------------------------------------------------------------------
   Zeichnet in das Canvas von #chip eine Mikroskop-Aufnahme in Dracula-Farben:
     Gehäuse (Deckel mit Lasermarke) -> Deckel hebt sich mit dem Scrollen ->
     Bonddrähte ziehen sich zu den Pins -> Kamera fährt über die fünf
     Funktionsblöcke -> zieht zurück auf den offenen Chip.

   Aufbau
     1. Geometrie messen (.chip-body, .pin) und Spuren berechnen (45°-Knicke)
     2. Statische Texturen einmal zeichnen (Canvas 2D), in kurzen Schritten:
          A  Die-Daten (nur der Die, hohe Auflösung, Mipmaps)
             R = Schichtdicke, G = Material (Metallanteil), B = Höhe
          D  Leiterbahnen auf dem Die (gleiche Auflösung wie A)
          T  Leiterbahnen außerhalb des Dies (Beine, Finger)
             D und T: R = Deckung, G = Deckung x Pin-Nummer, B = Deckung x Weg s
          C  Gehäuse (Kavität, Paddle, Leadframe-Finger)
          L  Deckel (Lasermarke)
        Bonddrähte rechnet der Shader selbst (scharf in jeder Nähe).
     3. Fragment-Shader (WebGL 1): Kamera (Mitte, Zoom), Licht, Interferenz in
        den Schillerfarben, oberste Metalllage orange, Deckel, Drähte.
        Ohne WebGL: Canvas-2D-Rückfall (zwei vorbelichtete Lampen, Deckel zu/offen).
     4. Zustand: Fortschritt p (0..1) aus der Lage von #datenblatt, leicht
        geglättet; Federn für Pins/Blöcke/Lampe; gezeichnet wird nur bei Änderung.

   Finale (Runde 2/3): Kommt #kchip (Kontakt) näher als ein Bildschirm und näher
   als die Bühne, hängt die.js dieselbe Leinwand (ein WebGL-Kontext, dieselben
   Texturen) in #kchip um: Blick von oben, der Deckel senkt sich, die Gravur
   „SP-17 / STEFAN PAUN“ entsteht Buchstabe für Buchstabe, zum Schluss läuft
   eine Welle über die elf Pins. Ohne WebGL bleibt dort das SVG.

   Schnittstelle
     liest   #datenblatt (Bühne; darin .stage = angeheftetes Inneres), #kchip,
             [data-fin-stage] um #kchip (angeheftete Finale-Bühne, falls da)
     hört    document 'sp:pin' {pin, block, state: enter|leave|select, auto}
             document 'sp:test' {on: true|false}  -> Testmodus des Chips
     feuert  document 'sp:journey' {p, block, lid, hold, end, open} bei jeder Änderung von p:
               block 0..4 (sonst -1), lid 0..1 (Deckel), hold 0..1 solange die Kamera
               auf einem Bereich ruht (sonst -1), end ab der Schlusszeile, open ab dem
               ganzen offenen Chip (Start des Lauflichts in sheet.js)
             document 'sp:finale' {q}  q 0..1 über die Haftstrecke von [data-fin-stage]
               (ohne sie: ab #kchip im Fenster bis er ruhig steht)
             document 'sp:fx' {name: 'deckel'|'szene'|'pin'}  (Klang macht extra.js)
     stellt  window.SPDie = {progress, block, lid, hold, end, open}
     setzt   .chip.is-live, solange die Leinwand in #chip zeichnet; data-die="1"
             auf #kchip, solange sie dort zeichnet; während des Zooms CSS-Variable
             --die-zoom (0..1) auf #chip; blendet .pin und figcaption (WebGL) schon
             in der Deckel-Phase aus (p 0,06–0,095) und erst ab p 0,935–0,95 wieder ein;
             data-fin="on"|"off" auf [data-fin-stage] (Finale läuft / kann nicht laufen).
             Kontextverlust: is-live und data-die weg, das SVG steht; kommt der
             Kontext zurück, baut sich der Chip neu auf.
     braucht window.SPClock (sheet.js, lädt per defer vorher)
   ========================================================================== */
(function () {
  'use strict';

  var chip = document.getElementById('chip'), clock = window.SPClock;
  if (!chip || !clock) return;
  var canvasEl = chip.querySelector('.chip-canvas');
  var bodyEl = chip.querySelector('.chip-body');
  var pinEls = [].slice.call(chip.querySelectorAll('.pin'));
  if (!canvasEl || !bodyEl || !pinEls.length) return;
  var host = document.getElementById('datenblatt');
  var capEl = chip.querySelector('figcaption');
  var kEl = document.getElementById('kchip');

  var BLOCKS = ['agent', 'sec', 'oss', 'learn', 'vis'];
  var METAL = [255, 184, 108];                                 // Dracula Orange #FFB86C
  function mq(q) { return !!(window.matchMedia && matchMedia(q).matches); }
  var reduced = mq('(prefers-reduced-motion: reduce)');
  var coarse = mq('(hover: none)') || mq('(pointer: coarse)');
  function liteNow() { return coarse || (window.innerWidth || 1e4) < 720; }
  /* schwache Geräte: wenig Arbeitsspeicher oder Datensparmodus -> gleich die 2D-Fassung */
  var nav = window.navigator || {}, conn = nav.connection || {};
  var weak = (typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 2) || conn.saveData === true || mq('(prefers-reduced-data: reduce)');

  var SPDie = window.SPDie = { progress: reduced ? 1 : 0, block: -1, lid: reduced ? 1 : 0, hold: -1, end: reduced, open: reduced };

  /* ---------- kleine Helfer ---------- */
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function sstep(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function rng(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function rgb(t, m, h) { return 'rgb(' + (t | 0) + ',' + (m | 0) + ',' + (h | 0) + ')'; }
  function now() { return performance.now(); }
  function emit(name, detail) { document.dispatchEvent(new CustomEvent(name, { detail: detail })); }
  function fx(name) { emit('sp:fx', { name: name }); }

  /* Feder mit Masse: x folgt t, z = Dämpfungsgrad (<1 = leichtes Überschwingen) */
  function Spring(k, z) { this.x = 0; this.v = 0; this.t = 0; this.k = k; this.c = 2 * Math.sqrt(k) * z; }
  Spring.prototype.step = function (s) {
    var n = Math.max(1, Math.ceil(s / 0.008)), h = s / n;
    for (var i = 0; i < n; i++) {
      this.v += ((this.t - this.x) * this.k - this.c * this.v) * h;
      this.x += this.v * h;
    }
  };
  Spring.prototype.rest = function () { return Math.abs(this.t - this.x) < 6e-4 && Math.abs(this.v) < 6e-3; };
  Spring.prototype.snap = function () { this.x = this.t; this.v = 0; };

  /* ---------- Zustand ---------- */
  var st = {
    lx: new Spring(14, 0.78), ly: new Spring(14, 0.78),   // Lampe (Offset, -1..1)
    pins: [], blocks: [], focus: new Spring(60, 0.9), test: new Spring(90, 1),
    active: -1,
    pulse: { px: 0, speed: 760, amp: 0, boost: false, n: 0 },     // n = Durchläufe (höchstens 2, dann Ruhe)
    pT: reduced ? 1 : 0, pv: reduced ? 1 : 0, J: null, sent: -1, blk: -1,
    lidPrev: 0, lidDir: 0, lidFxT: 0, openFx: false,
    dirty: true, awake: false
  };
  var i;
  for (i = 0; i < 11; i++) st.pins.push(new Spring(70, 0.9));
  for (i = 0; i < 5; i++) st.blocks.push(new Spring(55, 0.8));
  st.lx.t = -0.22; st.ly.t = -0.26; st.lx.snap(); st.ly.snap();

  /* ======================================================================
     1. GEOMETRIE
     ====================================================================== */
  var DIE_BLOCKS = [ // Die-Einheiten (0..1); exit = Seite, an der die Routen einmünden
    { id: 'agent', name: 'AGENT CORE', x: .09, y: .09, w: .48, h: .42, exit: 0, ports: [.13, .5] },
    { id: 'sec', name: 'SEC ENGINE', x: .60, y: .09, w: .31, h: .37, exit: 2, ports: [.13, .43] },
    { id: 'oss', name: 'OSS I/O', x: .60, y: .49, w: .31, h: .17, exit: 2, ports: [.54, .62] },
    { id: 'learn', name: 'LEARN ROM', x: .09, y: .54, w: .36, h: .37, exit: 0, ports: [.6, .87] },
    { id: 'vis', name: 'VIS DSP', x: .48, y: .69, w: .43, h: .22, exit: 2, ports: [.74, .86] }
  ];
  var SLOTS = 9;
  function padT(k) { return .14 + .72 * k / (SLOTS - 1); }          // Pad-Tangente (Die-Einheiten)
  function fingT(k) { return .5 + (padT(k) - .5) * 1.07; }          // Finger leicht aufgefächert

  var G = null; // aktuelle Geometrie

  function measure() {
    var cr = chip.getBoundingClientRect(), br = bodyEl.getBoundingClientRect();
    var W = Math.round(cr.width), H = Math.round(cr.height);
    var s = Math.round(Math.min(br.width, br.height));
    if (W < 40 || H < 40 || s < 40) return null;
    var bx = Math.round(br.left - cr.left + (br.width - s) / 2), by = Math.round(br.top - cr.top + (br.height - s) / 2);
    var lite = liteNow();
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var cap = lite ? 1.6e6 : 2.7e6;                              // Handy: weniger Pixel, damit die Fahrt flüssig bleibt
    while (W * H * dpr * dpr > cap && dpr > 1) dpr -= 0.25;
    var rim = Math.round(s * .045), ds = Math.round(s * .62);
    var g = {
      W: W, H: H, dpr: dpr, b: { x: bx, y: by, s: s }, lite: lite,
      cav: { x: bx + rim, y: by + rim, w: s - 2 * rim, h: s - 2 * rim }, rim: rim,
      die: { x: Math.round(bx + (s - ds) / 2), y: Math.round(by + (s - ds) / 2), s: ds }, pins: []
    };
    g.zmax = lite ? 2.6 : 4.2;                                   // Handy: Blockfahrt mit derselben 1024er-Textur
    // Die-Texturen: Zweierpotenz (Mipmaps), so groß, dass auch der nächste Kamerapunkt scharf bleibt
    var want = ds * dpr * g.zmax * .85, NA = 256, NMAX = lite ? 1024 : 2048;
    while (NA < want && NA < NMAX) NA *= 2;
    g.NA = NA; g.k = NA / ds;
    g.tipD = s * .06 / ds;                                       // Finger-Spitze: so weit außerhalb der Die-Kante (Die-Einheiten)
    g.ww = Math.max(1, s * .0024);                               // Bonddraht-Stärke
    g.anchor = [bx + s / 2, by + s / 2];
    var list = false;
    pinEls.forEach(function (el, n) {
      var r = el.getBoundingClientRect();
      var p = {
        el: el, i: (parseInt(el.getAttribute('data-pin'), 10) || n + 1) - 1, block: el.getAttribute('data-block'),
        l: r.left - cr.left, t: r.top - cr.top, r: r.right - cr.left, b: r.bottom - cr.top
      };
      p.cx = (p.l + p.r) / 2; p.cy = (p.t + p.b) / 2;
      if (p.cx < 0 || p.cx > W || p.cy < 0 || p.cy > H || (r.width === 0 && r.height === 0)) list = true;
      g.pins.push(p);
    });
    // Handy-Liste: liegt kein Pin links oder rechts neben dem Gehäuse, sind die Pins eine Liste unter dem Chip
    if (!list && !g.pins.some(function (p) { return p.cx < bx || p.cx > bx + s; })) list = true;
    g.list = list;
    // Seite je Pin: 0 links, 1 oben, 2 rechts, 3 unten (im Uhrzeigersinn)
    var sides = [[], [], [], []];
    g.pins.forEach(function (p) {
      if (list) p.side = p.i < 4 ? 0 : p.i < 7 ? 3 : 2;      // Handy: wie ein QFP gegen den Uhrzeigersinn
      else p.side = p.cx < bx ? 0 : p.cx > bx + s ? 2 : p.cy < by ? 1 : 3;
      sides[p.side].push(p);
    });
    sides.forEach(function (arr, sd) {
      if (list) arr.sort(function (a, b) { return sd === 2 ? b.i - a.i : a.i - b.i; });
      else arr.sort(function (a, b) { return (sd % 2 === 0 ? a.cy - b.cy : a.cx - b.cx) || a.i - b.i; });
      arr.forEach(function (p, j) { p.slot = clamp(Math.round((j + .5) * SLOTS / arr.length - .5), 0, SLOTS - 1); });
    });
    g.used = [{}, {}, {}, {}];
    g.pins.forEach(function (p) { g.used[p.side][p.slot] = true; });
    // freie Finger mit Blinddraht (für den 2D-Rückfall; WebGL rechnet sie selbst)
    var d = g.die, tipO = s * .06;
    g.dummy = [];
    for (var sd = 0; sd < 4; sd++) for (var k = 0; k < SLOTS; k++) {
      if (g.used[sd][k]) continue;
      var v = (sd % 2 === 0 ? d.y : d.x) + fingT(k) * d.s;
      var tip = sd === 0 ? [d.x - tipO, v] : sd === 2 ? [d.x + d.s + tipO, v] : sd === 1 ? [v, d.y - tipO] : [v, d.y + d.s + tipO];
      var pu = padUnit(sd, padT(k));
      g.dummy.push([tip, dpt(g, pu[0], pu[1])]);
    }
    return g;
  }

  function dpt(g, ux, uy) { return [g.die.x + ux * g.die.s, g.die.y + uy * g.die.s]; }   // Die-Einheiten -> px
  function padUnit(sd, t) { return sd === 0 ? [.027, t] : sd === 1 ? [t, .027] : sd === 2 ? [.973, t] : [t, .973]; }

  /* Ecken mit 45°-Fasen abschrägen (Leiterbahn-Stil) */
  function chamfer(pts, r) {
    var out = [pts[0]];
    for (var k = 1; k < pts.length - 1; k++) {
      var a = pts[k - 1], b = pts[k], c = pts[k + 1];
      var l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
      if (l1 < .01 || l2 < .01) continue;
      var rr = Math.min(r, l1 / 2.2, l2 / 2.2);
      out.push([b[0] + (a[0] - b[0]) / l1 * rr, b[1] + (a[1] - b[1]) / l1 * rr]);
      out.push([b[0] + (c[0] - b[0]) / l2 * rr, b[1] + (c[1] - b[1]) / l2 * rr]);
    }
    out.push(pts[pts.length - 1]);
    return out;
  }
  function dedupe(pts) {
    var o = [pts[0]];
    for (var k = 1; k < pts.length; k++) {
      var q = o[o.length - 1];
      if (Math.abs(pts[k][0] - q[0]) + Math.abs(pts[k][1] - q[1]) > 1e-4) o.push(pts[k]);
    }
    return o;
  }

  /* Spur eines Pins: Außenspur -> Finger -> Bonddraht -> Routing auf dem Die */
  function buildTrace(g, p) {
    var b = g.b, s = b.s, sd = p.side, ds = g.die.s;
    // lokales Koordinatensystem je Seite: a wächst nach innen, v läuft entlang der Kante
    var fr = sd === 0 ? { sg: 1, ax: 0, edge: b.x } : sd === 2 ? { sg: -1, ax: 0, edge: b.x + s } :
      sd === 1 ? { sg: 1, ax: 1, edge: b.y } : { sg: -1, ax: 1, edge: b.y + s };
    function W(a, v) { return fr.ax === 0 ? [fr.sg * a, v] : [v, fr.sg * a]; }
    var aEdge = fr.sg * fr.edge, aCav = aEdge + g.rim;
    var dieInset = fr.ax === 0 ? g.die.x - b.x : g.die.y - b.y;
    var aTip = aEdge + dieInset - s * .06;
    var v1 = (fr.ax === 0 ? g.die.y : g.die.x) + fingT(p.slot) * ds;
    var a0, v0;
    if (g.list) { // Handy: Stummel vom Rand des Canvas
      // unten nur bis knapp unter das Gehäuse, damit keine Spur über die Pin-Liste läuft
      a0 = fr.sg * (sd === 0 ? 1 : sd === 2 ? g.W - 1 : sd === 1 ? 1 : Math.min(g.H - 1, b.y + s)); v0 = v1;
    } else {
      a0 = fr.sg * (sd === 0 ? p.r : sd === 2 ? p.l : sd === 1 ? p.b : p.t);
      v0 = fr.ax === 0 ? p.cy : p.cx;
    }
    var L = Math.max(6, aEdge - a0), dv = v1 - v0, adv = Math.abs(dv), outer;
    if (adv < 1) outer = [W(a0, v0), W(aCav, v1)];
    else if (adv <= L - 6) {
      var run1 = (L - adv) / 2;
      outer = [W(a0, v0), W(a0 + run1, v0), W(a0 + run1 + adv, v1), W(aCav, v1)];
    } else outer = [W(a0, v0), W(a0 + L * .12, v0), W(a0 + L * .92, v1), W(aCav, v1)];
    var tip = W(aTip, v1);
    var pad = padUnit(sd, padT(p.slot)), padW = dpt(g, pad[0], pad[1]);
    // Routing auf dem Die: Pad -> Kanal (Lane) -> Ring -> Block-Port
    var blk = DIE_BLOCKS[Math.max(0, BLOCKS.indexOf(p.block))];
    var lane = .049 + .0043 * (p.i % 9);
    function laneAt(side, t) { return side === 0 ? [lane, t] : side === 1 ? [t, lane] : side === 2 ? [1 - lane, t] : [t, 1 - lane]; }
    var corners = [[lane, lane], [1 - lane, lane], [1 - lane, 1 - lane], [lane, 1 - lane]];
    var pts = [pad], tpad = (sd % 2 === 0) ? pad[1] : pad[0];
    pts.push(laneAt(sd, tpad));
    var ex = blk.exit, steps = (ex - sd + 4) % 4, cur = sd;
    if (steps === 3) pts.push(corners[(sd + 3) % 4]);
    else for (var q = 0; q < steps; q++) { pts.push(corners[cur]); cur = (cur + 1) % 4; }
    var mates = g.pins.filter(function (o) { return o.block === p.block; }).sort(function (a, c) { return a.i - c.i; });
    var tp = blk.ports[0] + (blk.ports[1] - blk.ports[0]) * (mates.indexOf(p) + .5) / mates.length;
    pts.push(laneAt(ex, tp));
    pts.push(ex === 0 ? [blk.x + .012, tp] : [blk.x + blk.w - .012, tp]);
    var route = chamfer(dedupe(pts), Math.max(3, ds * .02)).map(function (u) { return dpt(g, u[0], u[1]); });
    var tw = clamp(s * .0048, 1.7, 2.7), fw = Math.max(5, s * .017), rw = Math.max(1, ds * .0042);
    var polys = [
      { pts: outer, w: tw }, { pts: [W(aCav, v1), tip], w: fw },
      { pts: [tip, padW], w: g.ww }, { pts: route, w: rw }
    ];
    var total = 0;
    polys.forEach(function (po) {
      po.s0 = total; po.len = 0;
      for (var k = 1; k < po.pts.length; k++) po.len += Math.hypot(po.pts[k][0] - po.pts[k - 1][0], po.pts[k][1] - po.pts[k - 1][1]);
      total += po.len;
    });
    return { i: p.i, block: p.block, polys: polys, total: total, tip: tip, pad: padW, port: route[route.length - 1], leg: W(aEdge, v1) };
  }

  /* ======================================================================
     2. STATISCHE TEXTUREN
     ====================================================================== */
  function mkCanvas(g, alpha) {
    var c = document.createElement('canvas');
    c.width = Math.round(g.W * g.dpr); c.height = Math.round(g.H * g.dpr);
    var x = c.getContext('2d', { alpha: !!alpha });
    if (!x) return null;                                       // kein Canvas 2D: Aufbau bricht ab, SVG bleibt
    x.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
    return { c: c, x: x };
  }
  /* quadratische Die-Leinwand (NA x NA); world = true: Koordinaten wie auf dem Canvas, sonst ab Die-Ecke */
  function mkDie(g, world) {
    var c = document.createElement('canvas');
    c.width = c.height = g.NA;
    var x = c.getContext('2d', { alpha: false });
    if (!x) return null;
    if (world) x.setTransform(g.k, 0, 0, g.k, -g.die.x * g.k, -g.die.y * g.k);
    else x.setTransform(g.k, 0, 0, g.k, 0, 0);
    return { c: c, x: x };
  }
  function noiseCanvas(n, seed, lo, hi, m, h) {
    var c = document.createElement('canvas'); c.width = c.height = n;
    var x = c.getContext('2d'), im = x.createImageData(n, n), r = rng(seed);
    for (var k = 0; k < n * n; k++) {
      im.data[k * 4] = lo + (hi - lo) * r(); im.data[k * 4 + 1] = m; im.data[k * 4 + 2] = h; im.data[k * 4 + 3] = 255;
    }
    x.putImageData(im, 0, 0); return c;
  }
  function setFont(x, spec, spacing, stretch) {
    x.font = spec;
    try { x.letterSpacing = spacing || '0px'; } catch (e) { }
    try { x.fontStretch = stretch || 'normal'; } catch (e) { }
  }
  /* Grenzen zwischen den Buchstaben eines zentrierten Textes (Mitte der Lücke), aus derselben Leinwand gemessen.
     ls = gewünschter Buchstabenabstand; zählt nur, wenn der Browser letterSpacing wirklich setzt. */
  function glyphBounds(x, txt, cx, ls) {
    var on = !!x.letterSpacing && x.letterSpacing !== '0px', w = x.measureText(txt).width, l = cx - w / 2, b = [];
    for (var k = 1; k < txt.length; k++) b.push(l + x.measureText(txt.slice(0, k)).width - (on ? ls / 2 : 0));
    return { l: l, r: l + w - (on ? ls : 0), b: b };
  }
  var MONO = '"Martian Mono", ui-monospace, Menlo, monospace';

  /* Signet: „SP“ und ein Fuchskopf aus wenigen Pixeln, eigenes Motiv.
     Liegt als oberste Metalllage im Logo-Feld und ist erst in der Nähe lesbar. */
  var SIGNET = [
    '....................',
    '...........#.......#',
    '...........##.....##',
    '###.###....###...###',
    '#...#.#....#########',
    '###.###....##.###.##',
    '..#.#.......#######.',
    '###.#........#####..',
    '..............###...',
    '...............#....'
  ];

  /* ---- A: Die-Daten (R Dicke, G Material, B Höhe), nur der Die, NA x NA ----
     Liefert Arbeitsschritte statt alles in einem Zug zu zeichnen: der Aufbau
     läuft so in kurzen Häppchen (siehe 4.). */
  function planA(g, o) {
    var x = o.x, S = g.die.s, R = rng(1717), steps = [];
    function fr(a, b, w, h, t, m, hh) { x.fillStyle = rgb(t, m, hh); x.fillRect(a, b, w, h); }
    function ln(x0, y0, x1, y1, w, t, m, hh) {
      x.strokeStyle = rgb(t, m, hh); x.lineWidth = w; x.beginPath(); x.moveTo(x0, y0); x.lineTo(x1, y1); x.stroke();
    }
    var rh = clamp(S * .011, 2.4, 5.5), cw = rh * .66, u;
    steps.push(['A-grund', function () {
      // Substrat/Passivierung mit großflächigen Dickenfeldern
      fr(0, 0, S, S, 96, 70, 40);
      x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
      x.drawImage(noiseCanvas(14, 5, 55, 150, 70, 40), 0, 0, S, S);
      x.globalAlpha = .35; x.drawImage(noiseCanvas(60, 9, 60, 130, 70, 40), 0, 0, S, S); x.globalAlpha = 1;
    }]);
    // Dummy-Fill in den Kanälen (zeilenweise in Bändern)
    var pf = Math.max(3.2, S * .0125), yy = S * .04, band = Math.ceil(S * .92 / pf / 4);
    function fillRows(n) {
      return function () {
        for (var r0 = 0; r0 < n && yy < S * .96; r0++, yy += pf) for (var xx = S * .04; xx < S * .96; xx += pf)
          if (R() < .72) fr(xx, yy, pf * .56, pf * .56, 120 + R() * 14, 190, 100);
      };
    }
    steps.push(['A-fill', fillRows(band)], ['A-fill', fillRows(band)], ['A-fill', fillRows(band)], ['A-fill', fillRows(1e9)]);
    // Standardzellen-Reihen (M1 horizontal, Versorgungsschienen, M2 vertikal)
    function cells(a, b, w, h, o2) {
      var step = o2.rh || rh, rows = Math.floor(h / step);
      for (var r = 0; r < rows; r++) {
        var y0 = b + r * step, x0 = a;
        while (x0 < a + w - 1) {
          var cwid = (o2.cw || cw) * [1, 1, 2, 2, 3, 4, 6][(R() * 7) | 0];
          if (x0 + cwid > a + w) cwid = a + w - x0;
          fr(x0 + .25, y0 + .35, Math.max(.5, cwid - .5), step - .7, o2.t0 + (R() - .5) * o2.tv * .22, 140 + R() * 80, 66 + R() * 30);
          if (R() < .6) fr(x0 + .4, y0 + step * (R() < .5 ? .3 : .62), Math.max(.5, cwid * (.5 + R() * .5) - .4), .55, 40, 235, 130);
          x0 += cwid;
        }
        if (r % 2 === 0) fr(a, y0 - .2, w, .75, o2.tr, 255, 172);
      }
      for (var n = 0; n < w / 2.1; n++) {
        var vx = a + R() * w, vy = b + R() * h * .9, vl = step * (2 + R() * 7);
        fr(vx, vy, .6, Math.min(vl, b + h - vy), 98, 240, 168);
      }
    }
    // SRAM-Gitter (Bitleitungen vertikal, Wortleitungen horizontal)
    function sram(a, b, w, h, t) {
      var cx = Math.max(2.6, rh * .85), cy = Math.max(2, rh * .62);
      fr(a, b, w, h, t, 80, 52);
      for (var xx2 = a + .4; xx2 < a + w - cx * .5; xx2 += cx)
        for (var yy2 = b + .4; yy2 < b + h - cy * .5; yy2 += cy) fr(xx2, yy2, cx * .62, cy * .6, t + 10 + R() * 4, 165, 80);
      for (var yy3 = b + cy * .8; yy3 < b + h; yy3 += cy) fr(a, yy3, w, .45, 92, 235, 135);
      for (var xx3 = a + cx * .3; xx3 < a + w; xx3 += cx) fr(xx3, b, .45, h, 46, 240, 150);
    }
    // Busse mit 45°-Enden
    function bus(x0, y0, len, n, t) {
      for (var k = 0; k < n; k++) {
        var yk = y0 + k * 1.7;
        x.strokeStyle = rgb(t, 252, 190); x.lineWidth = .9;
        x.beginPath(); x.moveTo(x0, yk); x.lineTo(x0 + len - (n - k) * 1.4, yk); x.lineTo(x0 + len, yk + (n - k) * 1.4); x.stroke();
      }
    }
    var fs = clamp(S * .0235, 6, 9.5);
    DIE_BLOCKS.forEach(function (b, bi) { steps.push(['A-' + b.id, function () {
      var bx0 = b.x * S, by0 = b.y * S, bw = b.w * S, bh = b.h * S, strip = fs * 1.9;
      // Grundfeld des Blocks: eigene Schichtdicke (= eigene Interferenzfarbe), Verlauf
      var gr = x.createLinearGradient(bx0, by0, bx0 + bw, by0 + bh);
      var tt = [[60, 130], [120, 70], [165, 105], [45, 105], [95, 170]][bi];
      gr.addColorStop(0, rgb(tt[0], 90, 50)); gr.addColorStop(1, rgb(tt[1], 90, 50));
      x.fillStyle = gr; x.fillRect(bx0, by0, bw, bh);
      var ix = bx0 + 2, iy = by0 + strip, iw = bw - 4, ih = bh - strip - 2;
      if (b.id === 'agent') {
        var sw = iw * .34;
        sram(ix, iy, sw, ih * .52, 58);
        cells(ix, iy + ih * .54, sw, ih * .46, { t0: 70, tv: 60, tr: 150 });
        cells(ix + sw + 2, iy, iw - sw - 2, ih, { t0: 85, tv: 90, tr: 150 });
        bus(ix + sw + 6, iy + 4, iw * .55, 7, 160);
        var hx = ix + iw * .66, hy = iy + ih * .5;           // Takt-H-Baum in oberster Lage
        ln(hx - iw * .18, hy, hx + iw * .18, hy, 1, 205, 255, 200);
        [-1, 1].forEach(function (sx) {
          ln(hx + sx * iw * .18, hy - ih * .26, hx + sx * iw * .18, hy + ih * .26, 1, 205, 255, 200);
          [-1, 1].forEach(function (sy) { ln(hx + sx * iw * .18 - iw * .08, hy + sy * ih * .26, hx + sx * iw * .18 + iw * .08, hy + sy * ih * .26, .9, 205, 255, 200); });
        });
      } else if (b.id === 'sec') {
        var sh = ih * .27;
        fr(ix, iy, iw, sh, 120, 100, 70);
        for (u = 0; u < sh - 1; u += 1.8)                    // aktive Abschirmung (Meander)
          ln(ix + 1, iy + u + .5, ix + iw - ((u / 1.8 | 0) % 2 ? 4 : 0) - 1, iy + u + .5, .7, 210, 255, 215);
        cells(ix, iy + sh + 2, iw, ih - sh - 2, { rh: rh * .85, cw: cw * .85, t0: 112, tv: 100, tr: 160 });
        for (u = 0; u < 3; u++) sram(ix + 3 + u * iw * .32, iy + ih * .62, iw * .26, ih * .22, 70 + u * 18);
      } else if (b.id === 'oss') {
        var cx0 = ix + iw * .22, cy0 = iy + ih * .5, rr = Math.min(iw * .2, ih * .46);   // Spiralinduktivität
        for (var tn = 0; tn < 3; tn++) {
          var r2 = rr - tn * rr * .26, c45 = r2 * .41;
          x.strokeStyle = rgb(215, 255, 225); x.lineWidth = Math.max(1, rr * .09);
          x.beginPath(); x.moveTo(cx0 - c45, cy0 - r2); x.lineTo(cx0 + c45, cy0 - r2); x.lineTo(cx0 + r2, cy0 - c45); x.lineTo(cx0 + r2, cy0 + c45);
          x.lineTo(cx0 + c45, cy0 + r2); x.lineTo(cx0 - c45, cy0 + r2); x.lineTo(cx0 - r2, cy0 + c45); x.lineTo(cx0 - r2, cy0 - c45); x.closePath(); x.stroke();
        }
        var qx = ix + iw * .5, qs = Math.min(ih * .36, iw * .09);                          // MIM-Kondensatoren
        for (var ca = 0; ca < 3; ca++) for (var cb = 0; cb < 2; cb++) {
          fr(qx + ca * (qs + 2), iy + 2 + cb * (qs + 2), qs, qs, 150 + ca * 18, 250, 175);
          fr(qx + ca * (qs + 2) + 1, iy + 3 + cb * (qs + 2), qs - 2, qs - 2, 88 + cb * 20, 190, 120);
        }
        for (u = 0; u < 7; u++) ln(qx, iy + ih * .7 + u * 1.4, qx + iw * .2 - (u % 2) * 3, iy + ih * .7 + u * 1.4, .8, 100, 140, 100);   // Widerstands-Serpentine
        cells(ix + iw * .78, iy, iw * .22, ih, { t0: 150, tv: 70, tr: 170 });
      } else if (b.id === 'learn') {
        var mw = (iw - 6) / 2, mh = (ih - strip * .6) / 3 - 2;
        for (var mc = 0; mc < 2; mc++) for (var mr = 0; mr < 3; mr++) sram(ix + mc * (mw + 6), iy + mr * (mh + 2), mw, mh, 36 + (mc + mr) * 16);
        for (u = 0; u < 2; u++) fr(ix + mw + .5 + u * 3, iy, 1.6, ih, 175, 220, 130);      // Dekoder-Streifen
      } else { // vis: Datenpfad aus Multiplizierer-Kacheln
        var tw2 = (iw - 6) / 3, th2 = (ih - 3) / 2;
        for (var vc = 0; vc < 3; vc++) for (var vr = 0; vr < 2; vr++) {
          var tx = ix + vc * (tw2 + 3), ty = iy + vr * (th2 + 3);
          fr(tx, ty, tw2, th2, 92 + vc * 14 + vr * 10, 110, 60);
          for (var sx2 = tx + 1; sx2 < tx + tw2 - 1; sx2 += 2.3) fr(sx2, ty + 1, 1.5, th2 - 2, 86 + R() * 14, 175 + R() * 20, 96);
          x.save(); x.beginPath(); x.rect(tx, ty, tw2, th2); x.clip();
          for (u = -th2; u < tw2; u += 4) ln(tx + u, ty + th2, tx + u + th2, ty, .55, 215, 245, 180);
          x.restore();
        }
      }
      // Rahmen (oberste Lage) und Beschriftung entlang der Blockkante
      x.strokeStyle = rgb(205, 255, 200); x.lineWidth = .9; x.strokeRect(bx0 + .5, by0 + .5, bw - 1, bh - 1);
      fr(bx0 + 1, by0 + 1, bw - 2, strip - 2, 110, 80, 50);
      setFont(x, '500 ' + fs + 'px ' + MONO, '0.12em');
      x.fillStyle = rgb(212, 255, 232); x.textBaseline = 'middle'; x.textAlign = 'left';
      x.fillText(b.name, bx0 + 4, by0 + strip * .52);
      var pn = g.pins.filter(function (q) { return q.block === b.id; }).map(function (q) { return q.i + 1; }).sort(function (a, c) { return a - c; });
      if (pn.length) {
        var lab = 'P' + pn[0] + (pn.length > 1 ? '-' + pn[pn.length - 1] : ''), lw = x.measureText(lab).width;
        x.fillText(lab, bx0 + bw - lw - 4, by0 + bh - fs * .7);
      }
    }]); });
    steps.push(['A-rest', function () {
      // Logo-Feld: SP-17, © 2026 und das Signet
      var lx = S * .465, ly = S * .535, lw2 = S * .125, lh = S * .135;
      fr(lx, ly, lw2, lh, 150, 90, 50);
      x.strokeStyle = rgb(205, 255, 200); x.lineWidth = .9; x.strokeRect(lx + .5, ly + .5, lw2 - 1, lh - 1);
      setFont(x, '700 ' + clamp(S * .025, 5.5, 11) + 'px ' + MONO, '0.02em');
      x.fillStyle = rgb(220, 255, 240); x.textBaseline = 'alphabetic'; x.textAlign = 'left';
      x.fillText('SP-17', lx + lw2 * .09, ly + lh * .36);
      setFont(x, '500 ' + clamp(S * .015, 4.5, 7) + 'px ' + MONO, '0.04em');
      x.fillText('© 2026', lx + lw2 * .09, ly + lh * .56);
      var px = S * .0024, sx0 = lx + lw2 * .09, sy0 = ly + lh * .64;
      SIGNET.forEach(function (row, ry) {
        for (var rx = 0; rx < row.length; rx++) if (row.charAt(rx) === '#') fr(sx0 + rx * px, sy0 + ry * px, px * .92, px * .92, 230, 255, 236);
      });
      // Siegelring, Pads
      [.006, .012].forEach(function (a) { x.strokeStyle = rgb(210, 255, 205); x.lineWidth = 1.1; x.strokeRect(S * a, S * a, S * (1 - 2 * a), S * (1 - 2 * a)); });
      var ps = S * .03, k2, sd2;
      for (sd2 = 0; sd2 < 4; sd2++) for (k2 = 0; k2 < SLOTS; k2++) {
        var pu = padUnit(sd2, padT(k2)), ppx = pu[0] * S - ps / 2, ppy = pu[1] * S - ps / 2;
        fr(ppx, ppy, ps, ps, 218, 255, 232); fr(ppx + ps * .2, ppy + ps * .2, ps * .6, ps * .6, 70, 205, 215);
      }
      x.fillStyle = rgb(215, 255, 235); x.beginPath();                                       // Pin-1-Dreieck
      x.moveTo(S * .016, S * .016); x.lineTo(S * .05, S * .016); x.lineTo(S * .016, S * .05); x.fill();
      x.strokeStyle = rgb(10, 20, 6); x.lineWidth = 1.6; x.strokeRect(.8, .8, S - 1.6, S - 1.6);   // Die-Kante
    }]);
    return steps;
  }

  /* ---- Gehäusepfad (Pin-1-Fase oben links) ---- */
  function bodyPath(x, b) {
    var c = b.s * .07, r = b.s * .022, X = b.x, Y = b.y, s = b.s;
    x.beginPath(); x.moveTo(X + c, Y); x.lineTo(X + s - r, Y); x.quadraticCurveTo(X + s, Y, X + s, Y + r);
    x.lineTo(X + s, Y + s - r); x.quadraticCurveTo(X + s, Y + s, X + s - r, Y + s); x.lineTo(X + r, Y + s);
    x.quadraticCurveTo(X, Y + s, X, Y + s - r); x.lineTo(X, Y + c); x.closePath();
  }

  /* ---- L: Deckel (Gehäuse in Dracula-Flächen + Lasermarke in gedämpfter Textfarbe) ---- */
  function planL(g, o) {
    var x = o.x, b = g.b, s = b.s, R = rng(4242), n;
    return [['L-grund', function () {
      x.clearRect(0, 0, g.W, g.H);
      bodyPath(x, b);
      var gr = x.createLinearGradient(b.x, b.y, b.x + s, b.y + s);
      gr.addColorStop(0, '#2B2D3A'); gr.addColorStop(1, '#1E1F28');
      x.fillStyle = gr; x.fill();
      x.save(); bodyPath(x, b); x.clip();
      for (n = 0; n < s * s / 38; n++) { // Füllstoff-Körnung
        x.fillStyle = R() < .5 ? 'rgba(248,248,242,' + (.015 + R() * .04) + ')' : 'rgba(10,10,16,' + (.1 + R() * .2) + ')';
        x.fillRect(b.x + R() * s, b.y + R() * s, 1 + (R() < .15 ? 1 : 0), 1);
      }
    }], ['L-marke', function () {
      var c = g.cav;
      x.strokeStyle = 'rgba(248,248,242,.06)'; x.lineWidth = 1; x.strokeRect(c.x + .5, c.y + .5, c.w - 1, c.h - 1);
      x.lineWidth = 1.5; x.strokeStyle = 'rgba(248,248,242,.14)';                            // Fasen-Kanten
      x.beginPath(); x.moveTo(b.x + s * .07, b.y + 1); x.lineTo(b.x + s - 2, b.y + 1); x.moveTo(b.x + 1, b.y + s * .07); x.lineTo(b.x + 1, b.y + s - 2); x.stroke();
      x.strokeStyle = 'rgba(0,0,0,.45)';
      x.beginPath(); x.moveTo(b.x + s - 1, b.y + 2); x.lineTo(b.x + s - 1, b.y + s - 1); x.lineTo(b.x + 2, b.y + s - 1); x.stroke();
      // Lasermarkierung
      var cx = b.x + s / 2, cy = b.y + s / 2;
      x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = 'rgba(248,248,242,.6)';
      var fs1 = Math.round(s * .17), fs2 = Math.max(7, s * .027), y1 = cy - s * .03, y2 = cy + s * .09;
      setFont(x, '800 ' + fs1 + 'px Archivo, "Helvetica Neue", Arial, sans-serif', (s * .006) + 'px', 'expanded');
      x.fillText('SP-17', cx, y1);
      var r1 = glyphBounds(x, 'SP-17', cx, s * .006);
      setFont(x, '500 ' + fs2 + 'px ' + MONO, '0.34em');
      x.fillText('STEFAN PAUN', cx, y2);
      var r2 = glyphBounds(x, 'STEFAN PAUN', cx, fs2 * .34);
      // Gravur im Finale: Grenzen zwischen den Buchstaben (Mitte der Lücke), damit jeder Buchstabe ganz erscheint
      g.engr = { r1: r1, r2: r2, top: y1 - fs1 * .62, split: ((y1 + fs1 * .5) + (y2 - fs2 * .7)) / 2, bot: y2 + fs2 * .8 };
      x.fillStyle = 'rgba(248,248,242,.42)';
      x.textAlign = 'left'; x.fillText('© 2026', c.x + s * .045, c.y + c.h - s * .05);
      var m = 11, ms = Math.max(2, s * .0068), dx = c.x + c.w - s * .045 - m * ms, dy = c.y + c.h - s * .045 - m * ms;   // Data-Matrix-Attrappe
      for (var a = 0; a < m; a++) for (var bb = 0; bb < m; bb++) {
        var on = a === m - 1 || bb === m - 1 ? ((a + bb) % 2 === 0 || a === m - 1 && bb === m - 1) : (a === 0 || bb === 0 ? true : R() < .5);
        if (on) x.fillRect(dx + a * ms, dy + bb * ms, ms - .5, ms - .5);
      }
      x.fillStyle = 'rgba(30,31,40,.8)';                                                     // Rauheit der Lasermarke
      for (n = 0; n < s * s / 60; n++) x.fillRect(c.x + R() * c.w, c.y + R() * c.h, 1, 1);
      var pr = s * .016, px = b.x + s * .115, py = b.y + s * .115;                           // Pin-1-Mulde
      var rg = x.createRadialGradient(px - pr * .3, py - pr * .3, 0, px, py, pr * 1.2);
      rg.addColorStop(0, '#121319'); rg.addColorStop(1, '#2E3040');
      x.fillStyle = rg; x.beginPath(); x.arc(px, py, pr, 0, 7); x.fill();
      x.strokeStyle = 'rgba(248,248,242,.2)'; x.lineWidth = 1; x.beginPath(); x.arc(px, py, pr, 0, 7); x.stroke();
      x.restore();
    }]];
  }

  /* ---- C: Gehäuse-Innenleben (Kavität, Paddle, Leadframe-Finger) ---- */
  function drawC(g, o) {
    var x = o.x, b = g.b, c = g.cav, d = g.die, R = rng(31), n;
    x.clearRect(0, 0, g.W, g.H);
    x.fillStyle = '#15161C'; x.fillRect(c.x, c.y, c.w, c.h);
    for (n = 0; n < c.w * c.h / 90; n++) { x.fillStyle = 'rgba(248,248,242,' + R() * .035 + ')'; x.fillRect(c.x + R() * c.w, c.y + R() * c.h, 1, 1); }
    var pd = Math.round(b.s * .035);                                                       // Paddle
    x.fillStyle = '#282A36'; x.fillRect(d.x - pd, d.y - pd, d.s + 2 * pd, d.s + 2 * pd);
    x.strokeStyle = 'rgba(248,248,242,.13)'; x.lineWidth = 1; x.strokeRect(d.x - pd + .5, d.y - pd + .5, d.s + 2 * pd - 1, d.s + 2 * pd - 1);
    var fw = Math.max(5, b.s * .017), tipL = d.x - b.x - b.s * .06 - g.rim, sd, k;
    for (sd = 0; sd < 4; sd++) for (k = 0; k < SLOTS; k++) {
      if (g.used[sd][k]) continue;                                                         // freie Finger (nicht belegt), Metall gedämpft
      var v = (sd % 2 === 0 ? d.y : d.x) + fingT(k) * d.s, fx, fy, fW, fH;
      if (sd === 0) { fx = c.x; fy = v - fw / 2; fW = tipL; fH = fw; }
      else if (sd === 2) { fx = c.x + c.w - tipL; fy = v - fw / 2; fW = tipL; fH = fw; }
      else if (sd === 1) { fx = v - fw / 2; fy = c.y; fW = fw; fH = tipL; }
      else { fx = v - fw / 2; fy = c.y + c.h - tipL; fW = fw; fH = tipL; }
      x.fillStyle = 'rgb(112,84,58)'; x.fillRect(fx, fy, fW, fH);
      x.fillStyle = 'rgba(255,214,170,.22)'; x.fillRect(fx, fy, sd % 2 === 0 ? fW : 1, sd % 2 === 0 ? 1 : fH);
    }
    x.globalCompositeOperation = 'destination-out'; x.fillStyle = '#000'; x.fillRect(d.x, d.y, d.s, d.s);   // Fenster für den Die
    x.globalCompositeOperation = 'source-over';
  }

  /* ---- T und D: Leiterbahnen, kodiert (R Deckung, G Deckung x Pin, B Deckung x Weg) ----
     Statisch: welcher Pin leuchtet, entscheidet der Shader über die Pin-Nummer. */
  function encPoly(x, po, tr, piece) {
    var gch = Math.round(255 * (tr.i + 1) / 16), acc = po.s0;
    x.lineWidth = po.w;
    for (var k = 1; k < po.pts.length; k++) {
      var a = po.pts[k - 1], b = po.pts[k], len = Math.hypot(b[0] - a[0], b[1] - a[1]), pcs = Math.max(1, Math.ceil(len / piece));
      for (var q = 0; q < pcs; q++) {
        var u0 = q / pcs, u1 = (q + 1) / pcs, sm = (acc + len * (u0 + u1) / 2) / tr.total;
        x.strokeStyle = 'rgb(255,' + gch + ',' + Math.round(clamp(sm, 0, 1) * 255) + ')';
        x.beginPath(); x.moveTo(a[0] + (b[0] - a[0]) * u0, a[1] + (b[1] - a[1]) * u0); x.lineTo(a[0] + (b[0] - a[0]) * u1, a[1] + (b[1] - a[1]) * u1); x.stroke();
      }
      acc += len;
    }
  }
  function encDot(x, pt, r, tr, sm) {
    x.fillStyle = 'rgb(255,' + Math.round(255 * (tr.i + 1) / 16) + ',' + Math.round(clamp(sm, 0, 1) * 255) + ')';
    x.beginPath(); x.arc(pt[0], pt[1], r, 0, 7); x.fill();
  }
  function prepEnc(o) {
    var x = o.x;
    x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = '#000'; x.fillRect(0, 0, o.c.width, o.c.height); x.restore();
    x.lineJoin = 'round'; x.lineCap = 'round'; x.globalCompositeOperation = 'source-over';
  }
  function planTD(g, T, D, traces) {
    var steps = [['T', function () {
      prepEnc(T);
      traces.forEach(function (tr) {
        encPoly(T.x, tr.polys[0], tr, 3); encPoly(T.x, tr.polys[1], tr, 3);
        encDot(T.x, tr.tip, Math.max(1.6, g.ww * 1.8), tr, (tr.polys[2].s0) / tr.total);
      });
    }], ['D', function () { prepEnc(D); }]];
    for (var k = 0; k < traces.length; k += 3) (function (k) {
      steps.push(['D', function () {
        traces.slice(k, k + 3).forEach(function (tr) {
          encPoly(D.x, tr.polys[3], tr, 1.5);
          encDot(D.x, tr.port, 1.8, tr, 1);
        });
      }]);
    })(k);
    return steps;
  }

  /* ======================================================================
     3. RENDERER: WebGL
     ====================================================================== */
  var VS = 'attribute vec2 a;varying vec2 v_uv;void main(){v_uv=vec2(a.x*.5+.5,.5-a.y*.5);gl_Position=vec4(a,0.,1.);}';
  var FS = [
    '#ifdef GL_FRAGMENT_PRECISION_HIGH', 'precision highp float;', '#else', 'precision mediump float;', '#endif',
    'varying vec2 v_uv;',
    'uniform sampler2D u_A,u_D,u_C,u_L,u_T;',
    'uniform vec2 u_size,u_anchor,u_view;',
    'uniform vec3 u_cam,u_light;',
    'uniform vec4 u_die,u_cav,u_body,u_blk[5];',
    'uniform float u_lift[5];',
    'uniform float u_pb[12];',
    'uniform float u_px,u_nofs,u_focus,u_lid,u_wire,u_ww,u_act,u_pulsePx,u_pulseAmp,u_total,u_test,u_zoom,u_engr;',
    'uniform vec2 u_wseg;',
    'uniform vec4 u_gb[4],u_ge,u_gy;',                 // Gravur: Buchstabengrenzen, Zeilen-Enden, Höhen
    'uniform float u_fin;',                            // 1 = Finale (Pins glühen hell, mit Hof)
    'uniform vec4 u_leg[6];',                          // Finale: Austritt der Beinchen am Gehäuserand (Pin 2i: xy, 2i+1: zw)
    'uniform vec4 u_sw;uniform vec2 u_sd;',            // Lichtkegel der Fahrt: Gewicht je Block (0..3 | u_sd.x = 4), u_sd.y = Stärke
    'const vec3 OR=vec3(1.,.722,.424);',              // Metall: Dracula Orange #FFB86C
    'const vec3 ORH=vec3(1.,.86,.70);',
    'float rm(vec2 p,vec4 r){vec2 q=step(r.xy,p)*step(p,r.xy+r.zw);return q.x*q.y;}',
    /* Lichtkegel: außerhalb des aktiven Blocks dunkel (30 %) und fast grau; a = Anteil 0..1 */
    'vec3 dm(vec3 c,float a){return mix(c,mix(c,vec3(dot(c,vec3(.299,.587,.114))),.75)*.3,a);}',
    'float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}',
    'float lamp(vec2 p){vec3 d=vec3(u_light.xy-p,u_light.z);return u_light.z*u_light.z/dot(d,d);}',
    /* Schillerfarben: Pink, Gelb, Grün, Cyan als Kreis */
    'vec3 pal(float t){t=fract(t)*4.;float f=fract(t);f=f*f*(3.-2.*f);',
    ' vec3 c0=vec3(1.,.475,.776),c1=vec3(.945,.98,.549),c2=vec3(.314,.98,.482),c3=vec3(.545,.914,.992);',
    ' if(t<1.)return mix(c0,c1,f);if(t<2.)return mix(c1,c2,f);if(t<3.)return mix(c2,c3,f);return mix(c3,c0,f);}',
    'float pinB(float id){float b=0.;for(int k=0;k<12;k++){b+=u_pb[k]*(1.-step(.5,abs(id-float(k))));}return b;}',
    /* Die: dünne Interferenz aus Schichtdicke x Lichtwinkel, oberste Lage Orange, Glanz */
    'vec3 die(vec2 pw,vec2 du,float lift){',
    ' vec3 a=texture2D(u_A,du).rgb;',
    ' float hl=texture2D(u_A,du-vec2(u_nofs,0.)).b,hr=texture2D(u_A,du+vec2(u_nofs,0.)).b;',
    ' float hu=texture2D(u_A,du-vec2(0.,u_nofs)).b,hd=texture2D(u_A,du+vec2(0.,u_nofs)).b;',
    ' vec3 n=normalize(vec3((hl-hr)*2.4,(hu-hd)*2.4,1.));',
    ' vec3 Lv=normalize(vec3(u_light.xy-pw,u_light.z));',
    ' float ndl=dot(n,Lv),ci=clamp(ndl,0.,1.),dl=max(ndl,0.);',
    ' float d=70.+a.r*640.;',
    ' float ct=sqrt(max(1.-(1.-ci*ci)/2.1316,0.));',
    ' vec3 film=mix(vec3(.60,.61,.68),pal(2.92*d*ct/560.),(.3+.12*lift)*(1.-.35*a.r));',
    ' float M=a.g,lf=lamp(pw);',
    ' vec3 c=film*(.16+.8*M)*(.2+.9*dl*lf);',
    ' c=mix(vec3(.098,.102,.129)*(.75+.5*lf),c,.35+.65*M);',
    ' float top=smoothstep(.74,.80,a.b)*smoothstep(.95,.99,a.g);',
    ' c=mix(c,OR*(.26+.9*dl*lf),top*.88);',
    ' vec3 H=normalize(Lv+vec3(0.,0.,1.));',
    ' float nh=max(dot(n,H),0.);',
    ' c+=vec3(1.,.96,.92)*(pow(nh,70.)*.45+pow(nh,12.)*.06)*(.12+.88*M);',
    ' return c;}',
    /* Leiterbahn aus T oder D: Pin-Nummer und Weg aus der Kodierung */
    'vec4 trc(vec3 t,float lf,float sp){',
    ' float cov=t.r;if(cov<.004)return vec4(0.);',
    ' float id=t.g/cov*16.-1.,s=t.b/cov;',
    ' float brt=clamp(pinB(id),0.,1.);',
    ' vec3 col=OR*(.56+.42*lf)*(1.-.35*u_focus*(1.-brt));',
    ' col=mix(col,ORH*(.95+.15*lf),brt*.85);',
    ' col=mix(col,vec3(1.,.95,.86)*(1.05+.2*lf),brt*u_fin*.6);',
    ' if(abs(id-u_act)<.5&&u_pulseAmp>.01){float pf=exp(-pow((s*u_total-u_pulsePx)/16.,2.));col=mix(col,vec3(.973,.973,.949),pf*u_pulseAmp);}',
    ' return vec4(dm(col,sp*(1.-clamp(brt*2.,0.,1.))),clamp(cov,0.,1.));}',
    /* Bonddraht: nächster Draht der Seite analytisch, scharf in jeder Nähe; Pin-Nummer aus T an der Finger-Spitze */
    'vec4 wire(vec2 pw,float lf,float sp){',
    ' if(u_wire<.001)return vec4(0.);',
    ' vec2 du=(pw-u_die.xy)/u_die.z,q=du-.5;',
    ' float sw=0.,fl=0.;',
    ' if(abs(q.y)>abs(q.x)){sw=1.;fl=step(0.,q.y);}else{fl=step(0.,q.x);}',
    ' vec2 av=sw>.5?du.yx:du;av.x=mix(av.x,1.-av.x,fl);',
    ' float tipD=u_body.w,ap=.027;',
    ' if(av.x<-tipD-.03||av.x>ap+.03)return vec4(0.);',
    ' float tau=clamp((ap-av.x)/(ap+tipD),0.,1.);',
    ' float vp=(av.y+.035*tau)/(1.+.07*tau);',
    ' float k=clamp(floor((vp-.14)/.09+.5),0.,8.);',
    ' vp=.14+.09*k;float vt=.5+(vp-.5)*1.07;',
    ' vec2 P=vec2(ap,vp),Q=vec2(-tipD,vt);',
    ' vec2 ts=vec2(-tipD-.012,vt);ts.x=mix(ts.x,1.-ts.x,fl);if(sw>.5)ts=ts.yx;',
    ' vec3 tt=texture2D(u_T,(u_die.xy+ts*u_die.z)/u_size).rgb;',
    ' float real=step(.35,tt.r),id=real>.5?tt.g/tt.r*16.-1.:-9.;',
    ' vec2 E=P+(Q-P)*u_wire,pa=av-P,ba=E-P;',
    ' float h=clamp(dot(pa,ba)/max(dot(ba,ba),1e-9),0.,1.);',
    ' float dw=length(pa-ba*h)*u_die.z,aa=u_px*.8,hw=max(u_ww*.5,aa*.6);',
    ' float cov=1.-smoothstep(hw-aa,hw+aa,dw);',
    ' float rb=u_ww*1.5,db=length(av-P)*u_die.z,dt=length(av-Q)*u_die.z;',
    ' cov=max(cov,1.-smoothstep(rb-aa,rb+aa,db));',
    ' cov=max(cov,(1.-smoothstep(rb*.75-aa,rb*.75+aa,dt))*step(.999,u_wire));',
    ' if(cov<.003)return vec4(0.);',
    ' float x=clamp(dw/max(hw,1e-3),0.,1.),sh=sqrt(1.-x*x);',
    ' float b=max(real>.5?clamp(pinB(id),0.,1.):0.,u_test);',
    ' vec3 col=OR*(real>.5?1.:.62)*(.40+.6*sh*(.45+.7*lf));',
    ' col+=vec3(1.,.93,.82)*pow(sh,8.)*.3*lf;',
    ' col=mix(col,ORH,b*.8);',
    ' if(real>.5&&abs(id-u_act)<.5&&u_pulseAmp>.01){float s=u_wseg.x+(1.-h*u_wire)*u_wseg.y;float pf=exp(-pow((s*u_total-u_pulsePx)/16.,2.));col=mix(col,vec3(.973,.973,.949),pf*u_pulseAmp);}',
    ' return vec4(dm(col,sp*(1.-clamp(b*2.,0.,1.))),cov);}',
    /* Gravur (Finale): die Lasermarke des Deckels entsteht Zeile für Zeile, Buchstabe für Buchstabe von links.
       u_engr 0..2 (2 = fertig). Jeder Buchstabe erscheint als Ganzes (kurz orange glühend), nie angeschnitten:
       welcher Buchstabe ein Bildpunkt ist, sagen die gemessenen Grenzen u_gb (Zeile 1: [0], Zeile 2: [1],[2],[3].xy).
       Noch nicht gravierte Stellen zeigen den Deckelgrund; Maske = Tinte heller als der Grund (keine Kantenreste). */
    'vec3 engr(vec3 c,vec2 q){',
    ' if(u_engr>1.99||q.y<u_gy.x||q.y>u_gy.z)return c;',
    ' float row=step(u_gy.y,q.y),pad=u_body.z*.02;',
    ' if(q.x<mix(u_ge.x,u_ge.z,row)-pad||q.x>mix(u_ge.y,u_ge.w,row)+pad)return c;',
    ' vec4 X=vec4(q.x);',
    ' float i0=dot(step(u_gb[0],X),vec4(1.));',
    ' float i1=dot(step(u_gb[1],X),vec4(1.))+dot(step(u_gb[2],X),vec4(1.))+dot(step(u_gb[3].xy,X.xy),vec2(1.));',
    ' float a=clamp(clamp(u_engr-row,0.,1.)*mix(5.,11.,row)-mix(i0,i1,row),0.,1.);',
    ' float s=u_body.z;',
    ' vec3 b=mix(vec3(.169,.176,.227),vec3(.118,.122,.157),clamp((q.x-u_body.x+q.y-u_body.y)/(2.*s),0.,1.));',
    ' float m=smoothstep(.012,.07,dot(c-b,vec3(.333)));',
    ' return mix(c,b,m*(1.-a))+vec3(1.,.72,.42)*m*sin(3.14159*a)*.9;}',
    'void main(){',
    ' vec2 ps=v_uv*u_view;',
    ' vec2 pw=u_cam.xy+(ps-u_anchor)/u_cam.z;',                        // Bildpunkt -> Welt (Kamera)
    ' vec2 uv=pw/u_size;',
    ' float inW=step(0.,uv.x)*step(uv.x,1.)*step(0.,uv.y)*step(uv.y,1.);',   // außerhalb der Welt (Finale-Rand): keine Textur
    ' float lf=lamp(pw);',
    ' float lift=0.;',
    ' for(int i=0;i<5;i++){lift+=rm(pw,u_blk[i])*u_lift[i];}',
    ' float fac=(1.-.5*u_focus*(1.-lift))*(1.+.25*lift);',
    /* Lichtkegel der Fahrt: Abstand zum Blockrand in CSS-Pixeln; innen hell (weiche Kante), außen gedimmt; Rahmen knapp außerhalb */
    ' float sp=0.,fr=0.;',
    ' if(u_sd.y>.001){float inb=0.;for(int i=0;i<5;i++){float w=i==0?u_sw.x:i==1?u_sw.y:i==2?u_sw.z:i==3?u_sw.w:u_sd.x;if(w>.001){vec4 r=u_blk[i];',
    '  vec2 dd=max(r.xy-pw,pw-r.xy-r.zw);float sd=max(dd.x,dd.y)*u_cam.z;',
    '  inb+=w*(1.-smoothstep(-1.5,1.5,sd));float e=abs(sd-2.5);fr+=w*(1.-smoothstep(.6,1.3,e)+.3*exp(-max(sd-2.5,0.)/7.)*step(0.,sd));}}',
    '  sp=u_sd.y*(1.-clamp(inb,0.,1.));fr*=u_sd.y;}',
    ' vec4 under=vec4(0.);',
    ' float inDie=rm(pw,u_die);',
    ' vec2 du=(pw-u_die.xy)/u_die.z;',
    ' if(inDie>.5){under=vec4(dm(die(pw,du,lift)*fac,sp),1.);',
    '  if(u_test>.001){vec2 gq=fract(du*32.);float gl=max(step(gq.x,.05),step(gq.y,.05));float ch=mod(floor(du.x*32.)+floor(du.y*32.),2.);',
    '   under.rgb=mix(under.rgb,vec3(.314,.98,.482),u_test*(.42*gl+.08*ch));}',
    ' }',
    ' vec4 c=texture2D(u_C,uv)*inW;',
    ' vec2 dq=min(pw-u_cav.xy,u_cav.xy+u_cav.zw-pw);',
    ' float ao=mix(.5,1.,smoothstep(0.,16.,min(dq.x,dq.y)));',
    ' c.rgb=dm(c.rgb*(.5+.85*lf)*ao,sp);',
    ' under=c+(1.-c.a)*under;',
    ' vec4 tr=inDie>.5?trc(texture2D(u_D,du).rgb,lf,sp):trc(texture2D(u_T,uv).rgb*inW,lf,sp);',
    ' under=vec4(tr.rgb,1.)*tr.a+under*(1.-tr.a);',
    ' float inCav=rm(pw,u_cav);',
    ' if(inCav>.5){vec4 w=wire(pw,lf,sp);under=vec4(w.rgb,1.)*w.a+under*(1.-w.a);}',
    /* Deckel: Rand bleibt, die Platte über der Kavität hebt sich, Schatten darunter */
    ' float eu=u_lid;',
    ' vec4 o=under;',
    ' if(eu>.0005&&inCav>.5){vec2 so=vec2(.03,.055)*u_body.z*eu;float bl=2.+.1*u_body.z*eu;vec2 qq=pw-so;',
    '  vec2 dd=max(u_cav.xy-qq,qq-u_cav.xy-u_cav.zw);float sm=1.-smoothstep(-bl,bl,max(dd.x,dd.y));',
    '  o.rgb*=1.-sm*.7*(1.-eu);}',
    ' vec4 L=texture2D(u_L,uv)*inW;L.rgb=dm(L.rgb*(.45+.9*lf),sp);',
    ' if(inCav<.5){o=L+(1.-L.a)*o;if(tr.a>0.)o=vec4(tr.rgb,1.)*tr.a+o*(1.-tr.a);}',
    ' if(eu<.9995){',
    '  vec2 pc=u_cav.xy+u_cav.zw*.5;float sc=1.+.2*eu;vec2 off=vec2(-.02,-.3)*u_body.z*eu;',
    '  vec2 q=pc+(pw-pc-off)/sc;',
    '  float pa=1.-smoothstep(.35,.8,eu);',
    /* Schlagschatten der Platte (auch über den Seitengrund) */
    '  if(eu>.0005){vec2 qs=pc+(pw-pc-off-vec2(.02,.07)*u_body.z*eu)/sc;vec2 ds=max(u_cav.xy-qs,qs-u_cav.xy-u_cav.zw);',
    '   float bs=3.+.06*u_body.z*eu;float sa=(1.-smoothstep(-bs,bs,max(ds.x,ds.y)))*.5*pa*smoothstep(0.,.25,eu);',
    '   o=o*(1.-sa)+vec4(0.,0.,0.,sa);}',
    /* Kante der Platte: unter der Oberseite sichtbar, solange sie sich hebt */
    '  vec2 q2=pc+(pw-pc-off-vec2(0.,.022*u_body.z*eu))/sc;',
    '  if(eu>.0005&&rm(q,u_cav)<.5&&rm(q2,u_cav)>.5){vec4 Wl=vec4(vec3(.12,.12,.16)*(.6+.7*lamp(q2)),1.)*pa;o=Wl+(1.-Wl.a)*o;}',
    '  if(rm(q,u_cav)>.5){vec4 P=texture2D(u_L,q/u_size);P.rgb=engr(P.rgb,q);P.rgb*=(.45+.9*lamp(q));',
    '   vec2 e=min(q-u_cav.xy,u_cav.xy+u_cav.zw-q)*sc*u_cam.z;float ed=min(e.x,e.y);',
    '   P.rgb+=vec3(.97,.97,.95)*(1.-smoothstep(0.,1.6,ed))*.4*step(.0005,eu)*P.a;',
    '   P*=pa;',
    '   o=P+(1.-P.a)*o;}',
    ' }',
    /* Finale: Lichthof um jedes leuchtende Beinchen (Pin-Welle), dort, wo es aus dem Gehäuse tritt */
    ' if(u_fin>.5){float hr=u_body.z*.055,hg=0.;',
    '  for(int k=0;k<6;k++){vec4 L=u_leg[k];vec2 d1=pw-L.xy,d2=pw-L.zw;',
    '   hg+=u_pb[2*k]*exp(-dot(d1,d1)/(hr*hr));if(k<5)hg+=u_pb[2*k+1]*exp(-dot(d2,d2)/(hr*hr));}',
    '  hg=clamp(hg,0.,1.);vec3 hc=mix(ORH,vec3(1.,.97,.9),hg*hg);',
    '  o=o+vec4(hc*hg*.85,hg*.85)*(1.-o.a);o.rgb+=hc*hg*.35*o.a;}',
    /* Rahmen in Lila (#BD93F9) um den aktiven Block, mit weichem Schein nach außen */
    ' if(fr>.002){fr=clamp(fr,0.,1.);o=vec4(vec3(.741,.576,.976)*fr,fr)+o*(1.-fr);}',
    /* Nah dran: Ränder weich in den Seitengrund auslaufen lassen */
    ' if(u_zoom>.001){vec2 e=min(ps,u_view-ps);float vg=smoothstep(0.,56.,min(e.x,e.y));o*=mix(1.,vg,u_zoom);}',
    ' o.rgb+=(hash(ps+1.7)-.5)/200.*o.a;',
    ' gl_FragColor=o;',
    '}'
  ].join('\n');

  /* Zweistufig: GLRenderer() legt den Kontext an und stößt das Übersetzen der
     Shader nur an; finish() holt das Ergebnis ab. Dazwischen zeichnet der Aufbau
     die Texturen, mit KHR_parallel_shader_compile übersetzt der GPU-Prozess
     währenddessen im Hintergrund, ohne den Hauptthread zu blockieren. */
  function GLRenderer(cv) {
    var gl, par, vs, fs, pr;
    try { gl = cv.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: true }); } catch (e) { }
    if (!gl) return null;
    function sh(t, src) { var s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); return s; }
    return {
      kind: 'webgl', pending: true,
      compile: function () {
        par = gl.getExtension('KHR_parallel_shader_compile');
        vs = sh(gl.VERTEX_SHADER, VS); fs = sh(gl.FRAGMENT_SHADER, FS);
        pr = gl.createProgram(); gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.linkProgram(pr);
      },
      ready: function () { return !par || !!gl.getProgramParameter(pr, par.COMPLETION_STATUS_KHR) || gl.isContextLost(); },
      finish: function () { return glFinish(gl, pr, vs, fs); }
    };
  }
  function glFinish(gl, pr, vs, fs) {
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) {
      [vs, fs].forEach(function (s) { if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.warn('die.js Shader:', gl.getShaderInfoLog(s)); });
      return { failed: true };
    }
    gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    var al = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(al); gl.vertexAttribPointer(al, 2, gl.FLOAT, false, 0, 0);
    var U = {}, names = ['u_A', 'u_D', 'u_C', 'u_L', 'u_T'], tex = {};
    names.concat(['u_size', 'u_anchor', 'u_cam', 'u_light', 'u_die', 'u_cav', 'u_body', 'u_blk', 'u_lift', 'u_pb', 'u_px', 'u_nofs', 'u_focus',
      'u_lid', 'u_wire', 'u_ww', 'u_act', 'u_pulsePx', 'u_pulseAmp', 'u_total', 'u_test', 'u_zoom', 'u_wseg', 'u_view', 'u_engr', 'u_gb', 'u_ge', 'u_gy', 'u_fin', 'u_leg', 'u_sw', 'u_sd']).forEach(function (n) { U[n] = gl.getUniformLocation(pr, n); });
    names.forEach(function (n, k) {
      var t = gl.createTexture(); tex[n] = t; gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.uniform1i(U[n], k);
    });
    gl.clearColor(0, 0, 0, 0);
    var pb = new Float32Array(12);
    return {
      kind: 'webgl',
      isLost: function () { return gl.isContextLost(); },
      upload: function (name, src, premult, mip) {
        gl.activeTexture(gl.TEXTURE0 + names.indexOf(name)); gl.bindTexture(gl.TEXTURE_2D, tex[name]);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !!premult);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
        if (mip) {                                             // Die-Texturen: Zweierpotenz, Mipmaps gegen Flimmern in der Totalen
          gl.generateMipmap(gl.TEXTURE_2D);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        }
      },
      draw: function (g, s) {
        var V = s.view;                                        // Bildfläche: #chip (Welt = Bild) oder #kchip (Finale)
        gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform2f(U.u_size, g.W, g.H); gl.uniform2f(U.u_view, V.W, V.H); gl.uniform2f(U.u_anchor, V.ax, V.ay);
        gl.uniform3f(U.u_cam, s.cam.x, s.cam.y, s.cam.z);
        gl.uniform1f(U.u_px, 1 / (s.cam.z * V.dpr));
        gl.uniform1f(U.u_nofs, Math.max(1 / g.NA, 1 / (g.die.s * V.dpr * s.cam.z)));
        gl.uniform4f(U.u_die, g.die.x, g.die.y, g.die.s, g.die.s);
        gl.uniform4f(U.u_cav, g.cav.x, g.cav.y, g.cav.w, g.cav.h);
        gl.uniform4f(U.u_body, g.b.x, g.b.y, g.b.s, g.tipD);
        var bl = [];
        DIE_BLOCKS.forEach(function (b) { bl.push(g.die.x + b.x * g.die.s, g.die.y + b.y * g.die.s, b.w * g.die.s, b.h * g.die.s); });
        gl.uniform4fv(U.u_blk, bl);
        gl.uniform1fv(U.u_lift, s.lift);
        for (var k = 0; k < 12; k++) pb[k] = s.pinB[k] || 0;
        gl.uniform1fv(U.u_pb, pb);
        gl.uniform1f(U.u_focus, s.focus); gl.uniform1f(U.u_lid, s.lid); gl.uniform1f(U.u_wire, s.wire); gl.uniform1f(U.u_ww, g.ww);
        gl.uniform1f(U.u_act, s.act); gl.uniform2f(U.u_wseg, s.wseg[0], s.wseg[1]);
        gl.uniform1f(U.u_pulsePx, s.pulsePx); gl.uniform1f(U.u_pulseAmp, s.pulseAmp); gl.uniform1f(U.u_total, s.total);
        gl.uniform3f(U.u_light, s.light[0], s.light[1], s.light[2]);
        gl.uniform4f(U.u_sw, s.sw[0], s.sw[1], s.sw[2], s.sw[3]); gl.uniform2f(U.u_sd, s.sw[4], s.spot);
        gl.uniform1f(U.u_test, s.test); gl.uniform1f(U.u_zoom, s.zoom); gl.uniform1f(U.u_engr, s.engr); gl.uniform1f(U.u_fin, s.fin);
        if (g.engr && !g.engrSet) {                            // Gravur-Grenzen ändern sich nur mit der Geometrie
          var e = g.engr, gb = new Float32Array(16).fill(1e6);
          e.r1.b.slice(0, 4).forEach(function (v, k) { gb[k] = v; });
          e.r2.b.slice(0, 10).forEach(function (v, k) { gb[4 + k] = v; });
          gl.uniform4fv(U.u_gb, gb); gl.uniform4f(U.u_ge, e.r1.l, e.r1.r, e.r2.l, e.r2.r); gl.uniform4f(U.u_gy, e.top, e.split, e.bot, 0);
          var lg = new Float32Array(24);
          (s.legs || []).forEach(function (L, k) { if (L && k < 12) { lg[2 * k] = L[0]; lg[2 * k + 1] = L[1]; } });
          gl.uniform4fv(U.u_leg, lg);
          g.engrSet = true;
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    };
  }

  /* ======================================================================
     3b. RENDERER: Canvas 2D (Rückfall ohne WebGL): keine Kamera, Deckel zu/offen
     ====================================================================== */
  var PAL = [[255, 121, 198], [241, 250, 140], [80, 250, 123], [139, 233, 253]];
  function palAt(t, out) {
    t = (t - Math.floor(t)) * 4; var i0 = t | 0, f = t - i0; f = f * f * (3 - 2 * f);
    var a = PAL[i0], b = PAL[(i0 + 1) % 4];
    for (var ch = 0; ch < 3; ch++) out[ch] = (a[ch] + (b[ch] - a[ch]) * f) / 255;
  }
  function metalCss(br, a, dk) {                              // dk: Lichtkegel, 0..1 abgedunkelt und grau (wie dm im Shader)
    var f = .66 + .34 * br, c = [METAL[0] * f, METAL[1] * f + 36 * br, METAL[2] * f + 70 * br];
    if (dk > 0) { var l = .299 * c[0] + .587 * c[1] + .114 * c[2]; c = c.map(function (v) { return v + ((v + (l - v) * .75) * .3 - v) * dk; }); }
    return 'rgba(' + Math.round(c[0]) + ',' + Math.round(c[1]) + ',' + Math.round(c[2]) + ',' + a + ')';
  }
  function Canvas2DRenderer(cv) {
    var x = cv.getContext('2d');
    if (!x) return null;
    var tex = {}, bakes = null;
    var LAMPS = [[.2, .25], [.8, .75]];
    /* CPU-Beleuchtung der Die-Daten für zwei feste Lampenpositionen, in Zeilenbändern
       (Arbeitsschritte für den gestückelten Aufbau). Ergebnis landet in out[0..1]. */
    function bakePlan(g, Ac, out) {
      var d = g.dpr, n = Math.round(g.die.s * d);
      var src = null, steps = [], BAND = 40;
      steps.push(['bake-lesen', function () {                  // Die-Daten einmal auf Bildschirmauflösung verkleinern und lesen
        var sm = document.createElement('canvas'); sm.width = sm.height = n;
        var sx = sm.getContext('2d', { willReadFrequently: true });
        sx.imageSmoothingEnabled = true; sx.imageSmoothingQuality = 'high'; sx.drawImage(Ac, 0, 0, n, n);
        src = sx.getImageData(0, 0, n, n).data;
      }]);
      LAMPS.forEach(function (lp, li) {
        var lamp = [g.b.x + g.b.s * lp[0], g.b.y + g.b.s * lp[1], g.b.s * .6], cv2 = null, ox = null, im = null;
        for (var y0 = 1; y0 < n - 1; y0 += BAND) (function (y0) {
          steps.push(['bake' + li, function () {
            if (!im) { cv2 = document.createElement('canvas'); cv2.width = cv2.height = n; ox = cv2.getContext('2d'); im = ox.createImageData(n, n); }
            bakeRows(g, lamp, src, im.data, n, y0, Math.min(n - 1, y0 + BAND));
          }]);
        })(y0);
        steps.push(['bake' + li, function () { ox.putImageData(im, 0, 0); out[li] = cv2; }]);
      });
      return steps;
    }
    function bakeRows(g, lamp, src, o, n, yA, yB) {
      var d = g.dpr, lz = lamp[2], pc = [0, 0, 0], NEU = [.60, .61, .68], BG = [.098, .102, .129], OR = [1, .722, .424];
      for (var yy = yA; yy < yB; yy++) for (var xx = 1; xx < n - 1; xx++) {
        var k = (yy * n + xx) * 4, hl = src[k - 4 + 2], hr = src[k + 4 + 2], hu = src[k - n * 4 + 2], hd = src[k + n * 4 + 2];
        var nx = (hl - hr) / 255 * 2.4, ny = (hu - hd) / 255 * 2.4, il = 1 / Math.sqrt(nx * nx + ny * ny + 1);
        var lx = lamp[0] - (g.die.x + xx / d), ly = lamp[1] - (g.die.y + yy / d), ll = Math.sqrt(lx * lx + ly * ly + lz * lz);
        var ndl = (nx * il * lx + ny * il * ly + il * lz) / ll, ci = clamp(ndl, 0, 1), T = src[k] / 255, M = src[k + 1] / 255, B = src[k + 2] / 255;
        var ct = Math.sqrt(Math.max(1 - (1 - ci * ci) / 2.1316, 0)), dl = Math.max(ndl, 0), lf = lz * lz / (ll * ll);
        palAt(2.92 * (70 + T * 640) * ct / 560, pc);
        var sat = .3 * (1 - .35 * T), kk = (.16 + .8 * M) * (.24 + 1.0 * dl * lf), mm = .35 + .65 * M;
        var top = sstep(.74, .80, B) * sstep(.95, .99, M) * .88;
        for (var ch = 0; ch < 3; ch++) {
          var f = (NEU[ch] + (pc[ch] - NEU[ch]) * sat) * kk, base = BG[ch] * (.75 + .5 * lf);
          f = base + (f - base) * mm;
          f = f + (OR[ch] * (.3 + .95 * dl * lf) - f) * top;
          o[k + ch] = clamp(f * 255, 0, 255);
        }
        o[k + 3] = 255;
      }
    }
    function runAll(steps) { steps.forEach(function (st2) { st2[1](); }); }
    function holePath(g, p) {
      var c = g.cav, hw = c.w / 2 * p * 1.02, hh = c.h / 2 * p * 1.02, cx = c.x + c.w / 2, cy = c.y + c.h / 2, rr = Math.min(hw, hh) * .35 * (1 - p);
      x.moveTo(cx - hw + rr, cy - hh); x.arcTo(cx + hw, cy - hh, cx + hw, cy + hh, rr); x.arcTo(cx + hw, cy + hh, cx - hw, cy + hh, rr);
      x.arcTo(cx - hw, cy + hh, cx - hw, cy - hh, rr); x.arcTo(cx - hw, cy - hh, cx + hw, cy - hh, rr); x.closePath();
    }
    function seg(a, b, f) { x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f); x.stroke(); }
    return {
      kind: '2d',
      isLost: function () { return false; },
      upload: function (name, src) { tex[name] = { c: src }; if (name === 'u_A') bakes = null; },
      plan: function (g, Ac, out) { return bakePlan(g, Ac, out); },
      setBakes: function (b) { bakes = b && b[0] && b[1] ? b : null; },
      draw: function (g, s, traces) {
        if (!bakes) { var b = []; runAll(bakePlan(g, tex.u_A.c, b)); bakes = b; }
        x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, cv.width, cv.height);
        x.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
        var mix = clamp((s.lx + 1) / 2 * .6 + (s.ly + 1) / 2 * .4, 0, 1), d = g.die;
        x.imageSmoothingEnabled = true;
        x.globalAlpha = 1; x.drawImage(bakes[0], d.x, d.y, d.s, d.s);
        x.globalAlpha = mix; x.drawImage(bakes[1], d.x, d.y, d.s, d.s); x.globalAlpha = 1;
        DIE_BLOCKS.forEach(function (b, bi) { // Block heben / übrige abdunkeln
          var rx = d.x + b.x * d.s, ry = d.y + b.y * d.s;
          x.fillStyle = 'rgba(25,26,33,' + (.5 * s.focus * (1 - s.lift[bi])).toFixed(3) + ')'; x.fillRect(rx, ry, b.w * d.s, b.h * d.s);
          if (s.lift[bi] > .01) { x.fillStyle = 'rgba(248,248,242,' + (.1 * s.lift[bi]).toFixed(3) + ')'; x.fillRect(rx, ry, b.w * d.s, b.h * d.s); }
        });
        var sp = s.spot > .001 ? s.spot : 0;
        function spotDim(fn) {                                 // Lichtkegel: alles Gezeichnete außer den Blöcken (nach Gewicht) auf 30 %
          x.save(); fn(); x.globalCompositeOperation = 'source-atop';
          x.fillStyle = 'rgba(25,26,33,' + (.7 * sp).toFixed(3) + ')'; x.beginPath(); x.rect(0, 0, g.W, g.H);
          DIE_BLOCKS.forEach(function (b, bi) { if (s.sw[bi] > .001) x.rect(d.x + b.x * d.s, d.y + b.y * d.s, b.w * d.s, b.h * d.s); });
          x.fill('evenodd');
          DIE_BLOCKS.forEach(function (b, bi) {
            var w = s.sw[bi]; if (w > .001 && w < .999) { x.fillStyle = 'rgba(25,26,33,' + (.7 * sp * (1 - w)).toFixed(3) + ')'; x.fillRect(d.x + b.x * d.s, d.y + b.y * d.s, b.w * d.s, b.h * d.s); }
          });
          x.restore();
        }
        if (sp) spotDim(function () { x.beginPath(); x.rect(d.x, d.y, d.s, d.s); x.clip(); });
        if (s.test > .01) { // Testmuster über dem Die
          x.strokeStyle = 'rgba(80,250,123,' + (.3 * s.test).toFixed(3) + ')'; x.lineWidth = 1; x.beginPath();
          for (var gq = 0; gq <= 32; gq++) { var gp = d.s * gq / 32; x.moveTo(d.x + gp, d.y); x.lineTo(d.x + gp, d.y + d.s); x.moveTo(d.x, d.y + gp); x.lineTo(d.x + d.s, d.y + gp); }
          x.stroke();
        }
        x.drawImage(tex.u_C.c, 0, 0, g.W, g.H);
        if (sp) spotDim(function () { x.beginPath(); x.rect(0, 0, g.W, g.H); x.rect(d.x, d.y, d.s, d.s); x.clip('evenodd'); });
        x.lineJoin = 'round'; x.lineCap = 'round';
        traces.forEach(function (tr, ti) {
          var br = s.pinB[tr.i] || 0;
          x.strokeStyle = metalCss(br, 1, sp * (1 - clamp(br * 2, 0, 1)));
          [0, 1, 3].forEach(function (q) { var po = tr.polys[q]; x.lineWidth = po.w; strokePoly(x, po.pts); });
          if (s.wire > .001) { var w = tr.polys[2].pts; x.lineWidth = g.ww; seg(w[1], w[0], s.wire); }
          if (ti === s.activeIdx && s.pulseAmp > .05) { // Puls als helles Teilstück
            x.strokeStyle = 'rgba(248,248,242,' + Math.min(1, s.pulseAmp) + ')';
            tr.polys.forEach(function (po) {
              var acc = po.s0;
              for (var k = 1; k < po.pts.length; k++) {
                var a = po.pts[k - 1], bb = po.pts[k], len = Math.hypot(bb[0] - a[0], bb[1] - a[1]);
                if (acc + len > s.pulsePx - 14 && acc < s.pulsePx + 14) { x.lineWidth = po.w; x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(bb[0], bb[1]); x.stroke(); }
                acc += len;
              }
            });
          }
        });
        if (s.wire > .001) {
          x.strokeStyle = metalCss(s.test, .62, sp); x.lineWidth = g.ww;
          g.dummy.forEach(function (w) { seg(w[1], w[0], s.wire); });
        }
        var p = s.lid;  // Deckel: Fenster wächst mit dem Scrollen
        if (p < .999) {
          x.save(); x.beginPath(); x.rect(0, 0, g.W, g.H); if (p > .001) holePath(g, p);
          x.clip('evenodd'); x.drawImage(tex.u_L.c, 0, 0, g.W, g.H); x.restore();
          if (p > .001) { x.strokeStyle = 'rgba(248,248,242,.45)'; x.lineWidth = 1.5; x.beginPath(); holePath(g, p); x.stroke(); }
        } else {
          x.save(); x.beginPath(); x.rect(0, 0, g.W, g.H); x.rect(g.cav.x, g.cav.y, g.cav.w, g.cav.h);
          x.clip('evenodd'); x.drawImage(tex.u_L.c, 0, 0, g.W, g.H); x.restore();
          if (sp) spotDim(function () {                          // Gehäuserand: nur der Körper, die Beinchen färbt metalCss
            x.beginPath(); x.rect(g.b.x, g.b.y, g.b.s, g.b.s); x.rect(g.cav.x, g.cav.y, g.cav.w, g.cav.h); x.clip('evenodd');
          });
        }
        if (sp) DIE_BLOCKS.forEach(function (b, bi) {          // Rahmen in Lila um den aktiven Block, weicher Schein
          var w = sp * s.sw[bi]; if (w < .01) return;
          x.save(); x.strokeStyle = 'rgba(189,147,249,' + w.toFixed(3) + ')'; x.lineWidth = 1.75;
          x.shadowColor = 'rgba(189,147,249,' + (.6 * w).toFixed(3) + ')'; x.shadowBlur = 8;
          x.strokeRect(d.x + b.x * d.s - 2.5, d.y + b.y * d.s - 2.5, b.w * d.s + 5, b.h * d.s + 5); x.restore();
        });
      }
    };
  }
  function strokePoly(x, pts) {
    x.beginPath(); x.moveTo(pts[0][0], pts[0][1]);
    for (var k = 1; k < pts.length; k++) x.lineTo(pts[k][0], pts[k][1]);
    x.stroke();
  }

  /* ======================================================================
     4. AUFBAU / NEUMESSEN
     ====================================================================== */
  var R = null, traces = [], texC = null, built = false;

  /* Der Aufbau ist eine Liste kleiner Arbeitsschritte [Name, Funktion]. Ein Lauf
     arbeitet höchstens BUDGET ms und gibt dann den Hauptthread frei (nächster
     Task über MessageChannel), damit Eingaben, Text und Layout nie länger als
     ein paar Millisekunden warten. Erst der letzte Schritt tauscht Geometrie
     und Texturen auf einmal aus; bis dahin bleibt das Alte (oder das SVG) stehen.
     Rückgabe eines Schritts: false = abbrechen (SVG bleibt), WAIT = später noch einmal. */
  var BUDGET = 6, WAIT = {}, job = 0;
  var yieldTask = (function () {
    if (typeof MessageChannel === 'undefined') return function (f) { setTimeout(f, 0); };
    var ch = new MessageChannel(), q = [];
    ch.port1.onmessage = function () { var f = q.shift(); if (f) f(); };
    return function (f) { q.push(f); ch.port2.postMessage(0); };
  })();

  function plan() {
    var c = {}, steps = [];
    function more(list) { steps.splice.apply(steps, [k + 1, 0].concat(list)); }
    var k = -1;
    steps.push(['messen', function () {
      c.g = measure();
      if (!c.g) return false;
      c.traces = c.g.pins.map(function (p) { return buildTrace(c.g, p); }).sort(function (a, b) { return a.i - b.i; });
    }]);
    // Kontext erst nach den Die-Daten anlegen: beim Laden ist der GPU-Prozess beschäftigt,
    // getContext() wartet dann synchron auf ihn (kalt gemessen: früh 10–33 ms, später meist 5–21 ms)
    var mkR = ['renderer', function () {
      if (R) return;
      var cs = getComputedStyle(canvasEl);
      if (cs.position === 'static') canvasEl.style.cssText += ';position:absolute;left:0;top:0;width:100%;height:100%';
      canvasEl.style.pointerEvents = 'none';
      R = (weak ? null : GLRenderer(canvasEl)) || Canvas2DRenderer(canvasEl);
      if (!R) return false;
      if (R.kind === '2d') setFinMode('off');
    }, true];
    var compile = ['shader-start', function () { if (R.compile) { R.compile(); R.compile = null; } }, true];
    // Leinwände erst anlegen, wenn sie gebraucht werden (jede kostet beim ersten Mal Zeit im GPU-Prozess)
    function ok() { for (var q = 0; q < arguments.length; q++) if (!arguments[q]) return false; return true; }
    steps.push(['leinwand', function () {
      c.A = mkDie(c.g, false);
      if (!ok(c.A)) return false;
      more(planA(c.g, c.A).concat([['leinwand', function () {
        c.C = mkCanvas(c.g, true); c.L = mkCanvas(c.g, true);
        if (!ok(c.C, c.L)) return false;
        // Shader übersetzen parallel, während C und L gezeichnet werden
        more([mkR, compile, ['C', function () { drawC(c.g, c.C); }]].concat(planL(c.g, c.L), [['leinwand', function () {
          c.T = mkCanvas(c.g, false); c.D = mkDie(c.g, true);
          if (!ok(c.T, c.D)) return false;
          more(planTD(c.g, c.T, c.D, c.traces));
        }]]));
      }]]));
    }]);
    steps.push(['shader', function () {
      if (!R.pending) return;
      if (!R.ready()) return WAIT;
      var f = R.finish();
      if (f && !f.failed) { R = f; return; }
      // Canvas ist an WebGL gebunden: durch frisches Element ersetzen, dann Canvas 2D
      var fresh = canvasEl.cloneNode(false); canvasEl.parentNode.replaceChild(fresh, canvasEl); canvasEl = fresh;
      R = Canvas2DRenderer(canvasEl);
      if (!R) return false;
      setFinMode('off');
    }]);
    steps.push(['vorbelichten', function () {
      if (R.kind === '2d') { c.bakes = []; more(R.plan(c.g, c.A.c, c.bakes)); }
    }]);
    function swap() {
      G = c.g; traces = c.traces; texC = { A: c.A, C: c.C, L: c.L, T: c.T, D: c.D };
      camK = null;
      if (fin.on) finView();
      sizeCanvas();
    }
    function show() {
      if (R.setBakes) R.setBakes(c.bakes);
      st.dirty = true; built = true;
      if (R.kind === 'webgl') setFinMode('on');
      applyJourney(st.pv, true);
      render(); wake();
      if (R.kind === 'webgl') {                                 // Texturen liegen auf der GPU: Leinwände freigeben (Speicher)
        [texC.A, texC.D, texC.T, texC.C, texC.L].forEach(function (o) { o.c.width = o.c.height = 1; });
      }
    }
    steps.push(['tauschen', function () {
      if (built) { swap(); uploadAll(); show(); return; }      // Neuaufbau: alles auf einmal, nie Alt und Neu gemischt
      // Erstaufbau: es läuft noch nichts, Hochladen darf sich auf mehrere Tasks verteilen
      swap();
      more([['hochladen', function () { R.upload('u_A', texC.A.c, false, true); }, true],
        ['hochladen', function () { R.upload('u_D', texC.D.c, false, true); }, true],
        ['hochladen', function () { R.upload('u_C', texC.C.c, true); R.upload('u_L', texC.L.c, true); R.upload('u_T', texC.T.c, false); }, true],
        ['zeigen', show, true]]);
    }, true]);
    return { steps: steps, at: function (i) { k = i; } };
  }

  function startBuild() {
    if (lost) return;                                          // Kontext weg: erst nach der Rückgabe neu aufbauen
    var my = ++job, p = plan(), i = 0;
    function run() {
      if (my !== job) return;                                  // neuerer Aufbau hat übernommen
      var t0 = now();
      var n = 0;
      while (i < p.steps.length) {
        var solo = p.steps[i][2];                              // teurer Schritt: bekommt einen eigenen Task
        if (solo && n) break;
        p.at(i);
        var r = p.steps[i][1]();
        if (r === false) { job++; if (!built) setFinMode('off'); return; }   // weder WebGL noch 2D: Fallback-SVG bleibt
        if (r === WAIT) { setTimeout(run, 16); return; }       // Shader noch nicht fertig übersetzt
        i++; n++;
        if (solo || now() - t0 >= BUDGET) break;
      }
      if (i < p.steps.length) yieldTask(run);
    }
    yieldTask(run);
  }
  function uploadAll() {
    R.upload('u_A', texC.A.c, false, true); R.upload('u_D', texC.D.c, false, true);
    R.upload('u_C', texC.C.c, true); R.upload('u_L', texC.L.c, true); R.upload('u_T', texC.T.c, false);
    st.dirty = true;
  }
  function activeTrace() { var k = -1; traces.forEach(function (t, q) { if (t.i === st.active) k = q; }); return k; }

  /* ======================================================================
     5. FAHRT: Fortschritt p -> Deckel, Drähte, Kamera, Leuchten
     ====================================================================== */
  /* Ablauf der Fahrt (Runde 3, Desktop und Handy gleich; Anteile von p über die ganze Haftstrecke):
       0–0,04 Ruhe · 0,04–0,13 Deckel hebt sich · 0,09–0,17 Drähte · ab 0,115 verlässt die Kamera die Totale
       je Bereich k (0..4) ein Abschnitt von 0,15 ab 0,13 + 0,15·k: erst Anfahrt (0,085), dann Halt (0,065,
       Kamera ruht, die Leiterbahnen des Bereichs leuchten auf: .6 -> 1 -> .8)
       0,88–0,95 zurück auf den ganzen Chip (ab 0,88 Schlusszeile) · ab 0,95 Ruhe, offener Chip (Lauflicht).
     block k gilt ab der Mitte seiner Anfahrt (Bereich 0: ab 0,165) bis zur Mitte der nächsten, der letzte bis 0,88.
     Die Kamera hängt streng an p: zwischen zwei Schlüsseln weich (smoothstep, Geschwindigkeit an den Enden 0),
     daher kein Ruck, wenn ein Halt beginnt oder endet. */
  var JT = { lid0: .04, lid1: .13, wire0: .09, wire1: .17, cam0: .115, b0: .13, seg: .15, app: .085, end: .88, open: .95 };
  var BAT = [.165, .32, .47, .62, .77];                        // ab hier gilt block k
  function holdOf(k) { var a = JT.b0 + JT.seg * k; return [a, a + JT.app, a + JT.seg]; }   // Abschnitt, Halt-Beginn, Halt-Ende
  /* Kamera-Schlüssel [p, Mitte, Zoom, Zoom-Kurve, Block?]. Zoom logarithmisch; Kurve > 0: e^k, < 0: 1-(1-e)^|k|
     (beide mit Geschwindigkeit 0 an den Enden); von Block zu Block holt die Kamera kurz etwas Abstand.
     Desktop und Handy fahren dieselben fünf Blöcke ab (Handy: kleinerer Zoom). */
  var camK = null;
  function camKeys(g) {
    var bc = g.anchor, d = g.die, K;
    K = [[0, bc, 1], [JT.cam0, bc, 1]];                    // Zoom erst, wenn der Deckel fast weg ist
    DIE_BLOCKS.forEach(function (b, k) {
      // Ziel etwas zur Die-Mitte gezogen: weniger (unschärferes) Gehäuse im Bild
      var c = [d.x + (.5 + (b.x + b.w / 2 - .5) * .78) * d.s, d.y + (.5 + (b.y + b.h / 2 - .5) * .78) * d.s];
      var z = clamp(.8 * g.b.s / (Math.max(b.w, b.h) * d.s), 2, g.zmax), h = holdOf(k);
      K.push([h[1], c, z, k ? 1 : 1.8, true], [h[2], c, z, 1, true]);   // Halt: zwei gleiche Schlüssel, Kamera steht
    });
    K.push([JT.open, bc, 1, -1.8]);                          // zurück: schnell weit, dann ruhig ankommen
    return K;
  }
  function camAt(K, p) {
    var a = K[0], b = K[0];
    if (p > a[0]) for (var k = 1; k < K.length; k++) { a = K[k - 1]; b = K[k]; if (p <= b[0]) break; a = b; }
    if (a === b) return { x: a[1][0], y: a[1][1], z: a[2] };
    var e = sstep(a[0], b[0], p), c = b[3] || 1, ez = c > 0 ? Math.pow(e, c) : 1 - Math.pow(1 - e, -c);
    var lz = Math.log(a[2]) + (Math.log(b[2]) - Math.log(a[2])) * ez;
    if (a[4] && b[4] && a[1] !== b[1]) lz -= .3 * Math.sin(Math.PI * e);  // kurz Abstand nehmen
    return { x: a[1][0] + (b[1][0] - a[1][0]) * e, y: a[1][1] + (b[1][1] - a[1][1]) * e, z: Math.exp(lz) };
  }
  function journey(p) {
    var J = { p: p, lid: sstep(JT.lid0, JT.lid1, p), wire: sstep(JT.wire0, JT.wire1, p), glow: [0, 0, 0, 0, 0], block: -1, hold: -1, end: p >= JT.end, open: p >= JT.open };
    var k;
    if (p >= BAT[0] && p < JT.end) { k = 4; while (k > 0 && p < BAT[k]) k--; J.block = k; }
    for (k = 0; k < 5; k++) {
      var h = holdOf(k), t = clamp((p - h[1]) / (h[2] - h[1]), 0, 1);
      if (p >= h[1] && p < h[2]) J.hold = t;
      var up = sstep(h[0] + JT.app * .35, h[1], p), down = 1 - sstep(h[2], h[2] + JT.app * .5, p);
      J.glow[k] = up * down * (.6 + .4 * sstep(0, .45, t) - .2 * sstep(.45, 1, t));
    }
    /* Lichtkegel (Runde 5): spot = Stärke der Abdunklung außerhalb des aktiven Blocks, kommt mit der ersten
       Anfahrt (wie glow) und geht nach dem letzten Halt; sw = Gewicht je Block, Summe immer 1. Zwischen zwei
       Bereichen wandert das Licht in der Mitte der Anfahrt weich hinüber, die Abdunklung bleibt stehen. */
    var a0 = holdOf(0), a4 = holdOf(4);
    J.spot = sstep(a0[0] + JT.app * .35, a0[1], p) * (1 - sstep(a4[2], a4[2] + JT.app * .5, p));
    J.sw = [1, 0, 0, 0, 0];
    for (k = 1; k < 5; k++) {
      var x = holdOf(k - 1)[2], f = sstep(x + JT.app * .2, x + JT.app * .8, p);
      J.sw[k] = f; J.sw[k - 1] -= f;
    }
    return J;
  }

  /* Fortschritt = wie weit das angeheftete .stage in #datenblatt gewandert ist:
     p = (Oberkante .stage - Oberkante Bühne) / (Höhe Bühne - Höhe .stage). Das gilt für jede
     Haftlage (Desktop top:0, Handy mit eigener top-Lage) und ist 0 vor und 1 nach der Strecke.
     Ist die Strecke kürzer als 0,2 Fensterhöhen (keine Fahrt), zählt eine Fensterhöhe ab Seitenanfang.
     hr: Rechteck der Bühne (für die Wahl der Leinwand im Finale weiterverwendet). */
  var stageEl = host && host.querySelector('.stage'), hr = null;
  function readP() {
    if (!host) return reduced ? 1 : 0;
    hr = host.getBoundingClientRect();
    if (reduced) return 1;
    var vh = window.innerHeight || 1, sr = stageEl ? stageEl.getBoundingClientRect() : null;
    var span = hr.height - (sr ? sr.height : vh);
    if (!(span > vh * .2)) return clamp(-hr.top / vh, 0, 1);
    return clamp((sr.top - hr.top) / span, 0, 1);
  }

  var fade = 1, fadeZ = 0;
  function applyJourney(p, force, quiet) {
    var J = st.J = journey(p), tn = now();
    // Klang: Deckel beginnt sich zu heben / zu senken (einmal je Richtung)
    var u = J.lid;
    if (quiet) { st.lidPrev = u; st.lidDir = 0; st.blk = J.block; }
    if (u !== st.lidPrev) {
      var dir = u > st.lidPrev ? 1 : -1;
      if (dir !== st.lidDir && !reduced && tn - st.lidFxT > 250) { fx('deckel'); st.lidFxT = tn; }
      st.lidDir = (u <= 0 || u >= 1) ? 0 : dir;
      st.lidPrev = u;
    }
    if (J.block !== st.blk) { if (J.block >= 0 && !reduced) fx('szene'); st.blk = J.block; }
    // Lauflicht am Ende (sheet.js): genau ein Ton zum Start, einmal je Seitenbesuch (die elf Schritte bleiben stumm)
    if (J.open && !st.openFx) { st.openFx = true; if (!quiet && !reduced) fx('szene'); }
    var pr = Math.round(p * 1e4) / 1e4;
    if (pr !== st.sent || force) {
      st.sent = pr;
      var d = { p: pr, block: J.block, lid: Math.round(J.lid * 1e3) / 1e3, hold: J.hold < 0 ? -1 : Math.round(J.hold * 1e3) / 1e3, end: J.end, open: J.open };
      SPDie.progress = pr; SPDie.block = d.block; SPDie.lid = d.lid; SPDie.hold = d.hold; SPDie.end = d.end; SPDie.open = d.open;
      emit('sp:journey', d);
    }
    st.dirty = true;
  }

  /* Pins und Bildunterschrift weichen, solange die Kamera nah dran ist */
  function fadeDom(z, h) {
    var o = Math.round((1 - (h === undefined ? z : h)) * 100) / 100, zr = Math.round(z * 100) / 100;
    if (zr !== fadeZ) { fadeZ = zr; chip.style.setProperty('--die-zoom', String(zr)); }
    if (o === fade) return;
    fade = o;
    var v = o >= 1 ? '' : String(o);
    pinEls.forEach(function (el) { el.style.opacity = el === document.activeElement ? '' : v; });
    if (capEl) capEl.style.opacity = v;
  }

  /* ======================================================================
     6. FINALE IM KONTAKT (#kchip): dieselbe Leinwand, dieselben Texturen
     ====================================================================== */
  /* fin.on: Leinwand hängt in #kchip. fin.V: Bildfläche dort (CSS-px, Mitte, dpr) und Zoom, mit dem
     das Gehäuse 84 % der Fläche füllt (ringsum bleiben die Beinchen und ihr Lichthof sichtbar).
     q (Runde 3): Fortschritt über die Haftstrecke der Finale-Bühne [data-fin-stage] (0 beim Anheften, 1 beim
     Lösen). Ohne Bühne oder ohne Haftstrecke wie in Runde 2: 0 = #kchip taucht unten auf, 1 = er steht ruhig.
     Ablauf, alles an q (nichts läuft von selbst): bis 0,15 offen wie am Ende der Fahrt · 0,15–0,55 Deckel senkt
     sich · 0,55–0,8 Gravur Buchstabe für Buchstabe (erst SP-17, dann STEFAN PAUN) · 0,8–0,95 eine Welle läuft
     über die elf Pins (Pin 1 bis 11, hell mit Hof), danach glühen alle elf ruhig nach. */
  var fin = { on: false, V: null, qv: 0, first: true, sent: -1, lidArmed: true, drawn: false };
  var FT = { lid0: .15, lid1: .55, eng0: .55, eng1: .8, wave0: .8, wave1: .95 };
  function finView() {
    var r = kEl.getBoundingClientRect(), W = Math.round(r.width), H = Math.round(r.height);
    if (W < 40 || H < 40 || !G) { fin.V = null; return; }
    var dpr = Math.min(window.devicePixelRatio || 1, 2), cap = G.lite ? 1.6e6 : 2.7e6;
    while (W * H * dpr * dpr > cap && dpr > 1) dpr -= 0.25;
    fin.V = { W: W, H: H, ax: W / 2, ay: H / 2, dpr: dpr, z: Math.min(W, H) * .84 / G.b.s };  /* Gehäuse füllt 84 % der Fläche: das Finale soll groß in der Fenstermitte stehen */
  }
  function view() {
    return fin.on && fin.V ? fin.V : { W: G.W, H: G.H, ax: G.anchor[0], ay: G.anchor[1], dpr: G.dpr };
  }
  function sizeCanvas() {
    var V = view(), w = Math.round(V.W * V.dpr), h = Math.round(V.H * V.dpr);
    if (canvasEl.width !== w) canvasEl.width = w;
    if (canvasEl.height !== h) canvasEl.height = h;
  }
  var live = false;                                            // .is-live auf #chip gesetzt?
  function setFin(on) {
    if (on === fin.on || !kEl) return;
    if (on) { finView(); if (!fin.V) return; }
    fin.on = on;
    if (on) {
      if (getComputedStyle(kEl).position === 'static') kEl.style.position = 'relative';
      kEl.appendChild(canvasEl);
      chip.classList.remove('is-live'); live = false;          // #chip (weit weg) zeigt wieder sein SVG
    } else {
      chip.insertBefore(canvasEl, chip.firstChild);
      kEl.removeAttribute('data-die'); fin.drawn = false;
    }
    sizeCanvas(); st.dirty = true;
    if (on) render();                                          // gleich zeichnen: data-die steht, bevor #kchip ins Bild kommt
  }
  function finState() {
    var q = reduced ? 1 : fin.qv;                              // reduzierte Bewegung: gleich der Endzustand
    return { q: q, lid: 1 - sstep(FT.lid0, FT.lid1, q), engr: reduced ? 2 : 2 * clamp((q - FT.eng0) / (FT.eng1 - FT.eng0), 0, 1) };
  }
  /* Helligkeit von Pin n (1..11) in der Pin-Welle: Kopf der Welle läuft mit q über die Pins (Breite 2,5 Pins),
     hinter dem Kopf bleibt jeder Pin auf .4 (am Ende glühen alle elf ruhig). */
  function waveB(n, q) {
    var x = clamp((q - FT.wave0) / (FT.wave1 - FT.wave0), 0, 1) * 13.5 - (n - 1);
    if (x <= 0) return 0;
    var b = x < 2.5 ? Math.sin(Math.PI * x / 2.5) : 0;
    return x > 1.25 ? Math.max(b, .4) : b;
  }
  /* Finale-Bühne: [data-fin-stage] um #kchip; angeheftet ist das Kind der Bühne, in dem #kchip steckt.
     Rückgabe q über die Haftstrecke oder -1 (keine Bühne oder keine Haftstrecke). */
  function finStage() { return kEl && kEl.closest ? kEl.closest('[data-fin-stage]') : null; }
  function stageQ(vh) {
    var sg = finStage();
    if (!sg) return -1;
    var inner = kEl; while (inner.parentElement && inner.parentElement !== sg) inner = inner.parentElement;
    var sr = sg.getBoundingClientRect(), ir = inner.getBoundingClientRect(), span = sr.height - ir.height;
    return span > vh * .1 ? clamp((ir.top - sr.top) / span, 0, 1) : -1;
  }
  /* data-fin auf der Bühne: "on", sobald der WebGL-Chip steht; "off", wenn das Finale nicht laufen kann
     (schwaches Gerät, 2D-Fassung, Aufbau gescheitert). P3 gibt die Haftstrecke nur ohne "off". Bei einem
     Kontextverlust bleibt der Wert stehen (keine springende Seitenhöhe). */
  var finMode = weak ? 'off' : '';
  function setFinMode(m) { finMode = m; syncFinMode(); }
  function syncFinMode() {
    var sg = finMode && finStage();
    if (sg && sg.getAttribute('data-fin') !== finMode) sg.setAttribute('data-fin', finMode);
  }
  /* Ort der Leinwand und q nachführen (nur beim Scrollen, aus dem Takt). Rückgabe: q hat sich bewegt. */
  function stepFinale(dt) {
    if (!kEl) return false;
    var vh = window.innerHeight || 1, kr = kEl.getBoundingClientRect();
    if (built && R && R.kind === 'webgl' && !R.isLost()) {
      var dK = kr.top > vh ? kr.top - vh : kr.bottom < 0 ? -kr.bottom : 0;
      var dS = !hr ? 1e9 : hr.top > vh ? hr.top - vh : hr.bottom < 0 ? -hr.bottom : 0;
      setFin(dK < vh && dK < dS);
    }
    syncFinMode();
    var qT = stageQ(vh);
    if (qT < 0) {                                              // ohne Haftstrecke: wie in Runde 2
      var de = document.documentElement, y = window.pageYOffset || de.scrollTop || 0;
      var restTop = kr.top - Math.max(0, de.scrollHeight - vh - y);      // Lage von #kchip am Seitenende
      var endTop = Math.max(vh / 2 - kr.height / 2, restTop);
      qT = clamp((vh - kr.top) / Math.max(1, vh - endTop), 0, 1);
    }
    var d = qT - fin.qv, quiet = fin.first;
    fin.first = false;
    if (d === 0) return false;
    if (Math.abs(d) < 4e-4 || reduced || quiet) fin.qv = qT;
    else fin.qv += d * (1 - Math.exp(-dt / 32));
    var q = fin.qv;
    if (quiet) fin.lidArmed = q < FT.lid0;                     // Neuladen weiter unten: nichts nachholen, kein Klang
    else if (!reduced && fin.on && q > FT.lid0 && fin.lidArmed) { fin.lidArmed = false; fx('deckel'); }
    if (q < FT.lid0 * .5) fin.lidArmed = true;
    var qr = Math.round(q * 1e3) / 1e3;
    if (qr !== fin.sent) { fin.sent = qr; emit('sp:finale', { q: qr }); }
    if (fin.on) st.dirty = true;
    return true;
  }

  /* ======================================================================
     7. ZUSTAND -> UNIFORMS, SCHLEIFE (Takt: SPClock aus sheet.js)
     ====================================================================== */
  var last = 0, vis = { chip: false, k: false };
  function shown() { return fin.on ? vis.k : vis.chip; }

  function uniforms() {
    var s = st, b = G.b, ai = activeTrace(), tr = traces[ai], J = s.J || journey(s.pv);
    var test = clamp(s.test.x, 0, 1), webgl = R.kind === 'webgl', F = fin.on ? finState() : null, cam;
    if (!camK) camK = camKeys(G);
    if (F) cam = { x: G.anchor[0], y: G.anchor[1], z: fin.V.z };
    else cam = webgl && !reduced ? camAt(camK, J.p) : { x: G.anchor[0], y: G.anchor[1], z: 1 };
    var o = { lx: s.lx.x, ly: s.ly.x, activeIdx: ai, cam: cam, view: view() };
    o.zoom = F ? 0 : clamp((cam.z - 1) / .35, 0, 1);
    o.light = [cam.x + s.lx.x * b.s * .62 / cam.z, cam.y + s.ly.x * b.s * .62 / cam.z, b.s * .6 / cam.z];
    var glow = F ? [0, 0, 0, 0, 0] : J.glow;
    o.lift = s.blocks.map(function (q, k) { return Math.max(clamp(q.x, 0, 1.3), .55 * glow[k]); });
    o.focus = clamp(s.focus.x, 0, 1);                          // Fahrt: abgedunkelt wird über den Lichtkegel
    o.spot = F || reduced ? 0 : J.spot; o.sw = J.sw;
    /* Pins und Bildunterschrift (fadeDom): mit WebGL schon in der Deckel-Phase ganz weg (0,06–0,095, vor dem
       Zoom ab 0,115), zurück erst, wenn die Kamera fast in Ruhelage ist (0,935–0,95) */
    o.dom = webgl && !reduced && !F ? Math.max(o.zoom, sstep(.06, .095, J.p) * (1 - sstep(.935, JT.open, J.p))) : o.zoom;
    o.lid = Math.max(F ? F.lid : J.lid, test); o.wire = Math.max(F ? 1 : J.wire, test); o.test = test;
    o.engr = F ? F.engr : 2; o.fin = F ? 1 : 0;
    if (!G.legs) { G.legs = []; traces.forEach(function (t) { G.legs[t.i] = t.leg; }); }
    o.legs = G.legs;
    o.total = tr ? tr.total : 1; o.pulsePx = s.pulse.px; o.pulseAmp = tr ? s.pulse.amp : 0;
    o.act = s.active >= 0 ? s.active : -9;
    o.wseg = tr ? [tr.polys[2].s0 / tr.total, tr.polys[2].len / tr.total] : [0, 0];
    o.pinB = [];
    for (var k = 0; k < 12; k++) o.pinB.push(test);
    traces.forEach(function (t) {
      var bi = BLOCKS.indexOf(t.block);
      o.pinB[t.i] = Math.max(clamp(s.pins[t.i].x, 0, 1), bi >= 0 ? glow[bi] : 0, test, F ? waveB(t.i + 1, F.q) : 0);
    });
    return o;
  }

  function render() {
    if (!built || !R || R.isLost()) return;
    var u = uniforms();
    R.draw(G, u, traces);
    st.dirty = false;
    if (fin.on) { if (!fin.drawn) { fin.drawn = true; kEl.setAttribute('data-die', '1'); } }
    else {
      fadeDom(u.zoom, u.dom);
      if (!live) { live = true; chip.classList.add('is-live'); }
    }
  }

  function busy() {
    var s = st, k;
    if (s.pulse.amp > .01) return true;
    if (s.active >= 0 && !reduced && s.pulse.n < 2) return true;  // Puls läuft höchstens zweimal, dann Ruhe
    if (!s.lx.rest() || !s.ly.rest() || !s.focus.rest() || !s.test.rest()) return true;
    for (k = 0; k < 11; k++) if (!s.pins[k].rest()) return true;
    for (k = 0; k < 5; k++) if (!s.blocks[k].rest()) return true;
    return false;
  }

  /* Fortschritt nachführen: höchstens leichte Glättung (Zeitkonstante 32 ms, wenige Frames).
     Die erste Messung (z. B. Neuladen mitten in der Bühne) springt ohne Nachlauf und ohne Klang. */
  var firstP = true;
  function stepJourney(dt) {
    var pT = readP(); st.pT = pT;
    var d = pT - st.pv, quiet = firstP;
    firstP = false;
    if (d === 0) return false;
    if (Math.abs(d) < 4e-4 || reduced || quiet) st.pv = pT;
    else st.pv += d * (1 - Math.exp(-dt / 32));
    applyJourney(st.pv, false, quiet);
    return true;
  }

  function tick(t, dt) {
    var tn = now();
    if (!(dt > 0)) dt = tn - last;
    last = tn; dt = Math.min(dt, 50);
    var sec = dt / 1000, s = st;
    var moving = stepJourney(dt);
    if (stepFinale(dt)) moving = true;
    if (!built || !shown()) { if (!moving) sleep(); return; }
    s.lx.step(sec); s.ly.step(sec); s.focus.step(sec); s.test.step(sec);
    s.pins.forEach(function (q) { q.step(sec); });
    s.blocks.forEach(function (q) { q.step(sec); });
    var pu = s.pulse;                                          // Puls: Pin -> Block, Pause, noch einmal, dann Ruhe
    if (s.active >= 0 && !reduced && pu.n < 2) {
      var tr = traces[activeTrace()];
      pu.px += pu.speed * (pu.boost ? 3 : 1) * sec;
      pu.amp = Math.min(1, pu.amp + sec * 6);
      if (pu.px > (tr ? tr.total : 300) + 260) { pu.px = -40; pu.boost = false; pu.n++; }
    } else pu.amp = Math.max(0, pu.amp - sec * 8);
    var b = busy();
    if (b || s.dirty || moving) render();
    if (!b && !moving) sleep();
  }
  function wake() {
    if (st.awake) return;
    st.awake = true; last = now(); clock.on(tick);
  }
  function sleep() { if (!st.awake) return; st.awake = false; clock.off(tick); }

  /* ---------- Pin-Ereignisse (sheet.js und extra.js sind die Quelle) ---------- */
  function setPin(pin, block, state, auto) {
    var idx = pin - 1, bi = BLOCKS.indexOf(block);
    if (idx < 0 || idx > 10) return;
    if (bi < 0 && pinEls[idx]) bi = BLOCKS.indexOf(pinEls[idx].getAttribute('data-block'));
    if (state === 'enter') {
      /* automatische Folgen (detail.auto) bleiben hier stumm: den Selbsttest vertont extra.js selbst, das Lauflicht
         am Ende der Fahrt (sheet.js) bekommt bewusst keine elf Einzeltöne, sondern genau einen „szene“ beim Start
         (applyJourney, sobald open erreicht ist) */
      if (st.active !== idx && !auto) fx('pin');
      if (st.active >= 0 && st.active !== idx) st.pins[st.active].t = 0;
      st.active = idx; st.pins[idx].t = 1; st.focus.t = 1;
      st.blocks.forEach(function (q, k) { q.t = k === bi ? 1 : 0; });
      st.pulse.px = -40; st.pulse.boost = false; st.pulse.n = 0;
      if (reduced) { st.pulse.amp = 0; st.pins[idx].snap(); st.focus.snap(); st.blocks.forEach(function (q) { q.snap(); }); }
    } else if (state === 'leave') {
      if (st.active !== idx) return;
      st.pins[idx].t = 0; st.focus.t = 0; st.blocks.forEach(function (q) { q.t = 0; });
      st.active = -1;
      if (reduced) { st.pins[idx].snap(); st.focus.snap(); st.blocks.forEach(function (q) { q.snap(); }); }
    } else if (state === 'select') {
      if (st.active !== idx) setPin(pin, block, 'enter', auto);
      if (!reduced) { st.pulse.px = -40; st.pulse.boost = true; st.pulse.n = 0; if (bi >= 0) st.blocks[bi].v += 5; }
    }
    st.dirty = true; wake();
  }
  document.addEventListener('sp:pin', function (e) {
    var dd = e.detail || {};
    if (typeof dd.pin === 'number') setPin(dd.pin, dd.block, dd.state, !!dd.auto);
  });
  chip.addEventListener('focusin', function (e) {            // fokussierter Pin bleibt sichtbar, auch nah dran
    var a = e.target.closest && e.target.closest('.pin'); if (a) a.style.opacity = '';
  });
  chip.addEventListener('focusout', function (e) {
    var a = e.target.closest && e.target.closest('.pin'); if (a && fade < 1) a.style.opacity = String(fade);
  });

  /* ---------- Testmodus (Auslöser baut extra.js): Deckel auf, alle Bahnen hell, Prüfraster ---------- */
  document.addEventListener('sp:test', function (e) {
    st.test.t = e.detail && e.detail.on ? 1 : 0;
    if (reduced) st.test.snap();
    st.dirty = true; wake();
  });

  /* ---------- Mikroskop-Lampe: Zeiger / Neigung ---------- */
  var DEF = [-.22, -.26];
  window.addEventListener('pointermove', function (e) {
    if (reduced || !built || !G || !shown()) return;           // Layout nur lesen, wenn der Chip zu sehen ist
    var b = G.b, cr, cx, cy, sc;
    if (fin.on) { cr = kEl.getBoundingClientRect(); cx = cr.left + fin.V.ax; cy = cr.top + fin.V.ay; sc = b.s * fin.V.z; }
    else { cr = chip.getBoundingClientRect(); cx = cr.left + b.x + b.s / 2; cy = cr.top + b.y + b.s / 2; sc = b.s; }
    var rx = (e.clientX - cx) / sc, ry = (e.clientY - cy) / sc;
    var over = Math.max(Math.abs(rx), Math.abs(ry)) - .75;     // Abstand jenseits des Chips: Lampe kehrt sanft zurück
    var wgt = clamp(1 - over / .7, 0, 1); wgt = wgt * wgt * (3 - 2 * wgt);
    st.lx.t = DEF[0] + (clamp(rx, -.9, .9) * 1.15 - DEF[0]) * wgt;
    st.ly.t = DEF[1] + (clamp(ry, -.9, .9) * 1.15 - DEF[1]) * wgt;
    st.dirty = true; wake();
  }, { passive: true });
  // Neigung nur, wenn ohne Berechtigungsdialog verfügbar (nicht iOS)
  if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission !== 'function' && coarse && !reduced) {
    window.addEventListener('deviceorientation', function (e) {
      if (e.gamma == null || e.beta == null) return;
      var lx = clamp(e.gamma / 28, -1, 1) * .8, ly = clamp((e.beta - 48) / 28, -1, 1) * .8;
      if (Math.abs(lx - st.lx.t) + Math.abs(ly - st.ly.t) < .03) return;   // kleines Zittern (unter ~1°) weckt nichts
      st.lx.t = lx; st.ly.t = ly;
      st.dirty = true; wake();
    }, { passive: true });
  }
  window.addEventListener('scroll', wake, { passive: true });
  window.addEventListener('resize', function () { camK = null; wake(); }, { passive: true });

  /* ---------- Sichtbarkeit, Größe, Start ---------- */
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (en) {
      en.forEach(function (x) { vis[x.target === chip ? 'chip' : 'k'] = x.isIntersecting; });
      st.dirty = true; wake();
    }, { threshold: 0.05 });
    io.observe(chip); if (kEl) io.observe(kEl);
  } else vis.chip = vis.k = true;
  document.addEventListener('visibilitychange', function () { if (!document.hidden) wake(); });

  var rebuildT = 0, fontsOk = false, lost = false;
  function requestRebuild(delay) {
    clearTimeout(rebuildT);
    rebuildT = setTimeout(startBuild, delay);
  }
  var roSize = '';                                             // erster Rückruf meldet nur die Ausgangsgröße: kein zweiter Aufbau
  if ('ResizeObserver' in window) {
    new ResizeObserver(function (en) {
      var r = en[en.length - 1].contentRect, k = Math.round(r.width) + 'x' + Math.round(r.height);
      if (k === roSize) return;
      roSize = k;
      if (fontsOk) requestRebuild(built ? 140 : 0);
    }).observe(chip);
    if (kEl) new ResizeObserver(function () {                  // Finale: nur die Bildfläche anpassen, Texturen bleiben
      if (!fin.on) return;
      finView();
      if (!fin.V) setFin(false); else sizeCanvas();
      st.dirty = true; wake();
    }).observe(kEl);
  }
  /* Kontextverlust (GPU-Reset, viele Tabs am Handy): sofort zurück auf das SVG (Bühne und Kontakt), die Leinwand
     verstecken (Chrome zeigt dort sonst ein Platzhalterbild), nichts mehr zeichnen. Kommt der Kontext zurück, baut
     sich der Chip neu auf. Einmal hier angemeldet (nicht bei jedem Aufbau neu). */
  canvasEl.addEventListener('webglcontextlost', function (e) {
    e.preventDefault();
    lost = true; job++;                                        // laufenden Aufbau abbrechen
    setFin(false);
    built = false;
    chip.classList.remove('is-live'); live = false;
    if (kEl) kEl.removeAttribute('data-die');
    fin.drawn = false;
    canvasEl.style.visibility = 'hidden';
    fadeDom(0);                                                // Pins und Bildunterschrift wieder ganz da
  });
  canvasEl.addEventListener('webglcontextrestored', function () {
    lost = false; R = null; built = false;
    canvasEl.style.visibility = '';
    requestRebuild(0);
  });

  function boot() { // Schriften abwarten (Lasermarke, Beschriftung), höchstens 1,2 s
    var fonts = document.fonts, done = false;
    function go() { if (done) return; done = true; fontsOk = true; requestRebuild(0); }
    if (!fonts || !fonts.load) return go();
    setTimeout(go, 1200);
    Promise.all([fonts.load('800 40px Archivo'), fonts.load('500 10px "Martian Mono"')]).then(go, go);
  }
  if (reduced) applyJourney(1, true);                          // Standbild: offen, sofort gemeldet
  syncFinMode();                                               // schwaches Gerät: Finale-Bühne gleich ohne Haftstrecke
  boot();
  wake();                                                      // Startwert von p (z. B. nach Neuladen mitten in der Bühne)
})();
