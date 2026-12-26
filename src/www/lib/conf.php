<?php
// Server section: the config file, ports, profiles.
// Loaded by api.php (see LIB there), never opened directly.
defined('API_FILE') || exit;

// ================= конфиг =================

function tokens(string $s): array
{
  // «\» в конце строки — перенос значения по строкам, оболочка его убирает; параметром он не является.
  // «\» с пробелами после него оболочка отдаёт nfqws2 отдельным аргументом «\» — он ничего не значит, и для
  // интерфейса это тоже перенос (иначе «\» попадал в пересобранные профили и сохранение отказывало)
  $s = trim(preg_replace('/\\\\[ \t]*\r?\n/', ' ', $s));
  return $s === '' ? [] : preg_split('/\s+/', $s);
}

// Значения переменных так, как их видит init-скрипт (через sh)
function confValues(string $file = CONF_FILE): array
{
  $names = array_merge(CONF_VARS, ['MODE_AUTO', 'NFQUEUE_NUM', 'USER']);
  $cmd = '. ' . escapeshellarg($file) . ' >/dev/null 2>&1; for v in '
    . implode(' ', array_map(fn($n) => "\"\$$n\"", $names)) . "; do printf '%s\\001' \"\$v\"; done";
  $vals = explode("\x01", shell_exec('sh -c ' . escapeshellarg($cmd)) ?? '');
  $r = [];
  foreach ($names as $i => $n) {
    $r[$n] = $vals[$i] ?? '';
  }
  return $r;
}

// Read assignments in order so a reference sees the previous value. Never source a draft.
function confParse(string $text, ?int &$errorLine = null, bool $all = false): ?array
{
  $ref = '\$(?:[A-Za-z_]\w*+|\{[A-Za-z_]\w*(?::?-[A-Za-z0-9_.,:/-]*)?\})';
  $escape = '\\\\[\s\S]';
  $bare = <<<'RE'
[^ \t\r\n'"\\$\x60;|&<>()\x7e]++
RE;
  $double = '(?:[^"\\\\$\x60]++|' . $escape . '|' . $ref . ')';
  $word = "(?:'[^']*'|\"$double*+\"|$escape|$ref|$bare)*+";
  $line = "~\G[ \t]*(?:(?:export[ \t]+)?(?<name>[A-Za-z_]\w*)=(?<value>$word)(?:[ \t]*;[ \t]*|[ \t]+)?(?:#[^\n]*)?|#[^\n]*)?[ \t]*(?:\n|$)~";
  $values = [];
  for ($pos = 0, $len = strlen($text); $pos < $len; $pos += strlen($m[0])) {
    if (!preg_match($line, $text, $m, PREG_UNMATCHED_AS_NULL, $pos) || str_contains($m[0], "\0")) {
      $errorLine = 1 + substr_count(substr($text, 0, $pos), "\n");
      return null;
    }
    if ($m['name'] === null) {
      continue;
    }
    $expand = function ($ref) use ($values) {
      $name = trim(substr($ref, 1), '{}');
      if (!str_contains($name, '-')) {
        return $values[$name] ?? '';
      }
      [$key, $default] = explode('-', $name, 2);
      $empty = str_ends_with($key, ':');
      $value = $values[rtrim($key, ':')] ?? null;
      return $value === null || ($empty && $value === '') ? $default : $value;
    };
    $values[$m['name']] = preg_replace_callback("~'[^']*'|\"$double*+\"|$escape|$ref~", function ($part) use ($expand, $escape, $ref) {
      $v = $part[0];
      if ($v[0] === "'") {
        return substr($v, 1, -1);
      }
      if ($v[0] === '"') {
        return preg_replace_callback("~$escape|$ref~", function ($m) use ($expand) {
          $v = $m[0];
          if ($v[0] === '$') {
            return $expand($v);
          }
          return $v[1] === "\n" ? '' : (str_contains('"\\' . '$' . chr(96), $v[1]) ? $v[1] : $v);
        }, substr($v, 1, -1));
      }
      return $v[0] === '$' ? $expand($v) : ($v[1] === "\n" ? '' : $v[1]);
    }, $m['value']);
  }
  if ($all) {
    return $values;
  }
  $names = array_fill_keys(array_merge(CONF_VARS, ['MODE_AUTO', 'NFQUEUE_NUM', 'USER']), '');
  return array_intersect_key($values, $names) + $names;
}

// Names the profiles pass as values (blob=…, seqovl_pattern=…) — to tell a declared blob that nothing uses.
// From the values the shell gives (several assignments and $VAR inside are joined, comments outside the quotes are gone);
// a comment inside the quotes — from «#» to the end of its line — does not count
function blobsUsed(): array
{
  $exp = confValues();
  $used = [];
  foreach (ARG_VARS as $v) {
    if ($v === 'NFQWS_BASE_ARGS') {
      continue;
    }
    foreach (explode("\n", $exp[$v] ?? '') as $line) {
      foreach (tokens($line) as $t) {
        if ($t[0] === '#') {
          break;
        }
        preg_match_all('/=([A-Za-z0-9_.-]+)/', $t, $m);
        foreach ($m[1] as $name) {
          $used[$name] = true;
        }
      }
    }
  }
  return array_map('strval', array_keys($used));   // PHP turns numeric keys into numbers
}

const CONF_ASSIGN = <<<'RE'
~^[ \t]*(?:export[ \t]+)?([A-Z_][A-Z0-9_]*)=((?:"(?:[^"\\]++|\\[\s\S])*+"|'[^']*'|\\[\s\S]|[^ \t\r\n;'"\\]++)*+)~m
RE;

