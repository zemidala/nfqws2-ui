#!/bin/sh
# Exercise the packaged fw4 include with no network, system firewall or UCI access.
set -eu
cd "$(dirname "$0")/../.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
sed -e "s|^saved=.*|saved=$work/etc/offload.limits|" -e "s|^legacy=.*|legacy=$work/legacy|" \
	-e "s|^packaged=.*|packaged=$work/hook|" -e "s|^hook=.*|hook=$work/etc/offload.sh|" -e "s|^failed=.*|failed=$work/failed|" -e "s|^firewall=.*|firewall=$work/config|" \
	-e "s|^starting=.*|starting=$work/starting|" -e "s|/var/run/fw4.lock|$work/lock|" src/bin/offload.sh > "$work/hook"
cd "$work"
mkdir etc
flock() { [ "$1" != -n ] || [ ! -f busy ]; }
pidof() { [ ! -f stopped ] && echo 100; }
sleep() {
	if [ -f settled ]; then command mv settled v4; fi
	if [ -f gone ]; then command mv gone stopped; fi
}
iptables() { cat v4; }
ip6tables() { cat v6; }
nft() {
	if [ "$1" = list ]; then
		test "$5" = nfqws_ui_delay && test -f rules || return 1
		printf 'table inet fw4 {\n\tchain nfqws_ui_delay {\n'
		[ -f unmarked ] || echo 'comment "nfqws2-ui: delayed flow offload"'
		cat rules
		printf '\t}\n}\n'
	elif [ "$1" = -a ]; then
		[ ! -f unreadable ] || return 1
		if [ -f fail_read ]; then rm fail_read; return 1; fi
		cat chain
	else
		if [ "$1" = 'delete rule inet fw4 forward handle 41' ]; then
			grep -v ' # handle 41$' chain > remaining || :
			mv remaining chain
			return
		fi
		case "$1" in *'replace rule inet fw4 forward handle 42 '*) ;; *) return 1 ;; esac
		echo replace >> writes
		[ ! -f reject ] || return 1
		[ ! -f ignore ] || return 0
		case "$1" in
			'create chain '*) test ! -f rules || return 1 ;;
			'flush chain '*) test -f rules || return 1 ;;
		esac
		case "$1" in
			*'add rule inet fw4 nfqws_ui_delay '*)
				printf '%s\n' "$1" | sed -n 's/^add rule inet fw4 nfqws_ui_delay //p' > rules ;;
			*'delete chain inet fw4 nfqws_ui_delay'*) rm rules ;;
		esac
		case "$1" in
			*'; delete rule inet fw4 forward handle 41') : > chain ;;
			*'; insert rule inet fw4 forward '*) echo "$original # handle 41" > chain ;;
			*) grep ' # handle 41$' chain > remaining || :
				mv remaining chain ;;
		esac
		cmd=$(printf '%s\n' "$1" | sed -n 's/^replace rule inet fw4 forward handle 42 //p' | cut -d ';' -f 1)
		echo "$cmd # handle 42" >> chain
		if [ -f fail_once ]; then mv fail_once fail_read; fi
	fi
}
mv() {
	if [ -f full ] && [ "${3:-}" = "$work/etc/offload.limits" ]; then
		echo save >> attempts
		return 1
	fi
	command mv "$@"
}
uci() {
	case "$1" in
		-c)
			dir=$2
			pkg=${dir##*/}
			test "$4" = "$dir/delta" || return 1
			case "$5" in
				show) sed "s/^firewall\\./$pkg./" "$dir/$pkg" ;;
				delete) test "$6" = "$pkg.nfqws_ui_offload" ;;
				commit)
					test "$6" = "$pkg" || return 1
					if [ -f concurrent ]; then echo concurrent >> config; fi
					: > "$dir/$pkg" ;;
				*) return 1 ;;
			esac ;;
		-q) grep -Fqx -- -firewall.nfqws_ui_offload pending || cat config ;;
		changes) cat pending ;;
		-t)
			case "$3" in
				set) case "$4" in *.enabled=*) echo "${4##*=}" > staged ;; esac ;;
				delete) echo missing > staged ;;
				commit)
					[ "$4" = firewall ] || return 1
					echo commit >> writes
					: > config
					[ "$(cat staged)" = missing ] || cat > config <<-END
					firewall.nfqws_ui_offload=include
					firewall.nfqws_ui_offload.type='script'
					firewall.nfqws_ui_offload.path='$work/etc/offload.sh'
					firewall.nfqws_ui_offload.fw4_compatible='1'
					firewall.nfqws_ui_offload.enabled='$(cat staged)'
					END
					;;
				*) return 1 ;;
			esac ;;
		*) return 1 ;;
	esac
}
hook() ( set +e; . ./hook )
stock='meta l4proto { tcp, udp } flow add @ft # handle 42'
echo "$stock" > chain
echo '-A nfqws_post -o eth1 -p tcp -m connbytes --connbytes 1:64 --connbytes-mode packets --connbytes-dir original -j NFQUEUE --queue-num 300' > v4
echo '-A nfqws_pre -i eth1 -p udp -m connbytes --connbytes 1:3 --connbytes-mode packets --connbytes-dir reply -j NFQUEUE --queue-num 300' > v6
touch config pending writes legacy
hook install
test ! -s writes
rm legacy
# The rule is opt-in: an install, an upgrade or a cron sync adds nothing without the button.
hook install
hook sync
test ! -s writes
test ! -s config
test ! -e etc/offload.sh
echo pending > pending
if hook on; then exit 1; else test "$?" = 3; fi
test ! -s writes
test ! -e etc/offload.sh
: > pending
# Upgrade a live rule. A successful command is not enough without readback.
original='meta l4proto { tcp, udp } ct state established ct original packets < 16 accept comment "nfqws2-ui: first packets go to nfqws2, not to the flowtable"'
echo "insert rule inet fw4 forward $original" > original.nft
cp original.nft legacy
printf '%s # handle 41\n%s\n' "$original" "$stock" > previous
cp previous chain
echo '# custom' >> legacy
hook install
test "$(hook status)" = 'foreign external'
test ! -s writes
cp original.nft legacy
touch stopped
hook install
test "$(hook status)" = '1 legacy 16'
cmp hook etc/offload.sh
rm stopped
for fault in reject ignore fail_once; do
	touch "$fault"
	if hook sync; then exit 1; fi
	rm -f "$fault"
	cmp previous chain
	cmp original.nft legacy
	test ! -e etc/offload.limits
