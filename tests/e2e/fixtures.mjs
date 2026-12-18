// Общее для сценариев: временная сессия на роутере (по ssh), страница с cookie и выбранным оформлением,
// сбор ошибок JS. Сессия создаётся на время прогона и удаляется — пароль не нужен и нигде не хранится.
import { test as base, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { randomBytes, createHash } from 'node:crypto';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { TARGETS } from './playwright.config.mjs';

export { expect };

// Команда на роутере; вывод без предупреждений ssh
export function ssh(target, cmd) {
  return execFileSync('ssh', [...TARGETS[target].ssh, cmd], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 120_000 });
}

const READS = new Set([
  'asn_get', 'asn_lookup', 'auto_get', 'catalog', 'cfg_fetch', 'cfg_get', 'check', 'community_get',
  'conf_adapt', 'conf_format', 'conf_get', 'conns_devices', 'conns_get', 'devices_get', 'diag', 'direct',
  'dns', 'dns_get', 'dns_set_info', 'dnsx_get', 'doc', 'dup_scan', 'exclude_preview', 'freeze_get',
  'history', 'history_diff', 'history_get', 'history_log', 'http', 'initial_get', 'learn_get', 'leftovers', 'lint',
  'lint_raw', 'list_find', 'list_get', 'list_lint', 'load', 'log', 'monitor_get', 'nfq_update_check',
  'nfq_update_status', 'other', 'pending_get', 'probe', 'profile_check', 'provider_asn', 'provider_detect', 'quic',
  'report', 'seen_mark', 'session', 'settings_get', 'share_get', 'share_info', 'sni', 'snapshot_file',
  'snapshots', 'state', 'strategy_check', 'sysinfo', 'tcp', 'test_candidates', 'test_status', 'tests_history',
  'tg_chats', 'tg_info', 'update_check', 'update_status', 'verdict', 'via', 'voice_get', 'yt_get',
]);

const SRC = fileURLToPath(new URL('../../src/www/', import.meta.url));
const LOCAL = !process.env.PW_STATIC;
const TYPES = { js: 'application/javascript', css: 'text/css', html: 'text/html', svg: 'image/svg+xml', json: 'application/json', png: 'image/png', woff2: 'font/woff2', txt: 'text/plain', md: 'text/plain' };
const files = new Map();
const fileOf = (rel) => {
  if (!files.has(rel)) files.set(rel, existsSync(SRC + rel) ? readFileSync(SRC + rel) : null);
  return files.get(rel);
};
const serverSums = () => {
  const names = ['api.php', ...readdirSync(SRC + 'lib').filter((f) => f.endsWith('.php')).sort().map((f) => 'lib/' + f)];
  return names.map((f) => f + ' ' + createHash('md5').update(readFileSync(SRC + f, 'utf8').split('\n').filter((l) => !l.includes('UI_VERSION')).join('\n')).digest('hex')).join('\n');
};

