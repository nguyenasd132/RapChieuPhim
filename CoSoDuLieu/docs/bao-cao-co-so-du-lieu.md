# Báo cáo Cơ sở dữ liệu – Website đặt vé xem phim

Dec 20, 2026 · @An Phạm

## 1. Tổng quan và quy ước

Báo cáo mô tả cấu trúc và quy trình triển khai của XiTrum trên PostgreSQL 16. Mã UC và BR tham chiếu [Báo cáo Use Case](bao-cao-use-case.md). Định nghĩa đầy đủ theo [migration SQL](../db/migrations) và [README](../README.md).

### 1.1 Công nghệ và quy ước đặt tên

| Chủ đề | Quy ước hiện hành |
| --- | --- |
| DBMS | PostgreSQL 16. Tệp lưu ở RustFS theo giao diện S3, CSDL lưu tham chiếu trong tep_tin. |
| Tên bảng và cột | Đối tượng mới dùng tiếng Việt không dấu, snake_case. Các tên vật lý tiếng Anh đã có tiếp tục sử dụng. |
| Khóa | Bảng gốc Việt thường dùng ma_&lt;đối tượng&gt;. Kiểu khóa tùy từng đối tượng, ví dụ ma_rap là smallint, ma_don là bigint. |
| Thời gian | timestamptz cho thời điểm, date/time cho ngày và khung giờ địa phương. Cột thời gian mới dùng hậu tố _at. |
| Tiền | VND nguyên lưu bằng integer hoặc numeric có scale 0 tùy bảng. |
| Trạng thái | Mã UPPER_SNAKE ở bảng gốc. View tiếng Anh có thể dịch mã. |
| Cột thời gian | Dùng COMMENT để xác định cột chuẩn nếu có nhiều cột cùng nghĩa. V005 gỡ created_at và updated_at khỏi audit_logs, payment_webhooks, lich_su_diem và ghe_theo_suat. |
| JSON và mảng | JSONB cho cấu hình và payload. SMALLINT[] lưu ngày ISO trong tuần. |

### 1.2 Nhóm bảng

| Nhóm | Bảng gốc đại diện |
| --- | --- |
| Tài khoản và phân quyền | vai_tro, nguoi_dung, phan_cong_nv, social_accounts, otp_codes, saved_payment_methods, customer_verifications |
| Thành viên và tích điểm | membership_tiers, lich_su_diem |
| Phim, rạp và tệp | phim, phim_dinh_dang, genres, movie_genres, people, movie_people, reviews, rap_chieu_phim, phong_chieu, ghe, seat_types, cities, dinh_dang_chieu, tep_tin |
| Lịch chiếu và giá | suat_chieu, ghe_theo_suat, ticket_types, holidays, price_rules |
| Bắp nước | san_pham_ban_kem, combo_items |
| Đặt vé, quầy và thanh toán | don_dat_ve, ve_dien_tu, chi_tiet_combo, giao_dich_thanh_toan, ca_lam, yeu_cau_huy_ve, payment_webhooks, refunds |
| Khuyến mãi | khuyen_mai, promotion_usages, vouchers, voucher_redemptions |
| Nội dung và hệ thống | news, banners, notifications, notification_preferences, khieu_nai, khieu_nai_tep, cau_hinh_he_thong, audit_logs, ma_loi |

### 1.3 Ánh xạ view tiếng Anh sang bảng gốc

Các view tiếng Anh trong bảng ánh xạ dùng để đọc. Ghi dữ liệu qua hàm nghiệp vụ hoặc bảng gốc theo quyền được cấp. Các bảng vật lý có tên tiếng Anh như ticket_types, price_rules, membership_tiers, customer_verifications, payment_webhooks và refunds giữ nguyên tên. View users không xuất password_hash.

| View tiếng Anh | Bảng gốc chính |
|---|---|
| `roles` | `vai_tro` |
| `users` | `nguoi_dung`, `vai_tro`, `membership_tiers`, `tep_tin` |
| `cinema_staff` | `phan_cong_nv`, `nguoi_dung` |
| `loyalty_transactions` | `lich_su_diem` |
| `movies` | `phim`, `tep_tin`, `reviews` |
| `cinemas` | `rap_chieu_phim` |
| `auditoriums` | `phong_chieu`, `ghe` |
| `seats` | `ghe`, `seat_types` |
| `formats` | `dinh_dang_chieu` |
| `showtimes` | `suat_chieu` |
| `showtime_seats` | `ghe_theo_suat`, `don_dat_ve` |
| `products` | `san_pham_ban_kem`, `tep_tin` |
| `bookings` | `don_dat_ve` |
| `tickets` | `ve_dien_tu` |
| `booking_products` | `chi_tiet_combo` |
| `payments` | `giao_dich_thanh_toan`, `refunds` |
| `promotions` | `khuyen_mai` |
| `feedbacks` | `khieu_nai` |
| `system_settings` | `cau_hinh_he_thong` |

## 2. Quan hệ giữa các bảng

Các quan hệ dưới đây là các liên kết chính của luồng đặt vé. Khóa ngoại thuộc bảng gốc. Views không phải đích của khóa ngoại. DDL đầy đủ nằm trong migration.

| Bảng gốc con | Cột | Bảng gốc cha |
| --- | --- | --- |
| nguoi_dung | ma_vai_tro, membership_tier_id | vai_tro, membership_tiers |
| phan_cong_nv | ma_nguoi_dung, ma_rap | nguoi_dung, rap_chieu_phim |
| phong_chieu | ma_rap | rap_chieu_phim |
| ghe | ma_phong | phong_chieu |
| suat_chieu | ma_phim, ma_phong, ma_dinh_dang | phim, phong_chieu, dinh_dang_chieu |
| ghe_theo_suat | ma_suat, ma_ghe, ma_don_giu | suat_chieu, ghe, don_dat_ve |
| don_dat_ve | ma_nguoi_dung, ma_suat, ma_km | nguoi_dung, suat_chieu, khuyen_mai |
| chi_tiet_combo | ma_don, ma_san_pham | don_dat_ve, san_pham_ban_kem |
| ve_dien_tu | ma_don, ma_suat, ma_ghe, ticket_type_id | don_dat_ve, suat_chieu, ghe, ticket_types |
| giao_dich_thanh_toan | ma_don | don_dat_ve |
| refunds | booking_id, payment_id | don_dat_ve, giao_dich_thanh_toan |
| yeu_cau_huy_ve | ma_don | don_dat_ve |
| lich_su_diem | ma_nguoi_dung, ma_don | nguoi_dung, don_dat_ve |
| customer_verifications | user_id, ticket_type_id, verified_by | nguoi_dung, ticket_types, nguoi_dung |
| price_rules | cinema_id, format_id, seat_type_id, ticket_type_id | rap_chieu_phim, dinh_dang_chieu, seat_types, ticket_types |

Đơn, giao dịch tài chính, vé và khoản hoàn được giữ để đối soát. Yêu cầu ẩn danh tài khoản xem UC55.

## 3. Đặc tả chi tiết các bảng

