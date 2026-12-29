<?php
// Server section: does the site open over plain HTTP (port 80), and if not — is it the profile's fault.
// Loaded by api.php (see LIB there), never opened directly.
defined('API_FILE') || exit;

const HTTP_BODY_MAX = 8192;
const HTTP_NET_ERRORS = [7, 18, 28, 52, 56];

function httpResult(string $host, ?int $code, int $errno, string $err, int $os, string $body, string $redirect): array
{
  $whole = $errno === 0 || ($errno === 23 && strlen($body) > HTTP_BODY_MAX);
  $isp = $code !== null && diagIspPage($host, ['ok' => true, 'code' => $code, 'redirect' => $redirect, 'size' => strlen($body)], $body);
  $ok = $code !== null && $whole && !$isp;
  $refused = $errno === 7 && (in_array($os, [111, 146], true) || stripos($err, 'refused') !== false);
  $reason = match (true) {
    $ok => null,
    $isp => 'вместо сайта приходит страница провайдера о блокировке',
    $refused => 'соединение отклонено',
    $code !== null && in_array($errno, HTTP_NET_ERRORS, true) => 'ответ начался и оборвался',
    $errno === 7 => 'не удалось подключиться',
    $errno === 28 => 'нет ответа (тайм-аут)',
    $errno === 52 => 'сервер ничего не ответил',
    $errno === 56 => 'соединение сброшено',
    default => $err ?: "ошибка $errno",
  };
  return ['ok' => $ok, 'code' => $code, 'isp_page' => $isp, 'refused' => $refused, 'unknown' => !$ok && !$isp && !in_array($errno, HTTP_NET_ERRORS, true), 'reason' => $reason];
}

function httpTry(string $host, string $ip, array $opts): array
{
  $ch = curl_init('http://' . $host . '/');
  $code = null;
  $body = '';
  curl_setopt_array($ch, [
    CURLOPT_RESOLVE => isIp($host) ? [] : ["$host:80:$ip"],
    CURLOPT_IPRESOLVE => CURL_IPRESOLVE_V4,
    CURLOPT_FOLLOWLOCATION => false,
    CURLOPT_CONNECTTIMEOUT => 5,
    CURLOPT_TIMEOUT => 8,
    CURLOPT_NOSIGNAL => 1,
    CURLOPT_USERAGENT => 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36',
    CURLOPT_HEADERFUNCTION => function ($ch, $h) use (&$code) {
      if (preg_match('#^HTTP/[\d.]+\s+(\d+)#', $h, $m)) {
        $code = (int)$m[1];
      }
      return strlen($h);
    },
    CURLOPT_WRITEFUNCTION => function ($ch, $chunk) use (&$body) {
      $body .= $chunk;
      return strlen($body) > HTTP_BODY_MAX ? 0 : strlen($chunk);
    },
  ] + $opts + diagIfaceOpt());
  curl_exec($ch);
  $r = httpResult($host, $code, curl_errno($ch), (string)curl_error($ch), (int)curl_getinfo($ch, CURLINFO_OS_ERRNO), $body, (string)curl_getinfo($ch, CURLINFO_REDIRECT_URL))
    + ['ms' => (int)round(curl_getinfo($ch, CURLINFO_TOTAL_TIME) * 1000), 'ip' => $ip, 'connected' => curl_getinfo($ch, CURLINFO_CONNECT_TIME) > 0];
  curl_close($ch);
  return $r;
}

function httpBlame(array $r, bool $seen): ?string
{
  return !empty($r['profile']) && !$r['ok'] && !$r['isp_page'] && !$r['unknown'] && $r['running'] && $seen && !empty($r['direct']['ok']) ? 'profile' : null;
}

function httpCheck(string $host, bool $force = false): ?array
{
  $all = array_values(array_filter(isIp($host) ? [$host] : hostIps($host), 'isIp4'));
  if (array_filter($all, fn($ip) => ipInEntry(inet_pton($ip), '198.18.0.0/15'))) {
    return null;
  }
  $profiles = currentProfiles();
  $cache = new ListCache();
  $routes = [];
  foreach ($all as $ip) {
    $profile = ipReserved($ip) ? null : (matchRoute($profiles, $host, [$ip], 'tcp', 80, 'http', $cache)['profile'] ?? null);
    if (!ipReserved($ip) && ($profile || $force)) {
      $routes[$ip] = $profile;
    }
  }
  if (!$routes) {
    return null;
  }
  $marked = policyProbeOpts();
  $r = null;
  foreach (array_slice($routes, 0, 2, true) as $ip => $profile) {
    $x = httpTry($host, (string)$ip, $marked) + ['profile' => $profile];
    if ($r === null || $x['ok'] || $x['connected']) {
      $r = $x;
    }
    if ($x['ok'] || $x['connected']) {
      break;
    }
  }
  $r += ['running' => findPid() !== null, 'cause' => null, 'direct' => null, 'busy' => false];
  if ($r['ok'] || $r['unknown'] || !$r['profile']) {
    return $r;
  }
  [$lo, $hi] = array_map('intval', explode(':', TEST_PORTS));
  $from = mt_rand($lo, $hi - 50);
  $r['direct'] = diagBypass(fn() => httpTry($host, $r['ip'], [CURLOPT_LOCALPORT => $from, CURLOPT_LOCALPORTRANGE => $hi - $from + 1]), true);
  if (!$r['direct']) {
    $r['busy'] = true;
    return $r;
  }
  $r['cause'] = httpBlame($r, $marked || (interceptInfo()['policy']['mode'] ?? '') !== 'only');
  return $r;
}

function httpFailed(array $r): bool
{
  $refused = !empty($r['refused']) && (empty($r['profile']) || empty($r['direct']) || !empty($r['direct']['unknown']) || !empty($r['direct']['refused']));
  return empty($r['ok']) && empty($r['unknown']) && !$refused;
}
