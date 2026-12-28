<?php
define('API_FILE', __FILE__);
$www = __DIR__ . '/../../src/www';
$api = file_get_contents("$www/api.php");
$map = require "$www/lib/map.php";
$post = substr($api, strpos($api, "if ((\$_SERVER['REQUEST_METHOD'] ?? '') !== 'POST')"));
preg_match_all("/\n(?:if \(\\\$cmd === |  case )'([a-z0-9_]+)'/", $post, $m);
$cmds = array_unique($m[1]);
foreach (['session', 'login', 'logout', 'state'] as $c) {
  if (!in_array($c, $cmds, true)) {
    fwrite(STDERR, "not found in api.php: $c\n");
    exit(1);
  }
}
$missing = array_diff($cmds, array_keys($map['cmd']));
if ($missing) {
  fwrite(STDERR, 'not in lib/map.php: ' . implode(', ', $missing) . "\n");
  exit(1);
}
foreach (['session', 'login', 'logout'] as $c) {
  if ($map['cmd'][$c] !== []) {
    fwrite(STDERR, "$c needs more than the common sections\n");
    exit(1);
  }
}
echo "ok\n";
