/* Startseite: Kopfleiste, Raten am Prüfstand, Probe der Schleuse und der Gang der Nachtschule. Ohne dieses Skript bleibt alles lesbar. */
(function () {
  "use strict";
  const D = document, el = (s, k) => (k || D).querySelector(s), alle = (s, k) => [...(k || D).querySelectorAll(s)];
  const ruhig = matchMedia("(prefers-reduced-motion: reduce)");
  const mitTaste = (e) => e.altKey || e.ctrlKey || e.metaKey;  /* Tastenkürzel gehören dem Browser und dem Vorleseprogramm */

  /* ---------- Kopfleiste: Name, sobald der im Auftakt weg ist; helle Schrift über der Nacht; wo man gerade ist ---------- */
  function kopfleiste() {
    const leiste = el(".leiste"), nacht = el("#spiele"), person = el(".person"), sprache = el(".sprache", leiste);
    const bereiche = ["#projekte", "#ueber", "#kontakt"].map((ziel) => ({ link: el('a[href="' + ziel + '"]', leiste), von: el(ziel) }));
    const stellen = alle("main section[id], main article[id]");
    let bestellt = false;
    /* Passen Name und Bereiche nicht nebeneinander (kleines Handy, größere Schrift), bleibt der Name weg. */
    const eng = () => {
      leiste.removeAttribute("data-eng");
      const rand = leiste.getBoundingClientRect().right - parseFloat(getComputedStyle(leiste).paddingRight);
      leiste.toggleAttribute("data-eng", sprache.getBoundingClientRect().right > rand + 1);
    };
    /* Gelesen wird knapp unter der Leiste. */
    const linie = () => leiste.offsetHeight + 48;
    /* Der Kontakt steht am Ende und kommt nie bis unter die Leiste: Dort zählt die Bildmitte oder das Seitenende, und er geht vor. */
    const begonnen = (b, y) => b.von.getBoundingClientRect().top <= y;
    const ganzUnten = () => scrollY + innerHeight >= D.documentElement.scrollHeight - 2;
    const amEnde = () => begonnen(bereiche[2], innerHeight / 2) || ganzUnten();
    function lies() {
      bestellt = false;
      const h = leiste.offsetHeight, n = nacht.getBoundingClientRect();
      /* Zuerst der Name: Am Handy klebt die Leiste erst mit ihm. Klebt sie, steht sie ganz oben, auch wenn sie gerade noch hereingleitet. */
      leiste.toggleAttribute("data-name", person.getBoundingClientRect().bottom < h / 4);
      const oben = getComputedStyle(leiste).position === "sticky" ? 0 : leiste.getBoundingClientRect().top;
      const auf = n.top - oben, ab = n.bottom - oben, unter = (y) => y > 0 && y < h;
      leiste.toggleAttribute("data-gerollt", scrollY > 4);
      leiste.toggleAttribute("data-nacht", auf < h / 2 && ab > h / 2);
      /* Steht die Kante der Nacht gerade unter der Leiste, färbt seite.css die Schrift darüber und darunter verschieden. */
      if (unter(auf) || unter(ab)) {
        leiste.dataset.naht = unter(auf) ? "auf" : "ab";
        leiste.style.setProperty("--naht", (unter(auf) ? auf : ab) + "px");
      } else delete leiste.dataset.naht;
      const y = linie(), da = amEnde() ? bereiche[2] : bereiche.filter((b) => begonnen(b, y)).pop();
      for (const b of bereiche) if (b === da) b.link.setAttribute("aria-current", "true"); else b.link.removeAttribute("aria-current");
    }
    const bestelle = () => { if (!bestellt) { bestellt = true; requestAnimationFrame(lies); } };
    addEventListener("scroll", bestelle, { passive: true });
    addEventListener("resize", () => { eng(); bestelle(); });
    /* In der anderen Sprache geht es an derselben Stelle weiter: Beide Fassungen haben dieselben Sprungmarken und Aufklapper.
       Hinter der Marke steht, wie weit man in dem Abschnitt ist, in Tausendsteln, und was offen ist (#pruefstand:420:3-5). Gemerkt wird dafür nichts. */
    const ziel = sprache.getAttribute("href"), klappen = alle("main details");
    ["pointerdown", "contextmenu", "click"].forEach((art) => sprache.addEventListener(art, () => {
      const y = linie(), hier = ganzUnten() ? bereiche[2].von : stellen.filter((s) => s.getBoundingClientRect().top <= y).pop() || el("#oben");
      const r = hier.getBoundingClientRect(), weit = Math.round(1000 * Math.max(0, (y - r.top) / r.height));  /* über 1000: in der Lücke dahinter */
      const offen = klappen.map((k, i) => (k.open ? String(i) : "")).filter(Boolean).join("-");
      sprache.setAttribute("href", ziel + (scrollY > 4 ? "#" + hier.id + ":" + weit + (offen && ":" + offen) : ""));
    }));
    const stelle = /^#([\w-]+):(\d+)(?::([\d-]+))?$/.exec(location.hash), dort = stelle && D.getElementById(stelle[1]);
    if (dort) {
      let selbst = false;
      ["wheel", "touchstart", "keydown"].forEach((art) => addEventListener(art, () => { selbst = true; }, { once: true, passive: true }));
      (stelle[3] || "").split("-").forEach((i) => { if (i && klappen[i]) klappen[i].open = true; });
      const hin = () => {
        if (selbst) return;  /* wer schon weiterscrollt, bleibt dort */
        const r = dort.getBoundingClientRect();
        scrollTo({ top: scrollY + r.top + r.height * stelle[2] / 1000 - linie(), behavior: "instant" });
      };
      hin();
      /* Erst nach dem Laden wird die Adresse wieder sauber: Vorher würde der Browser selbst zur Sprungmarke rollen. */
      addEventListener("load", () => D.fonts.ready.then(() => { hin(); history.replaceState(null, "", dort.id === "oben" ? location.pathname : "#" + dort.id); }));
    }
    /* Wird das Fenster breiter oder schmaler (Handy drehen, Schrift vergrößern), bleibt stehen, was man gerade liest.
       Gemerkt wird es, sobald das Rollen ruht: das erste Stück Text, das unter der Leselinie noch zu sehen ist, und wie weit man darin ist.
       Wer nach dem Drehen nicht selbst weiterrollt, kommt beim Zurückdrehen genau dorthin zurück. */
    const lesbar = alle("main :is(h2,h3,p,summary,figure,table,button,.cz,.eintrag)"), breite = () => D.documentElement.clientWidth;
    const steht = (e) => (e.checkVisibility ? e.checkVisibility() : e.getClientRects().length > 0);  /* Zugeklapptes hat auch Maße, zählt aber nicht */
    const stil = D.documentElement.style;
    let anker = null, uhr = 0, breit = breite(), gehalten = -9, haelt = 0;
    const merke = () => {
      if (haelt || breite() !== breit || Math.abs(scrollY - gehalten) < 2) return;  /* Safari meldet beim Drehen erst das Rollen, dann die neue Breite */
      const y = linie(), text = scrollY > 4 && lesbar.find((e) => steht(e) && e.getBoundingClientRect().bottom > y);
      if (!text) { anker = null; return; }
      const r = text.getBoundingClientRect();
      anker = { text, abstand: Math.max(0, r.top - y), weit: Math.max(0, y - r.top) / r.height };
    };
    const halte = () => {
      if (!anker || !steht(anker.text)) return;
      const r = anker.text.getBoundingClientRect();
      const abstand = Math.min(anker.abstand, innerHeight - linie() - 60);  /* quer ist das Bild niedrig: Die Zeile soll trotzdem darin stehen */
      scrollBy({ top: r.top + anker.weit * r.height - abstand - linie(), behavior: "instant" });
      gehalten = scrollY;
    };
    addEventListener("scroll", () => { clearTimeout(uhr); uhr = setTimeout(merke, 150); }, { passive: true });
    /* Manche Bilder wechseln ihr Format erst kurz nach dem Drehen. So lange wird nachgehalten, außer man rollt selbst. */
    const lass = () => { clearTimeout(haelt); haelt = 0; stil.overflowAnchor = ""; };
    addEventListener("resize", () => {
      if (breite() === breit) return;
      breit = breite();
      clearTimeout(haelt);
      haelt = setTimeout(lass, 800);
      stil.overflowAnchor = "none";  /* sonst rückt Chrome zusätzlich nach seiner eigenen Marke */
      requestAnimationFrame(halte);
    });
    new ResizeObserver(() => { if (haelt) halte(); }).observe(D.body);
    ["wheel", "touchstart", "keydown"].forEach((art) => addEventListener(art, () => { if (haelt) lass(); }, { passive: true }));
    /* Beim Wechsel in eine Fallstudie und zurück wandert ein Titel nur mit, wenn er gerade zu sehen ist. */
    const wandernde = ["#agent-board-h", "#angreifen-h"].map((s) => el(s));
    const nenne = (immer) => wandernde.forEach((t) => {
      const r = t.getBoundingClientRect();
      t.style.viewTransitionName = immer || (r.bottom > 0 && r.top < innerHeight) ? "" : "none";
    });
    ["pageswap", "pagereveal"].forEach((art) => addEventListener(art, () => nenne(false)));
    addEventListener("pageshow", () => nenne(true));
    addEventListener("load", bestelle);
    new ResizeObserver(eng).observe(el("nav", leiste));  /* auch wenn erst später eine Schrift oder ein eigener Stil dazukommt */
    eng(); lies();
  }

  /* ---------- Am Handy liegt Zweitrangiges in „Mehr dazu“, sonst steht es offen da ---------- */
  function falten() {
    const handy = matchMedia("screen and (max-width:43.99em)");
    const teile = alle("[data-falten]").map((teil) => {
      const platz = D.createComment("");
      teil.before(platz);
      return { teil, platz, innen: el(".mehr .innen", teil.closest("article")) };
    });
    const knoepfe = alle(".los");  /* am Handy stehen sie über der Liste, sonst darunter: Tab folgt dem, was man sieht */
    const lege = () => {
      teile.forEach(({ teil, platz, innen }) => { if (handy.matches) innen.prepend(teil); else platz.after(teil); });
      knoepfe.forEach((k) => { if (handy.matches) el("h3", k.parentNode).after(k); else k.parentNode.append(k); });
    };
    handy.addEventListener("change", lege);
    lege();
  }

  /* ---------- Prüfstand: erst raten, dann die Antwort und das Ergebnis aller Versuche lesen ---------- */
  function raten() {
    const kasten = el(".raten"), frage = el(".frage", kasten), antwort = el(".antwort", kasten);
    const geraten = el(".geraten", antwort), projekt = kasten.closest("article"), verdeckt = el(".verdeckt", projekt), tafel = el(".tafel", projekt);
    geraten.textContent = kasten.dataset.richtig;  /* noch unsichtbar, hält aber schon den Platz frei */
    frage.hidden = verdeckt.hidden = false;
    kasten.dataset.offen = projekt.dataset.offen = "";
    tafel.setAttribute("aria-hidden", "true");  /* eine Tabelle mit leeren Zellen hilft niemandem */
    alle("button", frage).forEach((b) => b.addEventListener("click", () => {
      geraten.textContent = "stimmt" in b.dataset ? kasten.dataset.richtig : kasten.dataset.falsch;
      delete kasten.dataset.offen; delete projekt.dataset.offen;
      kasten.dataset.geraten = "";
      verdeckt.hidden = true;
      tafel.removeAttribute("aria-hidden");
      antwort.focus({ preventScroll: true });  /* so wird die Antwort vorgelesen */
    }));
  }

  /* ---------- Probe: die Zeile mit 507 echten Leerzeichen und ihr Regler ----------
     Eine Zahl beschreibt alles: ort, 0 am Anfang der Zeile, 1 am Ende. Kasten, Regler und Spaltenzahl zeigen sie nur an. */
  function probe() {
    const p = el(".probe"), kasten = el(".code", p), marke = el("mark", kasten), halter = el(".regler", p);
    const texte = halter.dataset, bis = +texte.bis;
    const neu = (name, klasse, daten) => Object.assign(D.createElement(name), { className: klasse || "" }, daten);

    const strecke = neu("div", "strecke"), schiene = neu("span", "schiene"), versteck = neu("span", "versteck"), griff = neu("span", "griff");
    const regler = neu("input", "", { type: "range", min: 1, max: bis, step: "any", value: 1 });
    regler.setAttribute("aria-label", texte.regler);
    griff.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 12h17M13 5l7 7-7 7"/></svg>';
    [schiene, versteck, griff].forEach((x) => x.setAttribute("aria-hidden", "true"));
    const zahl = neu("span", "spaltenzahl"), knopf = neu("button", "knopf", { type: "button" }), meldung = neu("span", "sr-only");
    zahl.setAttribute("aria-hidden", "true");
    meldung.setAttribute("role", "status");
    strecke.append(schiene, versteck, regler, griff);
    halter.append(strecke, zahl, knopf, meldung);
    /* Das Urteil steht erst da, wenn das Ende der Zeile zu sehen war. */
    const urteil = el(".nachher .wort", p);
    el(".vorher", p).hidden = false;
    p.dataset.verborgen = "";

    let ort = 0, weit = 1, lauf = 0, hand = 0;  /* hand: Zeitpunkt der letzten Bewegung am Regler */

    const messWeg = () => { weit = Math.max(1, kasten.scrollWidth - kasten.clientWidth); };

    function zeige() {
      const spalte = texte.spalte + " " + Math.round(1 + ort * (bis - 1)) + " " + texte.von + " " + bis, amEnde = ort > 0.98;
      zahl.textContent = spalte;
      regler.setAttribute("aria-valuetext", spalte);
      strecke.style.setProperty("--ort", ort);
      knopf.textContent = amEnde ? texte.anfang : texte.ende;
      p.toggleAttribute("data-ende", amEnde);
      if ("verborgen" in p.dataset && kasten.getBoundingClientRect().right > marke.getBoundingClientRect().left + marke.offsetWidth / 2) {
        p.dataset.gefunden = "";
        delete p.dataset.verborgen;
        meldung.textContent = marke.textContent + ". " + urteil.textContent;
      }
    }
    function setze(x, mitRegler) {
      ort = Math.min(1, Math.max(0, x));
      kasten.scrollLeft = ort * weit;
      if (mitRegler) regler.value = 1 + ort * (bis - 1);
      zeige();
    }
    const halt = () => { cancelAnimationFrame(lauf); lauf = 0; delete strecke.dataset.lockt; };

    /* Der Sprung: kurz anfahren, durch die Leere, lange ausrollen (wie cubic-bezier(.3, 0, .1, 1)) */
    function kurve(x) {
      let t = x;
      for (let i = 0; i < 8; i++) {
        const u = 1 - t, steigung = 0.9 * u * u - 1.2 * u * t + 2.7 * t * t;
        if (steigung < 1e-4) break;
        t -= (0.9 * u * u * t + 0.3 * u * t * t + t * t * t - x) / steigung;
      }
      return t * t * (3 - 2 * t);
    }
    function gleite(ziel, dann) {
      halt();
      const fertig = () => { setze(ziel, true); if (dann) dann(); };
      if (ruhig.matches) return fertig();
      const von = ort, dauer = 1400 * Math.max(0.3, Math.sqrt(Math.abs(ziel - von))), start = performance.now();
      const bild = (jetzt) => {
        const k = Math.min(1, Math.max(0, (jetzt - start) / dauer));
        setze(von + (ziel - von) * kurve(k), true);
        lauf = k < 1 ? requestAnimationFrame(bild) : 0;
        if (k === 1) fertig();
      };
      lauf = requestAnimationFrame(bild);
    }

    /* Der Kasten bewegt sich (Finger, Trackpad, Pfeiltasten): Der Regler folgt, außer jemand hält ihn gerade selbst. */
    kasten.addEventListener("scroll", () => {
      if (lauf) return;
      if (performance.now() - hand < 200) return zeige();
      messWeg();  /* beim Drehen des Handys kommt das Rollen vor dem Messen */
      ort = Math.min(1, Math.max(0, kasten.scrollLeft / weit));
      regler.value = 1 + ort * (bis - 1);
      zeige();
    }, { passive: true });

    /* Tastatur und Vorleseprogramm bedienen den echten Regler. */
    regler.addEventListener("input", () => { halt(); hand = performance.now(); setze((regler.value - 1) / (bis - 1), false); });
    regler.addEventListener("keydown", (e) => {
      const spalten = { ArrowRight: 10, ArrowUp: 10, ArrowLeft: -10, ArrowDown: -10, PageUp: 100, PageDown: -100, Home: -bis, End: bis }[e.key];
      if (!spalten || mitTaste(e)) return;
      e.preventDefault(); halt(); hand = 0;
      setze(ort + spalten / (bis - 1), true);
    });

    /* Maus und Finger bewegen den ganzen Streifen. Mit dem Finger gilt erst eine waagrechte Bewegung oder ein Tippen:
       Wer über den Regler hinweg die Seite scrollt, verstellt nichts. */
    let zug = null;
    const weite = () => strecke.clientWidth - griff.offsetWidth;
    const nach = (e) => { hand = performance.now(); setze((e.clientX - strecke.getBoundingClientRect().left - zug.greift) / weite(), true); };
    const los = (e) => { zug.zieht = true; strecke.dataset.greift = ""; strecke.setPointerCapture(e.pointerId); };
    const ende = () => { zug = null; delete strecke.dataset.greift; };
    strecke.addEventListener("pointerdown", (e) => {
      if (e.button || zug) return;
      halt();
      kasten.style.overflowX = "hidden"; void kasten.offsetWidth; kasten.style.overflowX = "";  /* einen nachrollenden Kasten anhalten */
      const x = e.clientX - griff.getBoundingClientRect().left, daneben = x < 0 || x > griff.offsetWidth;
      zug = { id: e.pointerId, x: e.clientX, y: e.clientY, daneben, greift: daneben ? griff.offsetWidth / 2 : x };
      if (e.pointerType === "mouse") { e.preventDefault(); regler.focus({ preventScroll: true, focusVisible: false }); los(e); if (daneben) nach(e); }
    });
    strecke.addEventListener("pointermove", (e) => {
      if (!zug || e.pointerId !== zug.id) return;
      const dx = Math.abs(e.clientX - zug.x), dy = Math.abs(e.clientY - zug.y);
      if (!zug.zieht && Math.max(dx, dy) >= 8) { if (dx >= dy) los(e); else return ende(); }
      if (zug.zieht) nach(e);
    });
    strecke.addEventListener("pointerup", (e) => {
      if (!zug || e.pointerId !== zug.id) return;
      if (!zug.zieht && zug.daneben) gleite((e.clientX - strecke.getBoundingClientRect().left - zug.greift) / weite());
      ende();
    });
    ["pointercancel", "lostpointercapture"].forEach((art) => strecke.addEventListener(art, ende));

    const sage = () => { meldung.textContent = ort > 0.98 ? marke.textContent + ". " + urteil.textContent : texte.spalte + " 1"; };
    knopf.addEventListener("click", () => gleite(ort > 0.98 ? 0 : 1, sage));

    /* Mit der Maus lässt sich die Zeile selbst greifen und schieben. */
    let griffZeile = null;
    kasten.addEventListener("pointerdown", (e) => {
      halt();
      if (e.pointerType !== "mouse" || e.button) return;
      griffZeile = { x: e.clientX, von: kasten.scrollLeft };
      kasten.setPointerCapture(e.pointerId);
      kasten.dataset.greift = "";
    });
    kasten.addEventListener("pointermove", (e) => { if (griffZeile) kasten.scrollLeft = griffZeile.von - (e.clientX - griffZeile.x); });
    ["pointerup", "pointercancel", "lostpointercapture"].forEach((art) => kasten.addEventListener(art, () => { griffZeile = null; delete kasten.dataset.greift; }));
    kasten.addEventListener("wheel", halt, { passive: true });
    kasten.addEventListener("keydown", (e) => {
      if (mitTaste(e) || (e.key !== "Home" && e.key !== "End")) return halt();
      e.preventDefault();
      gleite(e.key === "End" ? 1 : 0, sage);
    });

    /* Beim ersten Erscheinen ruckt der Griff zweimal an: So sieht man, dass er sich ziehen lässt. */
    if (!ruhig.matches && "IntersectionObserver" in window) {
      const wache = new IntersectionObserver((es) => {
        if (!es.some((e) => e.isIntersecting)) return;
        wache.disconnect();
        if (ort < 0.02) strecke.dataset.lockt = "";
      }, { threshold: 1 });
      wache.observe(strecke);
      griff.addEventListener("animationend", () => { delete strecke.dataset.lockt; });
    }

    const neuMessen = () => { messWeg(); if (!lauf) setze(ort, true); };
    new ResizeObserver(neuMessen).observe(kasten);
    if (D.fonts && D.fonts.ready) D.fonts.ready.then(neuMessen);
    neuMessen();
  }

  /* ---------- Nachtschule: Runden zu je drei Fragen, und nach jeder Antwort steht der Prüfer woanders ----------
     Wer richtig antwortet, schiebt ihn eine Station weg, sonst kommt er eine näher. Geladen wird immer nur, was als Nächstes möglich ist. */
  function gang() {
    const kasten = el(".abfrage"), flur = el(".flur"), fragen = alle(".fragen>li", kasten), texte = kasten.dataset;
    const STATIONEN = ["leer", "17m", "9m", "5m", "3m", "1m"], ANFANG = 3, ENDE = STATIONEN.length - 1, JE = 3;
    const erstes = flur.firstElementChild, bilder = { [ANFANG]: erstes };
    let ort = ANFANG, nr = 0, schritt = 0, richtige = 0;  /* nr zählt über alle Runden */

    function hole(n) {
      if (n < 0 || n > ENDE || bilder[n]) return bilder[n];
      const neu = bilder[n] = erstes.cloneNode(true);
      delete neu.dataset.da;
      alle("source,img", neu).forEach((x) => ["srcset", "src"].forEach((a) => {
        if (x.hasAttribute(a)) x.setAttribute(a, x.getAttribute(a).replaceAll("gang-" + STATIONEN[ANFANG], "gang-" + STATIONEN[n]));
      }));
      const bild = el("img", neu);
      bild.alt = ""; bild.loading = "eager";
      flur.append(neu);
      return neu;
    }
    const nachbarn = () => { hole(ort - 1); hole(ort + 1); };
    const warte = (ms) => new Promise((fertig) => setTimeout(fertig, ms));
    async function zeige(naeher, heller) {
      const dies = ++schritt, bild = hole(ort), ueberholt = () => dies !== schritt;  /* wer schnell tippt, ist schon beim nächsten Bild */
      delete flur.dataset.dunkel; delete flur.dataset.hell;
      try { await el("img", bild).decode(); } catch (e) { /* ohne Bild geht das Spiel im Text weiter */ }
      if (ueberholt()) return;
      const flackern = naeher && !ruhig.matches;
      if (flackern) { flur.dataset.dunkel = ""; await warte(140); if (ueberholt()) return; }  /* Licht aus, Licht an: Er steht näher. */
      for (const n in bilder) bilder[n].toggleAttribute("data-da", bilder[n] === bild);
      if (flackern) { await warte(90); if (ueberholt()) return; delete flur.dataset.dunkel; }
      if (heller) flur.dataset.hell = "";  /* richtig: Die Lampen leuchten kurz auf, siehe seite.css */
      nachbarn();
    }
    /* Auflösung und nächste Frage stehen dort, wo gerade noch geklickt wurde: Der zweite Klick eines Doppelklicks zählt nicht. */
    let seit = -999;
    const doppelt = () => performance.now() - seit < 400;
    function frage(n) {
      nr = n; seit = performance.now();
      fragen.forEach((f, i) => { f.toggleAttribute("data-da", i === n); if (i >= n || n % JE === 0) delete f.dataset.geloest; });
    }
    const letzte = (f) => fragen.indexOf(f) % JE === JE - 1;
    function sage(f, urteil, lage, meter, stand, getippt) {
      el(".wie", f).textContent = urteil;
      el(".getippt", f).innerHTML = getippt || "";  /* die eigene Antwort, durchgestrichen; der Text stammt aus dem Knopf */
      el(".lage", f).textContent = lage.replace("{}", meter);
      el(".stand", f).textContent = letzte(f) ? texte.ergebnis.replace("{}", stand) : "";  /* wie viele stimmen, steht nur am Ende da */
    }
    /* Alle vier Ausgänge liegen unsichtbar unter der Auflösung: So ist jede von Anfang an gleich hoch, und beim Antworten springt nichts. */
    const AUSGAENGE = [[texte.richtig, texte.weg], [texte.richtig, texte.zurueck], [texte.falsch, texte.naeher], [texte.falsch, texte.erwischt]];
    const antwort = (b) => el(".t", b).innerHTML;
    fragen.forEach((f) => AUSGAENGE.forEach(([urteil, lage]) => {
      const laengste = alle(".antworten button:not([data-stimmt])", f).map(antwort).sort((a, b) => b.length - a.length)[0];
      sage(f, urteil, lage, 17, 0, urteil === texte.falsch && laengste);
      const faelle = el(".faelle", f), fall = faelle.firstElementChild.cloneNode(true);
      fall.setAttribute("aria-hidden", "true");
      faelle.append(fall);
    }));
    /* Ergebnis weitergeben: am Handy über das Teilen-Menü, sonst über die Zwischenablage. */
    const teilen = alle(".teilen", kasten), beschriftung = teilen[0].textContent, meldung = D.createElement("span");
    meldung.className = "sr-only";
    meldung.setAttribute("role", "status");
    kasten.append(meldung);
    teilen.forEach((b) => b.addEventListener("click", async () => {
      if (doppelt()) return;
      const text = ort === ENDE ? texte.geteiltErwischt : texte.geteilt.replace("{}", richtige), url = el("link[rel=canonical]").href + "#nachtschule";
      try {
        if (navigator.share && matchMedia("(pointer:coarse)").matches) return await navigator.share({ text, url });
        await navigator.clipboard.writeText(text + " " + url);
        b.textContent = meldung.textContent = texte.kopiert;
      } catch (fehler) { if (fehler.name !== "AbortError") b.textContent = meldung.textContent = texte.kopierfehler; }
    }));
    function antworte(f, b) {
      const stimmt = "stimmt" in b.dataset;
      seit = performance.now();
      ort = Math.min(ENDE, Math.max(0, ort + (stimmt ? -1 : 1)));
      richtige += stimmt;
      const vorbei = ort === ENDE || letzte(f), meter = parseInt(STATIONEN[ort], 10);
      const lage = ort === ENDE ? texte.erwischt : ort === 0 ? texte.weg : stimmt ? texte.zurueck : texte.naeher;
      sage(f, stimmt ? texte.richtig : texte.falsch, lage, meter, richtige, !stimmt && antwort(b));
      f.toggleAttribute("data-richtig", stimmt);
      const weiter = el(".aufloesung button", f);
      weiter.textContent = vorbei ? texte.nochmal : texte.weiter;
      weiter.onclick = () => {
        if (doppelt()) return;
        if (vorbei) { ort = ANFANG; richtige = 0; zeige(false); }
        frage(vorbei ? (Math.floor(nr / JE) + 1) * JE % fragen.length : nr + 1);  /* die nächste Runde hat andere Fragen */
        el(".wortlaut", fragen[nr]).focus({ preventScroll: true });  /* die Frage wird vorgelesen, Tab führt zur ersten Antwort, und gehaltenes Enter löst nichts aus */
      };
      teilen.forEach((b) => { b.textContent = beschriftung; b.toggleAttribute("data-da", vorbei); });
      meldung.textContent = "";
      f.dataset.geloest = "";
      el(".aufloesung", f).focus({ preventScroll: true });  /* so wird die Auflösung vorgelesen, und Tab führt zum Knopf */
      zeige(!stimmt, stimmt);
    }
    fragen.forEach((f) => alle(".antworten button", f).forEach((b) => b.addEventListener("click", () => { if (!doppelt()) antworte(f, b); })));
    ["pointerenter", "focusin"].forEach((art) => kasten.addEventListener(art, nachbarn, { once: true }));
    flur.addEventListener("animationend", () => { delete flur.dataset.hell; });
    erstes.dataset.da = ""; flur.dataset.spielt = "";
    frage(0);
    kasten.hidden = false;
  }

  [falten, kopfleiste, raten, probe, gang].forEach((f) => { try { f(); } catch (e) { console.error(e); } });
})();
