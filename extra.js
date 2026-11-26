/* SP-17 Extras (WP4, 26.11.2026): Ton, Easter Eggs, Konsolengruß, Druckhilfe. Ohne Bibliotheken, ohne Dateien,
   ohne Speichern: jede Seite startet stumm, nichts landet im Browser-Speicher.

   Ton: Web Audio, erst beim Einschalten von #snd entsteht ein AudioContext. Gespielt wird nur, wenn der
   Schalter an ist, und nur auf Ereignisse: sp:fx {name} (deckel, pin, szene, kopiert, klick, fehler) plus
   die eigenen Töne der Easter Eggs. Alle Töne kurz (unter 0,5 s), Grundtöne 600 Hz bis 2 kHz, weiche
   Hüllkurven, ein Begrenzer am Ausgang, mindestens 120 ms Abstand.

   Easter Eggs: Tastenfolge ↑↑↓↓←→←→BA schaltet den Testmodus des Chips (sp:test {on}); versteckte Befehle in
   der Suche (#pq, exakt eingeben und Enter): selbsttest, ton, qr, rev, testmodus, sudo (englisch auch selftest,
   sound, testmode). „testmodus“ ist der Weg zum Testmodus für Geräte ohne Tastatur.
   Eine Spur statt eines Rätsels: „Kein Treffer“ (sheet.js) nennt sudo, sudo nennt selbsttest, der Selbsttest
   nennt die übrigen Befehle und die Tastenfolge (ohne Tastatur: den Befehl testmodus). Jeder Befehl zeigt eine sichtbare Meldung.
   Handy (ohne Hover, ohne Tastatur): langes Drücken auf das Signet „SP-17“ in der Kopfleiste startet den Selbsttest.
   Läuft ohne Fehler, auch wenn Elemente fehlen. Beim Laden nur Listener anmelden, keine Messungen. */
