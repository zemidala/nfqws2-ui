import { spawnSync, execFileSync } from 'node:child_process';
import { existsSync, renameSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n, d) => args.find((a) => a.startsWith(n + '='))?.slice(n.length + 1) ?? d;
const rest = args.filter((a) => !/^--(all|record|fresh|target|base)\b/.test(a));

if (flag('--help')) {
  console.log(`node tests/e2e/run.mjs [--all] [--record [--fresh]] [--target=pc25] [--base=main] [pw.py options]
  no flags   specs touched by the changes against --base, on recorded answers, without the device
  --all      every spec, on recorded answers
  --record   run on the device and record its answers (the device must be up); --fresh drops the old records first
  Always below normal priority. Specs that need the device itself (ssh, writes) run only with --record.`);
  process.exit(0);
}

try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* not allowed: run as is */ }

const target = opt('--target', 'pc25');
const record = flag('--record');
const data = path.join(ROOT, 'local/e2e-data', target);
if (record && flag('--fresh') && existsSync(data)) renameSync(data, `${data}-old-${Date.now()}`);

let specs = [];
if (!flag('--all')) {
  const out = execFileSync(process.execPath, [path.join(ROOT, 'tests/e2e/pick.mjs'), opt('--base', 'main'), '--why'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
  if (!out) { console.log('nothing to run: no changes under src/www or tests/e2e'); process.exit(0); }
  if (out !== 'specs') specs = out.split(/\s+/);
}

const env = { ...process.env };
delete env.PW_RECORD;
delete env.PW_REPLAY;
env[record ? 'PW_RECORD' : 'PW_REPLAY'] = '1';
const r = spawnSync('python', ['C:/ClaudeKit/tools/pw.py', 'tests/e2e', `--project=${target}`, ...specs, ...rest], { cwd: ROOT, env, stdio: 'inherit' });
process.exit(r.status ?? 1);
