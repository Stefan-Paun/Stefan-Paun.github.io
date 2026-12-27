// Selbsttest für tools/feed.mjs (Punkt 13 in check.mjs).   node --test tools/feed.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FEEDS, baueFeed, eintraege, pruefeFeeds } from './feed.mjs';

const B = 'https://beispiel.test';
const zeile = (datum, pins, text) => `<tr><th scope="row"><time datetime="${datum}">x</time></th><td>${pins.map((p) => `<a class="pinref" href="#${p}">01</a>`).join('')}</td><td><b>Projekt</b> ${text}</td></tr>`;
const start = (zeilen, kopf = '<link rel="alternate" type="application/atom+xml" href="feed.xml" title="t">') => `<html><head>${kopf}</head><body>
<table class="kv rev"><thead><tr><th>Datum</th></tr></thead><tbody>
${zeilen.join('\n')}
</tbody></table></body></html>`;
const ZEILEN = [zeile('2026-11-16', ['p-a'], 'ist neu &amp; schön, „mit“ <q>Zitat</q>.'), zeile('2026-11-01', ['p-b', 'p-c'], 'sind öffentlich.')];

function repo(aendere = () => {}) {
  const d = { 'index.html': start(ZEILEN), 'en/index.html': start(ZEILEN) };
  for (const f of FEEDS) d[f.feed] = baueFeed(d[f.seite], { basis: B, ...f });
  aendere(d);
  const dateien = new Set(Object.keys(d).filter((k) => d[k] !== null));
  return pruefeFeeds((rel) => d[rel], dateien, B);
}

test('Einträge aus dem Revisionsverlauf', () => {
  assert.deepEqual(eintraege(start(ZEILEN)), [
    { datum: '2026-11-16', ziele: ['p-a'], titel: 'Projekt ist neu & schön, „mit“ Zitat.' },
    { datum: '2026-11-01', ziele: ['p-b', 'p-c'], titel: 'Projekt sind öffentlich.' },
  ]);
  assert.deepEqual(eintraege('<table class="kv"><tbody><tr><td>x</td></tr></tbody></table>'), []);
});

test('Feed ist wohlgeformt, escaped und nimmt das neueste Datum', () => {
  const feed = baueFeed(start(ZEILEN), { basis: B, ...FEEDS[1] });
  assert.match(feed, /<title>Projekt ist neu &amp; schön, „mit“ Zitat\.<\/title>/);
  assert.match(feed, /<feed xmlns="http:\/\/www\.w3\.org\/2005\/Atom" xml:lang="en">/);
  assert.match(feed, /href="https:\/\/beispiel\.test\/en\/#p-b"/);
  assert.match(feed, /<id>tag:beispiel\.test,2026-11-01:en\/p-b\+p-c<\/id>/);
  assert.match(feed, /<feed[\s\S]*?<updated>2026-11-16T00:00:00Z<\/updated>/);
  assert.match(feed, /<link rel="self" type="application\/atom\+xml" href="https:\/\/beispiel\.test\/en\/feed\.xml"\/>/);
  assert.equal((feed.match(/<entry>/g) ?? []).length, 2);
  assert.doesNotMatch(feed, /<q>|<b>/);
});

test('unvollständige Zeile wird abgelehnt', () => {
  assert.throws(() => baueFeed(start([zeile('2026-11-16', [], 'ohne Pin')]), { basis: B, ...FEEDS[0] }), /Pin-Link/);
});

test('passender Feed ist grün', () => {
  assert.deepEqual(repo(), []);
});

test('veralteter oder fehlender Feed', () => {
  const funde = repo((d) => { d['index.html'] = start([zeile('2026-12-01', ['p-d'], 'ist dazugekommen.'), ...ZEILEN]); d['en/feed.xml'] = null; });
  assert.equal(funde.length, 2, funde.join('\n'));
  assert.match(funde[0], /^feed\.xml .*passt nicht zum Revisionsverlauf/);
  assert.match(funde[1], /^en\/feed\.xml .*fehlt/);
});

test('Verweis im head fehlt oder zeigt woandershin', () => {
  const funde = repo((d) => { d['index.html'] = start(ZEILEN, ''); d['en/index.html'] = start(ZEILEN, '<link rel="alternate" type="application/atom+xml" href="../feed.xml">'); });
  assert.equal(funde.length, 2, funde.join('\n'));
  assert.match(funde[0], /^index\.html .*fehlt/);
  assert.match(funde[1], /^en\/index\.html .*href="feed\.xml"/);
});

test('Startseite ohne Revisionsverlauf braucht keinen Feed', () => {
  assert.deepEqual(repo((d) => { d['index.html'] = '<html><body></body></html>'; d['feed.xml'] = null; }), []);
});

test('die echten Feeds passen zu den echten Startseiten', () => {
  const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
  const lies = (rel) => readFileSync(join(wurzel, rel), 'utf8');
  const dateien = new Set(['index.html', 'en/index.html', 'feed.xml', 'en/feed.xml']);
  assert.deepEqual(pruefeFeeds(lies, dateien, `https://${lies('CNAME').trim()}`), []);
  assert.equal(eintraege(lies('index.html')).length, eintraege(lies('en/index.html')).length);
});

test('Entitäten werden gelesen, doppelte ids und unbekannte Entitäten abgelehnt', () => {
  assert.equal(eintraege(start([zeile('2026-11-16', ['p-a'], 'A &#8211; B &#x2014; C')]))[0].titel, 'Projekt A – B — C');
  assert.throws(() => baueFeed(start([zeile('2026-11-16', ['p-a'], 'eins'), zeile('2026-11-16', ['p-a'], 'zwei')]), { basis: B, ...FEEDS[0] }), /doppelt/);
  assert.throws(() => baueFeed(start([zeile('2026-11-16', ['p-a'], 'A &ndash; B')]), { basis: B, ...FEEDS[0] }), /Entität/);
  assert.deepEqual(eintraege('<table class="kv rev-alt"><tbody><tr><td>x</td></tr></tbody></table>'), []);
});
