<?php
// Server section: site monitoring and Telegram notices.
// Loaded by api.php (see LIB there), never opened directly.
defined('API_FILE') || exit;

// ================= мониторинг доступности =================
// Раз в interval минут (по cron-сканированию) открывает сайты с роутера и хранит последние 96 результатов.
// При смене состояния отправляет сообщение в Telegram, если задан бот.

function monitorFile(bool $persistent): string
{
  return ($persistent ? UI_CONF_DIR : CACHE_DIR) . '/monitor.json';
}

// The files can be on different filesystems. Keep the source until both the copy and the setting are safe.
function monitorStorage(bool $persistent, ?array $settings = null): bool
{
  $lock = configWriteLock();
  if (!$lock) {
    return false;
  }
  $from = monitorFile(!$persistent);
  $to = monitorFile($persistent);
  $before = uiSettings();
  if ($settings === null && $before['monitor']['persistent']) {
    return true;   // another request finished the upgrade or enabled disk storage
  }
  // Unreadable settings must not be mistaken for an upgrade from the old format.
  if ($settings === null && storedUiSettings() === null) {
    return false;
  }
  $copy = is_file($from);
  $alreadyCopied = $settings === null && is_file($to);
  if ($copy) {
    $text = @file_get_contents($from);
    if ($text === false || !is_array(json_decode($text, true)['sites'] ?? null)) {
      return false;
    }
    @mkdir(dirname($to), $persistent ? 0755 : 0700, true);
    if ((!$alreadyCopied && !putSafe($to, $text)) || @file_get_contents($to) !== $text) {
      return false;
    }
  }
  if ($settings !== null && !saveUiSettings($settings)) {
    if ($copy) {
      @unlink($to);
    }
    return false;
  }
  // Do not advance the RAM copy while a reboot could still bring back the old file.
  if ($copy && (@file_get_contents($from) !== $text || !@unlink($from))) {
    if (!$alreadyCopied && ($settings === null || saveUiSettings($before))) {
      @unlink($to);
    }
    return false;
  }
  return true;
}

function monitorData(?array $cfg = null, ?bool &$ready = null): array
{
  $cfg ??= uiSettings()['monitor'];
  $file = monitorFile($cfg['persistent']);
  // First access after an upgrade. No settings rewrite, and no new disk writes if /tmp is full.
  $ready = $cfg['persistent'] || !is_file(monitorFile(true)) || monitorStorage(false);
  if (!$ready && !is_file($file)) {
    $file = monitorFile(true);
  }
  $d = json_decode((string)@file_get_contents($file), true);
  return is_array($d) ? $d : ['last' => 0, 'sites' => []];
}

// null means the next check is not due. false means the result could not be committed.
function monitorRun(bool $force, ?array $only = null): array|false|null
{
  $cfg = uiSettings()['monitor'];
  $data = monitorData($cfg, $ready);
  if (!$ready) {
    return false;
  }
  if (!$force && (!$cfg['enabled'] || time() - ($data['last'] ?? 0) < $cfg['interval'] * 60 - 30)) {
    return null;
  }
  $changes = [];
  foreach ($only !== null ? array_values(array_intersect($cfg['sites'], $only)) : $cfg['sites'] as $host) {
    $r = probe($host);
    if (!$r['ok'] && ($sp = dnsSpoof($host))) {
      $r['reason'] = dnsSpoofReason($sp);   // по этой строке автоподбор поймёт, что стратегия ни при чём
    }
    $hist = $data['sites'][$host] ?? [];
    $prevOk = $hist ? end($hist)[1] : null;
    $hist[] = [time(), $r['ok'] ? 1 : 0, $r['ms'], $r['reason']];
    $data['sites'][$host] = array_slice($hist, -96);
    if ($prevOk !== null && $prevOk !== ($r['ok'] ? 1 : 0)) {
      $changes[] = ($r['ok'] ? '✅ снова открывается: ' : '❌ перестал открываться: ') . $host . ($r['ok'] ? '' : ' — ' . $r['reason']);
    }
  }
  // сайты, убранные из мониторинга, не храним
  $data['sites'] = array_intersect_key($data['sites'], array_flip($cfg['sites']));
  if ($only === null) {
    $data['last'] = time();   // ручная проверка отдельных сайтов не сдвигает расписание
  }
  // A slow probe can finish after the user has switched storage.
  $lock = configWriteLock();
  if (!$lock) {
    return false;
  }
  $current = uiSettings()['monitor'];
  if ($cfg['persistent'] !== $current['persistent']) {
    unset($lock);
    return monitorData($current);
  }
  $file = monitorFile($cfg['persistent']);
  @mkdir(dirname($file), $cfg['persistent'] ? 0755 : 0700, true);
  $json = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  if ($json === false || !putSafe($file, $json)) {
    return false;
  }
  unset($lock);
  if ($changes) {
    notifyTelegram("nfqws2 на роутере:\n" . implode("\n", $changes));
  }
  return $data;
}