// Token offsets are relative to the inside of a single pair of quotes.
function confQuotedValue(string $value): ?string
{
  $quoted = <<<'RE'
~^(?:"(?:[^"\\]++|\\[\s\S])*+"|'[^']*')$~D
RE;
  return preg_match($quoted, $value) ? substr($value, 1, -1) : null;
}

// Keep references as written in the last assignment for the form.
function confRawVars(string $text): array
{
  $r = [];
  preg_match_all(CONF_ASSIGN, $text, $m, PREG_SET_ORDER);
  foreach ($m as $x) {
    $r[$x[1]] = confQuotedValue($x[2]) ?? $x[2];
  }
  return $r;
}

// «Оформить» в «Конфиге целиком»: меняются только пробелы и переносы. У многострочных значений в кавычках —
// параметр на строку, выравнивание под кавычку, пустая строка перед --new; строка с комментарием «#» внутри
// кавычек остаётся целой (комментарий — до конца строки). Вне кавычек — без пробелов в конце строк и без
// лишних пустых строк. Если аргументы nfqws2 после этого хоть в чём-то другие — отказ (null).
function confFormat(string $text): ?string
{
  $text = str_replace(["\r\n", "\r", "\t"], ["\n", "\n", ' '], $text);
  $out = preg_replace_callback('/^([A-Z_][A-Z0-9_]*)="([^"]*)"/m', function ($m) {
    $val = $m[2];
    if (!str_contains($val, "\n") || trim($val) === '') {
      return $m[0];
    }
    $items = [];
    foreach (explode("\n", preg_replace('/\\\\[ \t]*\n/', "\n", $val)) as $line) {
      $line = trim($line);
      $code = $line;
      $comment = null;
      if (preg_match('/(^|\s)(#.*)$/', $line, $c, PREG_OFFSET_CAPTURE)) {
        $code = trim(substr($line, 0, $c[2][1]));
        $comment = $c[2][0];
      }
      foreach ($code === '' ? [] : preg_split('/\s+/', $code) as $t) {
        $items[] = $t;
      }
      if ($comment !== null) {
        $items[] = $comment;
      }
    }
    $pad = str_repeat(' ', strlen($m[1]) + 2);
    $lines = [];
    foreach ($items as $t) {
      if ($lines && isNewArg($t)) {
        $lines[] = '';
      }
      $lines[] = $t;
    }
    $body = '';
    foreach ($lines as $i => $l) {
      $body .= $i === 0 ? $l : "\n" . ($l === '' ? '' : $pad . $l);
    }
    return $m[1] . '="' . $body . '"';
  }, $text);
  $out = preg_replace('/[ ]+$/m', '', $out);
  $out = preg_replace("/\n{3,}/", "\n\n", trim($out, "\n")) . "\n";
  // проверка: те же присваивания в том же порядке (переменная может быть присвоена и дважды),
  // у каждого — те же аргументы; вне присваиваний — те же строки, кроме пустых
  $sig = function (string $s): array {
    preg_match_all('/^([A-Z_][A-Z0-9_]*)=("([^"]*)"|[^\n]*)/m', $s, $m, PREG_SET_ORDER);
    $r = array_map(fn($x) => [$x[1], tokens(isset($x[3]) && ($x[2][0] ?? '') === '"' ? $x[3] : $x[2])], $m);
    $rest = preg_replace('/^[A-Z_][A-Z0-9_]*=("[^"]*"|[^\n]*)/m', '', $s);
    $r[] = array_values(array_filter(array_map('rtrim', explode("\n", $rest)), fn($l) => $l !== ''));
    return $r;
  };
  return $sig($text) === $sig($out) ? $out : null;
}

