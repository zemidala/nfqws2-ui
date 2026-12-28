<?php
// Server section: which DNS the router's clients ask, and site addresses from it.
// Loaded by api.php (see LIB there), never opened directly.
defined('API_FILE') || exit;

function isIp4(string $s): bool
{
  $b = @inet_pton($s);
  return $b !== false && strlen($b) === 4;
}

// Адрес, по которому сайт в интернете жить не может: такой ответ DNS — заглушка
function ipReserved(string $ip): bool
{
  $b = inet_pton($ip);
  foreach (['0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.168.0.0/16', '224.0.0.0/3'] as $net) {
    if (ipInEntry($b, $net)) {
      return true;
    }
  }
  return false;
}

// Запрос A-записи в двоичном формате DNS (для DoH по RFC 8484)
function dnsWireQuery(string $host): string
{
  $q = "\x00\x00\x01\x00\x00\x01\x00\x00\x00\x00\x00\x00";
  foreach (explode('.', $host) as $label) {
    $q .= chr(strlen($label)) . $label;
  }
  return $q . "\x00\x00\x01\x00\x01";
}

// Ответ DNS → код ответа и адреса IPv4
function dnsWireParse(string $r): ?array
{
  $n = strlen($r);
  if ($n < 12) {
    return null;
  }
  $h = unpack('nid/nflags/nqd/nan', $r);
  $pos = 12;
  $skipName = function () use ($r, $n, &$pos): void {
    while ($pos < $n) {
      $len = ord($r[$pos]);
      if ($len === 0) {
        $pos++;
        return;
      }
      if (($len & 0xC0) === 0xC0) {
        $pos += 2;
        return;
      }
      $pos += $len + 1;
    }
  };
  for ($i = 0; $i < $h['qd']; $i++) {
    $skipName();
    $pos += 4;
  }
  $ips = [];
  for ($i = 0; $i < $h['an'] && $pos + 10 <= $n; $i++) {
    $skipName();
    if ($pos + 10 > $n) {
      break;
    }
    $a = unpack('ntype/nclass/Nttl/nlen', substr($r, $pos, 10));
    $pos += 10;
    if ($a['type'] === 1 && $a['len'] === 4 && $pos + 4 <= $n) {
      $ips[] = inet_ntop(substr($r, $pos, 4));
    }
    $pos += $a['len'];
  }
  return ['rcode' => $h['flags'] & 15, 'ips' => $ips];
}

// One A query over UDP 53 straight from PHP (no dig/nslookup on the routers)
function dnsUdp(string $server, string $host, float $timeout = 2.0, int $port = 53): array
{
  $id = random_bytes(2);
  $q = $id . substr(dnsWireQuery($host), 2);
  $t = microtime(true);
  $s = @stream_socket_client("udp://$server:$port", $en, $es, $timeout);
  if (!$s) {
    return ['ok' => false, 'ips' => [], 'ms' => 0, 'error' => $es ?: 'нет сокета'];
  }
  stream_set_timeout($s, (int)$timeout, (int)(($timeout - (int)$timeout) * 1e6));
  fwrite($s, $q);
  $r = '';
  while (microtime(true) - $t < $timeout) {
    $r = (string)fread($s, 1500);
    if ($r === '' || substr($r, 0, 2) === $id) {
      break;   // timeout, or our answer (a stray older answer would carry another id)
    }
  }
  fclose($s);
  $ms = (int)round((microtime(true) - $t) * 1000);
  $ans = $r !== '' && substr($r, 0, 2) === $id ? dnsWireParse($r) : null;
  return $ans ? ['ok' => true, 'ips' => $ans['ips'], 'rcode' => $ans['rcode'], 'ms' => $ms, 'cut' => (bool)(ord($r[2]) & 2)] : ['ok' => false, 'ips' => [], 'ms' => $ms, 'error' => 'нет ответа'];
}

