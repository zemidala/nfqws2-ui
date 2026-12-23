<?php
define('API_FILE', __FILE__);
define('UI_CONF_DIR', sys_get_temp_dir() . '/nfqws-ui-picks-' . bin2hex(random_bytes(6)));
define('CACHE_DIR', UI_CONF_DIR . '/cache');
require __DIR__ . '/../../src/www/lib/snapshots.php';
require __DIR__ . '/../../src/www/lib/picks.php';
require __DIR__ . '/../../src/www/lib/share.php';

mkdir(UI_CONF_DIR, 0700);
$f = UI_CONF_DIR . '/picks.json';
try {
  file_put_contents($f, '{bad');
  picksLoad();
  touch("$f.bad", 1000000000);
  picksLoad();
  $items = [['host' => 'example.org']];
  picksSave($items);
  touch($f, 1000000000);
  picksSave($items);
  clearstatcache();
  if (file_get_contents("$f.bad") !== '{bad' || filemtime("$f.bad") !== 1000000000 || filemtime($f) !== 1000000000 || picksLoad() !== $items) {
    throw new RuntimeException('Keep the original damaged copy and skip unchanged picks');
  }
  unlink($f);
  $host = 'example.org';
  $job = ['host' => $host, 'proto' => 'https', 'started' => time(), 'state' => 'done'];
  $a = ['name' => 'A', 'from' => 'test', 'ok' => 1, 'tries' => 1, 'ms' => 10, 'steps' => ['a']];
  $b = ['name' => 'B', 'steps' => ['b']] + $a;
  $empty = ['results' => []] + $job;
  $cache = CACHE_DIR . '/picks.json';
  $legacy = UI_CONF_DIR . '/tests.json';
  file_put_contents($legacy, json_encode($items));
  picksAdd($empty, 1);
  picksAdd(['results' => [$a], 'baseline' => ['ok' => true]] + $job, 1);
  picksAdd(['results' => [$a]] + $job, 2);
  if (is_file($f) || count(picksLoad()) !== 4 || picksSaved() !== $items) {
    throw new RuntimeException('Keep unsuccessful runs in memory alongside legacy history');
  }
  picksDelete('');
  unlink($cache);
  if (picksLoad()) {
    throw new RuntimeException('Clearing history must not bring back tests.json');
  }

  picksAdd(['results' => [$a, $b]] + $job, 1);
  $original = file_get_contents($f);
  touch($f, 1000000000);
  touch(UI_CONF_DIR, 1000000000);
  picksAdd(['results' => [$b, ['ms' => 5] + $a]] + $job, 1);
  picksAdd(['results' => [$a], 'auto' => true] + $job, 1);
  clearstatcache();
  if (filemtime(UI_CONF_DIR) !== 1000000000 || filemtime($f) !== 1000000000 || file_get_contents($f) !== $original
    || count(picksLoad()) !== 3 || !picksLoad()[0]['auto']) {
    throw new RuntimeException('Ignore order, timing and subsets of known strategies on disk');
  }
  unlink($cache);
  for ($i = 0; $i < PICKS_PER_HOST; $i++) {
    picksAdd($empty, 1);
  }
  clearstatcache();
  $runs = picksLoad();
  if (filemtime(UI_CONF_DIR) !== 1000000000 || filemtime($f) !== 1000000000 || file_get_contents($f) !== $original
    || count($runs) !== PICKS_PER_HOST || $runs[0]['ok'] !== 0
    || end($runs)['ok'] !== 2 || count(picksCandidates($host, 'https', true, false)) !== 2) {
    throw new RuntimeException('Failures must not rewrite or evict the last working pick');
  }
  for ($i = 0; $i < PICKS_MAX; $i++) {
    picksAdd(['host' => "$i.test"] + $empty, 1);
  }
  if (count(picksLoad()) !== PICKS_MAX || !in_array($host, array_column(picksLoad(), 'host'), true)
    || count(checkCache('picks')) !== PICKS_MAX || count(picksSaved()) !== 1) {
    throw new RuntimeException('Bound the cache and keep working picks visible at the global limit');
  }
  unlink($cache);
  picksAdd(['results' => [$a], 'proto' => 'http'] + $job, 1);
  picksAdd(['results' => [$a], 'host' => 'other.test'] + $job, 1);
  picksAdd(['results' => [$a, ['steps' => ['c']] + $b]] + $job, 1);
  if (count(picksSaved()) !== 4 || count(picksCandidates($host, 'https', true, false)) !== 3) {
    throw new RuntimeException('Remember new steps separately per site and protocol');
  }
  picksAdd(['host' => 'other.test'] + $empty, 1);
  picksAdd(['results' => [$a]] + $job, 1);
  $mark = ['ts' => 1, 'name' => 'A', 'steps' => ['a'], 'target' => 'profile'];
  picksApplied($host, $mark);
  touch($f, 1000000000);
  touch(UI_CONF_DIR, 1000000000);
  picksApplied($host, ['ts' => 2] + $mark);
  clearstatcache();
  if (filemtime(UI_CONF_DIR) !== 1000000000 || filemtime($f) !== 1000000000
    || picksSaved()[0]['applied'] !== $mark || count(picksLoad()) !== 6) {
    throw new RuntimeException('Save the applied run once without flushing other attempts');
  }
  picksApplied($host, ['target' => 'list'] + $mark);
  if (picksSaved()[0]['applied']['target'] !== 'list') {
    throw new RuntimeException('Persist a changed application target');
  }
  picksAdd(['host' => 'partial.test', 'results' => [$a]] + $job, 2);
  picksApplied('partial.test', $mark);
  if (picksSaved()[0]['host'] !== 'partial.test' || picksSaved()[0]['applied'] !== $mark
    || picksCandidates('partial.test', 'https', true, false)) {
    throw new RuntimeException('Remember an explicit application without upgrading partial results');
  }
  picksDelete('partial.test');
  picksAdd($empty, 1);
  picksDelete('other.test');
  if (in_array('other.test', array_column(picksLoad(), 'host'), true) || count(picksSaved()) !== 4) {
    throw new RuntimeException('Remove only the selected site from both stores');
  }
  unlink($cache);
  if (picksLoad() !== picksSaved() || picksLoad()[0]['applied']['target'] !== 'list') {
    throw new RuntimeException('Restore saved results and application marks after reboot');
  }
  picksDelete('');
  if (picksLoad()) {
    throw new RuntimeException('Clear saved history after reboot');
  }
  chmod(CACHE_DIR, 0755);
  touch($f, 1000000000);
  picksAdd($empty, 1);
  clearstatcache();
  if (filemtime($f) !== 1000000000 || picksSaved()) {
    throw new RuntimeException('Do not fall back to flash if the private cache is unavailable');
  }

  $s = shareState();
  $s['seen'] = ['example.org' => '2026-01-01'];
  shareStateSave($s);
  touch(SHARE_STATE, 1000000000);
  shareStateSave($s);
  clearstatcache();
  if (filemtime(SHARE_STATE) !== 1000000000 || shareState() !== $s) {
    throw new RuntimeException('Retain the first-seen date without rewriting sharing state');
  }
} finally {
  @unlink(CACHE_DIR . '/picks.json');
  @rmdir(CACHE_DIR);
  @unlink(UI_CONF_DIR . '/tests.json');
  @unlink(SHARE_STATE);
  @unlink("$f.bad");
  @unlink($f);
  rmdir(UI_CONF_DIR);
}
echo "ok: temporary picks, saved strategies and unchanged sharing state\n";
