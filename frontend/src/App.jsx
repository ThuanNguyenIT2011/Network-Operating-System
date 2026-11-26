import React, { useEffect, useState, useCallback } from 'react';
import QRCode from 'qrcode';
import { api, fmtTime, fmtDur, fmtBytes, fmtRate } from './api.js';

const TABS = [
  { id: 'home', label: 'Tổng quan', icon: '⌂' },
  { id: 'vouchers', label: 'Voucher', icon: '▤' },
  { id: 'sessions', label: 'Khách online', icon: '◉' },
  { id: 'plans', label: 'Gói tốc độ', icon: '⇅' },
  { id: 'stats', label: 'Thống kê', icon: '◔', manager: true },
  { id: 'audit', label: 'Nhật ký', icon: '☰', manager: true },
];

export default function App() {
  const [me, setMe] = useState(undefined);
  const [tab, setTab] = useState('home');
  const [printGroup, setPrintGroup] = useState(null);
  useEffect(() => { api('me').then(setMe).catch(() => setMe(null)); }, []);

  if (me === undefined) return null;
  if (!me) return <><TopBar /><Login onDone={setMe} /></>;
  const initials = me.fullname.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  const go = (t) => { setPrintGroup(null); setTab(t); };
  return (
    <>
      <TopBar />
      <header className="header">
        <a className="logo" href="#" onClick={() => go('home')}><small>Quán cà phê</small><b>Wi-Fi Portal</b></a>
        <nav className="tabs">
          {TABS.filter((t) => !t.manager || me.role === 'manager').map((t) => (
            <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => go(t.id)}><span>{t.icon}</span>{t.label}</button>
          ))}
        </nav>
        <div className="who">
          <div className="avatar" style={{ background: me.role === 'manager' ? '#00629b' : '#e33f4f' }}>{initials}</div>
          <div><div className="name">{me.fullname}</div><div className="role">{me.role === 'manager' ? 'Quản lý' : 'Nhân viên'} · {me.username}</div></div>
          <button className="linkbtn" onClick={() => api('logout', {}).then(() => setMe(null))}>Đăng xuất</button>
        </div>
      </header>
      <main>
        {printGroup ? <PrintSheet group={printGroup} onBack={() => setPrintGroup(null)} />
          : tab === 'home' ? <Home me={me} go={go} onPrint={setPrintGroup} />
          : tab === 'vouchers' ? <Vouchers onPrint={setPrintGroup} />
          : tab === 'sessions' ? <Sessions />
          : tab === 'plans' ? <Plans me={me} />
          : tab === 'stats' ? <Stats />
          : <Audit />}
      </main>
    </>
  );
}

function TopBar() {
  return (
    <div className="topbar">
      <ul><li>Wi-Fi khách</li><li>Captive Portal</li><li>Traffic Shaper</li><li>OPNsense 26.7</li></ul>
      <span className="brand">◆ WI-FI PORTAL</span>
    </div>
  );
}

function Msg({ m }) { return m ? <div className={'msg ' + (m.err ? 'err' : 'ok')}>{m.text}</div> : null; }

function Login({ onDone }) {
  const [u, setU] = useState(''); const [p, setP] = useState(''); const [m, setM] = useState(null);
  const submit = (e) => { e.preventDefault(); api('login', { username: u, password: p }).then(onDone).catch((x) => setM({ err: 1, text: x.message })); };
  return (
    <div className="login"><form className="box" onSubmit={submit}>
      <h1>Wi-Fi Portal</h1><div style={{ color: '#5b5b5b', fontSize: 14 }}>Đăng nhập dành cho nhân viên quán</div>
      <input placeholder="Tên đăng nhập" value={u} onChange={(e) => setU(e.target.value)} autoFocus />
      <input placeholder="Mật khẩu" type="password" value={p} onChange={(e) => setP(e.target.value)} />
      <button className="btn">Đăng nhập</button><Msg m={m} />
    </form></div>
  );
}

