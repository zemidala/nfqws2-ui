<?php
// The fw4 hook owns the rules and upgrade. Its transaction tests live in tests/sh/offload_test.sh.
define('API_FILE', __FILE__);
define('UI_CONF_DIR', '/unused');
require __DIR__ . '/../../src/www/lib/offload.php';

function runTimeout(array $cmd, int $timeout): array
{
  global $response;
  if ($cmd !== ['sh', OFFLOAD_HOOK, 'status']) {
    throw new RuntimeException('Status must not change the firewall');
  }
  return $response;
}

foreach ([
  [0, "1 active 65 4\n", ['1', 'active', '65', '4']],
  [0, "1 active 128 0\n", ['1', 'active', '128', '0']],
  [0, '1 active 65 4 scoped', ['1', 'active', '65', '4', 'scoped']],
  [0, '1 active 65 4 bad', ['unknown', 'unknown', 0, 0]],
  [0, '1 legacy 16', ['1', 'legacy', '16', 0]],
  [0, 'missing legacy 65', ['missing', 'legacy', '65', 0]],
  [0, '0 stock', ['0', 'stock', 0, 0]],
  [0, 'foreign external', ['foreign', 'external', 0, 0]],
  [0, '1 idle', ['1', 'idle', 0, 0]],
  [0, '1 active', ['unknown', 'unknown', 0, 0]],
  [0, "warning\n1 active 65 4", ['unknown', 'unknown', 0, 0]],
  [1, '1 active 65 4', ['unknown', 'unknown', 0, 0]],
] as [$rc, $out, $expected]) {
  $response = [$rc, $out];
  if (offloadStatus() !== $expected) {
    throw new RuntimeException('Unexpected offload status for ' . $out);
  }
}
echo "offload status: ok\n";
