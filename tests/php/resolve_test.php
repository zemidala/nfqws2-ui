<?php
// Keenetic whose resolv.conf names the provider's DNS while clients ask the DNS proxy at 127.0.0.1 (issue #54).
$mode = $argv[1] ?? '';
$dir = $mode === '' ? sys_get_temp_dir() . '/resolve-' . bin2hex(random_bytes(6)) : $argv[2];
$port = (int)($argv[3] ?? 0);
if (!$port) {
  $s = stream_socket_server('tcp://127.0.0.1:0');
  $port = (int)substr(strrchr(stream_socket_get_name($s, false), ':'), 1);
  fclose($s);
}

if ($mode === 'serve') {
  $u = stream_socket_server("udp://127.0.0.1:$port", $en, $es, STREAM_SERVER_BIND);
  $t = stream_socket_server("tcp://127.0.0.1:$port", $en, $es);
  $u && $t && touch("$dir/ready") || exit(1);
  $seen = [];
  $reply = function (string $q, array $ips, int $rcode, bool $cut): string {
    $a = '';
    foreach ($ips as $ip) {
      $a .= "\xc0\x0c\x00\x01\x00\x01\x00\x00\x00\x3c\x00\x04" . inet_pton($ip);
    }
    return substr($q, 0, 2) . chr(0x81 | ($cut ? 2 : 0)) . chr(0x80 | $rcode) . "\x00\x01\x00" . chr(count($ips)) . "\x00\x00\x00\x00" . substr($q, 12) . $a;
  };
  while (true) {
    $r = [$u, $t];
    $w = $e = null;
    stream_select($r, $w, $e, 60) || exit;
    if (in_array($t, $r, true)) {
      $c = stream_socket_accept($t);
      $q = stream_get_contents($c, unpack('n', stream_get_contents($c, 2))[1]);
      $x = str_contains($q, 'gone') ? $reply($q, [], 3, false) : $reply($q, ['198.51.100.9'], 0, false);
      fwrite($c, pack('n', strlen($x)) . $x);
      fclose($c);
      continue;
    }
    $q = stream_socket_recvfrom($u, 600, 0, $peer);
    $name = substr($q, 13, ord($q[12]));
    $n = $seen[$name] = ($seen[$name] ?? 0) + 1;
    if ($name === 'lost' && $n === 1 || $name === 'once' && $n > 1) {
      continue;
    }
    $x = match ($name) {
      'absent' => $reply($q, [], 3, false),
      'long' => $reply($q, [], 0, true),
      'part', 'gone' => $reply($q, ['198.51.100.1'], 0, true),
      'failing' => $reply($q, $n > 1 ? ['198.51.100.7'] : [], $n > 1 ? 0 : 2, false),
      default => $reply($q, ['198.51.100.7', '198.51.100.8'], 0, false),
    };
    stream_socket_sendto($u, $x, 0, $peer);
  }
}

define('API_FILE', __FILE__);
$lib = __DIR__ . '/../../src/www/lib/';
@mkdir($dir);
file_put_contents("$dir/lib.php", strtr(file_get_contents($lib . 'resolve.php'), ["'/etc/resolv.conf'" => "'$dir/resolv.conf'", "'/bin/ndmc'" => "'$dir/ndmc'",
  'HOST_IPS_FRESH = 10' => 'HOST_IPS_FRESH = 0', 'int $port = 53' => "int \$port = $port"]));
foreach ([$lib . 'core.php', $lib . 'check.php', "$dir/lib.php", $lib . 'exclude.php', $lib . 'tests.php'] as $f) {
  require $f;
}

if ($mode === 'case') {
  $out = ['via' => dnsViaProxy(), 'local' => dnsLocalServers()];
  if ($out['via']) {
    $out += ['ips' => hostIps('blocked.test'), 'pin' => hostPin('blocked.test', 443), 'opt' => probePinOpt('blocked.test', true), 'absent' => hostIps('absent.test'),
      'absent_opt' => probePinOpt('absent.test', false), 'ip_opt' => probePinOpt('192.0.2.9', false),
      'lost' => hostIps('lost.test'), 'failing' => hostIps('failing.test'), 'long' => hostIps('long.test'), 'part' => hostIps('part.test'), 'gone' => hostIps('gone.test'), 'ip' => hostIps('192.0.2.9'), 'ip_pin' => hostPin('192.0.2.9', 443),
      'once' => [hostIps('once.test'), hostIps('once.test')]];
    if (function_exists('curl_init')) {
      $out['probe'] = probe('absent.test');
    }
  } else {
    $out['opt'] = probePinOpt('blocked.test', true);
  }
  $GLOBALS['PROBE_PIN']['blocked.test'] = '192.0.2.1';
  echo json_encode($out + ['own_pin' => probePinOpt('blocked.test', false)]);
  exit;
}

