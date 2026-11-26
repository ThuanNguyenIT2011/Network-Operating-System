// Client gọi REST API của OPNsense bằng HTTP Basic (key/secret của user API).
// Lab dùng cert tự ký nên mặc định không kiểm tra cert (OPNSENSE_INSECURE=1).
import https from 'node:https';

const BASE = new URL(process.env.OPNSENSE_URL || 'https://192.168.1.1');
const AUTH = 'Basic ' + Buffer.from(`${process.env.OPNSENSE_KEY || ''}:${process.env.OPNSENSE_SECRET || ''}`).toString('base64');
const agent = new https.Agent({ rejectUnauthorized: process.env.OPNSENSE_INSECURE !== '1', keepAlive: true });

export class OpnError extends Error {
  constructor(status, body) { super(`OPNsense trả ${status}`); this.status = status; this.body = body; }
}

export function call(method, path, body) {
  const data = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = https.request({
      host: BASE.hostname, port: BASE.port || 443, path: '/api/' + path, method, agent,
      headers: { Authorization: AUTH, Accept: 'application/json', ...(data !== undefined ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}) },
      timeout: 15000,
    }, (res) => {
      let buf = '';
      res.on('data', (c) => (buf += c));
      res.on('end', () => {
        let json; try { json = JSON.parse(buf); } catch { json = buf; }
        if (res.statusCode >= 400) reject(new OpnError(res.statusCode, json)); else resolve(json);
      });
    });
    req.on('timeout', () => req.destroy(new Error('OPNsense không trả lời sau 15 giây')));
    req.on('error', reject);
    if (data !== undefined) req.write(data);
    req.end();
  });
}

export const get = (p) => call('GET', p);
export const post = (p, b = {}) => call('POST', p, b);

export const ZONE = process.env.CP_ZONE || '0';
export const PROVIDER = process.env.CP_PROVIDER || 'Vouchers';

// Ngắt khách: disconnect session rồi xóa pf state có IP khách.
// Chỉ disconnect thì kết nối đang chạy có lúc vẫn sống (đo ngày 2026-11-20, 2/6 lần),
// vì gói trả lời tạo state mới ở chiều ra GUESTNET. Xóa state 2 lượt cách 0,5 giây.
export async function kick(sessionId, ips) {
  const r = await post(`captiveportal/session/disconnect/${ZONE}`, { sessionId });
  let deleted = 0;
  const lan = process.env.LAN_PREFIX || '192.168.1.';
  for (let pass = 0; pass < 2; pass++) {
    const found = await Promise.all(ips.map((ip) => post('diagnostics/firewall/query_states', { current: 1, rowCount: 2000, searchPhrase: ip })
      .then((q) => (q.rows || []).filter((s) => {
        const addrs = [s.src_addr, s.dst_addr, s.nat_addr];
        return addrs.includes(ip) && !addrs.some((a) => String(a).startsWith(lan));
      }))));
    const ids = [...new Set(found.flat().map((s) => s.id))];
    await Promise.all(ids.map((id) => { const [sid, cid] = id.split('/'); return post(`diagnostics/firewall/del_state/${sid}/${cid}`); }));
    deleted += ids.length;
    if (pass === 0) await new Promise((r) => setTimeout(r, 300));
  }
  return { result: r, statesDeleted: deleted };
}
