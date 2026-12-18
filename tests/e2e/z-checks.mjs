// Checks of style Z that layout and contrast audits cannot make. Each runs in the page and returns a list of findings.

// a coloured stripe down the side, capitals, spaced letters; the menu alone keeps its bar
export const signs = () => {
  const out = new Set();
  for (const e of document.querySelectorAll('body *')) {
    const b = e.getBoundingClientRect();
    if (!b.width || !b.height || e.closest('.mnav')) continue;
    const s = getComputedStyle(e);
    const name = `${e.tagName.toLowerCase()}.${String(e.className.baseVal ?? e.className).split(' ').slice(0, 2).join('.')}`;
    if (/inset/.test(s.boxShadow) && /\d+px 0px 0px 0px inset/.test(s.boxShadow)) out.add(`полоса сбоку: ${name}`);
    // a line on one side only, on any side; the underline of a tab is what a tab is, so tabs are left out
    const w = ['Top', 'Right', 'Bottom', 'Left'].map((k) => (s[`border${k}Style`] === 'none' || s[`border${k}Color`] === 'rgba(0, 0, 0, 0)' ? 0 : parseFloat(s[`border${k}Width`])));
    // a hairline between rows is a divider, a thick line on one side is the stripe; a notice's left bar is the
    // designer's plate the owner chose (2026-11-08)
    if (Math.max(...w) >= 2 && Math.min(...w) < Math.max(...w) && b.height > 16 && b.width > 16 && !e.closest('.tabs, .subtabs, nav, .notice, .spin')) out.add(`полоса с одной стороны: ${name}`);
    if ([...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 2)) {
      if (s.textTransform === 'uppercase' && !e.closest('.zk-head')) out.add(`капс: ${name} «${e.textContent.trim().slice(0, 20)}»`);
      if (parseFloat(s.letterSpacing) > 0.5) out.add(`разрядка: ${name} «${e.textContent.trim().slice(0, 20)}»`);
    }
  }
  return [...out];
};

// a button whose content does not leave it room: text or icon closer than 6 px to the edge, or cut
export const tightButtons = () => {
  const out = new Set();
  for (const e of document.querySelectorAll('button.btn, a.btn')) {
    const b = e.getBoundingClientRect();
    if (!b.width || !b.height || e.matches('.icon') || b.width < 44) continue;
    const cs = getComputedStyle(e), clear = (v) => v === 'transparent' || /rgba\(.*,\s*0\)$/.test(v);
    if (clear(cs.backgroundColor) && (clear(cs.borderTopColor) || !parseFloat(cs.borderTopWidth)) && cs.boxShadow === 'none') continue;
    const r = document.createRange();
    r.selectNodeContents(e);
    const c = r.getBoundingClientRect();
    if (!c.width) continue;
    if (c.left - b.left < 6 || b.right - c.right < 6 || e.scrollWidth > e.clientWidth + 1) out.add(`кнопка тесная: «${e.textContent.trim().slice(0, 20)}» ${Math.round(c.left - b.left)}/${Math.round(b.right - c.right)}`);
  }
  return [...out];
};

// nothing in the top bar lies over anything else
export const topBar = () => {
  const out = [];
  const seen = [...document.querySelectorAll('.top-in *')].filter((e) => e.matches('.input, .btn, .lchip, .pill, .brand') && e.getBoundingClientRect().width);
  for (let i = 0; i < seen.length; i++) {
    for (let j = i + 1; j < seen.length; j++) {
      const a = seen[i].getBoundingClientRect(), b = seen[j].getBoundingClientRect();
      if (seen[i].contains(seen[j]) || seen[j].contains(seen[i])) continue;
      if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push(`шапка, наложение: ${seen[i].className} / ${seen[j].className}`);
    }
  }
  const q = document.querySelector('.top-in .quick .input');
  if (q?.offsetParent && q.clientWidth < 115) out.push(`шапка, поле сжато до ${q.clientWidth}`);
  return out;
};

