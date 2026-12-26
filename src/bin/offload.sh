#!/bin/sh
# Sourced by fw4 under its lock. Keep all variables and exits in a subshell.
(
hook=/usr/share/nfqws-ui/offload.sh
legacy=/usr/share/nftables.d/ruleset-post/90-nfqws2-ui-offload.nft
firewall=/etc/config/firewall
section=firewall.nfqws_ui_offload
saved=/etc/nfqws-ui/offload.limits
failed=/var/run/nfqws-ui-offload-fail
action=${1:-start}
tmp=
stock='meta l4proto { tcp, udp } flow add @ft'
tag='nfqws2-ui: delayed flow offload'
scope=nfqws_ui_delay
jump="meta l4proto { tcp, udp } jump $scope comment \"$tag\""

# Accept only the complete single line written by older versions, including its newline.
owned_file() {
	[ -f "$legacy" ] && [ ! -L "$legacy" ] &&
		printf 'insert rule inet fw4 forward %s\n' "$first" | cmp -s - "$legacy"
}

legacy_file() {
	first=
	[ -e "$legacy" ] || [ -L "$legacy" ] || return 0
	[ -f "$legacy" ] && [ ! -L "$legacy" ] || return 1
	threshold=$(sed -n 's/.*ct original packets < \([1-9][0-9]*\) accept .*/\1/p' "$legacy")
	case "$threshold" in ''|*[!0-9]*) return 1 ;; esac
	first="meta l4proto { tcp, udp } ct state established ct original packets < $threshold accept comment \"nfqws2-ui: first packets go to nfqws2, not to the flowtable\""
	owned_file
}

marker="comment \"$tag\""
private_rules() {
	listing=$(nft list chain inet fw4 "$scope" 2>/dev/null) || return 1
	printf '%s\n' "$listing" | sed '1,2d; s/^[[:space:]]*//; /^}$/d; s/flow offload @/flow add @/'
}