Các mục dưới đây mô tả trường nghiệp vụ chính. Tên tiếng Anh ở bảng ánh xạ §1.3 chỉ là tên tương thích khi đọc. Kiểu cột, mặc định và ràng buộc đầy đủ đối chiếu với migration.

### 3.1 Tài khoản, thành viên và tích điểm

vai_tro (view roles) lưu ma_vai_tro, ten_vai_tro và quyền trong quyen.

nguoi_dung (view users) lưu tài khoản đăng nhập và hồ sơ người dùng.

| Trường gốc | Ý nghĩa |
| --- | --- |
| ma_nguoi_dung, ma_vai_tro | Định danh, vai trò |
| ho_ten, email, so_dien_thoai, ngay_sinh | Hồ sơ và liên hệ |
| mat_khau_hash | Dùng ở lớp xác thực theo quyền truy cập |
| diem_tich_luy | Số dư ví điểm |
| membership_tier_id | Hạng hiện tại tham chiếu membership_tiers |
| hang_thanh_vien | Cột cũ đã đánh dấu deprecated. Hiển thị hạng từ membership_tiers qua users.membership_tier_name. |

View users không có cột password_hash. Bảng gốc có ràng buộc phải có email hoặc số điện thoại.

social_accounts — đăng nhập Google, Facebook (UC02, P2)

| Cột | Kiểu | Ràng buộc | Mô tả |
| --- | --- | --- | --- |
| user_id | BIGINT | FK nguoi_dung, CASCADE |  |
| provider | VARCHAR(20) |  | GOOGLE, FACEBOOK |
| provider_uid | VARCHAR(100) | UNIQUE (provider, provider_uid) | Mã người dùng phía nhà cung cấp |

otp_codes — mã OTP (UC01, UC04, UC22)

| Cột | Kiểu | Ràng buộc | Mô tả |
| --- | --- | --- | --- |
| target | VARCHAR(150) |  | Email hoặc SĐT nhận mã |
| purpose | VARCHAR(20) |  | REGISTER, RESET_PASSWORD, GUEST_CHECKOUT |
| code_hash | VARCHAR(255) |  | Không lưu OTP dạng rõ |
| attempts | INT | DEFAULT 0 | Số lần nhập sai |
| expires_at | TIMESTAMPTZ |  | Hết hạn |
| used_at | TIMESTAMPTZ | NULL | Đã dùng |

phan_cong_nv (view cinema_staff) gắn tài khoản nhân viên hoặc quản lý với rạp.

| Trường gốc | Ý nghĩa |
| --- | --- |
| ma_nguoi_dung, ma_rap | Cặp phân công tài khoản và rạp |
| ngay_phan_cong | Ngày phân công |

saved_payment_methods — phương thức thanh toán đã lưu (UC07, P2)

| Cột | Kiểu | Ràng buộc | Mô tả |
| --- | --- | --- | --- |
| user_id | BIGINT | FK nguoi_dung, CASCADE |  |
| provider | VARCHAR(20) |  | VNPAY, MOMO, ZALOPAY, STRIPE |
| token | VARCHAR(255) |  | Token do cổng cấp. Tuyệt đối không lưu số thẻ |
| brand, last4 | VARCHAR |  | Chỉ để hiển thị |
| is_default | BOOLEAN | DEFAULT false |  |

customer_verifications lưu hồ sơ xác thực theo khách và loại vé (UC52).

| Cột | Kiểu | Ràng buộc | Mô tả |
| --- | --- | --- | --- |
| user_id | BIGINT | FK nguoi_dung |  |
| ticket_type_id | BIGINT | FK ticket_types | Loại vé đúng với hồ sơ xác thực, ví dụ U23 hoặc STUDENT. |
| doc_type | VARCHAR(20) |  | CCCD, VNEID, BIRTH_CERT, STUDENT_CARD |
| status | VARCHAR(10) |  | PENDING, VERIFIED, REJECTED, EXPIRED |
| verified_by | BIGINT | FK nguoi_dung, NULL | Nhân viên xác thực |
| verified_at, expires_at | TIMESTAMPTZ | NULL | Hết hạn để xác thực lại |

Hồ sơ lưu loại giấy tờ, kết quả và thông tin xác thực. V002 đổi mã tại chỗ, giữ ID và quan hệ vé, giá, hồ sơ đã có. ADULT là mặc định khi mua online. CHILD và SENIOR chỉ bán tại quầy. U23 (FanC) áp dụng từ đủ 12 đến dưới 23 tuổi. Với loại vé online cần xác thực, fn_tao_don yêu cầu customer_verifications đúng loại vé, trạng thái VERIFIED, còn hạn, có verified_at và verified_by. Thiếu hồ sơ hợp lệ trả CAN_XAC_THUC_TRUOC. Khi phát hành, fn_xac_nhan_thanh_toan sao chép verified_at và verified_by từ hồ sơ hợp lệ.

membership_tiers — hạng thành viên (UC29).

Hạng lấy từ nguoi_dung.membership_tier_id, do fn_tinh_hang tính theo chi tiêu thực trả ở các đơn có thời điểm thanh toán trong 12 tháng gần nhất, sau khi trừ khoản hoàn đã hoàn tất. Chọn ngưỡng cao nhất đạt được, tính lại sau thanh toán và sau hoàn tiền thành công. Đổi điểm chỉ thay đổi số dư ví. Điểm cộng mỗi đơn bằng floor(tong_tien × earn_rate / 100 / 1000), dùng hạng trước khi ghi nhận đơn đó.

| Trường hoặc dữ liệu mẫu | Hiện hành |
| --- | --- |
| id, name, sort_order | Khóa, tên và thứ tự hạng |
| min_spending | Ngưỡng chi tiêu ròng trong 12 tháng, NUMERIC(12,0) |
| earn_rate | Tỷ lệ dùng để tính điểm, NUMERIC(5,2) |
| Standard / Silver / Gold / Platinum | Ngưỡng mẫu 0 / 1.000.000 / 3.000.000 / 5.000.000 VND. Tỷ lệ mẫu 5% cho mỗi hạng, chưa xác minh với CGV. |

lich_su_diem là sổ cái điểm. Trigger cập nhật nguoi_dung.diem_tich_luy và chốt số dư sau mỗi bút toán. Trừ vượt số dư trả DIEM_KHONG_DU.

| Trường | Ý nghĩa |
| --- | --- |
| ma_nguoi_dung, ma_don | Khách và đơn liên quan khi có |
| so_diem_thay_doi, ly_do | Số điểm dương hoặc âm và lý do |
| so_du_sau | Số dư đã chốt. View loyalty_transactions xuất balance_after từ giá trị này. |
| ngay_tao | Thời điểm ghi bút toán |

### 3.2 Phim, rạp, phòng chiếu và ghế

phim (view movies, UC08–UC11, UC42). Thông tin chính dùng ma_phim, ten_phim, slug, thoi_luong, phan_loai_tuoi, ngay_khoi_chieu, trang_thai. Ảnh được tham chiếu qua tep_tin.

