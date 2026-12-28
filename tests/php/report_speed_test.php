<?php
define('API_FILE', __FILE__);
function ldate(string $f, ?int $ts = null): string { return gmdate($f, $ts ?? time()); }
$_SERVER['REQUEST_TIME_FLOAT'] = microtime(true) - 0.2;
require __DIR__ . '/../../src/www/lib/core.php';
require __DIR__ . '/../../src/www/lib/report.php';

set_error_handler(function (int $n, string $s) {
  throw new RuntimeException($s);
});

function check(bool $ok, string $what): void
{
  if (!$ok) {
    throw new RuntimeException($what);
  }
}

tookPart('rest');
timed('lists', function () {
  usleep(60000);
  timed('rules', fn() => usleep(120000));
  usleep(30000);
});
try {
  timed('conf', function () {
    usleep(20000);
    throw new LogicException('x');
  });
} catch (LogicException) {
}
usleep(10000);
$t = tookPart();
check($t['php'] >= 200 && $t['php'] < 300, 'the start of PHP counts from the request: ' . json_encode($t));
check($t['rules'] >= 120 && $t['rules'] < 170, 'a nested part keeps its own time: ' . json_encode($t));
check($t['lists'] >= 90 && $t['lists'] < 120 + 50, 'the outer part does not count the nested one: ' . json_encode($t));
check($t['conf'] >= 20 && $t['rest'] >= 10 && $t['rest'] < 60, 'an exception returns to the outer part: ' . json_encode($t));
$all = (microtime(true) - $_SERVER['REQUEST_TIME_FLOAT']) * 1000;
check(abs(array_sum($t) - $all) < 20, 'the parts add up to the whole');

$full = ['start' => 400, 'session' => 1300, 'state' => 11400, 'drawn' => 11800, 'ago' => 60000, 'page' => 'over',
  'took' => ['php' => 400, 'conf' => 600, 'rules' => 6800, 'lists' => 1700, 'lint' => 20, 'rest' => 180, 'evil' => 5],
  'reqs' => [['cmd' => 'session', 'ms' => 900, 'wait' => 0, 'srv' => 700, 'end' => ''], ['cmd' => 'state', 'ms' => 10100, 'wait' => 60, 'srv' => 9700, 'end' => ''],
    ['cmd' => 'update_check', 'ms' => 3200, 'wait' => 0, 'end' => 'open'], ['cmd' => "x\n== Сервис ==", 'ms' => 99999], 'junk']];
$l = speedLines($full);
$text = implode("\n", $l);
check(str_contains($l[0], 'открытие страницы (over) в ' . ldate('d.m H:i:s', $_SERVER['REQUEST_TIME'] - 60) . ':') && str_contains($l[0], ': 11,80 с (файлы страницы 0,40 · проверка входа 0,90 · состояние 10,10 · показ страницы 0,40)'), $l[0]);
check($l[1] === 'состояние на роутере: 9,70 с (правила перехвата 6,80 · списки 1,70 · конфиг и профили 0,60 · загрузка кода 0,40 · остальное 0,20)', $l[1]);
check(str_contains($text, "  state 10,10 с (работа роутера 9,70 · ждал очереди 0,06)\n  update_check 3,20 с (ещё идёт)\n  session 0,90 с (работа роутера 0,70)"), $text);
check(!str_contains($text, 'Сервис') && !str_contains($text, 'evil'), 'only known names get into the report');

check(str_starts_with(speedLines([])[0], 'нет данных'), 'a page of the previous version sends nothing');
check(str_contains(speedLines(['start' => 300, 'session' => 500, 'state' => null, 'drawn' => null])[0], 'не закончено, дальше — состояние (файлы страницы 0,30 · проверка входа 0,20)'), 'an unfinished opening');
check(str_contains(speedLines(['login' => true, 'start' => 0, 'session' => 200, 'state' => 900, 'drawn' => 1000])[0], 'после ввода пароля: 1,00 с (проверка входа 0,20 · состояние 0,70 · показ страницы 0,10)'), 'after the password');
speedLines(['start' => 'x', 'took' => 5, 'reqs' => 'y']);
speedLines(['start' => -5, 'session' => 1e30, 'state' => [], 'took' => 'z', 'page' => ['a'], 'reqs' => [['cmd' => ['q'], 'ms' => 1], ['cmd' => 'a', 'ms' => 1, 'end' => ['b']]]]);
check(str_contains(speedLines(['ago' => 5 * 3600000] + $full)[0], ldate('d.m H:i:s', $_SERVER['REQUEST_TIME'] - 5 * 3600)), 'a tab opened hours ago');
check(str_contains(speedLines(['start' => 104, 'session' => 208, 'state' => 312, 'drawn' => 416])[0], ': 0,42 с (файлы страницы 0,10 · проверка входа 0,11 · состояние 0,10 · показ страницы 0,11)'), 'the shown parts add up to the shown whole');
$eq = speedLines(['took' => array_fill_keys(array_keys(SPEED_PARTS), 104)] + $full)[1];
preg_match_all('/ (\d+),(\d\d)(?= ·|\))/', $eq, $m);
check(str_contains($eq, ': 0,83 с (') && array_sum($m[2]) === 83, "the router's parts add up too: $eq");
check(str_contains(speedLines(['start' => 300, 'session' => 500, 'state' => 900, 'left' => true])[0], 'дальше — показ страницы, но страницу сменили раньше'), 'left before the end');
check(!str_contains(implode('', speedLines(['page' => "over\n", 'reqs' => [['cmd' => "state\n", 'ms' => 5]]] + $full)), "\n"), 'no line breaks from the browser');
echo "ok: the report shows where the time went\n";