// Replace only the last value, leaving indentation and trailing comments intact.
function confVarMatch(string $text, string $name): ?array
{
  preg_match_all(CONF_ASSIGN, $text, $matches, PREG_SET_ORDER | PREG_OFFSET_CAPTURE);
  $found = null;
  foreach ($matches as $m) {
    if ($m[1][0] === $name) {
      $found = $m[2];
    }
  }
  return $found;
}

function confSetVar(string $text, string $name, string $value): string
{
  $quoted = preg_match('/^[A-Za-z0-9_.:,\/-]*$/', $value) && !str_contains($value, "\n") && $value !== ''
    && in_array($name, ['TCP_PORTS', 'UDP_PORTS', 'IPV6_ENABLED', 'LOG_LEVEL'], true)
    ? $value : '"' . $value . '"';
  if (($m = confVarMatch($text, $name)) !== null) {
    return substr_replace($text, $quoted, $m[1], strlen($m[0]));
  }
  return rtrim($text, "\n") . "\n$name=$quoted\n";
}

// --new или --new=имя — начало следующего профиля. Имя из --new=имя переносится в профиль как --name=имя:
// для nfqws2 это одно и то же, а профиль несёт своё имя с собой (в js/core/data.js — splitParts, так же)
function isNewArg(string $a): bool
{
  return $a === '--new' || str_starts_with($a, '--new=');
}

function splitNew(array $args): array
{
  $parts = [[]];
  foreach ($args as $a) {
    if (isNewArg($a)) {
      $parts[] = strlen($a) > 6 ? ['--name=' . substr($a, 6)] : [];
    } else {
      $parts[count($parts) - 1][] = $a;
    }
  }
  return $parts;
}

function optName(string $arg): string
{
  return preg_replace('/^--([^=]+).*$/', '$1', $arg);
}

const WIN_TS_HINT = 'Включить в Windows — командная строка от имени администратора: netsh interface tcp set global timestamps=enabled';

// Шаг --lua-desync, у которого из маскировок (fooling) только tcp_ts=N
function tsOnlyFooling(string $step): bool
{
  $parts = explode(':', preg_replace('/^--lua-desync=/', '', $step));
  $ts = false;
  foreach ($parts as $p) {
    if (preg_match('/^(tcp_md5|badsum|tcp_seq=|tcp_ack=|ip_ttl=|ip6_ttl=|ip_autottl=|ip6_autottl=|tcp_flags_(set|unset)=|ip6_(hopbyhop|destopt|routing|ah)|fool=)/', $p)) {
      return false;
    }
    $ts = $ts || str_starts_with($p, 'tcp_ts=');
  }
  return $ts;
}