// ---------- Tổng quan: banner + bảng dạng cột theo trạng thái voucher ----------
function Home({ me, go, onPrint }) {
  const [v, setV] = useState(null); const [s, setS] = useState(null); const [view, setView] = useState('voucher');
  const load = useCallback(() => { api('vouchers').then(setV).catch(() => {}); api('sessions').then(setS).catch(() => {}); }, []);
  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, [load]);
  const all = (v?.groups || []).flatMap((g) => g.vouchers.map((x) => ({ ...x, group: g.group, printable: g.printable })));
  const now = Date.now() / 1000;
  const online = new Set((s?.sessions || []).map((x) => x.userName));
  const unused = all.filter((x) => x.state === 'unused');
  const active = all.filter((x) => x.state === 'valid' && x.endtime > now);
  const expired = all.filter((x) => x.state === 'expired' || (x.endtime && x.endtime <= now));
  return (
    <>
      <section className="banner">
        <div><h2>Xin chào, {me.fullname}</h2><p>Quán đã sẵn sàng đón khách?</p></div>
        <div className="cta">Phát Wi-Fi cho khách <button className="btn" onClick={() => go('vouchers')}>Tạo voucher</button></div>
      </section>
      <section className="panel">
        <div className="panel-head">
          <div className="subtabs">
            <button className={view === 'voucher' ? 'on' : ''} onClick={() => setView('voucher')}>Voucher</button>
            <button className={view === 'guest' ? 'on' : ''} onClick={() => setView('guest')}>Khách online</button>
          </div>
          <div className="tools"><button onClick={() => go('vouchers')}>⌕ Tìm</button><button onClick={load}>↻ Làm mới</button></div>
        </div>
        {view === 'voucher' ? (
          <div className="board">
            <Column title="Chưa dùng" items={unused} render={(x) => <VCard key={x.username} x={x} status="Chưa dùng" onPrint={onPrint} />} />
            <Column title="Đang dùng" items={active} render={(x) => <VCard key={x.username} x={x} status={online.has(x.username) ? 'Đang online' : 'Còn hạn'} />} />
            <Column title="Đã hết hạn" items={expired} render={(x) => <VCard key={x.username} x={x} status="Hết hạn" dark />} />
            <Column title="Khách online" items={s?.sessions || []} render={(x) => <SCard key={x.sessionId} x={x} />} />
          </div>
        ) : <Sessions embedded />}
      </section>
    </>
  );
}

function Column({ title, items, render }) {
  return (
    <div className="col"><h4>{title} <span className="badge">{items.length}</span></h4>
      {items.slice(0, 6).map(render)}
      {items.length > 6 && <div style={{ fontSize: 13, color: '#5b5b5b' }}>và {items.length - 6} mục khác</div>}
    </div>
  );
}

function VCard({ x, status, dark, onPrint }) {
  return (
    <div className={'card' + (dark ? ' dark' : '')}>
      <div className="status">{status}</div>
      <div className="code">{x.username}</div>
      <div className="meta">
        <span>Thời hạn</span><span>{fmtDur(x.validity)}</span>
        {x.starttime && x.state !== 'unused' ? <><span>Bắt đầu</span><span>{fmtTime(x.starttime)}</span><span>Hết hạn</span><span>{fmtTime(x.endtime)}</span></> : null}
      </div>
      <div className="foot"><span style={{ fontSize: 12 }}>Lô {x.group}</span>
        {onPrint && x.printable && <button className="btn sm ghost" onClick={() => onPrint(x.group)}>In</button>}</div>
    </div>
  );
}

function SCard({ x }) {
  return (
    <div className="card">
      <div className="status">Đang online</div>
      <div className="code">{x.ipAddress}</div>
      <div className="meta"><span>Voucher</span><span>{x.userName}</span><span>Từ</span><span>{fmtTime(x.startTime)}</span>
        <span>Tải xuống</span><span>{fmtBytes(x.bytes_out || 0)}</span></div>
    </div>
  );
}

