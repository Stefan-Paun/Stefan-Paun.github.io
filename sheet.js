/* SP-17 Visitenkarte: gemeinsamer Takt (SPClock), Scroll-Spy (aktueller Abschnitt und Pin), Pin-Ereignisse
   an den Chip, Befehlspalette, Live-Zeile von GitHub, Druckknopf. Ohne Bibliotheken.
   Runde 26.11.2026 (WP1): Taktwelle, Zähler, Raster-Schnitte, .go-Auftritte und der zeitgesteuerte
   Pin-Selbsttest sind entfallen. WP3 (unten, „BEWEGUNG“): Fahrt in den Chip, Passt-Prüfung der Projektszenen,
   sp:fx-Meldungen, Kopierknopf, Pinbelegung <-> Chip, Seitenwechsel. */
(function () {
  "use strict";

  /* ---------- SPClock: ein einziger rAF-Loop für alles (die.js und spätere Szenen hängen sich hier an) ---------- */
  var subs = [], raf = 0, last = 0;
  function frame(ts) {
    raf = 0;
    if (document.hidden || !subs.length) { last = 0; return; }
    var dt = last ? Math.min(64, ts - last) : 16.7;
    last = ts;
    var list = subs.slice();
    for (var i = 0; i < list.length; i++) list[i](ts, dt);
    if (subs.length) raf = requestAnimationFrame(frame); else last = 0;
  }
  function wake() { if (!raf && subs.length && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); } }
  function now() { return performance.now(); }
  now.valueOf = now; /* funktioniert als Funktion und als Zahl */
  window.SPClock = {
    on: function (fn) { if (subs.indexOf(fn) < 0) subs.push(fn); wake(); },
    off: function (fn) { var i = subs.indexOf(fn); if (i >= 0) subs.splice(i, 1); },
    now: now
  };
  document.addEventListener("visibilitychange", function () { if (!document.hidden) wake(); });

  /* Klang-Ereignisse: sheet.js spielt nie selbst Ton, es meldet nur (extra.js hört zu). Höchstens eins pro halbe Sekunde. */
  var fxT = -1e9;
  function fx(name) {
    var t = performance.now();
    if (t - fxT < 500) return;
    fxT = t;
    document.dispatchEvent(new CustomEvent("sp:fx", { detail: { name: name } }));
  }
  var REDUCE = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);

  var EN = document.documentElement.lang === "en"; /* Texte im JS: Deutsch (Standard) oder Englisch */
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var band = $("#topband"), BAND_H = 0;   /* Höhe erst lesen, wenn das erste Bild steht (siehe afterFirstFrame) */
  function bandH() { if (!BAND_H) BAND_H = band ? band.offsetHeight : 56; return BAND_H; }

  /* Start ohne erzwungenes Layout: alles, was Maße braucht, läuft erst im Task nach dem ersten Bild. */
  function afterFirstFrame(fn) {
    var done = false;
    function go() { if (!done) { done = true; fn(); } }
    if (document.hidden) { setTimeout(go, 0); return; }
    var po = null, T = window.PerformanceObserver;
    if (T && (T.supportedEntryTypes || []).indexOf("paint") >= 0) {
      try {
        po = new T(function () { po.disconnect(); setTimeout(go, 0); });
        po.observe({ type: "paint", buffered: true });
      } catch (e) { po = null; }
    }
    if (!po && window.requestAnimationFrame) requestAnimationFrame(function () { setTimeout(go, 0); });
    setTimeout(go, 3000); /* Notnagel, falls keine Meldung kommt */
  }

  /* ---------- Scroll-Spy: aktueller Abschnitt (.is-on) und aktueller Pin (sp:here, Pin am Chip) ----------
     Abschnitte tragen data-page (Bühne, Aussage, Hauptprojekte, jeder Kurzeintrag, Arbeitsweise, Daten, Kontakt). */
  var pages = $$("[data-page]");
  var curPage = null, curPin = "";
  var pinEls = $$(".pin");
  function spy() {
    if (!pages.length) return;
    var y = bandH() + innerHeight * 0.35, hit = pages[0];
    for (var i = 0; i < pages.length; i++) { if (pages[i].getBoundingClientRect().top <= y) hit = pages[i]; }
    /* am Seitenende immer der letzte Abschnitt */
    if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) hit = pages[pages.length - 1];
    var pin = hit.getAttribute("data-pin") || "";
    if (hit !== curPage) {
      curPage = hit;
      pages.forEach(function (p) { p.classList.toggle("is-on", p === hit); });
    }
    if (pin !== curPin) {
      curPin = pin;
      pinEls.forEach(function (a) {
        var on = a.getAttribute("data-pin") === pin;
        a.classList.toggle("is-here", on);
        if (on) a.setAttribute("aria-current", "location"); else a.removeAttribute("aria-current");
      });
      document.dispatchEvent(new CustomEvent("sp:here", { detail: { pin: pin ? +pin : 0 } }));
    }
  }
  var tick = false, ready = false;
  addEventListener("scroll", function () {
    if (ready && !tick) { tick = true; requestAnimationFrame(function () { tick = false; spy(); }); }
  }, { passive: true });
  addEventListener("resize", function () { BAND_H = 0; if (ready) spy(); });
  afterFirstFrame(function () { ready = true; spy(); });

  /* ---------- Pins: Hover/Fokus/Klick -> sp:pin (die.js hört zu) ---------- */
  var pinState = {};
  function firePin(a, state) {
    var n = a.getAttribute("data-pin");
    if (state !== "select") { if (pinState[n] === state) return; pinState[n] = state; }
    document.dispatchEvent(new CustomEvent("sp:pin", { detail: { pin: +n, block: a.getAttribute("data-block"), state: state } }));
  }
  pinEls.forEach(function (a) {
    a.addEventListener("pointerenter", function () { a.classList.add("is-on"); firePin(a, "enter"); });
    a.addEventListener("pointerleave", function () { if (document.activeElement !== a) { a.classList.remove("is-on"); firePin(a, "leave"); } });
    a.addEventListener("focus", function () { a.classList.add("is-on"); firePin(a, "enter"); });
    a.addEventListener("blur", function () { a.classList.remove("is-on"); firePin(a, "leave"); });
    a.addEventListener("click", function () {
      firePin(a, "select");
      var t = document.getElementById((a.getAttribute("href") || "").slice(1));
      if (t) setTimeout(function () { try { t.focus({ preventScroll: true }); } catch (e) {} }, 0);
    });
  });

  /* ---------- Suche (Cmd/Strg+K): Combobox mit Liste ----------
     Optionen ohne fokussierbare Links (WCAG 4.1.2): das Ziel wandert beim Laden nach data-href, Enter oder Klick
     öffnet es. aria-expanded folgt dem Zustand, aria-activedescendant zeigt nur auf einen sichtbaren Treffer.
     Statuszeile #pl-st (role=status, ab dem Laden leer im DOM): Trefferzahl für Screenreader; bei null Treffern
     sichtbar „Kein Treffer. Probier sudo.“ (die versteckten Befehle fängt extra.js vor diesem Enter ab). */
  var pal = $("#palette"), pq = $("#pq"), kbtn = $("#kbtn"), plist = $("#pl");
  if (pal && pq && plist && pal.showModal) {
    var items = $$("li", plist), sel = 0, cntT = 0;
    var NONE = EN ? ["No match. Try ", "."] : ["Kein Treffer. Probier ", "."];
    var pst = document.createElement("p");
    pst.id = "pl-st"; pst.className = "pal-st"; pst.setAttribute("role", "status");
    plist.parentNode.insertBefore(pst, plist.nextSibling);
    items.forEach(function (li) {
      var a = $("a", li); if (!a) return;
      li.setAttribute("data-href", a.getAttribute("href") || "");
      if (a.target === "_blank") li.setAttribute("data-new", "");
      a.removeAttribute("href"); a.removeAttribute("target"); a.removeAttribute("rel");
    });
    var shown = function () { return items.filter(function (li) { return !li.hidden; }); };
    var mark = function () {
      var list = shown();
      items.forEach(function (li) { li.setAttribute("aria-selected", String(li === list[sel])); });
      if (list[sel]) pq.setAttribute("aria-activedescendant", list[sel].id); else pq.removeAttribute("aria-activedescendant");
      pq.setAttribute("aria-expanded", String(!!pal.open && list.length > 0));
    };
    var status = function (q, n) {
      clearTimeout(cntT);
      pst.classList.toggle("is-none", !n);
      if (!n) {
        var c = document.createElement("code"); c.textContent = "sudo";
        pst.textContent = NONE[0]; pst.appendChild(c); pst.appendChild(document.createTextNode(NONE[1]));
      } else {
        pst.textContent = "";
        if (q) cntT = setTimeout(function () { pst.textContent = n + (EN ? (n === 1 ? " match" : " matches") : " Treffer"); }, 450);
      }
    };
    var go = function (li) {
      var href = li && li.getAttribute("data-href");
      if (!href) return;
      pal.close();
      var a = document.createElement("a"); a.href = href;
      if (li.hasAttribute("data-new")) { a.target = "_blank"; a.rel = "noopener"; }
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
    };
    var openPal = function () {
      pq.value = ""; items.forEach(function (li) { li.hidden = false; }); sel = 0; pq._none = false;
      status("", items.length); pal.showModal(); pq.focus(); mark(); fx("klick");
    };
    pq.setAttribute("aria-expanded", "false"); pq.removeAttribute("aria-activedescendant");
    if (kbtn) kbtn.addEventListener("click", openPal);
    document.addEventListener("keydown", function (ev) {
      if ((ev.metaKey || ev.ctrlKey) && String(ev.key || "").toLowerCase() === "k") { ev.preventDefault(); pal.open ? pal.close() : openPal(); }
    });
    pq.addEventListener("input", function () {
      var q = pq.value.trim().toLowerCase();
      items.forEach(function (li) { li.hidden = !!q && li.textContent.toLowerCase().indexOf(q) < 0; });
      sel = 0; mark();
      var n = shown().length;
      status(q, n);
      if (!n && !pq._none) fx("fehler");   /* nur beim Wechsel auf „kein Treffer“, nicht bei jedem Tastendruck */
      pq._none = !n;
    });
    pq.addEventListener("keydown", function (ev) {
      var list = shown();
      if (ev.key === "ArrowDown") { ev.preventDefault(); sel = Math.min(list.length - 1, sel + 1); mark(); }
      else if (ev.key === "ArrowUp") { ev.preventDefault(); sel = Math.max(0, sel - 1); mark(); }
      else if (ev.key === "Enter") { ev.preventDefault(); go(list[sel]); }
    });
    pal.addEventListener("click", function (ev) {
      if (ev.target === pal) { pal.close(); return; }
      var li = ev.target.closest && ev.target.closest("li[data-href]");
      if (li) go(li);
    });
    pal.addEventListener("close", function () { pq.setAttribute("aria-expanded", "false"); });
  }

  /* ---------- Fokus in der Bühne (WCAG 2.4.3) ----------
     Bekommt ein Element der Visitenkarte den Fokus, während die Fahrt läuft (Bühne schon ein Stück gescrollt),
     springt die Seite an den Anfang der Bühne: dort steht die Karte ganz und sichtbar da. */
  (function () {
    var hostF = $("#datenblatt"), card = hostF && $(".hero-head", hostF);
    if (!card) return;
    card.addEventListener("focusin", function () {
      var r = hostF.getBoundingClientRect();
      if (r.top > -2 || r.bottom < 0) return;
      var y = Math.round((window.pageYOffset || 0) + r.top);
      try { window.scrollTo({ top: y, behavior: "instant" }); } catch (e) { window.scrollTo(0, y); }
    });
  })();

  /* =====================================================================
     BEWEGUNG (WP3). Die Szenen S2, S3, S4 und das Finale laufen in CSS (Scroll-Zeitleisten, sheet.css).
     Hier: S1 (Fahrt in den Chip: Bühne anheften, Begleitzeilen, Titel tritt zurück, Lauflicht der Pins),
     Passt-Prüfung für S2, sp:fx-Meldungen, Kopierknopf, Pinbelegung <-> Chip, Seitenwechsel.
     Alles startet nach dem ersten Bild; Scroll-Arbeit nur in requestAnimationFrame, Lesen vor Schreiben.
     ===================================================================== */
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function sstep(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }

  /* ---------- S1 Fahrt in den Chip ----------
     Breit (ab 1000px): die ganze Bühne ist angeheftet (220svh), Fortschritt p wie in die.js:
       p = -top / (Höhe Bühne - Höhe Inneres); 0–0,12 Ruhe, Titel tritt 0,06–0,22 zurück, Zeilen 1–5 passend zu den
       Blöcken (0,30/0,45/0,55/0,65/0,75), ab 0,85 die Schlusszeile, ab 0,9 einmal das Lauflicht der Pins.
     Schmal: die Karte scrollt normal weg (erster Bildschirm bleibt die Visitenkarte); angeheftet wird die Bühne so,
       dass der Chip knapp unter der Kopfleiste steht und eine Zeile darunter (negative top-Lage), für 40svh. q = 0..1 über
       diese Strecke samt Vorlauf. Passt Chip + Zeile nicht ins Fenster (z. B. Handy quer), gibt es keine Fahrt. */
  var host = $("#datenblatt"), stage = host && $(".stage", host), smain = host && $(".stage-main", host);
  var head = host && $(".hero-head", host), chipEl = $("#chip"), jbox = host && $(".journey-box", host);
  var jl = host ? $$(".j-line", host) : [], jend = host && $(".journey-end", host);
  var J = { mode: "", top: 0, span: 1, cur: -2, a: 1, end: false };
  var BOUNDS_W = [0.30, 0.45, 0.55, 0.65, 0.75, 0.85], BOUNDS_N = [0, 0.17, 0.34, 0.5, 0.66, 0.82];

  function resetHead() { if (head) { head.style.opacity = ""; head.style.transform = ""; head.style.visibility = ""; } J.a = 1; }
  function setMode() {
    if (!host || !stage || !smain || !jbox || !jl.length) return;
    host.classList.remove("is-journey", "jm-wide", "jm-narrow", "j-live");
    host.style.removeProperty("--jtop");
    resetHead(); J.mode = ""; J.cur = -2;
    if (REDUCE) return;
    var wide = innerWidth >= 1000, avail = innerHeight - bandH();
    host.classList.add("is-journey", wide ? "jm-wide" : "jm-narrow");
    if (wide) {
      if (smain.offsetHeight > avail + 2) { host.classList.remove("is-journey", "jm-wide"); return; }
      J.mode = "wide";
      J.span = host.offsetHeight - stage.offsetHeight;
    } else {
      var need = chipEl.offsetHeight + jbox.offsetHeight;
      if (need + 16 > avail) { host.classList.remove("is-journey", "jm-narrow"); return; }
      J.top = Math.round(bandH() + 12 - chipEl.offsetTop); /* Chip oben: die Karte ist dann ganz aus dem Bild */
      host.style.setProperty("--jtop", J.top + "px");
      J.mode = "narrow";
      J.span = Math.max(1, host.offsetHeight - stage.offsetHeight);
    }
  }
  function goLive() { /* Übergänge der Zeilen erst nach dem ersten Bild im neuen Modus einschalten */
    if (J.mode) requestAnimationFrame(function () { requestAnimationFrame(function () { if (J.mode) host.classList.add("j-live"); }); });
  }
  function journeyP(r) {
    if (J.mode === "wide") {
      var span = J.span; if (!(span > innerHeight * 0.2)) span = innerHeight;
      return clamp(-r.top / span, 0, 1);
    }
    /* schmal: die Zeilen beginnen schon, während der Chip heranscrollt (Vorlauf 0,45 Fenster), damit fünf
       Zeilen nicht auf die kurze angeheftete Strecke gedrängt werden und die Seite trotzdem nicht länger wird */
    var lead = innerHeight * 0.45;
    return clamp((J.top + lead - r.top) / (J.span + lead), 0, 1);
  }
  function lineAt(p) {
    var b = J.mode === "wide" ? BOUNDS_W : BOUNDS_N, i = -1;
    for (var k = 0; k < b.length; k++) if (p >= b[k]) i = k;
    return i; /* -1 keine Zeile, 0–4 Blockzeile, 5 Schlusszeile */
  }
  /* Zeile wählen. Breit mit neuer die.js: an sp:journey.block (0–4, sonst -1), Schlusszeile ab p >= 0,97.
     Sonst (alte die.js, oder schmal, wo die.js keine Blöcke fährt): eigene Schwellen aus dem Fortschritt. */
  var dieJ = null;
  document.addEventListener("sp:journey", function (e) {
    dieJ = e.detail || null;
    if (mReady && J.mode === "wide" && host) renderJourney(host.getBoundingClientRect());
  });
  function pickLine(p) {
    if (J.mode === "wide" && dieJ && window.SPDie) {
      if (dieJ.block >= 0 && dieJ.block <= 4) return dieJ.block;
      return dieJ.p >= 0.97 ? 5 : -1;
    }
    return lineAt(p);
  }
  function renderJourney(r) {
    if (!J.mode) return;
    var p = journeyP(r), wide = J.mode === "wide";
    if (wide) {
      var a = 1 - sstep(0.06, 0.22, p);
      if (Math.abs(a - J.a) > 0.004 || (a === 1) !== (J.a === 1)) {
        J.a = a;
        if (a >= 1) resetHead();
        else {
          head.style.opacity = a.toFixed(3);
          head.style.transform = "translateY(" + (-(1 - a) * 28).toFixed(1) + "px) scale(" + (1 - (1 - a) * 0.04).toFixed(4) + ")";
          head.style.visibility = a <= 0.01 ? "hidden" : "";
        }
      }
    }
    var i = pickLine(p);
    if (i !== J.cur) {
      J.cur = i;
      jl.forEach(function (li, k) { li.classList.toggle("is-cur", k === i); });
      if (jend) jend.classList.toggle("is-end", i === 5);
      /* die neue die.js meldet „szene“ je Block selbst; nur mit der alten melde ich das Ende der Fahrt */
      if (i === 5 && !J.end) { J.end = true; if (!window.SPDie) fx("szene"); }
      if (i >= 0 && i < 4) J.end = false;
    }
    /* Lauflicht ab dem offenen Chip (breit p >= 0,97, schmal q >= 0,86); Abbruch, wenn p zurückfällt
       oder die Bühne das Fenster verlässt */
    var startAt = wide ? 0.97 : 0.86, backAt = wide ? 0.9 : 0.8;
    if (p >= startAt) startSeq();
    if (seq.on && (p < backAt || r.bottom < innerHeight * (wide ? 0.85 : 0.5))) stopSeq();
  }

  /* Lauflicht: die elf Pins leuchten einmal der Reihe nach (sp:pin enter/leave, detail.auto = true).
     Bricht ab, sobald jemand selbst einen Pin berührt oder weiterscrollt. Einmal pro Seitenbesuch. */
  var seq = { on: false, done: false, k: 0, lit: null, t: 0 };
  var pinsByNo = pinEls.slice().sort(function (x, y) { return +x.getAttribute("data-pin") - +y.getAttribute("data-pin"); });
  function sendPin(a, state) {
    a.classList.toggle("is-on", state === "enter");
    document.dispatchEvent(new CustomEvent("sp:pin", { detail: { pin: +a.getAttribute("data-pin"), block: a.getAttribute("data-block"), state: state, auto: true } }));
  }
  function seqStep() {
    if (!seq.on) return;
    if (seq.lit) sendPin(seq.lit, "leave");
    if (seq.k >= pinsByNo.length) { seq.lit = null; seq.on = false; return; }
    seq.lit = pinsByNo[seq.k++]; sendPin(seq.lit, "enter");
    seq.t = setTimeout(seqStep, 130);
  }
  function startSeq() {
    if (seq.done || REDUCE || !pinsByNo.length) return;
    seq.done = true; seq.on = true; seq.k = 0;
    if (!window.SPDie) fx("pin"); /* die neue die.js meldet „pin“ selbst */
    seqStep();
  }
  function stopSeq(except) {
    if (!seq.on) return;
    seq.on = false; clearTimeout(seq.t);
    if (seq.lit && seq.lit !== except) sendPin(seq.lit, "leave");
    seq.lit = null;
  }
  pinEls.forEach(function (a) {
    a.addEventListener("pointerenter", function () { stopSeq(a); });
    a.addEventListener("focus", function () { stopSeq(a); });
  });

  /* ---------- S2: angeheftete Projektszenen nur, wenn das Innere in ein Fenster passt ---------- */
  var feats = $$(".mainp .feat");
  function fitFeats() {
    feats.forEach(function (f) { if (f.classList.contains("no-pin")) f.classList.remove("no-pin"); });
    var avail = innerHeight - bandH();
    feats.forEach(function (f) {
      var inn = $(".feat-in", f);
      if (inn && getComputedStyle(inn).position === "sticky" && inn.offsetHeight > avail + 2) f.classList.add("no-pin");
    });
  }

  /* ---------- sp:fx „szene“: eine große Szene erreicht ihren Hauptzustand (einmal je Durchgang) ----------
     c = Anteil der Strecke, auf der das Element durchs Fenster läuft (0 = taucht unten auf, 1 = oben weg). */
  var scenes = [];
  function addScene(el, at) { if (el) scenes.push({ el: el, at: at, armed: true }); }
  feats.forEach(function (f) { addScene(f, 0.5); });
  addScene($("#satz-h"), 0.55);
  addScene($(".path"), 0.62);
  addScene($("#kchip"), 0.4);

  function onScroll() {
    var vh = innerHeight, r = host ? host.getBoundingClientRect() : null, i, s, b, c;
    var rs = [];
    if (!REDUCE) for (i = 0; i < scenes.length; i++) rs.push(scenes[i].el.getBoundingClientRect());
    if (r) renderJourney(r);
    for (i = 0; i < rs.length; i++) {
      s = scenes[i]; b = rs[i];
      if (b.bottom < -vh || b.top > 2 * vh) { if (b.top > vh) s.armed = true; continue; }
      c = (vh - b.top) / (vh + b.height);
      if (s.armed && c >= s.at && c < 1) { s.armed = false; fx("szene"); }
      else if (!s.armed && c < 0.08) s.armed = true;
    }
  }
  var mTick = false, mReady = false;
  addEventListener("scroll", function () {
    if (mReady && !mTick) { mTick = true; requestAnimationFrame(function () { mTick = false; onScroll(); }); }
  }, { passive: true });
  /* Größenwechsel: neu messen nur bei anderer Breite oder deutlich anderer Höhe. Am Handy ändert die
     ein- und ausfahrende Adressleiste ständig die Fensterhöhe; das darf die angeheftete Bühne nicht verschieben. */
  var rzT = 0, rzW = 0, rzH = 0; /* Fenstermaße erst nach dem ersten Bild lesen: innerWidth erzwingt sonst ein Layout */
  addEventListener("resize", function () {
    if (!mReady) return;
    clearTimeout(rzT);
    rzT = setTimeout(function () {
      if (innerWidth === rzW && Math.abs(innerHeight - rzH) < 160) return;
      rzW = innerWidth; rzH = innerHeight;
      BAND_H = 0; setMode(); fitFeats(); onScroll(); goLive();
    }, 160);
  });
  /* Einrichten in drei kleinen Tasks hintereinander (jeder braucht ein Layout), damit keiner lang wird */
  afterFirstFrame(function () {
    rzW = innerWidth; rzH = innerHeight;
    setMode();
    setTimeout(function () {
      fitFeats();
      setTimeout(function () {
        /* Bereits weit unten (Neuladen, Anker): Szenen, die schon durch sind, nicht nachträglich melden */
        var vh = innerHeight;
        scenes.forEach(function (s) { var b = s.el.getBoundingClientRect(); if ((vh - b.top) / (vh + b.height) >= s.at) s.armed = false; });
        if (host && J.mode && journeyP(host.getBoundingClientRect()) >= 0.9) { J.end = true; seq.done = true; }
        mReady = true; onScroll(); goLive();
      }, 0);
    }, 0);
  });

  /* ---------- Pinbelegung <-> Chip: Zeile überfahren lässt denselben Pin am Chip leuchten ----------
     Nur mit Maus (hover und feiner Zeiger) und nur, wenn der Chip gerade sichtbar ist. */
  (function () {
    var rows = $$(".pins-t tbody tr");
    if (!rows.length || !chipEl || !window.matchMedia || !matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    var chipSeen = false;
    if ("IntersectionObserver" in window) new IntersectionObserver(function (en) { chipSeen = en[en.length - 1].isIntersecting; }, { threshold: 0.25 }).observe(chipEl);
    rows.forEach(function (tr) {
      var ref = $(".pinref", tr), n = ref ? parseInt(ref.textContent, 10) : 0;
      var pin = n ? $('.pin[data-pin="' + n + '"]', chipEl) : null;
      if (!pin) return;
      var on = false;
      tr.addEventListener("pointerenter", function () {
        if (!chipSeen) return;
        stopSeq(); on = true; pin.classList.add("is-on"); firePin(pin, "enter");
        if (!window.SPDie) fx("pin"); /* die neue die.js meldet „pin“ selbst */
      });
      tr.addEventListener("pointerleave", function () {
        if (!on) return;
        on = false; pin.classList.remove("is-on"); firePin(pin, "leave");
      });
    });
  })();

  /* ---------- Adresse kopieren ---------- */
  (function () {
    var btn = $("#k-copy"), st = $("#k-copy-st"), T = 0;
    if (!btn) return;
    var ADDR = "kontakt@stefanpaun.page";
    function legacy() {
      var ta = document.createElement("textarea");
      ta.value = ADDR; ta.setAttribute("readonly", "");
      ta.style.position = "fixed"; ta.style.top = "0"; ta.style.left = "-9999px";
      document.body.appendChild(ta); ta.select();
      var ok = false; try { ok = document.execCommand("copy"); } catch (e) {}
      document.body.removeChild(ta); btn.focus();
      return ok;
    }
    function show(ok) {
      clearTimeout(T);
      btn.classList.remove("is-done", "is-fail");
      void btn.offsetWidth;
      btn.classList.add(ok ? "is-done" : "is-fail");
      var msg = $(ok ? ".cp-b" : ".cp-x", btn).textContent + (ok ? "" : ": " + ADDR);
      if (st) { st.textContent = ""; setTimeout(function () { st.textContent = msg; }, 60); }
      if (ok) fx("kopiert"); else fx("fehler");
      T = setTimeout(function () { btn.classList.remove("is-done", "is-fail"); if (st) st.textContent = ""; }, 2600);
    }
    btn.addEventListener("click", function () {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(ADDR).then(function () { show(true); }, function () { show(legacy()); });
      } else show(legacy());
    });
  })();

  /* ---------- Aufklappen (details) meldet „klick“ ---------- */
  $$("details").forEach(function (d) {
    d.addEventListener("toggle", function () { if (mReady) fx("klick"); });
  });

  /* ---------- S5 Seitenwechsel: Pin-Kasten des Projekts wandert in den Kopf der Unterseite ----------
     Standard (CSS): der SP-17-Kasten der Kopfleiste heißt „pinbox“. Führt der Klick aus einem Projekt auf eine
     Unterseite, bekommt kurz vor dem Wechsel stattdessen dessen Pin-Kasten den Namen. */
  (function () {
    var brandPn = $(".brand-pn"), lastLink = null;
    document.addEventListener("click", function (e) {
      var a = e.target.closest && e.target.closest("a[href]");
      lastLink = a && a.closest(".feat, .mini") ? a : null;
    }, true);
    addEventListener("pageswap", function (e) {
      if (!e.viewTransition || !lastLink || !e.activation || !e.activation.entry) return;
      if (e.activation.entry.url !== lastLink.href) return;
      var box = $(".pinlead", lastLink.closest(".feat, .mini"));
      if (!box || !brandPn) return;
      brandPn.style.viewTransitionName = "none";
      box.style.viewTransitionName = "pinbox";
    });
    addEventListener("pageshow", function () {
      if (brandPn) brandPn.style.viewTransitionName = "";
      $$(".pinlead").forEach(function (b) { b.style.viewTransitionName = ""; });
    });
  })();

  /* ---------- Datenblatt drucken (das eigene Druck-Layout liefert WP4) ---------- */
  var pr = $("#drucken");
  if (pr && window.print) pr.addEventListener("click", function () { window.print(); });

  /* ---------- Live-Fakten von GitHub (ohne Token, 10 Min. Cache, still bei Fehler) ---------- */
  (function () {
    var box = $("#ab-live"); if (!box || !window.fetch) return;
    var KEY = "ab-live-v1";
    function ago(iso) {
      var m = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
      if (m < 60) return EN ? m + " min ago" : "vor " + m + " Min.";
      var h = Math.round(m / 60); if (h < 48) return EN ? h + " h ago" : "vor " + h + " Std.";
      return EN ? Math.round(h / 24) + " days ago" : "vor " + Math.round(h / 24) + " Tagen";
    }
    function show(x) {
      var parts = [(EN ? "Last updated " : "Zuletzt aktualisiert ") + ago(x.pushed)];
      if (x.tag) parts.push((EN ? "latest release " : "neuestes Release ") + x.tag);
      if (x.open) parts.push(x.open + (EN ? " open issues and PRs" : " offene Issues und PRs"));
      $(".live-t", box).textContent = parts.join(" · ");
      box.title = EN ? "Live from the GitHub API" : "Live von der GitHub-API"; box.hidden = false;
    }
    try { var c = JSON.parse(sessionStorage.getItem(KEY) || "null"); if (c && Date.now() - c.t < 600000) { show(c); return; } } catch (e) {}
    var api = "https://api.github.com/repos/Stefan-Paun/agent-board";
    Promise.all([fetch(api).then(function (r) { return r.ok ? r.json() : Promise.reject(); }),
                 fetch(api + "/releases/latest").then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; })])
      .then(function (res) {
        var x = { t: Date.now(), pushed: res[0].pushed_at, open: res[0].open_issues_count, tag: res[1].tag_name || "" };
        if (!x.pushed) return;
        try { sessionStorage.setItem(KEY, JSON.stringify(x)); } catch (e) {}
        show(x);
      }).catch(function () {});
  })();
})();