# One stock rule, in its original position. A matching threshold alone is not ownership.
read_rule() {
	chain=$(nft -a list chain inet fw4 forward 2>/dev/null) || return 1
	line=$(printf '%s\n' "$chain" | sed -nE '/flow (add|offload) @|@ft|nfqws2-ui:|nfqws2_offload|nfqws_ui_delay/ {
		s/^[[:space:]]*//; s/flow offload @/flow add @/; p
	}')
	# The old insert was at the head of the chain. Never delete by comment alone.
	early=
	if [ -n "$first" ]; then
		top=$(printf '%s\n' "$line" | head -n 1)
		early=${top##*# handle }
		case "$early" in ''|*[!0-9]*) early= ;; esac
		if [ -n "$early" ] && [ "$top" = "$first # handle $early" ]; then
			line=$(printf '%s\n' "$line" | sed '1d')
		else
			early=
		fi
	fi
	handle=${line##*# handle }
	rule=${line% # handle *}
	state=external
	body=
	[ -n "$line" ] || { state=idle; return; }
	case "$handle" in ''|*[!0-9]*) return 0 ;; esac
	if [ "$rule" = "$stock" ]; then
		# fw4 reload flushes the rules but preserves chain names and comments.
		if live=$(private_rules) && [ "$live" != "$marker" ]; then return 0; fi
		state=stock
		return
	fi
	if [ "$rule" = "$jump" ]; then
		# A matching jump alone does not give us ownership of the target chain.
		live=$(private_rules) || return 1
		case "$live" in "$marker$nl"*) live=${live#*"$nl"} ;; *) return 0 ;; esac
		if [ -n "${1:-}" ] && [ "$live" = "$1" ]; then
			pair=$2
		else
			profile=$(saved_limits) && expected=$(guards "$profile") && [ "$live" = "$expected" ] || return 0
			pair=${profile%%"$nl"*}
		fi
		body=$live
		n=${pair% *}
		r=${pair#* }
		state=active
		return
	fi
	n=${rule#*ct original packets >= }; n=${n%% *}
	r=0
	case "$rule" in *'ct reply packets >= '*) r=${rule#*ct reply packets >= }; r=${r%% *} ;; esac
	case "$n:$r" in *[!0-9:]*|0*|:*|*:) return 0 ;; esac
	if [ "$rule" = "$(delayed "$n" "$r")" ]; then state=active; fi
}

delayed() {
	reply=
	[ "$2" = 0 ] || reply="ct reply packets >= $2 "
	echo "meta l4proto { tcp, udp } ct original packets >= $1 ${reply}flow add @ft comment \"$tag\""
}

# A forward packet can be a reply. Wait for both queue windows, even on asymmetric flows.
limits() {
	v4=$(iptables -w 2 -t mangle -S 2>/dev/null) || return 1
	v6=
	if command -v ip6tables >/dev/null; then
		v6=$(ip6tables -w 2 -t mangle -S 2>/dev/null) || return 1
	fi
	printf '%s\n' 4 "$v4" 6 "$v6" | awk '
		/^[46]$/ { family = $1 }
		/^-A nfqws_(post|pre) / && / -j NFQUEUE / && / --connbytes / {
			post = ($2 == "nfqws_post")
			limit = dir = mode = ""
			iface = "+"
			proto = ports = "any"
			for (i = 1; i < NF; i++) {
				if ($i == "--connbytes") limit = $(i+1)
				if ($i == "--connbytes-dir") dir = $(i+1)
				if ($i == "--connbytes-mode") mode = $(i+1)
				if ($i == "-p" && $(i+1) != "all") proto = $(i+1)
				if ($i == (post ? "-o" : "-i")) iface = $(i+1)
				if ($i == (post ? "--dports" : "--sports") || $i == (post ? "--dport" : "--sport")) ports = $(i+1)
			}
			if (limit !~ /^[0-9]+:[1-9][0-9]*$/ || mode != "packets" || dir != (post ? "original" : "reply") ||
			    proto !~ /^(tcp|udp|any)$/ || / ! (--connbytes|-i|-o|-p|--[ds]ports?) /) bad = 1
			split(limit, a, ":")
			if (a[2]+0 > 99998 || a[1]+0 > a[2]+0) bad = 1
			if (a[2]+0 > max[dir]) max[dir] = a[2]+0
			# Sort ports and rows so changes in listing order do not wear flash.
			count = split(ports, port, ",")
			for (i = 2; i <= count; i++) {
				v = port[i]
				for (j = i; j > 1 && port[j-1]+0 > v+0; j--) port[j] = port[j-1]
				port[j] = v
			}
			ports = port[1]
			for (i = 2; i <= count; i++) ports = ports "," port[i]
			row = family " " iface " " proto " " dir " " (a[2]+1) " " ports
			if (seen[row]++) next
			if (++size > 128) { bad = 1; exit }
			for (i = size; i > 1 && rows[i-1] > row; i--) rows[i] = rows[i-1]
			rows[i] = row
		}
		END {
			if (!max["original"] || bad) exit 1
			print max["original"]+1, max["reply"] ? max["reply"]+1 : 0
			for (i = 1; i <= size; i++) print rows[i]
		}'
}

nl='
'
# Use the service port after DNAT in both directions. Each queue window
# holds back the whole connection, including packets travelling the other way.
guards() {
	printf '%s\n' "$1" | awk -v stock="$stock" '
		NR == 1 { orig = $1; reply = $2; next }
		{
			if (NR > 129 || NF != 6 || $1 !~ /^[46]$/ || $2 !~ /^([a-zA-Z0-9_.-]+|\+|[a-zA-Z0-9_.-]+\+)$/ || length($2) > 15 ||
			    $3 !~ /^(tcp|udp|any)$/ || $4 !~ /^(original|reply)$/ || $5 !~ /^[1-9][0-9]*$/ || $5+0 < 2 || $5+0 > 99999) exit 1
			if ($5+0 > max[$4]) max[$4] = $5+0
			count = $6 == "any" ? 0 : split($6, p, ",")
			if (count > 15) exit 1
			last = 0
			for (i = 1; i <= count; i++) {
				if (p[i] !~ /^[1-9][0-9]*(:[1-9][0-9]*)?$/) exit 1
				range = split(p[i], a, ":") == 2
				if (a[1]+0 <= last || (range && a[2]+0 <= a[1]+0)) exit 1
				last = range ? a[2]+0 : a[1]+0
				if (last > 65535) exit 1
			}
			gsub(/:/, "-", $6)
			gsub(/,/, ", ", $6)
			# The jump already selects TCP and UDP. Keep all other known selectors.
			key = "meta nfproto ipv" $1
			if ($3 != "any") key = key " meta l4proto " $3
			test = " ct " $4 " packets < " $5 " return"
			if (count) test = " ct reply proto-src " (count > 1 ? "{ " $6 " }" : $6) test
			if ($2 == "+") {
				print key test
			} else {
				sub(/\+$/, "*", $2)
				test = " \"" $2 "\"" test
				print key " ct direction original oifname" test
				print key " ct direction reply iifname" test
			}
		}
		END {
			if (!max["original"] || max["original"] != orig || max["reply"]+0 != reply) exit 1
			print stock
		}'
}

# The previous two-number format still works before the first live sync.
saved_limits() {
	[ -f "$saved" ] && [ ! -L "$saved" ] && [ "$(wc -c < "$saved")" -le 32768 ] || return 1
	data=$(cat "$saved") || return 1
	printf '%s\n' "${data%%"$nl"*}" | grep -Eq '^([2-9]|[1-9][0-9]{1,4}) (0|[2-9]|[1-9][0-9]{1,4})$' &&
		printf '%s\n' "$data" | cmp -s - "$saved" && printf '%s\n' "$data"
}

# Back off only automatic retries of the same failed write. Keep the marker in RAM.
deferred() {
	[ "$action" != on ] && [ -f "$failed" ] || return 1
	read -r since < "$failed" || return 1
	case "$since" in ''|*[!0-9]*) return 1 ;; esac
	age=$(( $(date +%s) - since ))
	[ "$age" -ge 0 ] && [ "$age" -lt 21600 ] &&
		printf '%s\n%s\n' "$since" "$1" | cmp -s - "$failed"
}

remember() {
	[ -f "$saved" ] && [ ! -L "$saved" ] && printf '%s\n' "$1" | cmp -s - "$saved" && return 0
	if store_limits "$1"; then
		rm -f "$failed"
		return 0
	fi
	(umask 077; printf '%s\n%s\n' "$(date +%s)" "$1" > "$failed")
	return 1
}

store_limits() {
	[ ! -L "$saved" ] && [ ! -d "$saved" ] || return 1
	stage=$(mktemp "$saved.XXXXXX") || return 1
	printf '%s\n' "$1" > "$stage" && mv -f "$stage" "$saved" && return 0
	rm -f "$stage"
	return 1
}

# Create the private chain exclusively. Never flush a chain we did not verify.
change() {
	command="replace rule inet fw4 forward handle $id $1"
	if [ -n "$2" ]; then
		if [ -n "$3" ]; then
			op="flush chain inet fw4 $scope"
		elif existing=$(private_rules); then
			[ "$existing" = "$marker" ] || return 1
			op=
		else
			op="create chain inet fw4 $scope { $marker; }"
		fi
		add=$(printf '%s\n' "$2" | sed "s/^/add rule inet fw4 $scope /")
		command="$op$nl$add$nl$command"
	elif [ -n "$3" ]; then
		command="$command; delete chain inet fw4 $scope"
	fi
	nft "$command$4"
}

# Switch rules in one nft transaction. Keep the legacy file until verified.
replace() {
	[ -z "$first" ] || owned_file || return 1
	old=$rule
	previous=$body
	id=$handle
	remove=$early
	new=${3:-}
	if [ "$old" != "$1" ] || [ "$previous" != "$new" ] || [ -n "$remove" ]; then
		del=
		[ -z "$remove" ] || del="; delete rule inet fw4 forward handle $remove"
		change "$1" "$new" "$previous" "$del" || return 1
		err=0
		if ! read_rule "$new" "${pair:-}" || [ "$handle" != "$id" ] || [ "$rule" != "$1" ] || [ "$body" != "$new" ] || [ -n "$early" ]; then
			err=1
		elif [ -n "$new" ] && ! remember "$2"; then
			# The saved profile is also our ownership check on the next sync.
			err=1
		fi
		if [ "$err" != 0 ]; then
			read_rule "$new" "${pair:-}" && [ "$handle" = "$id" ] || return 2
			[ "$rule:$body" != "$old:$previous" ] || [ "$early" != "$remove" ] || return 1
			[ "$rule:$body" = "$1:$new" ] && [ -z "$early" ] || return 2
			undo=
			[ -z "$remove" ] || undo="; insert rule inet fw4 forward $first"
			change "$old" "$previous" "$new" "$undo" && read_rule && [ "$handle" = "$id" ] &&
				[ "$rule:$body" = "$old:$previous" ] && { [ -z "$remove" ] || [ -n "$early" ]; } || return 2
			return 1
		fi
	fi
	[ -n "$new" ] || [ -z "${2:-}" ] || remember "$2" || return 4
	[ -z "$first" ] || { owned_file && rm "$legacy"; } || return 2
}

apply_limits() {
	pair=${1%%"$nl"*}
	if [ "$pair" = "$1" ]; then
		replace "$(delayed "${pair% *}" "${pair#* }")" "$1"
	else
		rules=$(guards "$1") || { echo waiting; return 0; }
		replace "$jump" "$1" "$rules"
	fi || return $?
	echo "active $pair"
}

sync_rule() {
	read_rule || return 1
	case "$state" in
		external) echo external; return ;;
		idle)
			if [ "$1" = off ] && [ -n "$first" ]; then
				if [ -n "$early" ]; then
					nft "delete rule inet fw4 forward handle $early" && read_rule &&
						[ -z "$early" ] && [ "$state" = idle ] || return 2
				fi
				owned_file && rm "$legacy" || return 2
			fi
			echo idle; return ;;
	esac
	if [ "$1" = off ]; then
		state=disabled
	elif [ "$(cat /proc/sys/net/netfilter/nf_conntrack_acct 2>/dev/null)" != 1 ]; then
		state=noacct
	elif pidof nfqws2 >/dev/null && window=$(limits) && ! deferred "$window"; then
		apply_limits "$window"
		return $?
	elif [ "$1" = start ] && [ -z "$first" ] && window=$(saved_limits); then
		apply_limits "$window"
		return $?
	elif pidof nfqws2 >/dev/null; then
		# The chains may be incomplete while nfqws2 restarts.
		echo waiting
		return
	else
		state=waiting
	fi
	reason=$state
	if [ -n "$first" ] && [ "$1" != off ]; then echo "$reason"; return; fi
	replace "$stock" || return $?
	echo "$reason"
}

