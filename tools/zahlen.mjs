#!/usr/bin/env node
// Zahlen-Abgleich: Testzahlen und Release-Versionen der Nachbar-Repos für die Startseite.
//
//   node tools/zahlen.mjs              misst neu (origin/main jedes Repos) und schreibt tools/zahlen.json
//   node tools/zahlen.mjs --pruefen    vergleicht die Seite mit tools/zahlen.json, ohne Netz
//                                      Exit 0 = Seite passt, 1 = Funde (auch Teil von tools/check.mjs)
//   node tools/zahlen.mjs --fakten     misst nur die Kennwerte ohne Tests (siehe FAKTEN unten) und
//                                      schreibt sie in tools/zahlen.json; die Testzahlen bleiben, wie sie sind
//
// Gemessen wird immer der Stand von origin/main (nach git fetch), nie ein lokaler Branch:
//   - Node-Repos: `node --test` (wie im test-Skript der package.json) in einem frischen,
//     losgelösten Worktree; gezählt wird "# tests" aus der TAP-Ausgabe.
//   - Jarvis (privat, Python): nur statisch gezählt (Testmethoden "def test…" in test_*.py),
//     die Suite wird dafür nicht gestartet.
//   - Version: die höchste Release-Marke (Tag vX.Y.Z) auf origin, nicht package.json. Ein
//     gemergter, aber noch nicht getaggter Stand gilt also noch nicht als Release.
// Auf der Seite steht "über N": N ist die Testzahl, abgerundet auf Zehner (ab 1.000 auf
// Hunderter), und immer echt kleiner als die gemessene Zahl.
//
// Kennwerte ohne Tests ("fakten", Runde 2, 26.11.2026): statisch aus origin/main gelesen, nichts wird
// ausgeführt. Auf der Seite stehen sie mit data-zahl="<id>.<feld>" (z. B. stackworks.raetsel).
//   - stackworks: Rätsel = Dateien levels/*.lvl, Kapitel = verschiedene Kapitelnummern davor
//   - injection-bench: Szenarien v1 = Einträge mit id in lib/scenarios/index.mjs, Kontrollen = die mit
//     severity 'control'; Szenarien gesamt = Zahl aus dem README ("full corpus (v1 + v2, N scenarios)")
//   - agent-board: Datum der höchsten Release-Marke (Commit-Datum des Tags)
// Runde 3 (26.11.2026): die bisher von Hand geführten Zahlen kommen dazu.
//   - injection-bench: Angriffe und Kontrollen gesamt = v1 (index.mjs) plus je ein Paar aus Falle und
//     Kontrolle pro pair({…}) in lib/scenarios/v2.mjs; muss mit der Zahl im README übereinstimmen
//   - pr-airlock: Feldtest im README (Abschnitt "Field test (Datum)"): die Tabelle (geprüfte PRs, zu Unrecht
//     blockiert, Warnung, Hinweis, ohne Fund) und die darunter als "known attacks" genannten vergifteten PRs
//   - nachtschule (privates Repo matura-rallye): Fragen = Zeilen in tests/fragen-ids.txt, angezeigt "über N"
//   - unanswered: erster Suchlauf aus data/bericht.json (lokal, nicht im Repo; meta.gesamt, meta.when, Treffer je Quelle)
// Auf der Seite stehen sie mit data-zahl wie die anderen Kennwerte; tools/check.mjs prüft nur gegen
// zahlen.json und braucht die Repos nicht (läuft so auch im GitHub-Workflow).
//
// Die Repos werden lokal gesucht: $ZAHLEN_REPOS (Ordner mit den Klonen), sonst das Home-Verzeichnis.
// Einzelne Klone an anderer Stelle: $ZAHLEN_REPO_<ID> (z. B. ZAHLEN_REPO_NACHTSCHULE=/pfad/zum/klon).

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pruefeZahlen } from './check.mjs';

// id = Name in data-zahl="id.tests" und in zahlen.json; ordner = mögliche lokale Klon-Namen.
export const PROJEKTE = [
  { id: 'agent-board', repo: 'agent-board', ordner: ['agent-board'], release: true },
  { id: 'jarvis', repo: 'jarvis', ordner: ['jarvis'], privat: true },
  { id: 'detention', repo: 'detention', ordner: ['detention', 'nachsitzen'] },
  { id: 'injection-bench', repo: 'injection-bench', ordner: ['injection-bench', 'pruefstand'] },
  { id: 'pr-airlock', repo: 'pr-airlock', ordner: ['pr-airlock', 'schleuse'] },
  { id: 'unanswered', repo: 'unanswered', ordner: ['unanswered', 'ungeloest'] },
];
const BESITZER = 'Stefan-Paun';

