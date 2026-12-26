// Run with node tests/js/offload_test.mjs. The same classic scripts feed both layouts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const state = { running: true, profiles: [], lists: [] };
const ui = createContext({
  ResizeObserver: class {}, S: { state }, launchUnknown: () => false,
  PAGES: { dev: ['#/devices'], log: ['#/log'] }, LEVEL_RANK: { error: 2, warning: 1 },
});
for (const name of ['core/side', 'pages/devices', 'pages/conns']) {
  const file = new URL('../../src/www/js/' + name + '.js', import.meta.url);
  runInContext(readFileSync(file, 'utf8'), ui, { filename: file.pathname });
}

const stock = { fw: 'fw4', sw: true, mode: '1', rule: 'stock', acct: true };
for (const change of [
  { rule: 'external' }, { rule: 'external', mode: 'foreign' }, { rule: 'unknown', mode: 'unknown' },
  { rule: 'idle' }, { rule: 'active', ours: true, mode: '0' }, { acct: false }, {}, { fw: 'fw3' },
]) {
  state.offload = { ...stock, ...change };
  const issues = ui.problemItems();
  assert.equal(issues.length, 1);
  assert.equal(issues[0].level, 'warning');
  assert.equal(issues[0].href, '#/devices');
  const card = ui.offloadState(state.offload);
  assert.equal(card.head[0], issues[0].title);
  assert.equal(card.rows.at(-1)[0], 'warning');
  assert.equal(ui.zdOff(state.offload).lv, 'warn');
}
for (const change of [
  { rule: 'active', ours: true, n: 65, reply: 4 }, { rule: 'legacy', ours: true, n: 65 },
  { sw: false, rule: 'idle' }, { fw: 'keenetic' },
]) {
  state.offload = { ...stock, ...change };
  assert.equal(ui.problemItems().length, 0);
  assert.notEqual(ui.zdOff(state.offload).lv, 'warn');
}
const scoped = { ...stock, rule: 'active', ours: true, n: 65, reply: 4, scoped: true };
assert.match(ui.offloadState(scoped).sum, /порта/);
assert.match(ui.zdOff(scoped).text, /порта/);
assert.match(ui.offloadState({ ...scoped, scoped: false }).sum, /Общий порог/);
for (const mode of ['unknown', 'hw', 'sw']) {
  const [title, text] = ui.connOffloadWarning(mode);
  assert.ok(title && text);
  assert.doesNotMatch(text, /обход не работает/);
}
state.offload = { ...stock, rule: 'external' };
state.intercept = { off: true };
assert.deepEqual(Array.from(ui.problemItems(), (x) => x.level), ['error', 'warning']);
console.log('ok: offload warnings in overview, classic and Z devices');
