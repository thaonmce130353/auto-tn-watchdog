// Trình theo dõi ngoài Cloudflare (GitHub Actions, kho công khai): mỗi 5 phút xem máy chủ bản quyền, trang bán hàng và trang quản trị
// còn trả lời không; ngừng 2 lần liền thì nhắn Zalo thẳng cho chủ tool, nhắc lại mỗi 2 giờ (tối đa 3 lần), chạy lại thì báo và ghi vào
// tab Thông báo (POST /notify/report). Kho này CÔNG KHAI: log chỉ in "up"/"down" theo tên trang, không bao giờ in token hay id chat.
// Biến môi trường (GitHub secrets): ZALO_GROUP_BOT_TOKEN, ZALO_OWNER_CHAT_ID, CRON_REPORT_TOKEN. Thiếu thì chỉ theo dõi.
// Trạng thái: tệp STATE_FILE, giữ giữa các lần chạy bằng actions/cache (workflow).
import fs from 'node:fs';

const MIN = 60 * 1000, HOUR = 60 * MIN;
const FAILS_TO_ALERT = 2, REMIND_MS = 2 * HOUR, REMIND_MAX = 3;
export const TARGETS = [
  { id: 'api', name: 'Máy chủ bản quyền', url: 'https://api.autotiennghich.online/health/db' },
  { id: 'site', name: 'Trang bán hàng', url: 'https://autotiennghich.online/' },
  { id: 'admin', name: 'Trang quản trị', url: 'https://admin.autotiennghich.online/' },
];
const ADMIN = 'https://admin.autotiennghich.online/#theo-doi/suc-khoe';
const REPORT_URL = 'https://api.autotiennghich.online/notify/report';
const hm = (ms) => new Date(ms + 7 * HOUR).toISOString().slice(11, 16);

async function isUp(fetchFn, url) {
  try { const r = await fetchFn(url, { redirect: 'manual', signal: AbortSignal.timeout(15000) }); return r.status < 500; }
  catch (e) { return false; }
}
async function zalo(env, fetchFn, text) {
  if (!env.ZALO_GROUP_BOT_TOKEN || !env.ZALO_OWNER_CHAT_ID) return 'off';
  try {
    const r = await fetchFn('https://bot-api.zaloplatforms.com/bot' + env.ZALO_GROUP_BOT_TOKEN + '/sendMessage', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: env.ZALO_OWNER_CHAT_ID, text }), signal: AbortSignal.timeout(10000) });
    const j = await r.json().catch(() => null);
    return r.ok && j && j.ok !== false ? 'sent' : 'refused';
  } catch (e) { return 'unsure'; }
}
// Báo cho tab Thông báo. Máy chủ đang ngừng thì báo "down" của nó không tới được: chỉ báo khi nó chạy lại.
async function report(env, fetchFn, body) {
  if (!env.CRON_REPORT_TOKEN || body.target === 'drill') return;   // diễn tập: không ghi sự cố giả vào tab
  try { await fetchFn(REPORT_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + env.CRON_REPORT_TOKEN }, body: JSON.stringify({ ...body, source: 'github' }), signal: AbortSignal.timeout(10000) }); }
  catch (e) { /* không chặn lần chạy */ }
}

// Chạy tay với "Gửi tin thử" (workflow_dispatch): nhắn một tin thử cho chủ tool để chắc token và id chat đúng. Log chỉ in kết quả.
export async function sendTest(env, { fetch: fetchFn = (u, i) => fetch(u, i), log = console.log } = {}) {
  const out = await zalo(env, fetchFn, '🧪 Tin thử từ trình theo dõi GitHub: nếu một trang ngừng, bạn sẽ nhận tin như thế này.\n👉 ' + ADMIN);
  log('test message: ' + out);
  return out;
}

// Diễn tập sự cố (chạy tay, ô "Diễn tập sự cố"): một trang GIẢ không trả lời 2 lần liền rồi chạy lại, qua đúng đường nhắn Zalo thật:
// chủ tool nhận tin 🔴 "đang ngừng" rồi tin 🟢 "đã chạy lại". Không đụng tới trạng thái thật, không báo vào tab Thông báo.
export async function drill(env, { fetch: fetchFn = (u, i) => fetch(u, i), now = () => Date.now(), log = console.log } = {}) {
  const fake = [{ id: 'drill', name: '🧪 Diễn tập: trang giả', url: 'https://drill.invalid/' }];
  let up = false;
  const f = (url, init) => (url === fake[0].url ? Promise.resolve({ status: up ? 200 : 503 }) : fetchFn(url, init));
  const t = now();
  let s = {};
  s = await watch(s, env, { fetch: f, now: () => t, log, targets: fake });
  s = await watch(s, env, { fetch: f, now: () => t + 5 * MIN, log, targets: fake });
  up = true;
  s = await watch(s, env, { fetch: f, now: () => t + 10 * MIN, log, targets: fake });
  return s;
}

export async function watch(state, env, { fetch: fetchFn = (u, i) => fetch(u, i), now = () => Date.now(), log = console.log, targets = TARGETS } = {}) {
  const t = now();
  for (const x of targets) {
    const s = state[x.id] || { fails: 0 };
    const up = await isUp(fetchFn, x.url);
    log(x.id + ': ' + (up ? 'up' : 'down'));
    if (up) {
      if (s.down_since != null) {
        await zalo(env, fetchFn, '🟢 ' + x.name + ' đã chạy lại (ngừng khoảng ' + Math.max(1, Math.round((t - s.down_since) / MIN)) + ' phút, từ ' + hm(s.down_since) + '). Theo GitHub.\n👉 ' + ADMIN);
        await report(env, fetchFn, { target: x.id, state: 'up', since: s.down_since });
      }
      delete state[x.id];
      continue;
    }
    s.fails += 1;
    if (s.first_fail == null) s.first_fail = t;
    if (s.down_since == null && s.fails >= FAILS_TO_ALERT) {
      s.down_since = s.first_fail; s.noted = t; s.notes = 1;
      await zalo(env, fetchFn, '🔴 ' + x.name + ' đang ngừng từ ' + hm(s.down_since) + ' (không trả lời ' + s.fails + ' lần liền). Theo GitHub.\n👉 ' + ADMIN);
      if (x.id !== 'api') await report(env, fetchFn, { target: x.id, state: 'down', since: s.down_since });
    } else if (s.down_since != null && t - s.noted >= REMIND_MS && s.notes < REMIND_MAX) {
      s.noted = t; s.notes += 1;
      await zalo(env, fetchFn, '🔴 ' + x.name + ' vẫn ngừng sau ' + Math.round((t - s.down_since) / MIN) + ' phút. Theo GitHub.\n👉 ' + ADMIN);
    }
    state[x.id] = s;
  }
  return state;
}

if (process.argv[1] && process.argv[1].endsWith('watch.mjs')) {
  const file = process.env.STATE_FILE || 'state/watch.json';
  let state = {};
  try { state = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch (e) { state = {}; }
  if (process.env.DRILL === 'true') await drill(process.env);
  if (process.env.SEND_TEST === 'true') { const out = await sendTest(process.env); if (out !== 'sent') process.exitCode = 1; }
  await watch(state, process.env);
  fs.mkdirSync(file.replace(/\/[^/]*$/, ''), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(state));
}
