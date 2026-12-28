<?php
// Two sites taking turns in the log used to make each cron pass look like a new outage.
define('API_FILE', __FILE__);
define('UI_CONF_DIR', sys_get_temp_dir() . '/nfqws-ui-auto-' . bin2hex(random_bytes(6)));
define('UI_SETTINGS', UI_CONF_DIR . '/settings.json');
define('CACHE_DIR', UI_CONF_DIR . '/cache');
define('TEST_DIR', CACHE_DIR . '/job');
require __DIR__ . '/../../src/www/lib/snapshots.php';
require __DIR__ . '/../../src/www/lib/monitor.php';
require __DIR__ . '/../../src/www/lib/auto.php';

function pendingGet() { return $GLOBALS['pending'] ?? null; }
function testStatus(): array { return $GLOBALS['status']; }
function interceptInfo(): array { return []; }
function findPid() { return null; }
function curlCmdError() { return null; }
function testRunning() { static $checks = 0; return empty($GLOBALS['idle']) && ++$checks > 1; }

mkdir(TEST_DIR, 0700, true);
try {
  $s = uiSettings();
  $s['auto']['enabled'] = true;
  $s['monitor']['sites'] = ['a.test', 'b.test', 'c.test'];
  saveUiSettings($s);
  $down = [[1, 1], [2, 0], [3, 0]];
  $sites = ['a.test' => $down, 'b.test' => $down, 'c.test' => [[1, 1]]];
  $file = monitorFile(false);
  file_put_contents($file, json_encode(['sites' => $sites]));
  $log = CACHE_DIR . '/auto-log.json';
  touch(UI_CONF_DIR, 1000000000);
  autoTick();
  touch($log, 1000000000);
  autoTick();
  clearstatcache();
  if (count(autoData()['log']) !== 2 || filemtime($log) !== 1000000000 || is_file(AUTO_FILE) || filemtime(UI_CONF_DIR) !== 1000000000) {
    throw new RuntimeException('Record the mass failure once for each site');
  }
  $sites['b.test'] = [[4, 1]];
  file_put_contents($file, json_encode(['sites' => $sites]));
  autoTick();
  $d = autoData();
  if (count($d['log']) !== 3 || is_file(AUTO_FILE)) {
    throw new RuntimeException('Report a change of reason');
  }
  $d['queue'] = ['b.test'];
  autoSave($d);
  if (autoSaved()['queue'] !== ['b.test'] || autoSaved()['log']) {
    throw new RuntimeException('Persist the queue without the log');
  }
  autoTick();
  if (autoData()['queue']) {
    throw new RuntimeException('Recovery alone must remove the site from the saved queue');
  }

  // A manual job wins the launch race. No new pause for a site still waiting in the same queue.
  $d = autoData();
  $d['queue'] = ['a.test'];
  $d['sites']['a.test']['last'] = 123;
  autoSave($d);
  touch(UI_CONF_DIR, 1000000000);
  autoTick();
  clearstatcache();
  if (filemtime(UI_CONF_DIR) !== 1000000000 || autoData() !== $d) {
    throw new RuntimeException('Keep the queue and pause unchanged on a lost launch race');
  }

  // The old file is still usable even if the private cache is unavailable.
  unlink($log);
  $host = 'a.test';
  $d = autoData();
  $d['sites'][$host]['last'] = 123;
  $d['queue'] = ['queued.test'];
  autoLog($d, $host, 'start', 'legacy');
  $legacy = json_encode($d);
  file_put_contents(AUTO_FILE, $legacy);
  chmod(CACHE_DIR, 0755);
  autoLog($d, $host, 'none', 'offline');
  autoSave($d);
  if (file_get_contents(AUTO_FILE) !== $legacy || autoData()['log'][0]['text'] !== 'legacy') {
    throw new RuntimeException('Preserve the old log without falling back to flash');
  }
  chmod(CACHE_DIR, 0700);
  $status = ['host' => $host, 'state' => 'done', 'repeats' => 1,
    'results' => [['name' => 'A', 'from' => 'fixture', 'steps' => ['a'], 'ok' => 1]]];
  file_put_contents(TEST_DIR . '/job.json', json_encode(['auto' => true, 'host' => $host]));
  autoFinish();
  $d = autoData();
  if (array_column($d['log'], 'kind') !== ['found', 'start'] || autoSaved()['log'] || $d['offers'][$host]['steps'] !== ['a']) {
    throw new RuntimeException('Move the legacy log and keep the new offer');
  }
  $d['offers'][$host]['ts'] = 123;
  autoSave($d);
  $before = file_get_contents(AUTO_FILE);
  touch(AUTO_FILE, 1000000000);
  touch(UI_CONF_DIR, 1000000000);
  autoFinish();
  $status['results'] = [];
  autoFinish();
  clearstatcache();
  if (filemtime(AUTO_FILE) !== 1000000000 || filemtime(UI_CONF_DIR) !== 1000000000 || file_get_contents(AUTO_FILE) !== $before
    || array_column(autoData()['log'], 'kind') !== ['none', 'found', 'found', 'start']) {
    throw new RuntimeException('Only the log changes on a repeated offer or a failed pick');
  }
  $s['auto']['apply'] = true;
  saveUiSettings($s);
  $pending = ['state' => 'waiting'];
  $status['results'] = [['name' => 'B', 'from' => 'fixture', 'steps' => ['b'], 'ok' => 1]];
  autoFinish();
  $d = autoData();
  if ($d['log'][0]['kind'] !== 'fail' || $d['offers'][$host]['steps'] !== ['b']) {
    throw new RuntimeException('Keep the changed offer and the result of a deferred application');
  }
  unlink($log);
  $d = autoData();
  if ($d['log'] || $d['offers'][$host]['steps'] !== ['b'] || $d['queue'] !== ['queued.test'] || $d['sites'][$host]['last'] !== 123) {
    throw new RuntimeException('Reboot must only drop the log');
  }
  touch(UI_CONF_DIR, 1000000000);
  for ($i = 0; $i <= 60; $i++) {
    autoLog($d, $host, 'skip', (string)$i);
  }
  autoSave($d);
  $d = autoData();
  if (count($d['log']) !== 60 || $d['log'][0]['text'] !== '60') {
    throw new RuntimeException('Keep the latest 60 events');
  }
  rename($log, "$log.keep");
  mkdir($log);
  $lost = autoSaved();
  $lost['log'] = [['ts' => 1, 'host' => $host, 'kind' => 'skip', 'text' => 'x']];
  $stored = autoSave($lost, $queueSaved);
  clearstatcache();
  rmdir($log);
  rename("$log.keep", $log);
  if ($stored || !$queueSaved || filemtime(UI_CONF_DIR) !== 1000000000) {
    throw new RuntimeException('Report a log the cache did not accept, without writing flash');
  }
  $d['log'] = [];
  if (!autoSave($d)) {
    throw new RuntimeException('Report a stored empty log as saved');
  }
  clearstatcache();
  if (autoData()['log'] || filemtime(UI_CONF_DIR) !== 1000000000) {
    throw new RuntimeException('Clearing the log must leave the saved state alone');
  }

  $d = autoData();
  $old = file_get_contents(AUTO_FILE);
  $d['queue'][] = "bad\xff";
  if (autoSave($d, $queueSaved) || $queueSaved || file_get_contents(AUTO_FILE) !== $old) {
    throw new RuntimeException('An encoding failure must preserve the queue');
  }
  unlink(AUTO_FILE);
  mkdir(AUTO_FILE);
  $d['queue'] = [$host];
  $idle = true;
  $pending = null;
  unlink(TEST_DIR . '/job.json');
  $full = [];
  for ($i = 0; $i < 60; $i++) {
    $full[] = ['ts' => $i, 'host' => 'old.test', 'kind' => 'none', 'text' => (string)$i];
  }
  saveCheckCache('auto-log', ['log' => $full]);
  foreach ([1, 2, 3] as $pass) {
    $d['log'] = autoData()['log'];
    if (testLaunch(['host' => $host, 'type' => 'pick', 'auto' => true], $d)
      || is_file(TEST_DIR . '/job.json') || autoData()['log'][0]['kind'] !== 'skip') {
      throw new RuntimeException('Do not launch without a saved queue and pause');
    }
  }
  if (array_slice(autoData()['log'], 1) !== array_slice($full, 0, 59)) {
    throw new RuntimeException('A launch that keeps failing the same way is one log event');
  }
  mkdir(TEST_DIR . '/job.json');
  foreach ([1, 2, 3] as $pass) {
    $d['log'] = autoData()['log'];
    testLaunch(['host' => $host, 'type' => 'pick', 'auto' => true], $d);
  }
  rmdir(TEST_DIR . '/job.json');
  if (array_slice(autoData()['log'], 2) !== array_slice($full, 0, 58) || !str_contains(autoData()['log'][0]['text'], 'задание')) {
    throw new RuntimeException('One log event also when neither the job nor the queue can be saved');
  }
  saveCheckCache('auto-log', ['log' => [['ts' => 1, 'host' => $host, 'kind' => 'skip', 'text' => 'nfqws2']]]);
  foreach ([1, 2] as $pass) {
    $d['log'] = autoData()['log'];
    autoSave($d);
  }
  if (count(autoData()['log']) !== 2 || !str_contains(autoData()['log'][0]['text'], 'сохранить')) {
    throw new RuntimeException('An older skip for another reason must not hide a failed save');
  }
  $d['log'] = autoData()['log'];
  autoLog($d, $host, 'skip', 'nfqws2');
  autoSave($d);
  $d['log'] = autoData()['log'];
  autoLog($d, $host, 'skip', 'nfqws2');
  autoSave($d);
  if (count(autoData()['log']) !== 4) {
    throw new RuntimeException('A new outage with the same reason is a new log event');
  }
  $d['log'] = autoData()['log'];
  autoLog($d, $host, 'applied', 'done');
  autoSave($d);
  $top = autoData()['log'][0];
  if ($top['kind'] !== 'applied' || !str_contains($top['text'], 'сохранить')) {
    throw new RuntimeException('An applied strategy stays applied when its offer could not be removed');
  }
  $status['results'][0]['name'] = 'unsaved';
  file_put_contents(TEST_DIR . '/job.json', json_encode(['auto' => true, 'host' => $host]));
  autoFinish();
  if (!is_dir(AUTO_FILE) || !str_contains(autoData()['log'][0]['text'], 'сохранить')) {
    throw new RuntimeException('Do not apply or advertise an offer that could not be saved');
  }
  rmdir(AUTO_FILE);

  foreach (['{"queue":', '', '{"queue":"x","offers":{}}'] as $damaged) {
    file_put_contents(AUTO_FILE, $damaged);
    $d = autoData();
    $d['queue'] = [$host];
    autoLog($d, $host, 'start', 'launch');
    if (!autoSave($d, $queueSaved) || !$queueSaved || autoSaved($unreadable)['queue'] !== [$host] || $unreadable
      || file_get_contents(AUTO_FILE . '.bad') !== $damaged || !str_contains(autoData()['log'][0]['text'], 'auto.json.bad')) {
      throw new RuntimeException('A damaged file must be set aside, not block automatic picks');
    }
    $d = autoData();
    $d['queue'] = [];
    if (!autoSave($d) || file_get_contents(AUTO_FILE . '.bad') !== $damaged) {
      throw new RuntimeException('A good file must not be set aside');
    }
  }
  $kept = file_get_contents(AUTO_FILE . '.bad');
  if (setAside(AUTO_FILE, 'an older copy') || file_get_contents(AUTO_FILE . '.bad') !== $kept) {
    throw new RuntimeException('Do not set aside a file another process has already repaired');
  }
  unlink(AUTO_FILE . '.bad');
  mkdir(AUTO_FILE . '.bad');
  file_put_contents(AUTO_FILE, 'damaged');
  $d = autoData();
  $d['queue'] = [$host];
  if (autoSave($d, $queueSaved) || $queueSaved || file_get_contents(AUTO_FILE) !== 'damaged') {
    throw new RuntimeException('Do not replace a damaged file before its copy is kept');
  }
  rmdir(AUTO_FILE . '.bad');
  autoSave(autoData(), $queueSaved);
  if (!$queueSaved || autoSaved($unreadable)['queue'] || $unreadable) {
    throw new RuntimeException('An unchanged empty state must replace a damaged file too');
  }

  file_put_contents(AUTO_FILE, $old);
  @unlink(TEST_DIR . '/job.json');
  mkdir(TEST_DIR . '/job.json');
  foreach ([1, 2] as $pass) {
    $d = autoData();
    $d['queue'] = ['new.test'];
    $events = count($d['log']);
    testLaunch(['host' => 'new.test', 'type' => 'pick', 'auto' => true], $d);
  }
  rmdir(TEST_DIR . '/job.json');
  if (autoSaved()['queue'] !== ['new.test'] || count(autoData()['log']) !== $events || autoData()['log'][0]['host'] !== 'new.test'
    || (autoData()['log'][1]['host'] ?? '') === 'new.test') {
    throw new RuntimeException('Keep the queue and say once why the job did not start');
  }
  file_put_contents(AUTO_FILE, $old);
  $d = autoData();
  $d['queue'][] = 'retry.test';
  autoLog($d, $host, 'skip', 'offline');
  chmod(CACHE_DIR, 0755);
  if (autoSave($d, $queueSaved) || !$queueSaved || autoSaved()['queue'] !== $d['queue'] || autoSaved()['log']) {
    throw new RuntimeException('An unavailable RAM log must not block a real queue change or spill to flash');
  }
  chmod(CACHE_DIR, 0700);
} finally {
  @unlink(CACHE_DIR . '/auto-log.json');
  @unlink(TEST_DIR . '/job.json');
  @unlink(TEST_DIR . '/diag.lock');
  @unlink(TEST_DIR . '/launch.lock');
  rmdir(TEST_DIR);
  @unlink(monitorFile(false));
  @unlink(AUTO_FILE);
  @unlink(AUTO_FILE . '.bad');
  @unlink(UI_SETTINGS);
  rmdir(CACHE_DIR);
  rmdir(UI_CONF_DIR);
}
echo "ok: automatic checks save actual changes only\n";
