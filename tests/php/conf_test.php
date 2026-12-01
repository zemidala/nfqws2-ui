<?php
// Offline draft parsing: php tests/php/conf_test.php
define('API_FILE', __FILE__);
const CONF_VARS = ['NFQWS_ARGS_CUSTOM', 'NFQWS_EXTRA_ARGS', 'MODE_LIST', 'LOG_LEVEL', 'TCP_PORTS'];
const UI_CONF_DIR = __DIR__;
const CONF_DIR = __DIR__;
require __DIR__ . '/../../src/www/lib/conf.php';
require __DIR__ . '/../../src/www/lib/adapt.php';
require __DIR__ . '/../../src/www/lib/fixes.php';
require __DIR__ . '/../../src/www/lib/learn.php';

$text = <<<'CONF'
# A multiline value followed by a reference to the previous assignment.
MODE_LIST='--hostlist=/etc/nfqws2/lists/user.list'
NFQWS_EXTRA_ARGS="${MODE_LIST}"
NFQWS_ARGS_CUSTOM="--filter-tcp=443
--payload=tls_client_hello"   # profile
NFQWS_ARGS_CUSTOM="$NFQWS_ARGS_CUSTOM --new --name=example"
CONF;

$values = confParse($text);
if ($values['NFQWS_EXTRA_ARGS'] !== $values['MODE_LIST']
  || $values['NFQWS_ARGS_CUSTOM'] !== "--filter-tcp=443\n--payload=tls_client_hello --new --name=example") {
  throw new RuntimeException('Unexpected values after expanding the draft');
}
if (confParse($text . "\nprintf '%s' test\n", $line) !== null || $line !== 7
  || confParse("MODE_LIST=\"missing quote\n") !== null) {
  throw new RuntimeException('Only complete assignments and comments are valid in a draft');
}
// Legacy configs must still work without rewriting their assignments.
foreach (['LOG_LEVEL=0', 'LOG_LEVEL=${LOG_LEVEL:-0}', 'export LOG_LEVEL=0', 'LOG_LEVEL=0;', 'export LOG_LEVEL="${LOG_LEVEL:-0}"; # log'] as $line) {
  $native = checkedConfValues("LOG_LEVEL=\n" . $line, $error);
  if (($native['LOG_LEVEL'] ?? null) !== '0') {
    throw new RuntimeException("Cannot validate $line on save");
  }
  if ((confParse($line)['LOG_LEVEL'] ?? null) !== '0') {
    throw new RuntimeException("Cannot preview $line");
  }
}
foreach (['' => '0', '0' => '0', '1' => '1'] as $value => $expected) {
  $line = "LOG_LEVEL=$value\n" . 'LOG_LEVEL="${LOG_LEVEL:-0}"';
  if (confParse($line)['LOG_LEVEL'] !== $expected) {
    throw new RuntimeException('Use the default only for an unset or empty variable');
  }
}
if (confParse('LOG_LEVEL=0; echo other', $badLine) !== null || $badLine !== 1) {
  throw new RuntimeException('A trailing semicolon must not allow a second command in a draft');
}
// Full shell syntax still works on save even when the preview cannot expand it.
$complex = 'LOG_LEVEL=${UNSET_TEST_VALUE:-"0"}';
if (confParse($complex) !== null || (checkedConfValues("UNSET_TEST_VALUE=\n" . $complex, $error)['LOG_LEVEL'] ?? null) !== '0') {
  throw new RuntimeException('An unavailable preview must not block a valid save');
}
foreach ([false, true] as $checkBinary) {
  $result = lintDraft([], "LOG_LEVEL=0; echo other\n", $checkBinary);
  if ($result['dry_run'] !== null || !str_contains($result['issues'][0]['msg'], 'Строка 1')) {
    throw new RuntimeException('An unsupported draft or import must stop before shell and binary checks');
  }
}
$ports = "TCP_PORTS=80\nTCP_PORTS=443 # https\n";
$changed = confSetVar($ports, 'TCP_PORTS', '8443');
if ($changed !== "TCP_PORTS=80\nTCP_PORTS=8443 # https\n" || confParse($changed)['TCP_PORTS'] !== '8443') {
  throw new RuntimeException('Update only the last assignment and keep the trailing comment');
}
$profiles = <<<'CONF'
NFQWS_ARGS_CUSTOM="first"
  NFQWS_ARGS_CUSTOM="second
    third" # keep
CONF;
$name = 'NFQWS_ARGS_CUSTOM';
if (confRawVars($profiles)[$name] !== "second\n    third" || tokenIndent($profiles, $name, 1) !== '    '
  || editTokenInText($profiles, $name, 1, 'last') !== str_replace('third', 'last', $profiles)
  || appendTokenInText($profiles, $name, 'last') !== str_replace('third', "third\n    last", $profiles)) {
  throw new RuntimeException('Read and edit tokens and indentation in the same assignment');
}
if (confSetVar("TCP_PORTS=80\nTCP_PORTS=\"44\"3 # keep\n", 'TCP_PORTS', '8443') !== "TCP_PORTS=80\nTCP_PORTS=8443 # keep\n") {
  throw new RuntimeException('Replace the whole value even if only part of it was quoted');
}
$legacy = "LOG_LEVEL=1\n  export LOG_LEVEL=0; # log\nTCP_PORTS=443; # ports\n";
if (confRawVars($legacy)['LOG_LEVEL'] !== '0' || confRawVars($legacy)['TCP_PORTS'] !== '443'
  || confSetVar($legacy, 'LOG_LEVEL', '2') !== str_replace('LOG_LEVEL=0', 'LOG_LEVEL=2', $legacy)
  || confSetVar($legacy, 'TCP_PORTS', '8443') !== str_replace('TCP_PORTS=443', 'TCP_PORTS=8443', $legacy)) {
  throw new RuntimeException('Keep export, indentation, semicolons and comments on the effective line');
}
echo "ok: config assignments\n";