// Неотправленные уведомления и журнал отправок. Telegram бывает недоступен (туннель упал, адрес закрыт) —
// тогда сообщение ждёт в очереди и уходит со следующим проходом cron, но не позже чем через сутки
define('NOTIFY_FILE', UI_CONF_DIR . '/notify.json');
define('NOTIFY_KEEP', 86400);

function notifySaved(): array
{
  $d = json_decode((string)@file_get_contents(NOTIFY_FILE), true);
  return (is_array($d) ? $d : []) + ['queue' => [], 'log' => []];
}

function notifyData(): array
{
  $d = notifySaved();
  $d['log'] = checkCache('notify-log')['log'] ?? $d['log'];
  // Only the first pending message is retried. Keep its display counters off flash.
  if ($d['queue']) {
    $m = $d['queue'][0];
    $retry = checkCache('notify-retry');
    if (($retry['ts'] ?? null) === $m['ts'] && ($retry['hash'] ?? '') === md5($m['text'])) {
      $d['queue'][0] = array_intersect_key($retry, ['tries' => true, 'error' => true]) + $m;
    }
  }
  return $d;
}

// $queue = false — только сейчас и без журнала (проверочное сообщение: ошибку сразу видит человек)
function notifyTelegram(string $text, bool $queue = true): ?string
{
  $t = uiSettings()['notify'];
  if (empty($t['tg_token']) || empty($t['tg_chat'])) {
    return 'не настроено';
  }
  if (!$queue) {
    $r = tgCall($t, 'sendMessage', ['chat_id' => $t['tg_chat'], 'text' => $text]);
    return $r['ok'] ? null : $r['error'];
  }
  return notifyFlush($text);
}

// Отправляет очередь по порядку. На сетевой ошибке останавливается — остальное ждёт следующего прохода;
// отказ самого Telegram (неверный токен, чат) повтором не лечится — такое сообщение снимается
function notifyFlush(?string $new = null): ?string
{
  if ($new === null && !is_file(NOTIFY_FILE)) {
    return null;
  }
  // Cron, a manual test and an auto-pick must not send the same pending message.
  $dir = dirname(NOTIFY_FILE);
  if (!is_dir($dir)) {
    @mkdir($dir, 0755, true);
  }
  $lock = @fopen($dir, 're');
  if (!$lock || !flock($lock, LOCK_EX)) {
    return 'Не удалось открыть очередь уведомлений';
  }
  $d = notifyData();
  $changed = $new !== null;
  if ($changed) {
    $d['queue'][] = ['ts' => time(), 'text' => $new];
  }
  if (!$d['queue']) {
    return null;
  }
  $t = uiSettings()['notify'];
  $err = null;
  while ($d['queue']) {
    $m = $d['queue'][0];
    if (time() - $m['ts'] > NOTIFY_KEEP) {
      $changed = true;
      array_shift($d['queue']);
      $d['log'][] = ['ts' => time(), 'at' => $m['ts'], 'text' => $m['text'], 'ok' => false, 'error' => 'не ушло за сутки: ' . ($m['error'] ?? 'нет связи')];
      continue;
    }
    if (empty($t['tg_token']) || empty($t['tg_chat'])) {
      $err = 'не настроено';
      break;
    }
    $late = time() - $m['ts'] > 120;
    $text = $m['text'] . ($late ? "\n(событие в " . ldate('d.m H:i', $m['ts']) . ', сообщение задержалось: Telegram был недоступен)' : '');
    $r = tgCall($t, 'sendMessage', ['chat_id' => $t['tg_chat'], 'text' => $text]);
    if (!$r['ok'] && ($r['code'] === null || $r['code'] === 429)) {
      $err = $r['error'];
      saveCheckCache('notify-retry', ['ts' => $m['ts'], 'hash' => md5($m['text']),
        'error' => $err, 'tries' => ($m['tries'] ?? 0) + 1]);
      break;
    }
    $changed = true;
    array_shift($d['queue']);
    $d['log'][] = ['ts' => time(), 'at' => $m['ts'], 'text' => $m['text'], 'ok' => $r['ok']] + ($r['ok'] ? [] : ['error' => $r['error']]);
    if (!$r['ok']) {
      $err = $r['error'];
    }
  }
  return $changed ? (notifySave($d) ?? $err) : $err;
}

