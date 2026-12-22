#!/bin/sh
# Exercise the real config generator and port checks without touching a running service.
set -eu
cd "$(dirname "$0")/../.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export NFQWS_UI_CONF_DIR="$work/ui" NFQWS_UI_LIGHTTPD="$work/lighttpd" NFQWS_UI_TEST= NFQWS_UI_FAILED_CONF="$work/failed.conf"
mkdir -p "$NFQWS_UI_LIGHTTPD/conf.d"
sed '/^# uid, not the user name/,$d' src/bin/nfqws-ui-setup >"$work/setup-functions"
. "$work/setup-functions"
touch "$LMAIN"
load
PORT=8100 HTTPS_PORT=8443
save
generate >"$LCONF"
cp "$LCONF" "$work/old"
cp "$WEB_JSON" "$work/settings"

sleep() { :; }
lighttpd() { [ "$mode" != syntax ]; }
pidof() {
	case "$mode" in
		missing) [ "$PORT" = 8100 ] ;;
		both) return 1 ;;
	esac
}
have() { [ "$1" = netstat ]; }
netstat() {
	echo 'tcp 0 0 0.0.0.0:8100'
	echo 'tcp 0 0 0.0.0.0:8443'
	echo 'tcp 0 0 0.0.0.0:8444'
	[ "$mode" = silent ] || echo 'tcp 0 0 0.0.0.0:8101'
}
svc() {
	[ "$2" = restart ] || return 0
	if [ ! -f "$LCONF" ]; then echo shared >>"$work/calls"; return 255; fi
	echo "$PORT $HTTPS_PORT" >>"$work/calls"
	return 255
}

PORT=8101 HTTPS_PORT=8444
for mode in syntax missing silent both; do
	: >"$work/calls"
	if (apply_web; save) >"$work/log" 2>&1; then
		echo "unexpected success: $mode" >&2
		exit 1
	fi
	cmp "$work/old" "$LCONF"
	cmp "$work/settings" "$WEB_JSON"
	if [ "$mode" = syntax ]; then
		test ! -s "$work/calls"
	else
		printf '8101 8444\n8100 8443\n' | cmp - "$work/calls"
	fi
	case "$mode" in
		silent) grep -q 'порт 8101' "$work/log" ;;
		both) grep -q 'не запустился на прежних портах' "$work/log" ;;
	esac
done

# Older installations may only have the include. A manual one is replaced only on adopt.
rm "$WEB_JSON"
mode=silent
for kind in generated manual; do
	if [ "$kind" = manual ]; then
		sed '1d' "$work/old" >"$LCONF"
		(load; test "$MANAGED" = false)
	fi
	cp "$LCONF" "$work/current"
	: >"$work/calls"
	if (apply_web; save) >"$work/log" 2>&1; then exit 1; fi
	cmp "$work/current" "$LCONF"
	test ! -f "$WEB_JSON"
	printf '8101 8444\n8100 8443\n' | cmp - "$work/calls"
done

# The first install must leave other sites running without the failed include.
rm "$LCONF"
echo 'server.port = 8080' >"$LMAIN"
mode=silent
: >"$work/calls"
if (apply_web) >"$work/log" 2>&1; then exit 1; fi
test ! -f "$LCONF"
printf '8101 8444\nshared\n' | cmp - "$work/calls"
grep -q ':8101"' "$NFQWS_UI_FAILED_CONF"
grep -q "Отклонённый конфиг сохранён: $NFQWS_UI_FAILED_CONF" "$work/log"
grep -q 'не слушает новые порты' "$work/log"
(status) 2>/dev/null | grep -q "Конфиг lighttpd:     НЕТ"
(status) 2>/dev/null | grep -q "последний отклонённый: $NFQWS_UI_FAILED_CONF"

mode=ok
: >"$work/calls"
apply_web
save
grep -q ':8101"' "$LCONF"
test "$(jget port)" = 8101
test "$(cat "$work/calls")" = "8101 8444"
test ! -f "$NFQWS_UI_FAILED_CONF"
(status) 2>/dev/null | grep -q "Конфиг lighttpd:     $LCONF (собирается"