// controls side by side of one height
export const rows = () => {
  const out = new Set();
  for (const p of document.querySelectorAll('main *, #side *, .top-in')) {
    const kids = [...p.children].filter((c) => c.matches('input.input, .btn, .dd-btn') && c.getBoundingClientRect().height);
    if (kids.length < 2) continue;
    const by = new Map();
    for (const c of kids) { const b = c.getBoundingClientRect(); const k = Math.round((b.top + b.bottom) / 2 / 24); (by.get(k) || by.set(k, []).get(k)).push(b); }
    for (const row of by.values()) {
      const hs = [...new Set(row.map((b) => Math.round(b.height)))];
      if (row.length > 1 && Math.max(...hs) - Math.min(...hs) > 2) out.add(`разная высота ${hs.join('/')}: ${p.tagName.toLowerCase()}.${String(p.className).split(' ')[0]}`);
    }
  }
  return [...out];
};

// share bars (visual layer, stage 3): what each column says and how its pieces are laid out
export const shares = () => [...document.querySelectorAll('main .zs-box .zs-d')].map((d) => {
  const bar = d.querySelector('.zs-bar');
  const b = bar.getBoundingClientRect();
  const segs = [...bar.children].map((i) => { const r = i.getBoundingClientRect(); return { n: Number(i.dataset.n), cls: i.className, l: r.left, w: r.width, top: r.top, h: r.height }; });
  const lg = d.querySelector('.zs-lg').getBoundingClientRect();
  return { head: d.querySelector('.zs-h').textContent, legend: [...d.querySelector('.zs-lg').children].map((x) => x.textContent), left: b.left, width: b.width, top: b.top, h: b.height, segs,
    lgOut: [...d.querySelector('.zs-lg').children].some((x) => { const r = x.getBoundingClientRect(); return r.right > lg.right + 0.5 || r.left < lg.left - 0.5; }),
    textLeft: d.querySelector('.zs-h').getBoundingClientRect().left };
});

// every piece whole pixels, at least 4 px, 2 px apart, filling the bar, its width within a pixel of its share
// (plus what the pieces raised to 4 px took from the others)
export const sharesProblems = (list) => {
  const out = [];
  for (const s of list) {
    const tag = s.head;
    if (s.left % 1 || s.width % 1 || s.textLeft % 1 || s.top % 1) out.push(`${tag}: дробная позиция полосы или подписи`);
    if (s.lgOut) out.push(`${tag}: подпись цвета вылезает`);
    let x = s.left;
    const tot = s.segs.reduce((a, g) => a + g.n, 0);
    const room = s.width - 2 * (s.segs.length - 1);
    const raised = s.segs.filter((g) => g.n / tot * room < 4).length;
    for (const g of s.segs) {
      if (g.l % 1 || g.w % 1) out.push(`${tag}: дробный кусок ${g.cls}`);
      if (Math.abs(g.l - x) > 0.01) out.push(`${tag}: зазор перед ${g.cls} ${g.l - x + 2}`);
      if (g.w < 4) out.push(`${tag}: кусок ${g.cls} уже 4 px`);
      if (g.top !== s.top || g.h !== s.h) out.push(`${tag}: кусок ${g.cls} не на всю высоту полосы`);
      const want = g.n / tot * room;
      if (want >= 4 && Math.abs(g.w - want) > 1 + raised * 4) out.push(`${tag}: ${g.cls} ${g.w} px вместо ${want.toFixed(1)}`);
      x = g.l + g.w + 2;
    }
    if (Math.abs(x - 2 - (s.left + s.width)) > 0.01) out.push(`${tag}: куски не доходят до конца полосы`);
  }
  return out;
};

// want: [head, legend items, piece classes] per column; two columns side by side when the page is wide enough
export const checkShares = async (page, expect, want, tag) => {
  await page.waitForFunction(() => [...document.querySelectorAll('main .zs-bar > i')].every((i) => i.style.width));
  const s = await page.evaluate(shares);
  expect(s.map((x) => [x.head, x.legend, x.segs.map((g) => g.cls)]), `полосы долей, ${tag}`).toEqual(want);
  expect(sharesProblems(s), `куски полос, ${tag}`).toEqual([]);
  const box = await page.locator('main .zs-box').evaluate((b) => [b.clientWidth, b.previousElementSibling?.className || '', b.nextElementSibling?.className || '', b.style.gridTemplateColumns]);
  if (s.length === 2) expect(s[0].top === s[1].top, `колонки рядом, ${tag}: ширина ${box[0]}, колонки ${box[3]}, верх ${s[0].top}/${s[1].top}`).toBe(box[0] >= 2 * 320 + 32 + 32);
  return box;
};
