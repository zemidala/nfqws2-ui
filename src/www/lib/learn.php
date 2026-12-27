<?php
// Server section: what the «learn» orchestrator (src/lua/nfqws-ui.lua) has learned.
// Loaded by api.php (see LIB there), never opened directly.
defined('API_FILE') || exit;

// The Lua module writes the working copy every minute. A saved file is also a seed for the next boot.
const LEARN_TMP = '/tmp/nfqws2-learn.txt';
const LEARN_FORGET = '/tmp/nfqws2-learn.forget';
define('LEARN_KEEP', CONF_DIR . '/learn.txt');
const LEARN_HALF_PHP = 604800;   // = LEARN_HALF in the module: what the page shows decays the same way

// Match the Lua loader: the working copy wins, even after a clock adjustment.
function learnFile(): ?string
{
  return is_file(LEARN_TMP) ? LEARN_TMP : (is_file(LEARN_KEEP) ? LEARN_KEEP : null);
}

const LEARN_SHOW = 4000;

// the module's line format: key, host, signature, current, count, «i,ok,fail,time;…»
function learnRead(int &$more = 0): array
{
  $more = 0;
  $f = learnFile();
  $h = $f ? @fopen($f, 'r') : false;
  $out = [];
  $ips = [];
  while ($h && ($line = fgets($h)) !== false) {
    $p = explode("\t", rtrim($line, "\r\n"));
    if (count($p) !== 6 || !ctype_digit_safe($p[3]) || !ctype_digit_safe($p[4])) {
      continue;
    }
    $ip = str_contains($p[1], ':') || preg_match('/^\d+\.\d+\.\d+\.\d+$/', $p[1]) === 1;
    if (count($ip ? $ips : $out) >= LEARN_SHOW) {
      $more++;
      continue;
    }
    $stats = [];
    foreach ($p[5] === '' ? [] : explode(';', $p[5]) as $s) {
      $x = explode(',', $s);
      if (count($x) === 4) {
        $stats[(int)$x[0]] = ['ok' => (float)$x[1], 'fail' => (float)$x[2], 't' => (int)$x[3]];
      }
    }
    $r = ['key' => $p[0], 'host' => $p[1], 'sig' => $p[2], 'cur' => (int)$p[3], 'n' => (int)$p[4], 'stats' => $stats];
    if ($ip) {
      $ips[] = $r;
    } else {
      $out[] = $r;
    }
  }
  if ($h) {
    fclose($h);
  }
  $room = max(0, LEARN_SHOW - count($out));
  $more += max(0, count($ips) - $room);
  return array_merge($out, array_slice($ips, 0, $room));
}

function ctype_digit_safe(string $s): bool
{
  return $s !== '' && strspn($s, '0123456789') === strlen($s);   // the router's PHP has no ctype
}

// djb2 over 32 bits, as learn_hash() in the module; in floats: the routers' 32-bit PHP would overflow an int
function learnHash(string $s): string
{
  $h = 5381.0;
  for ($i = 0, $n = strlen($s); $i < $n; $i++) {
    $h = fmod($h * 33 + ord($s[$i]), 4294967296.0);
  }
  return sprintf('%04x%04x', (int)floor($h / 65536), (int)fmod($h, 65536));
}

// Every learn of the running profiles: the strategy=N steps after it, their signature as learn_strategies() counts it
// (the args of each step sorted, a flag as «name=»), and key= if the profile names its records itself
function learnOwners(): array
{
  $out = [];
  foreach (currentProfiles() as $p) {
    $args = $p['args'];
    foreach ($args as $i => $t) {
      if (!preg_match('/^--lua-desync=learn(:|$)/', $t)) {
        continue;
      }
      $key = preg_match('/:key=([^:]+)/', $t, $km) ? $km[1] : null;
      $steps = [];
      $parts = [];
      foreach (array_slice($args, $i + 1) as $s) {
        if (!preg_match('/^--lua-desync=(.*):strategy=(\d+)(:|$)/', $s, $sm)) {
          continue;
        }
        $n = (int)$sm[2];
        $bare = preg_replace('/:strategy=\d+/', '', substr($s, 13));
        $steps[$n][] = '--lua-desync=' . $bare;
        $x = explode(':', $bare);
        $fn = array_shift($x);
        $x = array_map(fn($a) => str_contains($a, '=') ? $a : "$a=", $x);
        sort($x, SORT_STRING);
        $parts[] = "$n:$fn:" . implode(':', $x);
      }
      sort($parts, SORT_STRING);
      $out[] = ['profile' => $p['index'], 'key' => $key, 'sig' => learnHash(implode('|', $parts)), 'steps' => $steps];
    }
  }
  return $out;
}

