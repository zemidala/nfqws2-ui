-- nfqws2-ui: «learn» — an orchestrator like «circular» from zapret-auto.lua that remembers what works.
--
-- circular rotates strategies blindly: after `fails` failures it takes the next one in a circle and forgets everything
-- on restart. learn keeps, per host (or its domain with nld=N), how often each strategy opened the connection and how
-- often it failed, takes the best one, and after `fails` failures moves to the next best — not to the next number.
-- Old results fade: a result `half` seconds old weighs half as much (default 7 days), so a strategy that stopped
-- working is not trusted forever.
--
-- Needs zapret-lib.lua and zapret-auto.lua loaded before it (--lua-init order).
-- Same syntax as circular, so a profile switches by one word:
--   --lua-desync=learn:fails=3:time=60 --lua-desync=fake:...:strategy=1 --lua-desync=multisplit:...:strategy=2
-- args: everything circular takes (fails, time, key, hostkey, nld, reqhost, detectors and their args) plus
--   half=<sec> — half-life of old results, default 604800 (7 days)

LEARN_HALF = 604800
-- success = the server sent this much (relative incoming seq). The router queues only the first ~15 reply packets
-- (connbytes 1:15), and a site behind Cloudflare has sent under 4 KB by then — the standard 4096 is never reached.
-- 2 KB of answer means the greeting got past DPI. An explicit inseq=N in the profile wins.
LEARN_INSEQ = 2048

-- decay a record's counts to `now` (weights halve every `half` seconds). The time only moves forward: after a boot the
-- clock lags until NTP sets it, and a record stamped with that lagging time would look years old once the clock
-- jumps — everything learned would decay to nothing. (A record first made in those minutes still gets the lagging
-- stamp and fades: it holds only those minutes)
function learn_decay(rec, now, half)
	if rec.t and now <= rec.t then return end
	if rec.t then
		local k = 0.5 ^ ((now - rec.t) / half)
		rec.ok = rec.ok * k
		rec.fail = rec.fail * k
	end
	rec.t = now
end

-- expected success of a strategy: (ok + 1) / (ok + fail + 2), so an untried one counts as 0.5
function learn_score(rec)
	if not rec then return 0.5 end
	return (rec.ok + 1) / (rec.ok + rec.fail + 2)
end

-- the best strategy number 1..n, skipping `skip`; ties go to the lower number (the order the profile lists them)
function learn_pick(stats, n, now, half, skip)
	local best, bscore
	for i = 1, n do
		if i ~= skip then
			local rec = stats[i]
			if rec then learn_decay(rec, now, half) end
			local s = learn_score(rec)
			if not best or s > bscore then
				best, bscore = i, s
			end
		end
	end
	return best or 1
end

-- count a result for strategy i
function learn_count(stats, i, ok, now, half)
	local rec = stats[i]
	if not rec then
		rec = { ok = 0, fail = 0, t = now }
		stats[i] = rec
	end
	learn_decay(rec, now, half)
	if ok then rec.ok = rec.ok + 1 else rec.fail = rec.fail + 1 end
	LEARN_DIRTY = true
end

-- a short hash of a string (djb2, 32 bits) — Lua 5.1 has no bit operators, arithmetic is enough
function learn_hash(s)
	local h = 5381
	for i = 1, #s do h = (h * 33 + s:byte(i)) % 4294967296 end
	return string.format("%08x", h)
end

