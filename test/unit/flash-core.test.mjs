import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

/**
 * flux-flash-core.js: the scheduler, answer checking, import parsing, tests
 * and share links behind Flux Flashcards.
 */
const store = new Map();
const localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
const sandbox = { window: { localStorage }, TextEncoder, TextDecoder, btoa, atob, Math, Date, JSON };
vm.createContext(sandbox);
vm.runInContext(readFileSync(new URL('../../public/js/flux-flash-core.js', import.meta.url), 'utf8'), sandbox);
const F = sandbox.window.FluxFlash;
vm.runInContext(readFileSync(new URL('../../public/js/flux-quizlet.js', import.meta.url), 'utf8'), sandbox);
const Q = sandbox.window.FluxQuizlet;
const DAY = F.DAY, MIN = F.MIN;
const T0 = Date.UTC(2026, 9, 4, 12);
/** Arrays made inside the VM belong to another realm; compare their contents. */
const plain = (x) => JSON.parse(JSON.stringify(x));

test('a new card steps through minutes before it is given days', () => {
  const p = F.preview({ id: 'a' }, T0);
  assert.equal(p[F.AGAIN].due - T0, 1 * MIN);
  assert.equal(p[F.HARD].due - T0, 5 * MIN);
  assert.equal(p[F.GOOD].due - T0, 10 * MIN);
  assert.equal(p[F.EASY].state, 'review');
  assert.ok(p[F.EASY].ivl >= 10 && p[F.EASY].ivl <= 16, 'Easy on a new card is about two weeks with FSRS-4.5 defaults');

  const c = { id: 'a' };
  F.review(c, F.GOOD, T0);
  assert.equal(c.s.state, 'learning');
  F.review(c, F.GOOD, T0 + 10 * MIN);
  assert.equal(c.s.state, 'review');
  assert.equal(c.s.ivl, 4, 'Good, Good graduates to the FSRS-4.5 Good stability, about 4 days');
});

test('intervals grow with each success and shrink after a lapse', () => {
  const c = { id: 'b' };
  let t = T0;
  F.review(c, F.GOOD, t); t += 10 * MIN;
  F.review(c, F.GOOD, t);
  const ivls = [c.s.ivl];
  for (let i = 0; i < 4; i++) {
    t = c.s.due;
    F.review(c, F.GOOD, t);
    ivls.push(c.s.ivl);
  }
  for (let i = 1; i < ivls.length; i++) assert.ok(ivls[i] > ivls[i - 1], 'growing: ' + ivls.join(', '));
  const before = c.s.S;
  t = c.s.due;
  F.review(c, F.AGAIN, t);
  assert.equal(c.s.state, 'relearning');
  assert.equal(c.s.lapses, 1);
  assert.ok(c.s.S < before);
  assert.equal(c.s.due - t, 10 * MIN);
});

test('the four buttons are always in order, and an exam date caps them', () => {
  const c = { id: 'c', s: { state: 'review', S: 30, D: 5, last: T0 - 30 * DAY, due: T0, reps: 5, lapses: 0 } };
  const p = F.preview(c, T0);
  assert.ok(p[F.HARD].ivl < p[F.GOOD].ivl && p[F.GOOD].ivl < p[F.EASY].ivl);
  const capped = F.preview(c, T0, { examAt: T0 + 7 * DAY });
  [F.HARD, F.GOOD, F.EASY].forEach((g) => assert.ok(capped[g].ivl <= 7, 'never scheduled past the exam'));
  const strict = F.preview(c, T0, { retention: 0.95 });
  assert.ok(strict[F.GOOD].ivl < p[F.GOOD].ivl, 'a higher target means sooner reviews');
});

test('wait labels read like a person would say them', () => {
  assert.equal(F.fmtWait(1 * MIN), '1m');
  assert.equal(F.fmtWait(10 * MIN), '10m');
  assert.equal(F.fmtWait(3 * DAY), '3d');
  assert.equal(F.fmtWait(60 * DAY), '2mo');
});