// ---------- F2, F3, F4: voucher ----------
function Vouchers({ onPrint }) {
  const [d, setD] = useState(null); const [count, setCount] = useState(5); const [hours, setHours] = useState(2);
  const [m, setM] = useState(null); const [busy, setBusy] = useState(false); const [q, setQ] = useState('');
  const load = useCallback(() => api('vouchers').then(setD).catch((x) => setM({ err: 1, text: x.message })), []);
  useEffect(() => { load(); }, [load]);
  const create = () => {
    setBusy(true);
    api('vouchers', { count: Number(count), hours: Number(hours) })
      .then((r) => { setM({ text: `Đã tạo ${r.vouchers.length} voucher, lô ${r.group} (${r.ms} ms).` }); load(); onPrint(r.group); })
      .catch((x) => setM({ err: 1, text: x.message })).finally(() => setBusy(false));
  };
  const expire = (u) => api('vouchers/expire', { username: u }).then(() => { setM({ text: `Đã hủy voucher ${u}.` }); load(); }).catch((x) => setM({ err: 1, text: x.message }));
  return (
    <>
      <h2 style={{ color: '#002857' }}>Voucher</h2>
      <div className="form">
        <label>Số lượng<input type="number" min="1" max="100" value={count} onChange={(e) => setCount(e.target.value)} /></label>
        <label>Thời hạn<select value={hours} onChange={(e) => setHours(e.target.value)}>
          <option value="1">1 giờ</option><option value="2">2 giờ</option><option value="4">4 giờ</option><option value="24">1 ngày</option></select></label>
        <button className="btn" disabled={busy} onClick={create}>{busy ? 'Đang tạo...' : 'Tạo và in'}</button>
        <label style={{ marginLeft: 'auto' }}>Tìm mã<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="vd: bskF36" /></label>
      </div>
      <Msg m={m} />
      {(d?.groups || []).map((g) => {
        const list = g.vouchers.filter((x) => !q || x.username.toLowerCase().includes(q.toLowerCase()));
        if (!list.length) return null;
        return (
          <div key={g.group} style={{ marginTop: 24 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <h3 style={{ margin: 0, fontSize: 16 }}>Lô {g.group} {g.by && <span style={{ color: '#5b5b5b', fontWeight: 500 }}>· {g.by}</span>}</h3>
              {g.printable ? <button className="btn sm ghost" onClick={() => onPrint(g.group)}>In phiếu</button> : <span style={{ fontSize: 12, color: '#5b5b5b' }}>Lô tạo ngoài web app, không in lại được</span>}
            </div>
            <table><thead><tr><th>Mã</th><th>Trạng thái</th><th>Thời hạn</th><th>Bắt đầu</th><th>Hết hạn</th><th></th></tr></thead><tbody>
              {list.map((x) => (
                <tr key={x.username}><td className="mono">{x.username}</td>
                  <td><span className={'pill ' + (x.state === 'unused' ? 'valid' : x.state === 'valid' ? 'used' : 'expired')}>{x.state === 'unused' ? 'Chưa dùng' : x.state === 'valid' ? 'Đang dùng' : 'Hết hạn'}</span></td>
                  <td>{fmtDur(x.validity)}</td><td>{x.state === 'unused' ? '-' : fmtTime(x.starttime)}</td><td>{x.state === 'unused' ? '-' : fmtTime(x.endtime)}</td>
                  <td>{x.state !== 'expired' && <button className="btn sm danger" onClick={() => expire(x.username)}>Hủy</button>}</td></tr>
              ))}
            </tbody></table>
          </div>
        );
      })}
    </>
  );
}

function PrintSheet({ group, onBack }) {
  const [d, setD] = useState(null); const [qr, setQr] = useState({}); const [err, setErr] = useState(null);
  useEffect(() => {
    api(`vouchers/${encodeURIComponent(group)}/print`).then(async (r) => {
      setD(r);
      const o = {};
      for (const v of r.vouchers) o[v.u] = await QRCode.toDataURL(`Wi-Fi khach\nMa: ${v.u}\nMat khau: ${v.p}`, { margin: 1, width: 192 });
      setQr(o);
    }).catch((x) => setErr(x.message));
  }, [group]);
  if (err) return <><Msg m={{ err: 1, text: err }} /><button className="btn ghost" onClick={onBack}>Quay lại</button></>;
  if (!d) return null;
  return (
    <>
      <div className="noprint" style={{ display: 'flex', gap: 8, margin: '8px 0 16px' }}>
        <button className="btn ghost" onClick={onBack}>Quay lại</button><button className="btn" onClick={() => window.print()}>In</button>
        <span style={{ alignSelf: 'center', color: '#5b5b5b', fontSize: 14 }}>Lô {d.group}, {d.vouchers.length} phiếu, thời hạn {fmtDur(d.validity)}</span>
      </div>
      <div className="sheet">
        {d.vouchers.map((v) => (
          <div className="ticket" key={v.u}>
            {qr[v.u] && <img src={qr[v.u]} alt={`QR ${v.u}`} />}
            <div><div className="t1">Wi-Fi khách · mở trình duyệt, nhập:</div>
              <div className="t1" style={{ marginTop: 6 }}>Mã</div><div className="t2">{v.u}</div>
              <div className="t1">Mật khẩu</div><div className="t2">{v.p}</div>
              <div className="t1" style={{ marginTop: 6 }}>Dùng trong {fmtDur(d.validity)} kể từ lúc đăng nhập</div></div>
          </div>
        ))}
      </div>
    </>
  );
}

// ---------- F5, F6: khách online, ngắt ----------
function Sessions({ embedded }) {
  const [d, setD] = useState(null); const [m, setM] = useState(null); const [busy, setBusy] = useState(null);
  const load = useCallback(() => api('sessions').then(setD).catch((x) => setM({ err: 1, text: x.message })), []);
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);
  const kick = (s) => {
    setBusy(s.sessionId);
    api('sessions/kick', { sessionId: s.sessionId })
      .then((r) => { setM({ text: `Đã ngắt ${s.ipAddress} (voucher ${s.userName}), xóa ${r.statesDeleted} kết nối đang mở, ${r.ms} ms.` }); load(); })
      .catch((x) => setM({ err: 1, text: x.message })).finally(() => setBusy(null));
  };
  return (
    <>
      {!embedded && <h2 style={{ color: '#002857' }}>Khách online</h2>}
      <Msg m={m} />
      <table style={{ marginTop: 12 }}><thead><tr><th>IP</th><th>MAC</th><th>Voucher</th><th>Đăng nhập lúc</th><th>Tải xuống</th><th>Tải lên</th><th></th></tr></thead><tbody>
        {(d?.sessions || []).map((s) => (
          <tr key={s.sessionId}><td className="mono">{s.ipAddress}</td><td className="mono">{s.macAddress}</td><td className="mono">{s.userName}</td>
            <td>{fmtTime(s.startTime)}</td><td>{fmtBytes(s.bytes_out || 0)}</td><td>{fmtBytes(s.bytes_in || 0)}</td>
            <td><button className="btn sm danger" disabled={busy === s.sessionId} onClick={() => kick(s)}>{busy === s.sessionId ? 'Đang ngắt...' : 'Ngắt'}</button></td></tr>
        ))}
        {d && !d.sessions.length && <tr><td colSpan="7" style={{ color: '#5b5b5b' }}>Chưa có khách nào online.</td></tr>}
      </tbody></table>
    </>
  );
}

// ---------- F7: gói tốc độ ----------
function Plans({ me }) {
  const [d, setD] = useState(null); const [edit, setEdit] = useState({}); const [m, setM] = useState(null);
  const load = useCallback(() => api('plans').then(setD).catch((x) => setM({ err: 1, text: x.message })), []);
  useEffect(() => { load(); }, [load]);
  const save = (p) => api(`plans/${p.uuid}`, { bandwidth: Number(edit[p.uuid]), metric: p.bandwidthMetric || 'Mbit' })
    .then((r) => { setM({ text: `Đã đổi ${p.description} thành ${edit[p.uuid]} ${p.bandwidthMetric}/s và áp dụng (${r.ms} ms).` }); setEdit({ ...edit, [p.uuid]: undefined }); load(); })
    .catch((x) => setM({ err: 1, text: x.message }));
  const mgr = me.role === 'manager';
  return (
    <>
      <h2 style={{ color: '#002857' }}>Gói tốc độ</h2>
      {!mgr && <div className="msg err" style={{ background: '#fff7e0', color: '#7a5b00' }}>Chỉ Quản lý được đổi gói. Nhân viên chỉ xem.</div>}
      <Msg m={m} />
      <table style={{ marginTop: 12 }}><thead><tr><th>Pipe</th><th>Mô tả</th><th>Băng thông</th><th>Áp cho</th><th>Scheduler</th><th></th></tr></thead><tbody>
        {(d?.pipes || []).map((p) => (
          <tr key={p.uuid}><td className="mono">{p.number}</td><td>{p.description}</td>
            <td>{mgr ? <input type="number" min="0.1" step="0.1" style={{ width: 80, border: '1px solid #c9c9c9', borderRadius: 8, padding: '4px 8px' }}
              value={edit[p.uuid] ?? p.bandwidth} onChange={(e) => setEdit({ ...edit, [p.uuid]: e.target.value })} /> : p.bandwidth} {p.bandwidthMetric}/s</td>
            <td>{p.mask === 'dst-ip' ? 'mỗi khách (tải xuống)' : p.mask === 'src-ip' ? 'mỗi khách (tải lên)' : 'cả mạng dùng chung'}</td>
            <td>{p.scheduler || 'FIFO'}</td>
            <td>{mgr && edit[p.uuid] !== undefined && String(edit[p.uuid]) !== String(p.bandwidth) && <button className="btn sm" onClick={() => save(p)}>Lưu</button>}</td></tr>
        ))}
      </tbody></table>
    </>
  );
}

// ---------- F8: thống kê ----------
const COLORS = ['#00629b', '#e33f4f', '#00b4e0', '#7a5195', '#ef8a17', '#1b7f3b'];
function Stats() {
  const [d, setD] = useState(null); const [m, setM] = useState(null);
  const load = useCallback(() => api('stats').then(setD).catch((x) => setM({ err: 1, text: x.message })), []);
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);
  const series = d?.series || [];
  const ips = [...new Set(series.flatMap((r) => Object.keys(r).filter((k) => k !== 't')))];
  const W = 900, H = 240, pad = 40;
  const maxV = Math.max(1e5, ...series.flatMap((r) => ips.map((ip) => r[ip]?.down || 0)));
  const t0 = series[0]?.t || 0, t1 = series[series.length - 1]?.t || 1;
  const x = (t) => pad + ((t - t0) / Math.max(1, t1 - t0)) * (W - pad - 10);
  const y = (v) => H - 24 - (v / maxV) * (H - 40);
  return (
    <>
      <h2 style={{ color: '#002857' }}>Thống kê lưu lượng</h2><Msg m={m} />
      <div className="chart">
        <div style={{ fontWeight: 700, fontSize: 14 }}>Tốc độ tải xuống của từng khách (10 phút gần nhất, lấy mẫu mỗi 5 giây)</div>
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Biểu đồ tốc độ tải xuống">
          {[0, 0.5, 1].map((f) => (<g key={f}><line x1={pad} x2={W - 10} y1={y(maxV * f)} y2={y(maxV * f)} stroke="#e5e5e5" />
            <text x={4} y={y(maxV * f) + 4} fontSize="11" fill="#5b5b5b">{fmtRate(maxV * f)}</text></g>))}
          {ips.map((ip, i) => (
            <polyline key={ip} fill="none" stroke={COLORS[i % COLORS.length]} strokeWidth="2"
              points={series.filter((r) => r[ip]).map((r) => `${x(r.t)},${y(r[ip].down)}`).join(' ')} />
          ))}
        </svg>
        <div className="legend">{ips.map((ip, i) => <span key={ip}><i style={{ background: COLORS[i % COLORS.length] }} />{ip} ({series.at(-1)?.[ip] ? fmtRate(series.at(-1)[ip].down) : '-'})</span>)}
          {!ips.length && <span style={{ color: '#5b5b5b' }}>Chưa đủ dữ liệu, đợi khoảng 10 giây.</span>}</div>
      </div>
      <table style={{ marginTop: 16 }}><thead><tr><th>Loại</th><th>Số</th><th>Mô tả</th><th>Băng thông</th><th>Scheduler</th><th>Flow đang chạy</th></tr></thead><tbody>
        {(d?.pipes || []).filter((p) => p.type === 'pipe').map((p) => (
          <tr key={p.id}><td>pipe</td><td className="mono">{p.id}</td><td>{p.description}</td><td>{p.bw}</td><td>{p.scheduler}</td>
            <td>{p.flows.length ? p.flows.map((f) => `${f.dst || f.src}: ${fmtBytes(f.bytes)}`).join(', ') : '-'}</td></tr>
        ))}
      </tbody></table>
    </>
  );
}

