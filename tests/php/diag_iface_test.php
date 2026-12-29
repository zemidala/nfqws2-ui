<?php
define('API_FILE', __FILE__);
require __DIR__ . '/../../src/www/lib/diag.php';

$check = function (string $what, $got, $want) {
  if ($got !== $want) {
    throw new RuntimeException("$what: got " . var_export($got, true) . ', want ' . var_export($want, true));
  }
};
$iface = fn(string $name, bool $default) => ['name' => $name, 'up' => true, 'ip' => '192.0.2.2', 'default' => $default];

$check('one interface on the usual route locks the list', diagIfaceLocked([$iface('eth1', true)]) !== null, true);
$check('one interface off the usual route keeps the list open', diagIfaceLocked([$iface('tst0', false)]), null);
$check('two interfaces keep the list open', diagIfaceLocked([$iface('eth1', true), $iface('tst0', false)]), null);
$check('no interfaces keep the list open', diagIfaceLocked([]), null);

$GLOBALS['DIAG_IFACE'] = '';
$check('as usual adds no curl argument', diagIfaceCurl(), '');
$GLOBALS['DIAG_IFACE'] = 'tst0';
$check('chosen interface is bound by name in curl', diagIfaceCurl(), ' --interface ' . escapeshellarg('if!tst0'));
if (extension_loaded('curl')) {
  $GLOBALS['DIAG_IFACE'] = '';
  $check('as usual adds no curl option', diagIfaceOpt(), []);
  $GLOBALS['DIAG_IFACE'] = 'tst0';
  $check('chosen interface is bound by name in libcurl', diagIfaceOpt(), [CURLOPT_INTERFACE => 'if!tst0']);
}

echo "ok: interface choice helpers\n";