(function () {
  "use strict";
  var D = document, EN = D.documentElement.lang === "en";
  var T = EN ? {
    snd: "Sound", sndOn: "Sound on", sndOff: "Sound off", sndOnT: "Turn sound on", sndOffT: "Turn sound off",
    testOn: "Test mode on", testOff: "Test mode off",
    selfRun: "Self-test running: pins 01 to 11", selfOk: function (n, kb) { return "Self-test passed: " + n + " of " + n + " pins respond. More commands: sound, qr, rev" + (kb ? ". On a keyboard: ↑↑↓↓←→←→BA" : ", testmode"); },
    rev: "Figures as of ", sudo: "sudo? Nice try. Nobody has root on this page, not even me. It’s all static files. Try selftest instead.",
    sndOnCmd: "Sound on. Type sound again or use the speaker at the top to turn it off.", sndOffCmd: "Sound off.",
    qr: "Here’s the code to scan. It leads to stefanpaun.page.",
    qrCard: "The code to scan only shows on larger screens. Here’s the contact card instead.",
    noAudio: "This browser can’t play sound on this page."
  } : {
    snd: "Ton", sndOn: "Ton an", sndOff: "Ton aus", sndOnT: "Ton einschalten", sndOffT: "Ton ausschalten",
    testOn: "Testmodus an", testOff: "Testmodus aus",
    selfRun: "Selbsttest läuft: Pin 01 bis 11", selfOk: function (n, kb) { return "Selbsttest bestanden: " + n + " von " + n + " Pins antworten. Weitere Befehle: ton, qr, rev" + (kb ? ". Mit Tastatur: ↑↑↓↓←→←→BA" : ", testmodus"); },
    rev: "Zahlen-Stand: ", sudo: "sudo? Netter Versuch. Root hat auf dieser Seite niemand, nicht einmal ich. Hier liegen nur statische Dateien. Probier lieber selbsttest.",
    sndOnCmd: "Ton an. Aus geht er mit „ton“ oder dem Lautsprecher oben.", sndOffCmd: "Ton aus.",
    qr: "Hier ist der Code zum Scannen. Er führt zu stefanpaun.page.",
    qrCard: "Den Code zum Scannen gibt es nur am großen Bildschirm. Hier ist die Kontaktkarte.",
    noAudio: "Dieser Browser kann hier keinen Ton abspielen."
  };
  var mq = window.matchMedia ? matchMedia("(prefers-reduced-motion: reduce)") : null;
  function still() { return !!(mq && mq.matches); }
  /* Gerät ohne Tastatur (nur Finger): dann empfiehlt der Selbsttest den Befehl „testmodus“ statt der Tastenfolge */
  function touchOnly() { return !!(window.matchMedia && matchMedia("(hover: none) and (pointer: coarse)").matches); }
  /* sichtbar = hat eine Fläche (nicht display:none) und liegt im Fenster unter der Kopfleiste */
  function inView(el) {
    if (!el || !el.getClientRects().length) return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.top >= 40 && r.bottom <= innerHeight;
  }
  function fire(type, detail) { D.dispatchEvent(new CustomEvent(type, { detail: detail })); }

  /* ---------- Ansagen: sichtbare Anzeige (.x-toast) und reine Screenreader-Zeile (.x-say) ----------
     Beide stehen ab dem Laden leer im DOM: Live-Regionen, die erst mit ihrem Text entstehen, lesen Screenreader meist nicht vor. */
  var toast = null, say = null, toastT = 0, clearT = 0;
  function regions() {
    if (toast || !D.body) return;
    toast = D.createElement("p"); toast.className = "x-toast"; toast.setAttribute("role", "status");
    say = D.createElement("p"); say.className = "sr-only x-say"; say.setAttribute("role", "status");
    D.body.appendChild(toast); D.body.appendChild(say);
  }
  regions();
  function show(text, ms) {
    regions(); if (!toast) return;
    clearTimeout(toastT); clearTimeout(clearT);
    toast.textContent = text;
    toast.classList.add("is-on");
    toastT = setTimeout(function () {
      toast.classList.remove("is-on");
      clearT = setTimeout(function () { toast.textContent = ""; }, 600);
    }, ms || 2600);
  }
  function speak(text) {
    regions(); if (!say) return;
    say.textContent = "";
    setTimeout(function () { say.textContent = text; }, 60); /* neu setzen, damit dieselbe Ansage wieder gelesen wird */
  }

  /* ---------- Ton ---------- */
  var on = false, ctx = null, out = null, lastAt = -1e9, noise = null, sleepT = 0;
  var MIN_GAP = 120; /* ms zwischen zwei Tönen */

  function audio() {
    if (ctx) return ctx;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try { ctx = new AC(); } catch (e) { return null; }
    /* Ausgang: leiser Summenpegel, dann ein Begrenzer, damit sich nichts aufschaukelt */
    var lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -20; lim.knee.value = 4; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.15;
    out = ctx.createGain(); out.gain.value = 0.22;
    out.connect(lim); lim.connect(ctx.destination);
    /* 60 ms weißes Rauschen für den Relais-Klick, einmal erzeugt */
    noise = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.06), ctx.sampleRate);
    var ch = noise.getChannelData(0);
    for (var i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
    return ctx;
  }
  function end(src, nodes) {
    src.onended = function () { src.disconnect(); for (var i = 0; i < nodes.length; i++) nodes[i].disconnect(); };
  }
  /* ein Ton: Sinus oder Dreieck, optional gleitend f0 -> f1, Hüllkurve mit weichem Anstieg, Ende auf ~0 */
  function tone(t, f0, f1, dur, peak, o) {
    o = o || {};
    var osc = ctx.createOscillator(), g = ctx.createGain(), last = g;
    osc.type = o.type || "sine";
    osc.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, t + dur);
    var atk = o.atk || 0.006;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    var nodes = [g];
    if (o.lp) { var f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = o.lp; f.Q.value = 0.5; g.connect(f); last = f; nodes.push(f); }
    last.connect(out);
    osc.start(t); osc.stop(t + dur + 0.03);
    end(osc, nodes);
  }
  /* kurzer Rauschstoß durch einen Bandpass: das mechanische „Tick“ eines Relais */
  function tick(t, dur, freq, q, peak) {
    var src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noise;
    f.type = "bandpass"; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(out);
    src.start(t); src.stop(t + dur + 0.02);
    end(src, [f, g]);
  }
  /* Klangvokabular: Messgerät und Feinmechanik */
  var SOUNDS = {
    ein: function (t) { tone(t, 880, 0, 0.09, 0.2); tone(t + 0.085, 1320, 0, 0.13, 0.16); },
    aus: function (t) { tone(t, 1100, 700, 0.15, 0.14); },
    klick: function (t) { tick(t, 0.016, 1900, 3, 0.55); tone(t, 1250, 0, 0.022, 0.05); },
    pin: function (t, p) { tone(t, (p && p.f) || 1000, 0, 0.06, 0.16, { atk: 0.004 }); },
    szene: function (t) { tone(t, 740, 0, 0.24, 0.11, { atk: 0.03 }); tone(t, 1480, 0, 0.18, 0.025, { atk: 0.03 }); },
    deckel: function (t) {
      tone(t, 600, 1400, 0.42, 0.09, { type: "triangle", atk: 0.12, lp: 2400 });
      tick(t + 0.02, 0.05, 1600, 1.2, 0.12);
    },
    kopiert: function (t) { tone(t, 1200, 0, 0.045, 0.14, { atk: 0.004 }); tone(t + 0.07, 1600, 0, 0.07, 0.12, { atk: 0.004 }); },
    fehler: function (t) { tone(t, 800, 0, 0.08, 0.13, { type: "triangle", lp: 1600 }); tone(t + 0.1, 600, 0, 0.1, 0.12, { type: "triangle", lp: 1400 }); },
    "test-an": function (t) { tone(t, 600, 2000, 0.4, 0.1, { atk: 0.05 }); },
    "test-aus": function (t) { tone(t, 2000, 600, 0.34, 0.09, { atk: 0.04 }); }
  };
  /* opt.force: auch bei ausgeschaltetem Ton (nur der Aus-Ton selbst); opt.seq: Teil einer geplanten Folge im
     130-ms-Raster (Selbsttest), dort zählt der Abstand der Folge statt der Timer-Genauigkeit */
  function play(name, p, opt) {
    opt = opt || {};
    if (!(on || opt.force) || !ctx || !SOUNDS[name] || D.hidden) return;
    var now = performance.now();
    if (!opt.seq && now - lastAt < MIN_GAP) return;
    lastAt = now;
    if (ctx.state === "suspended") ctx.resume();
    SOUNDS[name](ctx.currentTime + 0.01, p);
  }
  D.addEventListener("sp:fx", function (ev) { play(ev.detail && ev.detail.name); });

  var snd = D.getElementById("snd");
  function setSound(v) {
    if (v && !audio()) { show(T.noAudio); return false; }
    clearTimeout(sleepT);
    if (v) {
      on = true;
      if (ctx.state === "suspended") ctx.resume();
      lastAt = -1e9; play("ein");
    } else {
      on = false;
      lastAt = -1e9; play("aus", null, { force: true });
      /* nach dem letzten Ton schlafen legen: danach kommt kein Ton mehr, bis jemand wieder einschaltet */
      sleepT = setTimeout(function () { if (!on && ctx && ctx.state === "running") ctx.suspend(); }, 400);
    }
    if (snd) { snd.setAttribute("aria-pressed", String(on)); snd.title = on ? T.sndOffT : T.sndOnT; }
    speak(on ? T.sndOn : T.sndOff);
    return true;
  }
  if (snd) {
    snd.title = T.sndOnT;
    snd.addEventListener("click", function () { setSound(!on); });
  }

  /* ---------- Testmodus: ↑↑↓↓←→←→BA ---------- */
  var SEQ = "arrowup arrowup arrowdown arrowdown arrowleft arrowright arrowleft arrowright b a";
  var keys = [], testOn = false;
  function editable(el) {
    if (!el || el === D.body) return false;
    var tag = el.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
  }
  function setTest(v) {
    testOn = v;
    fire("sp:test", { on: v });
    D.documentElement.classList.toggle("x-test", v);
    play(v ? "test-an" : "test-aus");
    show(v ? T.testOn : T.testOff, 2200);
  }
  D.addEventListener("keydown", function (ev) {
    if (ev.repeat || ev.metaKey || ev.ctrlKey || ev.altKey || editable(ev.target)) { keys.length = 0; return; }
    keys.push((ev.key || "").toLowerCase());
    if (keys.length > 10) keys.shift();
    if (keys.join(" ") === SEQ) { keys.length = 0; setTest(!testOn); }
  });

  /* ---------- Versteckte Befehle in der Suche ---------- */
  var selfBusy = false;
  function selfTest() {
    if (selfBusy) return;
    selfBusy = true;
    var els = Array.prototype.slice.call(D.querySelectorAll(".pin[data-pin]"));
    var byPin = {};
    els.forEach(function (a) { byPin[a.getAttribute("data-pin")] = a; });
    var n = 11, pins = [];
    for (var i = 1; i <= n; i++) pins.push(i);
    /* auto: true -> die.js bleibt stumm, den Ton der Folge spielt nur diese Stelle (vorher kam jeder Ton doppelt) */
    function lit(p, state) {
      var a = byPin[p];
      if (a) a.classList.toggle("x-lit", state === "enter");
      fire("sp:pin", { pin: p, block: a ? a.getAttribute("data-block") : "", state: state, auto: true });
    }
    function done() {
      selfBusy = false;
      show(T.selfOk(n, !touchOnly()), 5200);
    }
    /* Liegt kein Pin im Fenster (am Handy stehen die Pin-Knöpfe weiter unten, oder man ist schon tiefer auf der Seite),
       holt sheet.js sie zuerst ins Bild (sp:pins-zeigen), damit man das Lauflicht auch sieht */
    if (!els.some(inView)) fire("sp:pins-zeigen", {});
    show(T.selfRun, 2000);
    if (still()) {
      /* ohne Bewegung: alle Pins gleichzeitig an, kurz halten, wieder aus */
      pins.forEach(function (p) { lit(p, "enter"); });
      play("pin", { f: 1200 });
      setTimeout(function () { pins.forEach(function (p) { lit(p, "leave"); }); done(); }, 1400);
      return;
    }
    pins.forEach(function (p, k) {
      setTimeout(function () {
        lit(p, "enter");
        play("pin", { f: Math.round(600 * Math.pow(1600 / 600, k / (n - 1))) }, { seq: k > 0 }); /* 600 Hz bis 1600 Hz */
        setTimeout(function () { lit(p, "leave"); }, 240);
      }, 300 + k * 130);
    });
    setTimeout(done, 300 + n * 130 + 300);
  }
  function toQr() {
    /* Am Handy ist der Code ausgeblendet (display:none): dann zur Kontaktkarte, mit passender Meldung */
    var q = D.querySelector(".kqr"), seen = !!(q && q.getClientRects().length);
    var f = seen ? q : D.getElementById("kcard");
    if (!f) return;
    if (!f.hasAttribute("tabindex")) f.setAttribute("tabindex", "-1");
    f.scrollIntoView({ block: "center", behavior: still() ? "auto" : "smooth" });
    try { f.focus({ preventScroll: true }); } catch (e) {}
    f.classList.add("x-flash");
    setTimeout(function () { f.classList.remove("x-flash"); }, 1800);
    play("pin");
    show(seen ? T.qr : T.qrCard, 3600);
  }
  function rev() {
    var tm = D.querySelector("footer time");
    var s = tm ? tm.textContent.replace(/\s+/g, " ").trim() : "";
    show(T.rev + (s || "–"), 3200);
    play("klick");
  }
  function soundCmd() { if (setSound(!on)) show(on ? T.sndOnCmd : T.sndOffCmd, 3200); }  /* sichtbar, nicht nur für Screenreader */
  var CMDS = {
    selbsttest: selfTest, selftest: selfTest,
    ton: soundCmd, sound: soundCmd,
    qr: toQr,
    rev: rev,
    testmodus: function () { setTest(!testOn); }, testmode: function () { setTest(!testOn); },
    sudo: function () { show(T.sudo, 4200); play("fehler"); }
  };
  /* Capture auf document: läuft vor dem Enter-Handler der Palette in sheet.js; nur exakte Befehle werden abgefangen */
  D.addEventListener("keydown", function (ev) {
    if (ev.key !== "Enter" || ev.isComposing) return;
    var t = ev.target;
    if (!t || t.id !== "pq") return;
    var key = String(t.value || "").trim().toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(CMDS, key)) return;
    var cmd = CMDS[key];
    ev.preventDefault();
    ev.stopPropagation();
    var pal = D.getElementById("palette");
    if (pal && pal.open && pal.close) pal.close();
    cmd();
  }, true);

  /* ---------- Handy: langes Drücken auf das Signet „SP-17“ in der Kopfleiste startet den Selbsttest ----------
     Für Finger und Stift (kein Hover, keine Tastatur nötig); die Maus hat Tastenfolge und Suche. Normales Antippen
     bleibt der Link nach oben: Nur nach einem erkannten langen Druck wird der eine folgende Klick geschluckt, und
     das Kontextmenü des Links (Android) bleibt zu. Bewegt sich der Finger (Scrollen), zählt es nicht.
     iOS: Vorschau und Menü beim langen Druck schaltet sheet.css (Extras) mit -webkit-touch-callout ab. */
  var brand = D.querySelector(".topband .brand");
  if (brand && window.PointerEvent) {
    var lp = { on: false, fired: false, t: 0, vis: 0, x: 0, y: 0 };
    var lpStop = function () { clearTimeout(lp.t); clearTimeout(lp.vis); lp.on = false; brand.classList.remove("x-press"); };
    var lpFire = function () {
      if (!lp.on) return;
      lpStop(); lp.fired = true;
      try { if (navigator.vibrate) navigator.vibrate(12); } catch (e) {}
      selfTest();
    };
    brand.addEventListener("pointerdown", function (e) {
      if (e.pointerType === "mouse" || !e.isPrimary) return;
      lpStop(); lp.on = true; lp.fired = false; lp.x = e.clientX; lp.y = e.clientY;
      lp.vis = setTimeout(function () { if (lp.on) brand.classList.add("x-press"); }, 150);   /* erst nach einem Moment: kurzes Tippen flackert nicht */
      lp.t = setTimeout(lpFire, 550);
    });
    brand.addEventListener("pointermove", function (e) {
      if (lp.on && Math.abs(e.clientX - lp.x) + Math.abs(e.clientY - lp.y) > 10) lpStop();
    });
    ["pointerup", "pointercancel"].forEach(function (t) {
      brand.addEventListener(t, function () {
        if (lp.on) lpStop();
        if (lp.fired) setTimeout(function () { lp.fired = false; }, 450);   /* nur den Klick direkt danach schlucken */
      });
    });
    brand.addEventListener("contextmenu", function (e) {             /* Android meldet den langen Druck hier, oft vor dem Zeitgeber */
      if (lp.on || lp.fired) { e.preventDefault(); lpFire(); }
    });
    brand.addEventListener("click", function (e) { if (lp.fired) { lp.fired = false; e.preventDefault(); } }, true);
  }

  /* ---------- Druck: zugeklappte Datenblöcke öffnen, Links als Adresse ausschreiben ---------- */
  var opened = [];
  function urls() {
    Array.prototype.forEach.call(D.querySelectorAll(".pins-t .o-go a[href], #kennwerte .c-cond a[href], .kcard a[href^='http'], .kcard a[href^='mailto:']"), function (a) {
      if (a.hasAttribute("data-url")) return;
      /* eigene Seiten immer unter der echten Adresse zeigen, auch in einer lokalen Vorschau */
      var u = a.protocol === "mailto:" ? a.href.slice(7)
        : (a.host === location.host ? "stefanpaun.page" + a.pathname + a.search : a.host + a.pathname + a.search);
      u = u.replace(/\/$/, "");
      a.setAttribute("data-url", u);
    });
  }
  function beforePrint() {
    urls();
    Array.prototype.forEach.call(D.querySelectorAll("#pinbelegung, #kennwerte"), function (d) {
      if (!d.open) { d.open = true; opened.push(d); }
    });
  }
  function afterPrint() { while (opened.length) opened.pop().open = false; }
  addEventListener("beforeprint", beforePrint);
  addEventListener("afterprint", afterPrint);
  /* Adressen schon vorab im Leerlauf setzen (manche Druckwege melden kein beforeprint) */
  (window.requestIdleCallback || function (fn) { return setTimeout(fn, 1500); })(urls);

  /* ---------- Gruß in der Konsole ---------- */
  try {
    var c = window.console;
    if (c && c.log) {
      var h = "font:700 13px/1.6 monospace;color:#BD93F9", p = "font:400 12px/1.6 monospace;color:inherit", w = "font:700 12px/1.6 monospace;color:#FF5555";
      if (EN) {
        c.log("%cSP-17 · Stefan Paun%c\nBuilt by Stefan Paun (17, Vienna) with Claude Code.\nThe source code of this page and of most of my projects is open on GitHub: https://github.com/Stefan-Paun\nContact: kontakt@stefanpaun.page", h, p);
        c.log("%cCareful: don’t paste anything here that someone sent you.%c\nCode typed into this console runs with your permissions on this page. Anyone who asks you to paste something here is usually trying to trick you (self-XSS).", w, p);
      } else {
        c.log("%cSP-17 · Stefan Paun%c\nGebaut von Stefan Paun (17, Wien) mit Claude Code.\nDen Quelltext dieser Seite und der meisten meiner Projekte findest du offen auf GitHub: https://github.com/Stefan-Paun\nKontakt: kontakt@stefanpaun.page", h, p);
        c.log("%cAchtung: Füge hier nichts ein, was dir jemand geschickt hat.%c\nCode in dieser Konsole läuft mit deinen Rechten auf dieser Seite. Wer dich bittet, hier etwas einzufügen, will dich meistens reinlegen (Self-XSS).", w, p);
      }
    }
  } catch (e) {}
})();
