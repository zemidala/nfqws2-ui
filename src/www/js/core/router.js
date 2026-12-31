'use strict';
// Interface: routing: which page to draw for the address.
// A plain script, loaded by index.html in a fixed order (see the list there); its names are shared by all.

// ============ маршрутизация ============

let routeSeq = 0;
const keepsEdits = () => S.dirty && S.builtHash === location.hash && !!document.getElementById('main')?.hasChildNodes();
async function keepPage(refresh) {
  if (refresh || stateStale()) await loadState().catch(() => {});
  updateChrome();
  placeSide();
}
async function route(refresh = false) {
  if (!S.auth) return;
  if (keepsEdits()) return keepPage(refresh);
  const seq = ++routeSeq;
  S.dirty = false;
  S.lostPage = false;
  let r = parseRoute();
  if (!r.tab && overviewCol()) {
    // обзор уже виден в колонке слева — открываем первую вкладку
    const q = r.q.get('q');
    history.replaceState(null, '', PAGES.pick[0]);
    if (q) S.check.run(q);
    r = parseRoute();
  }
  openDrawer(false);
  updateChrome();
  // a full-screen config editor or list sits in <body>: it goes away with the page; leaving the page ends full screen
  const dropFull = () => {
    document.querySelectorAll('body > .cfg, body > .lpanel').forEach((e) => e.remove());
    document.documentElement.classList.remove('cfg-fs');
  };
  if (S.builtHash !== location.hash || !S.state || stateStale()) dropFull();
  if (r.tab !== 'settings' || r.arg !== 'raw') S.cfgFull = false;
  if (r.tab !== 'sites' || r.arg !== S.listFull) S.listFull = null;
  let main = document.getElementById('main');
  // Every page is built into a new, empty #main: a page left before its data came holds the old, detached element,
  // so what it draws late lands nowhere instead of under the next page
  const freshMain = () => {
    const m = main.cloneNode(false);
    m.inert = false;
    main.replaceWith(m);
    main = m;
    return m;
  };
  if (!S.state || refresh || stateStale()) {
    if (!S.state || stateStale()) main.replaceChildren(skel(2, 5));
    const had = S.stateAt;
    let lost = null;
    try { await loadState(); } catch (e) { if (S.stateAt === had) lost = e; }
    if (seq !== routeSeq) return;
    if (keepsEdits()) return keepPage(false);
    if (lost || stateStale()) {
      S.lostPage = true;
      dropFull();
      if (lost) main.replaceChildren(notice('bad', 'Не удалось получить состояние', lost.message));
      return;
    }
  }
  if (seq !== routeSeq) return;
  if (r.tab !== 'settings' || r.arg !== 'raw') setFocus(false);
  // a view in quotes lives in a page file (js/pages): loaded before the switch, so the transition does not wait on it
  const views = { '': viewOverview, sites: 'viewSites', tests: 'viewTests', settings: 'viewSettings', log: 'viewLog', site: 'viewSite', diag: 'viewDiag', asn: 'viewAsn', devices: 'viewDevices' };
  let view = views[r.tab] || viewOverview;
  if (typeof view === 'string') {
    try { view = await pageView(view); } catch (e) {
      if (await reloadIfStale().catch(() => false)) return;
      if (seq !== routeSeq) return;
      if (keepsEdits()) return keepPage(false);
      dropFull();
      main.replaceChildren(notice('bad', 'Страница не загрузилась', e.message));
      return;
    }
    if (seq !== routeSeq) return;
    if (keepsEdits()) return keepPage(false);
  }
  const take = () => {
    if (seq !== routeSeq) return false;
    if (keepsEdits()) { keepPage(false); return false; }
    dropFull();
    S.dirty = false;
    S.builtHash = location.hash;
    return true;
  };
  // новое на этой странице: метки внутри видны весь этот заход, после отрисовки страница считается открытой
  S.newHere = new Set(pageFeatures(pageOf(r)));
  const page = pageOf(r);
  const other = S.shownPageId !== page;
  // the same page again (a save, a refresh): long tables scroll inside their own box — keep where each one was
  const boxTops = other ? [] : [...main.querySelectorAll('.scroll')].map((b) => b.scrollTop);
  // only a new address starts from the top: a redraw of this one (a saved form, another theme) stays where it was
  const same = S.shownHash === location.hash;
  const pageTop = !same ? 0 : S.keepTop?.hash === location.hash ? S.keepTop.top : window.scrollY;
  S.keepTop = same ? { hash: location.hash, top: pageTop } : null;
  // While the next page loads, the browser keeps a still picture of what was on screen (View Transitions) and the
  // new page is built under it — no empty frame, no skeleton, nothing jumps, and no second copy in the page (a cloned
  // copy made every search of the page find things twice for a moment). Then: another page fades in over the old one
  // (Оформление → «Анимации»); the same page with other data (profile → profile, a refresh) just replaces it.
  // A skeleton only when there is nothing on screen yet or the browser cannot do view transitions.
  const lookSwap = () => { if (!S.lookNext) return false; setLook(S.lookNext); S.lookNext = null; updateChrome(); return true; };
  const build = async () => {
    const swapped = lookSwap();
    if (!take()) return;
    const target = railTarget(freshMain(), page);
    target.replaceChildren(subTabs(page));
    placeSide();
    updatedNote();
    try {
      await view(target, r);
      if (swapped && document.fonts) { void document.body.offsetHeight; await Promise.race([document.fonts.ready, new Promise((res) => setTimeout(res, 1500))]); }
    } catch (e) {
      console.error(e);
      target.replaceChildren(notice('bad', 'Ошибка', e.message));
    }
  };
  const fade = other && !getLook().noanim && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (document.startViewTransition && main.firstElementChild && !main.querySelector(':scope > .skel, :scope .mcol > .skel')) {
    S.vt?.skipTransition();   // a click before the last page finished
    document.documentElement.classList.toggle('vt-cut', !fade);
    S.vt = document.startViewTransition(build);
    // a newer switch skips this one: its promises reject with «Transition was skipped» — expected, not an error
    S.vt.ready.catch(() => {});
    S.vt.finished.catch(() => {});
    await S.vt.updateCallbackDone.catch(() => {});
  } else {
    lookSwap();
    if (!take()) return;
    const target = railTarget(freshMain(), page);
    const wait = skel(2, 5);
    target.replaceChildren(subTabs(page), wait);
    placeSide();
    updatedNote();
    try {
      await view(target, r);
      wait.remove();
    } catch (e) {
      console.error(e);
      target.replaceChildren(notice('bad', 'Ошибка', e.message));
    }
    if (seq === routeSeq && fade) {
      target.classList.remove('pg-in');
      void target.offsetWidth;
      target.classList.add('pg-in');
    }
  }
  if (seq === routeSeq) { seenPage(page); S.shownPageId = page; S.shownHash = location.hash; }
  if (seq === routeSeq && boxTops.some(Boolean)) main.querySelectorAll('.scroll').forEach((b, i) => { if (boxTops[i]) b.scrollTop = boxTops[i]; });
  if (!r.q.get('var') && !r.q.get('hl')) window.scrollTo(0, pageTop);
  if (seq === routeSeq) S.keepTop = null;
}

