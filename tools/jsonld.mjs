// Prüfung der strukturierten Daten (<script type="application/ld+json">), Punkt 12 in check.mjs.
// Reines Node (>= 20), keine Abhängigkeiten, kein Netz.
//
// Geprüft wird:
//   - Jeder ld+json-Block ist gültiges JSON mit @context schema.org.
//   - Artikelseiten (indexierbar, keine Startseite, mit <p class="meta"> und <time>) haben genau
//     einen TechArticle: headline = Text der <h1> ohne Untertitel, datePublished/dateModified =
//     ein <time datetime> aus der Meta-Zeile, inLanguage passt zu <html lang>, mainEntityOfPage
//     = canonical, author = Stefan Paun.
//   - Startseiten: Jedes Projekt im JSON-LD (SoftwareSourceCode, CreativeWork) zeigt mit url auf
//     eine Kachel (#id) dieser Seite und trägt deren Überschrift als name. codeRepository steht
//     als Link auf der Seite, und jedes auf der Seite verlinkte Repo (github.com/<konto>/<repo>)
//     steht im JSON-LD. DE und EN nennen dieselben Projekte.

const ARTIKEL = new Set(['TechArticle', 'Article', 'BlogPosting']);
const PROJEKT = new Set(['SoftwareSourceCode', 'CreativeWork']);
const STARTSEITEN = ['index.html', 'en/index.html'];

