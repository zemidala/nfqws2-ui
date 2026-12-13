<?php
// Server section: checking list entries.
// Loaded by api.php (see LIB there), never opened directly.
defined('API_FILE') || exit;

// ---------- проверка списков ----------

function validCidr(string $s): bool
{
  [$ip, $bits] = array_pad(explode('/', $s, 2), 2, null);
  $bin = @inet_pton($ip);
  if ($bin === false) {
    return false;
  }
  return $bits === null || (preg_match('/^\d+$/', $bits) && (int)$bits <= strlen($bin) * 8);
}

// Замечания по строкам списка: line — номер строки с 0; fix — чем заменить (строка) или null — удалить
// A line nfqws2 skips is turned into a comment by the fix: nothing changes for nfqws2 and the line stays in the file
function lintList(string $name, string $content): array
{
  $lines = explode("\n", $content);
  $sample = [];
  foreach ($lines as $l) {
    if (($e = listEntry($l)) !== null && count($sample) < 200) {
      $sample[] = $e;
    } elseif (count($sample) >= 200) {
      break;
    }
  }
  $isIp = listKind($name, $sample) === 'ip';
  $issues = [];
  $seen = [];
  $domains = [];
  foreach ($lines as $i => $rawLine) {
    $t = listEntry($rawLine);
    if ($t === null) {
      continue;
    }
    $key = strtolower($t);
    if ($isIp) {
      if (!validCidr($t)) {
        $issues[] = ['line' => $i, 'level' => 'error', 'fix' => '# ' . trim($rawLine), 'msg' => (preg_match('/^[0-9a-f.:]+-[0-9a-f.:]+$/i', $t)
          ? 'Диапазоны nfqws2 не понимает — запишите подсетью (1.2.3.0/24)' : 'Не IP-адрес и не подсеть') . ': nfqws2 пропускает эту строку'];
        continue;
      }
    } else {
      $d = ltrim($key, '^!');
      if (str_contains($d, '*')) {
        $fix = preg_replace('/^\*\.?/', '', $d);
        $issues[] = ['line' => $i, 'level' => 'error', 'fix' => validHost($fix) ? $fix : null,
          'msg' => '«*» nfqws2 не поддерживает — запись не работает. Поддомены учитываются автоматически' . (validHost($fix) ? ", достаточно «{$fix}»" : '')];
        continue;
      }
      if (str_contains($d, '/')) {
        $issues[] = ['line' => $i, 'level' => 'error', 'fix' => cleanHost($d), 'msg' => 'Нужно только имя сайта, без http:// и пути'];
        continue;
      }
      if (!validHost($d)) {
        $issues[] = ['line' => $i, 'level' => 'error', 'fix' => '# ' . trim($rawLine), 'msg' => 'Некорректное имя сайта: nfqws2 его не найдёт'];
        continue;
      }
      if (!str_contains('^!', $key[0])) {
        $domains[$d] = $domains[$d] ?? $i;
      }
    }
    if (isset($seen[$key])) {
      $issues[] = ['line' => $i, 'level' => 'warning', 'fix' => null, 'msg' => 'Повтор строки ' . ($seen[$key] + 1)];
      continue;
    }
    $seen[$key] = $i;
  }
  if (!$isIp) {
    foreach ($domains as $d => $i) {
      $d = (string)$d;
      $parent = $d;
      while (($dot = strpos($parent, '.')) !== false && strpos($parent, '.', $dot + 1) !== false) {
        $parent = substr($parent, $dot + 1);
        if (isset($domains[$parent])) {
          $issues[] = ['line' => $i, 'level' => 'info', 'fix' => null, 'msg' => "Лишняя: уже покрыта записью «{$parent}» (строка " . ($domains[$parent] + 1) . ')'];
          break;
        }
      }
    }
  }
  usort($issues, fn($a, $b) => $a['line'] - $b['line']);
  return $issues;
}

function listProblems(string $path): array
{
  if (!is_file($path) || filesize($path) > 1048576) {
    return ['error' => 0, 'warning' => 0, 'info' => 0];
  }
  // вид списка зависит и от того, как его подключает конфиг
  return cached('listlint-' . basename($path), [$path, CONF_FILE], function () use ($path) {
    $c = ['error' => 0, 'warning' => 0, 'info' => 0];
    foreach (listIssues($path) as $x) {
      $c[$x['level']]++;
    }
    return $c;
  });
}

function listIssues(string $path): array
{
  return cached('listissues-' . md5($path), [$path, CONF_FILE], fn() => lintList(basename($path), (string)@file_get_contents($path)));
}
