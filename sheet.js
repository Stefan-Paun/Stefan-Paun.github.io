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
  window.SPClock = {
    on: function (fn) { if (subs.indexOf(fn) < 0) subs.push(fn); wake(); },
    off: function (fn) { var i = subs.indexOf(fn); if (i >= 0) subs.splice(i, 1); }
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

  /* ---------- Scroll-Spy: aktueller Abschnitt (.is-on) und aktueller Pin (.is-here, aria-current) ----------
     Abschnitte tragen data-page (Bühne, Aussage, Hauptprojekte, jeder Kurzeintrag, Arbeitsweise, Daten, Kontakt).
     Läuft im selben Bild wie die Bewegung (onScroll unten), nicht mit eigenem Listener. */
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
    }
  }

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
      /* „Kein Treffer“ nur beim Wechsel setzen, nicht bei jedem weiteren Tastendruck (sonst liest der Screenreader es jedes Mal) */
      if (!n && pst.classList.contains("is-none") && pst.textContent) return;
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
    /* Runde 4: sichtbarer Knopf zum Schließen (am Handy gibt es kein Esc) */
    var px = $("#pal-x"); if (px) px.addEventListener("click", function () { pal.close(); });
    /* Runde 4: Tastenhinweis passend zum Gerät. Strg/Ctrl+K geht schon immer (unten), nur die Beschriftung zeigte überall ⌘K.
       Der Knopf hat eine feste Mindestbreite (sheet.css), der Tausch verschiebt also nichts. */
    var kk = kbtn && $("kbd", kbtn), plat = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "";
    if (kk && plat && !/mac|iphone|ipad|ipod/i.test(plat)) kk.textContent = EN ? "Ctrl K" : "Strg K";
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

  /* ---------- S1 Fahrt in den Chip (Runde 3) ----------
     Strecke (Schnittstelle 1): breit (ab 1000px) ist #datenblatt 340svh minus Kopfleiste hoch, das Innere .stage
     (ein Fenster minus Kopfleiste, unter ihr angeheftet) bleibt 240svh stehen. Schmal bleibt die Bühne ab dem Anfang
     angeheftet, Haftstrecke 180svh, am Handy (bis 760px) 105svh (--jspan, sheet.css).
     Den Fortschritt p und den Bereich block meldet allein die.js (sp:journey {p, block, lid, hold, end, open}, Runde 3);
     Zeilen hängen an block, die Deckel-Zeile an lid, die Schlusszeile an end, das Lauflicht an open (Schwellen von P2,
     runde3/chip-bericht.md). Karte und Chip-Verschiebung am Handy hängen am Deckel (lid). Nur solange von die.js noch
     keine Meldung da ist, rechnet readJ() dieselben Größen grob aus der Lage der Bühne (NOJ).
     Zeile: block 0–4 = Bereich; block −1 vor der Mitte = Karte bzw. Deckel, nach der Mitte = Schlusszeile.
     Schmal vor dem Deckel: die Erklärzeile „SP-17 steht für …“ (.j-cap). Passt der Inhalt nicht ins Fenster
     (z. B. Handy quer, vergrößerte Textabstände), gibt es keine Fahrt, sondern die ruhige Übersicht. */
  var NOJ = { lid: [0.02, 0.12], end: 0.5, open: 0.97 };
  var host = $("#datenblatt"), stage = host && $(".stage", host), smain = host && $(".stage-main", host);
  var head = host && $(".hero-head", host), chipEl = $("#chip"), jbox = host && $(".journey-box", host);
  var jl = host ? $$(".j-line", host) : [], jend = host && $(".journey-end", host);
  var fitPins = null; /* Pin-Namen am Gehäuse passen? (unten, beim ResizeObserver) */
  var J = { mode: "", span: 1, shift: 0, cur: -2, a: 1, k: -1, gone: false, cap: false, grid: false };
  var jcount = host && $(".jc-v", host), jlid = host && $(".journey-lid", host), pinout = chipEl && $(".pinout", chipEl);
  var LID = 6; /* Zeilen-Index der Deckel-Zeile; 0–4 Bereiche, 5 Schluss, -1 keine (Karte steht) */
  /* Runde 5: Projektzeilen je Bereich (a.j-proj, Doppelung der Pin-Links, im HTML tabindex=-1) und Schritt-Anzeige */
  var jprojs = host ? $$(".j-proj", host) : [], jcap = host && $(".journey-cap", host);
  var jst = host && $(".jc-st", host);
  var jsn = host && $(".jc-sn", host), jseg = host ? $$(".jc-st .js-bar i", host) : [];
  var jtab = null; /* Zeile, deren Links gerade per Tab erreichbar sind (nur schmal, solange die Pin-Knöpfe weg sind) */
  function rowTabs(line) {
    if (line === jtab) return;
    if (jtab) $$(".j-proj", jtab).forEach(function (a) { a.setAttribute("tabindex", "-1"); });
    jtab = line;
    if (line) $$(".j-proj", line).forEach(function (a) { a.setAttribute("tabindex", "0"); });
  }

  /* Die Karte tritt nur über Deckkraft zurück (CSS-Variable --ha), nie visibility/display:
     so bleibt sie in der Tab-Reihenfolge (2.4.3), :focus-within holt sie sofort zurück. */
  function resetHead() { if (host) { host.style.removeProperty("--ha"); host.classList.remove("j-gone"); } J.a = 1; J.gone = false; }
  function setMode() {
    if (!host || !stage || !smain || !jbox || !jl.length) return;
    host.classList.remove("is-journey", "jm-wide", "jm-narrow", "j-live", "j-run", "j-cap", "j-blk", "j-stp");
    rowTabs(null);
    if (jst) jst.hidden = true;
    ["--jy", "--jlt", "--cclip", "--jlh"].forEach(function (v) { host.style.removeProperty(v); });
    resetHead(); J.mode = ""; J.cur = -2; J.k = -1; J.cap = false;
    if (REDUCE) return;
    var wide = innerWidth >= 1000, avail = innerHeight - bandH();
    host.classList.add("is-journey", wide ? "jm-wide" : "jm-narrow");
    if (wide) {
      /* Passt-Prüfung breit: die Karte und (Runde 5) der höchste Bereich samt Projektzeilen, Deckel- und Schlusszeile.
         Die Zeilen stehen mittig in der Bühne, oben und unten bleibt der Platz des Zählers frei. */
      var jc = $(".j-count", host), top = jc ? jc.offsetTop + jc.offsetHeight + 16 : 0, tall = jlid ? jlid.offsetHeight : 0;
      jl.forEach(function (li) { tall = Math.max(tall, li.offsetHeight); });
      if (jend) tall = Math.max(tall, jend.offsetHeight);
      if (smain.offsetHeight > avail + 2 || tall > stage.clientHeight - 2 * top) { host.classList.remove("is-journey", "jm-wide"); return; }
      J.mode = "wide";
    } else {
      /* Chip rückt nach oben (Abstand 8 px unter die Kopfleiste); darunter die Zeile bzw. am Handy die Pin-Knöpfe */
      var grid = pinout && getComputedStyle(pinout).display === "grid";
      J.shift = Math.max(0, chipEl.offsetTop - 8);
      /* Runde 5: --jlh = Platz für Erklär- bzw. Schlusszeile über den Knöpfen (gemessen); die Bereiche mit ihren
         Projektzeilen dürfen tiefer reichen, weil die Knöpfe währenddessen ausgeblendet sind (.j-blk) */
      var jlh = Math.ceil(Math.max(jcap ? jcap.offsetHeight : 0, jend ? jend.offsetHeight : 0)) + 14;
      var tall = 0;
      jl.forEach(function (li) { tall = Math.max(tall, li.offsetHeight); });
      var lt = grid ? chipEl.offsetTop + pinout.offsetTop - 2 : chipEl.offsetTop + chipEl.offsetHeight + 12;
      var need = lt - J.shift + Math.max(grid ? jlh + pinout.offsetHeight + 8 : jlh, tall + 8);
      if (need > avail) { host.classList.remove("is-journey", "jm-narrow"); return; }
      J.grid = !!grid;
      host.style.setProperty("--jlh", jlh + "px");
      host.style.setProperty("--jlt", Math.round(lt) + "px");
      var body = $(".chip-body", chipEl);
      if (body) host.style.setProperty("--cclip", Math.max(0, chipEl.offsetHeight - (body.offsetTop + body.offsetHeight + 4)) + "px");
      J.mode = "narrow";
    }
    J.span = Math.max(1, host.offsetHeight - stage.offsetHeight);
  }
  /* Schmal: liegt ein fokussiertes Element der Bühne (Pin-Knopf, Zeile) gerade außerhalb des angehefteten Fensters,
     an das Ende der Fahrt scrollen, wo Chip, Zeile und alle elf Knöpfe stehen (2.4.11). Die Karte regelt der Block oben. */
  if (host) host.addEventListener("focusin", function (e) {
    if (J.mode !== "narrow" || !stage || (head && head.contains(e.target))) return;
    var r = e.target.getBoundingClientRect(), s = stage.getBoundingClientRect();
    if (r.top >= s.top && r.bottom <= s.bottom) return;
    var hr = host.getBoundingClientRect();
    scrollTo(0, scrollY + hr.top + J.span * 0.92);
  });
  function goLive() { /* Übergänge der Zeilen erst nach dem ersten Bild im neuen Modus einschalten */
    if (J.mode) requestAnimationFrame(function () { requestAnimationFrame(function () { if (J.mode) host.classList.add("j-live"); }); });
  }
  /* Letzte Meldung von die.js. Kommt (noch) keine, zählt die Lage der Bühne, und es gibt nur Karte, Deckel und Schluss. */
  var dieJ = null;
  document.addEventListener("sp:journey", function (e) { dieJ = e.detail || null; queue(); });
  function readJ(r) {
    if (dieJ && typeof dieJ.p === "number")
      return { p: dieJ.p, block: typeof dieJ.block === "number" ? dieJ.block : -1, lid: +dieJ.lid || 0, end: !!dieJ.end, open: !!dieJ.open };
    var p = clamp(-r.top / (J.span > innerHeight * 0.2 ? J.span : innerHeight), 0, 1);
    return { p: p, block: -1, lid: sstep(NOJ.lid[0], NOJ.lid[1], p), end: p >= NOJ.end, open: p >= NOJ.open };
  }
  function lineOf(d) {
    if (d.block >= 0 && d.block <= 4) return d.block;
    if (d.end) return 5;
    /* Schmal steht bis zum ersten Bereich die Erklärzeile (der Deckel geht dort sichtbar am Chip auf, während der
       Chip nach oben rückt); breit kommt mit dem Deckel die Zeile „Deckel auf.“ */
    if (J.mode !== "wide") return -1;
    return d.lid >= 0.6 ? LID : -1; /* erst, wenn die Karte weg ist: nie zwei Texte übereinander */
  }
  function setCount(txt) { if (jcount && jcount.textContent !== txt) jcount.textContent = txt; }
  function renderJourney(r) {
    if (!J.mode) return;
    var d = readJ(r), p = d.p, wide = J.mode === "wide";
    /* Karte: breit blendet sie aus und rückt etwas zurück; schmal schiebt sie sich nach oben weg. Beides hängt am
       Deckel (lid 0 -> 1): die Karte ist bei 60 % weg, dann erst kommt „Deckel auf.“, der Chip steht oben, wenn er offen ist. */
    var a = 1 - sstep(0, 0.6, d.lid);
    if (Math.abs(a - J.a) > 0.004 || (a === 1) !== (J.a === 1)) {
      J.a = a;
      if (a >= 1) resetHead();
      else host.style.setProperty("--ha", a.toFixed(3));
      var gone = a <= 0.02;
      if (gone !== J.gone) { J.gone = gone; host.classList.toggle("j-gone", gone); }
    }
    if (!wide) {
      var k = sstep(0, 1, d.lid);
      if (Math.abs(k - J.k) > 0.001) {
        J.k = k;
        host.style.setProperty("--jy", (-J.shift * k).toFixed(1) + "px");
        host.classList.toggle("j-run", k > 0.02);
      }
    }
    var i = lineOf(d);
    /* Schmal: solange noch kein Deckel offen ist und die Karte geht, steht die Erklärzeile im Platz der Begleitzeile */
    var cap = !wide && i === -1 && p > 0.005;
    if (cap !== J.cap) { J.cap = cap; host.classList.toggle("j-cap", cap); }
    if (i !== J.cur) {
      J.cur = i;
      jl.forEach(function (li, n) { li.classList.toggle("is-cur", n === i); });
      if (jlid) jlid.classList.toggle("is-cur", i === LID);
      if (jend) jend.classList.toggle("is-end", i === 5);
      var inBlk = i >= 0 && i <= 4;
      /* Runde 5: breit zeigt der Zähler die Schritt-Anzeige; schmal stehen die Projektzeilen im Platz der Pin-Knöpfe,
         die solange ausgeblendet sind. Dann (und nur dann) sind die Zeilen des Bereichs der Tastaturweg. */
      host.classList.toggle("j-stp", inBlk);
      if (jst) jst.hidden = !inBlk;
      if (inBlk) {
        if (jsn) jsn.textContent = String(i + 1);
        jseg.forEach(function (s, n) { s.classList.toggle("on", n === i); });
      }
      if (!wide) {
        var hide = inBlk && J.grid, fa = document.activeElement;
        if (jtab && jtab.contains(fa) && jl[i] !== jtab) {
          /* Fokus liegt auf einer Zeile, die gleich verschwindet: weiter zur Zeile derselben Stelle im neuen Bereich
             bzw. zum Pin derselben Nummer (gleiches Ziel), damit der Fokus nie unsichtbar wird */
          var to = hide ? $(".j-proj", jl[i]) : pinsByNo[+fa.getAttribute("data-pin") - 1];
          host.classList.toggle("j-blk", hide);
          rowTabs(hide ? jl[i] : null);
          if (to) try { to.focus({ preventScroll: true }); } catch (e) {}
        }
        host.classList.toggle("j-blk", hide);
        rowTabs(hide ? jl[i] : null);
      }
      if (i === 5 && !seq.on) setCount("Pin 01–11");
      else if (i === LID || i === -1) setCount("");
    }
    /* Lauflicht am Ende der Fahrt; Abbruch, wenn p zurückfällt oder die Bühne das Fenster verlässt */
    if (d.open && i === 5) startSeq(!!dieJ);
    if (seq.on && (!d.open || r.bottom < innerHeight * (wide ? 0.85 : 0.5))) stopSeq();
  }

  /* Lauflicht: die elf Pins leuchten einmal der Reihe nach (sp:pin enter/leave mit detail.auto = true, die.js bleibt
     dabei stumm). Dazu genau ein Ton zum Start („szene“), keine elf Einzeltöne. Bricht ab, sobald jemand selbst einen
     Pin berührt oder weiterscrollt. Einmal pro Seitenbesuch. */
  var seq = { on: false, done: false, k: 0, lit: null, t: 0 };
  var pinsByNo = pinEls.slice().sort(function (x, y) { return +x.getAttribute("data-pin") - +y.getAttribute("data-pin"); });
  function sendPin(a, state) {
    a.classList.toggle("is-on", state === "enter");
    document.dispatchEvent(new CustomEvent("sp:pin", { detail: { pin: +a.getAttribute("data-pin"), block: a.getAttribute("data-block"), state: state, auto: true } }));
  }
  function seqStep() {
    if (!seq.on) return;
    if (seq.lit) sendPin(seq.lit, "leave");
    if (seq.k >= pinsByNo.length) { seq.lit = null; seq.on = false; setCount("Pin 01–11"); return; }
    seq.lit = pinsByNo[seq.k++]; sendPin(seq.lit, "enter");
    setCount("Pin " + seq.lit.getAttribute("data-pin").padStart(2, "0") + " / 11");
    seq.t = setTimeout(seqStep, 130);
  }
  function startSeq(dieSounds) {
    if (seq.done || REDUCE || !pinsByNo.length) return;
    seq.done = true; seq.on = true; seq.k = 0;
    if (!dieSounds) fx("szene"); /* Ton: genau einer zum Start des Lauflichts. Meist meldet ihn die.js selbst (sp:journey open); die elf Schritte sind auto und bleiben stumm. */
    seqStep();
  }
  function stopSeq(except) {
    if (!seq.on) return;
    seq.on = false; clearTimeout(seq.t);
    if (seq.lit && seq.lit !== except) sendPin(seq.lit, "leave");
    seq.lit = null;
  }
  /* Selbsttest (extra.js) ohne Pin im Fenster: die Pins ins Bild holen, bevor sie leuchten. Schmal an das Ende der Fahrt
     (Chip und alle elf Knöpfe stehen dort, wie bei der Fokus-Logik oben), breit an den Anfang, ohne Fahrt zum Chip.
     Das Lauflicht der Fahrt entfällt dann, damit nicht zwei Folgen zugleich laufen. */
  document.addEventListener("sp:pins-zeigen", function () {
    if (J.mode === "narrow" && host) { seq.done = true; scrollTo(0, scrollY + host.getBoundingClientRect().top - bandH() + J.span * 0.92); }
    else if (J.mode === "wide") scrollTo(0, 0);
    else if (chipEl) chipEl.scrollIntoView({ block: "center" });
  });
  pinEls.forEach(function (a) {
    a.addEventListener("pointerenter", function () { stopSeq(a); });
    a.addEventListener("focus", function () { stopSeq(a); });
  });
  /* Runde 5: Projektzeilen der Fahrt verhalten sich wie der Pin mit derselben Nummer: Zeigen/Fokus lässt ihn im Chip
     leuchten (sp:pin enter/leave über firePin, also mit Ton und ohne Doppelmeldung), Klick meldet select und setzt den
     Fokus auf das Projekt; das Lauflicht bricht ab. */
  jprojs.forEach(function (a) {
    var pin = pinsByNo[+a.getAttribute("data-pin") - 1];
    function on() { stopSeq(pin); a.classList.add("is-on"); firePin(a, "enter"); }
    function off() { a.classList.remove("is-on"); firePin(a, "leave"); }
    a.addEventListener("pointerenter", on);
    a.addEventListener("pointerleave", function () { if (document.activeElement !== a) off(); });
    a.addEventListener("focus", on);
    a.addEventListener("blur", off);
    a.addEventListener("click", function () {
      firePin(a, "select");
      var t = document.getElementById((a.getAttribute("href") || "").slice(1));
      if (t) setTimeout(function () { try { t.focus({ preventScroll: true }); } catch (e) {} }, 0);
    });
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
    /* Finale-Bühne (Runde 4): passt der Chip samt Polster nicht unter die Kopfleiste, keine Haftstrecke (wie bei der Fahrt) */
    var fs = $(".fin-stage"), fp = fs && $(".fin-pin", fs);
    if (fp) fs.classList.toggle("no-pin", fp.offsetHeight > avail + 2);
  }

  /* ---------- sp:fx „szene“: eine große Szene erreicht ihren Hauptzustand (einmal je Durchgang) ----------
     c = Anteil der Strecke, auf der das Element durchs Fenster läuft (0 = taucht unten auf, 1 = oben weg). */
  var scenes = [];
  function addScene(el, at) { if (el) scenes.push({ el: el, at: at, armed: true }); }
  feats.forEach(function (f) { addScene(f, 0.5); });
  addScene($("#satz-h"), 0.55);
  addScene($(".path"), 0.62);
  addScene($("#kchip"), 0.4);

  /* Ein einziger Scroll- und ein einziger Resize-Listener für Scroll-Spy, Fahrt und Szenen-Meldungen.
     queue() bündelt Scrollen und Meldungen von die.js zu genau einem Durchgang pro Bild. */
  function onScroll() {
    var vh = innerHeight, r = host ? host.getBoundingClientRect() : null, i, s, b, c;
    var rs = [];
    if (!REDUCE) for (i = 0; i < scenes.length; i++) rs.push(scenes[i].el.getBoundingClientRect());
    spy();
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
  function queue() {
    if (mReady && !mTick) { mTick = true; requestAnimationFrame(function () { mTick = false; onScroll(); }); }
  }
  addEventListener("scroll", queue, { passive: true });
  /* Größenwechsel: neu messen nur bei anderer Breite oder deutlich anderer Höhe. Am Handy ändert die
     ein- und ausfahrende Adressleiste ständig die Fensterhöhe; das darf die angeheftete Bühne nicht verschieben. */
  var rzT = 0, rzW = 0, rzH = 0; /* Fenstermaße erst nach dem ersten Bild lesen: innerWidth erzwingt sonst ein Layout */
  addEventListener("resize", function () {
    if (!mReady) return;
    clearTimeout(rzT);
    rzT = setTimeout(function () {
      BAND_H = 0;
      if (innerWidth === rzW && Math.abs(innerHeight - rzH) < 160) { onScroll(); return; }
      rzW = innerWidth; rzH = innerHeight;
      if (fitPins) fitPins(); setMode(); fitFeats(); onScroll(); goLive();
    }, 160);
  });
  /* Einrichten in drei kleinen Tasks hintereinander (jeder braucht ein Layout), damit keiner lang wird */
  afterFirstFrame(function () {
    rzW = innerWidth; rzH = innerHeight;
    if (fitPins) fitPins();
    setMode();
    setTimeout(function () {
      fitFeats();
      setTimeout(function () {
        /* Bereits weit unten (Neuladen, Anker): Szenen, die schon durch sind, nicht nachträglich melden, Lauflicht nicht nachholen */
        var vh = innerHeight;
        scenes.forEach(function (s) { var b = s.el.getBoundingClientRect(); if ((vh - b.top) / (vh + b.height) >= s.at) s.armed = false; });
        if (host && J.mode && host.getBoundingClientRect().bottom < vh) seq.done = true;
        mReady = true; onScroll(); goLive();
      }, 0);
    }, 0);
  });

  /* ---------- Runde 2 (N3): Inhalt wird höher (z. B. Textabstände nach WCAG 1.4.12) -> Fahrt neu prüfen ----------
     Ein ResizeObserver auf Karte und Chip: ändert sich deren Höhe ohne Fenster-Änderung, misst die Bühne neu
     und schaltet die Fahrt ab, wenn der Inhalt nicht mehr ins Fenster passt. */
  (function () {
    if (!window.ResizeObserver || !head || !chipEl) return;
    var hs = [0, 0], T = 0;
    /* Pin-Namen am Gehäuse überlappen? Dann als Liste unter den Chip (nur breit; schmal ist es ohnehin eine Liste) */
    function pinsFit() {
      if (innerWidth <= 720) { chipEl.classList.remove("pins-list"); return; }
      chipEl.classList.remove("pins-list");
      var cols = {};
      pinEls.forEach(function (a) { var n = +a.getAttribute("data-pin"); if (n >= 5 && n <= 7) return; var c = n <= 4 ? "l" : "r"; (cols[c] = cols[c] || []).push(a.getBoundingClientRect()); });
      var tight = Object.keys(cols).some(function (c) {
        var r = cols[c].sort(function (x, y) { return x.top - y.top; });
        for (var i = 1; i < r.length; i++) if (r[i - 1].bottom > r[i].top + 1) return true;
        return false;
      });
      if (tight) chipEl.classList.add("pins-list");
      /* die.js misst den Chip über seinen eigenen ResizeObserver neu (die Liste ändert die Höhe des Chips) */
    }
    fitPins = pinsFit;
    var ro = new ResizeObserver(function () {
      var h0 = head.offsetHeight, h1 = chipEl.offsetHeight;
      if (Math.abs(h0 - hs[0]) < 3 && Math.abs(h1 - hs[1]) < 3) return;
      var first = !hs[0]; hs = [h0, h1];
      if (first || !mReady) return;
      clearTimeout(T);
      T = setTimeout(function () { BAND_H = 0; pinsFit(); setMode(); onScroll(); goLive(); }, 120);
    });
    afterFirstFrame(function () { ro.observe(head); ro.observe(chipEl); });
  })();

  /* ---------- Pinbelegung: am Desktop offen als ganze Tabelle, am Handy zugeklappt (ohne JS offen) ---------- */
  (function () {
    var d = $("#pinbelegung"); if (!d || !window.matchMedia) return;
    var mq = matchMedia("(min-width: 1000px)");
    function sync() { d.open = mq.matches; }
    sync();
    if (mq.addEventListener) mq.addEventListener("change", sync);
  })();

  /* ---------- Einmaliger Auftritt: Zeilen „Weitere Projekte“ (eine Liste, die als Liste erscheint) ----------
     Erst JS versteckt (.is-wait), beim Hereinscrollen einmal nacheinander (.is-in). Ohne JS oder reduziert: steht da.
     Runde 3: das Band „Sofort ausprobieren“ steht sofort (kein Baukasten-Auftritt). */
  afterFirstFrame(function () {
    if (REDUCE || !("IntersectionObserver" in window)) return;
    $$(".rest-grid").forEach(function (g) {
      if (g.getBoundingClientRect().top < innerHeight) return; /* schon im Bild: nicht verstecken */
      g.classList.add("is-wait");
      var io = new IntersectionObserver(function (en) {
        if (!en[0].isIntersecting) return;
        io.disconnect(); g.classList.add("is-in");
      }, { rootMargin: "0px 0px -15% 0px" });
      io.observe(g);
    });
    /* Runde 4: nach dem Finale hebt sich die Kontaktkarte einmal leicht an (nur transform und opacity, keine Strecke) */
    var kc = $("#kcard");
    if (kc && kc.getBoundingClientRect().top > innerHeight) {
      kc.classList.add("is-wait");
      var kio = new IntersectionObserver(function (en) {
        if (!en[0].isIntersecting) return;
        kio.disconnect(); kc.classList.add("is-in");
      }, { rootMargin: "0px 0px -12% 0px" });
      kio.observe(kc);
    }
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
        stopSeq(); on = true; pin.classList.add("is-on"); firePin(pin, "enter"); /* den Ton „pin“ macht die.js */
      });
      tr.addEventListener("pointerleave", function () {
        if (!on) return;
        on = false; pin.classList.remove("is-on"); firePin(pin, "leave");
      });
    });
  })();

  /* ---------- Band „Sofort ausprobieren“: Tastaturfokus holt die Kachel ins Bild (am Handy seitlich wischbar) ---------- */
  (function () {
    var band = $(".try"); if (!band) return;
    band.addEventListener("focusin", function (e) {
      var li = e.target.closest && e.target.closest(".try-i");
      if (!li || band.scrollWidth <= band.clientWidth + 1) return;
      var pad = parseFloat(getComputedStyle(band).paddingLeft) || 0;
      var x = Math.max(0, Math.round(band.scrollLeft + li.getBoundingClientRect().left - band.getBoundingClientRect().left - pad));
      try { band.scrollTo({ left: x, behavior: REDUCE ? "auto" : "smooth" }); } catch (er) { band.scrollLeft = x; }
    });
  })();

  /* ---------- Finale-Bühne (Schnittstelle 2): die Haftstrecke steht in sheet.css (html.js, Bewegung erlaubt, nicht bei
     data-fin="off", das die.js ohne WebGL oder auf schwachen Geräten setzt). Hier nur der Sprung zur Karte. ---------- */
  /* Wer „Kontakt“ wählt (Kopfleiste, Suche, Anker beim Laden), landet an der Karte, nicht vor der Finale-Bühne */
  (function () {
    var sec = $("#kontakt"), kh = sec && $(".sec-head", sec);
    if (!sec || !kh) return;
    function toCard(smooth) {
      var y = Math.round(scrollY + kh.getBoundingClientRect().top - bandH() + 1);
      try { scrollTo({ top: y, behavior: smooth && !REDUCE ? "smooth" : "instant" }); } catch (e) { scrollTo(0, y); }
      try { sec.focus({ preventScroll: true }); } catch (e) {}
    }
    document.addEventListener("click", function (e) {
      var a = e.target.closest && e.target.closest('a[href="#kontakt"]');
      if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      if (location.hash !== "#kontakt") history.pushState(null, "", "#kontakt");
      toCard(true);
    });
    if (location.hash === "#kontakt") afterFirstFrame(function () { setTimeout(function () { toCard(false); }, 0); });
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

  /* ---------- S5 Seitenwechsel: nur noch CSS (sheet.css, notes.css). Runde 3: kein Pin-Kasten fliegt mehr in die
     Überschrift der Unterseite (verzerrter Block, Doppelbelichtung); die Kopfleiste steht, die Seite blendet in Folge. ---------- */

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
   drei Runden (dann steht das Bild) und hat einen sichtbaren Knopf zum Anhalten (WCAG 2.2.2). Runde 3: data-film nennt
   je Sprache eine eigene Aufnahme (englische Seite: agent-board-nacht-en), der Knopf steht unter dem Bild. */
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
    fig.appendChild(btn);   /* Runde 3: unter dem Bild neben der Bildunterschrift, verdeckt kein Raumschild */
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