function dnsTcp(string $server, string $host, float $timeout = 3.0, int $port = 53): ?array
{
  $s = @stream_socket_client("tcp://$server:$port", $en, $es, $timeout);
  if (!$s) {
    return null;
  }
  $q = random_bytes(2) . substr(dnsWireQuery($host), 2);
  stream_set_timeout($s, (int)ceil($timeout));
  fwrite($s, pack('n', strlen($q)) . $q);
  $n = unpack('n', str_pad((string)stream_get_contents($s, 2), 2, "\0"))[1];
  $r = $n ? (string)stream_get_contents($s, $n) : '';
  fclose($s);
  $ans = substr($r, 0, 2) === substr($q, 0, 2) ? dnsWireParse($r) : null;
  return $ans && in_array($ans['rcode'], [0, 3], true) ? $ans['ips'] : null;
}

function ndmcPath(): ?string
{
  foreach (['/bin/ndmc', '/usr/bin/ndmc'] as $p) {
    if (is_file($p)) {
      return $p;
    }
  }
  return null;
}

function dnsNameservers(string $text): array
{
  preg_match_all('/^\s*nameserver\s+([0-9a-fA-F.:]+)/m', $text, $m);
  return $m[1];
}

const HOST_IPS_FRESH = 10;
const HOST_IPS_KEEP = 600;
const DNS_PROXY_RECHECK = 30;

function dnsViaProxy(): bool
{
  static $via = null, $at = 0;
  if ($via === null || !$via && time() - $at >= DNS_PROXY_RECHECK) {
    $first = dnsNameservers((string)@file_get_contents('/etc/resolv.conf'))[0] ?? '127.0.0.1';
    $via = ndmcPath() !== null && !str_starts_with($first, '127.') && $first !== '::1'
      && (dnsUdp('127.0.0.1', 'my.keenetic.net')['ok'] || dnsUdp('127.0.0.1', 'my.keenetic.net')['ok']);
    $at = time();
  }
  return $via;
}

// The router's resolver and the provider's DNS (OpenWrt keeps the latter in resolv.conf.auto)
function dnsLocalServers(): array
{
  $read = fn(string $f): array => array_values(array_filter(dnsNameservers((string)@file_get_contents($f)), 'isIp4'));
  $public = fn(array $ips): ?string => array_values(array_filter($ips, fn($ip) => !ipReserved($ip)))[0] ?? null;
  $system = $read('/etc/resolv.conf');
  if (dnsViaProxy()) {
    return ['router' => '127.0.0.1', 'isp' => $public($system)];
  }
  return ['router' => $system[0] ?? '127.0.0.1', 'isp' => $public($read('/tmp/resolv.conf.d/resolv.conf.auto')) ?? $public($read('/tmp/resolv.conf.auto'))];
}

function hostIps(string $host): array
{
  if (isIp4($host)) {
    return [$host];
  }
  if (!dnsViaProxy()) {
    return gethostbynamel($host) ?: [];
  }
  static $last = [], $good = [];
  if (isset($last[$host]) && time() - $last[$host][1] < HOST_IPS_FRESH) {
    return $last[$host][0];
  }
  $ips = null;
  foreach ([1.5, 2.0, 3.0] as $wait) {
    $r = dnsUdp('127.0.0.1', $host, $wait);
    if ($r['ok'] && in_array($r['rcode'], [0, 3], true)) {
      $ips = $r['cut'] ? (dnsTcp('127.0.0.1', $host) ?? ($r['ips'] ?: null)) : $r['ips'];
      break;
    }
  }
  if ($ips) {
    $good[$host] = [$ips, time()];
  }
  $ips ??= isset($good[$host]) && time() - $good[$host][1] < HOST_IPS_KEEP ? $good[$host][0] : [];
  $last[$host] = [$ips, time()];
  return $ips;
}

function hostPin(string $host, int $port): ?string
{
  $ips = isIp($host) || !dnsViaProxy() ? [] : hostIps($host);
  return $ips ? "$host:$port:" . implode(',', $ips) : null;
}
