/*
 * Unit test: the list of changes an account has not got yet, and the merge a
 * backup file is restored with. Both are pure functions inside app.js (a
 * classic browser script), so the real source is cut out and rebuilt here.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const src = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'js', 'app.js'), 'utf8');
function fn(name) {
  const at = src.indexOf('function ' + name + '(');
  assert.ok(at >= 0, name + ' not found in app.js');
  return src.slice(at, src.indexOf('\n}\n', at) + 3);
}
const names = ['fluxCanonicalJson', 'fluxHashText', 'fluxFieldHashes', 'fluxNextUnsynced', 'fluxBackupBlank', 'fluxBackupFill', 'fluxBackupSafeIds', 'fluxBackupModernise'];
const F = new Function(
  "const FLUX_UNSYNCED_SKIP=new Set(['tasks','notes','listTombstones','syncCas']);\n" + names.map(fn).join('\n') + '\nreturn {' + names.join(',') + '};',
)();
const next = (prev, mine, agreed, sent, owned = new Set()) => F.fluxNextUnsynced(prev, mine, agreed, sent, owned);

test('hashes: key order does not matter, content does, tasks and notes are left out', () => {
  const a = F.fluxFieldHashes({ x: { b: 1, a: 2 }, y: undefined, tasks: [1] });
  assert.equal(a.x, F.fluxFieldHashes({ x: { a: 2, b: 1 } }).x);
  assert.notEqual(a.x, F.fluxFieldHashes({ x: { a: 2, b: 2 } }).x);
  assert.deepEqual(Object.keys(a), ['x']);
  const many = new Set();
  for (let i = 0; i < 20000; i++) many.add(F.fluxHashText('item ' + i));
  assert.equal(many.size, 20000);
});

test('a changed field is listed with the value it was changed from, and goes once sent', () => {
  const owned = new Set();
  const one = next({}, { e: 'E2', g: 'G' }, { e: 'E1', g: 'G' }, null, owned);
  assert.deepEqual(one, { e: ['E1'] });
  assert.deepEqual(next(one, { e: 'E2', g: 'G' }, { e: 'E2', g: 'G' }, null, owned), {});
});

test('pushes that were never answered are kept beside it', () => {
  assert.deepEqual(next({}, { e: 'E3' }, { e: 'E1' }, { e: ['E2', 'E3'] }), { e: ['E1', 'E2', 'E3'] });
});

test("another tab's entry stays while its base still holds, and goes once the account has moved on", () => {
  assert.deepEqual(next({ e: ['E1'] }, { e: 'E1' }, { e: 'E1' }, null), { e: ['E1'] });
  assert.deepEqual(next({ e: ['E1'] }, { e: 'E9' }, { e: 'E9' }, null), {});
});

test('a field not loaded yet, or never compared, is not a change', () => {
  assert.deepEqual(next({}, { e: 'E2' }, {}, null), {});
  assert.deepEqual(next({ e: ['E1'] }, {}, { e: 'E1' }, null), { e: ['E1'] });
});

test('backup: only missing items are added; existing ones and their order stay', () => {
  const mine = [{ id: 1, name: 'Now' }, { id: 2, name: 'Two' }];
  const r = F.fluxBackupFill(mine, [{ id: 1, name: 'Then' }, { id: 3, name: 'Three' }, { id: 3, name: 'Twice' }]);
  assert.deepEqual(r, { value: [{ id: 1, name: 'Now' }, { id: 2, name: 'Two' }, { id: 3, name: 'Three' }], added: 1 });
  assert.equal(mine.length, 2);
  assert.equal(F.fluxBackupFill(mine, []).added, 0);
  assert.equal(F.fluxBackupFill(mine, undefined).value, mine);
});

test('backup: items without an id match by date or by content', () => {
  assert.equal(F.fluxBackupFill([{ date: '2026-01-01', mood: 3 }], [{ date: '2026-01-01', mood: 5 }], { keyBy: 'date' }).added, 0);
  assert.equal(F.fluxBackupFill([{ date: '2026-01-01', mins: 3 }], [{ mins: 3, date: '2026-01-01' }, { date: '2026-01-01', mins: 9 }]).added, 1);
});

test('backup: a remembered deletion is undone with a newer stamp', () => {
  const r = F.fluxBackupFill([{ id: 'b', deleted: true, updated: 5 }], [{ id: 'b', title: 'Book', updated: 1 }, { id: 'z', deleted: true }]);
  assert.equal(r.added, 1);
  assert.equal(r.value[0].title, 'Book');
  assert.equal(r.value[0].deleted, undefined);
  assert.ok(r.value[0].updated > 5);
});

test('backup: settings lists and existing whole items are not mixed', () => {
  assert.deepEqual(F.fluxBackupFill({ s1: { days: [1] } }, { s1: { days: [2], end: 'x' }, s2: { days: [3] } }, { flat: true }).value,
    { s1: { days: [1] }, s2: { days: [3] } });
  assert.deepEqual(F.fluxBackupFill({ days: [1, 3] }, { days: [1, 5] }).value, { days: [1, 3] });
  assert.deepEqual(F.fluxBackupFill({ locker: '', combo: '9' }, { locker: '12', combo: '1' }, { blanks: true }).value, { locker: '12', combo: '9' });
});

test('backup: old field names are understood, and an id that could break out of markup is dropped', () => {
  const d = F.fluxBackupModernise(JSON.parse('{"flux_events":[{"id":1},{"id":"1);alert(\'x\'"}],"noHWDays":["2026-01-01"],"__proto__":{"bad":1}}'));
  assert.deepEqual(d.events, [{ id: 1 }]);
  assert.deepEqual(d.restDays, [{ date: '2026-01-01', kind: 'lazy' }]);
  assert.equal(d.bad, undefined);
});
