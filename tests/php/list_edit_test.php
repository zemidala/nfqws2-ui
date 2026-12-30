<?php
define('API_FILE', __FILE__);
require __DIR__ . '/../../src/www/lib/lists.php';
function fail(string $msg, int $code = 400): void { throw new RuntimeException($msg, $code); }
function configWriteLock() { return true; }
function writeLocked(string $path, string $content, string $note, ?string $expected): bool
{
  $GLOBALS['writes']++;
  if ($add = array_shift($GLOBALS['outside'])) {
    file_put_contents($path, $add, FILE_APPEND);
  }
  if ($GLOBALS['full'] || ($expected !== null && md5_file($path) !== $expected)) {
    return false;
  }
  return file_put_contents($path, $content . "\n") !== false;
}

$path = tempnam(sys_get_temp_dir(), 'nfquiedit');
$add = fn(string $x) => fn(array $lines): array => in_array($x, $lines, true) ? [$lines, '', 0] : [[...$lines, $x], 'add', 1];
try {
  $cases = [
    [[], false, 0, 1, "a\nnew\n"],
    [["b\n"], false, 0, 2, "a\nb\nnew\n"],
    [["b\n", "c\n"], false, 0, 3, "a\nb\nc\nnew\n"],
    [["b\n", "c\n", "d\n"], false, 500, 3, "a\nb\nc\nd\n"],
    [[], true, 500, 1, "a\n"],
    [["new\n"], false, 0, 1, "a\nnew\n"],
  ];
  foreach ($cases as $i => [$outside, $full, $code, $expected, $content]) {
    $writes = 0;
    file_put_contents($path, "a\n");
    $got = 0;
    try {
      $changed = listEdit($path, $add('new'));
    } catch (RuntimeException $e) {
      $got = $e->getCode();
    }
    if ($got !== $code || $writes !== $expected || file_get_contents($path) !== $content) {
      throw new LogicException("Case $i: code $got, writes $writes, content " . json_encode(file_get_contents($path)));
    }
  }
  if ($changed !== 0) {
    throw new LogicException('A site added meanwhile must not be reported as added now');
  }
  $outside = [];
  $full = false;
  unlink($path);
  try {
    listEdit($path, $add('new'));
    throw new LogicException('A missing list must be refused');
  } catch (RuntimeException $e) {
    if ($e->getCode() !== 404 || is_file($path)) {
      throw $e;
    }
  }
  if (listEdit($path, $add('new'), true) !== 1 || file_get_contents($path) !== "new\n") {
    throw new LogicException('A missing list must be created when asked');
  }
} finally {
  @unlink($path);
}
echo "ok: list edits keep what was added meanwhile\n";
