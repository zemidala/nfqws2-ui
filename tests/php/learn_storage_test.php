<?php
// The full file remains readable by older Lua modules. Statistics alone must not trigger a write.
define('API_FILE', __FILE__);
const UI_VERSION = '1.51.0';
define('CONF_DIR', sys_get_temp_dir() . '/nfqws-ui-learn-' . bin2hex(random_bytes(6)));
define('UI_CONF_DIR', CONF_DIR);
define('CACHE_DIR', CONF_DIR . '/cache');
define('UI_SETTINGS', UI_CONF_DIR . '/settings.json');
require __DIR__ . '/../../src/www/lib/snapshots.php';
require __DIR__ . '/../../src/www/lib/learn.php';

function fail(string $msg, int $code = 400): void { throw new RuntimeException($msg, $code); }

mkdir(CONF_DIR, 0700);
try {
  $tmp = CONF_DIR . '/current';
  $a = "s12345678\ta.test\t12345678\t1\t2\t1,5,0,100\n";
  $b = "k\tb.test\tsig\t1\t1\t1,1,0,100\n";
  if (uiSettings()['learn_persistent'] !== true) {
    throw new RuntimeException('Learning survives a reboot by default, upgrades included');
  }
  file_put_contents(UI_SETTINGS, '{"learn_persistent":false}');
  file_put_contents($tmp, $a);
  learnKeep($tmp);
  if (file_exists(LEARN_KEEP)) {
    throw new RuntimeException('Switched off, learning stays in RAM');
  }
  file_put_contents(UI_SETTINGS, '{"provider":"old","learn_persistent":false}');
  file_put_contents(LEARN_KEEP, $b);
  touch(LEARN_KEEP, 1000000000);
  learnKeep($tmp);
  learnForgetFile(LEARN_KEEP, 'k', 'other.test');
  clearstatcache();
  if (filemtime(LEARN_KEEP) !== 1000000000 || file_get_contents(LEARN_KEEP) !== $b) {
    throw new RuntimeException('Do not overwrite a saved pre-upgrade file in RAM mode');
  }
  $s = uiSettings();
  $s['learn_persistent'] = true;
  saveUiSettings($s);
  unlink(LEARN_KEEP);
  file_put_contents($tmp, '');
  learnKeep($tmp);
  if (file_exists(LEARN_KEEP)) {
    throw new RuntimeException('An empty first copy has nothing to save');
  }
  file_put_contents($tmp, "one\n");
  learnKeep($tmp);
  if (file_get_contents(LEARN_KEEP) !== "one\n") {
    throw new RuntimeException('Missing first copy');
  }
  file_put_contents($tmp, "next\n");
  learnKeep($tmp);
  if (file_get_contents(LEARN_KEEP) !== "one\n") {
    throw new RuntimeException('Do not replace a recent copy');
  }
  touch(LEARN_KEEP, time() - LEARN_SAVE_EVERY);
  mkdir(LEARN_KEEP . '.new');
  learnKeep($tmp);
  rmdir(LEARN_KEEP . '.new');
  learnKeep($tmp);
  if (file_get_contents(LEARN_KEEP) !== "one\n" || !checkCache('learn-failed')) {
    throw new RuntimeException('Pause after a failed save even when the next attempt would work');
  }
  saveCheckCache('learn-failed', ['at' => time() - LEARN_SAVE_EVERY]);
  learnKeep($tmp);
  if (file_get_contents(LEARN_KEEP) !== "next\n") {
    throw new RuntimeException('Retry after the pause without another change');
  }
  file_put_contents(LEARN_KEEP, "one\n");
  foreach ([["one\n", 1, "one\n"], ["two\n", -1, "one\n"], ["two\n", 1, "two\n"], ['', 1, '']] as [$data, $delta, $expected]) {
    touch(LEARN_KEEP, 1000000000);
    file_put_contents($tmp, $data);
    touch($tmp, 1000000000 + $delta);
    clearstatcache();
    learnKeep($tmp);
    clearstatcache();
    if (file_get_contents(LEARN_KEEP) !== $expected || ($expected === "one\n" && filemtime(LEARN_KEEP) !== 1000000000)) {
      throw new RuntimeException('Only a newer, different copy should be saved, including an empty one');
    }
  }

  $counts = str_replace('1,5,0,100', '1,17,3,200;2,1,4,201', $a);
  $switch = str_replace("\t1\t2\t", "\t2\t2\t", $counts);
  $newSet = str_replace('12345678', '87654321', $switch);
  file_put_contents(LEARN_KEEP, $a);
  foreach ([[$counts, $a], [$switch, $switch], [$newSet, $newSet], [$newSet . $b, $newSet . $b], [$newSet, $newSet]] as [$input, $want]) {
    touch(LEARN_KEEP, 1000000000);
    file_put_contents($tmp, $input);
    touch($tmp, 1000000001);
    clearstatcache();
    learnKeep($tmp);
    clearstatcache();
    if (file_get_contents(LEARN_KEEP) !== $want || ($input === $counts && filemtime(LEARN_KEEP) !== 1000000000)) {
      throw new RuntimeException('Save changes of strategy, signature or membership only');
    }
  }
  file_put_contents(LEARN_KEEP, str_replace('s12345678', 'learn_2_1', $a) . $b);
  learnForgetFile(LEARN_KEEP, 's12345678', 'a.test');
  if (file_get_contents(LEARN_KEEP) !== $b) {
    throw new RuntimeException('An older key must not restore a forgotten strategy after reboot');
  }
  learnForgetFile(LEARN_KEEP, null, null);
  if (file_get_contents(LEARN_KEEP) !== '') {
    throw new RuntimeException('Forget all must clear the saved copy');
  }
  $broken = '{"learn_persistent":false,';
  file_put_contents(UI_SETTINGS, $broken);
  touch(LEARN_KEEP, 1000000000);
  seenInfo($warning);
  learnKeep($tmp);
  if (!$warning || saveUiSettings(uiSettings()) || file_get_contents(UI_SETTINGS) !== $broken || file_get_contents(LEARN_KEEP) !== '') {
    throw new RuntimeException('Do not persist defaults over damaged settings or resume saving learning');
  }
  try {
    keepUiSettings(uiSettings());
    throw new LogicException('A person must see that nothing was saved');
  } catch (RuntimeException $e) {
    if (!str_contains($e->getMessage(), 'settings.json')) {
      throw $e;
    }
  }
  foreach (['{"subs":"broken"}', '{"monitor":{"sites":"a.test"}}', '{"snapshots":{"remote":1}}', '{"session":[]}', '{"snapshots":null}', '{"monitor":{"sites":null}}'] as $shape) {
    file_put_contents(UI_SETTINGS, $shape);
    if (uiSettings($warning) !== uiSettingsDefaults() || !$warning || saveUiSettings(uiSettings()) || file_get_contents(UI_SETTINGS) !== $shape) {
      throw new RuntimeException("Settings of a wrong shape: $shape");
    }
    $idx = array_map(fn($i) => ['id' => "s$i", 'ts' => 1000 + $i], range(1, 60));
    snapPrune($idx);
    if (count($idx) !== 60) {
      throw new RuntimeException('Snapshots are not removed by default limits while the settings are damaged');
    }
  }
  file_put_contents(UI_SETTINGS, '{"provider":"old","learn_persistent":false}');
  keepUiSettings(uiSettings());
  file_put_contents(UI_SETTINGS, '{"provider":"old","learn_persistent":false}');
  seenInfo($warning);
  if ($warning || uiSettings()['provider'] !== 'old' || uiSettings()['learn_persistent'] !== false || !uiSettings()['seen']) {
    throw new RuntimeException('Keep migrating valid legacy settings');
  }
} finally {
  @unlink(CACHE_DIR . '/learn-failed.json');
  @rmdir(CACHE_DIR);
  foreach (glob(CONF_DIR . '/*') as $f) {
    unlink($f);
  }
  rmdir(CONF_DIR);
}
echo "ok: keep learning in RAM and save changes of strategy on request\n";
