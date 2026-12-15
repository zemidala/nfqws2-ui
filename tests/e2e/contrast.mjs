import { contrastReport as baseReport } from 'pw-lib/contrast.mjs';

export async function contrastReport(page, opts = {}) {
  const keenetic = await page.evaluate(() => document.documentElement.dataset.colors === 'keenetic');
  return baseReport(page, keenetic ? { ...opts, soft: Math.max(opts.soft || 0, 15) } : opts);
}