genres: name VARCHAR(50) UNIQUE. movie_genres: PK kép (movie_id, genre_id).

people: full_name VARCHAR(100), photo_url VARCHAR(500) NULL, bio TEXT NULL. movie_people: PK kép (movie_id, person_id, role), role là ACTOR hoặc DIRECTOR, character_name VARCHAR(100) NULL, sort_order INT. Phục vụ UC09 tìm theo diễn viên, đạo diễn.

reviews (UC28)

| Cột | Kiểu | Ràng buộc | Mô tả |
| --- | --- | --- | --- |
| movie_id | BIGINT | FK phim, CASCADE |  |
| user_id | BIGINT | FK nguoi_dung, SET NULL | UNIQUE (movie_id, user_id) |
| booking_id | BIGINT | FK don_dat_ve, NULL | Chỉ cho đánh giá khi đã xem phim (tuỳ chọn) |
| rating | SMALLINT | CHECK 1..5 |  |
| comment | TEXT | NULL |  |
| status | VARCHAR(10) | DEFAULT VISIBLE | VISIBLE, HIDDEN (kiểm duyệt) |

cities lưu danh mục thành phố. dinh_dang_chieu (view formats) lưu ma_dinh_dang, ky_hieu, ten_dinh_dang.

rap_chieu_phim (view cinemas, UC12, UC43) lưu định danh rạp, ma_code, ten_rap, dia_chi, thanh_pho và hotline.

phong_chieu (view auditoriums, UC36) liên kết rap_chieu_phim bằng ma_rap. Phòng có ten_phong, loai_phong, suc_chua, so_do và cleaning_minutes.

seat_types: code VARCHAR(15) UNIQUE (STANDARD, VIP, COUPLE, DELUXE), name VARCHAR(50), color VARCHAR(7) NULL (mã màu hiển thị trên sơ đồ).

ghe (view seats, UC36) lưu ma_phong, hang_ghe, so_ghe, loai_ghe, dang_hoat_dong và liên kết cặp pair_seat_id. ten_ghe sinh tự động.

### 3.3 Lịch chiếu, loại vé, giá và bắp nước

suat_chieu (view showtimes, UC13, UC37, UC51) lưu mã phim, phòng, định dạng và khung giờ.

| Trường gốc | Ý nghĩa |
| --- | --- |
| ma_phim, ma_phong, ma_dinh_dang | Liên kết phim, phòng và định dạng |
| gio_bat_dau, gio_ket_thuc, gio_don_xong | Bắt đầu, kết thúc phim và kết thúc dọn phòng |
| gia_thuong, gia_vip, gia_sweetbox | Giá dự phòng theo ghế cho vé ADULT |
| trang_thai | NHAP, MO_BAN, CLOSED, DA_HUY |
| cancel_reason, cancelled_at | Lý do và thời điểm hủy |

ghe_theo_suat (view showtime_seats) quản lý từng ghế trong suất và được sinh từ sơ đồ phòng. Ghế không hoạt động mang trạng thái BAO_TRI.

| Trường gốc | Ý nghĩa |
| --- | --- |
| ma_suat, ma_ghe | Cặp suất và ghế, duy nhất |
| trang_thai | TRONG, DANG_GIU, DA_BAN, BAO_TRI |
| ma_don_giu, han_giu_ghe | Đơn giữ và hạn giữ. Nguồn khách hoặc phiên được đọc từ đơn. |
| gia_ban, ticket_type_id, requires_verification | Giá giữ tạm và loại vé trong luồng phát hành. |

Ghế DANG_GIU phải có ma_don_giu và han_giu_ghe. Giá vé phát hành chốt ở ve_dien_tu.gia_ve.

ticket_types (UC56). ADULT là mặc định khi mua online. CHILD và SENIOR chỉ bán tại quầy. U23 (FanC) áp dụng từ đủ 12 đến dưới 23 tuổi. Với loại vé online cần xác thực, fn_tao_don yêu cầu customer_verifications đúng loại vé, trạng thái VERIFIED, còn hạn, có verified_at và verified_by. Thiếu hồ sơ hợp lệ trả CAN_XAC_THUC_TRUOC. Khi phát hành, fn_xac_nhan_thanh_toan sao chép verified_at và verified_by từ hồ sơ hợp lệ.

| Mã | Đối tượng XiTrum | Mua online | Cần xác thực |
| --- | --- | --- | --- |
| ADULT | Người lớn, loại mặc định | Có | Không |
| U23 | Dưới 23 tuổi (FanC), 12–22 tuổi | Có, cần hồ sơ hợp lệ | Có |
| STUDENT | Học sinh, sinh viên | Có, cần hồ sơ hợp lệ | Có |
| CHILD | Trẻ em | Chỉ bán tại quầy | Có |
| SENIOR | Người cao tuổi | Chỉ bán tại quầy | Có |

holidays (mới): holiday_date DATE UNIQUE, name VARCHAR(100). Dùng để xác định ngày lễ trong price_rules.

price_rules (UC38). fn_gia_ve lọc theo rạp, loại ghế, định dạng, loại vé, ngày hiệu lực, ngày lễ, thứ và giờ địa phương. Chọn priority, valid_from và id theo thứ tự giảm dần. Khi thiếu luật, chỉ ADULT dùng giá trong suat_chieu. Loại khác báo THIEU_LUAT_GIA.

| Cột | Kiểu | Ràng buộc | Mô tả |
| --- | --- | --- | --- |
| cinema_id | BIGINT | FK rap_chieu_phim, NULL | NULL = toàn hệ thống |
| seat_type_id | BIGINT | FK seat_types, NULL |  |
| format_id | BIGINT | FK dinh_dang_chieu, NULL |  |
| ticket_type_id | BIGINT | FK ticket_types, NULL |  |
| days_of_week | SMALLINT[] | NULL | 1 = thứ Hai ... 7 = Chủ nhật. Cho phép giá riêng thứ Ba |
| holiday_mode | VARCHAR(8) | DEFAULT ANY | ANY, ONLY (chỉ ngày lễ), EXCLUDE (trừ ngày lễ) |
| time_from, time_to | TIME | NULL | Khung giờ theo showtimes.start_time giờ Việt Nam. Ví dụ trước 17h |
| price | NUMERIC(12,0) | CHECK >= 0 | Giá cuối của một vé |
| valid_from, valid_to | DATE | valid_to NULL | Hiệu lực |
| priority | INT | DEFAULT 0 | Quy tắc cụ thể hơn thì ưu tiên cao hơn |
| is_active | BOOLEAN | DEFAULT true |  |

Giá dưới đây là số mẫu trong db/seeds/sample_price_rules.sql dành cho XiTrum, chưa xác minh với CGV.

