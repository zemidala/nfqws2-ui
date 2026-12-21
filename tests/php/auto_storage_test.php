<?php
// Two sites taking turns in the log used to make each cron pass look like a new outage.
define('API_FILE', __FILE__);
define('UI_CONF_DIR', sys_get_temp_dir() . '/nfqws-ui-auto-' . bin2hex(random_bytes(6)));
define('UI_SETTINGS', UI_CONF_DIR . '/settings.json');
define('CACHE_DIR', UI_CONF_DIR . '/cache');
require __DIR__ . '/../../src/www/lib/snapshots.php';
require __DIR__ . '/../../src/www/lib/monitor.php';
require __DIR__ . '/../../src/www/lib/auto.php';

function pendingGet() { return null; }
function interceptInfo(): array { return []; }
function findPid() { return null; }

mkdir(CACHE_DIR, 0700, true);
try {
  $s = uiSettings();
  $s['auto']['enabled'] = true;
  $s['monitor']['sites'] = ['a.test', 'b.test', 'c.test'];
  saveUiSettings($s);
  $down = [[1, 1], [2, 0], [3, 0]];
  $sites = ['a.test' => $down, 'b.test' => $down, 'c.test' => [[1, 1]]];
  $file = monitorFile(false);
  file_put_contents($file, json_encode(['sites' => $sites]));
  autoTick();
  touch(AUTO_FILE, 1000000000);
  autoTick();
  clearstatcache();
  if (count(autoData()['log']) !== 2 || filemtime(AUTO_FILE) !== 1000000000) {
    throw new RuntimeException('Record the mass failure once for each site');
  }
  $sites['b.test'] = [[4, 1]];
  file_put_contents($file, json_encode(['sites' => $sites]));
  autoTick();
  $d = autoData();
  if (count($d['log']) !== 3) {
    throw new RuntimeException('Report a change of reason');
  }
  $d['queue'] = ['b.test'];
  autoSave($d);
  autoTick();
  if (autoData()['queue']) {
    throw new RuntimeException('Recovery alone must remove the site from the saved queue');
  }
} finally {
  @unlink(monitorFile(false));
  @unlink(AUTO_FILE);
  @unlink(UI_SETTINGS);
  rmdir(CACHE_DIR);
  rmdir(UI_CONF_DIR);
}
echo "ok: automatic checks save actual changes only\n";