# Only change our exact named include. Never commit another application's pending settings.
registration() {
	config=$(uci -q show firewall) || return 1
	classify
}

classify() {
	got=$(printf '%s\n' "$config" | grep -E "^firewall\.nfqws_ui_offload[.=]|\.path='$hook'$")
	reg=foreign
	if [ -z "$got" ]; then reg=missing; return; fi
	for enabled in 1 0; do
		if [ "$got" = "$section=include
$section.type='script'
$section.path='$hook'
$section.fw4_compatible='1'
$section.enabled='$enabled'" ]; then reg=$enabled; return; fi
	done
}

# -t redirects UCI writes but still reads staged firewall changes. On uninstall
# edit a private copy under a different package name, then replace the original
# only if it still matches the snapshot. Never commit or revert the user's edits.
remove_pending() (
	[ -f "$firewall" ] && [ ! -L "$firewall" ] || return 1
	pkg=${tmp##*/}
	cp -p "$firewall" "$tmp/before" && cp -p "$tmp/before" "$tmp/$pkg" || return 1
	mkdir "$tmp/delta" || return 1
	private_uci() { uci -c "$tmp" -t "$tmp/delta" "$@"; }
	raw=$(private_uci show "$pkg") || return 1
	config=$(printf '%s\n' "$raw" | sed "s/^$pkg\\./firewall./")
	classify
	case "$reg" in missing) return 0 ;; foreign) return 1 ;; esac
	private_uci delete "$pkg.nfqws_ui_offload" && private_uci commit "$pkg" || return 1
	stage=$(mktemp "$firewall.XXXXXX") || return 1
	trap 'rm -f "$stage"' EXIT
	cp -p "$tmp/$pkg" "$stage" && cmp -s "$tmp/before" "$firewall" && mv -f "$stage" "$firewall"
)

