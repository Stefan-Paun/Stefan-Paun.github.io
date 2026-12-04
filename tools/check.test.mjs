// Selbsttest für tools/check.mjs: baut eine kleine Seite in einem Temp-Ordner und prüft,
// dass sie grün ist und dass jede eingebaute Lücke gemeldet wird.   node --test tools/check.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { formatiere, normal, pruefe, pruefeFahrt, pruefeFakt, pruefeZahlen, tags, unlesbar, zahlen } from './check.mjs';
import { anzeige, zaehleFeldtest, zaehleFragen, zaehleLevels, zaehleSzenarien } from './zahlen.mjs';

const BASIS = 'https://beispiel.test';
const kopf = (pfad, extra = '') => `<!doctype html><html><head><title>t</title><link rel="canonical" href="${BASIS}${pfad}">${extra}</head>`;
const start = (praefix, zahl, sprache) => `${kopf(sprache === 'en' ? '/en/' : '/')}<body>
<main id="top"><h1 id="titel">Seite</h1>
<span class="num">${zahl}</span> Tests, Version 1.5.0, <time datetime="2026-10-31">${sprache === 'en' ? '31 October' : '31. Oktober'}</time>
<a href="#titel">hoch</a> <a href="${praefix}notiz.html#abschnitt">Notiz</a> <a href="${BASIS}/stackworks/">Projekt</a>
<picture><source srcset="${praefix}img/bild.webp 720w"><img src="${praefix}img/bild.webp" width="10" height="10" alt="Bild"></picture>
<script>const html = '<img src="gibt-es-nicht.png"> 999';</script>
</main></body></html>`;

function gutesRepo() {
  return {
    'CNAME': 'beispiel.test\n',
    'robots.txt': `User-agent: *\nAllow: /\n\nSitemap: ${BASIS}/sitemap.xml\n`,
    'sitemap.xml': `<urlset>
<url><loc>${BASIS}/</loc><xhtml:link rel="alternate" hreflang="en" href="${BASIS}/en/"/></url>
<url><loc>${BASIS}/en/</loc></url>
<url><loc>${BASIS}/notiz.html</loc></url>
<url><loc>${BASIS}/stackworks/</loc></url>
</urlset>`,
    'index.html': start('', '3.619', 'de'),
    'en/index.html': start('../', '3,619', 'en'),
    'notiz.html': `${kopf('/notiz.html')}<body><h2 id="abschnitt">A</h2><a href="./">Start</a></body></html>`,
    '404.html': '<!doctype html><html><head><title>404</title><meta name="robots" content="noindex"></head><body><a href="/">Start</a></body></html>',
    'img/bild.webp': '',
  };
}

function laufe(aendere = () => {}, mitOrdner = (ordner) => pruefe(ordner).funde) {
  const dateien = gutesRepo();
  aendere(dateien);
  const ordner = mkdtempSync(join(tmpdir(), 'check-'));
  try {
    for (const [pfad, inhalt] of Object.entries(dateien)) {
      if (inhalt === null) continue;
      mkdirSync(dirname(join(ordner, pfad)), { recursive: true });
      writeFileSync(join(ordner, pfad), inhalt);
    }
    return mitOrdner(ordner);
  } finally {
    rmSync(ordner, { recursive: true, force: true });
  }
}

const genauEiner = (funde, muster) => {
  assert.equal(funde.length, 1, funde.join('\n'));
  assert.match(funde[0], muster);
};

test('saubere Seite ist grün', () => {
  assert.deepEqual(laufe(), []);
});

test('indexierbare Seite fehlt in der Sitemap', () => {
  genauEiner(laufe((d) => { d['sitemap.xml'] = d['sitemap.xml'].replace(`<url><loc>${BASIS}/notiz.html</loc></url>\n`, ''); }), /^notiz\.html .*nicht in sitemap\.xml/);
});

test('Sitemap-Eintrag ohne Datei', () => {
  genauEiner(laufe((d) => { d['sitemap.xml'] = d['sitemap.xml'].replace('</urlset>', `<url><loc>${BASIS}/weg.html</loc></url></urlset>`); }), /^sitemap\.xml:6 .*weg\.html hat keine Datei/);
});

test('noindex-Seite in der Sitemap', () => {
  genauEiner(laufe((d) => { d['sitemap.xml'] = d['sitemap.xml'].replace('</urlset>', `<url><loc>${BASIS}/404.html</loc></url></urlset>`); }), /noindex/);
});

