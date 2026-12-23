# Cơ sở dữ liệu – XiTrum Cinemas

**Công nghệ:** PostgreSQL 16 (dữ liệu quan hệ + cột JSONB), kho lưu trữ đối tượng chuẩn S3 **RustFS** (lưu ảnh poster, combo, ảnh khiếu nại, ảnh QR).
CSDL chỉ lưu `bucket` + `object_key` trong bảng `tep_tin`; file thật nằm trên kho S3. Backend dùng bất kỳ SDK S3 nào (AWS SDK, boto3...) với `forcePathStyle = true`.

| File | Nội dung |
|---|---|
| `db/migrations/V001__baseline.sql` | Cấu trúc sau nâng cấp gồm bảng, ràng buộc, hàm, trigger và view |
| `db/migrations/V002__xac_thuc_va_gia_ve.sql` | Chuyển U22 sang U23, quy tắc xác thực vé ưu đãi và tra giá |
| `db/migrations/V003__hang_thanh_vien_theo_chi_tieu.sql` | Hạng theo chi tiêu trong 12 tháng và tích điểm theo `earn_rate` |
| `db/migrations/V004__an_toan_thanh_toan_va_hoan_tien.sql` | Giữ nhật ký webhook khi lỗi, kiểm soát hoàn tiền, lịch sử đảo ưu đãi và liên hệ khách vãng lai |
| `db/migrations/V005__giam_tranh_chap_va_toan_truy_van.sql` | Nhả ghế theo lô, lọc lịch trước khi đếm ghế, chốt số dư điểm và tìm phim không dấu |
| `db/migrations/V006__chuan_hoa_quy_uoc.sql` | Tên ràng buộc và trigger, danh mục lỗi API, view chỉ đọc và bucket XiTrum |
| `db/migrations/V007__hoan_tien_va_huy_suat_da_soat.sql` | Hoàn tiền khi thiếu điểm và hủy suất có vé đã soát |
| `db/migrations/V008__tv3_quay_bap_nuoc.sql` | Trạng thái chuẩn bị/giao combo, tồn kho theo rạp và nhật ký nhập/xuất kho cho TV3 |
| `db/seeds/dev_seed.sql` | Dữ liệu phát triển và lịch chiếu từ hôm nay − 3 ngày đến hôm nay + 6 ngày |
| `db/seeds/sample_price_rules.sql` | Bảng giá 2D mẫu, chạy cùng dev seed hoặc nạp riêng sau V002 |
| `db/tests/001_luong_dat_ve.sql` | Luồng đặt vé, bán vé tại quầy, soát vé, kết ca và duyệt hoàn |
| `db/tests/002_thanh_toan_hoan_tien.sql` | Callback, hoàn tiền, giá vé, khách vãng lai, voucher, điểm và hủy suất |
| `db/tests/003_xac_thuc_va_gia_ve.sql` | Vé U23 tại quầy và online, xác thực khi soát, quyền theo rạp và bảng giá |
| `db/tests/004_hang_thanh_vien.sql` | Đổi điểm, tính hạng, tỷ lệ tích điểm, hoàn tiền và giới hạn số dư |
| `db/tests/005_hieu_nang.sql` | Kiểm tra nhả ghế, lịch chiếu, số dư điểm đã chốt và tìm phim |
| `db/tests/006_quy_uoc_dat_ten.sql` | Kiểm tra tên đối tượng, trường DETAIL, view chỉ đọc và tên bucket |
| `db/tests/007_hoan_tien_va_huy_suat_da_soat.sql` | Kiểm thử hoàn tiền khi ví hết hoặc còn ít điểm, DONE lặp và hủy suất có vé đã soát |
| `db/tests/008_tv3_quay_bap_nuoc.sql` | Kiểm tra cấu trúc trạng thái chuẩn bị, tồn kho và quyền quầy bắp nước TV3 |
| `db/tests/concurrent_booking.sh` | Hai kết nối đồng thời tranh cùng một ghế trên CSDL tạm |
| `db/tests/perf_seed.sql` | Dữ liệu tổng hợp cho phép đo riêng |
| `db/run.sh` | Các lệnh reset, migrate, seed và test |

## 1. Chạy

Chạy từ thư mục `CoSoDuLieu` với PostgreSQL 16 và Docker Compose.

```sh
docker compose up -d --wait postgres
docker compose run --rm db migrate
docker compose run --rm db seed
docker compose run --rm db test
```

