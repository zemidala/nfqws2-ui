<?php
// Retry details are temporary. Keep the actual messages and expiry log across restarts.
define('API_FILE', __FILE__);
define('UI_CONF_DIR', sys_get_temp_dir() . '/nfqws-ui-notify-' . bin2hex(random_bytes(6)));
define('UI_SETTINGS', UI_CONF_DIR . '/settings.json');
define('CACHE_DIR', UI_CONF_DIR . '/cache');
require __DIR__ . '/../../src/www/lib/snapshots.php';
require __DIR__ . '/../../src/www/lib/monitor.php';

mkdir(UI_CONF_DIR, 0700);
try {
  $m = ['ts' => time(), 'text' => 'one'];
  $next = ['ts' => time(), 'text' => 'two'];
  $old = json_encode(['queue' => [$m, $next], 'log' => []]);
  file_put_contents(NOTIFY_FILE, $old);
  touch(NOTIFY_FILE, 1000000000);
  saveCheckCache('notify-retry', ['ts' => $m['ts'], 'hash' => md5('one'), 'tries' => 3, 'error' => 'offline']);
  notifyFlush();
  clearstatcache();
  if (notifyData()['queue'][0]['tries'] !== 3 || filemtime(NOTIFY_FILE) !== 1000000000 || file_get_contents(NOTIFY_FILE) !== $old) {
    throw new RuntimeException('An inactive chat must leave pending messages alone');
  }
  file_put_contents(NOTIFY_FILE, json_encode(['queue' => [$next]]));
  if (notifyData()['queue'] !== [$next]) {
    throw new RuntimeException('Another message from the same second must not inherit retries');
  }
  unlink(CACHE_DIR . '/notify-retry.json');
  $m['ts'] -= NOTIFY_KEEP + 60;
  file_put_contents(NOTIFY_FILE, json_encode(['queue' => [$m, $next]]));
  notifyFlush();
  $d = notifyData();
  if ($d['queue'] !== [$next] || $d['log'][0]['text'] !== 'one') {
    throw new RuntimeException('Remove only expired messages after a reboot');
  }
} finally {
  @unlink(CACHE_DIR . '/notify-retry.json');
  @rmdir(CACHE_DIR);
  @unlink(NOTIFY_FILE);
  rmdir(UI_CONF_DIR);
}
echo "ok: keep pending messages on disk and retry details in RAM\n";
