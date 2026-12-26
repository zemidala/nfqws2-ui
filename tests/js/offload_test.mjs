// Run with node tests/js/offload_test.mjs. The same classic scripts feed both layouts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const state = { running: true, profiles: [], lists: [] };
const ui = createContext({
  ResizeObserver: class {}, S: { state }, launchUnknown: () => false, fmtDate: String, plural: (n, one, few) => `${n} ${few}`,
  PAGES: { dev: ['#/devices'], log: ['#/log'] }, LEVEL_RANK: { error: 2, warning: 1 },
});
for (const name of ['core/side', 'pages/devices', 'pages/conns']) {
  const file = new URL('../../src/www/js/' + name + '.js', import.meta.url);
  runInContext(readFileSync(file, 'utf8'), ui, { filename: file.pathname });
}

const stock = { fw: 'fw4', sw: true, mode: 'missing', rule: 'stock', acct: true, n: 0 };
for (const [change, level, act] of [
  [{}, 'error', 'on'], [{ hw: true }, 'error', 'on'], [{ mode: '1' }, 'error', 'off'], [{ acct: false }, 'error', 'on'],
  [{ fw: 'fw3', mode: null, rule: null }, 'error', undefined],
  [{ rule: 'external' }, 'warning', null], [{ rule: 'external', mode: '1' }, 'warning', 'off'],
  [{ rule: 'external', mode: 'foreign' }, 'warning', null], [{ rule: 'unknown', mode: 'unknown' }, 'warning', null],
  [{ rule: 'idle' }, 'warning', null], [{ sw: false, rule: 'active', ours: true, mode: '1' }, 'warning', 'off'],
]) {
  state.offload = { ...stock, ...change };
  const issues = ui.problemItems();
  const name = JSON.stringify(change);
  assert.equal(issues.length, 1, name);
  assert.equal(issues[0].level, level, name);
  assert.equal(issues[0].href, '#/devices');
  const card = ui.offloadState(state.offload);
  if (!card.waits) assert.equal(card.head[0], issues[0].title, name);
  assert.equal(card.act, act, name);
  assert.equal(ui.zdOff(state.offload).lv, level === 'error' ? 'bad' : 'warn', name);
}
for (const [change, lv, act] of [
  [{ rule: 'active', ours: true, mode: '1', n: 65 }, 'ok', 'off'], [{ rule: 'legacy', ours: true, n: 65 }, 'ok', 'off'],
  [{ rule: 'active', ours: true, mode: '1', n: 65, acct: false }, 'warn', 'off'],
  [{ sw: false, rule: 'idle' }, 'ok', undefined], [{ sw: false, rule: 'idle', mode: '1' }, 'ok', 'off'],
  [{ sw: false, rule: null, mode: null }, 'ok', undefined], [{ sw: false, hw: true, rule: 'idle', mode: '1' }, 'ok', 'off'], [{ fw: 'keenetic' }, 'info', undefined],
]) {
  state.offload = { ...stock, ...change };
  const name = JSON.stringify(change);
  assert.equal(ui.problemItems().length, 0, name);
  assert.equal(ui.zdOff(state.offload).lv, lv, name);
  assert.equal(ui.offloadState(state.offload).act, act, name);
}
assert.match(ui.offloadState({ ...stock, rule: 'active', ours: true, mode: '1', n: 65 }).head[1], /Первые 64 пакета каждого/);
assert.equal(ui.offloadState({ ...stock, hw: true, rule: 'active', ours: true, mode: '1', n: 65 }).extra, 'hw_disable');
for (const mode of ['hw', 'sw']) assert.match(ui.connOffloadWarning(mode)[1], /обход для него не работает/);
assert.doesNotMatch(ui.connOffloadWarning('unknown')[1], /обход для него не работает/);
state.offload = { ...stock, rule: 'external' };
state.intercept = { off: true };
assert.deepEqual(Array.from(ui.problemItems(), (x) => x.level), ['error', 'warning']);
console.log('ok: offload warnings in overview, classic and Z devices');