test('the queue puts overdue cards first, then a limited number of new ones', () => {
  const deck = { cards: [
    { id: 'n1' }, { id: 'n2' }, { id: 'n3' },
    { id: 'd1', s: { state: 'review', due: T0 - DAY, S: 3, D: 5 } },
    { id: 'd2', s: { state: 'review', due: T0 - 3 * DAY, S: 3, D: 5 } },
    { id: 'later', s: { state: 'review', due: T0 + DAY, S: 3, D: 5 } },
  ] };
  assert.deepEqual(Array.from(F.queue(deck, T0, 2), (c) => c.id), ['d2', 'd1', 'n1', 'n2']);
  assert.equal(F.dueCount(deck, T0), 2);
});

test('answers are checked the way a teacher would mark them', () => {
  assert.equal(F.check('Mitochondria', 'mitochondria').verdict, 'correct');
  assert.equal(F.check('the powerhouse of the cell', 'Powerhouse of the cell!').verdict, 'correct');
  assert.equal(F.check('to run', 'run').verdict, 'correct');
  assert.equal(F.check('el perro', 'perro').verdict, 'correct');
  assert.equal(F.check('mitocondria', 'mitochondria').verdict, 'typo');
  assert.equal(F.check('cafe', 'café').verdict, 'accent');
  assert.ok(F.check('cafe', 'café').ok);
  assert.equal(F.check('big', 'large / big').verdict, 'correct');
  assert.equal(F.check('huge', 'big or large').verdict, 'wrong');
  assert.equal(F.check('cat', 'dog').verdict, 'wrong');
  assert.equal(F.check('', 'dog').verdict, 'wrong');
  assert.equal(F.check('car', 'cat').verdict, 'wrong', 'short words get no typo allowance');
  assert.equal(F.check('photosynthesis', 'Photosynthesis (in plants)').verdict, 'correct', 'brackets are optional');
});

test('imports what students actually paste', () => {
  const quizlet = 'perro\tdog\ngato\tcat\ncasa\thouse';
  assert.deepEqual(plain(F.parseImport(quizlet).map((c) => [c.term, c.def])), [['perro', 'dog'], ['gato', 'cat'], ['casa', 'house']]);

  const dashes = '- Mitochondria - makes ATP\n- Ribosome – makes proteins\n- Nucleus — holds DNA';
  assert.deepEqual(plain(F.parseImport(dashes).map((c) => c.term)), ['Mitochondria', 'Ribosome', 'Nucleus']);

  const colons = 'Define: give the precise meaning\nExplain: give a detailed account including reasons';
  assert.equal(F.parseImport(colons)[1].def, 'give a detailed account including reasons');

  const csv = 'term,definition\n"H2O","water, the compound"\nNaCl,salt';
  const rows = F.parseImport(csv);
  assert.equal(rows[0].def, 'water, the compound', 'the heading row is not a card');

  const alternating = 'Paris\nFrance\nRome\nItaly';
  assert.deepEqual(plain(F.parseImport(alternating).map((c) => c.def)), ['France', 'Italy']);

  const custom = F.parseImport('a=1;b=2;c=3', { between: 'equals', cards: 'semicolon' });
  assert.equal(custom.length, 3);
  assert.equal(F.parseImport('').length, 0);
});

test('a definition with a line break stays on its own card', () => {
  const text = 'mitosis\tcell division\nmakes two identical cells\nmeiosis\tmakes gametes';
  assert.deepEqual(plain(F.parseImport(text).map((c) => [c.term, c.def])), [['mitosis', 'cell division makes two identical cells'], ['meiosis', 'makes gametes']]);
});

test('a practice test mixes question types and marks itself', () => {
  const cards = 'abcdef'.split('').map((x, i) => ({ id: x, term: 'term ' + x, def: 'definition ' + i }));
  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const qs = F.buildTest(cards, { count: 6, random: rnd });
  assert.equal(qs.length, 6);
  assert.deepEqual(plain([...new Set(qs.map((q) => q.type))].sort()), ['mc', 'tf', 'written']);
  qs.filter((q) => q.type === 'mc').forEach((q) => {
    assert.equal(q.options.length, 4);
    assert.ok(q.options.includes(q.answer));
    assert.equal(new Set(q.options).size, 4);
  });
  const perfect = qs.map((q) => (q.type === 'tf' ? q.truth : q.answer));
  assert.equal(F.gradeTest(qs, perfect).pct, 100);
  assert.equal(F.gradeTest(qs, qs.map(() => null)).right, 0);
});