Để chạy cả RustFS, dùng `docker compose up -d`. Các biến cấu hình ở `.env.example`. Xem cổng PostgreSQL bằng `docker compose port postgres 5432`. Với cấu hình cục bộ hiện tại, PostgreSQL lắng nghe ở `127.0.0.1:55432`. Chuỗi `DATABASE_URL` trong Docker dùng hostname `postgres`. Khi chạy ngoài Docker, đặt `DATABASE_URL` trỏ vào cổng đã công bố và dùng `sh db/run.sh migrate`, `sh db/run.sh seed`, `sh db/run.sh test`. Máy cần dbmate và psql nếu chạy trực tiếp.

- `reset` xóa và tạo lại CSDL trong `DATABASE_URL`. Chỉ chạy cho CSDL phát triển có thể tạo lại. Sau đó chạy migrate rồi seed.
- `migrate` áp dụng phiên bản còn thiếu. Dbmate ghi phiên bản trong `schema_migrations`. Đặt tên phần tiếp theo là `V002__mo_ta.sql`, `V003__mo_ta.sql` với khối `-- migrate:up` và `-- migrate:down`. Script đổi tiền tố trong thư mục tạm để dbmate đọc phiên bản.
- `seed` chạy một lần trên CSDL vừa migrate. Lịch chiếu, ngày khởi chiếu và hạn khuyến mãi mẫu dựa trên thời điểm nạp.
- `test` chạy bảy file SQL có rollback và bài kiểm tra đồng thời. Bài đồng thời cần quyền `CREATEDB` để tạo CSDL riêng và tự dọn sau khi chạy. Kỳ vọng sai, kể cả từ một phiên psql trong bài đồng thời, khiến lệnh thoát với mã khác 0. Sequence có thể tăng dù giao dịch rollback.

Để chạy với ngày giả lập, dùng cùng `TEST_AS_OF` khi nạp seed và chạy test trên một CSDL phát triển trống đã migrate. Ví dụ dưới đây dùng mốc 15/01/2032, giờ Việt Nam.

```sh
docker compose run --rm -e 'TEST_AS_OF=2032-01-15T10:00:00+07:00' db seed
docker compose run --rm -e 'TEST_AS_OF=2032-01-15T10:00:00+07:00' db test
```

Mốc giả lập có hiệu lực trong phiên seed và test qua `now()`, `statement_timestamp()` và `clock_timestamp()` gọi theo `search_path`. View và giá trị mặc định đã gắn với hàm của `pg_catalog` lúc migrate vẫn dùng đồng hồ PostgreSQL. Đồng hồ máy không thay đổi.

Kho RustFS phục vụ API ở cổng 9000 và giao diện quản trị ở cổng 9001. Script khởi tạo bucket dùng `amazon/aws-cli` và nạp ảnh mẫu từ giao diện.

### CSDL đã có dữ liệu

V001 dành cho CSDL trống. Với CSDL đang dùng schema cũ sau nâng cấp, sao lưu và đối chiếu `pg_dump -s` với bản V001 trước khi đăng ký phiên bản `001` trong `schema_migrations` và xóa dòng mốc cũ. Với bản 24 bảng, cần áp dụng nâng cấp cũ trước bước đối chiếu hoặc dùng CSDL phát triển mới. Không dùng reset trên CSDL cần giữ dữ liệu.

Chỉ sau khi xác nhận schema hiện có trùng V001, chạy đoạn SQL sau trên CSDL đó để chuyển sang theo dõi bằng dbmate.

```sql
BEGIN;
CREATE TABLE IF NOT EXISTS public.schema_migrations (version varchar PRIMARY KEY);
INSERT INTO public.schema_migrations(version) VALUES ('001') ON CONFLICT DO NOTHING;
DELETE FROM public.cau_hinh_he_thong WHERE khoa = 'schema_20261221';
COMMIT;
```

## 2. Tài khoản mẫu (mật khẩu chung `XiTrum@12345`, lưu bcrypt)

| Vai trò | Email | Ghi chú |
|---|---|---|
| Quản lý rạp | quanly.q1@xitrum.vn | Dương Trung Nguyên, phụ trách Quận 1 |
| Quản lý rạp | quanly.q7@xitrum.vn | Phạm Minh Thư, phụ trách Quận 7 và Thảo Điền |
| Nhân viên bán vé | thuha.nv@xitrum.vn | Lê Thu Hà, Q1 Quầy 02, **đang có ca mở** với 3 đơn tại quầy |
| Nhân viên bán vé | quocviet.nv@xitrum.vn | Q1 Quầy 01, ca hôm qua lệch −20.000đ có ghi chú |
| Nhân viên bán vé | ngocanh.nv@xitrum.vn | Q7 |
| Khách hàng | khach.demo@example.com | Trung Nguyên có vé sắp chiếu, vé đã xem, vé đã hoàn tiền và đơn hết giờ giữ ghế kèm khiếu nại CS-40918 |
| Khách hàng | lanphuong@example.com, minhkhoi@example.com, … | Lan Phương có yêu cầu hủy vé chờ duyệt, Minh Khôi có yêu cầu đổi suất chờ duyệt |

