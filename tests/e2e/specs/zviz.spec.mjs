import { test, expect } from '../fixtures.mjs';
import { auditLayout } from 'pw-lib/layout.mjs';
import { contrastReport } from 'pw-lib/contrast.mjs';

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

const TO = 'нет ответа (тайм-аут) — похоже на блокировку';
const now = () => Math.floor(Date.now() / 1000);
const HOSTS = ['rutracker.org', 'youtube.com', 'discord.com', 'github.com'];

const monState = (st) => {
  const t = now() - 300;
  st.monitor = { enabled: true, interval: 10, last: t, sites: HOSTS.map((host, j) => {
    const recent = Array.from({ length: 24 }, (_, i) => j === 0 && i >= 14 ? 0 : 400 + i);
    const down = j === 0;
    return { host, last: [t, down ? 0 : 1, down ? 8002 : 420, down ? TO : null], recent, down: down ? t - 6000 : null, down_more: false };
  }) };
  return st;
};
const hist = (last, fail) => Array.from({ length: 96 }, (_, i) => { const t = last - (95 - i) * 600; return fail(i) ? [t, 0, 8002, TO] : [t, 1, 400 + (i % 5) * 10, null]; });
const monGet = () => { const last = now() - 300;
  return { settings: { enabled: true, interval: 10, sites: HOSTS }, data: { last, sites: {
    'rutracker.org': hist(last, (i) => i >= 70), 'youtube.com': hist(last, (i) => i === 10), 'discord.com': hist(last, () => false), 'github.com': hist(last, () => false) } } }; };

// what the owner sees after dragging the window edge: every chart inside its tile, text inside its box, captions under the first column
const geometry = (page) => page.evaluate(() => {
  const out = [];
  const W = document.documentElement.clientWidth;
  for (const s of document.querySelectorAll('main .zv-spark')) {
    if (!s.offsetParent) continue;
    const box = s.getBoundingClientRect(), own = s.closest('.tile, .dg-k, td').getBoundingClientRect();
    const f = s.firstElementChild?.getBoundingClientRect(), l = s.lastElementChild?.getBoundingClientRect();
    if (!f) { out.push('пустой график'); continue; }
    if (box.left < own.left - 0.5 || box.right > own.right + 0.5) out.push(`график ${Math.round(box.left)}–${Math.round(box.right)} вне плитки ${Math.round(own.left)}–${Math.round(own.right)}`);
    if (f.left < box.left - 0.5 || l.right > box.right + 0.5) out.push(`столбики ${Math.round(f.left)}–${Math.round(l.right)} вне графика ${Math.round(box.left)}–${Math.round(box.right)}`);
    if (f.width < 2) out.push(`столбик ${f.width} px`);
    if (box.right > W + 0.5) out.push('график за краем окна');
    const cap = s.nextElementSibling;
    if (cap && cap.firstElementChild?.getClientRects().length && Math.abs(cap.firstElementChild.getBoundingClientRect().left - f.left) > 1) out.push(`подпись не под первым столбиком: ${s.className} в ${s.closest('.tile, .dg-k, td').className || 'td'}, подпись ${cap.className} «${cap.firstElementChild.textContent}» ${Math.round(cap.firstElementChild.getBoundingClientRect().left)}, столбик ${Math.round(f.left)}`);
  }
  for (const e of document.querySelectorAll('main :is(.zv-top, .dg-kpi, .zmon-rows) *')) {
    const cs = getComputedStyle(e);
    if (e.offsetParent && e.scrollWidth > e.clientWidth + 1 && cs.textOverflow !== 'ellipsis' && cs.overflow !== 'hidden') out.push(`шире своего блока: ${e.tagName}.${e.className} ${e.scrollWidth} в ${e.clientWidth}`);
  }
  return [...new Set(out)];
});
const resizePath = async (page, tag) => {
  for (const w of [1697, 1366, 900, 600, 390, 680, 1100, 1697, 1920, 390, 1697]) {
    const from = page.viewportSize().width;
    for (let k = 1; k <= 4; k++) { await page.setViewportSize({ width: Math.round(from + (w - from) * k / 4), height: 922 }); await page.waitForTimeout(40); }
    await page.waitForTimeout(250);
    expect(await geometry(page), `${tag}, окно → ${w}`).toEqual([]);
  }
  const changes = await page.evaluate(() => new Promise((res) => { const n = []; const o = new MutationObserver((l) => { l.filter((m) => m.target.closest?.('.zv-spark, .zv-cap, .zmon-rows, .ch-axis')).forEach((m) => n.push(`${m.type} ${m.target.tagName}.${m.target.className}`)); });
    o.observe(document.querySelector('main'), { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] }); setTimeout(() => { o.disconnect(); res(n); }, 1000); }));
  expect(changes, `${tag}: графики пересчитываются сами по кругу`).toEqual([]);
};
const clean = async (page, tag) => {
  for (const mode of ['dark', 'light']) {
    await page.evaluate((m) => { document.documentElement.dataset.mode = m; }, mode);
    await page.waitForTimeout(150);
    expect(await auditLayout(page), `раскладка, ${tag}, ${mode}`).toEqual([]);
    expect(await contrastReport(page), `контраст, ${tag}, ${mode}`).toEqual([]);
    expect(await geometry(page), `графики, ${tag}, ${mode}`).toEqual([]);
  }
};