-- how many strategies the plan has (strategy=1..N without gaps, as circular requires) and their signature: the
-- functions and args of every strategy. A saved record is used only while the signature is the same — after the
-- profile changed, «strategy 2» may be another thing, and its old score must not carry over
local function learn_strategies(desync)
	local uniq, parts, n = {}, {}, 0
	for _, instance in pairs(desync.plan) do
		local s = tonumber(instance.arg.strategy)
		if instance.arg.strategy then
			if not s or s < 1 then
				error("learn: strategy number '" .. tostring(instance.arg.strategy) .. "' is invalid")
			end
			uniq[s] = true
			local args = {}
			for k, v in pairs(instance.arg) do
				if k ~= "strategy" then args[#args + 1] = tostring(k) .. "=" .. tostring(v) end
			end
			table.sort(args)
			parts[#parts + 1] = s .. ":" .. tostring(instance.func) .. ":" .. table.concat(args, ":")
		end
	end
	for _ in pairs(uniq) do n = n + 1 end
	if n ~= #uniq then
		error("learn: strategy numbers must start from 1 and increment. gaps are not allowed.")
	end
	table.sort(parts)
	return n, learn_hash(table.concat(parts, "|"))
end

-- ---------- memory on disk ----------
-- nfqws2 runs as nobody and writes only to /tmp. The panel can save changed choices next to nfqws2.conf.
-- Start with /tmp if available, otherwise use the saved copy from an earlier boot.
-- A line: key <TAB> host <TAB> signature <TAB> current <TAB> count <TAB> i,ok,fail,time;i,ok,fail,time…
LEARN_FILE = "/tmp/nfqws2-learn.txt"
LEARN_KEEP = { "/tmp/nfqws2-learn.txt", "/etc/nfqws2/learn.txt", "/opt/etc/nfqws2/learn.txt" }
-- the interface asks to forget: a line «key <TAB> host» or «*» for everything (the file is made writable for nobody)
LEARN_FORGET = "/tmp/nfqws2-learn.forget"
LEARN_SAVE_MS = 60000
LEARN_MAX = 3000
LEARN_IP_PAYLOADS = { mtproto_initial = true, tls_client_hello = true, http_req = true }
LEARN_IPHOST, LEARN_IPHOST_N = {}, 0

LEARN_IP_MAX = 300

function learn_is_ip(host)
	return host:match("^%d+%.%d+%.%d+%.%d+$") ~= nil or host:find(":", 1, true) ~= nil
end

function learn_trim(list)
	local names, ips = {}, {}
	for _, e in ipairs(list) do
		if e.ip then ips[#ips + 1] = e else names[#names + 1] = e end
	end
	local newer = function(a, b) return a.t > b.t end
	table.sort(names, newer)
	table.sort(ips, newer)
	local ip_keep = math.min(#ips, LEARN_MAX, math.max(LEARN_IP_MAX, LEARN_MAX - #names))
	local keep, drop = {}, {}
	for i, e in ipairs(names) do
		if i <= LEARN_MAX - ip_keep then keep[#keep + 1] = e else drop[#drop + 1] = e end
	end
	for i, e in ipairs(ips) do
		if i <= ip_keep then keep[#keep + 1] = e else drop[#drop + 1] = e end
	end
	return keep, drop
end

-- parse one saved line into { key, host, sig, cur, n, stats }
function learn_parse(line)
	local key, host, sig, cur, n, list = line:match("^([^\t]+)\t([^\t]+)\t([^\t]+)\t(%d+)\t(%d+)\t(.*)$")
	if not key then return nil end
	local stats = {}
	for i, ok, fail, t in list:gmatch("(%d+),([%d.]+),([%d.]+),(%d+)") do
		stats[tonumber(i)] = { ok = tonumber(ok), fail = tonumber(fail), t = tonumber(t) }
	end
	return { key = key, host = host, sig = sig, cur = tonumber(cur), n = tonumber(n), stats = stats }
end

-- when a saved record was last counted (the latest of its strategies)
function learn_fresh(r)
	local t = r.born or 0
	for _, s in pairs(r.stats) do if s.t > t then t = s.t end end
	return t
end

-- one record as a line (the interface reads the same format)
function learn_line(key, host, rec)
	local parts = {}
	for i = 1, rec.n do
		local s = rec.stats[i]
		if s then parts[#parts + 1] = string.format("%d,%.3f,%.3f,%d", i, s.ok, s.fail, s.t) end
	end
	return table.concat({ key, host, rec.sig, rec.cur or 1, rec.n, table.concat(parts, ";") }, "\t")
end

-- saved records, by key and host: read once, taken over by a host the first time learn meets it
local function learn_load()
	if LEARN_SAVED then return end
	LEARN_SAVED = {}
	for _, path in ipairs(LEARN_KEEP) do
		local f = io.open(path, "r")
		if f then
			local list = {}
			for line in f:lines() do
				local r = learn_parse(line)
				if r then
					list[#list + 1] = { r = r, ip = learn_is_ip(r.host), t = learn_fresh(r) }
					if #list >= 2 * LEARN_MAX then list = learn_trim(list) end
				end
			end
			f:close()
			if #list > LEARN_MAX then list = learn_trim(list) end
			for _, e in ipairs(list) do
				LEARN_SAVED[e.r.key] = LEARN_SAVED[e.r.key] or {}
				LEARN_SAVED[e.r.key][e.r.host] = e.r
			end
			DLOG("learn: loaded " .. path)
			return
		end
	end
end

-- apply «forget» from the interface, then write everything learned (to a temp file, then rename — never half a file)
function learn_save_timer()
	local f = io.open(LEARN_FORGET, "r")
	if f then
		for line in f:lines() do
			LEARN_DIRTY = true
			LEARN_IPHOST, LEARN_IPHOST_N = {}, 0
			local key, host = line:match("^([^\t]+)\t(.+)$")
			for k, hosts in pairs(autostate or {}) do
				for h, rec in pairs(hosts) do
					if rec.learn and (line == "*" or ((rec.lkey or k) == key and h == host)) then hosts[h] = nil end
				end
			end
			for k, hosts in pairs(LEARN_SAVED or {}) do
				for h in pairs(hosts) do
					if line == "*" or (k == key and h == host) then hosts[h] = nil end
				end
			end
		end
		f:close()
		local w = io.open(LEARN_FORGET, "w")   -- emptied, not removed: /tmp is sticky and the file is root's
		if w then w:close() end
	end
	if LEARN_WRITTEN and not LEARN_DIRTY then return end
	-- one line per key and host: two profiles with the same strategies share what they learned
	local all, seen, sigs, dup = {}, {}, {}, {}
	local function add(key, host, rec, hosts)
		local id = key .. "\t" .. host
		local e = seen[id]
		local t = learn_fresh(rec)
		if e then
			dup[id] = dup[id] or {}
			if t > e.t then
				dup[id][#dup[id] + 1] = { hosts = e.hosts, rec = e.rec }
				e.rec, e.hosts, e.t = rec, hosts, t
				sigs[host .. "\t" .. rec.sig] = true
			else
				dup[id][#dup[id] + 1] = { hosts = hosts, rec = rec }
			end
		else
			e = { key = key, host = host, rec = rec, hosts = hosts, t = t, ip = learn_is_ip(host) }
			seen[id] = e
			sigs[host .. "\t" .. rec.sig] = true
			all[#all + 1] = e
		end
	end
	for key, hosts in pairs(autostate or {}) do
		for host, rec in pairs(hosts) do
			if rec.learn then add(rec.lkey or key, host, rec, hosts) end
		end
	end
	-- saved records nobody took over since the start are kept as they were — except an older copy of one already
	-- written above (the same host and strategies under a former «learn_<profile>_<n>» key)
	for key, hosts in pairs(LEARN_SAVED or {}) do
		for host, r in pairs(hosts) do
			if not r.taken and not sigs[host .. "\t" .. r.sig] then add(key, host, r, hosts) end
		end
	end
	if #all > LEARN_MAX then
		local drop
		all, drop = learn_trim(all)
		local gone = {}
		for _, e in ipairs(drop) do
			e.hosts[e.host] = nil
			if LEARN_SAVED and LEARN_SAVED[e.key] then LEARN_SAVED[e.key][e.host] = nil end
			gone[e.rec] = true
			for _, d in ipairs(dup[e.key .. "\t" .. e.host] or {}) do
				d.hosts[e.host] = nil
				gone[d.rec] = true
			end
		end
		for k, h in pairs(LEARN_IPHOST) do
			if gone[h] then LEARN_IPHOST[k] = nil; LEARN_IPHOST_N = LEARN_IPHOST_N - 1 end
		end
	end
	local lines = {}
	for i, e in ipairs(all) do lines[i] = learn_line(e.key, e.host, e.rec) end
	table.sort(lines)
	local tmp = LEARN_FILE .. ".new"
	local w = io.open(tmp, "w")
	if not w then
		DLOG_ERR("learn: cannot write " .. tmp)
		return
	end
	w:write(table.concat(lines, "\n"), #lines > 0 and "\n" or "")
	w:close()
	if os.rename(tmp, LEARN_FILE) then
		LEARN_WRITTEN = true
		LEARN_DIRTY = false
	end
end

-- the key and host a record is stored under — the same ones automate_host_record uses
local function learn_keys(desync)
	local key = (desync.arg.key and #desync.arg.key > 0) and desync.arg.key or desync.func_instance
	local hkf = desync.arg.hostkey and _G[desync.arg.hostkey] or standard_hostkey
	return key, hkf(desync)
end

function learn_covers(desync, payload)
	for _, instance in ipairs(desync.plan or {}) do
		if instance.arg and instance.arg.strategy and payload_match_filter(payload, instance.payload_filter) then
			return true
		end
	end
	return false
end

function learn_first(desync, payload)
	local best
	for _, instance in ipairs(desync.plan or {}) do
		local s = instance.arg and tonumber(instance.arg.strategy)
		if s and (not best or s < best) and payload_match_filter(payload, instance.payload_filter) then best = s end
	end
	return best or 1
end

function learn_run(desync, mine)
	local verdict = VERDICT_PASS
	while true do
		local instance = plan_instance_pop(desync)
		if not instance then break end
		if tonumber(instance.arg.strategy) == mine then
			verdict = plan_instance_execute(desync, verdict, instance)
		end
	end
	return verdict
end

function learn(ctx, desync)
	-- take over execution, as circular does
	orchestrate(ctx, desync)

	if not desync.track then
		DLOG_ERR("learn: conntrack is missing but required")
		return
	end
	if not desync.arg.hostkey and not desync.arg.reqhost and (not desync.track.hostname or desync.track.hostname_is_ip) then
		local crec = automate_conn_record(desync)
		if crec.learn_ip == nil and desync.outgoing and desync.l7payload ~= "empty" and learn_covers(desync, desync.l7payload) then
			crec.learn_ip = desync.dis.tcp ~= nil and LEARN_IP_PAYLOADS[desync.l7payload] == true
			if not crec.learn_ip and not crec.learn_pre then
				crec.learn_pre = learn_first(desync, desync.l7payload)
			end
		end
		if not crec.learn_ip then
			if not crec.learn_pre and not crec.learn_looked then
				crec.learn_looked = true
				local h = desync.dis.tcp and LEARN_IPHOST[desync.func_instance .. "\t" .. tostring(host_ip(desync))]
				if h then crec.learn_pre, crec.learn_pre_rec = h.cur, h end
			end
			return learn_run(desync, crec.learn_pre or 0)
		end
	end
	local hrec = automate_host_record(desync)
	if not hrec then
		DLOG("learn: passing with no tampering")
		return
	end
	if not LEARN_TIMER then
		-- every minute: apply «forget», write the file (a repeating timer, not oneshot)
		LEARN_TIMER = true
		timer_set("learn_save", "learn_save_timer", LEARN_SAVE_MS, false)
	end
	if not hrec.n then
		hrec.n, hrec.sig = learn_strategies(desync)
		if hrec.n == 0 then
			error("learn: add strategy=N tag argument to each following instance ! N must start from 1 and increment")
		end
		hrec.stats = {}
		hrec.learn = true
		hrec.born = os.time()
		LEARN_DIRTY = true
		-- stored under key= of the profile, or else the strategies' signature: not the profile's number, which shifts
		-- when a profile is added above it (func_instance is «learn_<profile>_<n>»)
		hrec.lkey = (desync.arg.key and #desync.arg.key > 0) and desync.arg.key or ("s" .. hrec.sig)
		-- what was learned before (another start of nfqws2), if the strategies are still the same; a record of the
		-- older format sits under func_instance
		learn_load()
		local key, host = learn_keys(desync)
		local saved = LEARN_SAVED[hrec.lkey] and LEARN_SAVED[hrec.lkey][host]
		if not (saved and saved.sig == hrec.sig) then
			-- the older format: under some «learn_<profile>_<n>» — the number may have shifted, the signature tells
			saved = nil
			for _, hosts in pairs(LEARN_SAVED) do
				local r = hosts[host]
				if r and not r.taken and r.sig == hrec.sig and (not saved or learn_fresh(r) > learn_fresh(saved)) then
					saved = r
				end
			end
		end
		if saved and saved.sig == hrec.sig and saved.n == hrec.n then
			saved.taken = true
			hrec.stats = saved.stats
			hrec.cur = saved.cur
			DLOG("learn: restored " .. key .. " " .. host)
		end
	end
	local half = tonumber(desync.arg.half) or LEARN_HALF
	local now = os.time()
	if not hrec.cur then
		hrec.cur = learn_pick(hrec.stats, hrec.n, now, half)
		DLOG("learn: start with strategy " .. hrec.cur)
	end
	local ipk = desync.func_instance .. "\t" .. tostring(host_ip(desync))
	if LEARN_IPHOST[ipk] ~= hrec then
		if LEARN_IPHOST_N >= LEARN_MAX then LEARN_IPHOST, LEARN_IPHOST_N = {}, 0 end
		if not LEARN_IPHOST[ipk] then LEARN_IPHOST_N = LEARN_IPHOST_N + 1 end
		LEARN_IPHOST[ipk] = hrec
	end

	-- a connection keeps the strategy it started with: its success or failure belongs to that one
	local crec = automate_conn_record(desync)
	if crec.learn_skip == nil and desync.outgoing and desync.l7payload ~= "empty" and desync.l7payload ~= "unknown" then
		crec.learn_skip = not learn_covers(desync, desync.l7payload)
	end
	if crec.learn_skip then
		return replay_execution_plan(desync)
	end
	if not crec.learn_strategy then
		crec.learn_strategy = crec.learn_pre_rec == hrec and crec.learn_pre or hrec.cur
	end
	local mine = crec.learn_strategy

	-- detectors read the orchestrator's own args (fails, time, maxseq…): before the instances replace desync.arg
	if not desync.arg.inseq then desync.arg.inseq = LEARN_INSEQ end
	if not crec.nocheck then
		local success_detector = desync.arg.success_detector and _G[desync.arg.success_detector] or standard_success_detector
		local failure_detector = desync.arg.failure_detector and _G[desync.arg.failure_detector] or standard_failure_detector
		if success_detector(desync, crec) then
			crec.nocheck = true
			learn_count(hrec.stats, mine, true, now, half)
			automate_failure_counter_reset(hrec)
			DLOG("learn: success with strategy " .. mine)
		elseif failure_detector(desync, crec) then
			crec.nocheck = true
			learn_count(hrec.stats, mine, false, now, half)
			DLOG("learn: failure with strategy " .. mine)
			local fails = tonumber(desync.arg.fails) or 3
			local maxtime = tonumber(desync.arg.time) or 60
			-- move on only if the failing one is still the host's current choice (another connection may have moved it)
			if automate_failure_counter(hrec, crec, fails, maxtime) and hrec.cur == mine and hrec.n > 1 then
				hrec.cur = learn_pick(hrec.stats, hrec.n, now, half, mine)
				LEARN_DIRTY = true
				DLOG("learn: switch to strategy " .. hrec.cur)
			end
		end
	end

	return learn_run(desync, mine)
end
