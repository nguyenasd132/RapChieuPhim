# Cơ sở dữ liệu – Hệ thống quản lý rạp chiếu phim CGV

**Công nghệ:** PostgreSQL 16 (dữ liệu quan hệ + cột JSONB), kho lưu trữ đối tượng chuẩn S3 **RustFS** (lưu ảnh poster, combo, ảnh khiếu nại, ảnh QR).
CSDL chỉ lưu `bucket` + `object_key` trong bảng `tep_tin`; file thật nằm trên kho S3. Backend dùng bất kỳ SDK S3 nào (AWS SDK, boto3...) với `forcePathStyle = true`.

| File | Nội dung |
|---|---|
| `01_schema.sql` | 24 bảng, khóa, CHECK/UNIQUE, ràng buộc EXCLUDE chặn trùng lịch phòng |
| `02_nghiep_vu.sql` | Trigger bảo vệ RBTV1–RBTV7, 14 hàm nghiệp vụ, 5 view cho giao diện và báo cáo |
| `03_du_lieu_mau.sql` | Dữ liệu mẫu: 3 rạp, 8 phòng, 760 ghế, 6 phim, 220 suất, 655 đơn, 1.269 vé, 3 ca, 3 khiếu nại |
| `kiem-thu/04_kiem_thu.sql` | 32 kiểm thử cho 3 luồng chính và các quy tắc (chạy trong giao dịch rồi ROLLBACK) |
| `docker-compose.yml`, `kho-s3/khoi_tao_kho_s3.sh` | Dựng Postgres + RustFS, tự tạo bucket và đẩy ảnh mẫu |

## 1. Chạy

**Cách 1 – Docker (khuyên dùng, cả nhóm dùng chung một cách):**
```bash
cd CoSoDuLieu
docker compose up -d                 # lần đầu tự chạy 01 → 02 → 03
docker compose down -v && docker compose up -d   # xóa và nạp lại dữ liệu mẫu
docker exec cgv-postgres psql -U cgv -d cgv -f /kiem-thu/04_kiem_thu.sql   # kiểm thử
```
- Postgres: `postgresql://cgv:cgv_dev_2026@localhost:5432/cgv`
- Kho S3 (RustFS), S3 API: `http://localhost:9000`, khóa `cgvadmin` / `cgv_s3_2026`
- Giao diện quản trị RustFS: `http://localhost:9001/rustfs/console/` (đăng nhập bằng khóa trên; chụp hình cho báo cáo ở đây)
- Ảnh công khai: `http://localhost:9000/cgv-media/phim/poster-hanh-tinh-cat.png`
- Đổi cổng/mật khẩu: chép `.env.example` thành `.env`.

Các image đều do chính dự án phát hành trên Docker Hub: `postgres:16`, `rustfs/rustfs`, và `amazon/aws-cli` (chỉ chạy 1 lần để tạo bucket rồi thoát). Trong báo cáo ghi "kho lưu trữ đối tượng chuẩn S3 (RustFS)".

**Cách 2 – Postgres cài sẵn trên máy (pgAdmin hoặc psql):**
```bash
createdb cgv
psql -d cgv -f 01_schema.sql -f 02_nghiep_vu.sql -f 03_du_lieu_mau.sql
```
Cần extension `btree_gist` và `pgcrypto` (có sẵn trong bản cài PostgreSQL chuẩn).

Lịch chiếu được sinh từ **hôm nay − 3 ngày đến hôm nay + 6 ngày** tính theo lúc nạp, nên nạp lại hôm nào cũng có suất sắp chiếu để demo.

## 2. Tài khoản mẫu (mật khẩu chung `Cgv@12345`, lưu bcrypt)

| Vai trò | Email | Ghi chú |
|---|---|---|
| Quản lý rạp | quanly.q1@xitrum.vn | Dương Trung Nguyên, phụ trách Quận 1 |
| Quản lý rạp | quanly.q7@xitrum.vn | Phạm Minh Thư, phụ trách Quận 7 và Thảo Điền |
| Nhân viên bán vé | thuha.nv@xitrum.vn | Lê Thu Hà, Q1 Quầy 02, **đang có ca mở** với 3 đơn tại quầy |
| Nhân viên bán vé | quocviet.nv@xitrum.vn | Q1 Quầy 01, ca hôm qua lệch −20.000đ có ghi chú |
| Nhân viên bán vé | ngocanh.nv@xitrum.vn | Q7 |
| Khách hàng | khach.demo@example.com | Trung Nguyên, hạng VIP: 2 vé sắp chiếu, 2 vé đã xem, 1 vé đã hoàn tiền, 1 đơn hết giờ giữ ghế kèm khiếu nại CS-40918 |
| Khách hàng | lanphuong@example.com, minhkhoi@example.com, … | Lan Phương có yêu cầu hủy vé chờ duyệt, Minh Khôi có yêu cầu đổi suất chờ duyệt |

Mã khuyến mãi: `XITRUM20` (−20% tối đa 50k/vé, từ 2 vé, chỉ Q1), `IMAXVIP30` (−30k mỗi ghế VIP IMAX), `XITRUM40` (−40k khi kèm combo), `HSSV30` (−30k/đơn, chỉ tại quầy), `THU3VUIVE` (đang tạm dừng).

