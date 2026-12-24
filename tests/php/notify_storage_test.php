<?php
// Retry details are temporary. Only undelivered messages need to survive a restart.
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

  $cache = CACHE_DIR . '/notify-log.json';
  $file = file_get_contents(NOTIFY_FILE);
  touch(NOTIFY_FILE, 1000000000);
  touch(UI_CONF_DIR, 1000000000);
  for ($i = 1; $i <= 31; $i++) {
    $d['log'][] = ['ts' => $i, 'at' => $i, 'text' => "message $i", 'ok' => true];
    if (notifySave($d) !== null) {
      throw new RuntimeException('Cache a successful delivery');
    }
  }
  clearstatcache();
  $d = notifyData();
  if (filemtime(NOTIFY_FILE) !== 1000000000 || filemtime(UI_CONF_DIR) !== 1000000000
    || file_get_contents(NOTIFY_FILE) !== $file || count($d['log']) !== 30 || $d['log'][0]['ts'] !== 2) {
    throw new RuntimeException('Keep only the last 30 events without staging a queue update');
  }
  unlink($cache);
  if (notifyData()['log'] || notifyData()['queue'] !== [$next]) {
    throw new RuntimeException('Cache loss must not lose pending messages or revive expired ones');
  }

  $legacy = ['queue' => [$next], 'log' => [$d['log'][0]]];
  file_put_contents(NOTIFY_FILE, json_encode($legacy));
  if (notifyData() !== $legacy) {
    throw new RuntimeException('Read the old notification log before the first change');
  }
  mkdir($cache);
  $d = $legacy;
  $d['queue'] = [];
  $d['log'][] = ['ts' => time(), 'at' => $next['ts'], 'text' => 'two', 'ok' => true];
  if (notifySave($d) === null || notifySaved() !== ['queue' => [], 'log' => $legacy['log']]) {
    throw new RuntimeException('Report cache failure but retire the delivery and preserve the original log');
  }
  rmdir($cache);
  if (notifySave($d) !== null || notifySaved()['log'] || notifyData() !== $d) {
    throw new RuntimeException('Move the legacy log only after the cache accepts it');
  }
  unlink(NOTIFY_FILE);
  if (notifySave($d) !== null || is_file(NOTIFY_FILE)) {
    throw new RuntimeException('Do not create a file for an empty queue');
  }
  mkdir(NOTIFY_FILE);
  $d['queue'] = [$next];
  if (notifySave($d) === null) {
    throw new RuntimeException('Report a failed queue write');
  }
  rmdir(NOTIFY_FILE);
} finally {
  @unlink(CACHE_DIR . '/notify-retry.json');
  @unlink(CACHE_DIR . '/notify-log.json');
  @rmdir(CACHE_DIR . '/notify-log.json');
  @rmdir(NOTIFY_FILE);
  @rmdir(CACHE_DIR);
  @unlink(NOTIFY_FILE);
  rmdir(UI_CONF_DIR);
}
echo "ok: keep pending messages on disk and delivery logs in RAM\n";