Tài khoản quản trị `admin@xitrum.invalid` được tạo ở trạng thái khóa, chưa cấp mật khẩu. Quản trị viên cần đặt mật khẩu riêng, kích hoạt và thực hiện đổi mật khẩu lần đầu qua backend. Mật khẩu mẫu chỉ áp dụng cho tài khoản trong dev_seed.sql.

Mã khuyến mãi: `XITRUM20` (−20% tối đa 50k/vé, từ 2 vé, chỉ Q1), `IMAXVIP30` (−30k mỗi ghế VIP IMAX), `XITRUM40` (−40k khi kèm combo), `HSSV30` (−30k/đơn, chỉ tại quầy), `THU3VUIVE` (đang tạm dừng).

## 3. Đối chiếu báo cáo 20/12/2026

Tại mốc báo cáo 20/12/2026, sau V007 có **50 bảng vật lý** gồm 24 bảng cũ và 26 bảng mới. Migration V008 bổ sung thêm 2 bảng vận hành quầy bắp nước (`tv3_ton_kho`, `tv3_lich_su_kho`), nâng tổng số bảng vật lý lên 52. Có đủ 45 tên quan hệ của báo cáo qua 26 bảng mới và 19 view tiếng Anh. Các view phục vụ đọc dữ liệu. Khi ghi, dùng hàm nghiệp vụ và bảng gốc. Mã ứng dụng cũ vẫn dùng được khóa `ma_*`, mã trạng thái tiếng Việt, số tiền nguyên VND và QR dạng UUID. Các khóa số cũ vẫn có cả smallint, integer và bigint. Các cột tiền mới dùng numeric. V001 chứa duy nhất định nghĩa đang hiệu lực của từng hàm, trigger và view.

| View báo cáo | Nguồn chính theo thứ tự |
|---|---|
| roles, users, cinema_staff, loyalty_transactions | vai_tro, nguoi_dung, phan_cong_nv, lich_su_diem |
| movies, cinemas, auditoriums, seats, formats | phim, rap_chieu_phim, phong_chieu, ghe, dinh_dang_chieu |
| showtimes, showtime_seats, products | suat_chieu, ghe_theo_suat, san_pham_ban_kem |
| bookings, tickets, booking_products, payments | don_dat_ve, ve_dien_tu, chi_tiet_combo, giao_dich_thanh_toan |
| promotions, feedbacks, system_settings | khuyen_mai, khieu_nai, cau_hinh_he_thong |

Các bảng mới theo nhóm gồm

- Tài khoản và thành viên gồm `social_accounts`, `otp_codes`, `saved_payment_methods`, `customer_verifications`, `membership_tiers`.
- Phim, rạp và giá gồm `genres`, `movie_genres`, `people`, `movie_people`, `reviews`, `cities`, `seat_types`, `ticket_types`, `holidays`, `price_rules`, `combo_items`.
- Giao dịch và ưu đãi gồm `payment_webhooks`, `refunds`, `promotion_usages`, `vouchers`, `voucher_redemptions`.
- Nội dung và vận hành gồm `news`, `banners`, `notifications`, `notification_preferences`, `audit_logs`.

Dev seed chuyển danh sách diễn viên, đạo diễn, thể loại và thành phố hiện có sang danh mục mới. Với phim cũ, tên người trùng nhau được gom chung, cần rà soát người đồng tên. Thành phần combo cũ là mô tả JSONB, cần ánh xạ sang mã sản phẩm khi có danh mục món lẻ tương ứng. `ca_lam`, `tep_tin`, `khieu_nai_tep`, `phim_dinh_dang` và `yeu_cau_huy_ve` tiếp tục phục vụ vận hành.

## 4. Quy tắc nghiệp vụ được CSDL tự bảo vệ