save() {
	[ "$reg" != "$1" ] || return 0
	[ "$reg" != foreign ] || return 1
	changes=$(uci changes firewall) || return 3
	[ -z "$changes" ] || [ "$action" = remove ] || return 3
	[ "$reg" != deleting ] || [ -n "$changes" ] || return 3
	[ -n "$tmp" ] || tmp=$(mktemp -d /tmp/nfqws_ui_XXXXXX) || return 1
	trap 'rm -rf "$tmp"' EXIT
	if [ -n "$changes" ]; then
		remove_pending && registration && [ "$reg" = missing ] || return 1
		return 0
	fi
	if [ "$1" = missing ]; then
		uci -t "$tmp" delete "$section" || return 1
	elif [ "$reg" != missing ]; then
		uci -t "$tmp" set "$section.enabled=$1" || return 1
	else
		uci -t "$tmp" set "$section=include" &&
		uci -t "$tmp" set "$section.type=script" &&
		uci -t "$tmp" set "$section.path=$hook" &&
		uci -t "$tmp" set "$section.fw4_compatible=1" &&
		uci -t "$tmp" set "$section.enabled=$1" || return 1
	fi
	changes=$(uci changes firewall) && [ -z "$changes" ] || return 3
	uci -t "$tmp" commit firewall && registration && [ "$reg" = "$1" ] || return 1
}

