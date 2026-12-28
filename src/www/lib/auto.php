<?php
// Server section: automatic pick when a site breaks.
// Loaded by api.php (see LIB there), never opened directly.
defined('API_FILE') || exit;

// ----- автоподбор при поломке: мониторинг увидел, что сайт перестал открываться, — подбираем стратегию сами -----
// Работает из прохода cron (раз в 10 минут). За проход — один сайт; найденное либо предлагается кнопкой,
// либо (режим «применять самому») ставится отдельным профилем только для этого сайта с проверкой и откатом.

define('AUTO_FILE', UI_CONF_DIR . '/auto.json');

function autoSaved(?bool &$unreadable = null, string|false|null &$raw = null): array
{
  $raw = @file_get_contents(AUTO_FILE);
  $d = json_decode((string)$raw, true);
  $empty = ['queue' => [], 'sites' => [], 'offers' => [], 'log' => []];
  $unreadable = file_exists(AUTO_FILE) && (!is_array($d) || !settingsFit($d, $empty));
  return !$unreadable && is_array($d) ? $d + $empty : $empty;
}

function autoData(): array
{
  $d = autoSaved($unreadable, $raw);
  $d['log'] = checkCache('auto-log')['log'] ?? $d['log'];
  return $unreadable && readFailed(AUTO_FILE, $raw) ? $d + ['unread' => true] : $d;
}

function autoLocked(mixed &$lock): array
{
  @mkdir(UI_CONF_DIR, 0755, true);
  $l = @fopen(UI_CONF_DIR, 're');
  $lock = $l && flock($l, LOCK_EX) ? $l : null;
  $d = autoData();
  for ($i = 0; $i < 3 && !empty($d['unread']); $i++) {
    usleep(100000);
    $d = autoData();
  }
  return $lock ? $d : $d + ['unlocked' => true];
}

function autoDismiss(string $host): bool
{
  $d = autoLocked($lock);
  unset($d['offers'][$host]);
  autoSave($d, $stored);
  return $stored;
}

function autoClear(?bool &$stored = null): bool
{
  $d = autoLocked($lock);
  $d['log'] = [];
  return autoSave($d, $stored);
}