done
test "$(hook install)" = "active 65 4"
test ! -e legacy
test "$(cat etc/offload.limits)" = '65 4
4 eth1 tcp original 65 any
6 eth1 udp reply 4 any'
grep -Fx 'meta nfproto ipv4 meta l4proto tcp ct direction original oifname "eth1" ct original packets < 65 return' rules
grep -Fx 'meta nfproto ipv6 meta l4proto udp ct direction reply iifname "eth1" ct reply packets < 4 return' rules
# An interrupted upgrade left only the old file. Finish without touching live rules.
cp original.nft legacy
: > writes
hook sync
test ! -e legacy
test ! -s writes
touch -t 200001010000 stamp
touch -r stamp etc/offload.limits etc
test "$(hook status)" = "1 active 65 4"
: > writes
hook install
hook sync
hook
test ! -s writes
# fw4 sources the hook without arguments. Respect ownership and opt-out there too.
cp config enabled
cp chain active
echo "$stock" > chain
if [ -f rules ]; then mv rules live; fi
echo "firewall.nfqws_ui_offload.extra='mine'" >> config
hook
: > config
hook
sed "s/enabled='1'/enabled='0'/" enabled > config
hook
test ! -s writes
mv enabled config
mv active chain
if [ -f live ]; then mv live rules; fi
# A full filesystem must not cause another flash write every ten minutes.
cp v4 base
cp etc/offload.limits good
touch full
sed 's/1:64/1:99/' base > v4
if hook sync; then exit 1; fi
: > writes
test "$(hook sync)" = waiting
test ! -s writes
echo "$stock" > chain
rm -f rules
hook
cmp good etc/offload.limits
test "$(hook sync)" = waiting
test "$(wc -l < attempts)" -eq 1
if hook on; then exit 1; fi
sed 's/1:64/1:100/' base > v4
if hook sync; then exit 1; fi
test "$(wc -l < attempts)" -eq 3
sed '1s/.*/1/' failed > expired
mv expired failed
if hook sync; then exit 1; fi
test "$(wc -l < attempts)" -eq 4
rm full
mv base v4
sed 's/1:64/1:127/' v4 > newer
mv newer v4
test "$(hook sync)" = "active 128 4"
test ! -f failed
test "$(hook status)" = "1 active 128 4"
touch reject
if hook off; then exit 1; fi
rm reject
test "$(hook status)" = "1 active 128 4"
hook off
test "$(cat chain)" = "$stock"
: > writes
hook install
hook sync
test "$(hook status)" = "missing stock"
test ! -s writes
test ! -s config
test ! -e etc/offload.sh
hook on
cp chain active
cp rules checked
touch stopped
test "$(hook sync)" = waiting
cmp active chain
cmp checked rules
rm stopped
# A rule set read while nfqws2 restarts is short. Take it only when a second look agrees.
cp v4 settled
cp v6 whole
sed 's/1:127/1:99/' v4 > partial
cp partial v4
cp etc/offload.limits good
: > writes
test "$(hook sync)" = waiting
cmp good etc/offload.limits
cmp whole v6
cp partial v4
touch gone
test "$(hook sync)" = waiting
rm stopped
# The init script is still adding rules, however long it takes.
cp partial v4
touch starting busy
test "$(hook sync)" = waiting
rm busy
cmp good etc/offload.limits
test ! -s writes
sed 's/1:99/1:127/' partial > v4
# The profile can be lost: the chain is still ours, and a sync writes the profile again.
rm etc/offload.limits
test "$(hook status)" = '1 active 128 4'
hook sync
cmp good etc/offload.limits
test ! -s writes
rm etc/offload.limits
hook off
test "$(cat chain)" = "$stock"
test ! -e rules
hook on
# The order of options does not make the section foreign.
sort -r config > shuffled
cp shuffled config
test "$(hook status)" = '1 active 128 4'
hook off
test ! -s config
hook on
echo "$stock" > chain
rm -f rules
touch ignore
if hook sync; then exit 1; fi
rm ignore
touch unreadable
if hook sync; then exit 1; fi
rm unreadable
: > writes
for rule in 'ct original packets >= 128 flow add @ft' 'jump nfqws2_offload' 'flow add @other' 'nfqws2-ui: first packets'; do
	printf '%s\n%s # handle 47\n' "$stock" "$rule" > chain
	test "$(hook sync)" = external