export const test = base.extend({
  target: ['router', { option: true, scope: 'worker' }],

  sameServer: [async ({ target }, use) => {
    if (LOCAL) {
      const www = TARGETS[target].www;
      const there = ssh(target, `cd ${www} && for f in api.php $(ls lib/*.php | sort); do printf '%s ' "$f"; grep -v UI_VERSION "$f" | md5sum | cut -c1-32; done`).trim().replace(/\r/g, '');
      const here = serverSums();
      if (there !== here) {
        const a = new Set(here.split('\n')), diff = there.split('\n').filter((l) => !a.has(l)).map((l) => l.split(' ')[0]);
        throw new Error(`server code on ${target} differs from src/www (${diff.slice(0, 5).join(', ') || 'file list'}): deploy src/www there, or run with PW_STATIC=device`);
      }
    }
    await use(LOCAL);
  }, { scope: 'worker' }],

  // одна сессия на прогон (воркер один)
  sid: [async ({ target }, use) => {
    const sid = 'e2e' + randomBytes(12).toString('hex');
    ssh(target, `mkdir -p /tmp/nfqws-ui-sess && printf 'auth|b:1;' > /tmp/nfqws-ui-sess/sess_${sid} && chmod 600 /tmp/nfqws-ui-sess/sess_${sid}`);
    await use(sid);
    ssh(target, `rm -f /tmp/nfqws-ui-sess/sess_${sid}`);
  }, { scope: 'worker' }],

  // ошибки JS на странице — сценарий падает, если они были
  errors: async ({ page }, use) => {
    const list = [];
    page.on('pageerror', (e) => list.push(String(e.message || e)));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) list.push(m.text()); });
    await use(list);
    expect(list, 'ошибки JS на странице').toEqual([]);
  },

  // открыть страницу интерфейса: app.open('#/diag', { layout: 'tabs', variant: 'a' })
  app: async ({ page, context, sid, baseURL, errors, sameServer }, use, testInfo) => {
    await context.addCookies([{ name: 'PHPSESSID', value: sid, url: baseURL }]);
    if (sameServer) {
      const root = new URL(baseURL);
      await context.route((u) => u.origin === root.origin && !u.pathname.endsWith('/api.php'), (r) => {
        let rel = decodeURIComponent(new URL(r.request().url()).pathname.slice(root.pathname.length));
        if (!rel || rel.endsWith('/')) rel += 'index.html';
        const body = rel.includes('..') ? null : fileOf(rel);
        if (!body) return r.continue();
        return r.fulfill({ status: 200, body, headers: { 'content-type': TYPES[rel.split('.').pop()] || 'application/octet-stream', 'cache-control': 'no-cache' } });
      });
    }
    const shared = !testInfo.project.name.endsWith('-one');
    const writes = [];
    const cmdOf = (q) => { try { return JSON.parse(q.postData() || '{}').cmd || ''; } catch { return ''; } };
    if (shared) page.on('requestfinished', async (q) => {
      const c = q.url().includes('api.php') ? cmdOf(q) : '';
      if (!c || READS.has(c)) return;
      const r = await q.response().catch(() => null);
      if (r && r.headers()['x-powered-by']) writes.push(c);
    });
    // шрифты Google: сценарии не зависят от интернета (2026-10-23 fonts.gstatic.com висел ~20 с, и каждый тест шёл 40 с)
    // PW_FONTS=1 — the real web fonts, as people see them: what is measured for looks must be measured with them
    if (!process.env.PW_FONTS) await context.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (r) => r.abort());
    const inflight = new Set();
    let lastNet = Date.now();
    const isApi = (q) => q.url().includes('api.php') && !/"cmd":"state"/.test(q.postData() || '');
    const started = new Map();
    page.on('request', (q) => { if (q.isNavigationRequest() && q.frame() === page.mainFrame()) { inflight.clear(); started.clear(); } if (isApi(q)) { inflight.add(q); started.set(q, Date.now()); lastNet = Date.now(); } });
    const done = (q) => { started.delete(q); if (inflight.delete(q)) lastNet = Date.now(); };
    const busy = () => { for (const q of inflight) if (Date.now() - started.get(q) > 5000) inflight.delete(q); return inflight.size > 0; };
    page.on('requestfinished', done);
    page.on('requestfailed', done);
    const app = {
      page,
      errors,
      async open(hash = '#/', look = {}) {
        await page.addInitScript((lk) => {
          try {
            localStorage.setItem('nfqws-ui-look', JSON.stringify({ variant: 'k', ...lk }));
            localStorage.setItem('nfqws-ui-layout-note', '1');   // подсказка «вид изменился» не нужна
          } catch { /* нет хранилища */ }
        }, look);
        await page.goto(baseURL + hash);
        await expect(page.locator('main h1').first()).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        app.look = JSON.stringify(look);
      },
      async go(hash = '#/', look = {}) {
        if (app.look !== JSON.stringify(look) || !page.url().startsWith(baseURL)) {
          const loaded = page.url().startsWith(baseURL);
          await app.open(hash, look);
          if (loaded) { await page.reload(); await expect(page.locator('main h1').first()).toBeVisible(); }
          return;
        }
        await page.evaluate((h) => { location.hash = h; }, hash);
        await page.waitForFunction((h) => typeof S !== 'undefined' && S.shownHash === h, hash, { timeout: 30_000 });
        await expect(page.locator('main h1').first()).toBeVisible();
      },
      async settle({ quiet = 150, max = 8000, p = page } = {}) {
        const end = Date.now() + max;
        await p.waitForFunction(() => typeof S === 'undefined' || S.shownHash === location.hash, null, { timeout: max }).catch(() => {});
        let prev = '';
        while (Date.now() < end) {
          const sig = await p.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => {
            const m = document.querySelector('main');
            const anim = document.getAnimations().filter((a) => a.playState === 'running' && (a.effect?.getTiming?.().iterations ?? 1) !== Infinity).length;
            ok((m ? m.querySelectorAll('*').length + ':' + [...m.children].map((c) => { const r = c.getBoundingClientRect(); return Math.round(r.top) + ',' + Math.round(r.height); }).join(';') : '') + ':' + document.documentElement.scrollHeight + (anim ? ':anim' + Math.random() : ''));
          }))));
          if (sig === prev && !busy() && Date.now() - lastNet >= quiet) break;
          prev = sig;
          await p.waitForTimeout(50);
        }
        await p.evaluate(() => document.fonts.ready);      },
      // подменить ответы роутера: fn(запрос) возвращает объект-ответ или undefined (тогда идёт на роутер)
      async mock(fn) {
        await page.route('**/api.php*', async (route) => {
          let body = {};
          try { body = JSON.parse(route.request().postData() || '{}'); } catch { /* не JSON (загрузка файла) */ }
          const r = await fn(body);
          if (r === undefined) return route.continue();
          if (r && r.__status) return route.fulfill({ status: r.__status, contentType: 'application/json', body: JSON.stringify(r.body || {}) });
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(r) });
        });
      },
      // вызов API интерфейса из браузера (с той же сессией)
      // (запросом Playwright: cookie та же, открытая страница не нужна, подмены ответов на него не действуют)
      api: async (cmd, data = {}) => {
        if (shared && !READS.has(cmd)) writes.push(cmd);
        const post = () => page.request.post(baseURL + 'api.php', { data: { cmd, ...data } });
        try { return (await post()).json(); } catch (e) {
          if (!/ECONNRESET|socket hang up/.test(String(e))) throw e;
          await page.waitForTimeout(1000);
          return (await post()).json();
        }
      },
      // own confirm window of the interface (ask()): wait for it, return its text and press the main button
      async yes() {
        const m = page.locator('.modal.ask').last();
        await expect(m).toBeVisible();
        const text = await m.innerText();
        await m.locator('.modal-f .btn').last().click();
        await expect(m).toHaveCount(0);
        return text;
      },
    };
    await use(app);
    expect(writes, 'writes to the device: move this spec to tests/e2e/serial.mjs').toEqual([]);
  },
});