| Quy tắc | Nơi bảo vệ |
|---|---|
| Giữ ghế 5 phút, hai người không giữ cùng ghế, tự nhả khi hết hạn | `fn_tao_don` khóa dòng ghế (`FOR UPDATE`), `fn_nha_ghe_het_han`, view `v_so_do_ghe_suat` coi ghế quá hạn là trống |
| RBTV1 mỗi ghế–suất một đơn, một vé hiệu lực | `UNIQUE(ma_suat, ma_ghe)` + index duy nhất `uq_ve_hieu_luc_ghe_suat` |
| RBTV2 không trùng lịch phòng (+15 phút dọn phòng) | `EXCLUDE USING gist` trên `suat_chieu`, giờ kết thúc tự tính theo thời lượng phim |
| RBTV3 không sửa/xóa suất đã có vé, không bán ghế bảo trì | trigger `t_suat_chieu_truoc_ghi`, `t_suat_chieu_truoc_xoa`, `t_ghe_cap_nhat` |
| RBTV4 tổng tiền = vé + combo − giảm, chỉ thanh toán khi còn hạn | CHECK trên `don_dat_ve` + trigger `t_don_dat_ve` |
| RBTV5 mỗi giao dịch xác nhận một lần, đúng số tiền | `ma_tham_chieu` UNIQUE, index `uq_gd_thanh_cong_moi_don`, trigger `trg_giao_dich` |
| RBTV6 điều kiện khuyến mãi | `fn_tinh_giam_gia` (hiệu lực, lượt, số vé, loại ghế, định dạng, rạp, ngày, kênh, cần combo) |
| RBTV7 vé QR một lần, đúng suất, đúng rạp; tích điểm | `fn_soat_ve`, trigger `t_ve_dien_tu`, `t_lich_su_diem` |
| Khách yêu cầu hoàn vé | `fn_gui_yeu_cau_huy` → `fn_duyet_yeu_cau_huy` → `fn_cap_nhat_hoan` |
| Kết ca: đối soát theo phương thức, lệch phải ghi chú, chốt rồi không sửa | `fn_chot_ca`, trigger `trg_ca_lam`, CHECK ghi chú chênh lệch |
| Doanh thu = online + quầy − tiền hoàn | view `v_doanh_thu_don`, hàm `fn_bao_cao_doanh_thu` |
| Phân quyền theo vai trò, nhân viên chỉ thao tác rạp được phân công | `vai_tro.quyen` + `fn_co_quyen`, `phan_cong_nv` + `fn_thuoc_rap` |

### Cấu hình và cách đặt vé

Giữ mặc định dự án 5 phút, tối đa 8 ghế, mở soát trước 30 phút, dọn phòng 15 phút, yêu cầu hủy trước 24 giờ và quản lý duyệt hoàn 100%. Web và mobile đang ghi 2 giờ. Mục 8.3 của báo cáo ghi giá trị đề xuất. Đọc cấu hình qua `system_settings`, cập nhật ở `cau_hinh_he_thong`.

`fn_tinh_hang` tính hạng theo chi tiêu thực trả trong 12 tháng tính từ thời điểm thanh toán. Ngưỡng Standard/Silver/Gold/Platinum trong seed lần lượt là 0/1/3/5 triệu đồng, với `earn_rate` mẫu 5% cho mỗi hạng. Các giá trị này dành cho XiTrum, chưa xác minh theo biểu giá thực tế. Điểm mỗi đơn bằng phần nguyên của `tong_tien * earn_rate / 100 / 1000`, dùng hạng trước khi tính đơn đó. Đổi điểm chỉ thay đổi số dư ví.

Hạng được tính lại khi thanh toán và hoàn tiền thành công. Nếu đọc hồ sơ sau thời gian dài không có giao dịch, backend có thể gọi `fn_tinh_hang` trước khi đọc `users.membership_tier_name` để cập nhật theo cửa sổ 12 tháng.

- `fn_tao_don` nhận `p_loai_ve` theo thứ tự ghế, mặc định ADULT. CHILD và SENIOR chỉ bán tại quầy. U23 (FanC) có khoảng tuổi từ 12 đến 22. Với vé online cần xác thực, hồ sơ VERIFIED phải đúng loại vé, có người và thời điểm xác thực, đồng thời còn hạn. Khách vãng lai dùng `p_session_id`, `p_guest_phone` và có thể thêm `p_guest_email`. Khi tạo đơn mới thành công, đơn chờ cũ của cùng khách hoặc phiên bị hủy.
- `fn_gia_ve` tra quy tắc theo rạp, loại ghế, định dạng, loại vé, ngày, giờ Việt Nam và ngày lễ. Ưu tiên cao hơn trước, sau đó ngày hiệu lực và ID mới hơn. Chỉ ADULT dùng giá suất khi thiếu quy tắc. Loại vé khác cần luật giá riêng hoặc nhận lỗi `THIEU_LUAT_GIA`. `ghe_theo_suat.gia_ban` lưu giá tạm khi giữ ghế, vé lưu giá khi phát hành.
- `p_voucher` nhận mã, `p_points` nhận điểm cần dùng. Đơn chờ giữ hạn mức voucher. Khi thanh toán thành công, SQL ghi nhận sử dụng ưu đãi, trừ số dư và tạo thông báo chờ gửi. Vé ưu đãi cần `verified_at` và `verified_by` trước khi soát.
- Quản lý đúng rạp gọi `fn_huy_suat(ma_suat, ma_quan_ly, ly_do)` để hủy suất chưa bắt đầu. Hàm hủy đơn chờ, tạo khoản hoàn `SHOWTIME_CANCELLED` cho đơn đã thu tiền cần hoàn và xếp thông báo. Vé chưa soát chuyển `DA_HUY`. Vé đã soát giữ `DA_SOAT`, thời điểm và nhân viên soát. Suất `DA_HUY` dừng bán và chặn soát tiếp. Khách gửi yêu cầu hủy riêng vẫn bị từ chối nếu đơn đã có vé soát.