function notifySave(array $d): ?string
{
  $saved = notifySaved();
  if ($d['queue']) {
    unset($d['queue'][0]['tries'], $d['queue'][0]['error']);
  }
  $log = array_slice($d['log'], -30);
  $ok = $log === (checkCache('notify-log')['log'] ?? []) || saveCheckCache('notify-log', ['log' => $log]);
  // Keep the legacy log on cache failure, but always retire delivered messages.
  $d['log'] = $ok ? [] : $saved['log'];
  if ($d !== $saved) {
    $json = json_encode($d, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($json === false || !putSafe(NOTIFY_FILE, $json)) {
      return 'Не удалось сохранить очередь уведомлений';
    }
  }
  return $ok ? null : 'Не удалось сохранить журнал уведомлений в /tmp';
}

// Запрос к Bot API тем путём, что выбран в настройках. ok, result — ответ Telegram; иначе error словами
// и code — код ошибки Telegram (null, если до него не дошли)
function tgCall(array $t, string $method, array $params): array
{
  $opts = [CURLOPT_POST => true, CURLOPT_POSTFIELDS => http_build_query($params),
    CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 10, CURLOPT_CONNECTTIMEOUT => 6];
  $local = true;
  // api.telegram.org у многих закрыт по IP — тогда идём через выбранный туннель или прокси
  if ($t['via'] === 'iface' && $t['iface'] !== '') {
    $opts[CURLOPT_INTERFACE] = $t['iface'];
    if ($ip = telegramRealIp()) {
      $opts[CURLOPT_RESOLVE] = ["api.telegram.org:443:$ip"];
      $local = false;
    }
  } elseif ($t['via'] === 'proxy' && $t['proxy'] !== '') {
    $opts[CURLOPT_PROXY] = $t['proxy'];
    $local = (bool)preg_match('#^socks[45]://#i', $t['proxy']);
  }
  if ($local && $pin = hostPin('api.telegram.org', 443)) {
    $opts[CURLOPT_RESOLVE] = [$pin];
  }
  $ch = curl_init('https://api.telegram.org/bot' . $t['tg_token'] . '/' . $method);
  curl_setopt_array($ch, $opts);
  $res = curl_exec($ch);
  $errno = curl_errno($ch);
  $err = curl_error($ch);
  curl_close($ch);
  $j = json_decode((string)$res, true);
  if (!empty($j['ok'])) {
    return ['ok' => true, 'result' => $j['result'] ?? null];
  }
  if (isset($j['description'])) {
    // Telegram ответил — значит, путь работает, дело в токене или ID чата
    return ['ok' => false, 'error' => (string)$j['description'], 'code' => (int)($j['error_code'] ?? 0)];
  }
  $why = [6 => 'имя api.telegram.org не находится', 5 => 'имя прокси не находится', 7 => 'нет соединения', 28 => 'нет ответа за 10 секунд',
    35 => 'соединение оборвано при установке TLS', 45 => 'интерфейс не найден, выключен или без адреса', 56 => 'соединение оборвано', 97 => 'прокси отказал'][$errno]
    ?? preg_replace('#//[^@/\s]+@#', '//••••@', $err ?: 'ошибка отправки');
  return ['ok' => false, 'error' => notifyVia($t) . ': ' . $why, 'code' => null];
}

// Чаты, из которых боту недавно писали, — чтобы не узнавать ID чата вручную. Telegram хранит сообщения сутки.
// offset не передаём: сообщения не отмечаются прочитанными и остаются тому, кто ещё опрашивает этого бота
function tgChats(): array
{
  $t = uiSettings()['notify'];
  if (empty($t['tg_token'])) {
    return ['error' => 'Сначала укажите токен бота.'];
  }
  $r = tgCall($t, 'getUpdates', ['limit' => 100, 'timeout' => 0]);
  if (!$r['ok']) {
    if ($r['code'] === 401 || $r['code'] === 404) {
      return ['error' => 'Telegram не принял токен — проверьте, что он скопирован у @BotFather целиком.'];
    }
    if ($r['code'] === 409) {
      return ['error' => stripos($r['error'], 'webhook') !== false
        ? 'У этого бота включён webhook — им пользуется другая программа, и сообщения отсюда не прочитать. Создайте для уведомлений отдельного бота у @BotFather.'
        : 'Этого бота прямо сейчас опрашивает другая программа. Создайте для уведомлений отдельного бота у @BotFather или укажите ID чата вручную.'];
    }
    return ['error' => 'Telegram: ' . $r['error']];
  }
  $chats = [];
  foreach (is_array($r['result']) ? $r['result'] : [] as $u) {
    foreach (['message', 'edited_message', 'channel_post', 'edited_channel_post', 'my_chat_member', 'chat_member', 'chat_join_request'] as $k) {
      $c = $u[$k]['chat'] ?? null;
      if (!is_array($c) || !isset($c['id'])) {
        continue;
      }
      $name = trim((string)($c['title'] ?? trim(($c['first_name'] ?? '') . ' ' . ($c['last_name'] ?? ''))));
      // более позднее сообщение из того же чата заменяет раннее и уходит в конец
      unset($chats[(string)$c['id']]);
      $chats[(string)$c['id']] = ['id' => (string)$c['id'], 'type' => (string)($c['type'] ?? ''),
        'name' => preg_match('/^.{0,60}/us', $name, $m) ? $m[0] : '', 'username' => (string)($c['username'] ?? '')];
    }
  }
  return ['chats' => array_reverse(array_values($chats))];
}

// Какой бот подключён и в какой чат он пишет — чтобы по токену из точек и числу ID было видно, что это.
// getMe и getChat сообщений не забирают и другой программе, которая опрашивает бота, не мешают
function tgInfo(): array
{
  $t = uiSettings()['notify'];
  if (empty($t['tg_token'])) {
    return ['bot' => null, 'chat' => null];
  }
  $cut = fn($s) => preg_match('/^.{0,60}/us', trim((string)$s), $m) ? $m[0] : '';
  $r = tgCall($t, 'getMe', []);
  if (!$r['ok']) {
    return ['bot' => null, 'chat' => null, 'error' => $r['code'] === 401 || $r['code'] === 404
      ? 'Telegram не принял токен — бот удалён или токен заменён. Возьмите новый токен у @BotFather.'
      : 'Telegram: ' . $r['error']];
  }
  $out = ['bot' => ['name' => $cut($r['result']['first_name'] ?? ''), 'username' => (string)($r['result']['username'] ?? '')], 'chat' => null];
  if ($t['tg_chat'] === '') {
    return $out;
  }
  $c = tgCall($t, 'getChat', ['chat_id' => $t['tg_chat']]);
  if (!$c['ok']) {
    // 400 «chat not found» — боту в этот чат не писали или ID с ошибкой; 403 — бота оттуда убрали или заблокировали
    $out['chat_error'] = $c['code'] === 400 ? 'бот не видит этот чат — проверьте ID или напишите боту любое сообщение'
      : ($c['code'] === 403 ? 'бота убрали из этого чата или заблокировали' : $c['error']);
    return $out;
  }
  $c = $c['result'];
  $out['chat'] = ['name' => $cut($c['title'] ?? trim(($c['first_name'] ?? '') . ' ' . ($c['last_name'] ?? ''))),
    'type' => (string)($c['type'] ?? ''), 'username' => (string)($c['username'] ?? '')];
  return $out;
}

// Местный DNS может отдавать для api.telegram.org адрес, который через туннель не работает: FakeIP podkop
// (198.18.0.0/15) или заглушку. Тогда настоящий адрес спрашиваем у защищённого DNS; запасной — постоянный адрес Telegram
function telegramRealIp(): ?string
{
  $sys = hostIps('api.telegram.org');
  if ($sys && !array_filter($sys, fn($ip) => ipInEntry(inet_pton($ip), '198.18.0.0/15') || ipInEntry(inet_pton($ip), '127.0.0.0/8') || ipInEntry(inet_pton($ip), '0.0.0.0/8'))) {
    return null;
  }
  foreach (DIAG_DOH as [, $server, $ip]) {
    $r = dohResolve($server, $ip, 'api.telegram.org');
    if ($r['ok'] && ($real = array_values(array_filter($r['ips'], 'isIp4')))) {
      return $real[0];
    }
  }
  return '149.154.167.220';
}

// Каким путём уходят уведомления — словами, без пароля прокси
function notifyVia(array $t): string
{
  if ($t['via'] === 'iface' && $t['iface'] !== '') {
    return "через интерфейс {$t['iface']}";
  }
  return $t['via'] === 'proxy' && $t['proxy'] !== '' ? 'через прокси ' . preg_replace('#^.*@#', '', preg_replace('#^\w+://#', '', $t['proxy'])) : 'напрямую';
}

function maskProxy(string $p): string
{
  return preg_replace('#://[^@/]+@#', '://••••@', $p);
}
