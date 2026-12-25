# XiTrum Cinemas — Hệ thống Quản lý & Đặt vé Rạp Chiếu Phim

Hệ thống web vận hành rạp chiếu phim đầy đủ 3 phân hệ (**Khách hàng**, **Nhân viên quầy/soát vé/bắp nước/ca trực**, **Quản trị rạp**) kết nối trực tiếp **PostgreSQL 16** và **Node.js + TypeScript + Tailwind CSS**.

## Cấu trúc thư mục chính

- `Backend/` — Máy chủ HTTP API (`tv2.ts`), routes, services, repositories kết nối PostgreSQL (`pg`).
- `GiaoDien/` — Giao diện Khách hàng (`web/`, `mobile/`), Nhân viên (`staff/`), Quản trị (`admin/`), cùng mã nguồn TypeScript (`assets/`).
- `CoSoDuLieu/` — Migrations SQL (`V001`–`V011`) và dữ liệu mẫu (`db/seeds/dev_seed.sql`).
- `verify/` — Bộ kiểm thử thuộc tính vét cạn (`ops-check.mjs`, `check.mjs`), kiểm thử API & CSDL trực tiếp (`api-db-check.mjs`) và sổ kiểm chứng (`ledger.tsv`).

## Cài đặt & Khởi chạy nhanh

### 1. Khởi tạo PostgreSQL 16 (Docker)
Chạy PostgreSQL tại `127.0.0.1:55432`, database `cgv`, user `cgv` / password `cgv_dev_2026`, áp dụng các migration trong `CoSoDuLieu/db/migrations/` và seed từ `CoSoDuLieu/db/seeds/dev_seed.sql`.

### 2. Biên dịch CSS & TypeScript
```powershell
npm --prefix GiaoDien run build
```

### 3. Khởi động máy chủ
```powershell
$env:DATABASE_URL="postgresql://cgv:cgv_dev_2026@127.0.0.1:55432/cgv"
$env:TV2_DEMO_GATEWAY="1"
$env:PORT="3000"
npm --prefix GiaoDien start
```

### 4. Đường dẫn truy cập
- **Trang chủ khách hàng:** `http://127.0.0.1:3000/web/trang-chu.html`
- **Nhân viên (POS / Soát vé / Bắp nước / Ca trực):** `http://127.0.0.1:3000/staff/ban-ve-pos.html`
- **Quản trị rạp (Admin):** `http://127.0.0.1:3000/admin/dashboard.html`

## Tài khoản demo (mật khẩu chung: `XiTrum@12345`)

| Vai trò | Email |
|---|---|
| Quản lý rạp (Quận 1) | `quanly.q1@xitrum.vn` |
| Quản lý ca / Trưởng ca (Quận 1) | `truongca.q1@xitrum.vn` |
| Nhân viên bán vé (Quận 1) | `thuha.nv@xitrum.vn` |
| Nhân viên quầy bắp nước (Quận 1) | `giahuy.fb@xitrum.vn` |
| Khách hàng | `khach.demo@example.com` |

## Kiểm thử tự động

```powershell
node verify/ops-check.mjs
node verify/check.mjs
node verify/api-db-check.mjs
```

## Giới hạn môi trường demo
- Cổng thanh toán MoMo/ZaloPay/VNPay và hoàn tiền chạy ở chế độ mô phỏng cục bộ (`TV2_DEMO_GATEWAY=1`).
- Quét QR bằng camera yêu cầu thiết bị có webcam; hỗ trợ nhập mã thủ công hoặc tải ảnh QR.
