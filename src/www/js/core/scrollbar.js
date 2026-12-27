(() => {
  const SEL = 'html, main, textarea, .scroll, pre.box, .modal-b, .release-notes, .versions, .cfg-extra, .outline, #side, .conn-box, .drawer-in, '
    + '.suggest, .dd-opts, .ac-opts, .st-outline, .st-rep, .ls-ed, .ls-navb, pre.st-log, .diff, .lpanel.full > .stack, .menu-list, .nav.scrollable, .lnav, .rail';
  const NONE = ':root[data-palette="zd"] #side:has(> .zk), .subtabs';
  const LANE = '.scroll, .st-outline, .outline, .dd-opts, .ac-opts, .menu-list, .versions, .drawer-in, pre.logv';
  const PANES = '#side, .rail, .modal-b, .drawer-in, .dd-opts, .ac-opts, .suggest, .menu-list';
  const T = 10, PAD = 2, MIN = 24, HIDE_MS = 1000;
  const root = document.documentElement;
  const list = new Set(), dirty = new Set();
  let queued = false, rescan = true, stale = false, all = true, ptr = null;

  const sched = () => { if (queued) return; queued = true; requestAnimationFrame(run); };
  const touch = (s) => { dirty.add(s); sched(); };
  const shown = (s) => s.on || s.over || s.drag;

  const hostOf = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).position === 'fixed') return p;
    return document.body;
  };

  const bars = () => {
    let top = 0, bottom = innerHeight;
    const t = document.querySelector('.top');
    if (t && t.offsetParent !== null) { const r = t.getBoundingClientRect(); if (r.bottom > 0) top = Math.max(top, r.bottom); }
    const b = document.querySelector('.bottom');
    if (b && b.offsetParent !== null && getComputedStyle(b).display !== 'none') { const r = b.getBoundingClientRect(); if (r.height) bottom = Math.min(bottom, r.top); }
    return { top, bottom };
  };

  const vis = (s) => { const off = !shown(s); s.y?.classList.toggle('sbar-off', off); s.x?.classList.toggle('sbar-off', off); };

  function hide(s) { clearTimeout(s.timer); s.on = false; vis(s); }

  function show(s) {
    clearTimeout(s.timer);
    s.timer = setTimeout(() => { s.on = false; vis(s); }, HIDE_MS);
    if (s.on) return;
    s.on = true;
    touch(s);
  }

  function styles(s) {
    if (s.cs) return s.cs;
    const cs = getComputedStyle(s.el), isRoot = s.el === root;
    s.cs = { y: isRoot || /auto|scroll/.test(cs.overflowY), x: !isRoot && /auto|scroll/.test(cs.overflowX) };
    return s.cs;
  }

  const needs = (s) => {
    const el = s.el, c = styles(s);
    if (!el.isConnected || el.hidden || el.matches(NONE)) return false;
    return c.y && el.scrollHeight > el.clientHeight + 1 || c.x && el.scrollWidth > el.clientWidth + 1;
  };

  function thumb(s, axis) {
    const d = document.createElement('i');
    d.className = 'sbar sbar-' + axis + ' sbar-off';
    d.setAttribute('aria-hidden', 'true');
    d.addEventListener('pointerenter', () => { s.over = d; clearTimeout(s.timer); vis(s); });
    d.addEventListener('pointerleave', () => { if (s.over === d) s.over = false; show(s); });
    d.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      d.setPointerCapture(e.pointerId);
      d.classList.add('drag');
      s.drag = true;
      const el = s.el, y = axis === 'y';
      const p0 = y ? e.clientY : e.clientX, s0 = y ? el.scrollTop : el.scrollLeft;
      const move = (ev) => {
        const g = s[axis + 'g'];
        if (!g || g.free <= 0) return;
        const v = s0 + ((y ? ev.clientY : ev.clientX) - p0) * g.range / g.free;
        if (y) el.scrollTop = v; else el.scrollLeft = v;
      };
      const up = () => {
        d.classList.remove('drag');
        s.drag = false;
        show(s);
        d.removeEventListener('pointermove', move); d.removeEventListener('pointerup', up);
        d.removeEventListener('pointercancel', up); d.removeEventListener('lostpointercapture', up);
      };
      d.addEventListener('pointermove', move);
      d.addEventListener('pointerup', up);
      d.addEventListener('pointercancel', up);
      d.addEventListener('lostpointercapture', up);
    });
    d.addEventListener('wheel', (e) => {
      e.preventDefault();
      const el = s.el, k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? (axis === 'y' ? el.clientHeight : el.clientWidth) : 1;
      let dx = e.deltaX * k, dy = e.deltaY * k;
      if (axis === 'x' && !dx) { dx = dy; dy = 0; }
      (el === root ? window : el).scrollBy(dx, dy);
    }, { passive: false });
    d.addEventListener('click', (e) => e.stopPropagation());
    return d;
  }

  function attach(el) {
    const s = { el, y: null, x: null, yg: null, xg: null, on: false, over: false, drag: false, timer: 0, cs: null, host: null, clips: null };
    el._sbar = s;
    list.add(s);
    ro?.observe(el);
  }

  const drop = (s) => { s.y?.remove(); s.x?.remove(); s.y = s.x = null; s.over = s.drag = s.on = false; clearTimeout(s.timer); };

  function forget(s) { drop(s); clearTimeout(s.timer); list.delete(s); dirty.delete(s); ro?.unobserve(s.el); if (ptr === s) ptr = null; delete s.el._sbar; }

  function paint(s) {
    const el = s.el, isRoot = el === root;
    if (!el.isConnected) { forget(s); return; }
    if (el.hidden || el.matches(NONE)) { drop(s); return; }
    const c = styles(s);
    const sh = el.scrollHeight, ch = el.clientHeight, sw = el.scrollWidth, cw = el.clientWidth;
    const needY = c.y && sh > ch + 1, needX = c.x && sw > cw + 1;
    if (!needY && !needX) { drop(s); return; }
    if (!shown(s)) { s.y?.classList.add('sbar-off'); s.x?.classList.add('sbar-off'); return; }
    const host = isRoot ? document.body : (s.host ??= hostOf(el));
    const fixed = host === document.body;
    if (!isRoot && getComputedStyle(el).visibility === 'hidden') { drop(s); return; }
    let box, clip;
    if (isRoot) {
      const b = bars();
      box = { l: 0, t: b.top, w: el.clientWidth, h: b.bottom - b.top };
      clip = { l: 0, t: b.top, r: el.clientWidth, b: b.bottom };
    } else {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) { drop(s); return; }
      box = { l: r.left + el.clientLeft, t: r.top + el.clientTop, w: cw, h: ch };
      clip = { l: box.l, t: box.t, r: box.l + cw, b: box.t + ch };
      if (!s.clips) {
        s.clips = [];
        for (let p = el.parentElement; p && p !== host && p !== root; p = p.parentElement) {
          const ps = getComputedStyle(p);
          if (ps.overflowX !== 'visible' || ps.overflowY !== 'visible') s.clips.push(p);
        }
      }
      for (const p of s.clips) {
        const q = p.getBoundingClientRect();
        clip = { l: Math.max(clip.l, q.left + p.clientLeft), t: Math.max(clip.t, q.top + p.clientTop), r: Math.min(clip.r, q.left + p.clientLeft + p.clientWidth), b: Math.min(clip.b, q.top + p.clientTop + p.clientHeight) };
      }
      if (fixed) { const b = bars(); clip = { l: Math.max(clip.l, 0), t: Math.max(clip.t, b.top), r: Math.min(clip.r, innerWidth), b: Math.min(clip.b, b.bottom) }; }
    }
    if (clip.r - clip.l < 1 || clip.b - clip.t < 1) { drop(s); return; }
    let ox = 0, oy = 0;
    if (!fixed) { const q = host.getBoundingClientRect(); ox = q.left + host.clientLeft - host.scrollLeft; oy = q.top + host.clientTop - host.scrollTop; }
    const head = el.classList.contains('thd') ? ['--thead-h', '--grp-h'].reduce((a, k) => a + (parseFloat(el.style.getPropertyValue(k)) || 0), 0) : 0;
    const place = (axis) => {
      const y = axis === 'y';
      if (!s[axis]) s[axis] = thumb(s, axis);
      const d = s[axis];
      if (d.parentNode !== host) host.append(d);
      d.classList.toggle('sbar-fixed', fixed);
      const both = needY && needX ? T : 0;
      const start = y ? box.t + head + PAD : box.l + PAD;
      const track = Math.max(MIN, (y ? box.h - head - both : box.w - both) - PAD * 2);
      const view = y ? ch : cw, full = y ? sh : sw, pos = y ? (isRoot ? scrollY : el.scrollTop) : el.scrollLeft;
      const len = Math.max(MIN, Math.round(track * view / full));
      const range = full - view, free = track - len;
      const at = Math.round(start + (range > 0 ? free * Math.min(1, Math.max(0, pos / range)) : 0));
      s[axis + 'g'] = { range, free };
      const L = y ? Math.round(box.l + box.w - T) : at, Tp = y ? at : Math.round(box.t + box.h - T);
      const W = y ? T : len, H = y ? len : T;
      const ci = [Math.max(0, clip.t - Tp), Math.max(0, L + W - clip.r), Math.max(0, Tp + H - clip.b), Math.max(0, clip.l - L)];
      const gone = ci[0] >= H || ci[2] >= H || ci[1] >= W || ci[3] >= W;
      d.classList.toggle('sbar-gone', gone);
      d.style.left = (L - ox) + 'px';
      d.style.top = (Tp - oy) + 'px';
      d.style.width = W + 'px';
      d.style.height = H + 'px';
      d.style.clipPath = gone ? 'inset(50%)' : ci.some((v) => v > 0) ? `inset(${ci.map((v) => v + 'px').join(' ')})` : '';
    };
    const lose = (axis) => { const d = s[axis]; if (!d) return; if (d.classList.contains('drag')) s.drag = false; if (s.over === d) s.over = false; d.remove(); s[axis] = null; s.on = true; show(s); };
    if (needY) place('y'); else lose('y');
    if (needX) place('x'); else lose('x');
    requestAnimationFrame(() => vis(s));
  }

  function run() {
    queued = false;
    if (rescan) {
      rescan = false;
      stale = true;
      for (const el of document.querySelectorAll(SEL)) if (!el._sbar && !el.hidden) attach(el);
      all = true;
    }
    if (stale) { stale = false; for (const s of list) { s.cs = null; s.host = null; s.clips = null; } }
    const full = all, todo = all ? [...list] : [...dirty];
    all = false;
    dirty.clear();
    for (const s of todo) {
      if (!s.el.isConnected) { forget(s); continue; }
      if (!s.el.matches(LANE)) s.lane = false;
      else if (full) {
        const el = s.el, c = styles(s), had = el.classList.contains('sb-lane'), top = el.scrollTop, left = el.scrollLeft;
        if (had && c.y && el.scrollHeight > el.clientHeight * 2) { s.lane = true; if (shown(s)) paint(s); continue; }
        s.lane = false;
        if (had) el.classList.remove('sb-lane');
        s.lane = c.y && (el.scrollHeight > el.clientHeight + 1 || el.classList.contains('sb-keep'));
        if (s.lane) el.classList.add('sb-lane');
        if (had || s.lane) { mo.takeRecords(); if (el.scrollTop !== top) el.scrollTop = top; if (el.scrollLeft !== left) el.scrollLeft = left; }
      }
      if (shown(s)) paint(s);
      else if (s.y || s.x) { if (!needs(s)) drop(s); }
    }
  }

  function areaAt(t) {
    for (let el = t instanceof Element ? t : t?.parentElement; el; el = el.parentElement) {
      const s = el._sbar;
      if (s && needs(s)) return s;
      if (el.matches(PANES)) return null;
    }
    return null;
  }

  document.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch' || e.target?.classList?.contains('sbar')) return;
    const s = areaAt(e.target);
    if (ptr && ptr !== s && !ptr.over && !ptr.drag) hide(ptr);
    ptr = s;
    if (s) show(s);
  }, { passive: true });

  document.addEventListener('scroll', (e) => {
    const el = e.target === document ? root : e.target;
    const s = el._sbar;
    for (const o of list) if (shown(o) && o !== s) dirty.add(o);
    if (s) { if (s.on) touch(s); show(s); }
    else sched();
  }, { capture: true, passive: true });

  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { stale = all = true; sched(); }) : null;
  addEventListener('resize', () => { for (const s of list) s.el.classList.remove('sb-keep'); stale = all = true; sched(); });
  document.addEventListener('sbar-show', () => { for (const s of list) if (needs(s)) show(s); });
  document.addEventListener('input', (e) => { const s = e.target?._sbar; if (s) touch(s); }, true);
  document.addEventListener('transitionend', (e) => { if (!e.target?.classList?.contains('sbar')) { all = true; sched(); } }, true);
  document.addEventListener('animationend', (e) => { if (!e.target?.classList?.contains('sbar')) { all = true; sched(); } }, true);
  const mo = new MutationObserver((recs) => {
    for (const r of recs) if (r.attributeName === 'class' && r.target._sbar?.lane && !r.target.classList.contains('sb-lane')) r.target.classList.add('sb-lane');
    const ext = recs.filter((r) => !(r.target.classList?.contains('sbar') || [...r.addedNodes, ...r.removedNodes].every((n) => n.classList?.contains('sbar')) && r.type === 'childList'));
    if (!ext.length) return;
    if (ext.some((r) => r.attributeName !== 'style')) rescan = true;
    all = true;
    sched();
  });
  mo.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['id', 'class', 'style', 'hidden', 'open', 'data-focus', 'data-mode', 'data-variant', 'data-palette', 'data-layout'] });
  document.fonts?.ready.then(() => { all = true; sched(); });
  sched();
})();