## 3. Đối chiếu với sơ đồ lớp và Bảng 3.2 trong báo cáo

Tên bảng/cột đổi sang `snake_case` cho PostgreSQL (`SuatChieu.maSuat` → `suat_chieu.ma_suat`). 18 bảng của Bảng 3.2 giữ nguyên ý nghĩa:

| Báo cáo | Bảng | | Báo cáo | Bảng |
|---|---|---|---|---|
| VaiTro | `vai_tro` (+ `quyen` JSONB) | | KhuyenMai | `khuyen_mai` (+ `dieu_kien_them` JSONB) |
| NguoiDung (ThanhVien, NhanVienRap, QuanLyRap) | `nguoi_dung` | | SanPhamBanKem | `san_pham_ban_kem` (+ `thanh_phan` JSONB) |
| LichSuDiem | `lich_su_diem` | | DonDatVe | `don_dat_ve` |
| PhanCongNV | `phan_cong_nv` | | ChiTietCombo | `chi_tiet_combo` |
| RapChieuPhim | `rap_chieu_phim` | | GiaoDichThanhToan | `giao_dich_thanh_toan` (+ `du_lieu_cong` JSONB) |
| PhongChieu | `phong_chieu` (+ `so_do` JSONB) | | VeDienTu | `ve_dien_tu` (`ma_qr` là UUID duy nhất) |
| Ghe | `ghe` | | YeuCauHuyVe | `yeu_cau_huy_ve` |
| Phim | `phim` (+ `dien_vien` JSONB) | | DinhDangChieu | `dinh_dang_chieu` |
| SuatChieu | `suat_chieu` | | GheTheoSuat | `ghe_theo_suat` |

**Bổ sung 6 bảng** theo kế hoạch backend: `ca_lam` (mở ca, kết ca, đối soát, bảng kê tiền JSONB), `khieu_nai`, `khieu_nai_tep`, `phim_dinh_dang`, `tep_tin` (đối tượng trên kho S3), `cau_hinh_he_thong` (JSONB). Nếu muốn báo cáo khớp 100% thì thêm 6 bảng này vào Bảng 3.2 và ERD Hình 3.1.

Vai trò theo tác nhân đã chốt: `KHACH_HANG`, `NHAN_VIEN_BAN_VE`, `QUAN_LY_RAP`. Cổng thanh toán là hệ thống ngoài, ghi nhận qua `giao_dich_thanh_toan`. Không có nhân viên soát vé: nhân viên bán vé kiểm tra mã vé.

## 4. Quy tắc nghiệp vụ được CSDL tự bảo vệ

| Quy tắc | Nơi bảo vệ |
|---|---|
| Giữ ghế 5 phút, hai người không giữ cùng ghế, tự nhả khi hết hạn | `fn_tao_don` khóa dòng ghế (`FOR UPDATE`), `fn_nha_ghe_het_han`, view `v_so_do_ghe_suat` coi ghế quá hạn là trống |
| RBTV1 mỗi ghế–suất một đơn, một vé hiệu lực | `UNIQUE(ma_suat, ma_ghe)` + index duy nhất `ux_ve_hieu_luc_ghe_suat` |
| RBTV2 không trùng lịch phòng (+15 phút dọn phòng) | `EXCLUDE USING gist` trên `suat_chieu`, giờ kết thúc tự tính theo thời lượng phim |
| RBTV3 không sửa/xóa suất đã có vé, không bán ghế bảo trì | trigger `t_suat_chieu_truoc_ghi`, `t_suat_chieu_truoc_xoa`, `t_ghe_cap_nhat` |
| RBTV4 tổng tiền = vé + combo − giảm, chỉ thanh toán khi còn hạn | CHECK trên `don_dat_ve` + trigger `t_don_dat_ve` |
| RBTV5 mỗi giao dịch xác nhận một lần, đúng số tiền | `ma_tham_chieu` UNIQUE, index `ux_gd_thanh_cong_moi_don`, trigger `t_giao_dich` |
| RBTV6 điều kiện khuyến mãi | `fn_tinh_giam_gia` (hiệu lực, lượt, số vé, loại ghế, định dạng, rạp, ngày, kênh, cần combo) |
| RBTV7 vé QR một lần, đúng suất, đúng rạp; tích điểm | `fn_soat_ve`, trigger `t_ve_dien_tu`, `t_lich_su_diem` |
| Hoàn vé chỉ sau khi quản lý duyệt | `fn_gui_yeu_cau_huy` → `fn_duyet_yeu_cau_huy` |
| Kết ca: đối soát theo phương thức, lệch phải ghi chú, chốt rồi không sửa | `fn_chot_ca`, trigger `t_ca_lam`, CHECK ghi chú chênh lệch |
| Doanh thu = online + quầy − tiền hoàn | view `v_doanh_thu_don`, hàm `fn_bao_cao_doanh_thu` |
| Phân quyền theo vai trò, nhân viên chỉ thao tác rạp được phân công | `vai_tro.quyen` + `fn_co_quyen`, `phan_cong_nv` + `fn_thuoc_rap` |

