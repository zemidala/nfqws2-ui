<?php
// A rename alone needs no restart; a launch without the built-in exclude profile asks for one.
const REQUEST_BATCH = 'test';
define('API_FILE', __FILE__);
define('ROOT', sys_get_temp_dir() . '/nfqws-ui-names-' . bin2hex(random_bytes(6)));
define('CONF_DIR', ROOT . '/etc/nfqws2');
define('CONF_FILE', CONF_DIR . '/nfqws2.conf');
define('LISTS_DIR', CONF_DIR . '/lists');
define('HIST_DIR', CONF_DIR . '/.history');
define('UI_CONF_DIR', ROOT . '/etc/nfqws-ui');
define('UI_SETTINGS', UI_CONF_DIR . '/settings.json');
define('CACHE_DIR', ROOT . '/tmp/cache');
function luaFiles(): array { return []; }
require __DIR__ . '/../../src/www/lib/snapshots.php';
require __DIR__ . '/../../src/www/lib/conf.php';
require __DIR__ . '/../../src/www/lib/state.php';

$conf = fn($name, $ports = '80,443') => "TCP_PORTS=$ports\nNFQWS_ARGS_CUSTOM=\"--name=$name --filter-tcp=443 --payload=tls_client_hello\n--new=second --filter-udp=443\"\n";
$write = function (string $text, int $mtime) {
  file_put_contents(CONF_FILE, $text);
  touch(CONF_FILE, $mtime);
  clearstatcache();
};
mkdir(LISTS_DIR, 0700, true);
mkdir(CACHE_DIR, 0700, true);
try {
  $t = time();
  $proc = ['started' => $t];
  $write($conf('old'), $t - 100);
  if (restartNeeded($proc)) {
    throw new RuntimeException('Nothing changed after the start');
  }
  $write($conf('old'), $t + 20);
  if (restartNeeded($proc)) {
    throw new RuntimeException('The same text written again is no change');
  }
  $write($conf('new'), $t + 30);
  if (restartNeeded($proc)) {
    throw new RuntimeException('A rename right after the opening quote needs no restart');
  }
  $write(str_replace('--new=second', '--new=third', $conf('')), $t + 35);
  if (restartNeeded($proc)) {
    throw new RuntimeException('Removing a name or renaming through --new=… needs no restart');
  }
  $write($conf('new', '80,443,853'), $t + 40);
  if (!restartNeeded($proc)) {
    throw new RuntimeException('Ports are not in the profile arguments, but they need a restart');
  }
  $write("TCP_PORTS=80\n# x\nTCP_PORTS=443\n", $t - 100);
  $p2 = ['started' => $t + 1000];
  restartNeeded($p2);
  $write("TCP_PORTS=80\n# x TCP_PORTS=443\n", $t + 1100);
  if (!restartNeeded($p2)) {
    throw new RuntimeException('A comment line is not a space: the values differ');
  }

  // Started with B, then A was put back before the interface looked: what ran is unknown.
  $p3 = ['started' => $t + 2000];
  $write($conf('old'), $t + 2050);
  if (!restartNeeded($p3)) {
    throw new RuntimeException('Without the config remembered at the start, ask for a restart as before');
  }
  // A change a second after the start must not be remembered as the start config.
  $p5 = ['started' => $t + 4000];
  $write($conf('old', '80'), $t + 4001);
  restartNeeded($p5);
  $write($conf('new', '80'), $t + 4010);
  if (!restartNeeded($p5)) {
    throw new RuntimeException('A config written after the start is not the start config');
  }

  // Two launches in the same second: the second one must not take the first one's config.
  $a = ['started' => $t + 6000, 'pid' => 100];
  $write($conf('old', '80'), $t + 5900);
  restartNeeded($a);
  $b = ['started' => $t + 6000, 'pid' => 101];
  $write($conf('old', '443'), $t + 5950);
  restartNeeded($b);
  $write($conf('new', '80'), $t + 6100);
  if (!restartNeeded($b)) {
    throw new RuntimeException('The config remembered for another process is not this one');
  }

  // Removing the only name of NFQWS_ARGS_UDP removes the whole UDP profile.
  $p6 = ['started' => $t + 5000];
  $write("NFQWS_ARGS_UDP=\"--name=x\"\n", $t + 4900);
  restartNeeded($p6);
  $write("NFQWS_ARGS_UDP=\"\"\n", $t + 5010);
  if (!restartNeeded($p6)) {
    throw new RuntimeException('A profile that disappears with its name needs a restart');
  }

  $write("if true; then\nTCP_PORTS=80\nfi\n", $t + 2500);
  $p4 = ['started' => $t + 3000];
  restartNeeded($p4);
  $write("if true; then\nTCP_PORTS=80\nfi\n#\n", $t + 3100);
  if (!restartNeeded($p4)) {
    throw new RuntimeException('A config the parser does not understand is never called unchanged');
  }

  $exp = [['source' => 'NFQWS_ARGS_CUSTOM', 'part' => 1, 'tokens' => ['--filter-tcp=443', '--name=new']],
    ['builtin' => 'exclude', 'tokens' => ['--hostlist-domains=@&()', '--hostlist=/x/exclude.list']]];
  if (!staleInit($exp, [['args' => ['--filter-tcp=443', '--name=old']]])
    || staleInit($exp, [['args' => ['--filter-tcp=443']], ['args' => $exp[1]['tokens']]])
    || staleInit([$exp[0]], [['args' => ['--filter-tcp=443']]])
    || staleInit($exp, [['args' => ['--filter-tcp=80']]])) {
    throw new RuntimeException('Only a launch that lacks just the built-in exclude profile is a stale script');
  }
  $full = [['--name=new', '--filter-tcp=443'], ['--filter-udp=443', '--payload=all']];
  if (cmdlineFill([['--name=old', '--filter-tcp=443'], ['--filter-udp=4']], $full) !== $full) {
    throw new RuntimeException('A rename must not break filling in a cut command line');
  }
  if (cmdlineFill([['--filter-tcp=80', '--name=ol']], [['--filter-tcp=8080', '--name=new']]) !== null) {
    throw new RuntimeException('Only the last, cut argument may be compared by its beginning');
  }
  if (cmdlineFill([['--filter-tcp=443', '--payl']], [['--name=x', '--filter-tcp=443', '--payload=tls_client_hello']]) === null
    || cmdlineFill([['--filter-tcp=443', '--payload=tls_client_hello', '--ne']], [['--filter-tcp=443', '--payload=tls_client_hello'], ['--filter-udp=443']]) === null) {
    throw new RuntimeException('A cut argument and a cut --new still fill the command line');
  }
  if (cmdlineFill([['--filter-tcp=80']], [['--filter-tcp=8080']], true) !== null
    || cmdlineFill([['--filter-tcp=8080']], [['--filter-tcp=8080', '--payload=all']], true) === null) {
    throw new RuntimeException('A last argument read in full is compared in full');
  }
  if (noName(['--a', '--name=x', '--b']) !== ['--a', '--b']) {
    throw new RuntimeException('Drop names from the arguments');
  }
} finally {
  exec('rm -rf ' . escapeshellarg(ROOT));
}
echo "ok: a rename needs no restart, a stale launch script is recognised\n";
