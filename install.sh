#!/bin/sh
# Установщик nfqws2-ui для OpenWrt и Keenetic (Entware).
#   wget -qO- https://github.com/zemidala/nfqws2-ui/releases/latest/download/install.sh | sh
# Конкретная версия:  ... | sh -s -- v1.0.0
# https://github.com/zemidala/nfqws2-ui
set -e

REPO=zemidala/nfqws2-ui
VERSION=latest
[ -n "$1" ] && VERSION=$1
explicit=
if [ -n "$1" ] && [ "$1" != latest ]; then explicit=${NFQWS_UI_EXPLICIT-1}; fi

say() { printf '%s\n' "$*"; }
die() { printf '\nОшибка: %s\n' "$*" >&2; exit 1; }

installed_version() {
	case "$PM" in
	opkg)
		opkg status nfqws2-ui 2>/dev/null | awk '
			/^Version:/ { split($2, v, "-") }
			/^Status:.* installed$/ { installed = 1 }
			END { if (installed) print v[1] }' ;;
	apk)
		apk list -I nfqws2-ui 2>/dev/null | sed -n 's/^nfqws2-ui-\([0-9.]*\)-r[0-9].*/\1/p' ;;
	files)
		sed -n 's/^VERSION=//p' /usr/sbin/nfqws-ui-setup ;;
	esac
}

ver_gt() {
	awk -v a="$1" -v b="$2" 'BEGIN {
		if (split(a, x, ".") != 3 || split(b, y, ".") != 3) exit 1
		for (i = 1; i <= 3; i++) { if (x[i] + 0 > y[i] + 0) exit 0; if (x[i] + 0 < y[i] + 0) exit 1 }
		exit 1
	}'
}

check_version() {
	actual=$(installed_version) || actual=
	[ -n "$actual" ] || die "не удалось определить установленную версию nfqws2-ui после установки $V"
	[ "$actual" = "$V" ] || die "запрошена версия nfqws2-ui $V, но установлена $actual"
}

# Is a program on PATH. Not «command -v»: some firmwares' shells (Asuswrt-Merlin) lack «command»
have() {
	_o=$IFS
	IFS=:
	for _d in $PATH; do
		if [ -x "$_d/$1" ] && [ ! -d "$_d/$1" ]; then
			IFS=$_o
			return 0
		fi
	done
	IFS=$_o
	return 1
}

fetch() { # url [файл]
	# the same limits as nfqws-ui-setup: a stalled GitHub ends in an error within a minute, not hangs; -t only for
	# GNU wget (Entware), uclient-fetch (OpenWrt) and busybox know no -t
	if have wget; then
		if wget --help 2>&1 | grep -q -- '--tries'; then
			wget -q -T 20 -t 2 -O "${2:--}" "$1" && return 0
		else
			wget -q -T 20 -O "${2:--}" "$1" && return 0
		fi
		# a busybox wget without ssl_client cannot do HTTPS at all, while curl can
		have curl || return 1
	fi
	curl -fsSL -m 20 -o "${2:--}" "$1"
}

# Менеджер пакетов (opkg или apk) с ограничением времени: wget внутри opkg ждёт недоступный источник бесконечно,
# а следующий запуск упирается в «Could not lock opkg.lock». $1 — секунд, $2 — файл для вывода («-» — на экран),
# дальше — аргументы $PM. Код 124 — не дождались
pm_limited() {
	s=$1 log=$2
	shift 2
	if [ "$log" = - ]; then $PM "$@" & else $PM "$@" >"$log" 2>&1 & fi
	p=$! i=0
	while kill -0 $p 2>/dev/null; do
		if [ $i -ge "$s" ]; then
			kill_tree $p
			wait $p 2>/dev/null || :   # set -e: код убитого процесса не должен завершить установщик
			return 124
		fi
		sleep 1
		i=$((i + 1))
	done
	wait $p
}

# Процесс и всех его потомков (opkg запускает wget, который иначе остался бы висеть). Потомков — по номеру
# родителя в /proc: сначала список, потом kill, иначе осиротевшие перейдут к init
kill_tree() {
	kids=$(awk -v p="$1" '$4 == p { print $1 }' /proc/[0-9]*/stat 2>/dev/null)
	kill "$1" 2>/dev/null
	for c in $kids; do kill_tree "$c"; done
}