const zeileVon = (text, index) => text.slice(0, index).split('\n').length;
const HTML_ZEICHEN = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ', '#160': ' ' };
const ohneTags = (stueck) => stueck
  .replace(/<[^>]*>/g, '')
  .replace(/&(amp|lt|gt|quot|#39|nbsp|#160);/g, (_, n) => HTML_ZEICHEN[n])
  .replace(/\s+/g, ' ')
  .trim();
const typen = (knoten) => [knoten?.['@type']].flat().filter(Boolean);
const hatTyp = (knoten, menge) => typen(knoten).some((t) => menge.has(t));

// Alle ld+json-Blöcke einer Seite: [{ zeile, daten }] oder [{ zeile, fehler }].
export function ldBloecke(html) {
  const liste = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (!/type\s*=\s*["']?application\/ld\+json/i.test(m[1])) continue;
    const zeile = zeileVon(html, m.index);
    try { liste.push({ zeile, daten: JSON.parse(m[2]) }); } catch (e) { liste.push({ zeile, fehler: e.message }); }
  }
  return liste;
}

// Alle Knoten eines Blocks (oberste Ebene und @graph), flach.
export function knotenVon(daten) {
  const oben = Array.isArray(daten) ? daten : [daten];
  return oben.flatMap((k) => (Array.isArray(k?.['@graph']) ? k['@graph'] : [k])).filter((k) => k && typeof k === 'object');
}

// Text der ersten <h1> ohne <span>-Untertitel und ohne Schlusspunkt.
export function ueberschrift(html) {
  const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/i);
  if (!h1) return null;
  return ohneTags(h1[1].replace(/<span\b[^>]*>[\s\S]*?<\/span\s*>/gi, '')).replace(/[.:]$/, '').trim();
}

// datetime-Werte aus der Meta-Zeile unter der Überschrift (<p class="meta">); keine Zeile -> null.
export function metaDaten(html) {
  const meta = html.match(/<p\b[^>]*class="[^"]*\bmeta\b[^"]*"[^>]*>([\s\S]*?)<\/p\s*>/i);
  if (!meta) return null;
  return [...meta[1].matchAll(/<time\b[^>]*datetime="([^"]+)"/gi)].map((m) => m[1]);
}

const sprache = (html) => (html.match(/<html\b[^>]*\blang="([^"]+)"/i)?.[1] ?? '').toLowerCase();
const passtSprache = (wert, lang) => typeof wert === 'string' && lang && (wert.toLowerCase() === lang || wert.toLowerCase().startsWith(`${lang}-`));

// github.com/<konto>/<repo> ohne Schrägstrich am Ende und ohne .git; andere Adressen -> null.
const repoAdresse = (href) => {
  const m = href.match(/^https:\/\/github\.com\/([^/#?]+)\/([^/#?]+?)(?:\.git)?\/?$/);
  return m ? `https://github.com/${m[1]}/${m[2]}` : null;
};

// HTML der Kachel mit dieser id: vom Start-Tag bis zur nächsten <section> (Kacheln sind nicht verschachtelt).
function kachelHtml(html, id) {
  const start = html.search(new RegExp(`\\bid="${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
  if (start < 0) return '';
  const rest = html.slice(start);
  const ende = rest.slice(1).search(/<section\b/i);
  return ende < 0 ? rest : rest.slice(0, ende + 1);
}

// Überschriften der Kacheln: id der <section> -> Text ihrer <h3>.
function kacheln(html) {
  const karte = new Map();
  for (const m of html.matchAll(/<h3\b[^>]*\bid="h-([^"]+)"[^>]*>([\s\S]*?)<\/h3\s*>/gi)) {
    karte.set(`p-${m[1]}`, ohneTags(m[2].replace(/<span\b[^>]*class="[^"]*\b(pn|pin|sr-only)\b[^"]*"[^>]*>[\s\S]*?<\/span\s*>/gi, '')));
  }
  return karte;
}

// seiten: Map wie in check.mjs/pruefe() ({ html, ids, noindex, canonical }). basis: "https://domain".
export function pruefeJsonLd(seiten, basis) {
  const funde = [];
  const fund = (datei, zeile, text) => funde.push(`${datei}${zeile ? ':' + zeile : ''}  ${text}`);
  const autorOk = (a) => a && !Array.isArray(a) && (a['@id'] === `${basis}/#stefan` || a.name === 'Stefan Paun');
  const reposJe = new Map();

  for (const [datei, seite] of seiten) {
    const bloecke = ldBloecke(seite.html);
    const knoten = [];
    for (const b of bloecke) {
      if (b.fehler) { fund(datei, b.zeile, `ld+json ist kein gültiges JSON (${b.fehler})`); continue; }
      const kontexte = (Array.isArray(b.daten) ? b.daten : [b.daten]).map((k) => k?.['@context']);
      if (!kontexte.every((k) => typeof k === 'string' && /^https?:\/\/schema\.org\/?$/.test(k))) fund(datei, b.zeile, 'ld+json ohne "@context": "https://schema.org"');
      for (const k of knotenVon(b.daten)) knoten.push({ k, zeile: b.zeile });
    }
    const canonical = seite.canonical?.attribute?.href;
    const lang = sprache(seite.html);

    // Artikelseiten
    const daten = metaDaten(seite.html);
    const istArtikelseite = !STARTSEITEN.includes(datei) && !seite.noindex && canonical && daten?.length;
    const artikel = knoten.filter(({ k }) => hatTyp(k, ARTIKEL));
    if (istArtikelseite && !artikel.length) fund(datei, 0, 'Artikelseite ohne TechArticle im JSON-LD');
    if (artikel.length > 1) fund(datei, artikel[1].zeile, `${artikel.length} Artikel im JSON-LD, erwartet einer`);
    for (const { k, zeile } of artikel) {
      const soll = ueberschrift(seite.html);
      if (typeof k.headline !== 'string' || !k.headline) fund(datei, zeile, 'TechArticle ohne headline');
      else if (soll !== null && k.headline !== soll) fund(datei, zeile, `headline "${k.headline}" passt nicht zur <h1> "${soll}"`);
      for (const feld of ['datePublished', 'dateModified']) {
        if (feld === 'dateModified' && !(feld in k)) continue;
        if (typeof k[feld] !== 'string' || !k[feld]) fund(datei, zeile, `TechArticle ohne ${feld}`);
        else if (!(daten ?? []).includes(k[feld])) fund(datei, zeile, `${feld} ${k[feld]} steht nicht als <time datetime> in der Meta-Zeile (${(daten ?? []).join(', ') || 'keine'})`);
      }
      if (!passtSprache(k.inLanguage, lang)) fund(datei, zeile, `inLanguage "${k.inLanguage ?? ''}" passt nicht zu <html lang="${lang}">`);
      const haupt = typeof k.mainEntityOfPage === 'object' ? k.mainEntityOfPage?.['@id'] : k.mainEntityOfPage;
      if (!canonical) fund(datei, zeile, 'TechArticle auf einer Seite ohne canonical');
      else if (haupt !== canonical) fund(datei, zeile, `mainEntityOfPage ${haupt ?? '(fehlt)'} ist nicht die canonical ${canonical}`);
      if (!autorOk(k.author)) fund(datei, zeile, 'TechArticle ohne author Stefan Paun');
    }

    // Startseiten: Projekte
    if (!STARTSEITEN.includes(datei)) continue;
    const projekte = knoten.filter(({ k }) => hatTyp(k, PROJEKT) && !hatTyp(k, ARTIKEL));
    const titel = kacheln(seite.html);
    const ids = new Set(seite.ids ?? []);
    const links = new Set([...seite.html.matchAll(/<a\b[^>]*\bhref="([^"]+)"/gi)].map((m) => m[1]));
    const repoLinks = new Set([...links].map(repoAdresse).filter(Boolean));
    if (!bloecke.length) {
      if (repoLinks.size) fund(datei, 0, 'Startseite mit Repo-Links, aber ohne JSON-LD');
      continue;
    }
    const imLd = new Set();
    const ziele = new Set();
    for (const { k, zeile } of projekte) {
      const name = k.name ?? '(ohne name)';
      const url = typeof k.url === 'string' ? k.url : '';
      const [vorne, ziel] = url.split('#');
      if (!url || !ziel || vorne !== canonical) fund(datei, zeile, `${name}: url ${url || '(fehlt)'} zeigt nicht auf eine Kachel dieser Seite (${canonical ?? '?'}#…)`);
      else if (!ids.has(ziel)) fund(datei, zeile, `${name}: Sprungziel #${ziel} gibt es auf der Seite nicht`);
      else {
        ziele.add(ziel);
        if (titel.has(ziel) && titel.get(ziel) !== k.name) fund(datei, zeile, `${name}: heißt in der Kachel #${ziel} "${titel.get(ziel)}"`);
      }
      if (!autorOk(k.author)) fund(datei, zeile, `${name}: ohne author Stefan Paun`);
      // Repos des Projekts selbst und seiner Teile (hasPart), jeweils in der eigenen Kachel verlinkt.
      const kachel = ziel && ids.has(ziel) ? kachelHtml(seite.html, ziel) : '';
      const kachelRepos = new Set([...kachel.matchAll(/<a\b[^>]*\bhref="([^"]+)"/gi)].map((m) => repoAdresse(m[1])).filter(Boolean));
      for (const teil of [k, ...[k.hasPart ?? []].flat()]) {
        if (!hatTyp(teil, new Set(['SoftwareSourceCode']))) continue;
        const repo = typeof teil.codeRepository === 'string' ? repoAdresse(teil.codeRepository) : null;
        if (!repo) { fund(datei, zeile, `${name}: SoftwareSourceCode ohne codeRepository`); continue; }
        imLd.add(repo);
        if (!repoLinks.has(repo)) fund(datei, zeile, `${name}: codeRepository ${repo} ist auf der Seite nicht verlinkt`);
        else if (kachel && !kachelRepos.has(repo)) fund(datei, zeile, `${name}: codeRepository ${repo} steht nicht in der Kachel #${ziel}`);
      }
    }
    for (const repo of repoLinks) if (!imLd.has(repo)) fund(datei, 0, `Repo ${repo} ist verlinkt, fehlt aber im JSON-LD als SoftwareSourceCode`);
    reposJe.set(datei, { repos: imLd, ziele });
  }

  const [de, en] = STARTSEITEN.map((d) => reposJe.get(d));
  if (de && en) {
    for (const [a, b, dateiB] of [[de, en, STARTSEITEN[1]], [en, de, STARTSEITEN[0]]]) {
      for (const r of a.repos) if (!b.repos.has(r)) fund(dateiB, 0, `JSON-LD: ${r} fehlt (auf der anderen Startseite vorhanden)`);
      for (const z of a.ziele) if (!b.ziele.has(z)) fund(dateiB, 0, `JSON-LD: Projekt #${z} fehlt (auf der anderen Startseite vorhanden)`);
    }
  }
  return funde;
}