/* ===== Projektszenen (Runde 2) =====
   Agent-Board: kurzer stummer Film der Demo (6 s, Schleife) über dem Standbild. Nur mit Skript, nie bei reduzierter
   Bewegung oder Datensparmodus; preload="none", lädt und spielt erst im Sichtfeld, hält außerhalb an, läuft höchstens
   drei Runden (dann steht das Bild) und hat einen sichtbaren Knopf zum Anhalten (WCAG 2.2.2). */
(function () {
  "use strict";
  var fig = document.getElementById("ab-film");
  if (!fig || !window.IntersectionObserver || !window.matchMedia) return;
  var mq = matchMedia("(prefers-reduced-motion: reduce)");
  var conn = navigator.connection;
  if (mq.matches || (conn && conn.saveData)) return;
  var frame = fig.querySelector(".ab-frame"), img = frame && frame.querySelector("img");
  var base = fig.getAttribute("data-film");
  if (!img || !base) return;
  var EN = document.documentElement.lang === "en";
  var T = EN ? { stop: "Pause film", play: "Play film" } : { stop: "Film anhalten", play: "Film abspielen" };
  var MAX = 3, rounds = 0, seen = false, userStop = false, v = null, btn = null;

  function build() {
    v = document.createElement("video");
    v.muted = true; v.defaultMuted = true; v.playsInline = true; v.preload = "none";
    v.setAttribute("muted", ""); v.setAttribute("playsinline", ""); v.setAttribute("aria-hidden", "true");
    v.tabIndex = -1; v.disablePictureInPicture = true;
    v.poster = img.currentSrc || img.src;
    [["webm", "video/webm"], ["mp4", "video/mp4"]].forEach(function (f) {
      /* relativ zum Standbild auflösen, damit es auch unter en/ stimmt */
      var s = document.createElement("source"); s.src = new URL(base + "." + f[0], img.src).href; s.type = f[1]; v.appendChild(s);
    });
    v.addEventListener("playing", function () { frame.classList.add("is-film"); label(); });
    v.addEventListener("pause", label);
    v.addEventListener("ended", function () {
      rounds++;
      if (rounds < MAX && seen && !userStop) { v.currentTime = 0; go(); } else label();
    });
    frame.appendChild(v);
    btn = document.createElement("button");
    btn.type = "button"; btn.className = "ab-pp";
    btn.addEventListener("click", function () {
      if (v.paused) { userStop = false; if (v.ended || rounds >= MAX) { rounds = 0; v.currentTime = 0; } go(); }
      else { userStop = true; v.pause(); }
    });
    frame.appendChild(btn);
    label();
  }
  function label() {
    if (!btn) return;
    var paused = v.paused;
    btn.textContent = paused ? T.play : T.stop;
    btn.classList.toggle("is-paused", paused);
  }
  function go() {
    var p = v.play();
    if (p && p.catch) p.catch(function () { label(); });
  }
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) {
      seen = e.isIntersecting && e.intersectionRatio >= 0.35;
      if (seen) {
        if (!v) build();
        if (!userStop && rounds < MAX && v.paused) go();
      } else if (v && !v.paused) v.pause();
    });
  }, { threshold: [0, 0.35, 0.6] });
  io.observe(frame);
  document.addEventListener("visibilitychange", function () { if (document.hidden && v && !v.paused) v.pause(); });
  function off() {
    if (!mq.matches) return;
    io.disconnect();
    if (v) { v.pause(); v.remove(); v = null; }
    if (btn) { btn.remove(); btn = null; }
    frame.classList.remove("is-film");
  }
  if (mq.addEventListener) mq.addEventListener("change", off); else if (mq.addListener) mq.addListener(off);
})();

/* Projektszenen: Wer in einer angehefteten Szene „Mehr dazu“ aufklappt, bekommt sie ohne Anheften, sobald der Inhalt
   nicht mehr in ein Fenster passt (sonst wäre das Ende des Textes erst beim Weiterscrollen zu sehen). */
(function () {
  "use strict";
  Array.prototype.forEach.call(document.querySelectorAll(".mainp .feat-more"), function (d) {
    d.addEventListener("toggle", function () {
      var f = d.closest(".feat"), inn = f && f.querySelector(".feat-in");
      if (!d.open || !inn || getComputedStyle(inn).position !== "sticky") return;
      var band = document.querySelector(".topband");
      if (inn.offsetHeight > innerHeight - (band ? band.offsetHeight : 56) + 2) f.classList.add("no-pin");
    });
  });
})();