const openOverview = async (app, variant) => {
  const st = monState(await app.api('state'));
  await app.mock((b) => b.cmd === 'state' ? st : undefined);
  await app.open('#/', { variant, overview: 'tiles' });
  return st;
};

for (const [w, hgt] of [[390, 844], [1366, 900], [1697, 922]]) {
  test(`Z, обзор: схема процесса и график сайтов, ${w}`, async ({ app, page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    const st = await openOverview(app, 'z');
    const top = page.locator('main .ov-tiles > .zv-top');
    const nodes = top.locator('.zv-flow > .tile');
    await expect(nodes).toHaveCount(4);
    await expect(nodes.locator('small')).toHaveText(['Перехват', 'nfqws2', 'Профили', 'Сайты']);
    await expect(nodes.nth(1).locator('b')).toHaveText(st.running ? 'Работает' : 'Остановлен');
    await expect(nodes.nth(2).locator('b')).toHaveText(String(st.conf_profiles.length));
    await expect(nodes.nth(2).locator('.tile-bars i')).toHaveCount(st.conf_profiles.length);
    await expect(nodes.nth(3)).toHaveClass(/\bbad\b/);
    await expect(nodes.nth(3).locator('b')).toHaveText('3 из 4');
    await expect(nodes.nth(3).locator('span').first()).toHaveText('rutracker.org не открывается');
    await expect(nodes.nth(3).locator('.zv-cap')).toHaveText('4 часа назадсейчас');
    const cols = await nodes.nth(3).locator('.zv-spark > i').evaluateAll((is) => is.map((i) => i.querySelector('s') ? 'stack' : i.className));
    expect(cols, 'одна проверка — один столбик: 14 без сбоев, 10 с одним неоткрывшимся').toEqual([...Array(14).fill('ok'), ...Array(10).fill('stack')]);
    await expect(top.locator('.zv-facts .zv-fact small')).toHaveText(['Проблемы', 'Списки', 'Копии']);
    if (w === 1697) {
      const r = await top.evaluate((e) => ({ top: e.getBoundingClientRect().width, cols: ((rs) => Math.max(...rs.map((x) => x.right)) - Math.min(...rs.map((x) => x.left)))([...e.parentElement.querySelectorAll('.blk')].filter((x) => !e.contains(x)).map((x) => x.getBoundingClientRect())) }));
      expect(Math.abs(r.top - r.cols), 'схема на всю ширину блоков под ней: ' + JSON.stringify(r)).toBeLessThan(1);
    }
    await clean(page, `обзор ${w}`);
  });
}

test('Z, обзор: только плитки, без переключателя видов, даже если в браузере сохранён другой вид', async ({ app, page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const st = monState(await app.api('state'));
  await app.mock((b) => b.cmd === 'state' ? st : undefined);
  for (const overview of ['brief', 'groups', 'masonry', 'panel']) {
    await app.open('#/', { variant: 'z', overview });
    await expect(page.locator('main .ov-tiles > .zv-top'), overview).toBeVisible();
    await expect(page.getByRole('radiogroup', { name: 'Вид обзора' })).toHaveCount(0);
    await expect(page.locator('main .ov-brief, main .ov-groups, main .ov-masonry, main .ov-panel')).toHaveCount(0);
  }
});

test('Z, обзор: окно сужают и расширяют — графики остаются в плитках', async ({ app, page }) => {
  await page.setViewportSize({ width: 1697, height: 922 });
  await openOverview(app, 'z');
  await expect(page.locator('main .zv-flow .zv-spark > i').first()).toBeVisible();
  await resizePath(page, 'обзор');
});

test('Z, мониторинг: графики в плитках и шкала по проверке, окно сужают и расширяют', async ({ app, page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await app.mock((b) => b.cmd === 'monitor_get' ? monGet() : b.cmd === 'monitor_set' ? { ok: true } : undefined);
  await app.open('#/tests/monitor', { variant: 'z', monChart: 'ticks' });
  const k = page.locator('main .dg-k');
  await expect(k).toHaveCount(4);
  for (const i of [0, 1, 2]) {
    await expect(k.nth(i).locator('.zv-spark')).toHaveCount(1);
    await expect(k.nth(i).locator('.zv-cap')).toHaveText('16 часов назадсейчас');
  }
  await expect(k.nth(3).locator('.zv-spark')).toHaveCount(0);
  const c0 = await k.nth(0).locator('.zv-spark > i').evaluateAll((is) => is.map((i) => i.querySelector('s') ? 'stack' : i.className));
  const kk = Math.round(96 / c0.length);
  expect(c0.length, 'столбиков столько, сколько групп по kk проверок').toBe(Math.ceil(96 / kk));
  const tail = Math.ceil(26 / kk);
  expect(c0.slice(-tail), 'rutracker.org не открывается последние 26 проверок').toEqual(Array(tail).fill('stack'));
  expect(c0.filter((c) => c === 'stack').length, 'сбой youtube.com в одной старой проверке не теряется при слиянии').toBe(tail + 1);
  await expect(k.nth(1).locator('.zv-spark > i')).toHaveCount(16);
  const fails = await k.nth(2).locator('.zv-spark > i').evaluateAll((is) => is.map((i) => i.className));
  expect(fails.filter((c) => c === 'bar').length, 'часы со сбоями').toBeGreaterThanOrEqual(5);
  const ticks = page.locator('main table.zmon tbody tr:not(.ev-tr)').first().locator('.zv-ticks > i');
  await expect(ticks).toHaveCount(96);
  expect(await ticks.evaluateAll((is) => is.slice(-26).every((i) => i.className === 'bar')), 'последние проверки rutracker.org красные').toBe(true);
  await clean(page, 'мониторинг 1366');
  for (const w of [1280, 1366, 1440]) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.waitForTimeout(200);
    const why = await page.locator('main table.zmon .mon-why').first().evaluate((e) => [Math.round(e.getBoundingClientRect().width), Math.round(e.getBoundingClientRect().height)]);
    expect(why[1], `причина под именем сайта в две строки, не столбиком (${w}: ${why})`).toBeLessThanOrEqual(40);
  }
  await resizePath(page, 'мониторинг');
});

test('K: обзор и мониторинг — без визуального слоя', async ({ app, page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await openOverview(app, 'k');
  await expect(page.locator('main .zv-top, main .zv-spark')).toHaveCount(0);
  await expect(page.locator('main .ov-tiles > .tiles > .tile')).toHaveCount(6);
  await expect(page.locator('main .tiles .zlamp, main .tiles .tile-bars')).toHaveCount(0);
  await expect(page.getByRole('radiogroup', { name: 'Вид обзора' }).getByRole('radio')).toHaveText(['Кратко', 'Группы', 'Плитки', 'Кладка', 'Панель']);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await app.mock((b) => b.cmd === 'monitor_get' ? monGet() : undefined);
  await page.goto(page.url().replace(/#.*$/, '#/tests/monitor'));
  await expect(page.locator('main .mon-tiles .mon-tile')).toHaveCount(3);
  await expect(page.locator('main .zv-spark')).toHaveCount(0);
  await expect(page.locator('main table .ch-ticks').first()).toBeVisible();
});