**Cần nhóm chốt:** chính sách hoàn vé đang để **24 giờ trước giờ chiếu, hoàn 100%** (`cau_hinh_he_thong` khóa `hoan_ve`). Trang `web/ve-cua-toi.html` lại ghi "trước 2 tiếng", mobile ghi 15 phút. Chọn mức nào thì sửa một dòng:
```sql
UPDATE cau_hinh_he_thong SET gia_tri = jsonb_set(gia_tri, '{truoc_gio_chieu_phut}', '120') WHERE khoa = 'hoan_ve';
```

## 5. Hàm và view mỗi thành viên dùng

| Thành viên | Gọi |
|---|---|
| TV1 đặt vé | `v_lich_chieu`, `v_so_do_ghe_suat`, `fn_tao_don(kenh, ma_suat, ds_ma_ghe[], ma_nguoi_dung, combo_jsonb, ma_code)`, `fn_huy_don_chua_thanh_toan`, `fn_nha_ghe_het_han` (gọi mỗi phút hoặc đầu mỗi API) |
| TV2 thanh toán, vé | `fn_xac_nhan_thanh_toan(ma_don, ma_tham_chieu, phuong_thuc, 'CHO_XU_LY'/'THANH_CONG'/'THAT_BAI', ...)` trả JSON có `ket_qua` = 4 trạng thái (thêm `HET_GIO_GIU_GHE`), `v_ve_cua_toi`, `fn_gui_yeu_cau_huy`, bảng `khieu_nai` |
| TV3 quầy | `INSERT ca_lam` (mở ca), `fn_tao_don('TAI_QUAY', ..., ma_ca => ...)`, `fn_xac_nhan_thanh_toan(..., 'TIEN_MAT', ..., p_tien_khach_dua)`, `fn_soat_ve(ma_qr_hoac_so_ve, ma_nhan_vien, ma_suat)`, `v_doi_soat_ca`, `fn_chot_ca(ma_ca, bang_ke_jsonb, ghi_chu)` |
| TV4 quản lý | CRUD `phim`, `phong_chieu`, `ghe`, `suat_chieu` (bắt SQLSTATE `23P01` = trùng lịch phòng), `khuyen_mai`, `fn_bao_cao_doanh_thu(tu, den, ma_rap, ma_phim, ma_dinh_dang)`, `fn_duyet_yeu_cau_huy`, `khieu_nai` |

**Lỗi nghiệp vụ** có dạng `MA_LOI: thông báo` (SQLSTATE `P0001`), ví dụ `GHE_DA_CO_NGUOI_GIU: ...`. API tách phần trước dấu `:` làm `code` trong JSON trả về. Các mã: `GHE_DA_CO_NGUOI_GIU`, `GHE_BAO_TRI`, `SUAT_KHONG_MO_BAN`, `HET_GIO_GIU_GHE`, `KM_*`, `SUAT_DA_CO_VE`, `CA_DA_CHOT`, `CAN_GHI_CHU_CHENH_LECH`, `QUA_HAN_HUY`, `KHONG_CO_QUYEN`, `SAI_RAP`, …

**Trạng thái** lưu mã in hoa không dấu (`CHO_THANH_TOAN`, `DA_THANH_TOAN`, `HET_HAN`, `DA_HUY`, `DA_HOAN_TIEN`; vé `CHUA_SU_DUNG`, `DA_SOAT`, `DA_HUY`; ghế `TRONG`, `DANG_GIU`, `DA_BAN`, `BAO_TRI`). Giao diện tự ánh xạ sang nhãn tiếng Việt.

## 6. Kho S3 (RustFS)

- `cgv-media` (ai cũng đọc được): `phim/…`, `combo/…`, `rap/…`
- `cgv-private` (riêng tư, chỉ mở qua presigned URL 15 phút): `khieu-nai/{ma_khieu_nai}/…`, `avatar/{ma_nguoi_dung}/…`, `ve-qr/{so_ve}.png`
- Tải file lên: API đẩy lên kho S3 bằng SDK S3 (endpoint `http://localhost:9000`, `forcePathStyle: true`), rồi `INSERT INTO tep_tin(bucket, object_key, content_type, kich_thuoc, loai_tep, ...)` và gắn `ma_tep` vào bảng nghiệp vụ.
- Presigned URL phải ký bằng đúng địa chỉ trình duyệt sẽ mở (`http://localhost:9000`). Ký bằng địa chỉ nội bộ Docker (`http://rustfs:9000`) sẽ bị từ chối 403.
- Cấu hình (endpoint, tên bucket, thời hạn presign) lưu ở `cau_hinh_he_thong` khóa `kho_s3`.

## 7. Chưa làm ở CSDL (để API xử lý)

- Quy tắc không để trống một ghế lẻ khi chọn ghế.
- Đổi suất: CSDL ghi `DA_DUYET`; API tạo đơn mới ở suất mới và hủy vé cũ.
- Gọi `fn_nha_ghe_het_han()` định kỳ (setInterval ở backend hoặc pg_cron).