| Loại vé | Khung giờ địa phương của suất | Ghế thường (VND) | Ghế VIP 2D (VND) |
|---|---|---:|---:|
| ADULT | Thứ Hai–thứ Sáu, trước 17:00 | 70.000 | 75.500 |
| ADULT | Thứ Hai–thứ Sáu, từ 17:00 | 85.000 | 90.500 |
| ADULT | Thứ Bảy–Chủ nhật | 100.000 | 105.500 |
| U23 (FanC) | Mọi khung giờ | 60.000 | 65.500 |
| STUDENT (HSSV) | Mọi khung giờ | 65.000 | 70.500 |
| CHILD | Mọi khung giờ | 55.000 | 60.500 |
| SENIOR | Mọi khung giờ | 55.000 | 60.500 |

Seed áp dụng phụ thu VIP 5.500đ cho các định dạng 2D, 2D_PD và 2D_LT. Loại vé ưu đãi có luật mẫu chung làm dự phòng khi không khớp luật cụ thể theo định dạng.

san_pham_ban_kem (view products, UC17, UC39) lưu danh mục bắp nước và combo.

combo_items là bảng gốc, lưu thành phần combo theo khóa kép combo_id, item_id và quantity.

### 3.4 Đặt vé và thanh toán

don_dat_ve (view bookings) là đơn đặt vé.

| Trường gốc | Ý nghĩa |
| --- | --- |
| ma_don, so_don, ma_dat_cho | Định danh, số đơn, mã khách dùng tra cứu |
| ma_nguoi_dung, session_id, email_nhan_ve, so_dien_thoai_lien_he | Khách đăng nhập hoặc thông tin khách vãng lai |
| ma_suat, ma_ca, ma_nhan_vien, kenh_ban | Suất và kênh ONLINE hoặc TAI_QUAY |
| tien_ve, tien_combo, so_tien_giam, ma_km | Tiền vé, combo và khuyến mãi |
| voucher_amount, points_used, points_discount, tong_tien | Ưu đãi và số tiền thực trả |
| han_thanh_toan, ngay_thanh_toan | Hạn thanh toán, mặc định 5 phút, và thời điểm thanh toán |
| trang_thai | CHO_THANH_TOAN, DA_THANH_TOAN, HET_HAN, DA_HUY, DA_HOAN_TIEN |

Sau khi đơn rời CHO_THANH_TOAN, trigger khóa sửa suất, tiền vé, tiền combo, tiền giảm, mã khuyến mãi, tổng tiền, giá trị voucher, điểm dùng và tiền giảm từ điểm.

ve_dien_tu (view tickets) lưu mỗi ghế một vé với so_ve, ma_qr, gia_ve, ticket_type_id và trạng thái gốc.

| Trường gốc | Ý nghĩa |
| --- | --- |
| ma_don, ma_suat, ma_ghe | Đơn, suất và ghế |
| ticket_type_id, requires_verification | Loại vé và yêu cầu xác thực |
| so_ve, ma_qr, gia_ve | Số vé, UUID mã hóa trong ảnh QR và giá chốt |
| verified_at, verified_by | Xác thực từ hồ sơ còn hạn lúc phát hành hoặc từ fn_xac_thuc_ve |
| trang_thai | CHUA_SU_DUNG, DA_SOAT, DA_HUY |
| thoi_gian_soat, ma_nguoi_soat | Thời điểm xác nhận vào rạp và tài khoản nhân viên đã soát |

chi_tiet_combo (view booking_products) lưu sản phẩm, số lượng và đơn giá đã chốt theo đơn.

giao_dich_thanh_toan (view payments) lưu giao dịch thu hoặc hoàn và mã đối soát.

| Trường gốc | Ý nghĩa |
| --- | --- |
| ma_don, loai_giao_dich | Đơn, loại THANH_TOAN hoặc HOAN_TIEN |
| ma_tham_chieu, provider, provider_txn_id | Mã tham chiếu và giao dịch phía cổng |
| phuong_thuc, so_tien | Phương thức và số tiền |
| trang_thai | CHO_XU_LY, THANH_CONG, THAT_BAI, HET_HAN, CHO_DOI_SOAT |
| du_lieu_cong, thoi_gian_xac_nhan | Payload và thời điểm xác nhận |

payment_webhooks — ghi callback khi nhận, cập nhật kết quả xử lý trên cùng dòng.

| Cột | Kiểu | Ràng buộc | Mô tả |
| --- | --- | --- | --- |
| provider | VARCHAR(20) |  |  |
| merchant_txn_ref | VARCHAR(50) | NULL, có index | Trích từ payload để truy vết |
| payload | JSONB |  | Nguyên văn callback |
| signature_valid | BOOLEAN |  |  |
| processed | BOOLEAN | DEFAULT false |  |
| process_result | VARCHAR(30) | NULL | CONFIRMED, DUPLICATE, AMOUNT_MISMATCH, LATE_REFUND, IGNORED, FAILED, ERROR. |
| received_at | TIMESTAMPTZ | DEFAULT now() |  |
| error_message | TEXT | NULL | SQLERRM khi xử lý lỗi. |

refunds (UC25, UC47, UC51). booking_id và payment_id tham chiếu don_dat_ve và giao_dich_thanh_toan. Trigger kiểm tra chuyển trạng thái của refunds cho phép REQUESTED → PROCESSING, DONE hoặc FAILED. PROCESSING → DONE hoặc FAILED. FAILED → PROCESSING hoặc DONE. DONE là trạng thái cuối, gọi DONE lặp qua fn_cap_nhat_hoan giữ nguyên kết quả. Chuyển sai báo SAI_TRANG_THAI_HOAN. Xác nhận DONE cần mã tham chiếu hoàn. Worker gọi cổng ngoài transaction SQL.

| Cột | Kiểu | Ràng buộc | Mô tả |
| --- | --- | --- | --- |
| booking_id, payment_id | BIGINT | FK |  |
| amount | NUMERIC(12,0) | CHECK > 0 |  |
| refund_to | VARCHAR(10) |  | SOURCE (về nguồn thanh toán), POINTS |
| reason_code | VARCHAR(20) |  | SHOWTIME_CANCELLED, SYSTEM_ERROR, LATE_CALLBACK, CUSTOMER_REQUEST, COUNTER_INCIDENT |
| reason | VARCHAR(255) | NULL | Diễn giải |
| status | VARCHAR(12) | DEFAULT REQUESTED | REQUESTED, PROCESSING, DONE, FAILED |
| provider_refund_id | VARCHAR(100) | NULL | Mã hoàn tiền phía cổng |
| processed_by | BIGINT | FK nguoi_dung, NULL | NULL nếu tự động |
| processed_at | TIMESTAMPTZ | NULL |  |

### 3.5 Khuyến mãi, nội dung và hệ thống

khuyen_mai (view promotions, UC18 và UC45) lưu ma_code, loại, giá trị, điều kiện, giới hạn dùng và hiệu lực chương trình.

promotion_usages giữ lịch sử sử dụng. Khi đảo ưu đãi, cập nhật reversed_at.

vouchers (mới) — voucher và thẻ quà tặng phát hành sẵn (UC57)