# Entware's lighttpd package resets PROCS=lighttpd; then a restart sees Keenetic's own lighttpd as ours.
R=$work/opt
mkdir -p "$R/etc/init.d"
fix_procs
printf '#!/bin/sh\nENABLED=yes\nPROCS=lighttpd\nARGS="-f x"\n' >"$R/etc/init.d/S80lighttpd"
fix_procs >/dev/null
grep -qx "PROCS=$R/sbin/lighttpd" "$R/etc/init.d/S80lighttpd"
grep -qx 'ARGS="-f x"' "$R/etc/init.d/S80lighttpd"
printf 'PROCS=/opt/sbin/lighttpd\n' >"$R/etc/init.d/S80lighttpd"
fix_procs
grep -qx 'PROCS=/opt/sbin/lighttpd' "$R/etc/init.d/S80lighttpd"
printf '#!/bin/sh\n' >"$R/etc/init.d/S80lighttpd"
chmod +x "$R/etc/init.d/S80lighttpd"
no_lighttpd_init && exit 1
rm "$R/etc/init.d/S80lighttpd"
no_lighttpd_init
(R=; no_lighttpd_init) && exit 1

# At boot Entware may leave lighttpd down: no S80lighttpd, or PROCS=lighttpd while the firmware's lighttpd runs.
(
	BOOT_INIT=$R/etc/init.d/S81nfqws-ui SBIN=$R/sbin
	boot_init_apply
	test -x "$BOOT_INIT"
	grep -qx "case \"\$1\" in start) \[ ! -x $R/sbin/nfqws-ui-setup \] || $R/sbin/nfqws-ui-setup boot ;; esac" "$BOOT_INIT"
	sh "$BOOT_INIT" start
	MANAGED=true
	(R=; BOOT_INIT=$work/none; boot_init_apply; test ! -e "$work/none")
	mkdir -p "$R/sbin"
	printf '#!/bin/sh\necho "direct $*" >>"%s"\n' "$work/boot" >"$R/sbin/lighttpd"
	chmod +x "$R/sbin/lighttpd"
	svc() { echo "svc $*" >>"$work/boot"; }
	running=
	pidof() { [ "$1" = "$R/sbin/lighttpd" ] && [ -n "$running" ] && echo 7; }
	: >"$work/boot"
	boot_lighttpd
	test "$(cat "$work/boot")" = "direct -f $LMAIN"
	printf '#!/bin/sh\nPROCS=lighttpd\n' >"$R/etc/init.d/S80lighttpd"
	chmod +x "$R/etc/init.d/S80lighttpd"
	: >"$work/boot"
	boot_lighttpd >/dev/null
	test "$(cat "$work/boot")" = 'svc lighttpd start'
	grep -qx "PROCS=$R/sbin/lighttpd" "$R/etc/init.d/S80lighttpd"
	running=1
	: >"$work/boot"
	boot_lighttpd
	test ! -s "$work/boot"
	running=
	MANAGED=false
	boot_lighttpd
	test ! -s "$work/boot"
	MANAGED=true
	mv "$LCONF" "$work/lconf"
	boot_lighttpd
	test ! -s "$work/boot"
	mv "$work/lconf" "$LCONF"
	rm -f "$R/etc/init.d/S80lighttpd" "$BOOT_INIT" "$R/sbin/lighttpd"
)

# A lighttpd package update leaves the running copy on a deleted file: pidof /opt/sbin/lighttpd misses it.
PROC_DIR=$work/proc R=/opt
mkdir -p "$PROC_DIR"
echo '/opt/sbin/lighttpd (deleted)' >"$PROC_DIR/11"
echo /usr/sbin/lighttpd >"$PROC_DIR/12"
echo /opt/sbin/lighttpd >"$PROC_DIR/13"
echo '/opt/tmp/lighttpd (deleted)' >"$PROC_DIR/14"
echo '/usr/sbin/lighttpd (deleted)' >"$PROC_DIR/15"
(
	pidof() { echo 11 12 13 14 15; }
	readlink() { f=${1%/exe}; cat "$f" 2>/dev/null; }
	test "$(echo $(stale_lighttpd))" = '11 14'
	kill() { echo "$*" >>"$work/kills"; rm -f "$PROC_DIR/11" "$PROC_DIR/14"; }
	: >"$work/kills"
	stop_stale_lighttpd
	test "$(cat "$work/kills")" = '11 14'
	test -z "$(stale_lighttpd)"
	: >"$work/kills"
	stop_stale_lighttpd
	test ! -s "$work/kills"
)
echo 'ok: restore the previous lighttpd config and check the original ports'
