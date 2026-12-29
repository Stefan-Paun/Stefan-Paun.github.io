/* Gemeinsames Skript der Startseite, arbeitet nur über data-Attribute. Speichert nichts im Browser. */
(function () {
  "use strict";
  var D = document;
  D.documentElement.classList.add("js");
  function el(s) { return D.querySelector(s); }

  /* Adresse kopieren */
  function kopieren() {
    var b = el("[data-kopieren]"), st = el("[data-kopieren-status]"), uhr = 0;
    if (!b) return;
    var adr = b.dataset.kopieren, normal = b.textContent;
    function zeige(ok) {
      var text = ok ? b.dataset.ok : b.dataset.fehler;
      clearTimeout(uhr);
      b.textContent = text; b.dataset.zustand = ok ? "ok" : "fehler";
      if (st) st.textContent = ok ? text : text + ": " + adr;
      uhr = setTimeout(function () {
        b.textContent = normal; delete b.dataset.zustand;
        if (st) st.textContent = "";
      }, 2600);
    }
    b.addEventListener("click", function () {
      if (!navigator.clipboard) return zeige(false);
      navigator.clipboard.writeText(adr).then(function () { zeige(true); }, function () { zeige(false); });
    });
    b.hidden = false;
  }

  /* Film: stumm, startet im Sichtfeld, höchstens drei Runden; bei weniger Bewegung oder Datensparen nur auf Knopfdruck */
  function film() {
    var r = el("[data-film]"), b = el("[data-film-knopf]"), v = null;
    if (!r || !b) return;
    var mq = matchMedia("(prefers-reduced-motion: reduce)"), netz = navigator.connection;
    var text = b.querySelector("[data-film-text]") || b, stopp = text.textContent, los = b.dataset.abspielen, sicht = false, runden = 0;
    var ruhig = mq.matches || !!(netz && netz.saveData);
    function knopf() {
      var an = !!v && !v.paused;
      text.textContent = an ? stopp : los;
      b.toggleAttribute("data-an", an);
    }
    function spiele() {
      if (!v) {
        v = D.createElement("video");
        v.muted = v.playsInline = true; v.preload = "none"; v.tabIndex = -1;
        v.setAttribute("aria-hidden", "true");
        /* dieselbe Grenze wie bei den Bildern (SCHMAL in gemeinsam.py) */
        var datei = r.dataset.filmSchmal && matchMedia("(max-width: 43.99em)").matches ? r.dataset.filmSchmal : r.dataset.film;
        ["webm", "mp4"].forEach(function (t) {
          var s = D.createElement("source");
          s.src = datei + "." + t; s.type = "video/" + t; v.appendChild(s);
        });
        v.addEventListener("playing", function () { r.dataset.laeuft = ""; knopf(); });
        v.addEventListener("pause", knopf);
        v.addEventListener("ended", function () { if (++runden < 3 && sicht && !ruhig) spiele(); else { ruhig = true; knopf(); } });
        r.appendChild(v);
      }
      var p = v.play();
      knopf();                                    /* schon beim Laden heißt der Knopf „anhalten“ */
      if (p) p.then(knopf, knopf);
    }
    b.addEventListener("click", function () {
      if (v && !v.paused) { ruhig = true; v.pause(); } else { ruhig = false; runden = 0; spiele(); }
    });
    mq.addEventListener("change", function () { if (mq.matches) { ruhig = true; if (v) v.pause(); } });
    new IntersectionObserver(function (es) {
      sicht = es[es.length - 1].intersectionRatio >= 0.35;
      if (sicht && !ruhig) spiele(); else if (!sicht && v) v.pause();
    }, { threshold: [0, 0.35] }).observe(r);
    knopf(); b.hidden = false;
  }

  function start() { [kopieren, film].forEach(function (f) { try { f(); } catch (e) { console.error(e); } }); }
  if (D.readyState === "loading") D.addEventListener("DOMContentLoaded", start); else start();
})();