done
echo 'meta l4proto { tcp, udp } ct original packets >= 128 flow add @ft # handle 42' > chain
test "$(hook sync)" = external
echo "$stock" > chain
echo '-A nfqws_post -p tcp --connbytes 1: --connbytes-mode packets --connbytes-dir original -j NFQUEUE --queue-num 300' >> v4
# An unreadable queue rule must not leave the traffic without a delay while a good profile is saved.
test "$(hook sync)" = 'active 128 4'
: > writes
test "$(hook sync)" = waiting
test ! -s writes
echo "firewall.nfqws_ui_offload.extra='mine'" >> config
if hook remove; then exit 1; fi
test ! -s writes
sed '/extra/d' config > normal
cp normal config
echo pending > pending
touch concurrent
if hook remove; then exit 1; fi
grep -qx concurrent config
rm concurrent
mv normal config
hook remove
test "$(cat pending)" = pending
: > pending
test ! -s config
: > writes
hook remove
test ! -s writes
test ! -e etc/offload.sh
# Reverting a pending deletion after uninstall must not restore a dangling include.
hook on
echo '-firewall.nfqws_ui_offload' > pending
hook remove
test ! -s config
test "$(cat pending)" = '-firewall.nfqws_ui_offload'
: > pending
# Removing our registration must not delete an edited legacy file.
echo "$stock" > chain
hook on
cp original.nft legacy
echo '# custom' >> legacy
cp legacy custom
hook remove
cmp custom legacy
test ! -s config
# The old rule is not needed while offload is off. Keep the profile and drop the file.
cp original.nft legacy
echo "$original # handle 41" > chain
rm -f rules
grep -v 'connbytes 1: ' v4 > newer
mv newer v4
test "$(hook install)" = idle
test ! -e legacy
test ! -s chain
test -s etc/offload.limits
test "$(hook status)" = '1 idle'
# While offload is off, a sync still follows nfqws2, so switching it on starts with the current profile.
cp v4 before
sed 's/1:127/1:90/' before > v4
test "$(hook sync)" = idle
grep -qx '4 eth1 tcp original 91 any' etc/offload.limits
sed 's/ -m connbytes/ --dports 443,400:500,450:600,700:700,80 -m connbytes/' before > v4
hook sync
grep -qx '4 eth1 tcp original 128 80,400:600,700' etc/offload.limits
cp etc/offload.limits good
sed 's/ -m connbytes/ --dports 0,443 -m connbytes/' before > v4
hook sync
cmp good etc/offload.limits
cp before v4
hook remove
rm etc/offload.limits
# Separate protocol, family, interface and direction. Ignore flag-only rules.
cp previous chain
cp original.nft legacy
cat > v4 <<'END'
-A nfqws_post -o eth1 -p tcp -m mark ! --mark 0x1 -m multiport --dports 443,80,8000:8100 -m connbytes --connbytes 1:64 --connbytes-mode packets --connbytes-dir original -j NFQUEUE --queue-num 300
-A nfqws_post -o eth1 -p tcp --dport 8443 -m connbytes --connbytes 1:32 --connbytes-mode packets --connbytes-dir original -j NFQUEUE --queue-num 300
-A nfqws_pre -i eth1 -p tcp -m multiport --sports 80,443 -m connbytes --connbytes 1:3 --connbytes-mode packets --connbytes-dir reply -j NFQUEUE --queue-num 300
-A nfqws_pre -i eth1 -p tcp --sport 123 --tcp-flags FIN FIN -j NFQUEUE --queue-num 300
END
echo '-A nfqws_post -o pppoe-wan -p udp --dport 443 -m connbytes --connbytes 1:8 --connbytes-mode packets --connbytes-dir original -j NFQUEUE --queue-num 300' > v6
touch fail_once
if hook install; then exit 1; fi
cmp previous chain
cmp original.nft legacy
test ! -e rules
test "$(hook install)" = "active 65 4"
test ! -e legacy
test "$(hook status)" = "1 active 65 4"
grep -Fx 'meta nfproto ipv4 meta l4proto tcp ct direction original oifname "eth1" ct reply proto-src { 80, 443, 8000-8100 } ct original packets < 65 return' rules
grep -Fx 'meta nfproto ipv4 meta l4proto tcp ct direction reply iifname "eth1" ct reply proto-src 8443 ct original packets < 33 return' rules
grep -Fx 'meta nfproto ipv4 meta l4proto tcp ct direction original oifname "eth1" ct reply proto-src { 80, 443 } ct reply packets < 4 return' rules
grep -Fx 'meta nfproto ipv6 meta l4proto udp ct direction reply iifname "pppoe-wan" ct reply proto-src 443 ct original packets < 9 return' rules
test "$(wc -l < rules)" -eq 9
test "$(tail -1 rules)" = "${stock% #*}"
cp rules checked
cp etc/offload.limits profile
touch -r stamp etc/offload.limits etc
: > writes
sed 's/443,80,/80,443,/' v4 | sort -r > newer
mv newer v4
hook sync
test ! -s writes
test ! etc/offload.limits -nt stamp
test ! etc -nt stamp
# fw4 reload leaves only the chain comment. An unmarked chain is not ours.
echo "$stock" > chain
: > rules
touch unmarked
test "$(hook sync)" = external
test ! -s writes
rm unmarked
hook
cmp checked rules
test "$(hook status)" = "1 active 65 4"
test ! etc/offload.limits -nt stamp
test ! etc -nt stamp
: > writes
# Detect a hand edit even if the tagged jump has not changed.
echo counter >> rules
test "$(hook sync)" = external
test ! -s writes
cp checked rules
sed 's/8443/9443/' v4 > newer
mv newer v4
touch fail_once
if hook sync; then exit 1; fi
cmp checked rules
cmp profile etc/offload.limits
hook sync
grep -q 'proto-src 9443 ' rules
hook off
test ! -e rules
test "$(cat chain)" = "$stock"
# A failed save must not leave a new chain without a matching profile.
mv etc/offload.limits backup
ln -s ../backup etc/offload.limits
if hook on; then exit 1; fi
test ! -e rules
test "$(hook status)" = "missing stock"
test ! -e etc/offload.sh
rm etc/offload.limits
mv backup etc/offload.limits
# A cold start needs no live queues. Reject malformed or incomplete profiles.
touch stopped
cp profile etc/offload.limits
hook
test ! -e rules
hook on
cmp checked rules
echo "$stock" > chain
: > rules
hook
cmp checked rules
echo "$stock" > chain
: > rules
: > writes
for row in '4 p+p udp reply 4 80' '4 ppp++ udp reply 4 80' '4 + xyz reply 4 any' \
	'4 eth1 tcp original 65 65536' '4 eth1 tcp original 65 443;' '4 * udp reply 4 80' \
	'6 wan udp reply 4 80:20' '6 wan udp reply 4 443,443'; do
	{ cat profile; echo "$row"; } > etc/offload.limits
	hook
	test ! -s writes
