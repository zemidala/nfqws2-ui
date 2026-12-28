// The previous successful update is still available for rollback when the new job fails.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../../src/www/js/core/update.js', import.meta.url), 'utf8');
const noop = () => {};
const h = (tag, props, ...children) => ({
  ...props, children, replaceChildren(...next) { this.children = next; },
});
for (const saved of [true, false]) {
  const error = 'Не удалось сохранить результат';
  const previous = { from: '1.0.0', to: '1.1.0', running: true };
  let status, polls = 0;
  const ui = {
    h, btn: h, copyBox: noop, spinner: noop, icon: noop, drawLog: noop, fmtDate: String,
    document: { addEventListener: noop },
    clearTimeout, loadState: async () => {}, route: noop,
    notice: (level, title, text) => ({ level, text }),
    modal(title, body) { status = body.children[1]; return { isConnected: true }; },
    async api(cmd) {
      assert.equal(cmd, 'nfq_update_status');
      return { running: ++polls === 1, checked: 1, installed: true, rollback: previous.from, result: previous,
        exit: 1, job: saved ? { error } : {}, log: saved ? '[exit 1]' : 'ОШИБКА: ' + error + '\nОШИБКА: не удалось сохранить итог\n[exit 1]\n' };
    },
  };
  runInNewContext(source, ui);
  await ui.openNfqUpdate();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(polls, 3);
  assert.deepEqual(status.children, [{ level: 'bad', text: error }]);
}
console.log('ok: a previous rollback does not hide a failed update');