const SEQ_WINDOW = 999999;
const UDP_L7 = ['quic', 'dtls', 'wireguard', 'dht', 'discord', 'stun', 'utp_bt'];
const UDP_PAYLOADS = ['quic_initial', 'dtls_client_hello', 'dtls_server_hello', 'wireguard_initiation', 'wireguard_response',
  'wireguard_cookie', 'wireguard_keepalive', 'wireguard_data', 'dht', 'discord_ip_discovery', 'stun', 'utp_bt_handshake'];

function stepParams(string $step): array
{
  $parts = explode(':', preg_replace('/^--lua-desync=/', '', $step));
  $keys = [];
  foreach (array_slice($parts, 1) as $p) {
    [$k, $v] = array_pad(explode('=', $p, 2), 2, null);
    $keys[$k] = $v;
  }
  return [$parts[0], $keys];
}

function seqFakeRisk(string $step, string $l3 = ''): bool
{
  if (!str_starts_with($step, '--lua-desync=')) {
    return false;
  }
  [$fn, $k] = stepParams($step);
  if ($fn !== 'fake' || !preg_match('/^\+?0*([1-9]\d{0,8})$/', (string)($k['tcp_seq'] ?? ''), $m) || (int)$m[1] > SEQ_WINDOW) {
    return false;
  }
  $masks = ['badsum', 'tcp_md5', ...($l3 === 'ipv6' ? [] : ['ip_ttl', 'ip_autottl']), ...($l3 === 'ipv4' ? [] : ['ip6_ttl', 'ip6_autottl'])];
  foreach ($masks as $x) {
    if (array_key_exists($x, $k)) {
      return false;
    }
  }
  $ack = (int)($k['tcp_ack'] ?? 0);
  $flags = fn(string $x) => explode(',', strtolower((string)($k[$x] ?? '')));
  return (int)($k['tcp_ts'] ?? 0) >= 0 && $ack <= 0 && $ack > -65536 && (string)($k['fool'] ?? '') === ''
    && !in_array('ack', $flags('tcp_flags_unset'), true) && !array_intersect(['syn', 'rst'], $flags('tcp_flags_set'));
}

function stepPlaces(array $e, array $raw): array
{
  if (isset($e['part']) && strpbrk($raw[$e['source']] ?? '', '$`') !== false) {
    return [];
  }
  $out = [];
  $part = 1;
  foreach (tokens($raw[$e['source']] ?? '') as $i => $t) {
    if (isset($e['part']) && isNewArg($t)) {
      $part++;
    } elseif ($part === ($e['part'] ?? 1)) {
      $out[] = [$e['source'], $i, $t];
    }
  }
  foreach (isset($e['with']) ? tokens($raw[$e['with']] ?? '') : [] as $i => $t) {
    $out[] = [$e['with'], $i, $t];
  }
  return $out;
}

function seqFakeSteps(array $toks, array $places): array
{
  $tcp = $udp = false;
  $l3 = '';
  foreach ($toks as $t) {
    $tcp = $tcp || str_starts_with($t, '--filter-tcp=');
    $udp = $udp || str_starts_with($t, '--filter-udp=')
      || (str_starts_with($t, '--filter-l7=') && !array_diff(explode(',', substr($t, 12)), UDP_L7));
    $l3 = str_starts_with($t, '--filter-l3=') ? substr($t, 12) : $l3;
  }
  if ($udp && !$tcp) {
    return [];
  }
  $total = array_count_values($toks);
  $written = array_count_values(array_column($places, 2));
  $out = [];
  $next = [];
  $payload = '';
  foreach ($toks as $t) {
    if (str_starts_with($t, '--payload=')) {
      $payload = substr($t, 10);
    }
    if (!seqFakeRisk($t, $l3)) {
      continue;
    }
    $i = $total[$t] === ($written[$t] ?? 0) ? $next[$t] ?? 0 : count($places);
    while (isset($places[$i]) && $places[$i][2] !== $t) {
      $i++;
    }
    $next[$t] = $i + 1;
    $own = stepParams($t)[1]['payload'] ?? $payload;
    if ($own === '' || array_diff(explode(',', $own), UDP_PAYLOADS)) {
      $out[] = [$places[$i][0] ?? null, $places[$i][1] ?? null, $t];
    }
  }
  return $out;
}