test('match tiles come in pairs', () => {
  const cards = 'abcdefgh'.split('').map((x) => ({ id: x, term: x, def: x.toUpperCase() }));
  const tiles = F.matchTiles(cards, 6);
  assert.equal(tiles.length, 12);
  const keys = {};
  tiles.forEach((t) => { keys[t.key] = (keys[t.key] || 0) + 1; });
  Object.values(keys).forEach((n) => assert.equal(n, 2));
});

test('a share link carries the cards and nothing private', () => {
  const deck = F.newDeck({ title: 'Español — días', termLang: 'es-ES', cards: [{ term: 'lunes', def: 'Monday' }, { term: 'martes', def: 'Tuesday' }] });
  deck.cards[0].s = { state: 'review', S: 10 };
  const code = F.encodeShare(deck);
  assert.match(code, /^j[A-Za-z0-9_-]+$/);
  const back = F.decodeShare(code);
  assert.equal(back.title, 'Español — días');
  assert.equal(back.termLang, 'es-ES');
  assert.deepEqual(plain(back.cards.map((c) => c.term)), ['lunes', 'martes']);
  assert.equal(back.cards[0].s, undefined, 'progress stays with its owner');
  assert.notEqual(back.id, deck.id);
});

test('decks sync deck by deck, newest wins, and deletions travel', () => {
  store.clear();
  const a = F.newDeck({ id: 'A', title: 'old title' }); a.updated = 100;
  const b = F.newDeck({ id: 'B', title: 'only here' }); b.updated = 200;
  F.writeStore({ v: 1, decks: [a, b] });
  const remoteA = { ...a, title: 'new title', updated: 300 };
  const remoteC = { id: 'C', deleted: true, updated: 50 };
  const needsPush = F.applyFromCloud({ decks: [remoteA, remoteC], stats: { days: { '2026-10-01': 5 } } });
  assert.equal(needsPush, true, 'B exists only on this device');
  assert.equal(F.getDeck('A').title, 'new title');
  assert.equal(F.getDeck('B').title, 'only here');
  assert.equal(F.getDeck('C'), null);
  assert.equal(F.readStats().days['2026-10-01'], 5);
  assert.equal(F.applyFromCloud(F.getCloudSlice()), false, 'nothing newer the second time');

  F.removeDeck('B');
  assert.equal(F.getDeck('B'), null);
  assert.ok(F.readStore().decks.some((d) => d.id === 'B' && d.deleted), 'kept as a tombstone');
});

test('the streak counts consecutive study days', () => {
  const day = (offset) => F.ymd(T0 - offset * DAY);
  assert.equal(F.streak({ days: { [day(0)]: 3, [day(1)]: 1, [day(2)]: 9, [day(4)]: 1 } }, T0), 3);
  assert.equal(F.streak({ days: { [day(1)]: 1, [day(2)]: 1 } }, T0), 2, 'not yet today is not a break');
  assert.equal(F.streak({ days: {} }, T0), 0);
});

test('a re-shared copy keeps its creator, and its changes merge back', () => {
  const mine = F.newDeck({ title: 'Verbs', author: 'Ms Rivera', cards: [{ term: 'hablar', def: 'to speak' }, { term: 'comer', def: 'to eat' }] });
  mine.cards[0].s = { state: 'review', S: 12 };
  // A student opens the teacher's link, edits their copy, and shares it on.
  const copy = F.decodeShare(F.encodeShare(mine, 'Ms Rivera'));
  assert.equal(F.creator(copy), 'Ms Rivera');
  copy.cards.push(F.newCard({ term: 'vivir', def: 'to live' }));
  copy.cards[1].def = 'to eat (a meal)';
  const back = F.decodeShare(F.encodeShare(copy, 'Sam'));
  assert.equal(F.creator(back), 'Ms Rivera', 'still the original creator');
  assert.equal(back.sharedBy, 'Sam');
  assert.equal(F.relatedDeck(back, [mine]), mine, 'recognised as a version of my deck');

  const dif = F.diffDecks(mine, back);
  assert.equal(dif.added.length, 1);
  assert.equal(dif.changed.length, 1);
  const res = F.mergeInto(mine, back, { takeChanges: true });
  assert.deepEqual(plain(res), { added: 1, changed: 1 });
  assert.equal(mine.cards.length, 3);
  assert.equal(mine.cards[1].def, 'to eat (a meal)');
  assert.equal(mine.cards[0].s.S, 12, 'progress kept');
  assert.equal(F.relatedDeck(F.newDeck({ title: 'x' }), [mine]), null);
});