// Return the combined result. Callers changing the queue or offers only need the persistent part.
function autoSave(array $d, ?bool &$stored = null): bool
{
  if (!empty($d['unlocked'])) {
    return $stored = false;
  }
  $lost = !empty($d['unread']);
  unset($d['unread']);
  $saved = autoSaved($unreadable, $raw);
  $log = array_slice($d['log'], 0, 60);
  // Keep the old log until the cache has accepted it. Never spill new events to flash.
  $cached = checkCache('auto-log')['log'] ?? [];
  $event = $log && $log !== $cached;
  $log = autoLogOnce($log, $cached);
  $aside = $unreadable && !$lost && setAside(AUTO_FILE, $raw);
  if ($aside && $event) {
    $log[0]['text'] .= ' Прежние данные автоподбора были повреждены: файл отложен как auto.json.bad, очередь начата заново.';
  }
  $logSaved = $log === $cached || saveCheckCache('auto-log', ['log' => $log]);
  $d['log'] = $logSaved ? [] : $saved['log'];
  $stored = !$unreadable && !$lost && $d === $saved;
  if (!$stored && !$lost && (!$unreadable || $aside)) {
    $json = json_encode($d, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    @mkdir(UI_CONF_DIR, 0755, true);
    $stored = $json !== false && putSafe(AUTO_FILE, $json);
  }
  if (!$stored && $logSaved) {
    // Don't leave a start or a new offer in the log as if the operation had succeeded.
    $text = $lost ? 'Пропущен: не удалось прочитать данные автоподбора.' : 'Пропущен: не удалось сохранить очередь автоподбора, проверьте свободное место на роутере.';
    if ($event) {
      if ($log[0]['kind'] === 'start') {
        $log[0] = ['kind' => 'skip', 'text' => $text] + $log[0];
      } elseif ($log[0]['kind'] !== 'skip') {
        $log[0]['text'] .= ' Не удалось сохранить данные автоподбора.';
        if ($log[0]['kind'] === 'found') {
          $log[0]['kind'] = 'fail';
        }
      }
      saveCheckCache('auto-log', ['log' => autoLogOnce($log, $cached)]);
    } elseif (!$lost && $d['queue'] !== $saved['queue']) {
      array_unshift($log, ['ts' => time(), 'host' => $d['queue'][0] ?? $saved['queue'][0] ?? '', 'kind' => 'skip', 'text' => $text]);
      saveCheckCache('auto-log', ['log' => autoLogOnce(array_slice($log, 0, 60), $cached)]);
    }
  }
  return $stored && $logSaved;
}

function autoLogOnce(array $log, array $cached): array
{
  $repeat = $log && $cached && $log[0]['kind'] === 'skip' && str_starts_with($log[0]['text'], 'Пропущен: не удалось') && ['ts' => $cached[0]['ts']] + $log[0] == $cached[0]
    && array_slice($log, 1) === array_slice($cached, 0, count($log) - 1);
  return $repeat ? $cached : $log;
}

function autoNotLaunched(array $d, string $why): void
{
  autoLog($d, $d['queue'][0], 'skip', 'Пропущен: ' . $why);
  autoSave($d);
}

function autoLog(array &$d, string $host, string $kind, string $text): void
{
  array_unshift($d['log'], ['ts' => time(), 'host' => $host, 'kind' => $kind, 'text' => $text]);
}

// Сколько проверок подряд сайт не открывается и открывался ли он до этого
function autoStreak(array $hist): array
{
  $n = 0;
  for ($i = count($hist) - 1; $i >= 0 && !$hist[$i][1]; $i--) {
    $n++;
  }
  return [$n, $i >= 0];
}

// The launch lock covers the busy check and the queue change. A second tab or cron can get here at the same time.
function testLaunch(array $job, ?array $auto = null): bool
{
  @mkdir(TEST_DIR, 0777, true);
  @chmod(TEST_DIR, 0777);
  $lock = @fopen(TEST_DIR . '/launch.lock', 'ce');   // released when the function returns
  if (!$lock || !flock($lock, LOCK_EX)) {
    if ($auto === null) {
      fail('Не удалось заблокировать очередь проверок в /tmp');
    }
    autoNotLaunched($auto, 'не удалось заблокировать очередь проверок в /tmp.');
    return false;
  }
  if (testRunning()) {
    if ($auto !== null) {
      autoSave($auto); // A manual job got in first. Keep the site queued without a new pause.
    }
    return false;
  }
  $rules = rulesLock(TEST_LAUNCH_WAIT);
  if (!$rules) {
    if ($auto === null && !testRunning()) {
      fail('Сейчас идёт диагноз сайта или заканчивается прошлая проверка. Повторите через несколько секунд.');
    }
    if ($auto !== null) {
      autoSave($auto);
    }
    return false;
  }
  $json = json_encode($job);
  if ($json === false || !putSafe(TEST_DIR . '/job.json', $json)) {
    if ($auto === null) {
      fail('Не удалось записать задание проверки в /tmp');
    }
    autoNotLaunched($auto, 'не удалось записать задание проверки в /tmp.');
    return false;
  }
  if ($auto !== null) {
    // Reserve the site under the launch lock before the worker can finish and save an offer.
    $h = array_shift($auto['queue']);
    $auto['sites'][$h]['last'] = time();
    autoLog($auto, $h, 'start', 'Перестал открываться — запущен подбор стратегии.');
    autoSave($auto, $stored);
    if (!$stored) {
      @unlink(TEST_DIR . '/job.json');
      return false;
    }
  }
  @unlink(TEST_DIR . '/stop');
  touch(TEST_DIR . '/trace.log');
  chmod(TEST_DIR . '/trace.log', 0666);
  testSaveStatus(['state' => 'starting', 'type' => $job['type'], 'host' => $job['host'], 'started' => time()] + (isset($job['pick']) ? ['pick' => $job['pick']] : []));
  // Чистое окружение: иначе php-cgi увидит CGI-переменные запроса и не перейдёт в режим задания
  exec('(env -i PATH=' . JOB_PATH . ' NFQWS_UI_CLI=test php-cgi -q -f ' . escapeshellarg(API_FILE) . ' >/dev/null 2>&1 &)');
  return true;
}

// A job from the page: the answer says so when another one got in first
function launchJob(array $job): void
{
  testLaunch($job) || fail('Сейчас идёт подбор или другая проверка — дождитесь окончания или остановите её');
}

const TEST_LAUNCH_WAIT = 3;

function rulesLock(float $wait, ?callable $stop = null)
{
  @mkdir(TEST_DIR, 0777, true);
  $l = @fopen(TEST_DIR . '/diag.lock', 'ce');
  if (!$l) {
    return null;
  }
  $end = hrtime(true) + $wait * 1e9;
  while (!flock($l, LOCK_EX | LOCK_NB)) {
    if (hrtime(true) >= $end || ($stop && $stop())) {
      return null;
    }
    usleep(100000);
  }
  return $l;
}

// Проход cron: перепроверить только что упавшие сайты, поставить сломавшиеся в очередь, запустить подбор для одного
function autoTick(): void
{
  $s = uiSettings();
  $a = $s['auto'];
  if (!$a['enabled'] || !$s['monitor']['enabled']) {
    return;
  }
  $mon = monitorData();
  // быстрая перепроверка: не ждём полного интервала, чтобы отличить сбой от поломки
  $again = [];
  foreach ($s['monitor']['sites'] as $h) {
    [$n, $was] = autoStreak($mon['sites'][$h] ?? []);
    $lastTs = $n ? end($mon['sites'][$h])[0] : 0;
    if ($n > 0 && $n < $a['fails'] && $was && time() - $lastTs >= 300) {
      $again[] = $h;
    }
  }
  if ($again) {
    $mon = monitorRun(true, $again);
    if (!$mon) {
      return;
    }
  }
  $d = autoData();
  $fallen = fn(array $mon): array => array_values(array_filter($s['monitor']['sites'], fn($h) => ($hist = $mon['sites'][$h] ?? []) && !end($hist)[1]));
  $down = $fallen($mon);
  $massive = fn(array $down): bool => count($s['monitor']['sites']) >= 3 && count($down) * 2 > count($s['monitor']['sites']);
  $waits = fn(array $d, string $h): bool => in_array($h, $d['queue'], true) || time() - ($d['sites'][$h]['last'] ?? 0) < $a['pause'] * 3600;
  $found = [];
  foreach ($down as $h) {
    [$n, $was] = autoStreak($mon['sites'][$h]);
    if ($n < $a['fails'] || !$was || $waits($d, $h)) {
      continue;
    }
    $policyOnly ??= (interceptInfo()['policy']['mode'] ?? '') === 'only' && !policyProbeEnsure();
    // «только политика», а пометить проверки роутера её меткой не вышло: мониторинг ходит мимо nfqws2,
    // сайт «не открывается» всегда, поломки стратегии за этим нет
    $why ??= fn(array $mon, array $down, string $h): ?string => $policyOnly ? 'nfqws2 обрабатывает только устройства политики доступа, запросы роутера идут мимо него — мониторинг не показывает, работает ли обход'
      : ($massive($down) ? 'не открывается больше половины сайтов мониторинга — похоже на обрыв связи, а не на блокировку'
      : (findPid() === null ? 'nfqws2 не запущен — подбирать стратегию бессмысленно'
      : (str_starts_with($last = (string)(end($mon['sites'][$h])[3] ?? ''), 'DNS роутера отдаёт') ? 'DNS роутера подменяет адрес сайта — стратегия тут не поможет, нужен защищённый DNS (DoH/DoT) в настройках роутера'
      : (str_contains($last, REASON_OTHER_SERVER) ? 'по другому адресу сайт открывается, а по адресу от DNS роутера — нет: этот сервер, похоже, закрыт по IP, стратегия тут не поможет' : null))));
    $found[$h] = $why($mon, $down, $h) === null ? !empty(podkopRoute($h)['proxy']) : null;
  }
  $curl = $d['queue'] || $found ? curlCmdError() : null;
  $d = autoLocked($lock);
  $mon = monitorData();
  $down = $fallen($mon);
  $queue = array_values(array_intersect($d['queue'], $down));
  $changed = $d['queue'] !== $queue;
  $d['queue'] = $queue;   // пока ждал очереди — поднялся
  // At most 30 monitored sites and 60 log entries. Compare each site with its own last event.
  $lastEvent = array_column(array_reverse($d['log']), null, 'host');
  foreach ($found as $h => $proxy) {
    $h = (string)$h;
    [$n] = autoStreak($mon['sites'][$h] ?? []);
    if ($n < $a['fails'] || $waits($d, $h)) {
      continue;
    }
    $skip = $why($mon, $down, $h);
    if ($skip !== null) {
      // связь или сервис вернутся — попробуем на следующем проходе; в журнал пишем один раз
      $prev = $lastEvent[$h] ?? [];
      $text = 'Пропущен: ' . $skip . '.';
      $hist = $mon['sites'][$h];
      if (($prev['kind'] ?? '') !== 'skip' || $prev['text'] !== $text || $prev['ts'] < $hist[count($hist) - $n][0]) {
        autoLog($d, $h, 'skip', $text);
        $changed = true;
      }
      continue;
    }
    if ($proxy === null) {
      continue;
    }
    if ($proxy) {
      $d['sites'][$h]['last'] = time();
      autoLog($d, $h, 'skip', 'Пропущен: сайт идёт через podkop, стратегии nfqws2 на него не действуют.');
      $changed = true;
      continue;
    }
    $d['queue'][] = $h;
    $changed = true;
  }
  $p = pendingGet();
  if ($d['queue'] && !testRunning() && !($p && in_array($p['state'], ['checking', 'waiting'], true))) {
    $h = $d['queue'][0];
    if ($curl !== null) {
      array_shift($d['queue']);
      $d['sites'][$h]['last'] = time();
      autoLog($d, $h, 'skip', 'Пропущен: не запускается программа curl (' . $curl . '), подбор не смог бы проверить ни одной стратегии.');
      autoSave($d);
      return;
    }
    testLaunch(['type' => 'pick', 'host' => $h, 'proto' => 'https', 'sets' => ['config', 'std', 'hist', 'other', 'community'],
      'repeats' => 3, 'refine' => false, 'auto' => true], $d);
    return;
  }
  if ($changed) {
    autoSave($d);
  }
}

// Конец автоподбора: записать итог, предложить или применить найденное, сообщить в Telegram
function autoFinish(?array $job = null, ?array $st = null): void
{
  $job ??= json_decode((string)@file_get_contents(TEST_DIR . '/job.json'), true);
  $st ??= testStatus();
  if (empty($job['auto']) || ($st['host'] ?? '') !== $job['host'] || in_array($st['state'] ?? '', ['running', 'starting'], true)) {
    return;
  }
  $h = $job['host'];
  $msg = null;
  $full = array_values(array_filter($st['results'] ?? [], fn($r) => $r['ok'] > 0 && $r['ok'] === ($st['repeats'] ?? 3)));
  $hit = $full[0] ?? null;
  // если сработала стратегия уже существующего профиля, а сайта просто нет в его списке — хватит записи в списке
  $list = null;
  foreach (in_array($st['state'], ['error', 'stopped'], true) || !empty($st['baseline']['ok']) ? [] : $full as $r) {
    if ($list = autoListTarget($h, (string)($r['from'] ?? ''))) {
      $hit = $r;
      break;
    }
  }
  $d = autoLocked($lock);
  if ($st['state'] === 'error') {
    autoLog($d, $h, 'none', 'Подбор не запущен: ' . ($st['error'] ?? 'ошибка'));
    $msg = "🔎 $h: подбор не поможет. " . ($st['error'] ?? '');
  } elseif ($st['state'] === 'stopped') {
    autoLog($d, $h, 'none', 'Подбор остановлен вручную.');
  } elseif (!empty($st['baseline']['ok'])) {
    autoLog($d, $h, 'none', 'Без обхода сайт открывается — блокировки нет, мешает скорее нынешняя стратегия. Посмотрите диагноз сайта.');
    $msg = "🔎 $h: без обхода открывается — похоже, мешает нынешняя стратегия.";
  } elseif (!$full) {
    autoLog($d, $h, 'none', 'Ни одна стратегия не помогла (' . count($st['results'] ?? []) . ' проверено).');
    $msg = "🔎 $h: рабочая стратегия не нашлась.";
  } else {
    $best = $hit;
    // Keep the first offer date. Later confirmations belong in the log.
    $offer = ['name' => $best['name'], 'steps' => $best['steps'], 'from' => $best['from']] + ($list ? ['list' => $list] : []);
    $prev = $d['offers'][$h] ?? [];
    unset($prev['ts']);
    if (!isset($d['offers'][$h]['ts']) || $offer !== $prev) {
      $d['offers'][$h] = ['ts' => time()] + $offer;
    }
    $offer = $d['offers'][$h];
    autoLog($d, $h, 'found', 'Найдена рабочая стратегия: ' . $best['name'] . ($list ? " — она уже стоит в профиле #{$list['profile']}, достаточно добавить сайт в {$list['name']}." : '.'));
  }
  // Never apply an unsaved offer or announce an older one as the new result.
  autoSave($d, $stored);
  $lock = null;
  if (isset($best) && !$stored) {
    $msg = "🔎 $h: найдена стратегия «{$best['name']}», но сохранить её не удалось." . (empty($d['unread']) && empty($d['unlocked']) ? ' Проверьте свободное место на роутере.' : '');
  } elseif (isset($best)) {
    if (uiSettings()['auto']['apply']) {
      $r = $list ? autoApplyList($h, $best['steps'], $list, 'автоподбор', $offer) : ['ok' => false];
      $viaList = $r['ok'];
      if (!$r['ok'] && empty($r['stop'])) {
        // запись в списке не помогла или не подходит — отдельный профиль
        $r = autoApply($h, $best['steps'], 'автоподбор', array_diff_key($offer, ['list' => true]));
      }
      $msg = $r['ok'] ? "🔧 $h: найдена и применена стратегия «{$best['name']}» — " . ($viaList ? "сайт добавлен в {$list['name']} (профиль #{$list['profile']})." : 'отдельный профиль только для этого сайта.')
        : "🔎 $h: найдена стратегия «{$best['name']}», но применить не удалось — {$r['text']}";
      if ($r['ok'] && isset($r['warning'])) {
        $msg .= ' ' . $r['warning'];
      }
    } else {
      $msg = "🔎 $h: найдена рабочая стратегия «{$best['name']}». Применить можно в интерфейсе: «Автоподбор».";
    }
  }
  if ($msg !== null) {
    notifyTelegram("nfqws2 на роутере:\n" . $msg);
  }
}

// Стратегия взята из профиля #N («профиль #9, #11»; «#N стратегия K» — circular, не годится), а до него сайт
// не доходит только потому, что его нет в списке сайтов профиля. Возвращает профиль и список, куда добавить сайт
function autoListTarget(string $host, string $from): ?array
{
  if (!preg_match_all('/#(\d+)(?=,|$)/', $from, $m)) {
    return null;
  }
  $profiles = currentProfiles();
  $route = matchRoute($profiles, $host, gethostbynamel($host) ?: [], 'tcp', 443, 'tls', new ListCache());
  foreach ($m[1] as $n) {
    $n = (int)$n;
    $step = current(array_filter($route['steps'], fn($x) => $x['profile'] === $n));
    $p = current(array_filter($profiles, fn($x) => $x['index'] === $n));
    if (!$step || !$p || ($step['miss'] ?? null) !== 'hostlist') {
      continue;
    }
    $lists = array_values(array_filter($p['hostlists'], fn($f) => dirname($f) === LISTS_DIR && is_file($f) && is_writable($f)));
    $pick = in_array(LISTS_DIR . '/user.list', $lists, true) ? LISTS_DIR . '/user.list' : ($lists[0] ?? null);
    if ($pick !== null) {
      return ['profile' => $n, 'name' => basename($pick)];
    }
  }
  return null;
}

// A strategy may already be active. A failed offer update must not trigger a second application.
function autoApplyResult(array $d, bool $ok, string $text): array
{
  autoSave($d, $stored);
  if (!$stored) {
    $warning = 'Не удалось обновить список предложений автоподбора.';
    return ['ok' => $ok, 'stop' => true, 'text' => $text . ' ' . $warning, 'warning' => $warning];
  }
  return ['ok' => $ok, 'text' => $text];
}

// Запись сайта в список профиля: без перезапуска (nfqws2 перечитывает списки сам). Сайт должен открыться —
// иначе запись убирается, а предложение остаётся уже как «отдельный профиль»
function autoApplyList(string $host, array $steps, array $list, string $who, array $offer): array
{
  $done = function (bool $ok, string $kind, string $text) use ($host, $offer): array {
    $d = autoLocked($lock);
    autoLog($d, $host, $kind, $text);
    if (($d['offers'][$host] ?? null) !== $offer) {
      return autoApplyResult($d, $ok, $text) + ['stop' => true];
    }
    if ($ok) {
      unset($d['offers'][$host]);
    } else {
      unset($d['offers'][$host]['list']);
    }
    return autoApplyResult($d, $ok, $text);
  };
  $path = LISTS_DIR . '/' . basename((string)($list['name'] ?? ''));
  $n = (int)($list['profile'] ?? 0);
  // с момента подбора конфиг и списки могли измениться — условие проверяем заново
  $now = autoListTarget($host, "#$n");
  if (!$now || $now['name'] !== basename($path)) {
    return $done(false, 'fail', "В список не добавлено: профилю #$n уже мало записи в {$list['name']} — конфиг или списки изменились. Можно применить отдельным профилем.");
  }
  $old = @file_get_contents($path);
  if ($old === false) {
    return $done(false, 'fail', 'В список не добавлено: не удалось прочитать файл.') + ['stop' => true];
  }
  $new = normalizeText(ltrim(rtrim($old, "\n") . "\n$host", "\n"));
  set_time_limit(120);
  if (!writeWithBackup($path, $new, "$who: $host в список профиля #$n", md5($old))) {
    return $done(false, 'fail', 'В список не добавлено: файл изменился или не удалось его записать.') + ['stop' => true];
  }
  // nfqws2 замечает новый список при следующем соединении; первая попытка может уйти ещё по-старому
  sleep(2);
  $ok = false;
  for ($i = 0; $i < 3 && !($ok = probe($host)['ok']); $i++) {
    sleep(2);
  }
  if (!$ok) {
    if (!writeWithBackup($path, $old, "откат ($who, $host): сайт не открылся", md5($new))) {
      return $done(false, 'fail', 'Не удалось убрать запись: список изменился или запись на диск не удалась.') + ['stop' => true];
    }
    return $done(false, 'rolled', "Добавлен в {$list['name']} и убран обратно: $host так и не открылся. Можно применить отдельным профилем.");
  }
  picksApplied($host, ['ts' => time(), 'name' => strategyName($steps), 'steps' => $steps, 'target' => "список {$list['name']} профиля #$n ($who)"]);
  monitorRun(true, [$host]);
  return $done(true, 'applied', "Сайт добавлен в {$list['name']}: теперь идёт через профиль #$n со стратегией " . strategyName($steps) . '. Сайт открывается, перезапуск не понадобился.');
}

// Отдельный профиль «только для этого сайта» в начале своих профилей (если такой уже есть — меняем его стратегию),
// перезапуск и проверка: сайт должен открыться, остальные сайты мониторинга — не сломаться. Иначе — откат.
function autoApply(string $host, array $steps, string $who, array $offer): array
{
  $done = function (bool $ok, string $kind, string $text) use ($host, $offer): array {
    $d = autoLocked($lock);
    autoLog($d, $host, $kind, $text);
    if ($ok && ($d['offers'][$host] ?? null) === $offer) {
      unset($d['offers'][$host]);
    }
    return autoApplyResult($d, $ok, $text);
  };
  $p = pendingGet();
  if ($p && in_array($p['state'], ['checking', 'waiting'], true)) {
    return $done(false, 'fail', 'Не применено: идёт перезапуск с проверкой — дождитесь его конца.');
  }
  $old = @file_get_contents(CONF_FILE);
  if ($old === false) {
    return $done(false, 'fail', 'Не применено: не удалось прочитать конфиг.');
  }
  $custom = confRawVars($old)['NFQWS_ARGS_CUSTOM'] ?? '';
  if (preg_match('/["`$\\\\]/', $custom)) {
    return $done(false, 'fail', 'Не применено: в «своих профилях» есть подстановки оболочки — такой конфиг правится только вручную.');
  }
  $part = array_merge(['--filter-tcp=443', '--filter-l7=tls', "--hostlist-domains=$host", '--payload=tls_client_hello'], $steps);
  $parts = array_values(array_filter(splitNew(tokens($custom))));
  $found = false;
  foreach ($parts as $i => $pt) {
    if (in_array("--hostlist-domains=$host", $pt, true) && in_array('--filter-tcp=443', $pt, true)) {
      $parts[$i] = $part;
      $found = true;
      break;
    }
  }
  if (!$found) {
    array_unshift($parts, $part);
  }
  $new = normalizeText(confSetVar($old, 'NFQWS_ARGS_CUSTOM', implode("\n--new\n", array_map(fn($pt) => implode("\n", $pt), $parts))));
  $lint = lintConf(confRawVars($new), $new);
  if (!$lint['dry_run'] || !$lint['dry_run']['ok']) {
    return $done(false, 'fail', 'Не применено: nfqws2 не принимает такой конфиг — ' . ($lint['dry_run']['message'] ?? 'проверка не прошла'));
  }
  $mon = monitorData();
  $others = [];
  foreach (uiSettings()['monitor']['sites'] as $h) {
    $hist = $mon['sites'][$h] ?? [];
    if ($h !== $host && $hist && end($hist)[1]) {
      $others[] = $h;
    }
  }
  set_time_limit(300);
  if (!writeWithBackup(CONF_FILE, $new, "$who: профиль только для $host", md5($old))) {
    return $done(false, 'fail', 'Не применено: конфиг изменился или не удалось его записать.');
  }
  serviceRun('restart');
  sleep(5);
  $why = null;
  if (findPid() === null) {
    $why = 'nfqws2 не запустился';
  } else {
    $twice = function (string $h): bool {
      return probe($h)['ok'] || (sleep(2) === 0 && probe($h)['ok']);
    };
    if (!$twice($host)) {
      $why = "$host так и не открылся";
    } else {
      foreach ($others as $h) {
        if (!$twice($h)) {
          $why = "перестал открываться $h";
          break;
        }
      }
    }
  }
  if ($why !== null) {
    $back = writeWithBackup(CONF_FILE, $old, "откат ($who, $host): $why", md5($new));
    // после отката сервис обязан работать: ждём запуска, при неудаче пробуем ещё раз
    $up = !$back && findPid() !== null;
    for ($try = 0; $try < 2 && !$up; $try++) {
      serviceRun('restart');
      for ($i = 0; $i < 10 && !($up = findPid() !== null); $i++) {
        sleep(1);
      }
    }
    $state = $up ? ', nfqws2 работает.' : ', но nfqws2 не запустился — проверьте сервис.';
    if (!$back) {
      return $done(false, 'fail', "Не помогло: $why. Откат не выполнен: конфиг изменился за время проверки или не записался. Профиль для $host остался в конфиге" . $state);
    }
    return $done(false, 'rolled', "Применено и откачено: $why. Конфиг возвращён как был" . $state);
  }
  // отметка в истории подборов и свежая запись в мониторинге
  picksApplied($host, ['ts' => time(), 'name' => strategyName($steps), 'steps' => $steps, 'target' => "отдельный профиль для $host ($who)"]);
  monitorRun(true, [$host]);
  return $done(true, 'applied', ($found ? 'Стратегия профиля для этого сайта заменена' : 'Создан отдельный профиль только для этого сайта') . ': ' . strategyName($steps) . '. Сайт открывается, остальные не пострадали.');
}
