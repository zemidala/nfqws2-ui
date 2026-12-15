// NFQ-L181: deleting snapshots from the router. The snapshot list is mocked (NAS on, five kinds of snapshots);
// snapshot_delete is caught and not sent — nothing on the router changes.
import { test, expect } from '../fixtures.mjs';

const now = Math.floor(Date.now() / 1000);
const snap = (id, ago, extra) => ({ id, ts: now - ago, reason: 'вручную', note: '', size: 100000, differs: ['etc/nfqws2/nfqws2.conf'], partial: false, rollback: false, ...extra });
const ITEMS = [
  snap('20261029-120000', 600, { local: true, remote: false }),                                   // not sent yet
  snap('20261029-110000', 3600, { local: true, remote: true }),                                   // router + NAS
  snap('20261022-001200', 7 * 86400, { local: true, remote: false, pinned: true, rollback: true, reason: 'перед обновлением nfqws2' }),
  snap('20261019-162000', 10 * 86400, { local: true, remote: true, pinned: true }),
  snap('20261014-110200', 15 * 86400, { local: false, remote: true, differs: null }),              // NAS only
];
const SNAPS = {
  items: ITEMS, dir: '/etc/nfqws2/.snapshots', total: 400000, local: 4,
  settings: { max_count: 50, max_days: 30, remote: { enabled: true, host: '192.0.2.10', port: 22, user: 'u', dir: '/volume1/b', keep_local: 5 } },
  remote: { tool: 'dbclient', pub: 'ssh-ed25519 AAAA test', on: true, state: { ok: now - 60 }, pending: 2, stored: 3, setup: '' },
};

async function open(app, page, sent) {
  await app.mock((b) => {
    if (b.cmd === 'snapshots') return SNAPS;
    if (b.cmd === 'snapshot_delete') { sent.push(b.ids); return { deleted: b.ids.length, on_nas: 1, freed: 200000 }; }
    return undefined;
  });
  await app.open('#/settings/backup');
  const rows = page.locator('main .zy-box', { has: page.locator('h2', { hasText: 'Снимки' }) }).locator('tbody tr.has-btn');
  await expect(rows).toHaveCount(ITEMS.length);
  return rows;
}

const menuItem = async (page, row, name) => {
  await row.locator('.menu > .btn').click();
  return page.locator('.menu-list:not([hidden]) [role=menuitem]', { hasText: name });
};

for (const vp of [{ width: 1366, height: 900 }, { width: 390, height: 800 }]) {
  test(`окно удаления: предупреждения у каждого снимка, ${vp.width}`, async ({ app, page }) => {
    await page.setViewportSize(vp);
    const rows = await open(app, page, []);
    const dlg = page.locator('.modal');
    const want = [['ещё не отправлен на NAS', 'удалённое не вернуть'], [null, 'На NAS копия останется'],
      ['«Вернуть» nfqws2 вернёт только программу', null], ['закреплён. Копия на NAS останется', 'На NAS копия останется']];
    for (const [i, [warn, tail]] of want.entries()) {
      await (await menuItem(page, rows.nth(i), 'Удалить с роутера')).click();
      await expect(dlg.locator('h2')).toHaveText(/^Удалить снимок от /);
      if (warn) await expect(dlg.locator('.snapwarn li')).toHaveText([new RegExp(warn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))]);
      else await expect(dlg.locator('.snapwarn')).toHaveCount(0);
      if (tail) await expect(dlg).toContainText(tail);
      await dlg.locator('.modal-f').getByRole('button', { name: 'Закрыть' }).click();
      await expect(dlg).toHaveCount(0);
    }
    await expect(await menuItem(page, rows.nth(4), 'Удалить с роутера'), 'снимок только на NAS: на роутере удалять нечего').toBeDisabled();
  });
}

test('удаление уходит на роутер одним снимком', async ({ app, page }) => {
  const sent = [];
  const rows = await open(app, page, sent);
  await (await menuItem(page, rows.nth(0), 'Удалить с роутера')).click();
  await page.locator('.modal').getByRole('button', { name: 'Удалить' }).click();
  await expect(page.locator('.toast')).toContainText('Удалено с роутера: 1');
  expect(sent).toEqual([['20261029-120000']]);
});