/* ── Quizlet "Send to Flux" bookmark ─────────────────────────────────── */

/** A studiable item the way Quizlet's page data has it. */
const qzItem = (id, set, rank, term, def) => ({
  id, studiableContainerId: set, rank,
  cardSides: [
    { sideId: 1, label: 'word', media: [{ type: 1, plainText: term }] },
    { sideId: 2, label: 'definition', media: [{ type: 1, plainText: def }] },
  ],
});
/** __NEXT_DATA__: the set lives in JSON inside a string, beside a suggested set. */
const qzPage = () => ({
  props: { pageProps: { dehydratedReduxStateKey: JSON.stringify({
    studyModesCommon: { studiableData: { studiableItems: [
      qzItem(2, 341080361, 1, 'eagle', 'el águila'),
      qzItem(1, 341080361, 0, 'moose', 'el alce'),
      qzItem(3, 341080361, 2, '', 'picture only'),
    ] } },
    suggestions: [qzItem(9, 555, 0, 'other', 'set'), qzItem(10, 555, 1, 'not', 'mine'), qzItem(11, 555, 2, 'nor', 'this')],
  }) } },
});

test('Quizlet page data gives the set’s cards in order, without suggested sets', () => {
  const r = plain(Q.cards(qzPage(), '341080361'));
  assert.deepEqual(r.cards, [['moose', 'el alce'], ['eagle', 'el águila']]);
  assert.equal(r.skipped, 1, 'a picture-only card is counted, not imported');
});

test('the bookmark, run on a Quizlet set, opens Flux with that set as a share link', () => {
  const mark = Q.bookmarklet('https://flux.example/flashcards.html');
  assert.match(mark, /^javascript:/);
  const src = decodeURIComponent(mark.slice('javascript:'.length));
  assert.ok(!src.includes('\n'), 'a bookmark has no line breaks');
  const opened = [], alerts = [];
  const page = {
    location: { hostname: 'quizlet.com', pathname: '/341080361/spanish-animales-flash-cards/', href: '' },
    document: {
      title: 'Spanish Animales Flashcards | Quizlet',
      getElementById: (id) => (id === '__NEXT_DATA__' ? { textContent: JSON.stringify(qzPage()) } : null),
      querySelectorAll: () => [],
      querySelector: () => null,
    },
    window: { open: (u) => { opened.push(u); return {}; } },
    alert: (m) => alerts.push(m),
    btoa, unescape, encodeURIComponent, JSON,
  };
  vm.runInNewContext(src, page);
  assert.equal(opened.length, 1);
  const [base, code] = opened[0].split('#share=');
  assert.equal(base, 'https://flux.example/flashcards.html');
  const deck = F.decodeShare(code);
  assert.equal(deck.title, 'Spanish Animales');
  assert.deepEqual(plain(deck.cards.map((c) => [c.term, c.def])), [['moose', 'el alce'], ['eagle', 'el águila']]);
  assert.equal(deck.desc, 'From Quizlet: quizlet.com/341080361/spanish-animales-flash-cards/');
  assert.equal(deck.origin.id, 'quizlet-341080361', 'sending the same set again offers to merge new cards');
  assert.equal(alerts.length, 1, 'tells the student a picture-only card was left out');
});

test('the bookmark on any other site says to open a Quizlet set', () => {
  const src = decodeURIComponent(Q.bookmarklet('https://flux.example/flashcards.html').slice(11));
  const alerts = [], opened = [];
  vm.runInNewContext(src, {
    location: { hostname: 'example.com', pathname: '/' }, document: {},
    window: { open: (u) => opened.push(u) }, alert: (m) => alerts.push(m),
  });
  assert.equal(opened.length, 0);
  assert.match(alerts[0], /Quizlet set/);
});

test('a whole Quizlet page, copied and pasted, gives the set’s cards', () => {
  const page = [
    'Study tools', 'Spanish Animales', 'Learn', 'Choose an answer', '1', 'moose',
    'Terms in this set (3)', 'moose', 'el alce', '', 'eagle', 'el águila', 'piranha', 'la piraña',
    'About us', 'About Quizlet', 'Careers',
  ].join('\r\n');
  const got = plain(F.quizletPageText(page));
  assert.equal(got.count, 3);
  assert.deepEqual(got.cards, [
    { term: 'moose', def: 'el alce' }, { term: 'eagle', def: 'el águila' }, { term: 'piranha', def: 'la piraña' },
  ], 'stops at the set’s own count, before the footer');
  assert.deepEqual(plain(F.parseImport(page)), got.cards, 'the Paste a list tab recognises it too');
  assert.equal(F.quizletPageText('perro\tdog\ngato\tcat'), null, 'an ordinary list is not mistaken for one');
});

