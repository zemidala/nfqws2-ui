import { test, expect } from '../fixtures.mjs';

const OFF = { fw: 'fw4', sw: true, hw: false, ours: false, since: null, n: 16, acct: true, hw_off_by_us: null };
const TITLE = 'Ускорение потоков отключает обход для устройств';

function patchState(page, patch, hidden = {}) {
  page.route('**/api.php*', async (route) => {
    let body = {};
    try { body = JSON.parse(route.request().postData() || '{}'); } catch { body = {}; }
    if (body.cmd === 'problem_hide') {
      if (body.on) hidden[body.key] = body.title;
      else delete hidden[body.key];
      return route.fulfill({ json: { problems_hide: { ...hidden } } });
    }
    if (body.cmd !== 'state') return route.continue().catch(() => {});
    try {
      const res = await route.fetch();
      const j = await res.json();
      Object.assign(j.data || j, patch, { problems_hide: { ...hidden } });
      await route.fulfill({ response: res, json: j });
    } catch {
      return undefined;
    }
  });
  return hidden;
}

test('конфиг не менялся с запуска, но не совпадает: не просим перезапуск, пишем «не узнаёт»', async ({ app, page }) => {
  await patchState(page, { running: true, in_sync: false, restart_needed: false, restart_why: ['профилей в конфиге 9, у работающего nfqws2 10'] });
  await app.open('#/', { variant: 'k' });
  const item = page.locator('.problem', { hasText: 'Интерфейс не узнаёт, как запущен nfqws2' }).first();
  await expect(item).toContainText('профилей в конфиге 9, у работающего nfqws2 10');
  await expect(item).toContainText('перезапуск не нужен');
  await expect(item.locator('.btn', { hasText: 'Отчёт для помощи' })).toBeVisible();
  await expect(page.locator('#banner .banner')).toHaveCount(0);
  await expect(page.locator('.notice', { hasText: 'Нужен перезапуск' })).toHaveCount(0);
});

test('конфиг изменён после запуска: перезапуск просим, как раньше', async ({ app, page }) => {
  await patchState(page, { running: true, in_sync: false, restart_needed: true, restart_why: ['профиль #1 не совпадает'] });
  await app.open('#/', { variant: 'k' });
  await expect(page.locator('.notice', { hasText: 'Нужен перезапуск' }).first()).toBeVisible();
  await expect(page.locator('.problem', { hasText: 'Интерфейс не узнаёт' })).toHaveCount(0);
});

test('«Скрыть» убирает пункт, «Скрыто: 1» показывает его с «Вернуть»', async ({ app, page }) => {
  const hidden = await patchState(page, { running: true, offload: OFF });
  await app.open('#/', { variant: 'k' });
  const item = () => page.locator('.problems .problem', { hasText: TITLE }).first();
  await item().locator('.btn', { hasText: 'Скрыть' }).click();
  await expect(page.locator('.row', { hasText: 'Скрыто: 1' }).first()).toBeVisible();
  expect(Object.values(hidden)).toEqual([TITLE]);
  await expect(page.locator('.problems .problem', { hasText: TITLE })).toHaveCount(0);
  const more = page.locator('.row', { hasText: 'Скрыто: 1' }).first();
  await more.locator('.btn', { hasText: 'Показать' }).click();
  await expect(more.locator('.btn', { hasText: 'Свернуть' })).toBeVisible();
  await item().locator('.btn', { hasText: 'Вернуть' }).click();
  await expect(item().locator('.btn', { hasText: 'Скрыть' })).toBeVisible();
  await expect(page.locator('.row', { hasText: 'Скрыто:' })).toHaveCount(0);
  expect(Object.keys(hidden)).toEqual([]);
});

test('скрытый пункт возвращается, если изменился его текст', async ({ app, page }) => {
  const hidden = await patchState(page, { running: true, offload: OFF });
  await app.open('#/', { variant: 'k' });
  await page.locator('.problems .problem', { hasText: TITLE }).first().locator('.btn', { hasText: 'Скрыть' }).click();
  await expect(page.locator('.problems .problem', { hasText: TITLE })).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.row', { hasText: 'Скрыто: 1' }).first()).toBeVisible();
  await expect(page.locator('.problems .problem', { hasText: TITLE })).toHaveCount(0);
  await page.unrouteAll({ behavior: 'wait' });
  await patchState(page, { running: true, offload: { ...OFF, hw: true } }, hidden);
  await page.reload();
  await expect(page.locator('.problems .problem', { hasText: 'программная и аппаратная' }).first().locator('.btn', { hasText: 'Скрыть' })).toBeVisible();
  await expect(page.locator('.row', { hasText: 'Скрыто:' })).toHaveCount(0);
});