Khi phát hành vé ưu đãi, SQL sao chép người xác thực và thời gian từ hồ sơ còn hạn. Nhân viên tại đúng rạp có thể dùng `fn_xac_thuc_ve(ma_ve_hoac_qr, ma_nhan_vien, loai_giay_to)` sau khi kiểm tra giấy tờ. Gọi lại cho vé còn hiệu lực đã xác thực giữ nguyên dữ liệu và nhật ký.

Sau khi nâng cấp CSDL có dữ liệu, có thể nạp bảng giá mẫu riêng bằng lệnh sau. Giá mẫu dành cho XiTrum, chưa xác minh theo biểu giá thực tế. Seed mô phỏng rạp tiêu chuẩn bằng các định dạng 2D và áp phụ thu VIP 5.500đ ở các định dạng đó.

```sh
docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U cgv -d cgv < db/seeds/sample_price_rules.sql
```

### Thanh toán và hoàn tiền TV2

1. Gọi `fn_xac_nhan_thanh_toan` với `CHO_XU_LY` và mã tham chiếu riêng cho mỗi lần thử. Backend xác minh chữ ký, rồi gọi `fn_callback(p_ref,p_provider,p_txn,p_amount,p_success,p_valid,p_payload)`. Ví dụ MoMo dùng `MOMO`. Giao dịch giả lập và tại quầy vẫn gọi được hàm cũ trực tiếp.
2. `payment_webhooks` ghi lúc nhận và cập nhật kết quả sau khi xử lý. Chữ ký sai trả IGNORED, sai tiền trả AMOUNT_MISMATCH, lặp trả DUPLICATE, thất bại hợp lệ trả FAILED và thanh toán thành công trả CONFIRMED. Lỗi nội bộ trả ERROR và lưu thông báo SQL trong `error_message`. Backend cần commit giao dịch chứa lời gọi để lưu nhật ký, kể cả khi kết quả là ERROR.
3. **Đơn hết hạn giữ HET_HAN kể cả khi ghế còn trống.** Callback đã thu tiền sau hạn tạo khoản hoàn LATE_CALLBACK. Nếu voucher hoặc điểm không còn đủ lúc xác nhận, đơn cũng hết hạn và nhả ghế, giao dịch chuyển CHO_DOI_SOAT, khoản hoàn có lý do SYSTEM_ERROR. Cả hai nhánh trả LATE_REFUND theo giao diện hiện tại của callback. Voucher cần còn hiệu lực tới hạn thanh toán của đơn. Với giao dịch cũ CHO_DOI_SOAT, đối chiếu cổng trước khi gửi hoàn để tránh hoàn lại khoản đã xử lý thủ công.
4. Khi duyệt hủy, vé bị hủy và ghế được nhả. Yêu cầu chuyển DA_DUYET. Khoản hoàn bắt đầu ở REQUESTED. Worker dùng ID khoản hoàn làm khóa chống gửi trùng phía cổng. REQUESTED cho phép PROCESSING, DONE hoặc FAILED. PROCESSING cho phép DONE hoặc FAILED. FAILED cho phép PROCESSING hoặc DONE. DONE là trạng thái cuối. Chỉ DONE mới ghi nhận hoàn và giảm doanh thu đơn đã bán. Khi hoàn ưu đãi, các dòng sử dụng được đánh dấu `reversed_at`. Voucher hết hạn được ghi audit.
5. Khi xác nhận `DONE` cho đơn đã bán, `fn_tra_uu_dai` bù trừ điểm đã dùng với điểm đã cộng. Phần cần thu hồi chỉ trừ tối đa số dư ví dưới khóa dòng. Nếu thiếu, hệ thống vẫn ghi nhận hoàn tiền và giảm doanh thu, đồng thời ghi `THIEU_DIEM_KHI_HOAN` vào `audit_logs` theo mã đơn. Phần thiếu không thành nợ điểm. Gọi `DONE` lặp không thu thêm điểm hoặc ghi trùng audit.
6. Tra cứu `v_trang_thai_hoan` theo booking_id để xem cả đơn hết hạn chưa có vé. `v_ve_cua_toi` thêm refund_status. API thiết lập `SET LOCAL xitrum.actor_id` trong transaction để ghi người thao tác khi thay đổi trạng thái đơn, thanh toán, hoàn và bảng giá.