// The records with their strategies spelled out. A record belongs to the profile whose learn has its key= or the same
// strategies (the signature in the record) — not to a profile number: numbers shift. Counts decay to now, as the module does
function learnInfo(): array
{
  ini_set('serialize_precision', '-1');   // the routers' php.ini has 17: 0.87 would go out as 0.869999…
  $owners = learnOwners();
  $now = time();
  $items = [];
  // the same host and strategies twice — an older line under the profile number (before the keys by signature):
  // the fresher one counts
  $fresh = fn($r) => max([0, ...array_column($r['stats'], 't')]);
  $recs = [];
  $names = [];
  $more = 0;
  foreach (learnRead($more) as $r) {
    $id = $r['host'] . "\t" . $r['sig'];
    if (!isset($recs[$id]) || $fresh($r) > $fresh($recs[$id])) {
      $recs[$id] = $r;
    }
  }
  foreach ($recs as $r) {
    $own = null;
    foreach ($owners as $o) {
      if ($o['key'] !== null ? $o['key'] === $r['key'] && $o['sig'] === $r['sig'] : $o['sig'] === $r['sig']) {
        $own = $o;
        break;
      }
    }
    $prof = $own['profile'] ?? null;
    $steps = $own['steps'] ?? [];
    $list = [];
    for ($i = 1; $i <= $r['n']; $i++) {
      $nk = $own ? $own['profile'] . "\t" . $own['sig'] . "\t" . $i : null;
      if ($nk !== null && isset($steps[$i]) && !isset($names[$nk])) {
        $names[$nk] = strategyName($steps[$i]);
      }
      $s = $r['stats'][$i] ?? null;
      $k = $s ? 0.5 ** (max(0, $now - $s['t']) / LEARN_HALF_PHP) : 0;
      $ok = $s ? $s['ok'] * $k : 0;
      $fail = $s ? $s['fail'] * $k : 0;
      $list[] = ['n' => $i, 'ok' => round($ok, 1), 'fail' => round($fail, 1), 'score' => round(($ok + 1) / ($ok + $fail + 2), 2),
        'last' => $s['t'] ?? null, 'steps' => $steps[$i] ?? [], 'name' => isset($steps[$i]) ? $names[$nk] : null];
    }
    $items[] = ['key' => $r['key'], 'host' => $r['host'], 'profile' => $prof, 'cur' => $r['cur'], 'strategies' => $list];
  }
  usort($items, fn($a, $b) => strcmp($a['host'], $b['host']));
  $file = learnFile();
  return ['items' => $items, 'skipped_more' => $more, 'persistent' => uiSettings()['learn_persistent'], 'updated' => $file ? filemtime($file) : null, 'module' => is_file(LUA_DIR . '/nfqws-ui.lua') || is_file(learnShipped())];
}

// Forget one host of one key, or everything: the module drops it from memory on its next minute; both files lose
// the lines now, so the page shows it at once
function learnForget(?string $key, ?string $host): void
{
  $all = $key === null;
  if (!$all && (!preg_match('/^[\w.-]{1,64}$/', $key) || !preg_match('/^[\w.:-]{1,253}$/', (string)$host))) {
    fail('Неверная запись');
  }
  $lock = configWriteLock();
  if (!$lock) {
    fail('Не удалось заблокировать данные обучения', 500);
  }
  if (is_link(LEARN_FORGET) || is_link(LEARN_TMP)
    || @file_put_contents(LEARN_FORGET, ($all ? '*' : "$key\t$host") . "\n", FILE_APPEND | LOCK_EX) === false) {
    fail('Не удалось передать команду обучения', 500);
  }
  @chmod(LEARN_FORGET, 0666);   // the module (user nobody) empties it after applying
  learnForgetFile(LEARN_KEEP, $key, $host);
  learnForgetFile(LEARN_TMP, $key, $host);
}

function learnForgetFile(string $f, ?string $key, ?string $host): void
{
  if (!is_file($f)) {
    return;
  }
  if ($key === null && filesize($f) === 0) {
    return;
  }
  $lines = $key === null ? [''] : @file($f, FILE_IGNORE_NEW_LINES);
  if ($lines === false) {
    fail('Не удалось прочитать данные обучения', 500);
  }
  $keep = $key === null ? [] : array_filter($lines, function ($line) use ($key, $host) {
    $p = explode("\t", $line, 4);
    if (($p[1] ?? null) !== $host) {
      return true;
    }
    // Lua can also load the same strategy set under its former profile number.
    return $p[0] !== $key && !(preg_match('/^learn_\d+_\d+$/', $p[0]) && $key === 's' . ($p[2] ?? ''));
  });
  if (count($keep) === count($lines)) {
    return;
  }
  $text = $keep ? implode("\n", $keep) . "\n" : '';
  // A previous installation can still seed learning after reboot. Only an explicit Forget edits that seed.
  if ($f === LEARN_KEEP ? !putSafe($f, $text, true) : @file_put_contents($f, $text) !== strlen($text)) {
    fail('Не удалось удалить запись обучения', 500);
  }
}