test('after moving to another set inside Quizlet, the stale page data is not mistaken for it', () => {
  assert.deepEqual(plain(Q.cards(qzPage(), '999999')), { cards: [], skipped: 0 }, 'the bookmark falls back to the visible terms instead');
  assert.equal(Q.message({ error: 'no-cards' }).includes('could not find'), true);
});

test('a minus sign inside a sum is not taken for the separator', () => {
  const cards = F.parseImport('x^2 - 3x - 4 = 0 - roots\nmitochondria - makes ATP - the powerhouse\n2 - two');
  assert.deepEqual(plain(cards.map((c) => [c.term, c.def])), [
    ['x^2 - 3x - 4 = 0', 'roots'], ['mitochondria', 'makes ATP - the powerhouse'], ['2', 'two']]);
});

test('lines that could not be split are reported, not hidden', () => {
  const cards = F.parseImport('perro - dog\ngato - cat\njust some words\ncasa - house');
  assert.equal(cards.length, 3);
  assert.deepEqual(plain(cards.loose), [{ line: 'just some words', joined: true }]);
});

test('chemical symbols need the right capitals', () => {
  assert.equal(F.check('Ne', 'Ne', 'Neon').ok, true);
  assert.equal(F.check('ne', 'Ne', 'Neon').ok, false);
  assert.equal(F.check('co', 'Co', 'Cobalt').verdict, 'case');
  assert.equal(F.check('he', 'He', 'Helium').ok, false);
  assert.equal(F.check('nacl', 'NaCl', 'salt').ok, false);
  assert.equal(F.check('h2o', 'H2O', 'water').ok, false);
  // Ordinary words that happen to be symbols, and ordinary answers, stay relaxed.
  assert.equal(F.check('no', 'No', 'Is a virus alive?').ok, true);
  assert.equal(F.check('dna', 'DNA', 'genetic material').ok, true);
  assert.equal(F.check('aluminium', 'Aluminum', 'Al').ok, true);
});

test('importing keeps numbers that belong to the term', () => {
  const terms = (t) => plain(F.parseImport(t)).map((c) => c.term);
  assert.deepEqual(terms('1776\tDeclaration of Independence\n1492\tColumbus sails'), ['1776', '1492']);
  assert.deepEqual(terms('3D printer\tbuilds in layers\n1st Amendment\tfree speech\n-5\tbelow zero'), ['3D printer', '1st Amendment', '-5']);
  assert.deepEqual(terms('1. atom\tsmallest\n2) cell\tunit\n- gene\tDNA\n• 4. ion\tcharged'), ['atom', 'cell', 'gene', 'ion'], 'list markers still go');
});

test('our own CSV export imports without its heading row', () => {
  assert.deepEqual(plain(F.parseImport('term,definition\natom,smallest bit\ncell,unit of life')).map((c) => c.term), ['atom', 'cell']);
});

test('a sign or a number is part of the answer', () => {
  const v = (g, e) => F.check(g, e).verdict;
  for (const [g, e] of [['5', '-5'], ['x+y', 'x-y'], ['km', 'km/h'], ['1', '1/2'], ['20,000', '10,000'], ['1915-1918', '1914-1918'], ['it is 5 degrees', 'It is -5 degrees'], ['कु', 'कि'], ['Na', 'Na+']]) {
    assert.equal(v(g, e), 'wrong', `${g} for ${e}`);
  }
  for (const [g, e] of [['(3, 4)', '(3, 4)'], ['3,4', '(3, 4)'], ['∞', '∞'], ['x - y', 'x-y'], ['−5', '-5'], ['km / h', 'km/h'], ['10000', '10,000'], ['1914–1918', '1914-1918'], ['कि', 'कि'], ['he', 'he/she'], ['la', 'el/la'], ['WWII ended', 'WWII ended (1945)'], ['co op', 'co-op'], ['X ray', 'x-ray']]) {
    assert.equal(v(g, e), 'correct', `${g} for ${e}`);
  }
  assert.equal(v('كتاب', 'كِتَاب'), 'accent', 'vowel marks are optional, with a note');
  assert.equal(v('the battel of 1066', 'The battle of 1066'), 'typo', 'a slip in a word next to the right number');
});

