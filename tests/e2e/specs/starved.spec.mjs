import { test, expect } from '../fixtures.mjs';

async function stateOf(page) {
  const r = await page.request.post('api.php', { data: { cmd: 'state' } });
  const j = await r.json();
  return j.data || j;
}

test('профиль, чьи стратегии не получают своих соединений, назван в «Проблемах», на своей странице и в «Обучении»', async ({ app, page }) => {
  await app.open('#/');
  const st = await stateOf(page);
  for (const p of st.profiles) {
    if (p.starved?.length) expect(p.state, `#${p.index}`).toBe('partial');
  }
  const starved = st.profiles.filter((p) => p.starved?.length);
  const items = page.locator('.problem', { hasText: 'стратегии этого профиля для' });
  const learnShadowed = st.profiles.filter((p) => p.desync.some((d) => d.fn === 'learn') && (['dead', 'excludes-only'].includes(p.state) || p.starved?.length));
  if (!starved.length) {
    await expect(items).toHaveCount(0);
    await app.open('#/tests/learn');
    await expect(page.locator('main .notice.warn', { hasText: 'обучение не получает' })).toHaveCount(learnShadowed.length);
    return;
  }
  await expect(items).toHaveCount(starved.length);
  for (const p of starved) {
    const s = p.starved[0];
    const item = page.locator('.problem', { hasText: `Профиль #${p.index} ·` }).filter({ hasText: 'стратегии этого профиля для' });
    await expect(item).toContainText(`забирает профиль #${s.by[0]}`);
  }
  const p = starved[0];
  await app.open(`#/settings/p${p.index}`);
  const n = page.locator('main .notice.warn', { hasText: 'Часть соединений профиля забирает профиль выше' });
  await expect(n).toHaveCount(1);
  await expect(n).toContainText(`#${p.starved[0].by[0]}`);
  await app.open('#/tests/learn');
  const ln = page.locator('main .notice.warn', { hasText: 'обучение не получает' });
  await expect(ln).toHaveCount(learnShadowed.length);
  for (const x of learnShadowed) await expect(ln.filter({ hasText: `Профиль #${x.index} ` })).toHaveCount(1);
});