function initExcludeProfile(): bool
{
  static $has = null;
  return $has ??= str_contains((string)@file_get_contents(INIT_SCRIPT), '--hostlist-domains=@&()');
}

// Повторяет _startup_args() init-скрипта
function expectedProfiles(array $raw): array
{
  $v = array_map('tokens', $raw);
  $exp = [];
  if ($v['NFQWS_ARGS_CUSTOM']) {
    foreach (splitNew($v['NFQWS_ARGS_CUSTOM']) as $k => $p) {
      $exp[] = ['source' => 'NFQWS_ARGS_CUSTOM', 'part' => $k + 1, 'tokens' => $p];
    }
  }
  if ($v['NFQWS_ARGS_UDP']) {
    $exp[] = ['source' => 'NFQWS_ARGS_UDP', 'tokens' => $v['NFQWS_ARGS_UDP']];
  }
  if ($v['NFQWS_ARGS_IPSET'] && initExcludeProfile()) {
    $exp[] = ['builtin' => 'exclude', 'tokens' => ['--hostlist-domains=@&()', '--hostlist=' . dirname(CONF_FILE) . '/lists/exclude.list']];
  }
  if ($v['NFQWS_ARGS_QUIC']) {
    if ($v['NFQWS_ARGS_IPSET']) {
      $exp[] = ['source' => 'NFQWS_ARGS_QUIC', 'with' => 'NFQWS_ARGS_IPSET',
        'tokens' => array_merge($v['NFQWS_ARGS_QUIC'], $v['NFQWS_ARGS_IPSET'], ['--ipset-ip=0.0.0.0'])];
    }
    $exp[] = ['source' => 'NFQWS_ARGS_QUIC', 'with' => 'NFQWS_EXTRA_ARGS', 'tokens' => array_merge($v['NFQWS_ARGS_QUIC'], $v['NFQWS_EXTRA_ARGS'])];
  }
  if ($v['NFQWS_ARGS_IPSET']) {
    $exp[] = ['source' => 'NFQWS_ARGS', 'with' => 'NFQWS_ARGS_IPSET',
      'tokens' => array_merge($v['NFQWS_ARGS'], $v['NFQWS_ARGS_IPSET'], ['--ipset-ip=0.0.0.0'])];
  }
  $exp[] = ['source' => 'NFQWS_ARGS', 'with' => 'NFQWS_EXTRA_ARGS', 'tokens' => array_merge($v['NFQWS_ARGS'], $v['NFQWS_EXTRA_ARGS'])];
  return $exp;
}

// ================= порты =================

function parsePorts(?string $s): ?array
{
  if ($s === null) {
    return null;
  }
  $r = [];
  foreach (explode(',', $s) as $p) {
    $p = trim($p);
    if ($p === '*') {
      $r[] = [0, 65535];
    } elseif (preg_match('/^(\d+)-(\d+)$/', $p, $m)) {
      $r[] = [(int)$m[1], (int)$m[2]];
    } elseif (preg_match('/^\d+$/', $p)) {
      $r[] = [(int)$p, (int)$p];
    }
  }
  return normRanges($r);
}

function normRanges(array $r): array
{
  usort($r, fn($a, $b) => $a[0] - $b[0]);
  $out = [];
  foreach ($r as $x) {
    $n = count($out);
    if ($n && $x[0] <= $out[$n - 1][1] + 1) {
      $out[$n - 1][1] = max($out[$n - 1][1], $x[1]);
    } else {
      $out[] = $x;
    }
  }
  return $out;
}

function intersectRanges(array $a, array $b): array
{
  $out = [];
  foreach ($a as $x) {
    foreach ($b as $y) {
      $lo = max($x[0], $y[0]);
      $hi = min($x[1], $y[1]);
      if ($lo <= $hi) {
        $out[] = [$lo, $hi];
      }
    }
  }
  return normRanges($out);
}

