# Wi-Fi Portal: web app quản lý Wi-Fi khách

Ứng dụng cho thu ngân và quản lý quán gọi REST API của OPNsense 26.7: tạo và in voucher kèm QR, xem và ngắt khách, đổi gói tốc độ, xem biểu đồ, xem nhật ký.

## Cấu trúc

| Đường dẫn | Nội dung |
|---|---|
| `backend/server.js` | Express: đăng nhập (cookie ký HMAC), phân quyền, API F2–F9, đo thời gian xử lý |
| `backend/opnsense.js` | Gọi OPNsense bằng HTTP Basic (key/secret), hàm `kick` (disconnect + xóa pf state) |
| `backend/db.js` | SQLite có sẵn trong Node (`node:sqlite`): tài khoản, nhật ký, lô voucher để in lại |
| `backend/seed.js` | Tạo tài khoản `thungan` (Nhân viên) và `quanly` (Quản lý) |
| `frontend/src/App.jsx` | Giao diện React: Tổng quan, Voucher, Khách online, Gói tốc độ, Thống kê, Nhật ký |

## Chạy

Cần Node.js 22 trở lên. Máy chạy app phải tới được OPNsense (LAN 192.168.1.1).

```
cd backend && npm install
cp .env.example .env          # điền key/secret của user API, mật khẩu tài khoản mẫu
npm run seed
cd ../frontend && npm install && npx vite build
cd ../backend && npm start    # mở http://127.0.0.1:3000
```

Bản đang chạy trong lab: máy Windows, thư mục `D:\VMs\opnsense-lab\webapp`, Node.js 26.13.1 bản zip ở `D:\tools\node`, chỉ nghe ở `192.168.1.10:3000` (`HOST` trong `.env`), tự bật khi đăng nhập Windows bằng scheduled task `wifi-portal-webapp`. Từ Mac: `ssh -N -L 3000:192.168.1.10:3000 dell@<IP Tailscale>` rồi mở `http://127.0.0.1:3000`. Kiểm thử F1–F9: `PW=<mật khẩu> ./test-w1.sh`.

Khi phát triển trên Mac, app tới OPNsense qua đường hầm SSH: `OPNSENSE_URL=https://localhost:8443 npm start` (đường hầm `-L 8443:192.168.1.1:443` qua máy Windows).

## User API trên OPNsense

User `webapp-api`, mật khẩu ngẫu nhiên (không đăng nhập GUI), chỉ có 4 quyền: `Services: Captive Portal`, `Firewall: Shaper`, `Diagnostics: Show States`, `Diagnostics: Shaper status`. Đã kiểm tra: key gọi được các API cần dùng, bị 403 ở `core/firmware`, `firewall/filter`, `auth/user`. Key và secret chỉ nằm trong `backend/.env` (không đưa vào git, không gửi xuống trình duyệt).

## Hai điểm phát hiện khi làm

1. Chỉ gọi `captiveportal/session/disconnect` thì kết nối đang chạy của khách có lúc vẫn sống. Gói trả lời từ Internet tạo state mới ở chiều ra GUESTNET. `kick()` xóa thêm mọi pf state có IP khách (trừ kết nối từ LAN), 2 lượt.
2. `bytes_in`/`bytes_out` trong session list tăng khoảng 2,2 lần số byte thực. Biểu đồ dùng byte của pf state phía WAN thay thế.