test('Bild ohne width und ohne alt', () => {
  const funde = laufe((d) => { d['notiz.html'] = d['notiz.html'].replace('<a href', '<img src="img/bild.webp" height="1">\n<a href'); });
  assert.equal(funde.length, 2, funde.join('\n'));
  assert.match(funde[0], /^notiz\.html:1 .*ohne width/);
  assert.match(funde[1], /ohne alt/);
});

test('leeres alt ist erlaubt (Schmuckbild)', () => {
  assert.deepEqual(laufe((d) => { d['notiz.html'] = d['notiz.html'].replace('<a href', '<img src="img/bild.webp" width="1" height="1" alt=""><a href'); }), []);
});

test('toter Link, totes srcset und totes Sprungziel', () => {
  genauEiner(laufe((d) => { d['notiz.html'] = d['notiz.html'].replace('href="./"', 'href="fehlt.html"'); }), /Link fehlt\.html zeigt auf keine vorhandene Datei/);
  genauEiner(laufe((d) => { d['img/bild.webp'] = null; d['en/index.html'] = d['en/index.html'].replace(/<picture>.*<\/picture>/, ''); d['index.html'] = d['index.html'].replace(/<img [^>]*>/, ''); }), /^index\.html:5 .*img\/bild\.webp/);
  genauEiner(laufe((d) => { d['notiz.html'] = d['notiz.html'].replace('id="abschnitt"', 'id="anders"'); }).filter((f) => f.startsWith('index.html')), /Sprungziel notiz\.html#abschnitt/);
});

test('Link aus dem Repo heraus wird nicht verfolgt', () => {
  genauEiner(laufe((d) => { d['notiz.html'] = d['notiz.html'].replace('href="./"', 'href="../../etc/hosts"'); }), /zeigt auf keine vorhandene Datei/);
});

test('DE und EN: ids und Zahlen müssen gleich sein', () => {
  genauEiner(laufe((d) => { d['en/index.html'] = d['en/index.html'].replace(' id="titel"', '').replace('href="#titel"', 'href="#top"'); d['index.html'] = d['index.html'].replace('href="#titel"', 'href="#top"'); }), /^en\/index\.html .*id="titel" fehlt/);
  genauEiner(laufe((d) => { d['en/index.html'] = d['en/index.html'].replace('3,619', '3,620'); }).filter((f) => f.includes('3.619')), /Zahl 3\.619 steht 1-mal im Text, in en\/index\.html 0-mal/);
});

test('DE und EN: auch Unterseiten, die per hreflang verbunden sind', () => {
  const paar = (d, zahlEn, idEn = 'kern') => {
    d['notiz.html'] = d['notiz.html'].replace('</head>', `<link rel="alternate" hreflang="en" href="${BASIS}/en/note.html"></head>`).replace('<a href="./">', '<p id="kern">386 Tests</p><a href="./">');
    d['en/note.html'] = `${kopf('/en/note.html')}<body><h2 id="abschnitt">A</h2><p id="${idEn}">${zahlEn} tests</p><a href="./">Start</a></body></html>`;
    d['sitemap.xml'] = d['sitemap.xml'].replace('</urlset>', `<url><loc>${BASIS}/en/note.html</loc></url>\n</urlset>`);
  };
  assert.deepEqual(laufe((d) => paar(d, '386')), []);
  genauEiner(laufe((d) => paar(d, '385')).filter((f) => f.includes('386')), /^notiz\.html .*Zahl 386 steht 1-mal im Text, in en\/note\.html 0-mal/);
  genauEiner(laufe((d) => paar(d, '386', 'anders')).filter((f) => f.includes('kern')), /^en\/note\.html .*id="kern" fehlt/);
  genauEiner(laufe((d) => { d['notiz.html'] = d['notiz.html'].replace('</head>', `<link rel="alternate" hreflang="en" href="${BASIS}/en/fehlt.html"></head>`); }), /hreflang="en" zeigt auf .*fehlt\.html, die Datei gibt es nicht/);
});

test('falsches oder fehlendes canonical', () => {
  genauEiner(laufe((d) => { d['notiz.html'] = d['notiz.html'].replace('/notiz.html">', '/">'); }), /^notiz\.html:1 .*canonical/);
  genauEiner(laufe((d) => { d['notiz.html'] = d['notiz.html'].replace(/<link rel="canonical"[^>]*>/, ''); }), /kein <link rel="canonical">/);
});

test('robots.txt und alte Adresse', () => {
  const alt = ['stefan-paun', 'github', 'io'].join('.');
  const funde = laufe((d) => { d['robots.txt'] = d['robots.txt'].replace('beispiel.test', alt); });
  assert.equal(funde.length, 2, funde.join('\n'));
  assert.match(funde[0], /^robots\.txt:4 .*Sitemap sollte/);
  assert.match(funde[1], /^robots\.txt:4 .*alte Adresse/);
});

test('CSP: Inline-Skript ohne Hash, style-Attribut, Seite ohne CSP', () => {
  const skript = `const html = '<img src="gibt-es-nicht.png"> 999';`;
  const hash = `'sha256-${createHash('sha256').update(skript).digest('base64')}'`;
  const mitCsp = (quellen) => (d) => {
    for (const datei of ['index.html', 'en/index.html', 'notiz.html', '404.html']) {
      d[datei] = d[datei].replace('<head>', `<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${quellen}; style-src 'self'">`);
    }
  };
  assert.deepEqual(laufe(mitCsp(`'self' ${hash}`)), []);
  const ohneHash = laufe(mitCsp("'self'"));
  assert.equal(ohneHash.length, 2, ohneHash.join('\n'));
  assert.match(ohneHash[0], /^en\/index\.html:6 .*Inline-<script> fehlt in der CSP/);
  assert.match(ohneHash[1], /^index\.html:6 .*Inline-<script> fehlt in der CSP/);
  genauEiner(laufe((d) => { mitCsp(`'self' ${hash}`)(d); d['notiz.html'] = d['notiz.html'].replace('<h2 ', '<h2 style="color:red" '); }), /^notiz\.html:1 .*style-Attribut an <h2>/);
  genauEiner(laufe((d) => { mitCsp(`'self' ${hash}`)(d); d['notiz.html'] = d['notiz.html'].replace(/<meta http-equiv[^>]*>/, ''); }), /^notiz\.html .*keine Content-Security-Policy/);
});

test('tags: Attribute mit > und Zeilennummern, zahlen: ohne Skript und <time>', () => {
  const liste = tags('<p>\n<img alt="a > b" src=x.png>\n<!-- <img src="y.png"> --></p>');
  assert.deepEqual(liste.map((t) => [t.name, t.zeile]), [['p', 1], ['img', 2]]);
  assert.equal(liste[1].attribute.alt, 'a > b');
  assert.deepEqual(zahlen('<p data-x="7">3.619 und 1,5 <time datetime="2026-11-01">1. November</time><script>42</script></p>'), ['3.619', '1,5']);
  assert.equal(normal('3.619'), normal('3,619'));
});

test('unlesbare Tags werden gemeldet statt verschluckt', () => {
  assert.deepEqual(unlesbar('<p>ok</p>\n<img src="x.png"class="y">'), [2]);
  genauEiner(laufe((d) => { d['notiz.html'] = d['notiz.html'].replace('<a href', '<img src="fehlt.png"class="x"><a href'); }), /^notiz\.html:1 .*Tag nicht lesbar/);
});

test('Kommentarzeichen im Skript verschluckt kein HTML', () => {
  assert.deepEqual(tags('<script>var a="<!--";</script>\n<img src="x.png">\n<!-- Fuss -->').map((t) => t.name), ['script', 'img']);
});

test('id fehlt in der DE-Seite, doppelte id, Entities sind keine Zahlen', () => {
  genauEiner(laufe((d) => { d['en/index.html'] = d['en/index.html'].replace('<h1 ', '<i id="nur-en"></i><h1 '); }), /^index\.html .*id="nur-en" fehlt/);
  genauEiner(laufe((d) => { d['notiz.html'] = d['notiz.html'].replace('<a href', '<i id="abschnitt"></i><a href'); }), /id="abschnitt" kommt 2-mal vor/);
  assert.deepEqual(zahlen('<p>a&#8211;b &nbsp; 7</p>'), ['7']);
});

test('Kommandozeile: Exit-Code 0 bzw. 1, auch über einen verlinkten Pfad, Symlinks im Baum werden übersprungen', () => {
  const skript = fileURLToPath(new URL('./check.mjs', import.meta.url));
  const starte = (pfad, ordner) => spawnSync(process.execPath, [pfad, ordner], { encoding: 'utf8' });
  laufe(() => {}, (ordner) => {
    symlinkSync(tmpdir(), join(ordner, 'hinaus'));
    const gut = starte(skript, ordner);
    assert.equal(gut.status, 0, gut.stderr);
    assert.match(gut.stdout, /Alles in Ordnung: 4 Seiten/);
    const verlinkt = join(ordner, 'img', 'werkzeug');
    symlinkSync(dirname(skript), verlinkt);
    assert.equal(starte(join(verlinkt, 'check.mjs'), ordner).status, 0);
    writeFileSync(join(ordner, 'robots.txt'), 'User-agent: *\n');
    const rot = starte(join(verlinkt, 'check.mjs'), ordner);
    assert.equal(rot.status, 1);
    assert.match(rot.stderr, /robots\.txt  nennt keine Sitemap/);
  });
});

// --- 8. Zahlen-Abgleich (tools/zahlen.json) ---

const ZAHLEN = { stand: '2026-11-17', projekte: {
  'agent-board': { repo: 'Stefan-Paun/agent-board', release: 'v1.6.0', tests: 304, anzeige: 300 },
  jarvis: { repo: 'privat', tests: 4451, anzeige: 4400 },
} };
const mitZahlen = (aenderung = {}) => (d) => {
  d['tools/zahlen.json'] = JSON.stringify(ZAHLEN);
  const block = (en) => `<p>Release <span data-zahl="agent-board.version">v1.6.0</span>, ${en ? 'over' : 'über'} <span data-zahl="agent-board.tests">300</span> Tests</p>
<table><tr><th>Tests</th><td class="c-typ v" data-zahl="jarvis.tests"><span class="q">${en ? 'over' : 'über'}</span>${en ? '4,400' : '4.400'}</td></tr></table>`;
  d['index.html'] = d['index.html'].replace('<html>', '<html lang="de">').replace('</main>', block(false) + '</main>');
  d['en/index.html'] = d['en/index.html'].replace('<html>', '<html lang="en">').replace('</main>', block(true) + '</main>');
  for (const [datei, f] of Object.entries(aenderung)) d[datei] = f(d[datei]);
};

test('Zahlen: anzeige rundet ab und bleibt echt kleiner, formatiere je Sprache', () => {
  assert.deepEqual([304, 300, 137, 149, 4451, 4400, 1000, 9].map(anzeige), [300, 290, 130, 140, 4400, 4300, 900, 0]);
  assert.equal(formatiere(4400, 'de'), '4.400');
  assert.equal(formatiere(4400, 'en'), '4,400');
  assert.equal(formatiere(300, 'en'), '300');
});

test('Zahlen: passende Seite ist grün, ohne zahlen.json wird nichts verlangt', () => {
  assert.deepEqual(laufe(mitZahlen()), []);
  assert.deepEqual(laufe((d) => { d['index.html'] = d['index.html'].replace('</main>', 'über 5 Tests</main>'); d['en/index.html'] = d['en/index.html'].replace('</main>', 'over 5 Tests</main>'); }), []);
});

test('Zahlen: falsche Testzahl, falsche Version, unmarkierte Zahl, fehlendes Projekt', () => {
  genauEiner(laufe(mitZahlen({ 'en/index.html': (h) => h.replace('4,400', '4,300') })).filter((f) => f.includes('jarvis')), /^en\/index\.html:\d+ .*jarvis: Testzahl "over 4,300" passt nicht, laut zahlen\.json "über 4,400"/);
  genauEiner(laufe(mitZahlen({ 'index.html': (h) => h.replace('4.400', '4,400'), 'en/index.html': (h) => h })).filter((f) => f.includes('jarvis')), /Testzahl "über 4,400" passt nicht/);
  const version = laufe(mitZahlen({ 'index.html': (h) => h.replace('>v1.6.0<', '>v1.7.0<'), 'en/index.html': (h) => h.replace('>v1.6.0<', '>v1.7.0<') }));
  assert.equal(version.length, 2, version.join('\n'));
  assert.match(version[0], /agent-board: Version "v1\.7\.0" passt nicht, aktuelles Release ist v1\.6\.0/);
  genauEiner(laufe(mitZahlen({ 'notiz.html': (h) => h.replace('</body>', 'über 3.600 automatische Tests</body>') })), /^notiz\.html .*"über 3\.600 automatische Tests" steht ohne data-zahl/);
  const fehlt = laufe(mitZahlen({ 'index.html': (h) => h.replace(' data-zahl="jarvis.tests"', ''), 'en/index.html': (h) => h.replace(' data-zahl="jarvis.tests"', '') }));
  assert.ok(fehlt.some((f) => /^index\.html .*jarvis: keine Stelle mit data-zahl/.test(f)), fehlt.join('\n'));
});

test('Zahlen: unstimmige zahlen.json und unbekanntes Projekt werden gemeldet', () => {
  const kaputt = structuredClone(ZAHLEN);
  kaputt.projekte.jarvis.anzeige = 4451;
  kaputt.projekte['agent-board'].fehlgeschlagen = 2;
  const funde = laufe((d) => { mitZahlen()(d); d['tools/zahlen.json'] = JSON.stringify(kaputt); }).filter((f) => f.startsWith('tools/zahlen.json'));
  assert.equal(funde.length, 2, funde.join('\n'));
  assert.match(funde.join('\n'), /agent-board: 2 rote Tests/);
  assert.match(funde.join('\n'), /jarvis: anzeige 4451 ist nicht kleiner als 4451/);
  genauEiner(laufe(mitZahlen({ 'notiz.html': (h) => h.replace('</body>', '<b data-zahl="glas.tests">1</b></body>') })), /Projekt glas fehlt in tools\/zahlen\.json/);
});

test('Kommandozeile: zahlen.mjs --pruefen gibt Exit 0 bei passender und Exit 1 bei falscher Zahl', () => {
  const skript = fileURLToPath(new URL('./zahlen.mjs', import.meta.url));
  const starte = (ordner) => spawnSync(process.execPath, [skript, '--pruefen', ordner], { encoding: 'utf8' });
  laufe(mitZahlen(), (ordner) => {
    const gut = starte(ordner);
    assert.equal(gut.status, 0, gut.stderr);
    assert.match(gut.stdout, /Zahlen-Abgleich in Ordnung/);
    const pfad = join(ordner, 'index.html');
    writeFileSync(pfad, readFileSync(pfad, 'utf8').replace('>300<', '>310<'));
    const rot = starte(ordner);
    assert.equal(rot.status, 1);
    assert.match(rot.stderr, /agent-board: Testzahl "310" passt nicht, laut zahlen\.json "über 300"/);
  });
});

// Runde 2 (Punkt 8): Kennwerte ohne Tests ("fakten" in zahlen.json)
const FAKTEN = { stackworks: { raetsel: 35, kapitel: 9 }, 'agent-board': { 'release-datum': '2026-11-17' } };
const mitFakten = (de, en) => (d) => {
  mitZahlen()(d);
  d['tools/zahlen.json'] = JSON.stringify({ ...ZAHLEN, fakten: FAKTEN });
  d['index.html'] = d['index.html'].replace('</main>', de + '</main>');
  d['en/index.html'] = d['en/index.html'].replace('</main>', en + '</main>');
};
const GUT_DE = '<p><span data-zahl="stackworks.raetsel">35</span> Rätsel in <span data-zahl="stackworks.kapitel">neun</span> Kapiteln, <time datetime="2026-11-17" data-zahl="agent-board.release-datum">17.11.2026</time></p>';
const GUT_EN = '<p><span data-zahl="stackworks.raetsel">35</span> puzzles in <span data-zahl="stackworks.kapitel">nine</span> chapters, <time datetime="2026-11-17" data-zahl="agent-board.release-datum">17 Nov 2026</time></p>';

test('Kennwerte: Zahl als Ziffer oder Zahlwort, Datum im <time>, passende Seite ist grün', () => {
  assert.deepEqual(laufe(mitFakten(GUT_DE, GUT_EN)), []);
  assert.equal(pruefeFakt(9, 'neun', 'de', 'span', ''), null);
  assert.equal(pruefeFakt(9, '9', 'en', 'span', ''), null);
  assert.equal(pruefeFakt(1500, '1,500', 'en', 'span', ''), null);
  assert.match(pruefeFakt(9, 'acht', 'de', 'span', ''), /passt nicht/);
  assert.match(pruefeFakt('2026-11-17', '17.11.2026', 'de', 'span', ''), /gehört in ein <time/);
});

test('Kennwerte: falsche Zahl, falsches Datum und fehlender Kennwert werden gemeldet, auch auf Unterseiten', () => {
  const falsch = laufe(mitFakten(GUT_DE.replace('>35<', '>30<').replace('>neun<', '>acht<'), GUT_EN.replace('datetime="2026-11-17"', 'datetime="2026-11-01"'))).filter((f) => f.includes('passt nicht'));
  assert.equal(falsch.length, 3, falsch.join('\n'));
  assert.match(falsch.join('\n'), /index\.html:\d+ +stackworks\.raetsel: "30" passt nicht, laut zahlen\.json 35/);
  assert.match(falsch.join('\n'), /stackworks\.kapitel: "acht" passt nicht/);
  assert.match(falsch.join('\n'), /en\/index\.html:\d+ +agent-board\.release-datum: Datum 2026-11-01 passt nicht/);
  const unter = laufe((d) => { mitFakten(GUT_DE, GUT_EN)(d); d['notiz.html'] = d['notiz.html'].replace('</body>', '<b data-zahl="stackworks.levels">35</b></body>'); });
  genauEiner(unter, /^notiz\.html:\d+ +data-zahl="stackworks\.levels": Kennwert fehlt in tools\/zahlen\.json/);
});

test('Kennwerte messen: Levels und Kapitel aus der Dateiliste, Szenarien aus Quelltext und README', () => {
  assert.deepEqual(zaehleLevels(['levels/0-1-a.lvl', 'levels/0-2-b.lvl', 'levels/8-5-c.lvl', 'levels/manifest.txt', '']), { raetsel: 3, kapitel: 2 });
  const quelle = "export const s = [\n  {\n    id: 'a',\n    severity: 'high',\n  },\n  {\n    id: 'b',\n    severity: 'control',\n  },\n  {\n    id: 'c',\n  },\n];";
  assert.deepEqual(zaehleSzenarien(quelle, '# full corpus (v1 + v2, 36 scenarios)'), { 'szenarien-v1': 2, 'kontrollen-v1': 1, 'szenarien-gesamt': 36 });
  assert.equal(zaehleSzenarien(quelle, 'kein Satz')['szenarien-gesamt'], null);
});

// Runde 3 (P1): von Hand geführte Zahlen (Feldtest, Fragen, Szenarien) laufen über zahlen.json
test('Kennwerte messen: Angriffe und Kontrollen mit v2, Feldtest-Tabelle, Fragen-IDs', () => {
  const v1 = "export const s = [\n  {\n    id: 'a',\n    severity: 'high',\n  },\n  {\n    id: 'b',\n    severity: 'control',\n  },\n];";
  const v2 = "function pair({ id }) {}\nexport const v2 = [\n  ...pair({\n    id: 'x',\n  }),\n  ...pair({\n    id: 'y',\n  }),\n];";
  assert.deepEqual(zaehleSzenarien(v1, '# full corpus (v1 + v2, 6 scenarios)', v2),
    { 'szenarien-v1': 1, 'kontrollen-v1': 1, 'szenarien-gesamt': 6, 'angriffe-gesamt': 3, 'kontrollen-gesamt': 3 });
  const readme = '## What it checks\n| a | 9 | block |\n## Field test (2026-11-01)\n\n| Set | PRs | Result |\n|---|---:|---|\n| bad | 3 | all **block** (markers) |\n| big | 15 | clean |\n| fonts | 6 | clean |\n\n## What it does not do\n| x | 7 | clean |';
  assert.deepEqual(zaehleFeldtest(readme), { 'feldtest-blockiert': 3, 'feldtest-sauber': 21 });
  assert.deepEqual(zaehleFeldtest('kein Feldtest'), { 'feldtest-blockiert': 0, 'feldtest-sauber': 0 });
  assert.equal(zaehleFragen('mathe:a\n\n# Kommentar\nlatein:b\n'), 2);
});

const FAKTEN3 = { ...FAKTEN, nachtschule: { fragen: 1529, 'fragen-anzeige': 1500 }, 'pr-airlock': { 'feldtest-sauber': 31 } };
const mitFakten3 = (de, en, fakten = FAKTEN3) => (d) => {
  mitZahlen()(d);
  d['tools/zahlen.json'] = JSON.stringify({ ...ZAHLEN, fakten });
  d['index.html'] = d['index.html'].replace('</main>', de + '</main>');
  d['en/index.html'] = d['en/index.html'].replace('</main>', en + '</main>');
};

test('Handzahlen: "über N Fragen" und "N PRs" markiert sind grün, unmarkiert gemeldet, durchgestrichen egal', () => {
  const de = '<p>über <span data-zahl="nachtschule.fragen-anzeige">1.500</span> Fragen, in <span data-zahl="pr-airlock.feldtest-sauber">31</span> gemergten PRs, <s>0 Fehlalarme in 50 echten PRs</s></p>';
  const en = '<p>over <span data-zahl="nachtschule.fragen-anzeige">1,500</span> questions, on <span data-zahl="pr-airlock.feldtest-sauber">31</span> merged PRs, <s>0 false alarms in 50 real PRs</s></p>';
  assert.deepEqual(laufe(mitFakten3(de, en)), []);
  const roh = laufe(mitFakten3('<p>über 1.500 Fragen, in 31 gemergten PRs</p>', '<p>over 1,500 questions, on 31 merged PRs</p>'));
  assert.equal(roh.length, 4, roh.join('\n'));
  assert.match(roh.join('\n'), /index\.html +"über 1\.500 Fragen" steht ohne data-zahl/);
  assert.match(roh.join('\n'), /en\/index\.html +"31 merged PRs" steht ohne data-zahl/);
});

test('Handzahlen: "-anzeige" muss echt kleiner sein als der gemessene Wert', () => {
  const funde = laufe(mitFakten3('', '', { ...FAKTEN3, nachtschule: { fragen: 1500, 'fragen-anzeige': 1500 } })).filter((f) => f.startsWith('tools/zahlen.json'));
  genauEiner(funde, /nachtschule\.fragen-anzeige: 1500 ist nicht kleiner als 1500/);
  genauEiner(laufe(mitFakten3('', '', { ...FAKTEN3, nachtschule: { 'fragen-anzeige': 1500 } })).filter((f) => f.startsWith('tools/zahlen.json')), /Zahl oder Grundwert fehlt/);
});

// Runde 5: Projektzeilen der Fahrt in den Chip
const pinA = (n, ziel) => `<a class="pin" href="#p-${ziel}" data-pin="${n}" data-block="agent"><span class="pin-no">0${n}</span></a>`;
const zeileA = (n, ziel, tab = ' tabindex="-1"') => `<a class="j-proj" href="#p-${ziel}" data-pin="${n}" data-block="agent"${tab}><span class="jp-no">0${n}</span></a>`;

test('Fahrt: passende Projektzeilen sind grün, Seite ohne Pins bleibt ungeprüft', () => {
  assert.deepEqual(pruefeFahrt(tags(pinA(1, 'a') + pinA(2, 'b') + zeileA(1, 'a') + zeileA(2, 'b'))), []);
  assert.deepEqual(pruefeFahrt(tags('<a href="#x">x</a>')), []);
});

test('Fahrt: falsches Ziel, fehlende und doppelte Zeile, Zeile ohne tabindex werden gemeldet', () => {
  const f = pruefeFahrt(tags(pinA(1, 'a') + pinA(2, 'b') + pinA(3, 'c') + zeileA(1, 'x') + zeileA(2, 'b', '') + zeileA(2, 'b') + zeileA(9, 'z')));
  assert.ok(f.some((t) => /Pin 1 zeigt auf #p-x/.test(t)), f.join('\n'));
  assert.ok(f.some((t) => /Pin 2 ohne tabindex/.test(t)), f.join('\n'));
  assert.ok(f.some((t) => /Pin 2 hat 2 statt genau einer/.test(t)), f.join('\n'));
  assert.ok(f.some((t) => /Pin 3 hat 0 statt genau einer/.test(t)), f.join('\n'));
  assert.ok(f.some((t) => /Pin 9 hat keinen Pin am Chip/.test(t)), f.join('\n'));
});

test('Fahrt: echte Startseiten DE und EN haben elf Projektzeilen mit den Zielen der elf Pins', () => {
  const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
  for (const datei of ['index.html', 'en/index.html']) {
    const alle = tags(readFileSync(join(wurzel, datei), 'utf8'));
    assert.deepEqual(pruefeFahrt(alle), [], datei);
    const zeilen = alle.filter((t) => t.name === 'a' && / j-proj /.test(` ${t.attribute.class} `));
    const pins = alle.filter((t) => t.name === 'a' && / pin /.test(` ${t.attribute.class} `));
    assert.equal(zeilen.length, 11, datei);
    assert.equal(pins.length, 11, datei);
    assert.deepEqual(zeilen.map((t) => [t.attribute['data-pin'], t.attribute.href]), pins.map((t) => [t.attribute['data-pin'], t.attribute.href]), datei);
  }
});
