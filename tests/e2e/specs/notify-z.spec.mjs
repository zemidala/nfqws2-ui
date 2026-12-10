// «Уведомления» в стиле Z (макет local/design/notify-v1.html, вариант А). Данные — из макета: снимок сообщений и
// мониторинга с роутера владельца; состояния собраны из них же.
import { test, expect } from '../fixtures.mjs';
import { readFileSync } from 'node:fs';
import { auditLayout } from 'pw-lib/layout.mjs';

const HTML = readFileSync(new URL('../../../local/design/notify-v1.html', import.meta.url), 'utf8');
const D = JSON.parse(HTML.match(/^const D = (.*);$/m)[1]);

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

async function mock(page, change) {
  const m = structuredClone(D.monitor_get);
  m.sent = { queue: [], log: [...m.sent.log].reverse() };
  m.tg = { token_set: true, chat: String(m.tg.chat), via: '', iface: '', proxy: '' };
  m.ifaces = [];
  change(m);
  await page.route('**/api.php*', async (route) => {
    let b = {};
    try { b = JSON.parse(route.request().postData() || '{}'); } catch { /* not JSON */ }
    if (b.cmd === 'monitor_get') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(m) });
    if (b.cmd === 'tg_info') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(D.tg_info) });
    if (b.cmd === 'notify_test' || b.cmd === 'monitor_set' || b.cmd === 'tg_chats') return route.fulfill({ status: 200, contentType: 'application/json', body: '{"error":"не в проверке"}' });
    return route.continue();
  });
}

const STATES = [
  ['доходят', () => {}, 'ok', 'Уведомления доходят', ['Сообщения', 'Telegram']],
  ['ждут отправки', (m) => { m.sent.queue = [{ ts: m.data.last - 1500, text: 'nfqws2 на роутере:\n❌ перестал открываться: rutracker.org — нет ответа за 10 секунд', error: 'напрямую: нет ответа за 10 секунд', tries: 3 }]; },
    'warn', '1 сообщение ждёт отправки', ['Сообщения', 'Telegram']],
  ['мониторинг выключен', (m) => { m.settings.enabled = false; }, 'warn', 'Сообщать не о чем: мониторинг выключен', ['Сообщения', 'Telegram']],
  ['сообщений не было', (m) => { m.sent.log = []; }, 'ok', 'Уведомления настроены', ['Сообщения', 'Telegram']],
  ['не настроено', (m) => { m.tg = { token_set: false, chat: '', via: '', iface: '', proxy: '' }; m.sent.log = []; }, 'skip', 'Уведомления не настроены', ['Telegram', 'Сообщения']],
];

for (const [name, change, lvl, title, order] of STATES) for (const w of [1366, 390]) {
  test(`состояние «${name}», ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: 900 });
    await mock(page, change);
    await app.open('#/tests/notify', { variant: 'z', mode: 'dark' });
    const vd = page.locator('main .dg-vd');
    await expect(vd.locator('.dg-title')).toHaveText(title);
    await expect(vd).toHaveClass(new RegExp('\\b' + lvl + '\\b'));
    await expect(page.locator('main .dg-k')).toHaveCount(4);
    await expect(page.locator('main .zy-box h2')).toHaveText(order.map((t) => new RegExp('^' + t)));
    const m = await page.evaluate(() => ({ wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      rows: document.querySelectorAll('main .au-tbl tbody tr').length, cardy: !!document.querySelector('main .au-tbl.cardy') }));
    expect(m.wide, 'страница не шире экрана').toBeLessThanOrEqual(0);
    expect(m.cardy, 'у журнала своя раскладка на телефоне').toBe(false);
    expect(await auditLayout(page), 'раскладка').toEqual([]);
    if (name === 'доходят') {
      expect(m.rows).toBeGreaterThan(30);
      await expect(vd.locator('.dg-eye')).toHaveText(/@\S+ → /);
    }
    if (name === 'ждут отправки') await expect(page.locator('main .au-tbl tbody tr').first()).toContainText('Ещё не ушло (попыток: 3)');
  });
}

test('туннель и прокси появляются по выбору «Отправлять»', async ({ app, page }) => {
  await mock(page, () => {});
  await app.open('#/tests/notify', { variant: 'z', mode: 'dark' });
  const line = (t) => page.locator('main .cf-line').filter({ has: page.locator(':scope > .cf-lbl', { hasText: new RegExp('^' + t + '$') }) });
  const iface = line('Интерфейс'), proxy = line('Прокси');
  await expect(iface).toBeHidden();
  await expect(proxy).toBeHidden();
  await page.locator('#tg-via').selectOption('proxy', { force: true });
  await expect(proxy).toBeVisible();
  await expect(iface).toBeHidden();
});
