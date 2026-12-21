<?php
define('API_FILE', __FILE__);
define('UI_CONF_DIR', sys_get_temp_dir() . '/nfqws-ui-picks-' . bin2hex(random_bytes(6)));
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
  @unlink(SHARE_STATE);
  @unlink("$f.bad");
  @unlink($f);
  rmdir(UI_CONF_DIR);
}
echo "ok: unchanged pick history and sharing state\n";
