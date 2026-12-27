#!/usr/bin/env node
// Atom-Feed aus dem Revisionsverlauf („Gerade.“ / „Now.“) der beiden Startseiten.
// Reines Node (>= 20), keine Abhängigkeiten, kein Netz.
//
//   node tools/feed.mjs [ordner]   schreibt feed.xml und en/feed.xml neu
//
// Quelle ist allein die Tabelle <table class="kv rev"> der Startseite: ein Eintrag je Zeile,
// Datum aus <time datetime>, Link auf die erste Pin-Kachel, Titel = Text der Spalte „Änderung“.
// Die Feeds werden also nie von Hand gepflegt. tools/check.mjs (Punkt 13) meldet, wenn ein Feed
// nicht mehr zur Tabelle passt.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const FEEDS = [
  { seite: 'index.html', feed: 'feed.xml', sprache: 'de', titel: 'Stefan Paun – Gerade', pfad: '/' },
  { seite: 'en/index.html', feed: 'en/feed.xml', sprache: 'en', titel: 'Stefan Paun – Now', pfad: '/en/' },
];

const HTML_ZEICHEN = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ', '#160': ' ' };
const ohneTags = (stueck) => stueck
  .replace(/<[^>]*>/g, '')
  .replace(/&#(x[0-9a-f]+|\d+);/gi, (_, n) => String.fromCodePoint(n[0].toLowerCase() === 'x' ? parseInt(n.slice(1), 16) : Number(n)))
  .replace(/&(amp|lt|gt|quot|nbsp);/g, (_, n) => HTML_ZEICHEN[n])
  .replace(/\s+/g, ' ')
  .trim();
const xml = (text) => text.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Zeilen des Revisionsverlaufs: [{ datum, ziele: ['p-matura', …], titel }]. Keine Tabelle -> [].
export function eintraege(html) {
  const tabelle = html.match(/<table\b[^>]*class="(?:[^"]*\s)?rev(?:\s[^"]*)?"[^>]*>([\s\S]*?)<\/table\s*>/i);
  if (!tabelle) return [];
  const rumpf = tabelle[1].match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody\s*>/i)?.[1] ?? '';
  const liste = [];
  for (const [, zeile] of rumpf.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr\s*>/gi)) {
    const datum = zeile.match(/<time\b[^>]*datetime="(\d{4}-\d{2}-\d{2})"/i)?.[1] ?? null;
    const ziele = [...zeile.matchAll(/<a\b[^>]*class="[^"]*\bpinref\b[^"]*"[^>]*href="#([^"]+)"/gi)].map((m) => m[1]);
    const zellen = [...zeile.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td\s*>/gi)];
    const titel = zellen.length ? ohneTags(zellen.at(-1)[1]) : '';
    liste.push({ datum, ziele, titel });
  }
  return liste;
}

// Der komplette Feed als Text. basis: "https://stefanpaun.page". Wirft bei unvollständigen Zeilen.
export function baueFeed(html, { basis, feed, sprache, titel, pfad }) {
  const liste = eintraege(html);
  const domain = new URL(basis).host;
  const seite = `${basis}${pfad}`;
  const vergeben = new Set();
  const zeilen = liste.map((e, i) => {
    if (!e.datum || !e.ziele.length || !e.titel) throw new Error(`Zeile ${i + 1} im Revisionsverlauf: Datum, Pin-Link oder Text fehlt`);
    if (/&[a-z]+;/i.test(e.titel)) throw new Error(`Zeile ${i + 1} im Revisionsverlauf: unbekannte HTML-Entität im Text, bitte als Zeichen schreiben`);
    const id = `${e.datum}:${sprache}/${e.ziele.join('+')}`;
    if (vergeben.has(id)) throw new Error(`Zeile ${i + 1} im Revisionsverlauf: gleiches Datum und gleiche Pins wie eine andere Zeile, die Feed-id wäre doppelt`);
    vergeben.add(id);
    return `  <entry>
    <title>${xml(e.titel)}</title>
    <link rel="alternate" type="text/html" href="${xml(`${seite}#${e.ziele[0]}`)}"/>
    <id>${xml(`tag:${domain},${e.datum}:${sprache}/${e.ziele.join('+')}`)}</id>
    <updated>${e.datum}T00:00:00Z</updated>
  </entry>
`;
  });
  const neuestes = liste.map((e) => e.datum).sort().at(-1) ?? '1970-01-01';
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- Erzeugt von tools/feed.mjs aus dem Revisionsverlauf von ${pfad === '/' ? 'index.html' : 'en/index.html'}. Nicht von Hand ändern. -->
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="${sprache}">
  <title>${xml(titel)}</title>
  <link rel="self" type="application/atom+xml" href="${xml(`${basis}/${feed}`)}"/>
  <link rel="alternate" type="text/html" href="${xml(`${seite}#jetzt`)}"/>
  <id>${xml(`tag:${domain},2026:feed/${sprache}`)}</id>
  <updated>${neuestes}T00:00:00Z</updated>
  <author><name>Stefan Paun</name><uri>${xml(`${basis}/`)}</uri></author>
${zeilen.join('')}</feed>
`;
}

// Punkt 13 in check.mjs: Hat eine Startseite einen Revisionsverlauf, muss ihr Feed genau so
// aussehen, wie baueFeed() ihn erzeugt, und die Startseite verweist im <head> auf ihn.
// lies(rel) liefert den Dateiinhalt, dateien ist die Menge der Repo-Dateien.
export function pruefeFeeds(lies, dateien, basis) {
  const funde = [];
  const fund = (datei, text) => funde.push(`${datei}  ${text}`);
  for (const f of FEEDS) {
    if (!dateien.has(f.seite)) continue;
    const html = lies(f.seite);
    if (!eintraege(html).length) continue;
    let soll;
    try { soll = baueFeed(html, { basis, ...f }); } catch (e) { fund(f.seite, e.message); continue; }
    if (!dateien.has(f.feed)) fund(f.feed, 'fehlt (node tools/feed.mjs)');
    else if (lies(f.feed) !== soll) fund(f.feed, `passt nicht zum Revisionsverlauf in ${f.seite} (node tools/feed.mjs)`);
    const verweis = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0])
      .find((t) => /\brel="alternate"/i.test(t) && /\btype="application\/atom\+xml"/i.test(t));
    if (!verweis) fund(f.seite, `<link rel="alternate" type="application/atom+xml"> auf ${f.feed} fehlt`);
    else if (verweis.match(/\bhref="([^"]*)"/i)?.[1] !== 'feed.xml') fund(f.seite, `Feed-Verweis sollte href="feed.xml" sein`);
  }
  return funde;
}

const direktGestartet = () => {
  try { return resolve(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; }
};

if (direktGestartet()) {
  const wurzel = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
  const basis = `https://${readFileSync(join(wurzel, 'CNAME'), 'utf8').trim()}`;
  for (const f of FEEDS) {
    const text = baueFeed(readFileSync(join(wurzel, f.seite), 'utf8'), { basis, ...f });
    writeFileSync(join(wurzel, f.feed), text);
    console.log(`${f.feed}: ${eintraege(readFileSync(join(wurzel, f.seite), 'utf8')).length} Einträge`);
  }
}
