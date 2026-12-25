-- offline checks of the choice logic in nfqws-ui.lua (no nfqws2 needed)
-- run: luajit tests/lua/learn_test.lua src/lua/nfqws-ui.lua
dofile(arg[1])
local function eq(a, b, msg) if a ~= b then error(msg .. ': got ' .. tostring(a) .. ', want ' .. tostring(b)) end end
local H = LEARN_HALF
local t0 = 1000000

-- nothing known: the first strategy
local s = {}
eq(learn_pick(s, 3, t0, H), 1, 'empty → 1')
-- strategy 1 failed three times: an untried one (0.5) beats it
for _ = 1, 3 do learn_count(s, 1, false, t0, H) end
eq(learn_pick(s, 3, t0, H, 1), 2, 'after fails skip 1 → 2')
eq(learn_pick(s, 3, t0, H), 2, 'untried 2 beats failed 1')
-- strategy 3 opened twice: best
learn_count(s, 3, true, t0, H); learn_count(s, 3, true, t0, H)
eq(learn_pick(s, 3, t0, H), 3, 'proven 3 is best')
-- 3 then failed once: still ahead of untried 2 (3/5=0.6 > 0.5)
learn_count(s, 3, false, t0, H)
eq(learn_pick(s, 3, t0, H), 3, '2 ok 1 fail still beats untried')
-- a year later the history weighs almost nothing: every score is close to 0.5 (the last good one still a hair ahead)
learn_pick(s, 3, t0 + 365 * 86400, H)
for i = 1, 3 do
	if s[i] and math.abs(learn_score(s[i]) - 0.5) > 0.01 then error('old history fades: strategy ' .. i .. ' score ' .. learn_score(s[i])) end
end
-- decay halves at half-life
local r = { ok = 4, fail = 2, t = t0 }
learn_decay(r, t0 + H, H)
eq(r.ok, 2, 'ok halves'); eq(r.fail, 1, 'fail halves')
-- the clock behind the saved time (a boot before NTP): nothing decays and the stamp stays, so the jump forward to the
-- real time later does not age the record by years
learn_decay(r, t0 - 5 * 365 * 86400, H)
eq(r.t, t0 + H, 'stamp not moved back'); eq(r.ok, 2, 'no decay backwards')
-- single strategy: skip gives back 1
eq(learn_pick({}, 1, t0, H, 1), 1, 'only one')
print('ok: choice logic')

-- a saved line reads back the same
local rec = { sig = learn_hash('1:fake:blob=x|2:multisplit:pos=2'), cur = 2, n = 3, stats = { [1] = { ok = 0, fail = 2.5, t = t0 }, [2] = { ok = 7, fail = 0.25, t = t0 + 5 } } }
local line = learn_line('learn_1_1', 'rutracker.org', rec)
local back = learn_parse(line)
eq(back.key, 'learn_1_1', 'key'); eq(back.host, 'rutracker.org', 'host'); eq(back.sig, rec.sig, 'sig')
eq(back.cur, 2, 'cur'); eq(back.n, 3, 'n'); eq(back.stats[2].ok, 7, 'ok'); eq(back.stats[1].fail, 2.5, 'fail'); eq(back.stats[3], nil, 'untried stays empty')
eq(learn_parse('garbage'), nil, 'a broken line is skipped')
-- the signature changes with any argument
if learn_hash('1:fake:repeats=4') == learn_hash('1:fake:repeats=5') then error('hash does not see args') end
eq(learn_parse(learn_line('s1', '149.154.167.51', rec)).host, '149.154.167.51', 'a record by address reads back')
print('ok: memory file format')

