<?php
// The last result of each diagnostic survives other jobs, but only until reboot.
define('API_FILE', __FILE__);
define('UI_CONF_DIR', sys_get_temp_dir() . '/nfqws-ui-results-' . bin2hex(random_bytes(6)));
define('TEST_DIR', UI_CONF_DIR . '/job');
define('CACHE_DIR', UI_CONF_DIR . '/cache');
require __DIR__ . '/../../src/www/lib/snapshots.php';
require __DIR__ . '/../../src/www/lib/parallel.php';
require __DIR__ . '/../../src/www/lib/voice.php';

mkdir(UI_CONF_DIR, 0700);
mkdir(TEST_DIR, 0700);
try {
  $fields = ['state', 'started'];
  $old = ['state' => 'done', 'started' => 1];
  $status = ['state' => 'done', 'started' => 2, 'pid' => 123, 'type' => 'voice'];
  foreach (['voice', 'youtube', 'freeze'] as $name) {
    $file = UI_CONF_DIR . "/$name.json";
    file_put_contents($file, json_encode($old));
    if (testLastResult($name) !== $old || !is_file($file)) {
      throw new RuntimeException("Lost the previous $name result on upgrade");
    }
    $status['type'] = $name;
    testSaveResult($name, $status, $fields);
    if (is_file($file) || testLastResult($name) !== ['state' => 'done', 'started' => 2]) {
      throw new RuntimeException("Replace only the selected fields of $name in RAM");
    }
  }
  if (voiceLast()['started'] !== 2) {
    throw new RuntimeException('Another job hid the voice result');
  }
  foreach (glob(CACHE_DIR . '/*') as $f) {
    unlink($f);
  }
  rmdir(CACHE_DIR);
  unlink(TEST_DIR . '/status.json');
  if (voiceLast()['state'] !== 'idle' || testLastResult('youtube') || testLastResult('freeze')) {
    throw new RuntimeException('A stale result returned after reboot');
  }

  file_put_contents(UI_CONF_DIR . '/voice.json', json_encode($old));
  touch(CACHE_DIR);
  $status['type'] = 'voice';
  testSaveResult('voice', $status, $fields);
  if (voiceLast()['state'] !== 'error' || testLastResult('voice') !== $old) {
    throw new RuntimeException('Report a failed save and preserve the previous result');
  }
} finally {
  foreach ([CACHE_DIR, TEST_DIR, UI_CONF_DIR] as $dir) {
    if (is_dir($dir)) {
      foreach (glob($dir . '/*') as $f) {
        unlink($f);
      }
      rmdir($dir);
    }
  }
}
echo "ok: keep diagnostic results in RAM and read previous results on upgrade\n";