Thông báo hủy suất và hoàn tiền của khách vãng lai dùng email khi có, rồi đến số điện thoại. Sau nâng cấp, thông báo cũ có đơn liên quan được bổ sung địa chỉ từ đơn. Thông báo cũ thiếu cả tài khoản lẫn liên hệ vẫn được lưu trong lịch sử. Ràng buộc địa chỉ áp dụng ngay cho dòng mới và dòng cập nhật. Worker gửi email/SMS đọc `notifications.recipient`.

## 5. Hàm và view mỗi thành viên dùng

| Thành viên | Gọi |
|---|---|
| TV1 đặt vé | `fn_lich_chieu(p_tu,p_den,p_rap)`, `fn_tim_phim(p_tu_khoa)`, `v_so_do_ghe_suat`, `fn_tao_don(kenh, ma_suat, ds_ma_ghe[], ma_nguoi_dung, combo_jsonb, ma_code)`, `fn_huy_don_chua_thanh_toan` |
| TV2 thanh toán, vé | `fn_xac_nhan_thanh_toan(ma_don, ma_tham_chieu, phuong_thuc, 'CHO_XU_LY'/'THANH_CONG'/'THAT_BAI', ...)` trả JSON có `ket_qua` = 4 trạng thái (thêm `HET_GIO_GIU_GHE`), `v_ve_cua_toi`, `fn_gui_yeu_cau_huy`, bảng `khieu_nai` |
| TV3 quầy | `INSERT ca_lam` (mở ca), `fn_tao_don('TAI_QUAY', ..., ma_ca => ...)`, `fn_xac_nhan_thanh_toan(..., 'TIEN_MAT', ..., p_tien_khach_dua)`, `fn_soat_ve(ma_qr_hoac_so_ve, ma_nhan_vien, ma_suat)`, `v_doi_soat_ca`, `fn_chot_ca(ma_ca, bang_ke_jsonb, ghi_chu)` |
| TV4 quản lý | CRUD `phim`, `phong_chieu`, `ghe`, `suat_chieu` (bắt SQLSTATE `23P01` = trùng lịch phòng), `khuyen_mai`, `fn_bao_cao_doanh_thu(tu, den, ma_rap, ma_phim, ma_dinh_dang)`, `fn_duyet_yeu_cau_huy`, `khieu_nai` |

**Lỗi nghiệp vụ** dùng SQLSTATE `P0001`. API đọc mã ở trường DETAIL và tra `ma_loi.http_status`. MESSAGE giữ dạng `MA_LOI: thông báo` cho trình đọc cũ. Xem [quy ước đặt tên và ánh xạ view](db/QUY_UOC_DAT_TEN.md).

**Trạng thái** lưu mã in hoa không dấu (`CHO_THANH_TOAN`, `DA_THANH_TOAN`, `HET_HAN`, `DA_HUY`, `DA_HOAN_TIEN`; vé `CHUA_SU_DUNG`, `DA_SOAT`, `DA_HUY`; ghế `TRONG`, `DANG_GIU`, `DA_BAN`, `BAO_TRI`). Giao diện tự ánh xạ sang nhãn tiếng Việt.

## 6. Kho S3 (RustFS)

- `xitrum-media` (ai cũng đọc được): `phim/…`, `combo/…`, `rap/…`
- `xitrum-private` (riêng tư, chỉ mở qua presigned URL 15 phút): `khieu-nai/{ma_khieu_nai}/…`, `avatar/{ma_nguoi_dung}/…`, `ve-qr/{so_ve}.png`

**Nâng cấp kho có object từ trước V006.** Tạo bucket đích bằng `docker compose run --rm s3-init`. Tạm dừng ghi tệp, dùng AWS CLI với cấu hình RustFS để sao chép từ `cgv-media` sang `xitrum-media` và từ `cgv-private` sang `xitrum-private`. Dùng `aws --endpoint-url http://localhost:9000 s3 sync s3://BUCKET_CU s3://BUCKET_MOI` cho từng cặp. Đối chiếu object trước khi chạy V006. Migration chỉ đổi tên bucket lưu trong PostgreSQL. Giữ bucket nguồn để đối soát sau chuyển đổi.
- Tải file lên: API đẩy lên kho S3 bằng SDK S3 (endpoint `http://localhost:9000`, `forcePathStyle: true`), rồi `INSERT INTO tep_tin(bucket, object_key, content_type, kich_thuoc, loai_tep, ...)` và gắn `ma_tep` vào bảng nghiệp vụ.
- Presigned URL phải ký bằng đúng địa chỉ trình duyệt sẽ mở (`http://localhost:9000`). Ký bằng địa chỉ nội bộ Docker (`http://rustfs:9000`) sẽ bị từ chối 403.
- Cấu hình (endpoint, tên bucket, thời hạn presign) lưu ở `cau_hinh_he_thong` khóa `kho_s3`.

