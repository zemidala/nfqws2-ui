<?php
$dir = sys_get_temp_dir() . '/lua-shadowed-' . getmypid();
define('API_FILE', __FILE__);
define('LUA_DIR', $dir);
require __DIR__ . '/../../src/www/lib/conf.php';
require __DIR__ . '/../../src/www/lib/lint.php';

mkdir($dir);
register_shutdown_function(function () use ($dir) {
  array_map('unlink', glob("$dir/*"));
  rmdir($dir);
});
$put = function (string $name, ?string $plain, ?string $packed) use ($dir) {
  if ($plain !== null) {
    file_put_contents("$dir/$name", $plain);
  }
  if ($packed !== null) {
    file_put_contents("$dir/$name.gz", gzencode($packed));
  }
};
$put('old.lua', 'return 1', 'return 2');
$put('odd$(id).lua', 'return 1', 'return 2');
$put('same.lua', 'return 1', 'return 1');
$put('own.lua', 'return 1', null);
$put('packed.lua', null, 'return 1');
$put('unused.lua', 'return 1', 'return 2');
$put('empty.lua', '', 'return 2');
file_put_contents("$dir/broken.lua", 'return 1');
file_put_contents("$dir/broken.lua.gz", '');
file_put_contents("$dir/cut.lua", 'return 1');
file_put_contents("$dir/cut.lua.gz", substr(gzencode(implode("\n", range(1, 4000))), 0, 3000));
file_put_contents("$dir/text.lua", 'return 1');
file_put_contents("$dir/text.lua.gz", 'this is not an archive at all');

$check = function (string $what, array $files, array $want) use ($dir) {
  $got = luaShadowed(implode("\n   ", array_map(fn($f) => "--lua-init=@$f", $files)) . ' --blob=x:@/y.bin');
  if ($got !== $want) {
    throw new RuntimeException("$what: got " . json_encode($got));
  }
};
$check('differs from the package', ["$dir/old.lua"], ["$dir/old.lua"]);
$check('a name the shell would run', ["$dir/odd$(id).lua"], []);
$check('the same content', ["$dir/same.lua"], []);
$check('no packed file', ["$dir/own.lua"], []);
$check('only the packed file', ["$dir/packed.lua"], []);
$check('an empty plain file', ["$dir/empty.lua"], ["$dir/empty.lua"]);
$check('a damaged packed file', ["$dir/broken.lua"], []);
$check('a truncated packed file', ["$dir/cut.lua"], []);
$check('not an archive', ["$dir/text.lua"], []);
$check('the same folder written differently', ["$dir/./old.lua", "$dir//old.lua"], ["$dir/old.lua"]);
$check('the packed file is named directly', ["$dir/old.lua.gz"], []);
$check('another folder', ['/nowhere/old.lua'], []);
$check('named twice, unused stays silent', ["$dir/old.lua", "$dir/same.lua", "$dir/old.lua"], ["$dir/old.lua"]);
$check('nothing is loaded', [], []);
echo "ok\n";
