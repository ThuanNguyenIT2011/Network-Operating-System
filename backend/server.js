// Backend web app quản lý Wi-Fi khách. Chạy: node --env-file=.env server.js
// Trình duyệt không bao giờ thấy key/secret của OPNsense: chỉ backend gọi OPNsense.
import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import * as opn from './opnsense.js';
import { db, checkPassword, audit } from './db.js';

const app = express();
app.use(express.json({ limit: '100kb' }));

// ---------- F1: đăng nhập, phiên ký HMAC trong cookie httpOnly ----------
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const TTL = 8 * 3600 * 1000;
const sign = (s) => crypto.createHmac('sha256', SECRET).update(s).digest('base64url');
function makeToken(u) {
  const p = Buffer.from(JSON.stringify({ u: u.username, r: u.role, n: u.fullname, e: Date.now() + TTL })).toString('base64url');
  return `${p}.${sign(p)}`;
}
function readToken(t) {
  if (!t || !t.includes('.')) return null;
  const [p, s] = t.split('.');
  const exp = sign(p);
  if (s.length !== exp.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(exp))) return null;
  const d = JSON.parse(Buffer.from(p, 'base64url').toString());
  return d.e > Date.now() ? d : null;
}
const cookie = (req) => Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((x) => x[0]));

function auth(role) {
  return (req, res, next) => {
    const s = readToken(cookie(req).sid);
    if (!s) return res.status(401).json({ error: 'Chưa đăng nhập' });
    if (role === 'manager' && s.r !== 'manager') {
      audit(s.u, 'tu-choi-quyen', { url: req.originalUrl }, false);
      return res.status(403).json({ error: 'Chức năng này chỉ dành cho Quản lý' });
    }
    req.user = s; next();
  };
}

// Bọc handler: đo thời gian, ghi nhật ký F9, trả lỗi gọn.
function act(name, fn) {
  return async (req, res) => {
    const t0 = performance.now();
    try {
      const { data, detail } = await fn(req);
      const ms = Math.round(performance.now() - t0);
      if (name) audit(req.user.u, name, detail, true, ms);
      res.json({ ...data, ms });
    } catch (e) {
      const ms = Math.round(performance.now() - t0);
      if (name) audit(req.user?.u || '-', name, { error: e.message }, false, ms);
      res.status(e.status === 403 ? 502 : e.http || 500).json({ error: e.http ? e.message : `Lỗi khi gọi OPNsense: ${e.message}` });
    }
  };
}
const bad = (msg) => Object.assign(new Error(msg), { http: 400 });

app.post('/api/login', (req, res) => {
  const { username, password } = req.body || {};
  const u = checkPassword(String(username || ''), String(password || ''));
  if (!u) { audit(String(username || '-'), 'dang-nhap', null, false); return res.status(401).json({ error: 'Sai tên đăng nhập hoặc mật khẩu' }); }
  audit(u.username, 'dang-nhap', null, true);
  res.setHeader('Set-Cookie', `sid=${makeToken(u)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${TTL / 1000}`);
  res.json({ username: u.username, fullname: u.fullname, role: u.role });
});
app.post('/api/logout', (req, res) => { res.setHeader('Set-Cookie', 'sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'); res.json({ ok: true }); });
app.get('/api/me', auth(), (req, res) => res.json({ username: req.user.u, fullname: req.user.n, role: req.user.r }));

// ---------- F2–F4: voucher ----------
const P = () => encodeURIComponent(opn.PROVIDER);
app.get('/api/vouchers', auth(), act(null, async () => {
  const groups = await opn.get(`captiveportal/voucher/list_voucher_groups/${P()}`);
  const out = [];
  for (const g of groups) {
    const list = await opn.get(`captiveportal/voucher/list_vouchers/${P()}/${encodeURIComponent(g)}`);
    const b = db.prepare('SELECT created, username, validity FROM batches WHERE grp = ?').get(g);
    out.push({ group: g, created: b?.created, by: b?.username, printable: !!b, vouchers: list });
  }
  out.sort((a, b) => String(b.created || '').localeCompare(String(a.created || '')));
  return { data: { groups: out } };
}));

