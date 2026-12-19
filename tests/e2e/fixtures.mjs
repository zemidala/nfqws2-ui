// Общее для сценариев: временная сессия на роутере (по ssh), страница с cookie и выбранным оформлением,
// сбор ошибок JS. Сессия создаётся на время прогона и удаляется — пароль не нужен и нигде не хранится.
import { test as base, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { randomBytes, createHash } from 'node:crypto';
import { readFileSync, readdirSync, existsSync, mkdirSync, appendFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { TARGETS } from './playwright.config.mjs';

export { expect };

// Команда на роутере; вывод без предупреждений ssh
export function ssh(target, cmd) {
  if (REPLAY) base.info().skip(true, 'needs the device itself (ssh): not run on recorded answers');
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
const RECORD = !!process.env.PW_RECORD;
export const REPLAY = !!process.env.PW_REPLAY && !RECORD;
let clockShift = 0;
export const clockNow = () => Date.now() - clockShift;
const LOCAL = !process.env.PW_STATIC || REPLAY;
const DATA = fileURLToPath(new URL('../../local/e2e-data/', import.meta.url));
const sortKeys = (v) => (Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v);
const keyOf = (method, url, body) => {
  const u = new URL(url);
  let b = body || '';
  try { b = JSON.stringify(sortKeys(JSON.parse(b))); } catch { /* not JSON */ }
  return `${method} ${u.pathname.split('/').pop()}${u.search} ${b}`;
};
const records = new Map();
const recordsOf = (target) => {
  if (!records.has(target)) {
    const dir = DATA + target + '/', map = new Map();
    let at = 0;
    if (existsSync(dir)) {
      for (const f of readdirSync(dir).filter((x) => x.endsWith('.jsonl')).sort()) {
        for (const line of readFileSync(dir + f, 'utf8').split('\n')) {
          if (!line) continue;
          const r = JSON.parse(line);
          if (!map.has(r.k)) map.set(r.k, r);
          if (!at || r.at < at) at = r.at;
        }
      }
    }
    if (!map.size) throw new Error(`no recorded answers for ${target} in local/e2e-data/${target}: record them first (PW_RECORD=1 pw.py tests/e2e --project=${target})`);
    const state = [...map.values()].find((r) => r.k.endsWith(' {"cmd":"state"}'));
    const newest = Math.max(...['api.php', ...readdirSync(SRC + 'lib').map((f) => 'lib/' + f)].map((f) => statSync(SRC + f).mtimeMs));
    records.set(target, { map, at: state ? state.at : at, stale: newest > at });
  }
  return records.get(target);
};
const recordFile = (target) => { mkdirSync(DATA + target, { recursive: true }); return `${DATA}${target}/rec-${process.pid}.jsonl`; };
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
    if (REPLAY) {
      if (recordsOf(target).stale) console.warn(`recorded answers of ${target} are older than api.php or lib/*.php: record them again (PW_RECORD=1)`);
    } else if (LOCAL) {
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
    if (REPLAY) { await use(sid); return; }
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
  app: async ({ page, context, sid, baseURL, errors, sameServer, target }, use, testInfo) => {
    await context.addCookies([{ name: 'PHPSESSID', value: sid, url: baseURL }]);
    const missing = [];
    const rec = REPLAY ? recordsOf(target) : null;
    const file = RECORD ? recordFile(target) : null;
    const cmdOfBody = (b) => { try { return JSON.parse(b || '{}').cmd || ''; } catch { return ''; } };
    const keep = (k, status, type, body) => appendFileSync(file, JSON.stringify({ k, s: status, t: type, b: Buffer.from(body).toString('base64'), at: Date.now() }) + '\n');
    const answer = (k) => {
      let hit = rec.map.get(k);
      const typed = !hit && k.match(/^POST api\.php \{"cmd":"(lint|lint_raw)",/);
      if (typed) {
        let best = 0;
        for (const [rk, r] of rec.map) {
          if (!rk.startsWith(typed[0])) continue;
          let i = typed[0].length;
          while (i < rk.length && rk[i] === k[i]) i++;
          if (i > best) { best = i; hit = r; }
        }
      }
      if (!hit && k.startsWith('POST api.php {"cmd":"seen_mark",')) return { s: 200, t: 'application/json', b: Buffer.from('{"ok":true}').toString('base64') };
      if (!hit) missing.push(k.slice(0, 200));
      return hit || { s: 200, t: 'application/json', b: Buffer.from(JSON.stringify({ error: 'e2e: no recorded answer' })).toString('base64') };
    };
    if (REPLAY) { clockShift = Date.now() - rec.at; await page.clock.setSystemTime(rec.at); }
    if (RECORD || REPLAY) {
      await context.route((u) => u.pathname.endsWith('/api.php'), async (r) => {
        const q = r.request();
        const k = keyOf(q.method(), q.url(), q.postData());
        if (REPLAY) { const a = answer(k); return r.fulfill({ status: a.s, contentType: a.t, body: Buffer.from(a.b, 'base64') }).catch(() => {}); }
        let res, body;
        try { res = await r.fetch(); body = await res.body(); } catch { return r.abort().catch(() => {}); }
        const c = cmdOfBody(q.postData());
        if (!c || READS.has(c)) keep(k, res.status(), res.headers()['content-type'] || 'application/json', body);
        return r.fulfill({ response: res, body }).catch(() => {});
      });
    }
    if (sameServer) {
      const root = new URL(baseURL);
      await context.route((u) => u.origin === root.origin && !u.pathname.endsWith('/api.php'), (r) => {
        let rel = decodeURIComponent(new URL(r.request().url()).pathname.slice(root.pathname.length));
        if (!rel || rel.endsWith('/')) rel += 'index.html';
        const body = rel.includes('..') ? null : fileOf(rel);
        if (!body) return REPLAY ? r.fulfill({ status: 404, body: '' }) : r.continue();
        return r.fulfill({ status: 200, body, headers: { 'content-type': TYPES[rel.split('.').pop()] || 'application/octet-stream', 'cache-control': 'no-cache' } });
      });
    }
    if (RECORD || REPLAY) {
      const fake = (a, url) => {
        const buf = Buffer.from(a.b, 'base64');
        return { recorded: true, status: () => a.s, ok: () => a.s < 400, url: () => url, headers: () => ({ 'content-type': a.t }), headersArray: () => [{ name: 'content-type', value: a.t }], body: async () => buf, text: async () => buf.toString('utf8'), json: async () => JSON.parse(buf.toString('utf8')), dispose: async () => {} };
      };
      const wrap = (route) => new Proxy(route, {
        get(t, p) {
          if (p === 'fetch') return async (o) => {
            const q = t.request();
            if (o || !new URL(q.url()).pathname.endsWith('/api.php')) return t.fetch(o);
            const k = keyOf(q.method(), q.url(), q.postData());
            if (REPLAY) return fake(answer(k), q.url());
            const res = await t.fetch();
            const body = await res.body();
            const c = cmdOfBody(q.postData());
            if (!c || READS.has(c)) keep(k, res.status(), res.headers()['content-type'] || 'application/json', body);
            return res;
          };
          if (p === 'fulfill') return async (o = {}) => {
            if (!o.response?.recorded) return t.fulfill(o);
            const { response: r, ...rest } = o;
            return t.fulfill({ status: r.status(), contentType: r.headers()['content-type'], ...(rest.body === undefined && rest.json === undefined ? { body: await r.body() } : {}), ...rest });
          };
          const v = t[p];
          return typeof v === 'function' ? v.bind(t) : v;
        },
      });
      const orig = page.route.bind(page);
      page.route = (url, h, opts) => orig(url, (route, req) => h(wrap(route), req), opts);
    }
    const shared = !testInfo.project.name.endsWith('-one');
    const writes = [];
    const cmdOf = (q) => { try { return JSON.parse(q.postData() || '{}').cmd || ''; } catch { return ''; } };
    const touched = { pages: new Set(), cmds: new Set() };
    context.on('request', (q) => {
      const p = new URL(q.url()).pathname;
      const m = p.match(/\/js\/pages\/([\w-]+)\.js$/);
      if (m) touched.pages.add(m[1]);
      else if (p.endsWith('/api.php')) touched.cmds.add(cmdOf(q) || new URL(q.url()).searchParams.get('cmd') || new URL(q.url()).searchParams.get('download') || 'get');
    });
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
          if (r === undefined) return route.fallback();
          if (r && r.__status) return route.fulfill({ status: r.__status, contentType: 'application/json', body: JSON.stringify(r.body || {}) });
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(r) });
        });
      },
      // вызов API интерфейса из браузера (с той же сессией)
      // (запросом Playwright: cookie та же, открытая страница не нужна, подмены ответов на него не действуют)
      api: async (cmd, data = {}) => {
        if (shared && !READS.has(cmd)) writes.push(cmd);
        const k = keyOf('POST', baseURL + 'api.php', JSON.stringify({ cmd, ...data }));
        if (REPLAY) return JSON.parse(Buffer.from(answer(k).b, 'base64').toString('utf8'));
        const post = async () => {
          const res = await page.request.post(baseURL + 'api.php', { data: { cmd, ...data } });
          if (RECORD && READS.has(cmd)) keep(k, res.status(), res.headers()['content-type'] || 'application/json', await res.body());
          return res;
        };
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
    if (RECORD && !page.isClosed()) {
      await page.waitForTimeout(1000).catch(() => {});
      for (const t0 = Date.now(); inflight.size && Date.now() - t0 < 15_000;) await new Promise((r) => setTimeout(r, 100));
    }
    mkdirSync(DATA + 'cover', { recursive: true });
    appendFileSync(`${DATA}cover/${process.pid}.jsonl`, JSON.stringify({ spec: path.basename(testInfo.file), pages: [...touched.pages], cmds: [...touched.cmds] }) + '\n');
    expect([...new Set(missing)], 'no recorded answer for these requests: record again (PW_RECORD=1)').toEqual([]);
    expect(writes,'writes to the device: move this spec to tests/e2e/serial.mjs').toEqual([]);
  },
});
