<?php
define('API_FILE', __FILE__);
const UI_VERSION = 'test';
$dir = sys_get_temp_dir() . '/nfqws-ui-comm-' . bin2hex(random_bytes(6));
mkdir($dir, 0700);
$port = random_int(20000, 40000);
file_put_contents("$dir/router.php", '<?php
file_put_contents(__DIR__ . "/log", $_SERVER["REQUEST_URI"] . "\n", FILE_APPEND);
usleep(600000);
if ($_SERVER["REQUEST_URI"] === "/index.json") { echo json_encode(["total" => 34, "providers" => ["1" => 1, "2" => 2]]); return; }
if ($_SERVER["REQUEST_URI"] === "/data/AS7.json") { header("Content-Length: 5000"); echo "{"; return; }
if ($_SERVER["REQUEST_URI"] === "/data/AS1.json") { echo json_encode(["items" => [["id" => "a1", "asn" => 1, "proto" => "tls", "steps" => ["--lua-desync=fake"]]]]); return; }
http_response_code($_SERVER["REQUEST_URI"] === "/data/AS5.json" ? 500 : 404);');
$src = file_get_contents(__DIR__ . '/../../src/www/lib/picks.php');
$src = str_replace(["'https://raw.githubusercontent.com/zemidala/nfqws2-strategies/main/'", "'/tmp/nfqws-ui-community"], ["'http://127.0.0.1:$port/'", "'$dir/community"], $src, $n);
if ($n !== 3) {
  throw new RuntimeException('The base address or its files moved');
}
file_put_contents("$dir/picks.php", $src);
function validHost(string $h): bool { return true; }
function isIp(string $h): bool { return false; }
require "$dir/picks.php";

$srv = proc_open([PHP_BINARY, '-S', "127.0.0.1:$port", "$dir/router.php"], [['file', '/dev/null', 'r'], ['file', '/dev/null', 'w'], ['file', '/dev/null', 'w']], $pipes, null, ['PHP_CLI_SERVER_WORKERS' => '4'] + getenv());
$stop = function () use (&$srv, $dir): void {
  if ($srv) {
    proc_terminate($srv);
    exec('pkill -f ' . escapeshellarg("$dir/router.php") . ' 2>/dev/null');
    proc_close($srv);
    $srv = null;
  }
};
$log = function () use ($dir): array {
  $l = is_file("$dir/log") ? file("$dir/log", FILE_IGNORE_NEW_LINES) : [];
  @unlink("$dir/log");
  sort($l);
  return $l;
};
$check = function (bool $ok, string $what): void {
  if (!$ok) {
    throw new RuntimeException($what);
  }
};
try {
  for ($i = 0; $i < 50 && !($s = @fsockopen('127.0.0.1', $port)); $i++) {
    usleep(100000);
  }
  fclose($s);
  $t = microtime(true);
  [$d, $idx] = communityPage(1, false);
  $took = microtime(true) - $t;
  $check(count($d['items']) === 1 && $d['error'] === null && $idx['total'] === 34 && $idx['providers'] === 2, 'The base and its summary');
  $check($log() === ['/data/AS1.json', '/index.json'], 'Two files are requested');
  for ($i = 0; $i < 6 && $took >= 1.1; $i++) {
    $t = microtime(true);
    communityPage(1, true);
    $took = microtime(true) - $t;
  }
  $log();
  $check($took < 1.1, "The files are requested together, took $took");
  [$d] = communityPage(1, false);
  $check(count($d['items']) === 1 && $log() === [], 'A saved base needs no requests');
  communityPage(1, true);
  $check(count($log()) === 2, 'A forced refresh asks for both files');
  [$d, $idx] = communityPage(9, false);
  $check($d['items'] === [] && $d['error'] === null && $idx['total'] === 34, 'No file for the provider is not an error');
  $log();
  [$d] = communityPage(1, false);
  $check(count($d['items']) === 1 && $log() === ['/data/AS1.json'], 'A fresh summary is not requested again');
  [$code, $body, $err] = communityFetch('data/AS7.json');
  $check($code === 0 && $body === '' && $err !== '', 'A cut-off download is a failure, not an answer');
  $log();
  @unlink("$dir/community-index.json");
  [$d] = communityPage(5, false);
  $check($d['error'] === 'GitHub ответил 500', 'A server error is shown');
  $log();
  @unlink("$dir/community-index.json");
  [$d, $idx] = communityPage(5, false);
  $check($d['error'] !== null && $idx === null && $log() === [], 'After a failure the page does not wait for GitHub again');
  $check(communityPage(0, false)[0]['items'] === [] && $log() === ['/index.json'], 'Without a provider only the summary is requested');
  $stop();
  $t = microtime(true);
  [$d, $idx] = communityPage(1, true);
  $took = microtime(true) - $t;
  $check($d['error'] !== '' && $d['error'] !== null && $took >= 3 && $took < 5, "No connection: one more try, then the reason, took $took");
  $check($idx['total'] === 34, 'The saved summary stays');
} finally {
  $stop();
  array_map('unlink', glob("$dir/*"));
  rmdir($dir);
}
echo "ok: the community base and its summary are fetched together\n";
