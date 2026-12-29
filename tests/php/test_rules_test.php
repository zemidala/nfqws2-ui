<?php
define('API_FILE', __FILE__);
define('UI_CONF_DIR', sys_get_temp_dir() . '/nfqws-ui-rules-' . bin2hex(random_bytes(6)));
const NFQWS_BIN = '/nonexistent/nfqws2';
$src = (getenv('RULES_SRC') ?: __DIR__ . '/../../src/www') . '/lib/';
mkdir(UI_CONF_DIR . '/bin', 0700, true);
file_put_contents(UI_CONF_DIR . '/tests.php', str_replace("'/tmp/nfqws-ui-test'", "UI_CONF_DIR . '/job'", file_get_contents($src . 'tests.php')));
require UI_CONF_DIR . '/tests.php';
require $src . 'parallel.php';
require $src . 'diag.php';
mkdir(TEST_DIR, 0777, true);

function fail(string $m): never { throw new RuntimeException($m); }
function confValues(): array { return ['ISP_INTERFACE' => $GLOBALS['ISP'], 'NFQWS_BASE_ARGS' => '']; }
function tokens(string $t): array { return []; }
function expectedProfiles(array $v): array { return []; }
function podkopRoute(string $h): ?array { return null; }
function rulesLock(int $wait, ?callable $busy = null) { return fopen(UI_CONF_DIR . '/lock', 'c'); }

file_put_contents(UI_CONF_DIR . '/bin/iptables', "#!/bin/sh\nexec " . PHP_BINARY . ' ' . UI_CONF_DIR . "/iptables.php \"\$@\"\n");
file_put_contents(UI_CONF_DIR . '/iptables.php', <<<'PHP'
<?php
$file = __DIR__ . '/chains.json';
$c = is_file($file) ? json_decode(file_get_contents($file), true) : ['POSTROUTING' => ['-j nfqws_post'], 'PREROUTING' => []];
$a = array_slice($argv, 1);
if (array_slice($a, 0, 3) !== ['-w', '-t', 'mangle']) {
  exit(2);
}
[$op, $chain] = [$a[3], $a[4] ?? ''];
$rule = implode(' ', array_slice($a, 5));
if ($op !== '-D' && is_file(__DIR__ . '/no-conntrack') && str_contains($rule, 'ctorigsrc')) {
  exit(2);
}
if ($op === '-N') {
  isset($c[$chain]) && exit(1);
  $c[$chain] = [];
} elseif (!isset($c[$chain])) {
  exit(1);
} elseif ($op === '-S') {
  echo '-P ' . $chain . " ACCEPT\n" . implode('', array_map(fn($r) => "-A $chain $r\n", $c[$chain]));
  exit(0);
} elseif ($op === '-I') {
  array_splice($c[$chain], (int)$a[5] - 1, 0, [implode(' ', array_slice($a, 6))]);
} elseif ($op === '-A') {
  $c[$chain][] = $rule;
  file_put_contents(__DIR__ . '/added', $rule . "\n", FILE_APPEND);
} elseif ($op === '-D') {
  $i = array_search($rule, $c[$chain], true);
  $i === false && exit(1);
  array_splice($c[$chain], $i, 1);
} elseif ($op === '-F') {
  $c[$chain] = [];
} elseif ($op === '-X') {
  foreach ($c as $rules) {
    foreach ($rules as $r) {
      str_ends_with($r, "-j $chain") && exit(1);
    }
  }
  $c[$chain] && exit(1);
  unset($c[$chain]);
}
file_put_contents($file, json_encode($c));
PHP);
file_put_contents(UI_CONF_DIR . '/bin/ip', <<<'SH'
#!/bin/sh
all='1: lo    inet 127.0.0.1/8 scope host lo
2: wan0    inet 192.0.2.10/24 brd 192.0.2.255 scope global wan0
3: ppp0    inet 198.51.100.20 peer 198.51.100.1/32 scope global ppp0
4: br-lan    inet 192.168.1.1/24 brd 192.168.1.255 scope global br-lan
5: tun0    inet 10.8.0.2/24 scope global tun0'
case "$*" in
*' dev '*) for d; do :; done; printf '%s\n' "$all" | grep " $d " ;;
*) printf '%s\n' "$all" ;;
esac
SH);
file_put_contents(UI_CONF_DIR . '/bin/curl', "#!/bin/sh\necho '200|0.1|0.1|0.1|90000||'\n");
foreach (['iptables', 'ip', 'curl'] as $f) {
  chmod(UI_CONF_DIR . "/bin/$f", 0755);
}
putenv('PATH=' . UI_CONF_DIR . '/bin:/usr/bin:/bin');

function chains(): array
{
  return json_decode((string)@file_get_contents(UI_CONF_DIR . '/chains.json'), true) ?: [];
}

