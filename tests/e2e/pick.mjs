import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SPECS = path.join(ROOT, 'tests/e2e/specs');
const COVER = path.join(ROOT, 'local/e2e-data/cover');
const base = process.argv.slice(2).find((a) => !a.startsWith('--')) || 'main';
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).split('\n').map((s) => s.trim()).filter(Boolean);

const given = process.argv.find((a) => a.startsWith('--files='));
const changed = given ? given.slice(8).split(',') : [...new Set([
  ...git('diff', '--name-only', `${base}...HEAD`),
  ...git('diff', '--name-only', 'HEAD'),
  ...git('ls-files', '--others', '--exclude-standard'),
])];

const all = readdirSync(SPECS).filter((f) => f.endsWith('.spec.mjs'));
const cover = new Map(all.map((f) => [f, null]));
if (existsSync(COVER)) for (const f of readdirSync(COVER).filter((x) => x.endsWith('.jsonl'))) {
  for (const line of readFileSync(path.join(COVER, f), 'utf8').split('\n')) {
    if (!line) continue;
    const r = JSON.parse(line);
    if (!cover.has(r.spec)) continue;
    const c = cover.get(r.spec) || { pages: new Set(), cmds: new Set() };
    r.pages.forEach((p) => c.pages.add(p));
    r.cmds.forEach((p) => c.cmds.add(p));
    cover.set(r.spec, c);
  }
}

const libMap = (() => {
  const src = readFileSync(path.join(ROOT, 'src/www/lib/map.php'), 'utf8');
  const base = [...(src.match(/'base' => array \(([\s\S]*?)\)/)?.[1] || '').matchAll(/=> '([\w-]+)'/g)].map((m) => m[1]);
  const cmd = new Map();
  for (const m of src.slice(src.indexOf("'cmd' =>")).matchAll(/'([\w-]+)' => array \(([^()]*)\)/g)) cmd.set(m[1], [...m[2].matchAll(/=> '([\w-]+)'/g)].map((x) => x[1]));
  return { base, cmd };
})();

const EARLY = new Set(['session', 'login', 'logout']);
const pick = new Set();
const why = [];
let everything = '';
const bySpec = (test, reason) => { for (const [f, c] of cover) if (!c || test(c)) { pick.add(f); } why.push(reason); };

for (const f of changed) {
  let m;
  if ((m = f.match(/^tests\/e2e\/specs\/(.+\.spec\.mjs)$/))) { if (cover.has(m[1])) pick.add(m[1]); why.push(f); }
  else if (/^tests\/e2e\/[^/]+\.mjs$/.test(f)) everything ||= f;
  else if ((m = f.match(/^src\/www\/(?:js|css)\/pages\/([\w-]+)\.(?:js|css)$/))) bySpec((c) => c.pages.has(m[1]), f);
  else if ((m = f.match(/^src\/www\/lib\/([\w-]+)\.php$/))) {
    const lib = m[1];
    if (lib === 'map' || libMap.base.includes(lib)) everything ||= f;
    else bySpec((c) => [...c.cmds].some((x) => !EARLY.has(x) && (!libMap.cmd.has(x) || libMap.cmd.get(x).includes(lib))), f);
  }
  else if (/^src\/www\//.test(f)) everything ||= f;
}

if (process.argv.includes('--why')) console.error(everything ? `all specs: ${everything}` : `${pick.size} of ${all.length} specs: ${why.join(', ') || 'nothing changed under src/www or tests/e2e'}`);
if (everything) console.log('specs');
else console.log([...pick].sort().map((f) => 'specs/' + f).join(' '));
