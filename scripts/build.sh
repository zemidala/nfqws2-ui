#!/bin/sh
# Сборка пакетов nfqws2-ui: .ipk для OpenWrt, .ipk для Entware (Keenetic), .apk для OpenWrt 25+ и архив для ручной установки.
# Результат — в dist/. Нужны GNU tar и gzip (Linux, WSL, Git Bash).
set -e
cd "$(dirname "$0")/.."
VERSION=${1:-$(cat VERSION)}
VERSION=${VERSION#v}
OUT=dist
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT
# Время файлов — от последнего коммита (сборка повторяема). Если в рабочей копии есть незакоммиченные правки,
# берём текущее время: иначе пересборка даёт файлы с прежним временем, и браузер считает index.html неизменившимся.
if git diff --quiet HEAD -- 2>/dev/null; then
	export SOURCE_DATE_EPOCH=${SOURCE_DATE_EPOCH:-$(git log -1 --format=%ct 2>/dev/null || date +%s)}
else
	export SOURCE_DATE_EPOCH=${SOURCE_DATE_EPOCH:-$(date +%s)}
fi
TAR="tar --owner=0 --group=0 --numeric-owner --sort=name --mtime=@$SOURCE_DATE_EPOCH"

rm -rf "$OUT"; mkdir -p "$OUT"

# lib/map.php (which server sections each command loads) must match the code, or a command may miss a function
if command -v php >/dev/null 2>&1; then
	php scripts/libmap.php src/www check || exit 1
	php scripts/pagemap.php src/www check || exit 1   # js/core/pages.js: which page files each view loads
else
	echo "WARNING: no php — lib/map.php not checked" >&2
fi

# ?v= — версия и хеш файлов: браузер не возьмёт старые скрипты и стили из кеша даже при той же версии.
# The same hash as scratchpad deploys: all .js and .css under js/, css/ and app.js, in name order
HASH=$(cd src/www && find js css app.js -type f \( -name '*.js' -o -name '*.css' \) | LC_ALL=C sort | xargs cat | sha256sum | cut -c1-8)

# pack <система> <каталог интерфейса> <каталог программ> <имя .ipk>
# Собирает $STAGE/<система>/data с подставленной версией и пакет из него
pack() {
	S=$STAGE/$1; D=$S/data; W=$D$2; B=$D$3
	mkdir -p "$W/docs" "$B"
	cp docs/guide.md CHANGELOG.md LICENSE-icons.txt "$W/docs/"
	cp src/www/index.html src/www/app.js src/www/api.php src/www/icon.svg src/www/manifest.json "$W/"
	cp -R src/www/lib src/www/js src/www/css "$W/"
	cp src/bin/nfqws-ui-setup src/bin/nfqws-ui "$B/"
	cp src/bin/nfqws-ui "$B/nfqws2-ui"
	cp src/bin/nfqws-ui "$B/nfqws2-ui-setup"
	chmod 755 "$B"/nfqws*
	# the «learn» module: the interface copies it into the nfqws2 lua folder when a profile switches to it
	mkdir -p "$D$5"; cp src/lua/nfqws-ui.lua "$D$5/"
	if [ "$1" = openwrt ]; then cp src/bin/offload.sh "$D$5/"; fi
	sed -i "s/?v=[0-9A-Za-z.-]*\"/?v=$VERSION-$HASH\"/g" "$W/index.html"
	sed -i "s/^const UI_VERSION = '[^']*';/const UI_VERSION = '$VERSION';/" "$W/api.php"
	sed -i "s/^VERSION=.*/VERSION=$VERSION/" "$B/nfqws-ui-setup"
	grep -q "UI_VERSION = '$VERSION'" "$W/api.php"

	# Права задаются явно: на Windows у файлов нет битов исполнения
	( cd "$D" && $TAR --mode='u=rwX,go=rX' --exclude=".$3/nfqws*" -cf "$S/data.tar" . \
	  && $TAR --mode=0755 -rf "$S/data.tar" ".$3/nfqws-ui-setup" ".$3/nfqws-ui" ".$3/nfqws2-ui" ".$3/nfqws2-ui-setup" )
	gzip -9n "$S/data.tar"

	C=$S/control
	mkdir -p "$C"
	SIZE=$(du -sk "$D" | cut -f1)
	sed "s/@VERSION@/$VERSION/; s/@SIZE@/$((SIZE * 1024))/" "packaging/$1/control" > "$C/control"
	cp "packaging/$1/postinst" "packaging/$1/prerm" "packaging/$1/postrm" "$C/"
	( cd "$C" && $TAR --mode='u=rwX,go=rX' --exclude=./postinst --exclude=./prerm --exclude=./postrm -cf "$S/control.tar" . \
	  && $TAR --mode=0755 -rf "$S/control.tar" ./postinst ./prerm ./postrm )
	gzip -9n "$S/control.tar"

	echo 2.0 > "$S/debian-binary"
	( cd "$S" && $TAR --mode=0644 -czf - ./debian-binary ./control.tar.gz ./data.tar.gz ) > "$OUT/$4"
}

pack openwrt /www/nfqws-ui /usr/sbin "nfqws2-ui_${VERSION}-1_all.ipk" /usr/share/nfqws-ui
# В Entware всё лежит под /opt
pack entware /opt/share/www/nfqws-ui /opt/sbin "nfqws2-ui_${VERSION}-1_all_entware.ipk" /opt/share/nfqws-ui

# Архив файлов — для ручной установки
( cd "$STAGE/openwrt/data" && $TAR --mode='u=rwX,go=rX' -czf - . ) > "$OUT/nfqws2-ui_${VERSION}.tar.gz"

# .apk для OpenWrt 25+ — из тех же файлов, что .ipk для OpenWrt. Нужен apk mkpkg (apk-tools 3): свой, если мы root
# в Alpine 3.23+, иначе Docker с alpine (так в GitHub Actions). Без них — пропускаем (Git Bash на Windows)
APK_FILE=nfqws2-ui_${VERSION}-1_all.apk
cp -R packaging/apk "$STAGE/apk-scripts"
if [ "$(id -u)" = 0 ] && apk mkpkg --help 2>&1 | grep -q 'apk mkpkg'; then   # --help отвечает кодом 1
	sh scripts/mkapk.sh "$VERSION" "$STAGE/openwrt/data" "$STAGE/apk-scripts" "$OUT/$APK_FILE"
elif command -v docker >/dev/null 2>&1; then
	docker run --rm -e SOURCE_DATE_EPOCH -v "$PWD/scripts:/s:ro" -v "$STAGE:/stage" -v "$PWD/$OUT:/out" alpine:3.23 \
		sh /s/mkapk.sh "$VERSION" /stage/openwrt/data /stage/apk-scripts "/out/$APK_FILE"
else
	echo "ВНИМАНИЕ: нет apk mkpkg и Docker — $APK_FILE не собран" >&2
fi

sed "s/^VERSION=.*/VERSION=v$VERSION/" install.sh > "$OUT/install.sh"

( cd "$OUT" && sha256sum *.ipk $(ls *.apk 2>/dev/null) *.tar.gz install.sh > sha256sums.txt )
ls -l "$OUT"
