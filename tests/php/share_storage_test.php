<?php
define('API_FILE', __FILE__);
define('UI_CONF_DIR', sys_get_temp_dir() . '/nfqws-ui-share-' . bin2hex(random_bytes(6)));
define('UI_SETTINGS', UI_CONF_DIR . '/settings.json');
define('CACHE_DIR', UI_CONF_DIR . '/cache');
require __DIR__ . '/../../src/www/lib/snapshots.php';
require __DIR__ . '/../../src/www/lib/share.php';

function ldate(string $fmt): string { return '2026-01-02'; }

mkdir(CACHE_DIR, 0700, true);
try {
  file_put_contents(UI_SETTINGS, json_encode(['share' => ['auto' => true]]));
  $a = ['host' => 'a.test', 'proto' => 'https', 'results' => [['community' => true, 'ok' => 1, 'steps' => ['one']]]];
  $b = ['host' => 'b.test'] + $a;
  shareQueueWorks($a);
  shareQueueWorks($b);
  $before = file_get_contents(SHARE_STATE);
  touch(SHARE_STATE, 1000000000);
  touch(UI_CONF_DIR, 1000000000);
  shareQueueWorks($a);
  $queue = shareState()['queue'];
  shareRecord([], [], $queue, ['error' => 'offline']);
  clearstatcache();
  if (filemtime(SHARE_STATE) !== 1000000000 || filemtime(UI_CONF_DIR) !== 1000000000 || file_get_contents(SHARE_STATE) !== $before
    || count($queue) !== 2 || checkCache('share-error')['error'] !== 'offline') {
    throw new RuntimeException('A repeated confirmation or a failed send must not rewrite the queue');
  }
  shareQueueWorks(['proto' => 'http'] + $a);
  $other = $a;
  $other['results'][0]['steps'] = ['two'];
  shareQueueWorks($other);
  // Only one queue entry fit alongside the learned strategies.
  shareRecord([], ['learned'], [$queue[0]], ['queued' => 2]);
  $s = shareState();
  if (count($s['queue']) !== 3 || $s['queue'][0] !== $queue[1] || $s['last']['works'] !== 1 || !isset($s['sent']['learned'])) {
    throw new RuntimeException('Keep other hosts, protocols and steps, including confirmations queued during upload');
  }
  shareQueueWorks($a);
  if (count(shareState()['queue']) !== 4) {
    throw new RuntimeException('Allow the same confirmation in a later batch');
  }
  $s['queue'] = [$queue[0], $queue[1], $queue[0]];
  file_put_contents(SHARE_STATE, json_encode($s));
  if (shareState()['queue'] !== $queue) {
    throw new RuntimeException('Handle duplicates from an older version');
  }
} finally {
  @unlink(CACHE_DIR . '/share-error.json');
  @unlink(SHARE_STATE);
  @unlink(UI_SETTINGS);
  rmdir(CACHE_DIR);
  rmdir(UI_CONF_DIR);
}
echo "ok: keep distinct pending confirmations and cache send errors\n";
