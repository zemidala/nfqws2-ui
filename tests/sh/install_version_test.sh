#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
sed '/^have() {/,$d' install.sh >"$work/functions"
sed -n '/^[[:space:]]*downgrade=$/,/^[[:space:]]*fi$/p' install.sh >"$work/flags"

opkg() {
	printf 'Status: install user installed\nVersion: %s-1\n' "$current"
}

apk() {
	printf 'nfqws2-ui-%s-r1 aarch64 [installed]\n' "$current"
}

check_flag() (
	current=$1
	expected=$3
	set -- "$2"
	. "$work/functions"
	PM=opkg
	V=${VERSION#v}
	[ "$V" != latest ] || V=1.41.0
	. "$work/flags"
	[ "$downgrade" = "$expected" ]
)

check_flag 1.43.0 v1.41.0 --force-downgrade
check_flag 1.10.0 1.9.9 --force-downgrade
check_flag 2.0.0 v1.99.99 --force-downgrade
check_flag 1.2.11 v1.2.9 --force-downgrade
check_flag 1.9.9 v1.10.0 ''
check_flag 1.41.0 v1.41.0 ''
check_flag 1.43.0 latest ''
NFQWS_UI_EXPLICIT= check_flag 1.43.0 v1.41.0 ''

set -- v1.41.0
. "$work/functions"
V=1.41.0
for PM in opkg apk; do
	current=1.41.0
	check_version
	current=1.43.0
	if (check_version) 2>"$work/error"; then exit 1; fi
	grep -q '1\.41\.0.*1\.43\.0' "$work/error"
	current=
	if (check_version) 2>"$work/error"; then exit 1; fi
done
echo "install_version OK"