# Источники пакетов, которые не отвечают
dead_feeds() {
	cat $R/etc/opkg.conf $R/etc/opkg/*.conf 2>/dev/null | awk '$1 ~ /^src/ { print $3 }' | sort -u | while read -r u; do
		wget -q -T 10 -O /dev/null "$u/Packages.gz" 2>/dev/null || say "  $u"
	done
}

feed_hint() {
	d=$(dead_feeds)
	[ -n "$d" ] && say "Не отвечают источники пакетов:" && say "$d"
	if [ -n "$R" ] && cat $R/etc/opkg.conf $R/etc/opkg/*.conf 2>/dev/null | grep -q '^src.*bin\.entware\.net'; then
		say "Сервер Entware (bin.entware.net) бывает недоступен. Можно перейти на зеркало и повторить установку:"
		say "  sed -i 's#http://bin.entware.net/#http://mirrors.bfsu.edu.cn/entware/#' $R/etc/opkg.conf"
	fi
	[ -n "$d" ] && say "Ненужный источник можно убрать из ${R:-}/etc/opkg/ или /etc/opkg/customfeeds.conf."
	return 0
}

# uid, not the user name: on Asuswrt-Merlin the administrator is «admin» (or any name) with uid 0.
# Some firmwares have no id(1) in PATH — then the uid comes from /proc
my_uid() {
	u=$(id -u 2>/dev/null)
	[ -n "$u" ] || u=$(awk '/^Uid:/ { print $2; exit }' /proc/self/status 2>/dev/null)
	echo "${u:-?}"
}
U=$(my_uid)
[ "$U" = 0 ] || die "запускайте от пользователя с uid 0 (root, на Asuswrt-Merlin — администратор роутера); сейчас uid $U${USER:+, пользователь $USER}"

# --- где запускаемся ---
# R — корень пакетов: «/» на OpenWrt, «/opt» в Entware (Keenetic)
if [ -f /etc/openwrt_release ]; then
	R=
	. /etc/openwrt_release
	say "Система: ${DISTRIB_DESCRIPTION:-OpenWrt} (${DISTRIB_ARCH:-?})"
elif [ -x /opt/bin/opkg ]; then
	R=/opt
	PATH=/opt/sbin:/opt/bin:/opt/usr/sbin:/opt/usr/bin:/usr/sbin:/usr/bin:/sbin:/bin
	export PATH
	# uname на mipsel отвечает «mips» — архитектуру пакетов знает opkg (строка с наибольшим приоритетом)
	ARCH=$(opkg print-architecture 2>/dev/null | awk '$1 == "arch" && $2 != "all" && $2 != "noarch" && $3 + 0 >= p { p = $3 + 0; a = $2 } END { print a }')
	# Entware is not only on Keenetic (Asuswrt-Merlin, Padavan…): ndmc is Keenetic's own command line
	if [ -x /bin/ndmc ] || [ -x /usr/bin/ndmc ]; then SYS=Keenetic; else SYS=Entware; fi
	say "Система: ${SYS} / Entware (${ARCH:-$(uname -m)})"
	# the package is «all»; opkg of some Entware builds lists no «all» architecture and calls it incompatible
	opkg print-architecture 2>/dev/null | grep -q '^arch all ' || ADD_ARCH=--add-arch=all:100
else
	die "нужен OpenWrt или Keenetic с Entware (не найдены /etc/openwrt_release и /opt/bin/opkg)"
fi

if [ ! -x $R/usr/bin/nfqws2 ] || [ ! -f $R/etc/nfqws2/nfqws2.conf ]; then
	die "nfqws2 не найден. Сначала установите nfqws2-keenetic: https://github.com/nfqws/nfqws2-keenetic"
fi

if [ -n "$R" ]; then
	PM=opkg
elif have opkg; then
	PM=opkg
elif have apk; then
	PM=apk
else
	die "не найден менеджер пакетов opkg или apk"
fi

# --- версия и файлы ---
if [ "$VERSION" = latest ]; then
	VERSION=$(fetch "https://api.github.com/repos/$REPO/releases/latest" 2>/dev/null | sed -n 's/.*"tag_name" *: *"\([^"]*\)".*/\1/p' | head -n1)
	# API отказал (403 — лимит запросов на общий адрес провайдера): номер есть в имени пакета в sha256sums.txt
	[ -n "$VERSION" ] || VERSION=$(fetch "https://github.com/$REPO/releases/latest/download/sha256sums.txt" 2>/dev/null |
		sed -n 's/.*nfqws2-ui_\([0-9][0-9.]*\)-[0-9]*_.*/\1/p' | head -n1)
	[ -n "$VERSION" ] || die "не удалось узнать последнюю версию (нет доступа к github.com?). Укажите версию: sh -s -- v1.0.0"
fi
case "$VERSION" in v*) ;; *) VERSION=v$VERSION ;; esac
V=${VERSION#v}
BASE="https://github.com/$REPO/releases/download/$VERSION"
if [ -n "$R" ]; then
	FILE=nfqws2-ui_${V}-1_all_entware.ipk
elif [ "$PM" = opkg ]; then
	FILE=nfqws2-ui_${V}-1_all.ipk
else
	FILE=nfqws2-ui_${V}-1_all.apk
fi

TMP=/tmp/nfqws2-ui-install.$$
trap 'rm -rf "$TMP"' EXIT INT TERM
mkdir -p "$TMP"
say "Скачиваю nfqws2-ui $VERSION…"
fetch "$BASE/sha256sums.txt" "$TMP/sha256sums.txt" || die "не удалось скачать sha256sums.txt"
# Пакет .apk есть начиная с версии 1.18.0 — более ранние на apk ставятся файлами из архива
[ "$PM" = apk ] && ! grep -q " $FILE\$" "$TMP/sha256sums.txt" && PM=files FILE=nfqws2-ui_${V}.tar.gz
fetch "$BASE/$FILE" "$TMP/$FILE" || {
	[ -n "$R" ] && die "не удалось скачать $BASE/$FILE (пакет для Keenetic есть начиная с версии 1.4.0)"
	die "не удалось скачать $BASE/$FILE"
}
( cd "$TMP" && grep " $FILE\$" sha256sums.txt > sum.txt && sha256sum -c sum.txt >/dev/null 2>&1 ) || die "контрольная сумма $FILE не совпала — файл повреждён или подменён"

# --- установка ---
if [ "$PM" = opkg ]; then
	# Другой opkg (часто — повисший от прошлой попытки) держит блокировку: наш упал бы с «Could not lock opkg.lock»
	if busy=$(ps w 2>/dev/null | grep -E '[o]pkg .*(install|update|upgrade|remove)|[w]get.*opkg'); then
		say "$busy"
		die "уже работает другой opkg (выше). Дождитесь, пока он закончит, или остановите его: kill <число из первой колонки> — и запустите установку снова"
	fi
	say "Обновляю список пакетов…"
	# Один недоступный источник (часто — от удалённого пакета) даёт ошибку всего opkg update, хотя нужные списки
	# скачались. Не останавливаемся: если зависимостей действительно не найти, остановит opkg install ниже.
	rc=0
	pm_limited 120 "$TMP/opkg-update.log" update || rc=$?   # set -e: ненулевой код разбираем сами
	case $rc in
	0) ;;
	124)
		say "Внимание: список пакетов не обновился за 2 минуты — продолжаю с тем, что уже скачано."
		feed_hint ;;
	*)
		say "Внимание: часть источников пакетов недоступна — продолжаю с тем, что скачалось:"
		grep -o 'https\{0,1\}://[^ ,]*Packages\.gz' "$TMP/opkg-update.log" | sort -u | sed 's/^/  /'
		say "  (ненужный источник можно убрать из ${R:-}/etc/opkg/ или /etc/opkg/customfeeds.conf)"
		grep -q 'bin\.entware\.net' "$TMP/opkg-update.log" && ENTWARE_DEAD=1 ;;
	esac
	# nfqws2 is here (checked above), but not as the nfqws2-keenetic package (installed by hand, or under another
	# name on Asuswrt-Merlin): opkg would refuse the dependency. Then the other dependencies first, the package
	# itself without the dependency check
	NODEPS=
	if [ -n "$R" ] && ! opkg status nfqws2-keenetic 2>/dev/null | grep -q '^Status:.*installed'; then
		say "nfqws2 стоит не пакетом nfqws2-keenetic — ставлю остальные зависимости отдельно…"
		rc=0
		pm_limited 600 - install $ADD_ARCH lighttpd lighttpd-mod-cgi lighttpd-mod-rewrite lighttpd-mod-setenv php8-cgi php8-mod-session php8-mod-curl curl cron || rc=$?
		[ $rc = 0 ] || { feed_hint; die "не удалось поставить зависимости (lighttpd, php8, curl, cron) — см. выше"; }
		NODEPS=--nodeps
	fi
	say "Ставлю nfqws2-ui и зависимости (lighttpd, php8)…"
	downgrade=
	if [ -n "$explicit" ] && ver_gt "$(installed_version)" "$V"; then
		downgrade=--force-downgrade
	fi
	# NFQWS_UI_FORCE=1 (nfqws-ui update --force) — поставить заново ту же версию
	rc=0
	pm_limited 600 - install $ADD_ARCH $NODEPS $downgrade ${NFQWS_UI_FORCE:+--force-reinstall} "$TMP/$FILE" || rc=$?
	case $rc in
	0) ;;
	124)
		feed_hint
		die "установка не закончилась за 10 минут и остановлена — скорее всего, не отвечает источник пакетов (см. выше)" ;;
	*)
		if [ -n "${ENTWARE_DEAD:-}" ]; then
			# без основного источника opkg не знает зависимостей (cron, lighttpd, php8) и пишет путаное
			# «Unknown package» / «incompatible with the architectures»
			say "Основной источник Entware (bin.entware.net) не ответил, поэтому зависимости (lighttpd, php8, cron) взять неоткуда."
			say "Повторите установку позже или перейдите на зеркало и повторите:"
			say "  sed -i 's#http://bin.entware.net/#http://mirrors.bfsu.edu.cn/entware/#' $R/etc/opkg.conf"
		fi
		die "opkg install не прошёл (см. выше)" ;;
	esac