// unsaved edits: the address goes back at once, and on «Уйти» the page moves on (hashchange again, now clean)
window.addEventListener('hashchange', async () => {
  if (S.dirty) {
    const to = location.hash;
    history.replaceState(null, '', S.dirtyHash);
    if (to === S.dirtyHash || !await ask('Уйти без сохранения?\n\nНа странице есть несохранённые изменения.', 'Уйти', 'danger')) return;
    S.dirty = false;
    location.hash = to;
    return;
  }
  route();
});
window.addEventListener('beforeunload', (e) => { if (S.dirty) { e.preventDefault(); e.returnValue = ''; } });
wideMq.addEventListener('change', () => route());
const setDirty = (v) => { S.dirty = v; S.dirtyHash = location.hash; };
const dirtyNote = () => (S.dirty ? '\n\nНесохранённые правки на этой странице пропадут.' : '');
const dirtyStop = () => { if (S.dirty) toast('Сначала сохраните или отмените свои правки', { err: true }); return S.dirty; };
const dirtyLeft = () => (S.dirty ? ' Правки, сделанные во время сохранения, ещё не сохранены.' : '');
const savingNote = () => toast('Прошлое сохранение ещё не закончилось. Подождите немного', { err: true });
const once = (lock, fn) => async (...a) => {
  if (lock.on) { savingNote(); return; }
  lock.on = true;
  try { return await fn(...a); } finally { lock.on = false; }
};
const pageNow = () => document.getElementById('main');
const dropEdits = (at) => { if (pageNow() === at) setDirty(false); };
async function saveAndLeave(save) {
  const at = pageNow(), here = location.hash;
  if (at.inert) { savingNote(); return false; }
  at.inert = true;
  let ok;
  try { ok = await save(); } finally { at.inert = false; }
  if (!ok) return false;
  if (pageNow() === at) { setDirty(false); return true; }
  return location.hash === here && !S.dirty;
}
function filesReplaced(at) {
  dropEdits(at);
  return route(true);
}
async function refreshPage() {
  if (S.dirty && !await ask('Обновить без сохранения?' + dirtyNote(), 'Обновить', 'danger')) return;
  setDirty(false);
  route(true);
}