function subtractRanges(array $a, array $b): array
{
  foreach ($b as $y) {
    $next = [];
    foreach ($a as $x) {
      if ($y[1] < $x[0] || $y[0] > $x[1]) {
        $next[] = $x;
        continue;
      }
      if ($y[0] > $x[0]) {
        $next[] = [$x[0], $y[0] - 1];
      }
      if ($y[1] < $x[1]) {
        $next[] = [$y[1] + 1, $x[1]];
      }
    }
    $a = $next;
  }
  return $a;
}

function rangesStr(array $r): string
{
  return implode(',', array_map(fn($x) => $x[0] === $x[1] ? (string)$x[0] : "$x[0]-$x[1]", $r));
}

function inRanges(int $port, array $r): bool
{
  foreach ($r as $x) {
    if ($port >= $x[0] && $port <= $x[1]) {
      return true;
    }
  }
  return false;
}

// ================= профили =================

function buildProfile(int $index, array $args): array
{
  $p = ['index' => $index, 'args' => $args, 'tcp' => null, 'udp' => null, 'l7' => null,
    'hostlists' => [], 'hostlist_excludes' => [], 'hostlist_domains' => [], 'hostlist_exclude_domains' => [],
    'ipsets' => [], 'ipset_excludes' => [], 'ipset_ips' => [], 'ipset_exclude_ips' => [],
    'autolist' => null, 'payloads' => [], 'desync' => [], 'other' => [], 'name' => null, 'skip' => false];
  foreach ($args as $a) {
    $name = optName($a);
    $val = str_contains($a, '=') ? substr($a, strpos($a, '=') + 1) : '';
    switch ($name) {
      case 'filter-tcp': $p['tcp'] = parsePorts($val); break;
      case 'filter-udp': $p['udp'] = parsePorts($val); break;
      case 'filter-l7': $p['l7'] = explode(',', $val); break;
      case 'hostlist': $p['hostlists'][] = $val; break;
      case 'hostlist-exclude': $p['hostlist_excludes'][] = $val; break;
      case 'hostlist-domains': array_push($p['hostlist_domains'], ...explode(',', $val)); break;
      case 'hostlist-exclude-domains': array_push($p['hostlist_exclude_domains'], ...explode(',', $val)); break;
      case 'hostlist-auto': $p['autolist'] = $val; break;
      case 'ipset': $p['ipsets'][] = $val; break;
      case 'ipset-exclude': $p['ipset_excludes'][] = $val; break;
      case 'ipset-ip': array_push($p['ipset_ips'], ...explode(',', $val)); break;
      case 'ipset-exclude-ip': array_push($p['ipset_exclude_ips'], ...explode(',', $val)); break;
      case 'payload': $p['payloads'][] = $val; break;
      case 'name': $p['name'] = $val !== '' ? $val : null; break;
      case 'skip': $p['skip'] = true; break;   // nfqws2 keeps the profile but does not use it (the «off» switch)
      case 'lua-desync':
        $fn = explode(':', $val, 2);
        $p['desync'][] = ['fn' => $fn[0], 'params' => $fn[1] ?? '', 'payload' => end($p['payloads']) ?: null];
        break;
      default: $p['other'][] = $a;
    }
  }
  $p['has_host_filter'] = $p['hostlists'] || $p['hostlist_domains'] || $p['autolist'];
  $p['has_ip_filter'] = $p['ipsets'] || $p['ipset_ips'];
  $p['has_excludes'] = $p['hostlist_excludes'] || $p['hostlist_exclude_domains'] || $p['ipset_excludes'] || $p['ipset_exclude_ips'];
  return $p;
}

function protoPorts(array $p): array
{
  if ($p['tcp'] === null && $p['udp'] === null) {
    return ['tcp' => [[0, 65535]], 'udp' => [[0, 65535]]];
  }
  return ['tcp' => $p['tcp'] ?? [], 'udp' => $p['udp'] ?? []];
}

