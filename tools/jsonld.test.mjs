// Selbsttest für tools/jsonld.mjs (Punkt 12 in check.mjs).   node --test tools/jsonld.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { knotenVon, ldBloecke, metaDaten, pruefeJsonLd, ueberschrift } from './jsonld.mjs';

const B = 'https://beispiel.test';
const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;
const ich = { '@id': `${B}/#stefan` };

const artikel = (extra = {}) => ({
  '@context': 'https://schema.org', '@type': 'TechArticle', headline: 'Eine Fallstudie',
  datePublished: '2026-10-29', inLanguage: 'de-AT', mainEntityOfPage: `${B}/fall.html`, author: ich, ...extra,
});
const artikelSeite = (block = ld(artikel())) => `<!doctype html><html lang="de"><head>${block}</head><body>
<h1>Eine Fallstudie. <span>Untertitel.</span></h1>
<p class="meta">Fehler am <time datetime="2026-10-10">10. Oktober</time> · Fix am <time datetime="2026-10-29">29. Oktober</time></p>
<p>Später: <time datetime="2026-11-30">30. November</time></p></body></html>`;

const projekt = (pfad, extra = {}) => ({
  '@type': 'SoftwareSourceCode', name: 'Werkzeug', url: `${B}${pfad}#p-werkzeug`,
  codeRepository: 'https://github.com/konto/werkzeug', author: ich, ...extra,
});
const startSeite = (pfad, graph, lang = 'de') => `<!doctype html><html lang="${lang}"><head>${ld({ '@context': 'https://schema.org', '@graph': graph })}</head><body>
<a href="https://github.com/konto">Profil</a>
<section id="p-werkzeug"><h3 id="h-werkzeug">Werkzeug</h3><a href="https://github.com/konto/werkzeug">Code</a></section>
<section id="p-privat"><h3 id="h-privat">Privat</h3></section></body></html>`;

const seite = (html, canonical, noindex = false) => ({
  html,
  ids: [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]),
  noindex,
  canonical: canonical ? { attribute: { href: canonical } } : undefined,
});

function seiten(aendere = () => {}) {
  const d = {
    'index.html': startSeite('/', [projekt('/')]),
    'en/index.html': startSeite('/en/', [projekt('/en/')], 'en'),
    'fall.html': artikelSeite(),
    'notiz.html': '<html lang="de"><body><h1>Ohne Meta-Zeile</h1></body></html>',
  };
  aendere(d);
  const karte = new Map();
  const canon = { 'index.html': `${B}/`, 'en/index.html': `${B}/en/`, 'fall.html': `${B}/fall.html`, 'notiz.html': `${B}/notiz.html` };
  for (const [datei, html] of Object.entries(d)) karte.set(datei, seite(html, canon[datei] ?? `${B}/${datei}`, datei === '404.html'));
  return pruefeJsonLd(karte, B);
}

const genauEiner = (funde, muster) => {
  assert.equal(funde.length, 1, funde.join('\n'));
  assert.match(funde[0], muster);
};

test('Hilfen: Überschrift ohne Untertitel, Daten der Meta-Zeile, @graph flach', () => {
  const html = artikelSeite();
  assert.equal(ueberschrift(html), 'Eine Fallstudie');
  assert.deepEqual(metaDaten(html), ['2026-10-10', '2026-10-29']);
  assert.equal(metaDaten('<p>x</p>'), null);
  assert.equal(knotenVon({ '@graph': [{ a: 1 }, { b: 2 }] }).length, 2);
  assert.equal(ldBloecke(`${ld({ a: 1 })}<script>var x</script><script type="application/ld+json">{kaputt</script>`).length, 2);
});

test('saubere Seiten sind grün', () => {
  assert.deepEqual(seiten(), []);
});

test('kaputtes JSON wird gemeldet', () => {
  const funde = seiten((d) => { d['fall.html'] = artikelSeite('<script type="application/ld+json">{"@type": }</script>'); });
  assert.equal(funde.length, 2, funde.join('\n'));
  assert.match(funde[0], /fall\.html:1 .*kein gültiges JSON/);
  assert.match(funde[1], /ohne TechArticle/);
});

test('Artikelseite ohne TechArticle', () => {
  genauEiner(seiten((d) => { d['fall.html'] = artikelSeite(''); }), /fall\.html .*ohne TechArticle/);
});

test('noindex-Seite und Seite ohne Meta-Zeile brauchen keinen Artikel', () => {
  assert.deepEqual(seiten((d) => { d['404.html'] = artikelSeite(''); }), []);
});

test('headline muss zur h1 passen', () => {
  genauEiner(seiten((d) => { d['fall.html'] = artikelSeite(ld(artikel({ headline: 'Etwas anderes' }))); }), /headline "Etwas anderes" passt nicht zur <h1> "Eine Fallstudie"/);
});

test('datePublished muss aus der Meta-Zeile stammen', () => {
  genauEiner(seiten((d) => { d['fall.html'] = artikelSeite(ld(artikel({ datePublished: '2026-11-30' }))); }), /datePublished 2026-11-30 steht nicht/);
  genauEiner(seiten((d) => { d['fall.html'] = artikelSeite(ld(artikel({ dateModified: '2026-12-01' }))); }), /dateModified 2026-12-01/);
  assert.deepEqual(seiten((d) => { d['fall.html'] = artikelSeite(ld(artikel({ datePublished: '2026-10-10', dateModified: '2026-10-29' }))); }), []);
});