| Cột | Kiểu | Ràng buộc | Mô tả |
| --- | --- | --- | --- |
| code | VARCHAR(30) | UNIQUE | Mã voucher |
| kind | VARCHAR(10) |  | PROMO (dùng một lần), GIFT (có số dư) |
| initial_value | NUMERIC(12,0) | CHECK > 0 |  |
| balance | NUMERIC(12,0) | CHECK >= 0 | Số dư còn lại |
| owner_user_id | BIGINT | FK nguoi_dung, NULL | NULL = ai có mã cũng dùng được |
| expires_at | TIMESTAMPTZ |  |  |
| status | VARCHAR(10) | DEFAULT ACTIVE | ACTIVE, USED_UP, EXPIRED, DISABLED |

voucher_redemptions ghi lúc thanh toán thành công. Khi hoàn, cập nhật reversed_at. Chỉ cộng lại số dư voucher còn hạn. Voucher hết hạn được ghi vào audit_logs.

Nội dung và tương tác

| Bảng | Cột chính | Ghi chú |
| --- | --- | --- |
| news (UC14, UC46) | title, slug UNIQUE, content TEXT, thumbnail_url, type (NEWS, PROMO), status (DRAFT, PUBLISHED, HIDDEN), published_at, author_id FK nguoi_dung |  |
| banners (UC46) | image_url, link_url, position, sort_order, start_at, end_at, is_active |  |
| notifications (UC30) | user_id FK, type (BOOKING, REMINDER, REFUND, SHOWTIME_CANCELLED, PROMO, NEW_MOVIE, SYSTEM), title, body, channel (EMAIL, SMS, PUSH, INAPP), status (PENDING, SENT, FAILED), is_read, sent_at, ref_type, ref_id | Phải có user_id hoặc recipient. Thông báo hủy suất và hoàn tiền cho khách vãng lai ưu tiên email_nhan_ve, sau đó so_dien_thoai_lien_he. |
| notification_preferences (UC58, mới) | PK kép (user_id, type, channel), enabled BOOLEAN, consent_at TIMESTAMPTZ NULL | type là REMINDER, PROMO, NEW_MOVIE. PROMO mặc định enabled = false cho đến khi có consent_at |
| khieu_nai (view feedbacks, UC31) | ma_nguoi_dung, ma_don, tieu_de, noi_dung, trang_thai | View dùng cho truy vấn tương thích. |

cau_hinh_he_thong lưu khoa, gia_tri kiểu JSONB và mo_ta. View system_settings cung cấp các khóa đọc tương thích. Xem §8.3.

audit_logs giữ lịch sử thay đổi. Nguồn thời điểm là ngay_tao. Các trường định danh, tác nhân và dữ liệu trước/sau đối chiếu với migration.

## 4. Danh mục giá trị trạng thái (enum)

Bảng dưới ghi các mã ảnh hưởng trực tiếp đến luồng vé và thanh toán. Xem vòng đời ở §7 Báo cáo Use Case.

| Trường | Mã |
| --- | --- |
| don_dat_ve.trang_thai | CHO_THANH_TOAN, DA_THANH_TOAN, HET_HAN, DA_HUY, DA_HOAN_TIEN |
| ghe_theo_suat.trang_thai | TRONG, DANG_GIU, DA_BAN, BAO_TRI |
| ve_dien_tu.trang_thai | CHUA_SU_DUNG, DA_SOAT, DA_HUY |
| suat_chieu.trang_thai | NHAP, MO_BAN, CLOSED, DA_HUY |
| giao_dich_thanh_toan.trang_thai | CHO_XU_LY, THANH_CONG, THAT_BAI, HET_HAN, CHO_DOI_SOAT |
| ticket_types.code | ADULT, U23, STUDENT, CHILD, SENIOR |
| customer_verifications.status | PENDING, VERIFIED, REJECTED, EXPIRED |
| payment_webhooks.process_result | CONFIRMED, DUPLICATE, AMOUNT_MISMATCH, LATE_REFUND, IGNORED, FAILED, ERROR |
| refunds.status | REQUESTED, PROCESSING, DONE, FAILED |

## 5. Ràng buộc, index và unique

Migration áp dụng ràng buộc và chỉ mục trên bảng gốc. V006 chuẩn hóa tên CHECK, UNIQUE, FK và trigger. Xem [quy ước đặt tên](../db/QUY_UOC_DAT_TEN.md).

### 5.1 Ràng buộc chống dữ liệu sai

- Unique index uq_ve_hieu_luc_ghe_suat bảo vệ cặp suất và ghế có vé còn hiệu lực.
- Ràng buộc loại trừ GiST chặn lịch trùng phòng, tính đến gio_don_xong.
- Ghế DANG_GIU cần đơn giữ và hạn giữ. Trigger khóa trường tiền của đơn đã rời trạng thái chờ.
- Nhật ký webhook ghi lần nhận và cập nhật kết quả xử lý. Điểm dùng trigger kiểm tra số dư.

### 5.2 Chỉ mục và vận hành

| Đối tượng | Mục đích |
| --- | --- |
| ghe_theo_suat | Tra ghế theo suất và tìm lượt giữ quá hạn |
| don_dat_ve | Tra cứu và xử lý đơn chờ hết hạn |
| giao_dich_thanh_toan | Tra mã tham chiếu của lần thanh toán và nhận diện mã giao dịch cổng |
| payment_webhooks | Tra vết callback và kết quả xử lý |
| suat_chieu | Lọc suất theo khoảng ngày |
| phim | Tìm tên tiếng Việt có hoặc không dấu bằng unaccent và pg_trgm |

Partition audit_logs mới là kế hoạch. Xem [ghi chú và kết quả đo V005](hieu-nang.md).

## 6. Quy trình giao dịch quan trọng

Các luồng dưới đây dùng hàm SQL nghiệp vụ. Backend thực hiện liên hệ cổng và gửi thông báo bên ngoài transaction.

### 6.1 Giữ ghế (UC21, BR-01)

fn_tao_don kiểm tra suất mở bán, loại vé và hồ sơ cần xác thực, khóa các dòng ghe_theo_suat được chọn rồi ghi don_dat_ve và lượt giữ. Giữ theo nguyên tắc đủ toàn bộ ghế hoặc trả lỗi.

Mặc định han_thanh_toan và han_giu_ghe cách thời điểm đặt 5 phút. Ghế DANG_GIU quá hạn có thể được ghi đè khi khách mới giữ ghế. Đơn chờ cũ của cùng khách hoặc phiên được hủy khi tạo đơn mới thành công.

### 6.2 Xử lý callback thanh toán (UC19, BR-11)