const HTTPS_PORTS = [[443, 443], [2053, 2053], [2083, 2083], [2087, 2087], [2096, 2096], [8443, 8443]];

function payloadPorts(array $pp, string $type): ?array
{
  return match ($type) {
    'tls_client_hello' => ['tcp', intersectRanges($pp['tcp'], HTTPS_PORTS) ?: subtractRanges($pp['tcp'], [[80, 80]])],
    'http_req' => ['tcp', intersectRanges($pp['tcp'], [[80, 80]]) ?: subtractRanges($pp['tcp'], HTTPS_PORTS)],
    'quic_initial' => ['udp', intersectRanges($pp['udp'], [[443, 443]]) ?: $pp['udp']],
    default => null,
  };
}

function starvedPayloads(array $p, array $pp, array $remaining, array $takenR): array
{
  $types = [];
  foreach ($p['desync'] as $d) {
    if (in_array($d['fn'], ['circular', 'learn'], true) || $d['payload'] === null) {
      continue;
    }
    foreach (explode(',', $d['payload']) as $t) {
      $types[$t] = true;
    }
  }
  $out = [];
  foreach (array_keys($types) as $t) {
    $tp = payloadPorts($pp, $t);
    if (!$tp || !$tp[1] || intersectRanges($tp[1], $remaining[$tp[0]])) {
      continue;
    }
    $by = [];
    $excludes = false;
    foreach ($takenR as $tk) {
      if ($tk['proto'] === $tp[0] && intersectRanges($tp[1], $tk['r'])) {
        $by[$tk['by']] = $tk['by'];
        $excludes = $excludes || $tk['excludes'];
      }
    }
    $out[] = ['payload' => $t, 'proto' => $tp[0], 'ports' => rangesStr($tp[1]), 'by' => array_values($by), 'excludes' => $excludes];
  }
  return $out;
}

function excludesCover(array $above, array $p): bool
{
  $ips = array_values(array_diff($p['ipset_ips'], ['0.0.0.0']));
  $host = $p['has_host_filter'];
  $ip = $p['ipsets'] || $ips;
  if (!$host && !$ip) {
    return false;
  }
  $hostOk = !$host || (!array_diff($p['hostlists'], $above['hostlist_excludes'])
    && !array_diff($p['hostlist_domains'], $above['hostlist_exclude_domains'])
    && ($p['autolist'] === null || in_array($p['autolist'], $above['hostlist_excludes'], true)));
  $ipOk = !$ip || (!array_diff($p['ipsets'], $above['ipset_excludes']) && !array_diff($ips, $above['ipset_exclude_ips']));
  return $hostOk && $ipOk;
}

// Какие порты профиля забирают более ранние профили без списков
function analyzeShadowing(array &$profiles): void
{
  foreach ($profiles as $j => &$pj) {
    $pp = protoPorts($pj);
    $remaining = $pp;
    $taken = [];
    $takenR = [];
    for ($i = 0; $i < $j; $i++) {
      $pi = $profiles[$i];
      if (!empty($pi['skip']) || $pi['has_host_filter'] || $pi['has_ip_filter'] || excludesCover($pi, $pj)) {
        continue;
      }
      if ($pi['l7'] !== null && ($pj['l7'] === null || array_diff($pj['l7'], $pi['l7']))) {
        continue;
      }
      $ppi = protoPorts($pi);
      foreach (['tcp', 'udp'] as $proto) {
        $x = intersectRanges($remaining[$proto], $ppi[$proto]);
        if ($x) {
          $taken[] = ['by' => $pi['index'], 'proto' => $proto, 'ports' => rangesStr($x), 'excludes' => $pi['has_excludes']];
          $takenR[] = ['by' => $pi['index'], 'proto' => $proto, 'r' => $x, 'excludes' => $pi['has_excludes']];
          $remaining[$proto] = subtractRanges($remaining[$proto], $x);
        }
      }
    }
    $pj['taken'] = $taken;
    $pj['remaining'] = ['tcp' => rangesStr($remaining['tcp']), 'udp' => rangesStr($remaining['udp'])];
    $all = !$remaining['tcp'] && !$remaining['udp'];
    $pj['state'] = !empty($pj['skip']) ? 'off' : (!$taken ? 'active' : ($all ? (array_filter($taken, fn($t) => $t['excludes']) ? 'excludes-only' : 'dead') : 'partial'));
    $pj['ports'] = ['tcp' => rangesStr($pp['tcp']), 'udp' => rangesStr($pp['udp'])];
    $pj['starved'] = $pj['state'] === 'partial' ? starvedPayloads($pj, $pp, $remaining, $takenR) : [];
  }
  unset($pj);
}