done
# Missing fields are local to one window.
rm stopped
cat > v4 <<'END'
-A nfqws_post -p tcp --dport 443 --connbytes 1:64 --connbytes-mode packets --connbytes-dir original -j NFQUEUE --queue-num 300
-A nfqws_pre -p tcp --sport 443 --connbytes 1:3 --connbytes-mode packets --connbytes-dir reply -j NFQUEUE --queue-num 300
-A nfqws_post -o ppp+ -p udp --dport 500:550 --connbytes 1:8 --connbytes-mode packets --connbytes-dir original -j NFQUEUE --queue-num 300
-A nfqws_post -o eth1 --connbytes 1:2 --connbytes-mode packets --connbytes-dir original -j NFQUEUE --queue-num 300
-A nfqws_post -o eth2 -p tcp --dport 8443 --connbytes 1:16 --connbytes-mode packets --connbytes-dir original -j NFQUEUE --queue-num 300
END
echo '-A nfqws_post --connbytes 1:4 --connbytes-mode packets --connbytes-dir original -j NFQUEUE --queue-num 300' > v6
hook on
test "$(hook status)" = '1 active 65 4'
grep -Fx 'meta nfproto ipv4 meta l4proto tcp ct reply proto-src 443 ct original packets < 65 return' rules
grep -Fx 'meta nfproto ipv4 meta l4proto tcp ct reply proto-src 443 ct reply packets < 4 return' rules
grep -Fx 'meta nfproto ipv4 meta l4proto udp ct direction original oifname "ppp*" ct reply proto-src 500-550 ct original packets < 9 return' rules
grep -Fx 'meta nfproto ipv4 meta l4proto udp ct direction reply iifname "ppp*" ct reply proto-src 500-550 ct original packets < 9 return' rules
grep -Fx 'meta nfproto ipv4 ct direction original oifname "eth1" ct original packets < 3 return' rules
grep -Fx 'meta nfproto ipv4 meta l4proto tcp ct direction original oifname "eth2" ct reply proto-src 8443 ct original packets < 17 return' rules
grep -Fx 'meta nfproto ipv6 ct original packets < 5 return' rules
test "$(wc -l < rules)" -eq 10
cp rules checked
touch -r stamp etc/offload.limits etc
: > writes
hook sync
test ! -s writes
touch stopped
echo "$stock" > chain
: > rules
hook
cmp checked rules
test ! etc/offload.limits -nt stamp
test ! etc -nt stamp
echo 'ok: partial queue matches, interface prefixes and cold start'
echo 'ok: scoped offload, independent windows, profile, external edits and rollback'
echo 'ok: opt-in fw4 offload, migration, nfqws2 restart, lost profile, early start, unchanged settings and rollback'