1. Backend xác minh chữ ký callback rồi gọi fn_callback với mã tham chiếu, provider, mã giao dịch cổng, số tiền và kết quả.
2. fn_callback ghi payment_webhooks ngay khi nhận với processed = false. Phần xử lý chạy trong khối bắt lỗi riêng. Chữ ký hoặc tham chiếu không hợp lệ ghi IGNORED, sai số tiền ghi AMOUNT_MISMATCH, lặp ghi DUPLICATE, thất bại hợp lệ ghi FAILED và thành công ghi CONFIRMED. Lỗi nội bộ hoàn tác phần xử lý, trả ERROR, ghi SQLERRM vào error_message. Kết thúc cập nhật processed = true và process_result. Backend commit cả khi kết quả là ERROR để lưu nhật ký.
3. Callback hợp lệ báo đã thu tiền sau hạn giữ tạo refunds ở REQUESTED với reason_code = LATE_CALLBACK, kể cả ghế còn trống. Đơn còn chờ chuyển HET_HAN và nhả các ghế còn đang giữ cho đơn. Đơn đã hết hạn giữ nguyên HET_HAN. Hệ thống không lấy lại ghế hoặc phát hành vé. Giao dịch ghi CHO_DOI_SOAT, callback trả LATE_REFUND. Khi hoàn DONE, đơn quá hạn vẫn là HET_HAN.
4. Voucher phải còn hiệu lực tới hạn thanh toán. Nếu lúc đã thu tiền, đơn không còn đủ voucher hoặc điểm, giao dịch chuyển CHO_DOI_SOAT, đơn HET_HAN, ghế được nhả và vé không được phát hành. Hệ thống tạo refunds REQUESTED với reason_code = SYSTEM_ERROR. Callback trả LATE_REFUND cho cả nhánh này và nhánh thu tiền sau hạn.
5. Callback thành công trong hạn ghi giao dịch THANH_CONG, đơn DA_THANH_TOAN, ghế DA_BAN, phát hành vé và ghi sử dụng ưu đãi, điểm và thông báo. Worker gửi thông báo sau khi commit.
6. Backend đối soát khi thiếu callback. Worker xử lý khoản hoàn độc lập theo mã khoản hoàn để tránh gửi lại tiền.

### 6.3 Nhả ghế quá hạn và đọc lịch chiếu

Backend lập lịch gọi fn_nha_ghe_het_han() mỗi 30–60 giây trong transaction riêng hoặc dùng pg_cron nếu môi trường đã bật. Hàm dùng FOR UPDATE SKIP LOCKED, tối đa 100 đơn và 500 ghế mỗi lượt. Ghế quá hạn được coi là trống và có thể giữ lại ngay khi đặt đơn. fn_tao_don không chạy dọn theo lô. Lịch chiếu dùng fn_lich_chieu(p_tu, p_den, p_rap) lọc trước theo khoảng ngày bao gồm hai đầu theo giờ Việt Nam và theo rạp tùy chọn, rồi đếm ghế bằng LATERAL. Báo cáo doanh thu dùng hàm này. v_lich_chieu được giữ để tương thích và đã đánh dấu deprecated.

### 6.4 Soát vé (UC32, BR-12)

Ứng dụng khách gọi `GET /api/tv2/qr?ticket=<id>` để nhận SVG chứa UUID `ve_dien_tu.ma_qr`. Máy chủ chỉ cấp ảnh cho chủ đơn khi vé chưa dùng, đơn đã thanh toán và suất còn hiệu lực. Trang nhân viên giải mã ảnh tại trình duyệt và gửi mã đọc được đến API.

| API TypeScript | Xử lý |
| --- | --- |
| `POST /api/tv2/staff/lookup` | Nhận trường `code` là số vé hoặc UUID. Đọc vé trong phạm vi rạp được phân công và trả thông tin phim, phòng, giờ chiếu, ghế, bắp nước của đơn và trạng thái soát. Trạng thái vé giữ nguyên. |
| `POST /api/tv2/staff/check-in` | Nhận cùng trường `code`. Dùng mã nhân viên từ phiên đăng nhập để gọi `fn_soat_ve` trong transaction. Trả `outcome.hop_le`, mã lỗi nghiệp vụ nếu từ chối và thông tin vé nếu nhân viên có quyền xem. |

Hai API yêu cầu vai trò `NHAN_VIEN_BAN_VE` và quyền `ve:kiem_tra`. CSDL xác định phạm vi rạp qua `fn_thuoc_rap`. `fn_soat_ve` kiểm tra mã vé, rạp, trạng thái vé và suất, khung giờ và yêu cầu xác thực. Hàm kiểm tra `p_ma_suat` khi bên gọi cung cấp giá trị. Trang Soát vé hiện dùng suất gắn với vé. Mặc định từ seed, xác nhận được từ 30 phút trước giờ chiếu đến khi suất kết thúc.

Hàm khóa dòng vé bằng `FOR UPDATE`. Thành công ghi `DA_SOAT`, `thoi_gian_soat` và `ma_nguoi_soat` trong cùng transaction. Hai yêu cầu đồng thời trên cùng vé chỉ một yêu cầu thành công. Lần tiếp theo trả `VE_DA_SU_DUNG`. Luồng dùng schema hiện có đến V007.

Với vé ưu đãi cần giấy tờ, nhân viên có quyền `ve:xac_thuc` tại đúng rạp có thể gọi `fn_xac_thuc_ve(p_ma, p_nhan_vien, p_loai_giay_to)` sau khi kiểm tra giấy tờ. Vé phải chưa soát và chưa hủy. Hàm ghi `verified_at`, `verified_by` và `audit_logs`. Gọi lặp giữ nguyên dữ liệu và nhật ký. `fn_soat_ve` trả `CAN_XAC_THUC` nếu vé cần xác thực còn thiếu một trong hai trường.

### 6.5 Hủy suất và hoàn tiền hàng loạt (UC51)

- fn_huy_suat kiểm tra quyền và rạp của quản lý, rồi hủy suất chưa bắt đầu trong một giao dịch SQL. Đơn chờ bị hủy. Đơn đã thu tiền được tạo khoản hoàn SHOWTIME_CANCELLED nếu chưa có khoản hoàn phù hợp, kể cả khi đơn có vé đã soát. Hệ thống xếp thông báo hủy suất.

- fn_tao_yeu_cau_hoan chỉ bỏ chặn vé đã soát với lý do SHOWTIME_CANCELLED. Vé chưa soát chuyển DA_HUY và ghế được nhả. Vé đã soát giữ DA_SOAT, thoi_gian_soat và ma_nguoi_soat để đối chiếu. Suất DA_HUY dừng bán và chặn soát tiếp.

- Khách gửi yêu cầu hủy khi còn ít nhất 24 giờ trước giờ chiếu, đơn đã thanh toán và chưa có vé đã soát. Quản lý đúng rạp duyệt yêu cầu. Mức hoàn mặc định là 100% số tiền đơn thực trả. Khi duyệt, vé bị hủy và ghế được nhả, yêu cầu DA_DUYET và khoản hoàn REQUESTED. Đơn chỉ chuyển DA_HOAN_TIEN và doanh thu chỉ giảm khi khoản hoàn DONE. Khi rạp hủy suất, lý do khoản hoàn là SHOWTIME_CANCELLED. Quá trình xử lý tiền áp dụng cùng máy trạng thái.

- Trigger kiểm tra chuyển trạng thái của refunds cho phép REQUESTED → PROCESSING, DONE hoặc FAILED. PROCESSING → DONE hoặc FAILED. FAILED → PROCESSING hoặc DONE. DONE là trạng thái cuối, gọi DONE lặp qua fn_cap_nhat_hoan giữ nguyên kết quả. Chuyển sai báo SAI_TRANG_THAI_HOAN. Xác nhận DONE cần mã tham chiếu hoàn. Worker gọi cổng ngoài transaction SQL.

