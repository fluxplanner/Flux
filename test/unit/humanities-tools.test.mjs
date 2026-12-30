import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

/* Wrong answers found in the language and humanities study tools, one check each. */

const tools = {};
const sandbox = {
  setTimeout: () => 0, clearTimeout() {}, console, addEventListener() {},
  document: { readyState: 'complete', addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] },
  localStorage: { getItem: () => null, setItem() {} },
  fluxStudyHub: {
    helpers: { esc: (s) => String(s) },
    register: (_subject, list) => list.forEach((t) => { if (t.ai) tools[t.ai.name] = t.ai.run; }),
    addAITool: (t) => { tools[t.name] = t.run; },
  },
};
sandbox.window = sandbox;
vm.createContext(sandbox);
for (const f of ['lang-engine', 'verb-drill-core', 'cite-format', 'lang-practice', 'music-theory', 'study-music', 'study-econ', 'study-labreport']) {
  vm.runInContext(readFileSync(new URL(`../../public/js/flux-${f}.js`, import.meta.url), 'utf8'), sandbox, { filename: f });
}
const E = sandbox.FluxLangEngine;

test('German strong verbs, listed and built from a prefix and a base', () => {
  // infinitive: er/sie present | ich past | er/sie perfect
  const cases = {
    beschreiben: 'beschreibt|beschrieb|hat beschrieben',
    verbringen: 'verbringt|verbrachte|hat verbracht',
    besprechen: 'bespricht|besprach|hat besprochen',
    empfangen: 'empfängt|empfing|hat empfangen',
    erhalten: 'erhält|erhielt|hat erhalten',
    erfinden: 'erfindet|erfand|hat erfunden',
    vergeben: 'vergibt|vergab|hat vergeben',
    verbergen: 'verbirgt|verbarg|hat verborgen',
    unterschreiben: 'unterschreibt|unterschrieb|hat unterschrieben',
    widersprechen: 'widerspricht|widersprach|hat widersprochen',
    missverstehen: 'missversteht|missverstand|hat missverstanden',
    umgeben: 'umgibt|umgab|hat umgeben',
    entstehen: 'entsteht|entstand|ist entstanden',
    erscheinen: 'erscheint|erschien|ist erschienen',
    genießen: 'genießt|genoss|hat genossen',
    schreien: 'schreit|schrie|hat geschrien',
    messen: 'misst|maß|hat gemessen',
    fressen: 'frisst|fraß|hat gefressen',
    graben: 'gräbt|grub|hat gegraben',
    sinken: 'sinkt|sank|ist gesunken',
    backen: 'bäckt|backte|hat gebacken',
    aufgeben: 'gibt auf|gab auf|hat aufgegeben',
    vorschlagen: 'schlägt vor|schlug vor|hat vorgeschlagen',
    herunterladen: 'lädt herunter|lud herunter|hat heruntergeladen',
    zurückrufen: 'ruft zurück|rief zurück|hat zurückgerufen',
    anerkennen: 'erkennt an|erkannte an|hat anerkannt',
    umsteigen: 'steigt um|stieg um|ist umgestiegen',
    abreisen: 'reist ab|reiste ab|ist abgereist',
    abbiegen: 'biegt ab|bog ab|ist abgebogen',
    kennenlernen: 'lernt kennen|lernte kennen|hat kennengelernt',
    radfahren: 'fährt Rad|fuhr Rad|ist Rad gefahren',
    aufhängen: 'hängt auf|hängte auf|hat aufgehängt',
    // Regular verbs a careless prefix rule would break.
    wiederholen: 'wiederholt|wiederholte|hat wiederholt',
    spazieren: 'spaziert|spazierte|ist spaziert',
    begleiten: 'begleitet|begleitete|hat begleitet',
    bereiten: 'bereitet|bereitete|hat bereitet',
    antworten: 'antwortet|antwortete|hat geantwortet',
    ernten: 'erntet|erntete|hat geerntet',
    schmieren: 'schmiert|schmierte|hat geschmiert',
  };
  for (const [verb, want] of Object.entries(cases)) {
    const p = E.principalParts(verb);
    assert.equal([p.third, p.past, p.perfect].join('|'), want, verb);
    assert.equal(E.known('de', verb), true, `${verb} is a checked verb`);
  }
  assert.equal(E.conjugate('de', 'schreien', 'past').forms.join(','), 'schrie,schriest,schrie,schrien,schriet,schrien');
  assert.equal(E.conjugate('de', 'abschliessen', 'perfect').verb, 'abschließen');
});

