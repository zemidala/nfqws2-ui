<?php
define('API_FILE', __FILE__);
const LISTS_DIR = '/nonexistent';
$lib = (getenv('RACE_SRC') ?: __DIR__ . '/../../src/www') . '/lib/';
require $lib . 'youtube.php';

function connData(): array { return ['started' => 1, 'ip' => '192.168.1.2', 'flows' => $GLOBALS['flows']]; }
function isIp4(string $ip): bool { return (bool)filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4); }
function ipReserved(string $ip): bool { return str_starts_with($ip, '192.168.'); }

$flow = fn(string $proto, string $ip, array $x = []) => $x + ['proto' => $proto, 'dport' => 443, 'dst' => $ip, 'names' => ['rr1---sn-ab.googlevideo.com'], 'noans' => 0, 'stalled' => 0];
$check = function (string $what, array $flows, array $want) {
  $GLOBALS['flows'] = $flows;
  $got = array_map(fn($n) => [$n['ip'], $n['stalled']], ytRecorded()['nodes']);
  if ($got !== $want) {
    throw new RuntimeException("$what: " . json_encode($got));
  }
  foreach (ytRecorded()['nodes'] as $n) {
    if (array_keys($n) !== ['host', 'ip', 'from', 'stalled']) {
      throw new RuntimeException("$what: fields " . json_encode($n));
    }
  }
};
$check('a node seen over QUIC only', [$flow('udp', '203.0.113.1', ['noans' => 1])], [['203.0.113.1', false]]);
$check('TCP decides about a node seen both ways', [$flow('udp', '203.0.113.1', ['noans' => 1]), $flow('tcp', '203.0.113.1', ['stalled' => 1])], [['203.0.113.1', true]]);
$check('TCP is fine, QUIC is silent', [$flow('udp', '203.0.113.1', ['noans' => 1]), $flow('tcp', '203.0.113.1')], [['203.0.113.1', false]]);
$check('the same with TCP first', [$flow('tcp', '203.0.113.1', ['stalled' => 1]), $flow('udp', '203.0.113.1')], [['203.0.113.1', true]]);
$check('TCP first, then QUIC; the troubled ones lead', [$flow('tcp', '203.0.113.1'), $flow('udp', '203.0.113.2', ['noans' => 1]), $flow('udp', '203.0.113.3'), $flow('tcp', '203.0.113.4', ['noans' => 1])],
  [['203.0.113.4', true], ['203.0.113.1', false], ['203.0.113.2', false], ['203.0.113.3', false]]);
$check('other ports, other sites, the tunnel', [$flow('udp', '203.0.113.1', ['dport' => 50000]), $flow('udp', '203.0.113.2', ['names' => ['example.com']]), $flow('udp', '198.18.0.5'), $flow('udp', '203.0.113.3', ['names' => null])], []);
echo "ok\n";