- Khi khoản hoàn của đơn đã bán được xác nhận DONE, đơn chuyển DA_HOAN_TIEN, doanh thu giảm và hệ thống đảo ưu đãi. Đơn 0đ đủ điều kiện hủy có thể chuyển DA_HUY trực tiếp vì không có tiền thu cần hoàn. Thông báo khách vãng lai dùng email hoặc số điện thoại của đơn.

- fn_tra_uu_dai bù trừ points_used với diem_cong. Nếu cần thu hồi điểm, hàm khóa dòng nguoi_dung và ghi bút toán HOAN_VE tối đa bằng số dư ví. Phần thiếu được lưu ở audit_logs với action THIEU_DIEM_KHI_HOAN, entity_type don_dat_ve và entity_id là mã đơn. Dữ liệu audit ghi số điểm cần thu hồi, đã thu hồi và còn thiếu. Khoản thiếu không phát sinh nợ điểm. Gọi DONE lặp không ghi thêm bút toán hoặc audit.

## 7. Câu hỏi mở

Cần đối chiếu với nguồn chính thức của CGV về chính sách hủy và hoàn vé, cách tính hạng thành viên (chu kỳ, ngưỡng, tỷ lệ tích điểm), và thời gian giữ ghế của các rạp lớn. Các giá mẫu, chính sách và cấu hình ở đây mô tả XiTrum.

| Điểm cần xác minh | Mặc định hoặc dữ liệu mẫu XiTrum |
| --- | --- |
| Chính sách hủy và hoàn vé của CGV theo kênh | Gửi trước ít nhất 24 giờ, quản lý rạp duyệt, hoàn 100% |
| Cách xếp hạng và tích điểm của CGV | Chi tiêu ròng 12 tháng, ngưỡng và tỷ lệ mẫu theo §3.1 |
| Thời gian giữ ghế của các rạp lớn | Giữ ghế 5 phút |
| Biểu giá, ngưỡng tuổi và điều kiện ưu đãi theo kênh | Xem giá mẫu và loại vé ở §3.3 |

## 8. Thứ tự migrate và dữ liệu mẫu

Cấu trúc dùng các migration PostgreSQL. Dữ liệu demo và test có runner chung.

### 8.1 Thứ tự áp dụng migration

Chạy db/run.sh migrate để dbmate áp dụng V001 đến V007. V001 là baseline. V007 cập nhật hoàn tiền khi thiếu điểm và hủy suất đã có vé soát. Sau đó chạy db/run.sh seed và db/run.sh test trên CSDL dùng để kiểm thử.

### 8.2 Dữ liệu khởi tạo bắt buộc

| Nguồn | Nội dung |
| --- | --- |
| db/seeds/dev_seed.sql | Vai trò, tài khoản, rạp, phim, ghế, suất và dữ liệu demo. Ngày phim, lịch chiếu và khuyến mãi tính tương đối theo lúc nạp. |
| ticket_types | ADULT, U23, STUDENT, CHILD và SENIOR theo §3.3. |
| membership_tiers | Bốn hạng mẫu theo §3.1. |
| db/seeds/sample_price_rules.sql | Luật mẫu theo thời điểm, loại vé và ghế. Xem §3.3. |

### 8.3 Cấu hình mặc định (cau_hinh_he_thong)

Bảng dưới ghi giá trị hiện hành trong seed. system_settings là view tương thích chỉ đọc.

| Khóa gốc | Mặc định | Ý nghĩa |
| --- | --- | --- |
| dat_ve.giu_ghe_phut | 5 | Thời gian giữ ghế |
| dat_ve.so_ghe_toi_da | 8 | Giới hạn ghế mỗi đơn |
| hoan_ve.truoc_gio_chieu_phut | 1440 | Gửi yêu cầu trước ít nhất 24 giờ |
| hoan_ve.ty_le_hoan_phan_tram | 100 | Tỷ lệ hoàn trên số tiền thực trả |
| hoan_ve.can_quan_ly_duyet | true | Cấu hình mặc định duyệt hủy, hàm kiểm quyền quản lý rạp |
| soat_ve.mo_truoc_phut | 30 | Mở soát trước giờ chiếu |
| lich_chieu.don_phong_phut | 15 | Thời gian dọn phòng mặc định |
| points_to_vnd | 1000 | Giá trị quy đổi của một điểm |
| block_single_seat_gap | false | Cờ cấu hình kiểm tra ghế lẻ |
| max_points_percent | 50 | Hạn mức dùng điểm theo tỷ lệ phần trăm |
| sales_close_minutes_before_start | 0 | Mốc ngừng bán so với giờ chiếu, tính bằng phút |
| booking_code_length | 8 | Độ dài mã đặt chỗ |
| login_max_failures | 5 | Số lần đăng nhập sai theo cấu hình |
| login_lock_minutes | 15 | Thời gian khóa tạm theo cấu hình |
| otp_ttl_minutes | 5 | Thời hạn OTP theo cấu hình |
| otp_max_attempts | 5 | Giới hạn số lần nhập OTP sai theo cấu hình |
| otp_max_resends | 3 | Giới hạn số lần yêu cầu gửi lại OTP theo cấu hình |
| reconcile_interval_minutes | 5 | Giá trị cấu hình cho tác vụ đối soát của backend |
| reminder_minutes_before | 120 | Giá trị cấu hình cho thông báo nhắc giờ chiếu |

## 9. Hướng dẫn cho AI khi sinh code

Đối chiếu báo cáo này với migration, README và [Báo cáo Use Case](bao-cao-use-case.md) khi phát triển hoặc kiểm thử.

### 9.1 Quy tắc bắt buộc

- Dùng đúng tên bảng gốc, cột và trạng thái trong migration. View tương thích theo §1.3 chỉ dùng để đọc.

- Tiền dùng kiểu số nguyên hoặc decimal chính xác (NUMERIC(12,0) trong CSDL; BigInt, long hoặc Decimal trong code). Không dùng số thực dấu phẩy động.

- Thời gian lưu UTC. Chuyển sang giờ Việt Nam chỉ ở lớp hiển thị và khi so khớp khung giờ price_rules.

- Mọi chuyển trạng thái đi qua một hàm duy nhất cho từng thực thể, kiểm tra theo bảng chuyển trạng thái ở mục 7 Báo cáo Use Case. Không UPDATE ... SET status rải rác.

- Giữ ghế, xác nhận thanh toán, soát vé, hoàn tiền: làm đúng theo mục 6, trong transaction. Không gọi API bên ngoài (cổng thanh toán, email, SMS) bên trong transaction.

- Giá vé chỉ tính ở server bằng một hàm theo mục 6.1 Báo cáo Use Case. Không tin giá do client gửi lên.

- Lọc quyền qua phan_cong_nv và các hàm kiểm tra quyền, rạp. Chỉ đọc dữ liệu hồ sơ theo quyền hiện hành.