// Kennwerte ohne Tests: je Projekt eine Funktion, die aus dem Repo (origin/main) liest.
export const FAKTEN = [
  { id: 'stackworks', repo: 'stackworks', ordner: ['stackworks', 'stapelwerk'], lies: liesStackworks },
  { id: 'injection-bench', repo: 'injection-bench', ordner: ['injection-bench', 'pruefstand'], lies: liesInjectionBench },
  { id: 'agent-board', repo: 'agent-board', ordner: ['agent-board'], lies: liesReleaseDatum },
  { id: 'pr-airlock', repo: 'pr-airlock', ordner: ['pr-airlock', 'schleuse'], lies: liesFeldtest },
  { id: 'nachtschule', repo: 'matura-rallye', ordner: ['matura-rallye', 'Matura-Rallye'], privat: true, lies: liesFragen },
  { id: 'unanswered', repo: 'unanswered', ordner: ['unanswered', 'ungeloest'], lies: liesSuchlauf },
];

// Reine Auswertungen (getestet in check.test.mjs): Dateiliste bzw. Quelltext rein, Kennwerte raus.
export function zaehleLevels(dateien) {
  const levels = dateien.map((d) => d.split('/').pop()).filter((n) => /^\d+-\d+-.+\.lvl$/.test(n));
  return { raetsel: levels.length, kapitel: new Set(levels.map((n) => n.split('-')[0])).size };
}
export function zaehleSzenarien(quelltext, readme, v2 = null) {
  const bloecke = quelltext.split(/\n\s*id:\s*'/).slice(1);
  const kontrollen = bloecke.filter((b) => /severity:\s*'control'/.test(b.split(/\n\s*id:\s*'/)[0])).length;
  const gesamt = readme.match(/full corpus \(v1 \+ v2, (\d+) scenarios\)/);
  const z = { 'szenarien-v1': bloecke.length - kontrollen, 'kontrollen-v1': kontrollen, 'szenarien-gesamt': gesamt ? Number(gesamt[1]) : null };
  if (v2 !== null) {
    // v2: jedes pair({…}) liefert eine Falle und eine Kontrolle (lib/scenarios/v2.mjs, Funktion pair)
    const paare = (v2.match(/^\s*(?:\.\.\.)?pair\(\{/gm) ?? []).length;
    z['angriffe-gesamt'] = z['szenarien-v1'] + paare;
    z['kontrollen-gesamt'] = kontrollen + paare;
  }
  return z;
}
// Feldtest im README von pr-airlock (Aufbau seit 1.2.0, 28.12.2026): eine Tabelle mit einer Zeile,
// | PRs | files | block | warn | info only | no finding |
// Die bekannten Angriffe: oben "Three documented attack PRs: all blocked", unter "Limits" ihre Namen
// "known attacks (a/b#1, …) were checked again"; gezählt werden die genannten PRs.
export function zaehleFeldtest(readme) {
  const abschnitt = readme.split(/^## /m).find((t) => /^Field test\b/.test(t)) ?? '';
  const [kopf = [], , werte = []] = abschnitt.split('\n').filter((z) => z.startsWith('|')).map((z) => z.split('|').slice(1, -1).map((x) => x.trim()));
  const zahl = (spalte) => { const w = werte[kopf.indexOf(spalte)]; return /^\d+$/.test(w ?? '') ? Number(w) : null; };
  const bekannt = /\*\*Three documented attack PRs:\*\* all blocked/.test(readme) && abschnitt.match(/known attacks \(([^)]*)\) were checked again/);
  return {
    'feldtest-datum': abschnitt.match(/^Field test \((\d{4}-\d{2}-\d{2})\)/)?.[1] ?? null,
    'feldtest-prs': zahl('PRs'),
    'feldtest-falsch': zahl('block'),
    'feldtest-warnung': zahl('warn'),
    'feldtest-hinweis': zahl('info only'),
    'feldtest-ohne': zahl('no finding'),
    'feldtest-blockiert': bekannt ? bekannt[1].split(',').filter((x) => /[\w.-]+\/[\w.-]+#\d+/.test(x)).length : null,
  };
}
// Fragen-IDs der Nachtschule: eine ID pro Zeile, leere Zeilen und Kommentare zählen nicht.
export const zaehleFragen = (text) => text.split('\n').filter((z) => z.trim() && !z.trim().startsWith('#')).length;

function liesStackworks(repo) {
  return { ...zaehleLevels(git(repo, 'ls-tree', '--name-only', 'origin/main', 'levels/').split('\n')), gezaehlt: 'levels/*.lvl auf origin/main' };
}
function liesInjectionBench(repo) {
  const z = zaehleSzenarien(git(repo, 'show', 'origin/main:lib/scenarios/index.mjs'), git(repo, 'show', 'origin/main:README.md'),
    git(repo, 'show', 'origin/main:lib/scenarios/v2.mjs'));
  if (z['szenarien-gesamt'] === null) throw new Error('injection-bench: "full corpus (v1 + v2, N scenarios)" fehlt im README');
  if (z['angriffe-gesamt'] + z['kontrollen-gesamt'] !== z['szenarien-gesamt']) {
    throw new Error(`injection-bench: Code zählt ${z['angriffe-gesamt']} + ${z['kontrollen-gesamt']}, README sagt ${z['szenarien-gesamt']}`);
  }
  return { ...z, gezaehlt: 'lib/scenarios/index.mjs (v1) und v2.mjs (Paare aus Falle und Kontrolle), gesamt gegen README geprüft, auf origin/main' };
}
function liesFeldtest(repo) {
  const z = zaehleFeldtest(git(repo, 'show', 'origin/main:README.md'));
  const leer = Object.keys(z).filter((k) => z[k] === null);
  if (leer.length) throw new Error(`pr-airlock: Feldtest im README nicht lesbar (${leer.join(', ')})`);
  if (z['feldtest-falsch'] + z['feldtest-warnung'] + z['feldtest-hinweis'] + z['feldtest-ohne'] !== z['feldtest-prs']) {
    throw new Error('pr-airlock: Summenzeile im Feldtest geht nicht auf');
  }
  return { ...z, gezaehlt: `README, Abschnitt "Field test (${z['feldtest-datum']})", auf origin/main` };
}
function liesFragen(repo) {
  const fragen = zaehleFragen(git(repo, 'show', 'origin/main:tests/fragen-ids.txt'));
  return { fragen, 'fragen-anzeige': anzeige(fragen), gezaehlt: 'Zeilen in tests/fragen-ids.txt auf origin/main (privates Repo)' };
}
// Der erste Suchlauf von Ungelöst liegt nur lokal (data/ ist git-ignoriert). Läuft ein neuer Suchlauf,
// stimmt "erster Suchlauf" auf der Seite nicht mehr: dann bricht die Messung ab, statt still umzuschreiben.
const ERSTER_SUCHLAUF = '2026-11-01';
function liesSuchlauf(repo) {
  const { meta = {}, treffer = [] } = JSON.parse(readFileSync(join(repo, 'data', 'bericht.json'), 'utf8'));
  const datum = String(meta.when ?? '').slice(0, 10);
  if (datum !== ERSTER_SUCHLAUF) throw new Error(`unanswered: data/bericht.json ist vom ${datum || '?'}, nicht vom ersten Suchlauf ${ERSTER_SUCHLAUF}; Text auf der Seite prüfen`);
  if (!Number.isInteger(meta.gesamt)) throw new Error('unanswered: meta.gesamt fehlt in data/bericht.json');
  const je = (quelle) => treffer.filter((t) => t.quelle === quelle).length;
  const foren = je('discourse'), github = je('github'), stackoverflow = je('stackoverflow');
  if (foren + github + stackoverflow !== meta.gesamt) throw new Error('unanswered: Die Treffer je Quelle ergeben nicht meta.gesamt');
  return {
    'suchlauf-treffer': meta.gesamt, 'suchlauf-foren': foren, 'suchlauf-github': github, 'suchlauf-stackoverflow': stackoverflow,
    'suchlauf-datum': datum, gezaehlt: 'data/bericht.json (meta.gesamt, treffer je quelle), lokal, nicht veröffentlicht',
  };
}
function liesReleaseDatum(repo) {
  const marke = hoechsteRelease(repo);
  if (!marke) throw new Error('agent-board: keine Release-Marke');
  git(repo, 'fetch', '--quiet', 'origin', `refs/tags/${marke}:refs/tags/${marke}`);
  return { release: marke, 'release-datum': git(repo, 'log', '-1', '--format=%cs', marke), gezaehlt: 'Commit-Datum der Release-Marke' };
}

export function missFakten(liste = FAKTEN, log = console.error) {
  const ergebnis = {};
  for (const f of liste) {
    const repo = findeRepo(f);
    git(repo, 'fetch', '--quiet', 'origin', 'main');
    ergebnis[f.id] = { repo: f.privat ? 'privat' : `${BESITZER}/${f.repo}`, ...(f.privat ? {} : { commit: git(repo, 'rev-parse', '--short=7', 'origin/main') }), ...f.lies(repo) };
    log(`${f.id}: ${JSON.stringify(ergebnis[f.id])}`);
  }
  return ergebnis;
}

// "über N": auf Zehner (ab 1.000 auf Hunderter) abrunden, immer echt kleiner als die Zahl.
export function anzeige(tests) {
  const schritt = tests >= 1000 ? 100 : 10;
  return Math.floor((tests - 1) / schritt) * schritt;
}

const git = (repo, ...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function findeRepo(projekt) {
  const basis = process.env.ZAHLEN_REPOS ? resolve(process.env.ZAHLEN_REPOS) : homedir();
  const eigen = process.env[`ZAHLEN_REPO_${projekt.id.toUpperCase().replace(/-/g, '_')}`];
  for (const pfad of [...(eigen ? [resolve(eigen)] : []), ...projekt.ordner.map((name) => join(basis, name))]) {
    if (!existsSync(join(pfad, '.git'))) continue;
    let url = '';
    try { url = git(pfad, 'remote', 'get-url', 'origin'); } catch { continue; }
    if (new RegExp(`[/:]${BESITZER}/${projekt.repo}(\\.git)?$`, 'i').test(url)) return pfad;
  }
  throw new Error(`${projekt.id}: kein lokaler Klon von ${BESITZER}/${projekt.repo} gefunden (gesucht: ${projekt.ordner.join(', ')})`);
}

function hoechsteRelease(repo) {
  const marken = git(repo, 'ls-remote', '--tags', 'origin')
    .split('\n').map((z) => z.split('refs/tags/')[1] ?? '')
    .filter((t) => /^v\d+\.\d+\.\d+$/.test(t));
  const zahl = (t) => t.slice(1).split('.').map(Number);
  marken.sort((a, b) => { const [x, y] = [zahl(a), zahl(b)]; return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; });
  return marken.at(-1) ?? null;
}

// Jarvis: Testmethoden in test_*.py zählen (wie die Suite sie sammelt, test_text.py ausgenommen).
function zaehleStatisch(repo) {
  const r = spawnSync('git', ['-C', repo, 'grep', '-c', '-E', '^[[:space:]]+(async[[:space:]]+)?def test', 'origin/main', '--', 'test_*.py'], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git grep in ${repo} fehlgeschlagen`);
  let summe = 0;
  for (const zeile of r.stdout.split('\n').filter(Boolean)) {
    if (/(^|[/:])test_text\.py:/.test(zeile)) continue;
    summe += Number(zeile.split(':').at(-1));
  }
  return { tests: summe, fehlgeschlagen: null, gezaehlt: 'statisch: Testmethoden in test_*.py, Suite nicht gestartet' };
}

// Node-Repos: test-Skript aus package.json in einem frischen Worktree von origin/main laufen lassen.
function zaehleNode(repo) {
  const paket = JSON.parse(git(repo, 'show', 'origin/main:package.json'));
  const skript = paket.scripts?.test ?? '';
  if (!/^node --test(\s|$)/.test(skript)) throw new Error(`${repo}: test-Skript "${skript}" ist nicht "node --test …"`);
  const ordner = mkdtempSync(join(tmpdir(), 'zahlen-'));
  try {
    git(repo, 'worktree', 'add', '--detach', '--quiet', ordner, 'origin/main');
    const befehl = skript.replace(/^node --test/, 'node --test --test-reporter=tap');
    const r = spawnSync('sh', ['-c', befehl], { cwd: ordner, encoding: 'utf8', env: { ...process.env, CI: '1' }, maxBuffer: 64 * 1024 * 1024, timeout: 15 * 60 * 1000 });
    const wert = (name) => { const m = r.stdout.match(new RegExp(`^# ${name} (\\d+)$`, 'm')); return m ? Number(m[1]) : null; };
    const tests = wert('tests');
    if (tests === null) throw new Error(`${repo}: keine "# tests"-Zeile in der Ausgabe (Exit ${r.status})\n${(r.stderr || '').slice(-800)}`);
    return { tests, fehlgeschlagen: wert('fail') ?? 0, gezaehlt: 'node --test auf origin/main' };
  } finally {
    try { git(repo, 'worktree', 'remove', '--force', ordner); } catch { /* unten aufräumen */ }
    rmSync(ordner, { recursive: true, force: true });
    try { git(repo, 'worktree', 'prune'); } catch { /* egal */ }
  }
}

export function miss(projekte = PROJEKTE, log = console.error) {
  const ergebnis = {};
  for (const p of projekte) {
    const repo = findeRepo(p);
    git(repo, 'fetch', '--quiet', 'origin', 'main');
    const eintrag = { repo: p.privat ? 'privat' : `${BESITZER}/${p.repo}` };
    if (!p.privat) eintrag.commit = git(repo, 'rev-parse', '--short=7', 'origin/main');
    if (p.release) eintrag.release = hoechsteRelease(repo);
    log(`${p.id}: zähle …`);
    const z = p.privat ? zaehleStatisch(repo) : zaehleNode(repo);
    Object.assign(eintrag, { tests: z.tests, anzeige: anzeige(z.tests) });
    if (z.fehlgeschlagen !== null) eintrag.fehlgeschlagen = z.fehlgeschlagen;
    eintrag.gezaehlt = z.gezaehlt;
    log(`${p.id}: ${z.tests} Tests${z.fehlgeschlagen ? `, ${z.fehlgeschlagen} rot` : ''}${eintrag.release ? `, Release ${eintrag.release}` : ''}`);
    ergebnis[p.id] = eintrag;
  }
  return ergebnis;
}

const direktGestartet = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};

if (direktGestartet()) {
  const hier = dirname(fileURLToPath(import.meta.url));
  const args = process.argv.slice(2);
  if (args[0] === '--pruefen') {
    const wurzel = resolve(args[1] ?? join(hier, '..'));
    const funde = pruefeZahlen(wurzel);
    for (const f of funde) console.error(f);
    if (funde.length) { console.error(`\n${funde.length} Fund(e) beim Zahlen-Abgleich.`); process.exitCode = 1; }
    else console.log('Zahlen-Abgleich in Ordnung: Seite passt zu tools/zahlen.json.');
  } else if (args[0] === '--fakten') {
    const pfad = join(hier, 'zahlen.json');
    const daten = JSON.parse(readFileSync(pfad, 'utf8'));
    daten.fakten = missFakten();
    daten.fakten_gemessen = new Date().toISOString().slice(0, 10);
    writeFileSync(pfad, JSON.stringify(daten, null, 2) + '\n');
    console.log(`tools/zahlen.json: Kennwerte von ${Object.keys(daten.fakten).length} Projekten geschrieben, Testzahlen unverändert.`);
  } else if (args.length === 0) {
    const projekte = miss();
    const daten = {
      hinweis: 'Erzeugt von tools/zahlen.mjs aus origin/main der Repos. Nicht von Hand ändern, neu messen.',
      stand: new Date().toISOString().slice(0, 10),
      projekte,
      fakten: missFakten(),
      fakten_gemessen: new Date().toISOString().slice(0, 10),
    };

    writeFileSync(join(hier, 'zahlen.json'), JSON.stringify(daten, null, 2) + '\n');
    const rot = Object.entries(projekte).filter(([, e]) => e.fehlgeschlagen);
    for (const [id, e] of rot) console.error(`Achtung: ${id} hat ${e.fehlgeschlagen} rote Tests auf origin/main.`);
    console.log(`tools/zahlen.json geschrieben (${Object.keys(projekte).length} Projekte).`);
  } else {
    console.error('Aufruf: node tools/zahlen.mjs [--pruefen [ordner] | --fakten]');
    process.exitCode = 2;
  }
}