test('a German verb Flux has not checked says so, and a common regular one does not', () => {
  const r = E.conjugate('de', 'melken', 'past');
  assert.equal(r.unchecked, true);
  assert.match(r.note, /not in our checked list.*may be wrong/);
  for (const v of ['machen', 'sich freuen', 'studieren', 'aufstehen', 'einstellen']) assert.equal(E.conjugate('de', v, 'present').unchecked, undefined, v);
  const VC = sandbox.FluxVerbCore;
  VC.sets('de').forEach((s) => VC.setVerbs('de', s.id).forEach((v) => assert.equal(E.known('de', v), true, v)));
});

test('ß, œ and æ may be typed as two letters in language practice', () => {
  const judge = sandbox.FluxLangPractice.judge;
  assert.equal(judge('die Strasse', 'die Straße').ok, true);
  assert.equal(judge('la soeur', 'la sœur').ok, true);
  assert.equal(judge('die Strae', 'die Straße').ok, false);
});

test('citations: whole names, missing parts, months', () => {
  const { format, intext, html } = sandbox.fluxCite;
  const who = { type: 'web', authors: 'World Health Organization', title: 'Measles', container: 'WHO', year: '2024' };
  assert.equal(format({ ...who, style: 'apa' }), 'World Health Organization. (2024). *Measles*. WHO.');
  assert.equal(format({ ...who, style: 'mla' }), 'World Health Organization. “Measles.” *WHO*, 2024.');
  assert.equal(intext({ ...who, style: 'apa' }), '(World Health Organization, 2024)');
  assert.equal(format({ type: 'book', style: 'mla', authors: 'Plato\nJowett, Benjamin', title: 'Republic', year: '1888' }), 'Plato, and Benjamin Jowett. *Republic*. 1888.');
  assert.equal(format({ type: 'book', style: 'apa', authors: 'Orwell, George', title: '1984', publisher: 'Secker', year: '1949' }), 'Orwell, G. (1949). *1984*. Secker.');
  assert.equal(format({ type: 'web', style: 'apa', title: 'Tides', year: '2020' }), '*Tides*. (2020).');
  assert.equal(format({ type: 'web', style: 'mla', title: 'Tides' }), '“Tides.”');
  assert.match(format({ type: 'web', style: 'mla', title: 'T', accessed: '2026-05-03' }), /Accessed 3 May 2026\.$/);
  assert.match(format({ type: 'web', style: 'mla', title: 'T', accessed: '2026-09-03' }), /Accessed 3 Sept\. 2026\.$/);
  assert.equal(html('*<b>*'), '<i>&lt;b&gt;</i>');
});

test('economics tools read 1,000 as a thousand and refuse what is not a number', () => {
  assert.equal(tools.compoundInterest({ p: '1,000', r: '5%', t: '1', n: '' }).future, 1050);
  assert.equal(tools.compoundInterest('p=1,000, r=2,5 t=1 n=1').future, 1025);
  assert.throws(() => tools.compoundInterest({ p: '1000', r: 'five', t: '1' }), /number/);
  assert.throws(() => tools.compoundInterest({ p: '1000', r: '5', t: '1', n: '0' }), /above zero/);
  assert.equal(tools.elasticity({ p1: '10', q1: '1,000', p2: '8', q2: '1,400' }).ped, -1.5);
  assert.throws(() => tools.elasticity('p1=10 q1=12abc p2=8 q2=14'), /number/);
  assert.throws(() => tools.elasticity('p1=10 q1=0 p2=8 q2=0'), /zero/);
  assert.equal(JSON.stringify(tools.elasticity('p1=1.1 q1=3.3 p2=3.3 q2=1.1')), '{"ped":-1,"kind":"Unit elastic"}');
});

test('a double accidental does not move a real root', () => {
  const notes = (a) => tools.scaleNotes(a).notes.join(' ');
  assert.equal(notes('G♯ Harmonic minor'), 'G♯ A♯ B C♯ D♯ E F𝄪');
  assert.equal(notes('D♭ Harmonic minor').split(' ')[0], 'C♯', 'D♭ minor is not a key anyone writes');
  assert.equal(tools.chordNotes('C Diminished 7').join(' '), 'C E♭ G♭ B𝄫');
  assert.equal(tools.chordNotes('B Augmented').join(' '), 'B D♯ F𝄪');
  assert.equal(tools.chordNotes('A♯ Major')[0], 'B♭');
});

test('an uncertainty with a decimal comma counts, and a typo is refused', () => {
  const { propagate } = sandbox.FluxLabReport;
  assert.equal(propagate('add', '9,81', '0,05', '1', '0,01').abs.toFixed(2), '0.06');
  assert.equal(propagate('add', '1,200', '', '1', '').value, 1201);
  assert.match(propagate('add', '1', 'abc', '1', '0').error, /uncertainty in A/);
  assert.match(propagate('pow', '-8', '0.1', null, null, '0.5').error, /no real value/);
});
