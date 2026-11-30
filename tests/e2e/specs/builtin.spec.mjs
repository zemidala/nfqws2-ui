import { test, expect } from '../fixtures.mjs';

async function stateOf(page) {
  const r = await page.request.post('api.php', { data: { cmd: 'state' } });
  const j = await r.json();
  return j.data || j;
}

test('служебный профиль исключений: конфиг совпадает с запущенным, профиль виден и не правится', async ({ app, page }) => {
  await app.open('#/settings');
  const st = await stateOf(page);
  const b = (st.conf_profiles || []).find((p) => p.builtin === 'exclude');
  test.skip(!b, 'скрипт запуска nfqws2 не ставит профиль исключений (nfqws2-keenetic до 1.4)');
  expect(st.in_sync, (st.restart_why || []).join('; ')).toBe(true);
  const run = (st.profiles || []).find((p) => p.builtin === 'exclude');
  expect(run?.index).toBe(b.index);
  const udp = st.conf_profiles.find((p) => p.source?.source === 'NFQWS_ARGS_UDP');
  if (udp) expect(b.index).toBe(udp.index + 1);
  await expect(page.locator('.problem', { hasText: 'изменён после запуска' })).toHaveCount(0);
  const link = page.locator(`a[href="#/settings/p${b.index}"]`).first();
  await expect(link).toContainText('Исключения (exclude.list)');
  await link.click();
  await expect(page.locator('main h1').last()).toHaveText(`#${b.index} Исключения (exclude.list)`);
  const n = page.locator('main .notice.info', { hasText: 'Этот профиль добавляет скрипт запуска nfqws2' });
  await expect(n).toContainText('nfqws2-keenetic 1.4 и новее');
  await expect(page.locator('main pre')).toContainText('--hostlist-domains=@&()');
  await expect(page.locator('main .btn', { hasText: 'Сохранить' })).toHaveCount(0);
  await n.locator('.btn', { hasText: 'Открыть exclude.list' }).click();
  await expect(page).toHaveURL(/#\/sites\/exclude\.list$/);
});

test('без профиля исключений номера профилей как раньше', async ({ app, page }) => {
  await app.open('#/settings');
  const st = await stateOf(page);
  test.skip((st.conf_profiles || []).some((p) => p.builtin), 'на этом роутере скрипт запуска ставит профиль исключений');
  expect(st.in_sync, (st.restart_why || []).join('; ')).toBe(true);
  expect(st.conf_profiles.map((p) => p.index)).toEqual(st.conf_profiles.map((_, i) => i + 1));
  expect(st.conf_profiles.every((p) => p.source)).toBe(true);
});
