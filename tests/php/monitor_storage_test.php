<?php
// The first read upgrades legacy history. Explicit switches move it in either direction.
define('API_FILE', __FILE__);
define('UI_CONF_DIR', sys_get_temp_dir() . '/nfqws-ui-monitor-test-' . bin2hex(random_bytes(6)));
define('CONF_DIR', UI_CONF_DIR);
define('UI_SETTINGS', UI_CONF_DIR . '/settings.json');
define('CACHE_DIR', UI_CONF_DIR . '/cache');
require __DIR__ . '/../../src/www/lib/snapshots.php';
require __DIR__ . '/../../src/www/lib/monitor.php';
require __DIR__ . '/../../src/www/lib/auto.php';

function probe(string $host): array
{
  if (isset($GLOBALS['switch'])) {
    switchHistory($GLOBALS['switch']);
  }
  return ['ok' => $GLOBALS['ok'], 'ms' => 20, 'reason' => !empty($GLOBALS['bad']) ? "\xff" : 'test'];
}
function dnsSpoof(string $host) { return null; }

function switchHistory(bool $keep): void
{
  $s = uiSettings();
  $s['monitor']['persistent'] = $keep;
  if (!monitorStorage($keep, $s) || uiSettings()['monitor']['persistent'] !== $keep) {
    throw new RuntimeException('Could not change history storage');
  }
}

mkdir(UI_CONF_DIR, 0700);
$disk = UI_CONF_DIR . '/monitor.json';
$tmp = CACHE_DIR . '/monitor.json';
$host = 'example.org';
$old = json_encode(['last' => 100, 'sites' => [$host => [[100, 1, 25, '']]]]);
try {
  if (uiSettings()['monitor']['persistent'] || monitorData()['sites'] || is_file(UI_SETTINGS)) {
    throw new RuntimeException('New installations must start with temporary storage');
  }
  file_put_contents($disk, $old);
  $legacy = json_encode(['monitor' => ['enabled' => true, 'sites' => [$host], 'interval' => 30]]);
  file_put_contents(UI_SETTINGS, $legacy);
  touch(CACHE_DIR);
  if (monitorData() !== json_decode($old, true) || file_get_contents($disk) !== $old) {
    throw new RuntimeException('Keep the original if the temporary directory is unavailable');
  }
  if (monitorRun(false) !== false || file_get_contents($disk) !== $old) {
    throw new RuntimeException('Do not check sites until the original can safely move');
  }
  unlink(CACHE_DIR);
  mkdir(CACHE_DIR, 0700);
  file_put_contents($tmp, $old . " ");
  if (monitorRun(false) !== false || file_get_contents($tmp) !== $old . " " || file_get_contents($disk) !== $old) {
    throw new RuntimeException('Never delete conflicting copies during migration');
  }
  file_put_contents($tmp, $old);
  if (monitorData() !== json_decode($old, true) || is_file($disk) || file_get_contents($tmp) !== $old
      || file_get_contents(UI_SETTINGS) !== $legacy) {
    throw new RuntimeException('Move old samples without rewriting settings');
  }
  // A probe that cannot be encoded must not publish the transition.
  $ok = false;
  $bad = true;
  if (monitorRun(false) !== false || file_get_contents($tmp) !== $old) {
    throw new RuntimeException('Discard unsaved readings');
  }
  $bad = false;
  $d = monitorRun(false);
  if (monitorData() !== $d || autoStreak($d['sites'][$host]) !== [1, true] || is_file($disk) || monitorRun(false) !== null) {
    throw new RuntimeException('Keep the pre-upgrade streak and check interval');
  }
  switchHistory(true);
  if (is_file($tmp) || monitorData() !== $d || !is_file($disk)) {
    throw new RuntimeException('The disk copy must contain the current history');
  }
  $ok = true;
  $saved = monitorRun(true, [$host]);
  if ($saved['last'] !== $d['last'] || count($saved['sites'][$host]) !== 3 || monitorData() !== $saved || is_file($tmp)) {
    throw new RuntimeException('A manual check must not move the scheduled check');
  }
  $switch = false;
  monitorRun(true);
  unset($switch);
  if (!is_file($tmp) || is_file($disk) || monitorData() !== $saved) {
    throw new RuntimeException('A pending check must not recreate the old disk file');
  }
  unlink($tmp);
  mkdir($tmp);
  if (monitorRun(true) !== false) {
    throw new RuntimeException('An unwritable history must fail the manual check');
  }
  rmdir($tmp);
  $ok = false;
  $first = monitorRun(false);
  if (autoStreak($first['sites'][$host]) !== [1, false] || is_file($disk)) {
    throw new RuntimeException('No pre-reboot readings in temporary mode');
  }
  file_put_contents(UI_SETTINGS, '{"monitor":{"persistent":true},"subs":"broken"}');
  file_put_contents($disk, '{"sites":{"kept.test":[]}}');
  monitorData();
  if (!is_file($disk)) {
    throw new RuntimeException('Damaged settings must not move the saved history to RAM');
  }
} finally {
  @unlink($tmp);
  @unlink(CACHE_DIR);
  @rmdir(CACHE_DIR);
  @unlink($disk);
  @unlink(UI_SETTINGS);
  rmdir(UI_CONF_DIR);
}
echo "ok: monitor history upgrade, storage switch and reboot\n";
