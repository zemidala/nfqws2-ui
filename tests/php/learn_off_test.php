<?php
define('API_FILE', __FILE__);
define('CONF_DIR', sys_get_temp_dir() . '/nfqws-ui-learnoff');
define('UI_CONF_DIR', CONF_DIR);
const ARG_VARS = ['NFQWS_BASE_ARGS', 'NFQWS_ARGS_CUSTOM', 'NFQWS_ARGS'];
require __DIR__ . '/../../src/www/lib/conf.php';
require __DIR__ . '/../../src/www/lib/fixes.php';
require __DIR__ . '/../../src/www/lib/learn.php';

function fail(string $msg, int $code = 400): void { throw new RuntimeException($msg, $code); }

$text = <<<'CONF'
# learn is described here: --lua-desync=learn
NFQWS_BASE_ARGS="--lua-init=@/lua/zapret-auto.lua --lua-init=@/lua/nfqws-ui.lua"
NFQWS_ARGS="--filter-tcp=443
            --payload=all
            --in-range=-s34228
            --lua-desync=learn:fails=2:nld=2
            --in-range=x
            --payload=tls_client_hello
            --lua-desync=fake:blob=learn:strategy=1"
NFQWS_ARGS_CUSTOM="--name=one --filter-tcp=80 --lua-desync=learn --lua-desync=pass:strategy=1
                   --new=two --filter-tcp=81 --lua-desync=circular:fails=3 --lua-desync=pass:strategy=1
                   --new --name=three --filter-tcp=82 --lua-desync=learn:key=x --lua-desync=pass:strategy=1"
CONF;
$swap = fn(array $pairs) => str_replace(array_keys($pairs), array_values($pairs), $text);
$main = ['--lua-desync=learn:fails=2:nld=2' => '--lua-desync=circular:fails=2:nld=2'];
$one = ['--filter-tcp=80 --lua-desync=learn ' => '--filter-tcp=80 --lua-desync=circular '];
$three = ['--lua-desync=learn:key=x' => '--lua-desync=circular:key=x'];

$cases = [
  'everywhere: every learn, the comment, the module and the ranges stay' => [learnOff($text), $swap($main + $one + $three)],
  'a standard profile alone' => [learnOff($text, 'NFQWS_ARGS'), $swap($main)],
  'the first own profile alone' => [learnOff($text, 'NFQWS_ARGS_CUSTOM', 1), $swap($one)],
  'the third own profile alone' => [learnOff($text, 'NFQWS_ARGS_CUSTOM', 3), $swap($three)],
  'a profile without learn' => [learnOff($text, 'NFQWS_ARGS_CUSTOM', 2), null],
  'switched off twice' => [learnOff(learnOff($text)), null],
];
foreach ($cases as $name => [$got, $want]) {
  if ($got !== $want) {
    throw new RuntimeException("$name:\n" . var_export($got, true));
  }
}
foreach (['NFQWS_BASE_ARGS', 'PATH'] as $var) {
  try {
    learnOff($text, $var);
  } catch (RuntimeException $e) {
    continue;
  }
  throw new RuntimeException("$var accepted");
}
echo "ok\n";