- Không lưu số thẻ, số giấy tờ, mật khẩu hay OTP dạng rõ. Không ghi dữ liệu cá nhân vào log ứng dụng.

- Đọc cấu hình qua system_settings hoặc fn_cau_hinh. Ghi có kiểm soát qua cau_hinh_he_thong.

- Mọi thao tác ghi của Manager, Admin và mọi thay đổi giá, trạng thái đơn, hoàn tiền ghi audit_logs.

- Bảng có deleted_at: truy vấn mặc định lọc deleted_at IS NULL. Dữ liệu tài chính không bao giờ xóa cứng.

- Callback thanh toán và job nền phải idempotent: chạy lại nhiều lần không đổi kết quả.

### 9.2 Khi tài liệu thiếu hoặc mâu thuẫn

- Khi có khác biệt giữa giả định trong tài liệu và code, kiểm tra migration mới nhất và quyết định nghiệp vụ của nhóm.

- Các câu hỏi về thực tế CGV vẫn mở. Dùng cấu hình XiTrum được ghi ở §8.3.

- Xác nhận với nhóm khi thay đổi tên, endpoint hoặc quy tắc chưa chốt.

### 9.3 Danh sách kiểm tra trước khi nộp code

- ☐ Tên bảng gốc, cột và trạng thái khớp migration, đường ghi qua hàm hoặc bảng gốc.

- ☐ Các BR liên quan đều có kiểm tra trong code và có test.

- ☐ Chuyển trạng thái không hợp lệ bị từ chối.

- ☐ Hai yêu cầu cùng giữ một ghế: chỉ một yêu cầu thành công (có test chạy song song).

- ☐ Kiểm thử callback lặp, sai số tiền, đến sau hạn, thiếu ưu đãi, FAILED và ERROR. Kiểm thử đủ chuyển trạng thái refunds.

- ☐ Staff và Manager không đọc được dữ liệu rạp khác.

- ☐ Không có giá trị cấu hình bị hard-code.

### 9.4 Đối chiếu kiểm thử

Để kiểm thử triển khai UC19, chạy test 002 cho callback, ưu đãi, hoàn tiền và thông báo, test 001 cho đặt vé và hủy sát giờ. Đọc §6.2 để tích hợp fn_callback. Không gọi dịch vụ ngoài trong transaction.

Runner cũng chạy test 007 cho ví hết điểm, ví còn một phần, xác nhận DONE lặp và hủy suất có cả vé đã soát lẫn vé chưa soát.

Chạy `npm run build` và `npm run test:tv2` từ `GiaoDien` với PostgreSQL 16 tạm đã migrate và nạp seed. Bộ tích hợp kiểm tra tra vé mua online, quyền truy cập theo tài khoản và rạp, ngoài giờ soát, hai lần xác nhận đồng thời và việc API QR ngừng cấp ảnh sau khi vé được soát. Kiểm tra trình duyệt bằng ảnh QR đã xác nhận luồng hiển thị vé, ghi nhận sử dụng và chặn lần soát tiếp theo. Camera trực tiếp còn cần kiểm thử trên thiết bị thật.

## Thay đổi so với bản trước

| Vị trí trong báo cáo | Nội dung cập nhật |
| --- | --- |
| §1, §1.1, §1.2, §1.3 | Chuyển đặc tả sang PostgreSQL 16, cập nhật nhóm bảng và thêm ánh xạ toàn bộ view tiếng Anh. |
| §2 và lời dẫn §3 | Dùng quan hệ vật lý cho các thực thể trong phạm vi, phân biệt tên cột view với DDL. |
| §3.1, tài khoản, xác thực, hạng và điểm | Bỏ password_hash khỏi mô tả users, cập nhật bảng gốc, bỏ discount_percent và mô tả số dư điểm đã chốt. |
| §3.2–3.3, phim, rạp, ghế, suất chiếu, vé và giá | Đổi mô tả sang bảng gốc, thêm luồng giá và bộ price_rules mẫu, cập nhật cách lưu tiền theo ghế. |
| §3.4, đơn, vé, giao dịch, webhook và hoàn | Thay cột view bằng trường gốc, ghi mã giao dịch và phạm vi khóa sau thanh toán, cập nhật trạng thái webhook và khoản hoàn. |
| §3.5, khuyến mãi, thông báo, cấu hình và nhật ký | Ghi dấu đảo ưu đãi, kênh nhận của khách vãng lai và tên bảng gốc. |
| §4 và §5, trạng thái, ràng buộc, chỉ mục | Đưa trạng thái gốc, thay DDL minh họa trên view bằng mô tả ràng buộc hiện hành và cập nhật kế hoạch hiệu năng. |
| §6.1, giữ ghế | Thay SQL thao tác trên view bằng fn_tao_don, hạn 5 phút và khóa trên bảng gốc. |
| §6.2, callback thanh toán | Bỏ nhánh lấy lại ghế, bổ sung hai lý do hoàn và cơ chế ghi webhook kể cả khi xử lý thất bại. |
| §6.3, §6.4 và §6.5 | Ghi lịch dọn theo lô, hàm lịch mới, xác thực vé, hủy suất và thời điểm giảm doanh thu. |
| §7, câu hỏi mở | Thay mục lịch sử của bản thiết kế đầu bằng các điểm thực tế chưa xác minh. Lịch sử cập nhật chính thức nằm ở bảng cuối. |
| §8.1, thứ tự triển khai | Thay danh sách tạo bảng theo thiết kế bằng runner và migration thực tế. |
| §8.2 và §8.3, seed và cấu hình | Cập nhật ngày tương đối, giá và ngưỡng mẫu, giữ ghế 5 phút, hủy trước 24 giờ, hoàn 100% và mở soát trước 30 phút. |
| §9.1–9.4, tham chiếu triển khai và kiểm thử | Căn theo migration và test thực tế, sửa hướng dẫn ghi qua hàm và bổ sung các nhánh cần kiểm thử. |
| §3.1–3.5, §6.2, §6.5, §8.1 và §9.4 | Sửa tên khóa ngoại, ghi rõ chuyển mã giữ nguyên ID, phạm vi nhả ghế, trường hợp đơn 0đ và tên đề mục triển khai, kiểm thử. |
| V007 · §6.5 | Mô tả hoàn tiền khi thiếu điểm, lưu vết phần thiếu và giữ lịch sử soát khi quản lý hủy suất. |
| V007 · §8.1 và §9.4 | Thêm V007 vào thứ tự áp dụng migration và ghi phạm vi test hồi quy 007. |
| §3.4, bảng vé điện tử | Làm rõ UUID trong QR và hai trường ghi thời điểm, nhân viên soát. |
| §6.4, Soát vé | Mô tả API cấp ảnh, API tra và xác nhận, phạm vi quyền, khung giờ và khóa dòng chống soát lặp trên schema V007. |
| §9.4, Đối chiếu kiểm thử | Bổ sung kiểm thử API soát vé và kết quả kiểm tra trên trình duyệt bằng ảnh QR. |
