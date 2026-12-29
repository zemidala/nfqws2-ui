<?php
define('API_FILE', __FILE__);
require __DIR__ . '/../../src/www/lib/diag.php';

$check = function (string $what, $got, $want) {
  if ($got !== $want) {
    throw new RuntimeException("$what: got " . var_export($got, true) . ', want ' . var_export($want, true));
  }
};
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