## 7. Phần cần backend và vận hành

- Xác thực người dùng và phiên khách, OTP, OAuth, ký QR, kiểm tra tuổi và giấy tờ, kiểm soát quyền theo rạp, lọc xóa mềm và ghi nhật ký thao tác quản trị ngoài các trigger hiện có.
- Cổng thanh toán thật cần tích hợp xác thực callback, đối soát, hàng đợi hoàn tiền và gửi Email/SMS. Chức năng TV2 trong mục 9 dùng cổng mô phỏng phía máy chủ với PostgreSQL.
- Lập lịch nhả ghế như mục 8, kiểm tra ghế lẻ nếu bật cấu hình và hoàn tất đổi suất sau khi duyệt. Luồng TV2 hiện hỗ trợ gửi và duyệt yêu cầu đổi suất. Cập nhật danh mục phim liên kết khi sửa thông tin phim.

## 8. Tác vụ nhả ghế và các truy vấn V005

Backend gọi `SELECT public.fn_nha_ghe_het_han();` mỗi 30–60 giây trong một transaction riêng và commit ngay. Mỗi lần xử lý tối đa 100 đơn và 500 ghế quá hạn. Khóa đang bận được bỏ qua và xử lý ở lượt sau. Nếu môi trường đã bật pg_cron, có thể dùng lệnh sau thay cho lịch của backend.

```sql
-- SELECT cron.schedule('xitrum-nha-ghe', '* * * * *', 'SELECT public.fn_nha_ghe_het_han()');
```

`fn_lich_chieu(p_tu,p_den,p_rap)` lấy cả hai ngày đầu và cuối theo giờ Việt Nam rồi đếm ghế từng suất. `v_lich_chieu` đã deprecated. `fn_tim_phim` tìm theo chuỗi trong tên phim, hỗ trợ tiếng Việt có dấu và không dấu. V005 cần extension `unaccent` và `pg_trgm` của PostgreSQL.

`loyalty_transactions.balance_after` đọc số dư đã chốt lúc ghi bút toán. Thông tin giờ của bút toán và webhook lần lượt là `ngay_tao` và `received_at`. Thời điểm phát sinh audit được giữ trong `audit_logs.ngay_tao`. Hai cột tương thích `created_at` và `updated_at` trong view `showtime_seats` trả NULL.

[Quy trình đo và kế hoạch partition audit](docs/hieu-nang.md).

## 9. Chạy TV2 trên web và mobile

Sau khi migrate và nạp seed trên CSDL phát triển, mở PowerShell trong thư mục GiaoDien. Đặt DATABASE_URL theo cấu hình PostgreSQL cục bộ và cổng đã công bố. Ví dụ dưới đây dùng tài khoản và cổng mẫu.

~~~powershell
npm ci
npm run build
$env:DATABASE_URL = 'postgresql://cgv:cgv_dev_2026@127.0.0.1:55432/cgv'
$env:TV2_DEMO_GATEWAY = '1'
npm start
~~~