local host_calls, ran = 0, {}
DLOG = function() end
DLOG_ERR = DLOG
VERDICT_PASS = 0
orchestrate = function() end
automate_host_record = function() host_calls = host_calls + 1 end
local function plan()
	local q = { { arg = { strategy = '1' } }, { arg = { strategy = '2' } } }
	plan_instance_pop = function() return table.remove(q, 1) end
	plan_instance_execute = function(_, v, inst) ran[#ran + 1] = inst.arg.strategy; return v end
end
plan()
automate_conn_record = function(d) d.track.lua_state = d.track.lua_state or {}; return d.track.lua_state end
payload_match_filter = function(p, f) return p == f end
host_ip = function(d) return d.ip or '203.0.113.9' end
local replayed = 0
replay_execution_plan = function() replayed = replayed + 1 end
local function udp(payload) return { arg = {}, func_instance = 'learn_1_1', outgoing = true, l7payload = payload, dis = { udp = {} }, track = {}, plan = { { arg = { strategy = '1' }, payload_filter = 'bt' } } } end
local flow = udp('unknown')
learn({}, flow)
eq(host_calls, 0, 'no site name: no host record'); eq(replayed, 0, 'an unknown packet no strategy takes: the plan is not replayed')
eq(table.concat(ran, ','), '', 'an unknown packet no strategy takes: nothing runs')
ran = {}; plan()
flow.l7payload = 'bt'
learn({}, flow)
eq(table.concat(ran, ','), '1', 'a later packet of the same flow a strategy takes: that one strategy only')
ran = {}; plan()
learn({}, udp('bt'))
eq(host_calls, 0, 'UDP of a known protocol, no name: no host record')
ran = {}; plan()
learn({}, { arg = {}, func_instance = 'learn_1_1', outgoing = true, l7payload = 'tls_client_hello', dis = { tcp = {} }, track = { hostname = '198.51.100.4', hostname_is_ip = true }, plan = {} })
eq(host_calls, 0, 'an IP for a name, strategies do not cover it: no host record'); eq(replayed, 0, 'no strategy covers the packet: no replay')
eq(table.concat(ran, ','), '', 'no strategy covers the packet: nothing runs')
ran = {}; plan()
learn({}, { arg = {}, func_instance = 'learn_1_1', outgoing = true, l7payload = 'unknown', dis = { udp = {} }, track = {},
	plan = { { arg = { strategy = '1' }, payload_filter = 'tls_client_hello' }, { arg = { strategy = '2' }, payload_filter = 'unknown' } } })
eq(table.concat(ran, ','), '2', 'an unknown UDP packet taken by strategy 2: strategy 2')
ran = {}; plan()
learn({}, { arg = {}, func_instance = 'learn_1_1', outgoing = true, l7payload = 'discord_ip_discovery', dis = { udp = {} }, track = {},
	plan = { { arg = { strategy = '1' }, payload_filter = 'tls_client_hello' }, { arg = { strategy = '2' }, payload_filter = 'discord_ip_discovery' } } })
eq(table.concat(ran, ','), '2', 'UDP voice without a name: the first strategy that takes it')
ran = {}; plan()
learn({}, { arg = {}, func_instance = 'learn_1_1', outgoing = true, l7payload = 'bt_handshake', dis = { tcp = {} }, track = {}, plan = { { arg = { strategy = '1' }, payload_filter = 'bt_handshake' } } })
eq(host_calls, 0, 'a TCP torrent peer: no host record')
LEARN_IPHOST['learn_1_1\t198.51.100.20'] = { cur = 2 }
ran = {}; plan()
learn({}, { arg = {}, func_instance = 'learn_1_1', ip = '198.51.100.20', outgoing = true, l7payload = 'empty', dis = { tcp = {} }, track = {} })
eq(table.concat(ran, ','), '2', 'a SYN to the address of a learned site: that site\'s strategy')
local tg = { lua_state = {} }
local function mt(payload, out) return { arg = {}, func_instance = 'learn_1_1', outgoing = out, l7payload = payload, dis = { tcp = {} }, track = tg, plan = { { arg = { strategy = '1' }, payload_filter = 'mtproto_initial' } } } end
ran = {}; plan()
learn({}, mt('empty', true))
eq(host_calls, 0, 'TCP SYN without a name: not decided yet, no host record')
ran = {}; plan()
learn({}, mt('mtproto_initial', true))
eq(host_calls, 1, 'TCP of a covered protocol without a name (Telegram): a host record by address')
learn({}, mt('unknown', false))
eq(host_calls, 2, 'the same connection keeps its decision for the answers')
LEARN_TIMER = true
standard_success_detector = function() return false end
standard_failure_detector = standard_success_detector
local site = { n = 2, stats = {}, cur = 2, learn = true }
automate_host_record = function() return site end
local conn = {}
local function web(payload, name) return { arg = {}, func_instance = 'learn_1_1', ip = '198.51.100.40', outgoing = true, l7payload = payload, dis = { tcp = {} }, track = { lua_state = conn, hostname = name }, plan = { { arg = { strategy = '2' }, payload_filter = 'tls_client_hello' } } } end
ran = {}; plan()
learn({}, web('empty', nil))
eq(table.concat(ran, ','), '', 'SYN of an unknown address: goes untouched')
ran = {}; plan()
standard_failure_detector = function() return true end
automate_failure_counter = function() return true end
learn({}, web('tls_client_hello', 'rutracker.org'))
eq(table.concat(ran, ','), '2', 'once the name is known: the strategy learned for the site')
eq(site.stats[2] and site.stats[2].fail or 0, 1, 'a failure after an untouched SYN counts for the site strategy, as a success would')
eq(site.cur, 1, 'and moves the site on')
site.stats, site.cur = {}, 2
LEARN_IPHOST['learn_1_1\t198.51.100.40'] = site
conn = {}
ran = {}; plan()
learn({}, web('empty', nil))
eq(table.concat(ran, ','), '2', 'SYN of a known address: the site strategy')
site.cur = 1
ran = {}; plan()
learn({}, web('tls_client_hello', 'rutracker.org'))
eq(table.concat(ran, ','), '2', 'the site moved meanwhile: the connection keeps the strategy of its SYN')
eq(site.stats[2] and site.stats[2].fail or 0, 1, 'its failure goes to the strategy that really ran')
eq(site.cur, 1, 'and does not move the site again')
site.stats = {}
local uconn = {}
local function quic(payload, name) return { arg = {}, func_instance = 'learn_1_1', outgoing = true, l7payload = payload, dis = { udp = {} }, track = { lua_state = uconn, hostname = name }, plan = { { arg = { strategy = '1' }, payload_filter = 'quic_initial' } } } end
ran = {}; plan()
learn({}, quic('unknown', nil))
ran = {}; plan()
learn({}, quic('quic_initial', 'rutracker.org'))
eq(site.stats[1] and site.stats[1].fail or 0, 1, 'UDP: a failure after an untaken first packet still counts')
automate_host_record = function() host_calls = host_calls + 1 end
LEARN_IPHOST['learn_1_1\t198.51.100.50'] = { cur = 2 }
local kconn = {}
local function peer(payload) return { arg = {}, func_instance = 'learn_1_1', ip = '198.51.100.50', outgoing = true, l7payload = payload, dis = { tcp = {} }, track = { lua_state = kconn },
	plan = { { arg = { strategy = '1' }, payload_filter = 'bt_handshake' }, { arg = { strategy = '2' }, payload_filter = 'bt_handshake' } } } end
ran = {}; plan()
learn({}, peer('empty'))
ran = {}; plan()
learn({}, peer('bt_handshake'))
eq(table.concat(ran, ','), '2', 'a known address: the strategy of the SYN is kept for the data')
local other = { n = 2, stats = {}, cur = 1, learn = true }
LEARN_IPHOST['learn_1_1\t198.51.100.60'] = other
site.cur, site.stats = 2, {}
automate_host_record = function() return site end
local shared = {}
local function cf(payload, name) return { arg = {}, func_instance = 'learn_1_1', ip = '198.51.100.60', outgoing = true, l7payload = payload, dis = { tcp = {} }, track = { lua_state = shared, hostname = name }, plan = { { arg = { strategy = '1' }, payload_filter = 'tls_client_hello' }, { arg = { strategy = '2' }, payload_filter = 'tls_client_hello' } } } end
ran = {}; plan()
learn({}, cf('empty', nil))
eq(table.concat(ran, ','), '1', 'a shared address: the SYN takes the strategy of the site last seen there')
ran = {}; plan()
learn({}, cf('tls_client_hello', 'rutracker.org'))
eq(table.concat(ran, ','), '2', 'another site behind it: the data go by its own strategy')
eq(site.stats[2] and site.stats[2].fail or 0, 1, 'and its failure goes to its own strategy')
eq(other.stats[1], nil, 'the other site is untouched')
site.cur, site.stats = 2, {}
local uq = {}
local function qn(payload, name) return { arg = {}, func_instance = 'learn_1_1', outgoing = true, l7payload = payload, dis = { udp = {} }, track = { lua_state = uq, hostname = name }, plan = { { arg = { strategy = '1' }, payload_filter = 'quic_initial' }, { arg = { strategy = '2' }, payload_filter = 'quic_initial' } } } end
ran = {}; plan()
learn({}, qn('quic_initial', nil))
eq(table.concat(ran, ','), '1', 'QUIC without a name yet: the first strategy that takes it')
ran = {}; plan()
learn({}, qn('quic_initial', 'rutracker.org'))
eq(table.concat(ran, ','), '2', 'the name arrives: the site strategy')
eq(site.stats[2] and site.stats[2].fail or 0, 1, 'counted for the site strategy')
standard_failure_detector = function() return false end
print('ok: connections without a site name')

if package.config:sub(1, 1) == '\\' then
	local rename = os.rename
	os.rename = function(a, b) os.remove(b); return rename(a, b) end
end
local dir = os.tmpname()
LEARN_FILE = dir .. '.learn'
LEARN_FORGET = dir .. '.forget'
LEARN_SAVED = {}
LEARN_MAX = 3
LEARN_IP_MAX = 1
local keep = learn_trim({ { t = 1 }, { t = 4 }, { t = 2 }, { t = 3 }, { t = 6, ip = true }, { t = 5, ip = true } })
local ts = {}
for _, e in ipairs(keep) do ts[#ts + 1] = e.t end
eq(table.concat(ts, ','), '4,3,6', 'trim: the freshest sites plus the reserved share of addresses')
eq(learn_fresh({ born = t0 + 7, stats = {} }), t0 + 7, 'a new record without results counts from its birth')
autostate = { k = {} }
for i = 1, 5 do
	autostate.k['site' .. i .. '.ru'] = { learn = true, lkey = 's1', sig = 'x', cur = 1, n = 1, stats = { [1] = { ok = 1, fail = 0, t = t0 + i } } }
end
LEARN_DIRTY = true
learn_save_timer()
local function lines()
	local out = {}
	for l in io.lines(LEARN_FILE) do out[#out + 1] = l:match('^[^\t]+\t([^\t]+)') end
	return table.concat(out, ',')
end
eq(lines(), 'site3.ru,site4.ru,site5.ru', 'over the limit: the freshest stay in the file')
eq(autostate.k['site1.ru'], nil, 'over the limit: the oldest leave memory too')
local f = io.open(LEARN_FILE, 'w'); f:write('untouched\n'); f:close()
learn_save_timer()
f = io.open(LEARN_FILE); eq(f:read('*l'), 'untouched', 'nothing new: the file is not rewritten'); f:close()
f = io.open(LEARN_FORGET, 'w'); f:close()
f = io.open(LEARN_FILE, 'w'); f:write('untouched\n'); f:close()
learn_save_timer()
f = io.open(LEARN_FILE); eq(f:read('*l'), 'untouched', 'an empty forget file: the file is not rewritten'); f:close()
learn_count(autostate.k['site5.ru'].stats, 1, true, t0 + 9, H)
learn_save_timer()
eq(lines(), 'site3.ru,site4.ru,site5.ru', 'a new result: the file is written again')
autostate.k['149.154.167.51'] = { learn = true, lkey = 's1', sig = 'x', cur = 1, n = 1, stats = { [1] = { ok = 1, fail = 0, t = t0 + 99 } } }
LEARN_DIRTY = true
learn_save_timer()
eq(lines(), '149.154.167.51,site4.ru,site5.ru', 'over the limit: a record by address keeps its reserved place')
autostate.k['site0.ru'] = { learn = true, lkey = 's1', sig = 'x', cur = 2, n = 1, stats = { [1] = { ok = 1, fail = 0, t = t0 - 99 } } }
LEARN_SAVED = { s1 = { ['site0.ru'] = { taken = true, sig = 'x', cur = 2, n = 1, stats = {} } } }
LEARN_IPHOST, LEARN_IPHOST_N = { ['learn_1_1\t198.51.100.31'] = autostate.k['site0.ru'], ['learn_1_1\t198.51.100.32'] = autostate.k['site5.ru'] }, 2
LEARN_DIRTY = true
learn_save_timer()
eq(LEARN_SAVED.s1['site0.ru'], nil, 'an evicted record leaves the saved copy too')
eq(LEARN_IPHOST['learn_1_1\t198.51.100.31'], nil, 'eviction drops the address of the evicted site')
eq(LEARN_IPHOST['learn_1_1\t198.51.100.32'], autostate.k['site5.ru'], 'eviction keeps the addresses of the other sites')
eq(LEARN_IPHOST_N, 1, 'the address count follows')
autostate.k['old.ru'] = { learn = true, lkey = 's1', sig = 'x', cur = 1, n = 1, stats = { [1] = { ok = 1, fail = 0, t = t0 - 500 } } }
autostate.k2 = { ['old.ru'] = { learn = true, lkey = 's1', sig = 'x', cur = 1, n = 1, stats = { [1] = { ok = 1, fail = 0, t = t0 - 400 } } } }
LEARN_DIRTY = true
learn_save_timer()
eq(autostate.k['old.ru'], nil, 'an evicted site leaves memory'); eq(autostate.k2['old.ru'], nil, 'and so does its copy under another profile')
for _, order in ipairs({ { 'k', 'k2' }, { 'k2', 'k' } }) do
	autostate.k['twin.ru'] = { learn = true, lkey = 's1', sig = 'x', cur = 1, n = 1, stats = { [1] = { ok = 1, fail = 0, t = order[1] == 'k' and t0 - 900 or t0 + 900 } } }
	autostate.k2['twin.ru'] = { learn = true, lkey = 's1', sig = 'x', cur = 1, n = 1, stats = { [1] = { ok = 1, fail = 0, t = order[1] == 'k' and t0 + 900 or t0 - 900 } } }
	LEARN_DIRTY = true
	learn_save_timer()
	if not lines():find('twin.ru', 1, true) then error('a site with one fresh copy stays, order ' .. order[1]) end
end
LEARN_IPHOST['learn_1_1\t198.51.100.30'] = autostate.k['site5.ru']
f = io.open(LEARN_FORGET, 'w'); f:write('*\n'); f:close()
learn_save_timer()
eq(next(LEARN_IPHOST), nil, '«forget» drops the address → site memory')
os.remove(LEARN_FILE); os.remove(LEARN_FORGET); os.remove(dir)
print('ok: limit and writes only on changes')
