// Gọi backend. Trình duyệt chỉ nói chuyện với backend, không bao giờ gọi thẳng OPNsense.
export async function api(path, body) {
  const r = await fetch('/api/' + path, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || `Lỗi ${r.status}`), { status: r.status });
  return d;
}

export const fmtTime = (s) => (s ? new Date(s * 1000).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '-');
export const fmtDur = (sec) => {
  if (sec == null) return '-';
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  return h ? `${h} giờ${m ? ` ${m} phút` : ''}` : `${m} phút`;
};
export const fmtBytes = (b) => (b > 1e9 ? (b / 1e9).toFixed(2) + ' GB' : b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : (b / 1e3).toFixed(0) + ' KB');
export const fmtRate = (bps) => (bps > 1e6 ? (bps / 1e6).toFixed(2) + ' Mbit/s' : (bps / 1e3).toFixed(0) + ' kbit/s');