function cmdlineFill(array $run, array $exp, bool $whole = false): ?array
{
  $n = count($run);
  if (!$n || $n > count($exp)) {
    return null;
  }
  for ($i = 0; $i < $n - 1; $i++) {
    if (noName($run[$i]) !== noName($exp[$i])) {
      return null;
    }
  }
  $last = $run[$n - 1];
  if (!$last) {
    return $exp;
  }
  $e = noName($exp[$n - 1]);
  $tail = (string)end($last);
  $head = noName(array_slice($last, 0, -1));
  if (array_slice($e, 0, count($head)) !== $head) {
    return null;
  }
  if (str_starts_with($tail, '--name=') || (!$whole && str_starts_with('--name=', $tail))) {
    return $exp;
  }
  $next = $e[count($head)] ?? null;
  if ($next === null) {
    return !$whole && str_starts_with('--new', $tail) ? $exp : null;
  }
  return ($whole ? $next === $tail : str_starts_with($next, $tail)) ? $exp : null;
}

function noName(array $tokens): array
{
  return array_values(array_filter($tokens, fn($t) => !str_starts_with($t, '--name=')));
}

function loadProfiles(?int $pid, array $expected, array &$globals, ?bool &$cut = null): array
{
  $cut = false;
  if ($pid === null) {
    $argsList = array_column($expected, 'tokens');
  } else {
    $argsList = [];
    $running = runningArgs($pid, $cut, $whole);
    if ($running && in_array(optName((string)end($running)), GLOBAL_OPTS, true)) {
      $whole = true;
    }
    foreach (splitNew($running) as $part) {
      $prof = [];
      foreach ($part as $a) {
        if (in_array(optName($a), GLOBAL_OPTS, true)) {
          $globals[] = $a;
        } else {
          $prof[] = $a;
        }
      }
      $argsList[] = $prof;
    }
    if ($cut) {
      $argsList = cmdlineFill($argsList, array_column($expected, 'tokens'), $whole) ?? $argsList;
    }
  }
  $profiles = [];
  $used = [];
  foreach ($argsList as $i => $args) {
    $match = null;
    foreach ($expected as $k => $e) {
      if (!isset($used[$k]) && ($e['tokens'] === $args || noName($e['tokens']) === noName($args))) {
        $match ??= $k;
        if ($e['tokens'] === $args) {
          $match = $k;
          break;
        }
      }
    }
    if ($match !== null) {
      $args = $expected[$match]['tokens'];
    }
    $p = buildProfile($i + 1, $args);
    // По документации: если все файлы хостлистов профиля пусты, фильтра по хостам нет
    $p['empty_hostlists'] = false;
    if ($p['hostlists'] && !$p['hostlist_domains'] && !$p['autolist']
      && !listsHaveEntries($p['hostlists'])) {
      $p['has_host_filter'] = false;
      $p['empty_hostlists'] = true;
    }
    $p['source'] = null;
    if ($match !== null) {
      $e = $expected[$match];
      if (isset($e['builtin'])) {
        $p['builtin'] = $e['builtin'];
      } else {
        $p['source'] = array_diff_key($e, ['tokens' => 1]);
      }
      $used[$match] = true;
    }
    $profiles[] = $p;
  }
  analyzeShadowing($profiles);
  return $profiles;
}
