#!/bin/sh
# A repeated apply must still check and start lighttpd without staging files on flash.
set -eu
cd "$(dirname "$0")/../.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export NFQWS_UI_CONF_DIR="$work/ui" NFQWS_UI_LIGHTTPD="$work/lighttpd" NFQWS_UI_CRONTAB="$work/cron/root"
export NFQWS_UI_FAILED_CONF="$work/failed" NFQWS_UI_TEST=1
mkdir -p "$NFQWS_UI_LIGHTTPD/conf.d" "$work/cron"
sed '/^# uid, not the user name/,$d' src/bin/nfqws-ui-setup >"$work/setup-functions"
. "$work/setup-functions"
lighttpd() { echo check >>"$work/calls"; }
restart_lighttpd() { echo restart >>"$work/calls"; }
touch "$LMAIN"
load

# A directory timestamp catches temporary files even if they were immediately removed.
touch -t 200001010000 "$work/stamp"
mark_files() {
	for file do
		touch -r "$work/stamp" "$file" "${file%/*}"
	done
}
check_files() {
	for file do
		test -f "$file" && test ! "$file" -nt "$work/stamp" && test ! "${file%/*}" -nt "$work/stamp" || {
			echo "unexpected write near $file" >&2
			exit 1
		}
	done
}

# A user job without a final newline must not absorb the first job of the panel.
printf '0 4 * * * /bin/example' >"$CRONTAB"
chmod 644 "$CRONTAB"
CRON=false
mark_files "$CRONTAB"
cron_apply
check_files "$CRONTAB"
CRON=true
save
apply_web
cron_apply
grep -qx '0 4 \* \* \* /bin/example' "$CRONTAB"
case $(ls -ld "$CRONTAB") in -rw-r--r--*) ;; *) exit 1 ;; esac
test "$(grep -c 'NFQWS_UI_CLI=' "$CRONTAB")" = 2
mark_files "$WEB_JSON" "$LCONF" "$CRONTAB"
save
apply_web
cron_apply
check_files "$WEB_JSON" "$LCONF" "$CRONTAB"
printf 'check\nrestart\ncheck\nrestart\n' | cmp - "$work/calls"

# Repair the include mode in place. A correct mode must not trigger chmod again.
chmod 600 "$LCONF"
apply_web
case $(ls -ld "$LCONF") in -rw-r--r--*) ;; *) exit 1 ;; esac
(chmod() { return 1; }; apply_web)
check_files "$LCONF"

# An unreadable root crontab is not an empty one. Keep the saved preference on failure.
sed -n '/^cmd=\$1$/,$p' src/bin/nfqws-ui-setup >"$work/commands"
if (grep() { return 2; }; set -- cron off; . "$work/commands") >"$work/log" 2>&1; then exit 1; fi
grep -q 'не удалось изменить задания cron' "$work/log"
test "$(jget cron)" = true
test "$(grep -c 'NFQWS_UI_CLI=' "$CRONTAB")" = 2
check_files "$WEB_JSON" "$CRONTAB"

if (lighttpd() { return 1; }; apply_web) >/dev/null 2>&1; then exit 1; fi
check_files "$LCONF"
PORT=8101
if (mv() { return 1; }; save) 2>/dev/null; then exit 1; fi
test "$(jget port)" = 8090
save
apply_web
test "$(jget port)" = 8101
grep -q ':8101"' "$LCONF"
CRON=false
cron_apply
test "$(cat "$CRONTAB")" = '0 4 * * * /bin/example'
mark_files "$CRONTAB"
cron_apply
check_files "$CRONTAB"

# Reinstalling an identical pair must not stage files or touch key metadata.
(
	tls_module() { return 0; }
	HTTPS_PORT=8443
	CERT_FILE=$work/source.crt KEY_FILE=$work/source.key
	printf 'certificate A\n' >"$CERT_FILE"
	printf 'key A\n' >"$KEY_FILE"
	https_on 8443
	mark_files "$CRT" "$KEY"
	(chmod() { return 1; }; cp() { return 1; }; https_on 8443)
	check_files "$CRT" "$KEY"
	chmod 644 "$KEY"
	https_on 8443
	case $(ls -ld "$KEY") in -rw-------*) ;; *) exit 1 ;; esac
	check_files "$CRT" "$KEY"
	printf 'certificate B\n' >"$CERT_FILE"
	https_on 8443
	cmp "$CRT" "$CERT_FILE"
	test ! "$KEY" -nt "$work/stamp"
	mark_files "$CRT" "$KEY"
	printf 'key B\n' >"$KEY_FILE"
	https_on 8443
	cmp "$KEY" "$KEY_FILE"
	test ! "$CRT" -nt "$work/stamp"
	printf 'certificate A\n' >"$CERT_FILE"
	printf 'key A\n' >"$KEY_FILE"
	if (cp() { [ "$1" != "$KEY_FILE" ] && command cp "$@"; }; https_on 8443) 2>/dev/null; then exit 1; fi
	grep -qx 'certificate B' "$CRT"
	grep -qx 'key B' "$KEY"
	https_on 8443
	cmp "$CRT" "$CERT_FILE"
	cmp "$KEY" "$KEY_FILE"
)

# Entware has a separate cron.d file and an executable boot script.
R=$work/opt
SBIN=/opt/sbin PHP=/opt/bin/php-cgi WWW=/opt/share/www/nfqws-ui
CRONTAB=$R/etc/cron.d/nfqws-ui
BOOT_INIT=$R/etc/init.d/S81nfqws-ui
mkdir -p "$R/etc/init.d"
CRON=true
cron_apply
boot_init_apply
grep -q 'root NFQWS_UI_CLI=scan' "$CRONTAB"
test -x "$BOOT_INIT"
mark_files "$CRONTAB" "$BOOT_INIT"
cron_apply
boot_init_apply
check_files "$CRONTAB" "$BOOT_INIT"
# Failed updates of all three auxiliary files must not leave the old lighttpd running.
(
	: >"$work/calls"
	mv() { [ "$2" = "$LCONF" ] && command mv "$@"; }
	AUTH=false
	SBIN=/other/sbin
	JOB_PATH=/other/bin
	apply_setup
) 2>"$work/warnings"
grep -q 'не удалось применить задания cron' "$work/warnings"
grep -q 'не удалось сохранить скрипт запуска' "$work/warnings"
grep -q 'не удалось сохранить настройки интерфейса' "$work/warnings"
printf 'check\nrestart\n' | cmp - "$work/calls"

chmod 600 "$BOOT_INIT"
boot_init_apply
test -x "$BOOT_INIT"
CRON=false
cron_apply
test ! -e "$CRONTAB"
echo 'ok: keep identical settings, web config, cron and Entware boot files'
