import { test, expect } from '../fixtures.mjs';
import { auditLayout } from 'pw-lib/layout.mjs';

const COMM = (asn, provider, hosting) => ({ asn, provider, hosting, fetched: 1796000000, error: null, total: 32, providers: 16, items: [],
  repo: 'https://github.com/zemidala/nfqws2-strategies', page: 'https://github.com/zemidala/nfqws2-strategies/blob/main/STRATEGIES.md', mine: null });
const NAMES = { 12389: 'ROSTELECOM-AS PJSC Rostelecom', 215730: 'H2NEXUS-AS H2NEXUS CLOUD SERVICES' };

function mockAll(app, start) {
  const st = { ...start };
  const sent = [];
  app.mock((b) => {
    if (b.cmd === 'community_get') { if (b.redetect) sent.push({ redetect: true }); return COMM(st.asn, st.provider, st.hosting); }
    if (b.cmd === 'share_get') return { relay: false };
    if (b.cmd === 'provider_asn') return { asn: Number(b.asn), name: NAMES[b.asn] || '', hosting: Number(b.asn) === 215730 };
    if (b.cmd === 'provider_set') { sent.push(b); st.asn = Number(b.asn); st.provider = NAMES[b.asn] || ''; st.hosting = st.asn === 215730; return { provider: st.provider, asn: st.asn, hosting: st.hosting }; }
    return undefined;
  });
  return sent;
}

test('сеть хостинга: предупреждение, правка номера, ошибка в цифре, сохранение', async ({ app, page }) => {
  const sent = mockAll(app, { asn: 215730, provider: NAMES[215730], hosting: true });
  await app.open('#/tests/community');
  const warn = page.locator('main .notice.warn', { hasText: 'Похоже, это не провайдер, а VPN или туннель' });
  await expect(warn).toBeVisible();
  await expect(page.locator('main .row', { hasText: 'AS215730' }).locator('.btn', { hasText: 'Изменить' })).toBeVisible();
  await warn.locator('.btn', { hasText: 'Указать провайдера' }).click();
  const input = page.locator('main input[aria-label="Номер AS провайдера"]');
  await expect(input).toBeFocused();
  const save = page.locator('main .btn', { hasText: 'Сохранить' });
  await input.fill('12398');
  await expect(page.locator('main .notice.warn', { hasText: 'Сети AS12398 нет' })).toBeVisible();
  await expect(save).toBeDisabled();
  await input.fill('12389');
  await expect(page.locator('main .row', { hasText: 'AS12389 — ROSTELECOM-AS PJSC Rostelecom' })).toBeVisible();
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.locator('main .row b', { hasText: 'AS12389' })).toBeVisible();
  await expect(page.locator('main .notice.warn', { hasText: 'VPN или туннель' })).toHaveCount(0);
  expect(sent).toEqual([expect.objectContaining({ asn: '12389', lookup: true })]);
});

for (const [w, hgt] of [[390, 844], [1366, 900]]) {
  for (const variant of ['z', 'k', 'a']) {
    test(`вёрстка: предупреждение и правка — ${variant}, ${w}px`, async ({ app, page }) => {
      await page.setViewportSize({ width: w, height: hgt });
      mockAll(app, { asn: 215730, provider: NAMES[215730], hosting: true });
      await app.open('#/tests/community', { variant });
      await expect(page.locator('main .notice.warn, main .dg-vd.warn', { hasText: 'VPN или туннель' })).toBeVisible();
      expect(await auditLayout(page), 'предупреждение').toEqual([]);
      await page.locator('main .btn', { hasText: /^(Изменить|Указать провайдера)/ }).first().click();
      await page.locator('main input[aria-label="Номер AS провайдера"]').fill('12389');
      await expect(page.locator('main .row', { hasText: 'AS12389 — ROSTELECOM-AS PJSC Rostelecom' })).toBeVisible();
      expect(await auditLayout(page), 'правка').toEqual([]);
      const heights = await page.locator('main .row', { has: page.locator('input[aria-label="Номер AS провайдера"]') }).evaluate((row) =>
        [...row.querySelectorAll('.btn, input')].map((x) => Math.round(x.getBoundingClientRect().height)));
      expect(new Set(heights).size, `высоты в строке правки ${heights}`).toBe(1);
    });
  }
}

test('обычный провайдер: без предупреждения, «Отмена» возвращает строку', async ({ app, page }) => {
  const sent = mockAll(app, { asn: 12389, provider: NAMES[12389], hosting: false });
  await app.open('#/tests/community');
  await expect(page.locator('main .notice.warn', { hasText: 'VPN или туннель' })).toHaveCount(0);
  await page.locator('main .btn', { hasText: 'Изменить' }).click();
  const input = page.locator('main input[aria-label="Номер AS провайдера"]');
  await expect(input).toHaveValue('12389');
  await expect(page.locator('main .row', { hasText: 'AS12389 — ROSTELECOM-AS PJSC Rostelecom' })).toBeVisible();
  await input.press('End');
  await input.pressSequentially('0');
  await expect(page.locator('main .btn', { hasText: 'Сохранить' })).toBeDisabled();
  await page.locator('main .btn', { hasText: 'Отмена' }).click();
  await expect(page.locator('main .row b', { hasText: 'AS12389' })).toBeVisible();
  await page.locator('main .btn', { hasText: 'Изменить' }).click();
  await page.locator('main .btn', { hasText: 'Определить заново' }).click();
  await expect.poll(() => sent.some((x) => x.redetect)).toBe(true);
});

test('провайдер не определён: «Указать вручную»', async ({ app, page }) => {
  mockAll(app, { asn: 0, provider: '', hosting: false });
  await app.open('#/tests/community');
  const n = page.locator('main .notice.warn', { hasText: 'Провайдер не определён' });
  await n.locator('.btn', { hasText: 'Указать вручную' }).click();
  await expect(page.locator('main input[aria-label="Номер AS провайдера"]')).toBeVisible();
});

test('отправка в базу под сетью хостинга — сначала вопрос', async ({ app, page }) => {
  const shared = [];
  await app.mock((b) => {
    if (b.cmd === 'share_info') return { asn: 215730, provider: NAMES[215730], hosting: true, relay: true, host_known: false, target_asn: null, name: '', auto: true, nfqws2: '1.4.1', ui: '1.39.0' };
    if (b.cmd === 'share_send') { shared.push(b); return { ok: true, queued: 1 }; }
    return undefined;
  });
  await app.open('#/tests/community');
  await page.evaluate(() => shareStrategy({ steps: ['--lua-desync=fake:blob=tls_clienthello:tcp_md5'], name: 'fake tcp_md5' }, { host: '', proto: 'https' }, null));
  await page.locator('.modal .btn', { hasText: 'Отправить' }).first().click();
  const q = page.locator('.modal.ask');
  await expect(q).toContainText('Отправить под AS215730?');
  await expect(q).toContainText('Это сеть хостинга');
  await q.locator('.btn', { hasText: 'Отмена' }).click();
  expect(shared).toEqual([]);
  await page.locator('.modal .btn', { hasText: 'Отправить' }).first().click();
  await page.locator('.modal.ask .btn', { hasText: 'Всё равно отправить' }).click();
  await expect.poll(() => shared.length).toBe(1);
});
