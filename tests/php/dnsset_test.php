<?php
// A parsed DNS reply can still report a resolver failure.
define('API_FILE', __FILE__);
define('UI_CONF_DIR', __DIR__);
require __DIR__ . '/../../src/www/lib/dnsset.php';

function dnsLocalServers(): array
{
  return ['router' => '192.0.2.53'];
}

function dnsUdp(string $server, string $host, float $timeout, int $port): array
{
  if (!preg_match('/^[0-9a-f]{10}\.google\.com$/D', $host)) {
    throw new RuntimeException('The DNS probe should use a random subdomain');
  }
  $GLOBALS['queries'][] = [$server, $port];
  return $server === '192.0.2.53' ? $GLOBALS['routerReply'] : $GLOBALS['reply'];
}

foreach ([
  [['ok' => true, 'rcode' => 2, 'ips' => []], false],
  [['ok' => true, 'rcode' => 5, 'ips' => []], false],
  [['ok' => true, 'rcode' => 3, 'ips' => []], true],
  [['ok' => true, 'rcode' => 0, 'ips' => []], true],
  [['ok' => false, 'ips' => []], false],
  [['ok' => true, 'rcode' => 0, 'ips' => ['192.0.2.1']], true],
] as [$reply, $expected]) {
  if (dnsSetAsk('127.0.0.1') !== $expected) {
    throw new RuntimeException('Unexpected DNS health check result');
  }
}
$settings = ['kind' => 'openwrt', 'target' => []];
$queries = [];
$routerReply = ['ok' => true, 'rcode' => 2, 'ips' => []];
if (dnsSetResolves($settings) || $queries !== [['127.0.0.1', DNSSET_PORT], ['192.0.2.53', 53]]) {
  throw new RuntimeException('A working proxy must not mask a failing router resolver');
}
$queries = [];
$routerReply = ['ok' => true, 'rcode' => 3, 'ips' => []];
if (!dnsSetResolves($settings) || $queries !== [['127.0.0.1', DNSSET_PORT], ['192.0.2.53', 53]]) {
  throw new RuntimeException('A working proxy and a valid negative reply should pass');
}
echo "ok: check response codes from the new resolver and the router DNS\n";