// The module ships with the package (outside the nfqws2 folder, which belongs to nfqws2-keenetic) and is copied into
// the nfqws2 lua folder when a profile switches to learn: nfqws2 keeps starting even if nfqws2-ui is removed later
function learnShipped(): string
{
  return (ROOT ? '/opt/share' : '/usr/share') . '/nfqws-ui/nfqws-ui.lua';
}

// copy the shipped module into the lua folder if it is missing or older; true — the lua folder has it
function learnInstall(): bool
{
  $src = learnShipped();
  $dst = LUA_DIR . '/nfqws-ui.lua';
  if (is_file($src) && (!is_file($dst) || md5_file($src) !== md5_file($dst))) {
    @copy($src, "$dst.new") && @chmod("$dst.new", 0644) && @rename("$dst.new", $dst);
  }
  return is_file($dst);
}

// Switch the n-th circular of a variable (0-based, counted over the whole variable) to learn. The same args stay —
// learn takes everything circular takes. Learn has to see the server's answer: --in-range=-s34228 before it, and
// --payload=all for it alone (the strategies keep the payload types they had). Point edits: the rest of the text,
// comments and line breaks stay as they were. Then the --lua-init lines it needs, after zapret-auto.lua
function learnConvert(string $var, int $n): string
{
  if (!in_array($var, ARG_VARS, true) || $var === 'NFQWS_BASE_ARGS') {
    fail('Неверная переменная');
  }
  if (!learnInstall()) {
    fail('Модуль обучения не найден: переустановите nfqws2-ui');
  }
  $text = file_get_contents(CONF_FILE);
  $toks = tokens(confRawVars($text)[$var] ?? '');
  $at = null;
  $seen = 0;
  foreach ($toks as $i => $t) {
    if (preg_match('/^--lua-desync=circular(:|$)/', $t) && $seen++ === $n) {
      $at = $i;
      break;
    }
  }
  if ($at === null) {
    fail('Перебор стратегий (circular) не найден — обновите страницу');
  }
  // what came before it in the same profile: the payload types, a range of incoming packets
  $payload = null;
  $pi = null;          // where that --payload= stands
  $between = false;    // a desync step between it and circular reads it too
  $range = false;
  for ($i = $at - 1; $i >= 0 && !isNewArg($toks[$i]); $i--) {
    if ($payload === null && str_starts_with($toks[$i], '--payload=')) {
      $payload = substr($toks[$i], 10);
      $pi = $i;
    }
    $between = $between || ($payload === null && str_starts_with($toks[$i], '--lua-desync='));
    $range = $range || str_starts_with($toks[$i], '--in-range=');
  }
  // learn reads every payload; its strategies get the old types back. When nothing else reads the old --payload=,
  // it becomes --payload=all in place — no dead line left above a new one
  $swap = $payload !== null && $payload !== 'all';
  $inPlace = $swap && !$between;
  $learn = '--lua-desync=learn' . substr($toks[$at], strlen('--lua-desync=circular'));
  $closed = false;
  for ($i = $at + 1; $i < count($toks) && !isNewArg($toks[$i]); $i++) {
    if (str_starts_with($toks[$i], '--in-range=')) {
      $closed = true;
      break;
    }
  }
  $seq = array_merge($swap && !$inPlace ? ['--payload=all'] : [], $range ? [] : ['--in-range=-s34228'], [$learn], $closed ? [] : ['--in-range=x'], $swap ? ["--payload=$payload"] : []);
  $indent = tokenIndent($text, $var, $at);
  $text = editTokenInText($text, $var, $at, implode($indent === null ? ' ' : "\n$indent", $seq));
  if ($inPlace) {
    $text = editTokenInText($text, $var, $pi, '--payload=all');   // before $at: its index did not move
  }

  $base = tokens(confRawVars($text)['NFQWS_BASE_ARGS'] ?? '');
  $has = fn($f) => (bool)array_filter($base, fn($t) => preg_match('~^--lua-init=@\S*/' . preg_quote($f, '~') . '$~', $t));
  if (!$has('zapret-auto.lua')) {
    $text = appendTokenInText($text, 'NFQWS_BASE_ARGS', '--lua-init=@' . LUA_DIR . '/zapret-auto.lua');
  }
  if (!$has('nfqws-ui.lua')) {
    $text = appendTokenInText($text, 'NFQWS_BASE_ARGS', '--lua-init=@' . LUA_DIR . '/nfqws-ui.lua');
  }
  return $text;
}