app.post('/api/vouchers', auth(), act('tao-voucher', async (req) => {
  const count = Number(req.body.count), hours = Number(req.body.hours);
  if (!Number.isInteger(count) || count < 1 || count > 100) throw bad('Số lượng phải từ 1 đến 100');
  if (!(hours > 0 && hours <= 720)) throw bad('Thời hạn phải từ 0,1 đến 720 giờ');
  const d = new Date();
  // Tên lô phải duy nhất: giờ Việt Nam tới giây + 4 ký tự ngẫu nhiên (bản đầu chỉ tới phút nên 2 lô trong cùng phút bị trùng).
  const vn = new Date(d.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
  const group = `${req.user.u}-${vn}-${crypto.randomBytes(2).toString('hex')}`;
  const v = await opn.post(`captiveportal/voucher/generate_vouchers/${P()}/`, {
    count: String(count), validity: String(Math.round(hours * 3600)), expirytime: '0', vouchergroup: group,
  });
  if (!Array.isArray(v) || !v.length) throw new Error('OPNsense không sinh được voucher');
  // Lưu để in lại: OPNsense không trả mật khẩu khi liệt kê voucher.
  db.prepare('INSERT INTO batches (grp, created, username, validity, vouchers) VALUES (?,?,?,?,?)')
    .run(group, d.toISOString(), req.user.u, Math.round(hours * 3600), JSON.stringify(v.map((x) => ({ u: x.username, p: x.password }))));
  return { data: { group, vouchers: v.map((x) => ({ username: x.username, password: x.password, validity: x.validity })) }, detail: { group, count, hours } };
}));

app.get('/api/vouchers/:group/print', auth(), act(null, async (req) => {
  const b = db.prepare('SELECT * FROM batches WHERE grp = ?').get(req.params.group);
  if (!b) throw Object.assign(new Error('Lô này không tạo từ web app nên không có mật khẩu để in'), { http: 404 });
  return { data: { group: b.grp, created: b.created, validity: b.validity, vouchers: JSON.parse(b.vouchers) } };
}));

app.post('/api/vouchers/expire', auth(), act('huy-voucher', async (req) => {
  const username = String(req.body.username || '');
  if (!/^[\w\-+.,\\!@#$%^&*()=]{1,64}$/.test(username)) throw bad('Mã voucher không hợp lệ');
  const r = await opn.post(`captiveportal/voucher/expire_voucher/${P()}`, { username });
  return { data: { result: r }, detail: { username } };
}));

// ---------- F5–F6: khách online ----------
app.get('/api/sessions', auth(), act(null, async () => {
  const s = await opn.get(`captiveportal/session/list/${opn.ZONE}`);
  return { data: { sessions: s } };
}));

app.post('/api/sessions/kick', auth(), act('ngat-khach', async (req) => {
  const { sessionId } = req.body;
  const list = await opn.get(`captiveportal/session/list/${opn.ZONE}`);
  const s = list.find((x) => x.sessionId === sessionId);
  if (!s) throw Object.assign(new Error('Không còn phiên này (có thể khách đã thoát)'), { http: 404 });
  const ips = s.ipAddresses?.length ? s.ipAddresses : [s.ipAddress];
  const r = await opn.kick(sessionId, ips);
  return { data: r, detail: { user: s.userName, ip: s.ipAddress, statesDeleted: r.statesDeleted } };
}));

// ---------- F7: gói băng thông (chỉ Quản lý) ----------
app.get('/api/plans', auth(), act(null, async () => {
  const p = await opn.post('trafficshaper/settings/search_pipes', {});
  return { data: { pipes: p.rows } };
}));

app.post('/api/plans/:uuid', auth('manager'), act('doi-goi', async (req) => {
  const bw = Number(req.body.bandwidth), metric = String(req.body.metric || 'Mbit');
  if (!(bw > 0 && bw <= 10000) || !['Kbit', 'Mbit'].includes(metric)) throw bad('Băng thông không hợp lệ');
  if (!/^[0-9a-f-]{36}$/.test(req.params.uuid)) throw bad('Mã pipe không hợp lệ');
  const r = await opn.post(`trafficshaper/settings/set_pipe/${req.params.uuid}`, { pipe: { bandwidth: String(bw), bandwidthMetric: metric } });
  if (r.result !== 'saved') throw new Error(JSON.stringify(r.validations || r));
  const c = await opn.post('trafficshaper/service/reconfigure', {});
  return { data: { result: r.result, reconfigure: c.status }, detail: { uuid: req.params.uuid, bandwidth: `${bw} ${metric}` } };
}));

// ---------- F8: thống kê lưu lượng (chỉ Quản lý) ----------
// Lấy mẫu mỗi 5 giây, giữ 10 phút gần nhất. Không dùng bytes_in/bytes_out của session:
// đo ngày 2026-11-21 thấy bộ đếm đó tăng khoảng 2,2 lần số byte iperf3 thực nhận.
// Thay vào đó cộng byte của các pf state phía WAN (nat_addr = IP khách), tính chênh lệch theo từng state.
const history = [];
const lastState = new Map(); // id state -> [byte gửi, byte nhận]
async function sample() {
  try {
    const s = await opn.get(`captiveportal/session/list/${opn.ZONE}`);
    const t = Date.now(), guests = {}, seen = new Set();
    await Promise.all(s.map(async (x) => {
      const q = await opn.post('diagnostics/firewall/query_states', { current: 1, rowCount: 2000, searchPhrase: x.ipAddress });
      let up = 0, down = 0;
      for (const st of q.rows || []) {
        if (st.nat_addr !== x.ipAddress || st.direction !== 'out') continue;
        const [b0, b1] = (st.bytes || [0, 0]).map(Number), prev = lastState.get(st.id);
        seen.add(st.id); lastState.set(st.id, [b0, b1]);
        if (prev) { up += Math.max(0, b0 - prev[0]); down += Math.max(0, b1 - prev[1]); }
        else if (history.length) { up += b0; down += b1; } // state mới mở giữa 2 mẫu
      }
      guests[x.ipAddress] = { up, down, user: x.userName };
    }));
    for (const id of lastState.keys()) if (!seen.has(id)) lastState.delete(id);
    history.push({ t, guests });
    while (history.length > 120) history.shift();
  } catch { /* OPNsense tạm không trả lời: bỏ mẫu này */ }
}
setInterval(sample, 5000); sample();

app.get('/api/stats', auth('manager'), act(null, async () => {
  const st = await opn.get('trafficshaper/service/statistics');
  const pipes = (st.items || []).filter((i) => i.type === 'pipe' || i.type === 'queue').map((i) => ({
    type: i.type, id: i.id, description: i.description, bw: i.bw, scheduler: i.scheduler?.sched_type,
    flows: (i.flows || []).map((f) => ({ src: f.src_ip || f.source, dst: f.dst_ip || f.destination, bytes: Number(f.tot_bytes || f.bytes || 0), pkts: Number(f.tot_pkt || f.pkts || 0) })),
  }));
  // Tốc độ (bit/s) của từng khách giữa các mẫu liên tiếp.
  const series = [];
  for (let i = 1; i < history.length; i++) {
    const a = history[i - 1], b = history[i], dt = (b.t - a.t) / 1000, row = { t: b.t };
    for (const [ip, g] of Object.entries(b.guests)) row[ip] = { down: g.down * 8 / dt, up: g.up * 8 / dt, user: g.user };
    series.push(row);
  }
  return { data: { pipes, series } };
}));

// ---------- F9: nhật ký (chỉ Quản lý) ----------
app.get('/api/audit', auth('manager'), (req, res) => {
  res.json({ rows: db.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT 300').all() });
});

// Frontend đã build
const dist = path.join(import.meta.dirname, '..', 'frontend', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api\/).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT || 3000);
app.listen(port, process.env.HOST || '127.0.0.1', () => console.log(`Web app chạy ở http://${process.env.HOST || '127.0.0.1'}:${port}`));