test('Easy never lands after the exam, learning or not', () => {
  const card = { s: { state: 'learning', S: 3, D: 5, last: T0 - MIN, reps: 1 } };
  const examAt = T0 + 3.5 * DAY;
  assert.ok(F.preview(card, T0, { examAt })[F.EASY].due <= examAt);
});

test('a backup brings back a deck deleted since, and keeps newer edits', () => {
  store.clear();
  const a = F.newDeck({ title: 'A', cards: [{ term: 'x', def: 'y' }] }), b = F.newDeck({ title: 'B', cards: [{ term: 'p', def: 'q' }] });
  F.putDeck(a); F.putDeck(b);
  const backup = plain(F.decks()).map((d) => ({ ...d, updated: d.updated - 1000 }));
  F.removeDeck(a.id);
  F.putDeck({ ...F.getDeck(b.id), title: 'B edited' });
  assert.equal(F.restoreDecks([...backup, { junk: true }]), 2);
  assert.deepEqual(plain(F.decks()).map((d) => d.title).sort(), ['A', 'B edited']);
  store.clear();
});

test('signs and numbers are the answer: a different one is wrong, another way of writing it is right', () => {
  const ok = (given, expected) => F.check(given, expected).ok;
  for (const [expected, given] of [
    ['1.5', '1.50'], ['0.5', '.5'], ['3.14', '3,14'], ['-5', '\u22125'], ['-5', 'minus 5'], ['10,000', '10 000'], ['\u221e', '\u221e'],
    ['Ca\u00b2\u207a', 'Ca2+'], ['CO\u2082', 'CO2'], ['x\u00b2', 'x^2'], ['F = ma', 'F=m*a'], ['U-235', 'U235'], ['B12', 'B-12'], ['1914-1918', '1914 to 1918'],
    ['T-cell', 'T cell'], ['pre-', 'pre'], ['mitochondria', 'mitocondria'],
  ]) assert.ok(ok(given, expected), given + ' is right for ' + expected);
  for (const [expected, given] of [
    ['1.5', '15'], ['-5', '5'], ['5', '-5'], ['Na+', 'Na'], ['Na', 'Na+'], ['HCO3-', 'HCO3'], ['Fe3+', 'Fe2+'], ['\u221e', '8'],
    ['(3, 4)', '(4, 3)'], ['mass \u00d7 acceleration', 'mass / acceleration'], ['between 1 and 2', 'between 2 and 1'], ['C', 'C++'],
  ]) assert.ok(!ok(given, expected), given + ' is wrong for ' + expected);
});

test('merging a returned copy never takes one term for another', () => {
  const mine = F.newDeck({ cards: [['5', 'five'], ['Na', 'sodium'], ['iron(II)', 'Fe2+'], ['Co', 'cobalt'], ['bank', 'money'], ['bank', 'river'], ['The cell', 'unit of life']].map(([term, def]) => ({ term, def })) });
  const theirs = F.newDeck({ cards: [['-5', 'minus five'], ['Na+', 'sodium ion'], ['iron(III)', 'Fe3+'], ['CO', 'carbon monoxide'], ['\u221e', 'infinity'], ['constructor', 'builds'], ['bank', 'money'], ['bank', 'river'], ['cell', 'smallest unit of life']].map(([term, def]) => ({ term, def })) });
  const res = F.mergeInto(mine, theirs, { takeChanges: true });
  assert.deepEqual(plain(res), { added: 6, changed: 1 });
  const def = (t) => plain(mine.cards.filter((c) => c.term === t).map((c) => c.def));
  assert.deepEqual([def('5'), def('Na'), def('iron(II)'), def('Co'), def('bank')], [['five'], ['sodium'], ['Fe2+'], ['cobalt'], ['money', 'river']]);
  assert.deepEqual(def('The cell'), ['smallest unit of life']);
});