function learnOff(string $text, ?string $var = null, int $part = 0): ?string
{
  if ($var !== null && (!in_array($var, ARG_VARS, true) || $var === 'NFQWS_BASE_ARGS')) {
    fail('Неверная переменная');
  }
  $n = 0;
  foreach ($var === null ? ARG_VARS : [$var] as $v) {
    $cur = 1;
    foreach (tokens(confRawVars($text)[$v] ?? '') as $i => $t) {
      if (isNewArg($t)) {
        $cur++;
      } elseif (($part === 0 || $cur === $part) && preg_match('/^--lua-desync=learn(:|$)/', $t)) {
        $text = editTokenInText($text, $v, $i, '--lua-desync=circular' . substr($t, strlen('--lua-desync=learn')));
        $n++;
      }
    }
  }
  return $n ? $text : null;
}

// the spaces in front of the i-th argument of a variable when it starts its own line; null — it shares a line
function tokenIndent(string $text, string $var, int $i): ?string
{
  $m = confVarMatch($text, $var);
  if (!$m || ($val = confQuotedValue($m[0])) === null) {
    return null;
  }
  preg_match_all('/\S+/', preg_replace('/\\\\(?=[ \t]*\r?\n)/', ' ', $val), $tm, PREG_OFFSET_CAPTURE);
  $off = $tm[0][$i][1] ?? null;
  if ($off === null) {
    return null;
  }
  $before = substr($val, 0, $off);
  $nl = strrpos($before, "\n");
  $lead = $nl === false ? null : substr($before, $nl + 1);
  return $lead !== null && trim($lead) === '' ? $lead : null;
}

// nfqws2 runs as nobody and writes LEARN_TMP into /tmp. The nfqws2-keenetic package for opkg carries ./tmp (its
// binaries go to /tmp/nfqws2_binary), and installing it leaves /tmp 0755 root: the module then writes nothing and
// learns nothing that lasts. Put the usual 1777 back; false when /tmp still is not writable for everyone.
function learnTmpOk(): bool
{
  $m = @fileperms('/tmp');
  if ($m === false || ($m & 01777) === 01777) {
    return true;
  }
  @chmod('/tmp', 01777);
  clearstatcache(true, '/tmp');
  return ((@fileperms('/tmp') ?: 0) & 0777) === 0777;
}

// Lua sorts the file by key and host. Compare one pair of lines at a time.
// The last field contains only counters and timestamps. Keep it in the next real save.
function learnChoicesChanged(string $tmp): bool
{
  if (!is_file(LEARN_KEEP)) {
    return @filesize($tmp) > 0;
  }
  $current = @fopen($tmp, 'r');
  $saved = @fopen(LEARN_KEEP, 'r');
  if (!$current || !$saved) {
    return false;
  }
  while (($a = fgets($current)) !== false) {
    $b = fgets($saved);
    if ($a === $b) {
      continue;
    }
    if ($b === false) {
      return feof($saved);
    }
    if (substr_count($a, "\t") !== 5 || substr_count($b, "\t") !== 5
      || substr($a, 0, strrpos($a, "\t")) !== substr($b, 0, strrpos($b, "\t"))) {
      return true;
    }
  }
  return feof($current) && fgets($saved) !== false;
}

const LEARN_SAVE_EVERY = 6 * 3600;

function learnKeep(string $tmp = LEARN_TMP): void
{
  if (!is_file($tmp) || is_link($tmp)) {
    return;
  }
  $lock = configWriteLock();
  clearstatcache();
  $settings = uiSettings($unreadable);
  $saved = (int)@filemtime(LEARN_KEEP);
  if (!$lock || $unreadable || $settings['learn_persistent'] !== true || @filemtime($tmp) < $saved) {
    return;
  }
  // The saved copy survives a reboot. Only failed attempts need a separate timestamp, in RAM.
  $last = max($saved, (int)(checkCache('learn-failed')['at'] ?? 0));
  $now = time();
  if (($last && $now >= $last && $now - $last < LEARN_SAVE_EVERY) || !learnChoicesChanged($tmp)) {
    return;
  }
  $new = LEARN_KEEP . '.new';
  if (!@copy($tmp, $new) || @filesize($new) !== @filesize($tmp) || !@chmod($new, 0644) || !@rename($new, LEARN_KEEP)) {
    @unlink($new);
    saveCheckCache('learn-failed', ['at' => $now]);
  }
}
