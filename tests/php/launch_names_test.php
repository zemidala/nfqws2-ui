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
function luaFiles(): array { return []; }
require __DIR__ . '/../../src/www/lib/snapshots.php';
require __DIR__ . '/../../src/www/lib/conf.php';
require __DIR__ . '/../../src/www/lib/state.php';

$conf = fn($name, $ports = '80,443') => "TCP_PORTS=$ports\nNFQWS_ARGS_CUSTOM=\"--filter-tcp=443 --name=$name --payload=tls_client_hello\n--new=second --filter-udp=443\"\n";
mkdir(LISTS_DIR, 0700, true);
try {
  $t = time();
  file_put_contents(CONF_FILE, $conf('old'));
  touch(CONF_FILE, $t - 100);
  historyScan('auto');
  $proc = ['started' => $t + 10];
  if (restartNeeded($proc)) {
    throw new RuntimeException('Nothing changed after the start');
  }
  touch(CONF_FILE, $t + 20);
  historyScan('auto');
  if (restartNeeded($proc)) {
    throw new RuntimeException('The same text written again is no change');
  }

  file_put_contents(CONF_FILE, $conf('new'));
  touch(CONF_FILE, $t + 30);
  historyScan('auto');
  if (restartNeeded($proc) || !confNamesOnly($proc)) {
    throw new RuntimeException('A renamed profile must not ask for a restart');
  }

  file_put_contents(CONF_FILE, str_replace('--new=second', '--new=third', $conf('new')));
  touch(CONF_FILE, $t + 35);
  historyScan('auto');
  if (restartNeeded($proc)) {
    throw new RuntimeException('A name given with --new=… is a name too');
  }

  file_put_contents(CONF_FILE, $conf('new', '80,443,853'));
  touch(CONF_FILE, $t + 40);
  historyScan('auto');
  if (!restartNeeded($proc)) {
    throw new RuntimeException('Ports are not in the profile arguments, but they need a restart');
  }

  file_put_contents(CONF_FILE, $conf('old'));
  touch(CONF_FILE, $t + 50);
  historyScan('auto');
  if (!restartNeeded(['started' => $t - 50])) {
    throw new RuntimeException('History started after the launch: the config at the start is unknown, ask for a restart');
  }

  $exp = [['source' => 'NFQWS_ARGS_CUSTOM', 'part' => 1, 'tokens' => ['--filter-tcp=443', '--name=new']],
    ['builtin' => 'exclude', 'tokens' => ['--hostlist-domains=@&()', '--hostlist=/x/exclude.list']]];
  if (!staleInit($exp, [['args' => ['--filter-tcp=443', '--name=old']]])
    || staleInit($exp, [['args' => ['--filter-tcp=443']], ['args' => $exp[1]['tokens']]])
    || staleInit([$exp[0]], [['args' => ['--filter-tcp=443']]])
    || staleInit($exp, [['args' => ['--filter-tcp=80']]])) {
    throw new RuntimeException('Only a launch that lacks just the built-in exclude profile is a stale script');
  }
  if (noName(['--a', '--name=x', '--b']) !== ['--a', '--b']) {
    throw new RuntimeException('Drop names from the arguments');
  }
} finally {
  exec('rm -rf ' . escapeshellarg(ROOT));
}
echo "ok: a rename needs no restart, a stale launch script is recognised\n";
