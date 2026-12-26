<?php
define('API_FILE', __FILE__);
define('UI_CONF_DIR', sys_get_temp_dir() . '/nfqws-ui-proto-' . bin2hex(random_bytes(6)));
define('CACHE_DIR', UI_CONF_DIR . '/cache');
require __DIR__ . '/../../src/www/lib/snapshots.php';
require __DIR__ . '/../../src/www/lib/picks.php';

try {
  $host = 'example.org';
  $steps = ['--lua-desync=multisplit'];
  $run = ['host' => $host, 'results' => [['steps' => $steps]]];
  $mark = ['ts' => 3, 'steps' => $steps, 'target' => 'profile'];
  picksSave([['ts' => 2] + $run, ['ts' => 1, 'proto' => 'http'] + $run]);
  picksApplied($host, $mark, 'http');
  $saved = picksSaved();
  if (isset($saved[0]['applied']) || ($saved[1]['applied'] ?? null) !== $mark) {
    throw new RuntimeException('Mark only the matching HTTP run');
  }
  picksApplied($host, ['ts' => 4] + $mark, 'quic');
  if (picksSaved() !== $saved) {
    throw new RuntimeException('Never fall back to another protocol');
  }
  picksApplied($host, ['ts' => 5] + $mark, 'https');
  if ((picksSaved()[0]['applied']['ts'] ?? null) !== 5) {
    throw new RuntimeException('Legacy runs default to HTTPS');
  }
} finally {
  @unlink(UI_CONF_DIR . '/picks.json');
  @rmdir(UI_CONF_DIR);
}
echo "ok: protocol-specific application marks\n";