test('Sprache, canonical, Autor und Kontext', () => {
  genauEiner(seiten((d) => { d['fall.html'] = artikelSeite(ld(artikel({ inLanguage: 'en' }))); }), /inLanguage "en" passt nicht zu <html lang="de">/);
  genauEiner(seiten((d) => { d['fall.html'] = artikelSeite(ld(artikel({ mainEntityOfPage: `${B}/anders.html` }))); }), /mainEntityOfPage .*anders\.html ist nicht die canonical/);
  genauEiner(seiten((d) => { d['fall.html'] = artikelSeite(ld(artikel({ author: { name: 'Jemand' } }))); }), /ohne author/);
  genauEiner(seiten((d) => { d['fall.html'] = artikelSeite(ld(artikel({ '@context': 'https://example.org' }))); }), /@context/);
});

test('zwei Artikel auf einer Seite', () => {
  genauEiner(seiten((d) => { d['fall.html'] = artikelSeite(ld(artikel()) + ld(artikel())); }), /2 Artikel/);
});

test('Projekt muss auf eine Kachel der eigenen Seite zeigen und deren Namen tragen', () => {
  // Ein falsches Ziel fällt zusätzlich im DE/EN-Vergleich auf.
  for (const [url, muster] of [[`${B}/#p-weg`, /^index\.html:1 .*Sprungziel #p-weg gibt es/], [`${B}/en/#p-werkzeug`, /^index\.html:1 .*zeigt nicht auf eine Kachel dieser Seite/]]) {
    const funde = seiten((d) => { d['index.html'] = startSeite('/', [projekt('/', { url })]); });
    assert.equal(funde.length, 2, funde.join('\n'));
    assert.match(funde[0], muster);
    assert.match(funde[1], /^index\.html .*#p-werkzeug fehlt/);
  }
  genauEiner(seiten((d) => { d['index.html'] = startSeite('/', [projekt('/', { name: 'Hammer' })]); }), /heißt in der Kachel #p-werkzeug "Werkzeug"/);
});

test('verlinktes Repo fehlt im JSON-LD, Repo im JSON-LD nicht verlinkt', () => {
  const funde = seiten((d) => { d['index.html'] = startSeite('/', [projekt('/', { codeRepository: 'https://github.com/konto/anders' })]); });
  assert.equal(funde.length, 4, funde.join('\n'));
  assert.match(funde[0], /anders ist auf der Seite nicht verlinkt/);
  assert.match(funde[1], /werkzeug ist verlinkt, fehlt aber im JSON-LD/);
  assert.match(funde[2], /en\/index\.html .*anders fehlt/);
  assert.match(funde[3], /^index\.html .*werkzeug fehlt/);
});

test('privates Projekt als CreativeWork ohne Repo; DE und EN müssen gleich sein', () => {
  const privat = (pfad) => ({ '@type': 'CreativeWork', name: 'Privat', url: `${B}${pfad}#p-privat`, author: ich });
  assert.deepEqual(seiten((d) => {
    d['index.html'] = startSeite('/', [projekt('/'), privat('/')]);
    d['en/index.html'] = startSeite('/en/', [projekt('/en/'), privat('/en/')], 'en');
  }), []);
  genauEiner(seiten((d) => { d['index.html'] = startSeite('/', [projekt('/'), privat('/')]); }), /en\/index\.html .*#p-privat fehlt/);
});

test('die echte Seite ist grün', () => {
  const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
  const echte = new Map();
  for (const datei of ['index.html', 'en/index.html', 'jarvis.html', 'agent-board-fallstudie.html', 'en/agent-board-case-study.html']) {
    const html = readFileSync(join(wurzel, datei), 'utf8');
    echte.set(datei, seite(html, html.match(/<link rel="canonical" href="([^"]+)"/)?.[1]));
  }
  assert.deepEqual(pruefeJsonLd(echte, 'https://stefanpaun.page'), []);
});

test('Startseite mit Repo-Links ohne JSON-LD', () => {
  const funde = seiten((d) => { d['en/index.html'] = d['en/index.html'].replace(/<script[\s\S]*?<\/script>/, ''); });
  assert.match(funde[0], /^en\/index\.html .*ohne JSON-LD/);
});

test('Repo muss in der eigenen Kachel stehen, Teile (hasPart) zählen mit', () => {
  const zwei = (pfad, lang) => startSeite(pfad, [projekt(pfad, { name: 'Privat', url: `${B}${pfad}#p-privat` }), { '@type': 'CreativeWork', name: 'Werkzeug', url: `${B}${pfad}#p-werkzeug`, author: ich }], lang);
  const funde = seiten((d) => { d['index.html'] = zwei('/'); d['en/index.html'] = zwei('/en/', 'en'); });
  assert.equal(funde.length, 2, funde.join('\n'));
  assert.match(funde[0], /^index\.html:1 .*steht nicht in der Kachel #p-privat/);
  const teil = (pfad, lang) => startSeite(pfad, [{ '@type': 'CreativeWork', name: 'Werkzeug', url: `${B}${pfad}#p-werkzeug`, author: ich, hasPart: { '@type': 'SoftwareSourceCode', name: 'Teil', codeRepository: 'https://github.com/konto/werkzeug/' } }], lang);
  assert.deepEqual(seiten((d) => { d['index.html'] = teil('/'); d['en/index.html'] = teil('/en/', 'en'); }), []);
});