// ---------- F9: nhật ký ----------
const ACT = { 'dang-nhap': 'Đăng nhập', 'tao-voucher': 'Tạo voucher', 'huy-voucher': 'Hủy voucher', 'ngat-khach': 'Ngắt khách', 'doi-goi': 'Đổi gói tốc độ', 'tu-choi-quyen': 'Bị từ chối quyền' };
function Audit() {
  const [d, setD] = useState(null);
  useEffect(() => { api('audit').then(setD).catch(() => {}); }, []);
  return (
    <>
      <h2 style={{ color: '#002857' }}>Nhật ký thao tác</h2>
      <table><thead><tr><th>Thời gian</th><th>Người</th><th>Thao tác</th><th>Chi tiết</th><th>Kết quả</th><th>Thời gian xử lý</th></tr></thead><tbody>
        {(d?.rows || []).map((r) => (
          <tr key={r.id}><td>{new Date(r.ts).toLocaleString('vi-VN')}</td><td>{r.username}</td><td>{ACT[r.action] || r.action}</td>
            <td className="mono" style={{ maxWidth: 380, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.detail || ''}</td>
            <td>{r.ok ? <span className="pill used">Thành công</span> : <span className="pill expired" style={{ color: '#c62828' }}>Lỗi</span>}</td>
            <td>{r.ms != null ? `${r.ms} ms` : ''}</td></tr>
        ))}
      </tbody></table>
    </>
  );
}