// Page files come on demand: a view → its files (PAGE_NEEDS, made by scripts/pagemap.php). Each file loads once,
// with the build number of the page so the browser never mixes builds. A failed load is tried again next time
const pageLoads = {};
const pageErrs = {};
window.addEventListener('error', (e) => {
  const m = /js\/pages\/([\w-]+)\.js/.exec(e.filename || '');
  if (m) pageErrs[m[1]] = `${e.message}, строка ${e.lineno}`;
});
function loadPageFile(name) {
  return pageLoads[name] ??= new Promise((ok, bad) => {
    const s = document.createElement('script');
    s.src = `js/pages/${name}.js?v=${encodeURIComponent(BUILD)}`;
    s.async = false;   // several files run in the order asked, while they download together
    delete pageErrs[name];
    s.onload = () => {
      if (!pageErrs[name]) { ok(); return; }
      bad(new Error(`Файл js/pages/${name}.js загрузился, но браузер не смог его выполнить (${pageErrs[name]}). Обычно файл повреждён при установке — проверьте свободное место на роутере (df -h) и переустановите интерфейс.`));
    };
    s.onerror = () => { delete pageLoads[name]; s.remove(); bad(new Error(`Файл js/pages/${name}.js не загрузился — проверьте связь с роутером и обновите страницу.`)); };
    document.head.append(s);
  });
}
async function pageView(name) {
  await Promise.all((PAGE_NEEDS[name] || []).map(loadPageFile));
  if (typeof window[name] !== 'function') throw new Error(`Нет функции ${name}: файлы ${(PAGE_NEEDS[name] || []).map((f) => `js/pages/${f}.js`).join(', ') || '(не указаны)'} загрузились, но её не объявили. Обновите страницу; если не помогло — проверьте свободное место на роутере (df -h) и переустановите интерфейс.`);
  return window[name];
}

const pickHref = (host) => layout() === 'site' ? `#/site/${encodeURIComponent(host)}/pick` : '#/tests?host=' + encodeURIComponent(host);
const pickProtoHref = (host, proto) => { const u = pickHref(host); return u + (u.includes('?') ? '&' : '?') + 'proto=' + proto; };
const pickHttpHref = (host) => pickProtoHref(host, 'http');

const diagHref = (host) => layout() === 'site' ? `#/site/${encodeURIComponent(host)}/diag` : '#/diag?host=' + encodeURIComponent(host);

const askHttpHref = (href, on) => on ? href + (href.includes('?') ? '&' : '?') + 'http=1' : href;

const pickHistHref = (host) => layout() === 'site' ? `#/site/${encodeURIComponent(host)}/hist` : PAGES.phist[0] + '?host=' + encodeURIComponent(host);
