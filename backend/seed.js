// Tạo tài khoản nhân viên mẫu. Chạy: node --env-file=.env seed.js
// Mật khẩu lấy từ biến môi trường, không ghi cứng trong mã.
import { upsertUser } from './db.js';

const staffPw = process.env.SEED_STAFF_PASSWORD, mgrPw = process.env.SEED_MANAGER_PASSWORD;
if (!staffPw || !mgrPw) { console.error('Cần SEED_STAFF_PASSWORD và SEED_MANAGER_PASSWORD trong .env'); process.exit(1); }
upsertUser('thungan', 'Thu ngân', 'staff', staffPw);
upsertUser('quanly', 'Quản lý', 'manager', mgrPw);
console.log('Đã tạo: thungan (Nhân viên), quanly (Quản lý)');
