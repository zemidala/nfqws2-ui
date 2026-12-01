<?php
// Ответивший сокет не означает, что новый DNS разрешает имена.
define('API_FILE', __FILE__);
define('UI_CONF_DIR', __DIR__);
require __DIR__ . '/../../src/www/lib/dnsset.php';

function dnsLocalServers(): array
{
  return ['router' => '192.0.2.53'];
}

function dnsUdp(string $server, string $host, float $timeout, int $port): array
{
  if ($host !== 'example.com') {
    throw new RuntimeException('Проверка должна спрашивать известное имя');
  }
  $GLOBALS['queries'][] = [$server, $port];
  return $server === '192.0.2.53' ? $GLOBALS['routerReply'] : $GLOBALS['reply'];
}

foreach ([
  [['ok' => true, 'rcode' => 2, 'ips' => []], false],
  [['ok' => true, 'rcode' => 5, 'ips' => []], false],
  [['ok' => true, 'rcode' => 3, 'ips' => []], false],
  [['ok' => true, 'rcode' => 0, 'ips' => []], false],
  [['ok' => false, 'ips' => []], false],
  [['ok' => true, 'rcode' => 0, 'ips' => ['192.0.2.1']], true],
] as [$reply, $expected]) {
  if (dnsSetAsk('127.0.0.1') !== $expected) {
    throw new RuntimeException('Неверная оценка ответа DNS');
  }
}
$settings = ['kind' => 'openwrt', 'target' => []];
$queries = [];
$routerReply = ['ok' => true, 'rcode' => 2, 'ips' => []];
if (dnsSetResolves($settings) || $queries !== [['127.0.0.1', DNSSET_PORT], ['192.0.2.53', 53]]) {
  throw new RuntimeException('Исправный прокси не заменяет проверку DNS роутера');
}
$queries = [];
$routerReply = $reply;
if (!dnsSetResolves($settings) || $queries !== [['127.0.0.1', DNSSET_PORT], ['192.0.2.53', 53]]) {
  throw new RuntimeException('Оба успешных ответа должны пройти проверку');
}
echo "ok: require an address from the new resolver and the router DNS\n";
