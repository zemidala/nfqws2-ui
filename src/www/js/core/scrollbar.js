(() => {
  const SEL = 'html, main, textarea, .scroll, pre.box, .modal-b, .release-notes, .versions, .cfg-extra, .outline, #side, .conn-box, .drawer-in, '
    + '.suggest, .dd-opts, .ac-opts, .st-outline, .st-rep, .ls-ed, .ls-navb, pre.st-log, .diff, .lpanel.full > .stack, .menu-list, .nav.scrollable, .lnav, .rail';
  const NONE = ':root[data-palette="zd"] #side:has(> .zk), .subtabs';
  const HOVER = '#side, .rail';
  const T = 10, PAD = 2, MIN = 24;
  const list = new Set();
  let queued = false, rescan = true;

  const sched = () => { if (queued) return; queued = true; requestAnimationFrame(run); };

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

  function thumb(s, axis) {
    const d = document.createElement('i');
    d.className = 'sbar sbar-' + axis;
    d.setAttribute('aria-hidden', 'true');
    d.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      d.setPointerCapture(e.pointerId);
      d.classList.add('drag');
      const el = s.el, y = axis === 'y';
      const p0 = y ? e.clientY : e.clientX, s0 = y ? el.scrollTop : el.scrollLeft;
      const move = (ev) => {
        const g = s[axis + 'g'];
        if (!g || g.free <= 0) return;
        const v = s0 + ((y ? ev.clientY : ev.clientX) - p0) * g.range / g.free;
        if (y) el.scrollTop = v; else el.scrollLeft = v;
      };
      const up = () => { d.classList.remove('drag'); d.removeEventListener('pointermove', move); d.removeEventListener('pointerup', up); d.removeEventListener('pointercancel', up); };
      d.addEventListener('pointermove', move);
      d.addEventListener('pointerup', up);
      d.addEventListener('pointercancel', up);
    });
    d.addEventListener('wheel', (e) => { e.preventDefault(); s.el.scrollBy(e.deltaX, e.deltaY); }, { passive: false });
    d.addEventListener('click', (e) => e.stopPropagation());
    return d;
  }

  function attach(el) {
    const s = { el, y: null, x: null, yg: null, xg: null, hov: false };
    if (el.matches(HOVER)) {
      s.hoverOnly = true;
      el.addEventListener('pointerenter', () => { s.hov = true; paint(s); });
      el.addEventListener('pointerleave', () => { s.hov = false; paint(s); });
    }
    if (el !== document.documentElement) el.addEventListener('scroll', () => paint(s), { passive: true });
    el._sbar = s;
    list.add(s);
  }

  const drop = (s) => { s.y?.remove(); s.x?.remove(); s.y = s.x = null; };

  function paint(s) {
    const el = s.el, root = el === document.documentElement;
    if (!el.isConnected) { drop(s); list.delete(s); delete el._sbar; return; }
    if (el.hidden || el.matches(NONE)) { drop(s); return; }
    const cs = getComputedStyle(el);
    const canY = root || /auto|scroll/.test(cs.overflowY), canX = !root && /auto|scroll/.test(cs.overflowX);
    const sh = el.scrollHeight, ch = el.clientHeight, sw = el.scrollWidth, cw = el.clientWidth;
    const needY = canY && sh > ch + 1, needX = canX && sw > cw + 1;
    if (!needY && !needX || cs.visibility === 'hidden') { drop(s); return; }
    const host = root ? document.body : hostOf(el);
    const fixed = host === document.body;
    let box, clip;
    if (root) {
      const b = bars();
      box = { l: 0, t: b.top, w: el.clientWidth, h: b.bottom - b.top };
      clip = { l: 0, t: b.top, r: el.clientWidth, b: b.bottom };
    } else {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) { drop(s); return; }
      box = { l: r.left + el.clientLeft, t: r.top + el.clientTop, w: cw, h: ch };
      clip = { l: box.l, t: box.t, r: box.l + cw, b: box.t + ch };
      for (let p = el.parentElement; p && p !== host && p !== document.documentElement; p = p.parentElement) {
        const ps = getComputedStyle(p);
        if (ps.overflowX === 'visible' && ps.overflowY === 'visible') continue;
        const q = p.getBoundingClientRect();
        clip = { l: Math.max(clip.l, q.left + p.clientLeft), t: Math.max(clip.t, q.top + p.clientTop), r: Math.min(clip.r, q.left + p.clientLeft + p.clientWidth), b: Math.min(clip.b, q.top + p.clientTop + p.clientHeight) };
      }
      if (fixed) { const b = bars(); clip = { l: Math.max(clip.l, 0), t: Math.max(clip.t, b.top), r: Math.min(clip.r, innerWidth), b: Math.min(clip.b, b.bottom) }; }
    }
    if (clip.r - clip.l < 1 || clip.b - clip.t < 1) { drop(s); return; }
    let ox = 0, oy = 0;
    if (!fixed) { const q = host.getBoundingClientRect(); ox = q.left + host.clientLeft - host.scrollLeft; oy = q.top + host.clientTop - host.scrollTop; }
    const head = el.classList.contains('thd') ? parseFloat(el.style.getPropertyValue('--thead-h')) || 0 : 0;
    const show = !s.hoverOnly || s.hov || s.y?.classList.contains('drag');
    const place = (axis) => {
      const y = axis === 'y';
      if (!s[axis]) { s[axis] = thumb(s, axis); }
      const d = s[axis];
      if (d.parentNode !== host) host.append(d);
      d.classList.toggle('sbar-fixed', fixed);
      d.classList.toggle('sbar-off', !show);
      const both = needY && needX ? T : 0;
      const start = y ? box.t + head + PAD : box.l + PAD;
      const track = (y ? box.h - head - both : box.w - both) - PAD * 2;
      const view = y ? ch : cw, full = y ? sh : sw, pos = y ? (root ? scrollY : el.scrollTop) : el.scrollLeft;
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
    if (needY) place('y'); else { s.y?.remove(); s.y = null; }
    if (needX) place('x'); else { s.x?.remove(); s.x = null; }
  }

  function run() {
    queued = false;
    if (rescan) { rescan = false; for (const el of document.querySelectorAll(SEL)) if (!el._sbar && !el.hidden) attach(el); }
    for (const s of [...list]) paint(s);
  }

  document.addEventListener('scroll', sched, { capture: true, passive: true });
  addEventListener('resize', sched);
  document.addEventListener('input', sched, true);
  document.addEventListener('transitionend', sched, true);
  new MutationObserver((recs) => {
    const ext = recs.filter((r) => !(r.target.classList?.contains('sbar') || [...r.addedNodes, ...r.removedNodes].every((n) => n.classList?.contains('sbar')) && r.type === 'childList'));
    if (!ext.length) return;
    if (ext.some((r) => r.attributeName !== 'style')) rescan = true;
    sched();
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['id', 'class', 'style', 'hidden', 'open', 'data-mode', 'data-variant', 'data-palette', 'data-layout'] });
  document.fonts?.ready.then(sched);
  setInterval(sched, 1000);
  sched();
})();