- Mở trang [Vé của tôi trên web](http://127.0.0.1:3000/web/ve-cua-toi.html) hoặc [Vé của tôi trên mobile](http://127.0.0.1:3000/mobile/ve-cua-toi.html) và đăng nhập bằng tài khoản khách mẫu. Trang Thanh toán cho phép chọn suất, giữ ghế người lớn bằng CSDL và chọn kết quả cổng mô phỏng. Số tiền do PostgreSQL tính.
- Mở [hàng đợi quản lý rạp](http://127.0.0.1:3000/admin/khieu-nai.html), đăng xuất tài khoản khách rồi đăng nhập bằng tài khoản quản lý cùng rạp. Duyệt hủy tạo khoản hoàn. Nút mô phỏng xác nhận đã hoàn gọi hàm cập nhật khoản hoàn. Quản lý cũng có thể duyệt yêu cầu đổi suất hoặc trả lời khiếu nại.
- Web và mobile đọc hạn gửi yêu cầu và tỷ lệ hoàn từ cùng cấu hình CSDL. Với seed hiện tại, khách gửi trước giờ chiếu ít nhất 24 giờ, quản lý rạp duyệt và mức hoàn là 100% số tiền thực trả.
- TV2 dùng phiên đăng nhập hiện hành của máy chủ TypeScript. Chế độ mô phỏng cần bật rõ bằng TV2_DEMO_GATEWAY. Tác vụ gửi thông báo, dịch vụ thanh toán thật và bước phát hành vé mới sau duyệt đổi suất nằm ngoài luồng này.

Để kiểm thử tích hợp, chạy npm run build và npm run test:tv2 trong GiaoDien. Test yêu cầu DATABASE_URL trỏ vào CSDL tạm tên bắt đầu bằng xitrum_tv2_test_ đã migrate và nạp seed. Test ghi giao dịch kiểm thử vào CSDL này.

## 10. Chạy backend TV3 – nhân viên bán vé

TV3 được tích hợp vào máy chủ TypeScript hiện có trong `GiaoDien/server/tv3.ts`; không cần chạy thêm một máy chủ riêng. Áp dụng migration V008 trước khi dùng quầy bắp nước. Chạy theo lệnh ở §9 (`npm ci`, `npm run build`, cấu hình `DATABASE_URL`, `npm start`). Các trang nhân viên dùng chung phiên đăng nhập của máy chủ:

- `/staff/ban-ve-pos.html`: mở ca trước khi bán; chọn suất, ghế, loại vé, combo, mã khuyến mãi, thông tin khách và phương thức thanh toán. Giao dịch gọi `fn_tao_don('TAI_QUAY',...)`, sau đó xác nhận thanh toán bằng `fn_xac_nhan_thanh_toan`. Tiền mặt kiểm tra số tiền khách đưa và tính tiền thừa. QR ngân hàng và thẻ POS trong bản này là thao tác ghi nhận thanh toán đã được nhân viên xác nhận tại quầy, chưa phải tích hợp cổng thanh toán thật.
- `/staff/ca-truc.html`: mở ca theo rạp được phân công, mã quầy, ca làm và tiền đầu ca; chỉ một ca đang mở trên mỗi nhân viên. Khi chốt, nhập bảng kê mệnh giá; `fn_chot_ca` hủy đơn quầy chưa thanh toán, tổng hợp doanh số theo phương thức, tính chênh lệch và yêu cầu ghi chú nếu lệch.
- `/staff/soat-ve.html`: soát QR hoặc số vé qua `fn_soat_ve`; tra cứu vé trong phạm vi rạp được phân công; in lại QR qua endpoint có kiểm tra quyền; xác thực vé ưu đãi bằng `fn_xac_thuc_ve` sau khi đối chiếu giấy tờ.
- `/staff/bap-nuoc.html`: hàng đợi combo/bắp nước lấy từ đơn đã thanh toán; nhân viên chuyển từng dòng món qua `Đang chuẩn bị` → `Chờ khách nhận` → `Đã giao`. Khi giao, backend khóa tồn kho, trừ sản phẩm thành phần theo `combo_items` (hoặc trừ sản phẩm trực tiếp nếu không có cấu hình thành phần), ghi nhật ký xuất kho và cập nhật `claimed_at/claimed_by` trong cùng transaction. Nhập kho theo rạp được phân công qua `tv3_ton_kho`, lịch sử lưu ở `tv3_lich_su_kho`. Tồn kho chưa có số dư được xem là 0; cần ghi nhận nhập kho trước khi giao món.

Backend kiểm tra vai trò `NHAN_VIEN_BAN_VE`, quyền trong `vai_tro.quyen`, phân công trong `phan_cong_nv`, quyền sở hữu ca, rạp của suất chiếu và trạng thái giao dịch. V008 bổ sung quyền `bap_nuoc:xem`, `bap_nuoc:chuan_bi`, `bap_nuoc:giao`, `bap_nuoc:nhap_kho` cho vai trò nhân viên bán vé. Các thao tác ghi chạy trong transaction và thiết lập `xitrum.actor_id` để trigger/audit lưu người thao tác. Các API TV3 nằm dưới `/api/tv3`; đăng nhập vẫn dùng `POST /api/tv2/login` và cookie phiên HttpOnly hiện có.

## Thay đổi so với bản trước

| Vị trí | Nội dung cập nhật |
|---|---|
| Danh mục file và §1 | Thêm migration V007 và test hồi quy 007, cập nhật tổng số file SQL runner chạy. |
| §4, Cấu hình và cách đặt vé | Mô tả quyền hủy suất chưa bắt đầu và cách giữ lịch sử vé đã soát. |
| §4, Thanh toán và hoàn tiền TV2 | Ghi quy tắc thu hồi điểm theo số dư, nhật ký phần thiếu và hành vi khi gọi DONE lặp. |
| §7 và §9 | Thêm cách chạy máy chủ TypeScript, cổng mô phỏng, luồng khách và quản lý rạp, chính sách dùng chung và lệnh kiểm thử tích hợp TV2. |