elif [ "$PM" = apk ]; then
	if busy=$(ps w 2>/dev/null | grep -E '[a]pk .*(add|del|update|upgrade|fix)'); then
		say "$busy"
		die "уже работает другой apk (выше). Дождитесь, пока он закончит, или остановите его: kill <число из первой колонки> — и запустите установку снова"
	fi
	say "Обновляю список пакетов…"
	rc=0
	pm_limited 120 "$TMP/apk-update.log" update || rc=$?
	case $rc in
	0) ;;
	124) say "Внимание: список пакетов не обновился за 2 минуты — продолжаю с тем, что уже скачано." ;;
	*)
		say "Внимание: часть источников пакетов недоступна — продолжаю с тем, что скачалось:"
		grep -i 'error\|warning' "$TMP/apk-update.log" | sed 's/^/  /' ;;
	esac
	say "Ставлю nfqws2-ui и зависимости (lighttpd, php8)…"
	# Пакет не подписан своим ключом (своего репозитория нет) — подлинность проверена суммой выше.
	# Та же версия заново (nfqws-ui update --force): apk add её пропустит, а apk fix --reinstall без репозитория
	# пакет не найдёт — раскладываем файлы пакета поверх установленных. apk extract не перезаписывает файлы,
	# поэтому сначала во временную папку: если распаковка сорвётся, установленное останется целым
	if [ -n "$NFQWS_UI_FORCE" ] && [ "$(installed_version)" = "$V" ]; then
		mkdir "$TMP/x"
		apk extract --allow-untrusted --destination "$TMP/x" "$TMP/$FILE" >/dev/null || die "не удалось распаковать $FILE"
		cp -a "$TMP/x/www" "$TMP/x/usr" / || die "не удалось разложить файлы пакета"
		/usr/sbin/nfqws-ui-setup apply
	else
		rc=0
		pm_limited 600 - add --allow-untrusted "$TMP/$FILE" || rc=$?
		case $rc in
		0) ;;
		124) die "установка не закончилась за 10 минут и остановлена — скорее всего, не отвечает источник пакетов" ;;
		*) die "apk add не прошёл (см. выше)" ;;
		esac
	fi
else
	apk update >/dev/null || die "apk update не прошёл"
	apk add lighttpd lighttpd-mod-cgi lighttpd-mod-rewrite lighttpd-mod-setenv php8-cgi php8-mod-session php8-mod-curl curl || die "не удалось поставить зависимости"
	tar -xzf "$TMP/$FILE" -C /
	chmod 755 /usr/sbin/nfqws-ui-setup /usr/sbin/nfqws-ui
	tar -tzf "$TMP/$FILE" | grep -q 'usr/sbin/nfqws2-ui$' || rm -f /usr/sbin/nfqws2-ui /usr/sbin/nfqws2-ui-setup
	mkdir -p /etc/nfqws-ui && chmod 700 /etc/nfqws-ui
	touch /etc/nfqws-ui/.manual
	/usr/sbin/nfqws-ui-setup apply
fi
check_version
if [ "$PM" = files ]; then
	say ""
	say "nfqws2-ui установлен. Вход — логин root и его пароль. Удаление: nfqws-ui-setup uninstall"
fi
