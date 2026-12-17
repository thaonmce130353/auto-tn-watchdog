import test from 'node:test';
import assert from 'node:assert/strict';
import { watch, sendTest, drill } from '../watch.mjs';

const env = { ZALO_GROUP_BOT_TOKEN: 'tok', ZALO_OWNER_CHAT_ID: 'chat', CRON_REPORT_TOKEN: 'rep' };
function fake(down) {
  const sent = [], reports = [], logs = [];
  const fetch = async (url, init) => {
    if (url.includes('zaloplatforms')) { sent.push(JSON.parse(init.body).text); return { ok: true, json: async () => ({ ok: true }) }; }
    if (url.includes('/notify/report')) { reports.push(JSON.parse(init.body)); return { ok: true }; }
    return { status: down.has(new URL(url).hostname) ? 503 : 200 };
  };
  return { sent, reports, logs, opts: (t) => ({ fetch, now: () => t, log: (l) => logs.push(l) }) };
}
const M = 60000;

test('two failures in a row alert once, reminders every 2 hours up to 3, back up reports to the tab', async () => {
  const down = new Set(['autotiennghich.online']);
  const f = fake(down);
  let s = {};
  s = await watch(s, env, f.opts(0)); assert.equal(f.sent.length, 0, 'one failure is not enough');
  s = await watch(s, env, f.opts(5 * M)); assert.equal(f.sent.length, 1); assert.match(f.sent[0], /Trang bán hàng đang ngừng/);
  assert.deepEqual(f.reports, [{ target: 'site', state: 'down', since: 0, source: 'github' }]);
  s = await watch(s, env, f.opts(60 * M)); assert.equal(f.sent.length, 1);
  for (const h of [2.2, 4.4, 6.6, 8.8]) s = await watch(s, env, f.opts(h * 60 * M));
  assert.equal(f.sent.length, 3, 'at most 3 messages while down');
  down.clear();
  s = await watch(s, env, f.opts(9 * 60 * M));
  assert.match(f.sent[3], /đã chạy lại/); assert.deepEqual(s, {});
  assert.equal(f.reports[1].state, 'up');
  assert.ok(f.logs.every((l) => /^(api|site|admin): (up|down)$/.test(l)), 'logs say only up/down');
});

test('license server down: no down report (it cannot receive it), no messages without secrets', async () => {
  const f = fake(new Set(['api.autotiennghich.online']));
  let s = await watch({}, env, f.opts(0)); s = await watch(s, env, f.opts(5 * M));
  assert.equal(f.sent.length, 1); assert.equal(f.reports.length, 0);
  const g = fake(new Set(['api.autotiennghich.online']));
  let t = await watch({}, {}, g.opts(0)); t = await watch(t, {}, g.opts(5 * M));
  assert.equal(g.sent.length, 0); assert.equal(t.api.down_since, 0);
});

test('manual test message: sent with secrets, "off" without, log never shows the token', async () => {
  const f = fake(new Set());
  const logs = [];
  assert.equal(await sendTest(env, { fetch: f.opts(0).fetch, log: (l) => logs.push(l) }), 'sent');
  assert.match(f.sent[0], /Tin thử/);
  assert.equal(await sendTest({}, { fetch: f.opts(0).fetch, log: (l) => logs.push(l) }), 'off');
  assert.deepEqual(logs, ['test message: sent', 'test message: off']);
});

test('outage drill: a fake site goes down twice and comes back, through the real Zalo path; nothing is reported to the tab', async () => {
  const f = fake(new Set());
  const s = await drill(env, f.opts(0));
  assert.equal(f.sent.length, 2);
  assert.match(f.sent[0], /🔴 🧪 Diễn tập: trang giả đang ngừng/); assert.match(f.sent[1], /🟢 🧪 Diễn tập: trang giả đã chạy lại \(ngừng khoảng 10 phút/);
  assert.equal(f.reports.length, 0); assert.deepEqual(s, {});
  assert.deepEqual(f.logs, ['drill: down', 'drill: down', 'drill: up']);
});