main() {
	registration || return 1
	# A staged deletion hides the committed include until the user reverts it.
	if [ "$1" = remove ] && [ "$reg" = missing ] && uci changes firewall | grep -Fqx -- "-$section"; then
		reg=deleting
	fi
	if ! legacy_file; then
		case "$1" in
			status) echo 'foreign external'; return ;;
			remove) save missing; return $? ;;
			install|sync) return 0 ;;
			*) return 1 ;;
		esac
	fi
	case "$1" in
		status)
			read_rule || return 1
			if [ -n "$first" ]; then
				[ "$state" != external ] && [ "$reg" != foreign ] || { echo 'foreign external'; return; }
				[ -z "$early" ] || { echo "$reg legacy $threshold"; return; }
			fi
			[ "$state" != active ] || { echo "$reg active $n $r${body:+ scoped}"; return; }
			echo "$reg $state" ;;
		install)
			[ "$reg" != foreign ] || return 1
			[ "$reg" != missing ] || save 1 || return $?
			[ "$reg" = 1 ] || return 0
			sync_rule on ;;
		sync)
			[ "$reg" = 1 ] || return 0
			sync_rule on ;;
		on|off|remove)
			[ "$reg" != foreign ] || return 1
			[ "$1" != remove ] || [ "$reg" != missing ] || [ -n "$first" ] || return 0
			case "$1" in on) target=1 ;; off) target=0 ;; remove) target=missing ;; esac
			prev=$reg
			save "$target" || return $?
			if [ "$1" = on ]; then sync_rule on; else sync_rule off; fi
			err=$?
			[ "$err" = 0 ] || [ "$err" = 4 ] || [ "$1" = remove ] || save "$prev" || return 2
			return "$err" ;;
		*) return 1 ;;
	esac
}

case "${1:-}" in
	'') if registration && [ "$reg" = 1 ] && legacy_file; then sync_rule start >/dev/null; fi ;;
	status) main status ;;
	*) ( flock -x 9 && main "$1" ) 9>/var/run/fw4.lock ;;
esac
)