$same = function (string $what, $got, $want): void {
  if ($got !== $want) {
    throw new RuntimeException("$what: got " . var_export($got, true) . ', want ' . var_export($want, true));
  }
};
$run = function (string $resolv) use ($port, $dir): array {
  file_put_contents("$dir/resolv.conf", $resolv);
  $r = json_decode((string)shell_exec(implode(' ', array_map('escapeshellarg', [PHP_BINARY, __FILE__, 'case', $dir, (string)$port]))), true);
  if (!is_array($r)) {
    throw new RuntimeException('no answer from the case');
  }
  return $r;
};
$p = null;
try {
  $same('servers of resolv.conf', dnsNameservers("# x\nnameserver 192.0.2.1\n  nameserver 2001:db8::1\noptions rotate\n"), ['192.0.2.1', '2001:db8::1']);
  $isp = "nameserver 8.0.0.1\n";
  touch("$dir/ndmc");
  $r = $run($isp);
  $same('the proxy does not answer: as before', [$r['via'], $r['local'], $r['opt']], [false, ['router' => '8.0.0.1', 'isp' => null], '']);

  $p = proc_open([PHP_BINARY, __FILE__, 'serve', $dir, (string)$port], [], $pipes);
  for ($i = 0; $i < 100 && !is_file("$dir/ready"); $i++) {
    usleep(50000);
    clearstatcache();
  }
  is_file("$dir/ready") || throw new RuntimeException('the test DNS server did not start');
  $r = $run($isp);
  $same('used', $r['via'], true);
  $same('servers', $r['local'], ['router' => '127.0.0.1', 'isp' => '8.0.0.1']);
  $same('addresses', $r['ips'], ['198.51.100.7', '198.51.100.8']);
  $same('pin', $r['pin'], 'blocked.test:443:198.51.100.7,198.51.100.8');
  $same('a pick asks it too', $r['opt'], ' --resolve ' . escapeshellarg('blocked.test:80:198.51.100.7,198.51.100.8'));
  $same('the real address of a pick wins', $r['own_pin'], ' --resolve ' . escapeshellarg('blocked.test:443:192.0.2.1'));
  $same('no such name', $r['absent'], []);
  $same('no such name, a pick does not ask the provider', [$r['absent_opt'], $r['ip_opt']], [' --connect-to ' . escapeshellarg('absent.test:443:unknown.invalid:443'), '']);
  $same('one lost packet', $r['lost'], ['198.51.100.7', '198.51.100.8']);
  $same('one server failure', $r['failing'], ['198.51.100.7']);
  $same('a long answer is read over TCP', $r['long'], ['198.51.100.9']);
  $same('a cut answer with one address is read over TCP too', $r['part'], ['198.51.100.9']);
  $same('TCP says there is no such name', $r['gone'], []);
  $same('silence keeps the last answer', $r['once'], [['198.51.100.7', '198.51.100.8'], ['198.51.100.7', '198.51.100.8']]);
  $same('an address stays as it is', [$r['ip'], $r['ip_pin']], [['192.0.2.9'], null]);
  if (isset($r['probe'])) {
    $same('no such name, probe', [$r['probe']['ok'], $r['probe']['reason']], [false, 'имя не разрешается (DNS)']);
  }
  $same('a home network DNS is not the provider', $run("nameserver 192.168.1.1\n")['local'], ['router' => '127.0.0.1', 'isp' => null]);
  $same('IPv6 only', $run("nameserver 2001:db8::1\n")['local'], ['router' => '127.0.0.1', 'isp' => null]);
  $r = $run("nameserver 127.0.0.1\n");
  $same('usual Keenetic: as before', [$r['via'], $r['local'], $r['opt']], [false, ['router' => '127.0.0.1', 'isp' => null], '']);
  unlink("$dir/ndmc");
  $r = $run($isp);
  $same('not Keenetic: as before', [$r['via'], $r['local'], $r['opt']], [false, ['router' => '8.0.0.1', 'isp' => null], '']);
} finally {
  $p && proc_terminate($p);
  array_map('unlink', glob("$dir/*"));
  rmdir($dir);
}
echo "ok: the router's DNS proxy is asked instead of the provider's DNS from resolv.conf\n";