function walk(array $chains, string $chain, array $p, ?int &$mark): ?string
{
  foreach ($chains[$chain] ?? [] as $r) {
    if (preg_match('/-([oi]) (\S+)/', $r, $m) && !(str_ends_with($m[2], '+') ? str_starts_with($p[$m[1]] ?? '', rtrim($m[2], '+')) : ($p[$m[1]] ?? '') === $m[2])
      || preg_match('/-p (\S+)/', $r, $m) && $p['l4'] !== $m[1]
      || preg_match('/(! )?--ctorigsrc (\S+)/', $r, $m) && ($p['src'] === $m[2]) === ($m[1] !== '')
      || preg_match('/--([sd])ports? (\d+):(\d+)/', $r, $m) && ($p[$m[1]] < $m[2] || $p[$m[1]] > $m[3])) {
      continue;
    }
    preg_match('/-j (\S+)/', $r, $m);
    if ($m[1] === 'MARK') {
      preg_match('/--set-xmark (\w+)/', $r, $x);
      $mark = hexdec($x[1]) >> 24;
    } elseif ($m[1] === 'RETURN') {
      return null;
    } elseif (isset($chains[$m[1]])) {
      $v = walk($chains, $m[1], $p, $mark);
      if ($v !== null) {
        return $v;
      }
    } else {
      return ['NFQUEUE' => 'test', 'ACCEPT' => 'past', 'nfqws_post' => 'main'][$m[1]];
    }
  }
  return null;
}

function goes(string $dev, string $src, string $l4 = 'tcp', int $port = 40100): string
{
  $out = [];
  foreach (['POSTROUTING' => ['o' => $dev, 's' => $port, 'd' => 443], 'PREROUTING' => ['i' => $dev, 's' => 443, 'd' => $port]] as $hook => $p) {
    $mark = null;
    $v = walk(chains(), $hook, $p + compact('src', 'l4'), $mark) ?? 'main';
    $out[] = $v . ($mark === null ? '' : "#$mark");
  }
  return $out[0] === $out[1] ? $out[0] : implode('/', $out);
}

$failed = 0;
$check = function (string $what, $want, $got) use (&$failed): void {
  if ($want !== $got) {
    $failed++;
    echo "FAIL $what: want " . json_encode($want) . ', got ' . json_encode($got) . "\n";
  }
};
[$wan, $ppp, $lan] = ['192.0.2.10', '198.51.100.20', '192.168.1.50'];

foreach (['bypass' => 'past', 'queue' => 'test'] as $mode => $want) {
  foreach (['wan0' => [$want, 'main'], 'wan0 ppp0' => [$want, $want], "ppp0  wan0\tppp0" => [$want, $want], 'down0 ppp0' => ['main', $want],
    'wan0 ppp+' => [$want, $want], 'ppp+' => ['main', $want]] as $list => [$a, $b]) {
    testRules($mode, $list);
    foreach (['tcp', 'udp'] as $l4) {
      $check("$mode [$list] $l4 via wan0", $a, goes('wan0', $wan, $l4));
      $check("$mode [$list] $l4 via ppp0", $b, goes('ppp0', $ppp, $l4));
    }
    $check("$mode [$list] a home device via wan0", 'main', goes('wan0', $lan));
    $check("$mode [$list] a home device via ppp0", 'main', goes('ppp0', $lan));
    $check("$mode [$list] another port", 'main', goes('wan0', $wan, 'tcp', 50000));
    $check("$mode [$list] an interface off the list", 'main', goes('tun0', $wan));
  }
  testRules($mode, 'wan0 ppp0');
  $check("$mode: the address of one interface, the route through the other", $want, goes('ppp0', $wan));
  $check("$mode: the address of an interface off the list", $want, goes('ppp0', '10.8.0.2'));
  testRules($mode, 'down0');
  $check("$mode: no address known", $want, goes('down0', '203.0.113.7'));
  testRules($mode, 'wan0 down0');
  $check("$mode: an interface that gets its address later", [$want, $want, 'main'],
    [goes('wan0', $wan), goes('down0', '203.0.113.7'), goes('wan0', $lan)]);
  touch(UI_CONF_DIR . '/no-conntrack');
  testRules($mode, 'wan0 ppp0');
  $check("$mode: no conntrack match", [$want, $want], [goes('wan0', $wan), goes('ppp0', $ppp)]);
  unlink(UI_CONF_DIR . '/no-conntrack');
}

testRules('queue', 'wan0 ppp0', 3);
$check('slot marks', ['test#2', 'test#2', 'test#3'], [goes('wan0', $wan, 'tcp', 40070), goes('ppp0', $ppp, 'tcp', 40070), goes('ppp0', $ppp, 'tcp', 40130)]);

$clean = ['POSTROUTING' => ['-j nfqws_post'], 'PREROUTING' => []];
testRules('off', '');
$check('rules removed', $clean, chains());
file_put_contents(UI_CONF_DIR . '/chains.json', json_encode(['POSTROUTING' => ['-j nfqws_test_post', '-j nfqws_test_post', '-j nfqws_post'],
  'PREROUTING' => ['-j nfqws_test_pre'], 'nfqws_test_post' => ['-j ACCEPT'], 'nfqws_test_pre' => ['-j ACCEPT']]));
testRules('off', '');
$check('rules left by the previous version removed', $clean, chains());

$ISP = 'wan0 ppp0';
$check('the diagnosis goes past nfqws2 through any interface', ['past', 'past'], diagBypass(fn() => [goes('wan0', $wan), goes('ppp0', $ppp)]));
$check('rules removed after the diagnosis', $clean, chains());

@unlink(UI_CONF_DIR . '/added');
$end = null;
testJobRun(['type' => 'trace', 'host' => 'a.test'], $end);
$end();
$added = (string)file_get_contents(UI_CONF_DIR . '/added');
$check('a job gets both interfaces', [true, true], [str_contains($added, '-o wan0 '), str_contains($added, '-o ppp0 ')]);
$check('rules removed after a job', $clean, chains());

exec('rm -rf ' . escapeshellarg(UI_CONF_DIR));
if ($failed) {
  exit(1);
}
echo "test rules: ok\n";