test('match: cards that share a definition or a term can be paired either way, and the rest still can', () => {
  const tiles = () => [
    { key: '1', side: 'term', text: 'ser' }, { key: '1', side: 'def', text: 'to be' },
    { key: '2', side: 'term', text: 'estar' }, { key: '2', side: 'def', text: 'to be' },
    { key: '3', side: 'term', text: 'ir' }, { key: '3', side: 'def', text: 'to go' },
  ];
  let t = tiles();
  assert.equal(F.matchPair(t, 0, 5), false);
  assert.equal(F.matchPair(t, 0, 2), false, 'two terms');
  assert.equal(F.matchPair(t, 3, 0), true);
  assert.equal(F.matchPair(t, 2, 1), true, 'the other one still has its pair');
  t = [{ key: 'a', side: 'term', text: 'bank' }, { key: 'a', side: 'def', text: 'money' }, { key: 'b', side: 'term', text: 'bank' }, { key: 'b', side: 'def', text: 'river' }];
  assert.equal(F.matchPair(t, 0, 3), true);
  assert.equal(F.matchPair(t, 1, 2), true);
});

test('two tabs with one deck: each saves only what it changed', () => {
  store.clear();
  const d = F.newDeck({ title: 'D', cards: [{ term: 'a', def: '1' }, { term: 'b', def: '2' }, { term: 'c', def: '3' }] });
  F.putDeck(d);
  const learn = F.getDeck(d.id), edit = F.getDeck(d.id);
  const [a, b] = learn.cards;
  edit.cards[0].def = 'edited';
  edit.cards[1].star = true;
  edit.cards.splice(2, 1);
  edit.cards.push(F.newCard({ term: 'new', def: '4' }));
  edit.title = 'Renamed';
  F.putDeck(edit);
  F.review(a, F.GOOD, T0);
  assert.equal(F.putDeck(learn), true);
  let now = F.getDeck(d.id);
  assert.equal(now.title, 'Renamed');
  assert.deepEqual(plain(now.cards.map((c) => [c.term, c.def])), [['a', 'edited'], ['b', '2'], ['new', '4']]);
  assert.equal(now.cards[0].s.state, 'learning');
  assert.equal(now.cards[1].star, true);
  assert.equal(learn.cards[0], a, 'Learn keeps the card it is showing');
  assert.equal(a.def, 'edited');
  // Undo in Learn takes the progress back, and nothing else.
  delete a.s;
  F.review(b, F.GOOD, T0);
  F.putDeck(learn);
  now = F.getDeck(d.id);
  assert.equal(now.cards[0].s, undefined);
  assert.equal(now.cards[0].def, 'edited');
  // The editor saves a tidied copy, again and again.
  edit.cards[0].def = 'edited twice';
  F.putDeck({ ...edit, cards: edit.cards.map((c) => ({ ...c })) }, edit);
  F.review(b, F.GOOD, T0 + DAY);
  F.putDeck(learn);
  edit.desc = 'about';
  F.putDeck({ ...edit, cards: edit.cards.map((c) => ({ ...c })) }, edit);
  now = F.getDeck(d.id);
  assert.deepEqual([now.desc, now.cards[0].def, now.cards[1].s.state], ['about', 'edited twice', 'review']);
  // Deleted in one tab: the other does not bring it back.
  F.removeDeck(d.id);
  assert.equal(F.putDeck(learn), false);
  assert.equal(F.getDeck(d.id), null);
  store.clear();
});

test('a numeral, label or abbreviation is never a spelling slip', () => {
  const ok = (given, expected) => F.check(given, expected).ok;
  for (const [given, expected] of [['iron(III)', 'iron(II)'], ['iron (III) oxide', 'iron(II) oxide'], ['World War I', 'World War II'], ['World War II', 'World War I'],
    ['Vitamin B', 'Vitamin D'], ['NADH', 'NADPH'], ['hepatitis B', 'Hepatitis C']]) assert.equal(ok(given, expected), false, `${given} for ${expected}`);
  for (const [given, expected] of [['iron(ii)', 'iron(II)'], ['world war ii', 'World War II'], ['Wrold War II', 'World War II'], ['vitamn D', 'Vitamin D'], ['nadph', 'NADPH'],
    ['mitochondira', 'mitochondria'], ['photosynthsis', 'PHOTOSYNTHESIS'], ['a volcanoe', 'A volcano'], ['iron', 'iron(II)']]) assert.equal(ok(given, expected), true, `${given} for ${expected}`);
});
