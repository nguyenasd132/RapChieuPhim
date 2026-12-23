# Báo cáo Use Case – Website đặt vé xem phim

Dec 20, 2026 · @An Phạm

## 1. Tổng quan và phạm vi

Bản đặc tả nghiệp vụ XiTrum đối chiếu với migration PostgreSQL 16 và README của dự án. Mã UC và BR dùng chung với [Báo cáo Cơ sở dữ liệu](bao-cao-co-so-du-lieu.md).

Hệ thống cho khách xem phim, xem lịch chiếu, chọn ghế, thanh toán online và nhận vé điện tử. Phía rạp, hệ thống hỗ trợ bán vé tại quầy, soát vé, quản lý lịch chiếu, giá vé và báo cáo.

### 1.1 Phạm vi theo giai đoạn

| Mức | Ý nghĩa | Nội dung chính |
| --- | --- | --- |
| P0 | Bắt buộc để chạy được bản đầu | Tài khoản, xem phim và lịch chiếu, chọn ghế, giữ ghế, thanh toán, vé QR, soát vé, quản lý phim/rạp/suất/giá, hoàn tiền khi rạp hủy |
| P1 | Làm ngay sau bản đầu | Điểm tích lũy và hạng thành viên, voucher, bắp nước online, đánh giá phim, thông báo, bán vé tại quầy, báo cáo |
| P2 | Tùy chọn | Đăng nhập Google/Facebook, lưu phương thức thanh toán, đổi suất, tặng vé, đa ngôn ngữ, hóa đơn điện tử |

### 1.2 Quy ước

- Mã use case dạng UCnn, quy tắc nghiệp vụ dạng BR-nn. Mã không đổi khi sửa nội dung.

- Cột Nguồn: Giữ là nguyên từ bản thiết kế đầu, Sửa là đã chỉnh theo thực tế rạp ở Việt Nam, Mới là bổ sung.

- Các view tiếng Anh trong bảng ánh xạ dùng để đọc. Ghi dữ liệu qua hàm nghiệp vụ hoặc bảng gốc theo quyền được cấp. Các bảng vật lý có tên tiếng Anh như ticket_types, price_rules, membership_tiers, customer_verifications, payment_webhooks và refunds giữ nguyên tên. Xem bảng ánh xạ ở §10.1. Mã trạng thái tiếng Anh trong view là tên hiển thị tương thích.

- Thời gian lưu UTC, hiển thị theo giờ Việt Nam (UTC+7). Tiền là VND, số nguyên, không có phần lẻ.

### 1.3 Cách AI nên đọc tài liệu này

- Mỗi use case là một đơn vị công việc. Đọc đặc tả ở mục 4 và 5, sau đó đọc các BR được trích dẫn trong đó ở mục 6.

- BR là ràng buộc bắt buộc: code phải kiểm tra, không được bỏ qua.

- Trạng thái và chuyển trạng thái hợp lệ nằm ở mục 7. Không tự thêm trạng thái.

- Mục 10 cho biết use case nào dùng bảng nào và endpoint gợi ý nào.

- §9 phân biệt quyết định đã áp dụng cho XiTrum với câu hỏi về thực tế rạp và các mục còn cần nhóm xác nhận.

## 2. Tác nhân và phân quyền

Hệ thống có 5 vai trò người dùng và 2 hệ thống ngoài. Vai trò của tài khoản lưu ở nguoi_dung.ma_vai_tro. Khách chưa đăng nhập không cần tài khoản.

### 2.1 Tác nhân

| Tác nhân | roles.code | Mô tả |
| --- | --- | --- |
| Khách (Guest) | không có | Người truy cập chưa đăng nhập |
| Thành viên (Customer) | KHACH_HANG | Người dùng đã đăng ký và đăng nhập |
| Nhân viên rạp (Staff) | NHAN_VIEN_BAN_VE | Soát vé, bán vé tại quầy, xử lý sự cố ở rạp được gán |
| Quản lý rạp (Manager) | QUAN_LY_RAP | Quản lý lịch chiếu, giá vé, bắp nước, nhân viên và báo cáo của rạp mình |
| Quản trị viên (Admin) | ADMIN | Quản trị toàn hệ thống |
| Cổng thanh toán | hệ thống ngoài | VNPay, MoMo, ZaloPay, thẻ quốc tế. Gọi lại hệ thống qua callback/IPN |
| Dịch vụ Email/SMS | hệ thống ngoài | Gửi OTP, vé điện tử, thông báo |

### 2.2 Ma trận quyền theo chức năng

“Rạp mình” là rạp được phân công trong phan_cong_nv. Giao diện đọc có thể dùng cinema_staff. Hàm nghiệp vụ kiểm tra vai trò, quyền và phạm vi rạp.

| Chức năng | Khách | Thành viên | Staff | Manager | Admin |
| --- | --- | --- | --- | --- | --- |
| Xem phim, rạp, lịch chiếu, tin tức, khuyến mãi | Có | Có | Có | Có | Có |
| Đăng ký, đăng nhập, quên mật khẩu | Có | — | — | — | — |
| Hồ sơ, đổi mật khẩu, thông báo, quyền riêng tư | — | Có | Có | Có | Có |
| Chọn ghế, đặt vé, thanh toán | — | Có | — | — | — |
| Lịch sử vé, vé QR, điểm tích lũy, đánh giá, phản hồi | — | Có | — | — | — |
| Soát vé, tra cứu vé, xử lý sự cố | — | — | Rạp mình | Rạp mình | Toàn hệ thống |
| Bán vé tại quầy | — | — | Rạp mình | Rạp mình | Toàn hệ thống |
| Phòng chiếu, sơ đồ ghế, suất chiếu | — | — | — | Rạp mình | Toàn hệ thống |
| Giá vé, loại vé, bắp nước | — | — | — | Rạp mình | Toàn hệ thống |
| Báo cáo doanh thu, tỷ lệ lấp đầy | — | — | — | Rạp mình | Toàn hệ thống |
| Quản lý nhân viên rạp | — | — | — | Rạp mình | Toàn hệ thống |
| Quản lý phim, rạp, người dùng | — | — | — | — | Có |
| Khuyến mãi, voucher, banner, tin tức | — | — | — | — | Có |
| Theo dõi khoản hoàn và đối soát (UC47) | — | — | — | — | Có |
| Cấu hình hệ thống, nhật ký hoạt động | — | — | — | — | Có |
| Gửi yêu cầu hủy đã thanh toán | — | Đơn của mình | — | — | — |
| Duyệt yêu cầu hủy vé | — | — | — | Rạp mình | — |
| Xác thực vé ưu đãi qua fn_xac_thuc_ve | — | — | Rạp được phân công | — | — |

Một tài khoản có một vai trò lưu ở nguoi_dung.ma_vai_tro. View users cung cấp role_id để đọc.

## 3. Danh sách use case

Có 59 use case: 50 use case từ bản gốc (UC01–UC50, đã rà soát) và 9 use case mới (UC51–UC59) bổ sung từ đối chiếu thực tế. Mức ưu tiên P0/P1/P2 xem mục 1.1.

| Mã | Module | Use case | Actor | Mức | Nguồn |
| --- | --- | --- | --- | --- | --- |
| UC01 | Tài khoản | Đăng ký tài khoản (email và SĐT, xác thực OTP) | Khách | P0 | Giữ |
| UC02 | Tài khoản | Đăng nhập bằng email/SĐT và mật khẩu; Google, Facebook là P2 | Khách | P0 | Sửa |
| UC03 | Tài khoản | Đăng xuất | Thành viên | P0 | Giữ |
| UC04 | Tài khoản | Quên, đặt lại mật khẩu | Khách, Thành viên | P0 | Giữ |
| UC05 | Tài khoản | Xem và cập nhật hồ sơ cá nhân | Thành viên | P0 | Giữ |
| UC06 | Tài khoản | Đổi mật khẩu | Thành viên | P0 | Giữ |
| UC07 | Tài khoản | Quản lý phương thức thanh toán đã lưu | Thành viên | P2 | Sửa |
| UC08 | Xem thông tin | Xem danh sách phim (đang chiếu, sắp chiếu, suất đặc biệt) | Khách, Thành viên | P0 | Giữ |
| UC09 | Xem thông tin | Tìm phim (tên, diễn viên, đạo diễn) | Khách, Thành viên | P0 | Giữ |
| UC10 | Xem thông tin | Lọc phim (thể loại, ngôn ngữ, độ tuổi, định dạng) | Khách, Thành viên | P0 | Giữ |
| UC11 | Xem thông tin | Xem chi tiết phim | Khách, Thành viên | P0 | Giữ |
| UC12 | Xem thông tin | Xem danh sách rạp và thông tin rạp | Khách, Thành viên | P0 | Giữ |
| UC13 | Xem thông tin | Xem lịch chiếu theo phim, rạp, ngày | Khách, Thành viên | P0 | Giữ |
| UC14 | Xem thông tin | Xem tin tức, khuyến mãi | Khách, Thành viên | P1 | Giữ |
| UC15 | Đặt vé | Chọn suất chiếu | Thành viên | P0 | Giữ |
| UC16 | Đặt vé | Chọn ghế và loại vé trên sơ đồ phòng chiếu | Thành viên | P0 | Sửa |
| UC17 | Đặt vé | Chọn thêm bắp nước, combo | Thành viên | P1 | Giữ |
| UC18 | Đặt vé | Áp dụng mã giảm giá, voucher, điểm tích lũy | Thành viên | P1 | Sửa |
| UC19 | Đặt vé | Thanh toán online | Thành viên, Cổng thanh toán | P0 | Sửa |
| UC20 | Đặt vé | Nhận vé điện tử (QR) qua email/SMS | Thành viên, Email/SMS | P0 | Giữ |
| UC21 | Đặt vé | Giữ ghế tạm thời và nhả ghế khi hết hạn | Hệ thống | P0 | Sửa |
| UC22 | Đặt vé | Đặt vé không cần đăng nhập (khách vãng lai, định danh bằng SĐT) | Khách | P1 | Sửa |
| UC23 | Sau mua | Xem lịch sử đặt vé | Thành viên | P0 | Giữ |
| UC24 | Sau mua | Xem chi tiết vé và mã QR | Thành viên | P0 | Giữ |
| UC25 | Sau mua | Gửi yêu cầu hủy và được quản lý rạp duyệt hoàn | Thành viên, Manager | P2 | Sửa |
| UC26 | Sau mua | Đổi suất chiếu | Thành viên | P2 | Giữ |
| UC27 | Sau mua | Tặng, chuyển vé cho người khác | Thành viên | P2 | Giữ |
| UC28 | Sau mua | Đánh giá, bình luận phim | Thành viên | P1 | Giữ |
| UC29 | Sau mua | Xem và sử dụng ví điểm, xem hạng theo chi tiêu 12 tháng | Thành viên | P1 | Sửa |
| UC30 | Sau mua | Nhận thông báo (nhắc giờ chiếu, khuyến mãi, phim mới) | Thành viên | P1 | Giữ |
| UC31 | Sau mua | Gửi phản hồi, khiếu nại | Thành viên | P1 | Giữ |
| UC32 | Nhân viên | Tra vé bằng QR hoặc số vé, xác nhận vào rạp | Staff | P0 | Sửa |
| UC33 | Nhân viên | Bán vé tại quầy | Staff | P1 | Giữ |
| UC34 | Nhân viên | Tra cứu vé theo mã đặt chỗ hoặc SĐT | Staff | P0 | Giữ |
| UC35 | Nhân viên | Xử lý sự cố (đổi ghế, thu chênh lệch giá, hoàn vé tại chỗ) | Staff | P1 | Sửa |
| UC36 | Quản lý rạp | Quản lý phòng chiếu và sơ đồ ghế | Manager, Admin | P0 | Giữ |
| UC37 | Quản lý rạp | Quản lý lịch chiếu (kiểm tra trùng giờ) | Manager, Admin | P0 | Giữ |
| UC38 | Quản lý rạp | Quản lý bảng giá vé (loại ghế, định dạng, loại vé, thứ, khung giờ, ngày lễ) | Manager, Admin | P0 | Sửa |
| UC39 | Quản lý rạp | Quản lý bắp nước, combo | Manager, Admin | P1 | Giữ |
| UC40 | Quản lý rạp | Xem báo cáo doanh thu, tỷ lệ lấp đầy ghế | Manager, Admin | P1 | Giữ |
| UC41 | Quản lý rạp | Quản lý nhân viên rạp | Manager | P1 | Giữ |
| UC42 | Quản trị | Quản lý phim | Admin | P0 | Giữ |
| UC43 | Quản trị | Quản lý rạp, cụm rạp | Admin | P0 | Giữ |
| UC44 | Quản trị | Quản lý người dùng (khóa, mở khóa, phân quyền) | Admin | P0 | Giữ |
| UC45 | Quản trị | Quản lý khuyến mãi, chương trình tích điểm | Admin | P1 | Giữ |
| UC46 | Quản trị | Quản lý banner, tin tức | Admin | P1 | Giữ |
| UC47 | Quản trị | Quản lý đơn đặt vé, xử lý hoàn tiền | Admin | P0 | Giữ |
| UC48 | Quản trị | Báo cáo toàn hệ thống | Admin | P1 | Giữ |
| UC49 | Quản trị | Cấu hình hệ thống | Admin | P0 | Giữ |
| UC50 | Quản trị | Xem nhật ký hoạt động (audit log) | Admin | P1 | Giữ |
| UC51 | Đặt vé | Rạp hủy hoặc dời suất chiếu: thông báo khách và hoàn tiền tự động | Manager, Admin, Hệ thống | P0 | Mới |
| UC52 | Nhân viên | Xác thực vé ưu đãi, gồm U23 (FanC), HSSV, trẻ em và người cao tuổi | Staff, Thành viên | P1 | Sửa |
| UC53 | Sau mua | Lấy vé tại rạp bằng mã lấy vé hoặc SĐT đã đăng ký | Thành viên, Khách, Staff | P0 | Mới |
| UC54 | Sau mua | Nhận bắp nước tại quầy bằng mã đặt chỗ | Thành viên, Staff | P1 | Mới |
| UC55 | Tài khoản | Xóa, ẩn danh tài khoản theo yêu cầu | Thành viên | P1 | Mới |
| UC56 | Quản lý rạp | Quản lý ADULT, U23, STUDENT, CHILD, SENIOR và ngày lễ | Manager, Admin | P0 | Sửa |
| UC57 | Quản trị | Quản lý voucher và thẻ quà tặng | Admin | P1 | Mới |
| UC58 | Tài khoản | Cài đặt nhận thông báo và đồng ý tiếp thị | Thành viên | P1 | Mới |
| UC59 | Sau mua | Yêu cầu xuất hóa đơn điện tử | Thành viên, Staff | P2 | Mới |

## 4. Đặc tả use case khách hàng

Mục này đặc tả luồng cho Khách và Thành viên. Use case đơn giản được gom vào bảng 4.4. Chi tiết bảng và cột xem [Báo cáo Cơ sở dữ liệu](bao-cao-co-so-du-lieu.md).

### 4.1 Tài khoản

#### UC01 — Đăng ký tài khoản

Actor: Khách. Mức: P0. Tiền điều kiện: chưa có tài khoản.

Luồng chính:

- Khách chọn Đăng ký và nhập họ tên, email, SĐT, mật khẩu, ngày sinh.

- Hệ thống kiểm tra dữ liệu hợp lệ và email, SĐT chưa tồn tại.

- Luồng đăng ký dự kiến tạo nguoi_dung có trang_thai = PENDING và ma_vai_tro = KHACH_HANG. Backend gửi OTP với otp_codes.purpose = REGISTER.

- Khách nhập OTP.

- Backend cập nhật nguoi_dung.trang_thai = HOAT_DONG, ghi email_verified_at và phone_verified_at rồi tạo phiên.

Luồng thay thế:

- 2a. Email hoặc SĐT đã tồn tại: báo lỗi, gợi ý đăng nhập hoặc quên mật khẩu.

- 4a. OTP sai hoặc hết hạn: cho nhập lại hoặc gửi lại, có giới hạn (BR-14).

Hậu điều kiện: tài khoản ACTIVE. Tham chiếu: BR-14, BR-15; bảng users, otp_codes.

#### UC02 — Đăng nhập

Actor: Khách. Mức: P0 (Google, Facebook là P2).

Luồng chính:

- Khách nhập email hoặc SĐT và mật khẩu.

- Hệ thống xác thực, kiểm tra nguoi_dung.trang_thai = HOAT_DONG và locked_until đã qua.

- Hệ thống đặt failed_login_count = 0, ghi nguoi_dung.lan_dang_nhap_cuoi và tạo phiên đăng nhập.

- Chuyển về trang trước đó.

Luồng thay thế:

- 2a. Sai thông tin: tăng failed_login_count. Đủ 5 lần thì đặt locked_until hoặc yêu cầu CAPTCHA (BR-14).

- 2b. trang_thai = BI_KHOA: thông báo liên hệ hỗ trợ.

- 2c. trang_thai = PENDING: gửi lại OTP kích hoạt.

#### UC04 — Quên, đặt lại mật khẩu

Actor: Khách, Thành viên. Mức: P0.

- Người dùng nhập email hoặc SĐT.

- Hệ thống gửi OTP (RESET_PASSWORD). Nếu tài khoản không tồn tại vẫn trả cùng thông báo để không lộ tài khoản nào có thật.

- Người dùng nhập OTP và mật khẩu mới.

- Backend cập nhật hash trong nguoi_dung.mat_khau_hash và hủy các phiên cũ.

### 4.2 Xem lịch chiếu và đặt vé

#### UC13 — Xem lịch chiếu

Actor: Khách, Thành viên. Mức: P0.

- Người dùng chọn phim hoặc rạp, sau đó chọn ngày và khu vực (cities).

- Gọi fn_lich_chieu(p_tu, p_den, p_rap) để lấy lịch và số ghế trống. Giao diện lọc suất đang mở bán, còn thời gian mua, theo phim hoặc rạp khách đã chọn.

- Không có suất chiếu: hiển thị thông báo và gợi ý ngày hoặc rạp khác.

Giá hiển thị trên lịch chiếu là giá “từ” (loại vé người lớn, ghế thường), tính theo BR-05.

#### UC15 và UC16 — Chọn suất, ghế và loại vé

Actor: Thành viên. Mức: P0. Tiền điều kiện: đã đăng nhập (khách vãng lai xem UC22).

Luồng chính:

- Thành viên chọn suất MO_BAN còn trong thời gian bán.

- Nếu phim T13, T16 hoặc T18: hiển thị cảnh báo độ tuổi và yêu cầu xác nhận (BR-07).

- Hệ thống hiển thị sơ đồ theo loại ghế và trạng thái gốc TRONG, DANG_GIU, DA_BAN hoặc BAO_TRI. Xem §7.2.

- Thành viên chọn ghế, tối đa theo BR-02. Ghế đôi chọn cả cặp (BR-03). Quy tắc ghế lẻ theo BR-04.

- ADULT là mặc định khi mua online. CHILD và SENIOR chỉ bán tại quầy. U23 (FanC) áp dụng từ đủ 12 đến dưới 23 tuổi. Với loại vé online cần xác thực, fn_tao_don yêu cầu customer_verifications đúng loại vé, trạng thái VERIFIED, còn hạn, có verified_at và verified_by. Thiếu hồ sơ hợp lệ trả CAN_XAC_THUC_TRUOC. Khi phát hành, fn_xac_nhan_thanh_toan sao chép verified_at và verified_by từ hồ sơ hợp lệ.

- Hệ thống tính giá từng ghế theo BR-05. fn_tao_don tạo don_dat_ve ở CHO_THANH_TOAN và giữ tất cả ghế trong một giao dịch.

Luồng thay thế:

- 4a. Ghế vừa bị người khác giữ hoặc đặt: báo lỗi, làm mới sơ đồ.

- 2a. Người dùng có date_of_birth nhưng chưa đủ tuổi: chặn đặt vé (BR-07).

- 6a. Hết hạn giữ: ghế có thể được chọn lại, đơn chuyển HET_HAN khi xử lý quá hạn. Khách quay về chọn ghế.

Hậu điều kiện: các dòng ghe_theo_suat được chọn ở DANG_GIU và liên kết với đơn của khách hoặc phiên.

#### UC21 — Giữ ghế tạm thời

Actor: Hệ thống. Mức: P0.

- Khi người dùng xác nhận ghế, hệ thống giữ tất cả ghế trong một giao dịch: hoặc giữ đủ, hoặc không giữ gì.

- Hạn thanh toán và hạn giữ ghế mặc định là 5 phút, từ cau_hinh_he_thong, nhóm dat_ve, trường giu_ghe_phut.

- Backend lập lịch gọi fn_nha_ghe_het_han() mỗi 30–60 giây trong transaction riêng hoặc dùng pg_cron nếu môi trường đã bật. Hàm dùng FOR UPDATE SKIP LOCKED, tối đa 100 đơn và 500 ghế mỗi lượt. Ghế quá hạn được coi là trống và có thể giữ lại ngay khi đặt đơn. fn_tao_don không chạy dọn theo lô. Lịch chiếu dùng fn_lich_chieu(p_tu, p_den, p_rap) lọc trước theo khoảng ngày bao gồm hai đầu theo giờ Việt Nam và theo rạp tùy chọn, rồi đếm ghế bằng LATERAL. Báo cáo doanh thu dùng hàm này. v_lich_chieu được giữ để tương thích và đã đánh dấu deprecated.

- Xem §6.1 và §6.3 của Báo cáo Cơ sở dữ liệu.

#### UC17 — Chọn bắp nước, combo

Actor: Thành viên. Mức: P1. Chọn bắp nước, combo của rạp hoặc sản phẩm dùng chung. fn_tao_don nhận danh sách combo, lưu giá vào chi_tiet_combo và cộng vào don_dat_ve.tien_combo. Nhận bắp nước tại quầy theo UC54.

#### UC18 — Áp dụng mã giảm giá, voucher, điểm

Actor: Thành viên. Mức: P1.

- Thành viên nhập mã khuyến mãi, mã voucher, và chọn số điểm muốn dùng.

- Kiểm tra điều kiện khuyến mãi, hạn mức voucher và số dư điểm. Voucher phải còn hạn tới han_thanh_toan của đơn.

- Áp giá trị khuyến mãi, voucher, rồi điểm. Các khoản giảm được lưu trong don_dat_ve.

- Không hợp lệ: báo lý do cụ thể (hết hạn, chưa đủ điều kiện, hết lượt, không áp dụng cùng mã khác).

Chưa ghi promotion_usages và voucher_redemptions ở bước này; chỉ ghi khi thanh toán thành công (UC19), vì người dùng có thể bỏ đơn.

#### UC19 — Thanh toán online

Actor: Thành viên, Cổng thanh toán. Mức: P0. Đơn đang CHO_THANH_TOAN và ghế vẫn thuộc lượt giữ hiện tại.

Luồng chính:

- Thành viên xem lại phim, suất, ghế, loại vé, combo, giảm giá, tổng tiền.

- Chọn phương thức: ví điện tử, thẻ ATM nội địa, thẻ quốc tế, QR.

- Backend đăng ký giao dịch CHO_XU_LY qua fn_xac_nhan_thanh_toan với mã tham chiếu riêng cho mỗi lần thử.

- Thành viên thanh toán. Cổng gọi callback (IPN) về hệ thống.

- fn_callback ghi payment_webhooks ngay khi nhận với processed = false. Phần xử lý chạy trong khối bắt lỗi riêng. Chữ ký hoặc tham chiếu không hợp lệ ghi IGNORED, sai số tiền ghi AMOUNT_MISMATCH, lặp ghi DUPLICATE, thất bại hợp lệ ghi FAILED và thành công ghi CONFIRMED. Lỗi nội bộ hoàn tác phần xử lý, trả ERROR, ghi SQLERRM vào error_message. Kết thúc cập nhật processed = true và process_result. Backend commit cả khi kết quả là ERROR để lưu nhật ký.

- Thành công trong hạn và còn đủ ưu đãi: giao dịch THANH_CONG, đơn DA_THANH_TOAN, ghế DA_BAN. Phát hành vé CHUA_SU_DUNG, ghi sử dụng ưu đãi và bút toán điểm.

- CSDL xếp thông báo nhận vé. Backend thực hiện gửi email hoặc SMS.

Luồng thay thế:

- Callback thất bại hợp lệ ghi FAILED. Giao dịch THAT_BAI, đơn giữ CHO_THANH_TOAN và khách có thể thử lại trong hạn bằng mã tham chiếu mới.

- Nếu thiếu callback, backend cần đối soát cổng và đưa kết quả qua quy trình xác nhận.

- Callback lặp không phát hành thêm vé hoặc tạo khoản hoàn trùng.

- Callback hợp lệ báo đã thu tiền sau hạn giữ tạo refunds ở REQUESTED với reason_code = LATE_CALLBACK, kể cả ghế còn trống. Đơn còn chờ chuyển HET_HAN và nhả các ghế còn đang giữ cho đơn. Đơn đã hết hạn giữ nguyên HET_HAN. Hệ thống không lấy lại ghế hoặc phát hành vé. Giao dịch ghi CHO_DOI_SOAT, callback trả LATE_REFUND. Khi hoàn DONE, đơn quá hạn vẫn là HET_HAN.

Voucher phải còn hiệu lực tới hạn thanh toán. Nếu lúc đã thu tiền, đơn không còn đủ voucher hoặc điểm, giao dịch chuyển CHO_DOI_SOAT, đơn HET_HAN, ghế được nhả và vé không được phát hành. Hệ thống tạo refunds REQUESTED với reason_code = SYSTEM_ERROR. Callback trả LATE_REFUND cho cả nhánh này và nhánh thu tiền sau hạn.

Kết quả cuối của lần xác nhận là phát hành vé, giữ đơn chờ sau thất bại hoặc xếp khoản hoàn theo lý do.

#### UC20 và UC53 — Nhận vé và lấy vé tại rạp

Actor: Thành viên, Khách, Staff, Email/SMS. Mức: P0.

- Sau khi thanh toán thành công, thành viên mở **Vé của tôi** (UC24) để xem số vé, suất chiếu, ghế và QR riêng cho từng vé. QR mã hóa UUID trong `ve_dien_tu.ma_qr`.
- Tại rạp, nhân viên dùng QR hoặc số vé để tra và xác nhận vào rạp theo UC32.
- Email/SMS chứa thông tin vé, tra đơn theo mã đặt chỗ hoặc số điện thoại (UC34), và lấy vé tại kiosk (UC53) là các kênh trong thiết kế. Luồng demo phát hành và hiển thị vé trong **Vé của tôi**.

#### UC22 — Đặt vé không cần đăng nhập

Actor: Khách. Mức: P1. Cơ sở dữ liệu đã hỗ trợ sẵn từ P0 (bookings.user_id cho phép NULL, showtime_seats.held_by_session_id).

- Khách chọn suất và ghế như UC16; ghế được giữ theo session_id của trình duyệt.

- Khách nhập SĐT và email, xác thực OTP (GUEST_CHECKOUT).

- Thanh toán như UC19. bookings.user_id để trống, lưu guest_phone, guest_email.

- Khách tra vé bằng booking_code kèm SĐT. Khách vãng lai không được tích điểm, không dùng điểm, không chọn loại vé ưu đãi cần tài khoản.

### 4.3 Sau khi mua

#### UC25 — Hủy vé và hoàn tiền theo chính sách

Actor: Thành viên và quản lý rạp. Mức: P2 theo phân loại báo cáo. Chính sách CSDL hiện tại cho phép gửi yêu cầu.

Khách gửi yêu cầu hủy khi còn ít nhất 24 giờ trước giờ chiếu, đơn đã thanh toán và chưa có vé đã soát. Quản lý đúng rạp duyệt yêu cầu. Mức hoàn mặc định là 100% số tiền đơn thực trả. Khi duyệt, vé bị hủy và ghế được nhả, yêu cầu DA_DUYET và khoản hoàn REQUESTED. Đơn chỉ chuyển DA_HOAN_TIEN và doanh thu chỉ giảm khi khoản hoàn DONE.

- Thành viên chọn đơn trong lịch sử vé và cung cấp lý do hủy.

- Hệ thống hiển thị chính sách và mức hoàn tính từ số tiền thực trả.

- fn_gui_yeu_cau_huy ghi yêu cầu CHO_DUYET. fn_duyet_yeu_cau_huy kiểm tra quyền quản lý rạp rồi ghi DA_DUYET hoặc TU_CHOI.

- Worker thực hiện khoản hoàn và cập nhật kết quả bằng fn_cap_nhat_hoan. Xem §7.4.

Quá hạn trả QUA_HAN_HUY. Đơn có vé đã soát bị từ chối. Rạp hủy suất thực hiện theo UC51.

#### UC54 — Nhận bắp nước tại quầy

Actor: Thành viên, Staff. Mức: P1. Staff nhập mã đặt chỗ hoặc quét QR để tra combo chưa nhận. Theo thiết kế UC54, khi giao hàng backend ghi chi_tiet_combo.claimed_at và claimed_by. Mỗi dòng chỉ nhận một lần.

#### UC55 — Xóa, ẩn danh tài khoản

Actor: Thành viên. Mức: P1.

- Thành viên yêu cầu xóa. Nếu còn vé VALID chưa chiếu, hệ thống cảnh báo sẽ mất quyền xem vé trên tài khoản.

- Xác thực lại bằng mật khẩu hoặc OTP.

- Thiết kế UC55 ẩn danh bản ghi nguoi_dung và đặt trang_thai = DELETED, anonymized_at. Khi triển khai cần tuân thủ ràng buộc liên hệ của bảng gốc và xử lý dữ liệu đăng nhập, phương thức thanh toán đã lưu, thông báo theo chính sách quyền riêng tư.

- Giữ don_dat_ve, giao_dich_thanh_toan, refunds và lich_su_diem để đối soát. Đơn vẫn liên kết với dòng nguoi_dung đã ẩn danh theo thiết kế BR-15.

#### UC58 — Cài đặt nhận thông báo

Actor: Thành viên. Mức: P1. Thành viên bật tắt kênh (EMAIL, SMS, PUSH) theo loại: REMINDER (nhắc giờ chiếu), PROMO (khuyến mãi), NEW_MOVIE (phim mới). Thông báo giao dịch (vé, hoàn tiền, hủy suất) luôn được gửi. Hệ thống ghi consent_at khi thành viên đồng ý nhận PROMO. Không gửi PROMO nếu chưa đồng ý.

### 4.4 Use case đơn giản

| Mã | Hành vi | Quy tắc chính |
| --- | --- | --- |
| UC03 | Đăng xuất | Hủy phiên hiện tại |
| UC05 | Xem, sửa hồ sơ | Không cho đổi email hoặc SĐT nếu chưa xác thực OTP cho giá trị mới |
| UC06 | Đổi mật khẩu | Yêu cầu mật khẩu cũ; hủy các phiên khác |
| UC07 | Lưu phương thức thanh toán (P2) | Chỉ lưu token của cổng, không lưu số thẻ |
| UC08 | Danh sách phim | Lọc theo movies.status; phân trang; không hiển thị phim có deleted_at khác rỗng |
| UC09 | Tìm phim | Tìm theo tên, diễn viên, đạo diễn (movie_people); không phân biệt dấu tiếng Việt |
| UC10 | Lọc phim | Thể loại, ngôn ngữ, age_rating, định dạng (qua showtimes.format_id) |
| UC11 | Chi tiết phim | Nội dung, trailer, diễn viên, thời lượng, avg_rating, nhãn độ tuổi |
| UC12 | Thông tin rạp | Địa chỉ, bản đồ, phòng chiếu, định dạng có tại rạp |
| UC14 | Tin tức, khuyến mãi (P1) | Chỉ hiển thị news.status = PUBLISHED và đã qua published_at |
| UC23 | Lịch sử đặt vé | Chỉ đơn của chính mình, sắp xếp created_at giảm dần, phân trang |
| UC24 | Chi tiết vé, QR | Chủ đơn xem QR khi vé còn chưa sử dụng, đơn đã thanh toán, suất chưa hủy và chưa kết thúc. Sau khi vé đã soát hoặc bị hủy, giao diện hiển thị trạng thái vé. |
| UC26 | Đổi suất (P2) | Chỉ sang suất cùng phim, còn ghế; tính chênh lệch theo BR-05; chỉ khi rạp bật |
| UC27 | Tặng vé (P2) | Gửi bản sao vé cho người nhận qua email hoặc SĐT; vé vẫn thuộc đơn của người mua; mỗi QR chỉ vào được một lần |
| UC28 | Đánh giá phim (P1) | Chỉ khi có vé USED của phim đó; mỗi người một đánh giá mỗi phim; cập nhật avg_rating, rating_count |
| UC29 | Ví điểm và hạng (P1) | Hạng lấy từ nguoi_dung.membership_tier_id, do fn_tinh_hang tính theo chi tiêu thực trả ở các đơn có thời điểm thanh toán trong 12 tháng gần nhất, sau khi trừ khoản hoàn đã hoàn tất. Chọn ngưỡng cao nhất đạt được, tính lại sau thanh toán và sau hoàn tiền thành công. Đổi điểm chỉ thay đổi số dư ví. Điểm cộng mỗi đơn bằng floor(tong_tien × earn_rate / 100 / 1000), dùng hạng trước khi ghi nhận đơn đó. Xem số dư và lịch sử qua loyalty_transactions. Khi hoàn tiền, phần điểm cần thu hồi chỉ trừ tối đa số dư ví theo BR-09. |
| UC30 | Thông báo (P1) | Gửi theo notification_preferences (UC58); nhắc giờ chiếu trước giờ chiếu một khoảng cấu hình |
| UC31 | Phản hồi (P1) | Tạo feedbacks OPEN; Admin xử lý và trả lời; thông báo khi có trả lời |

## 5. Đặc tả use case nhân viên, quản lý và admin

Nhân viên và quản lý chỉ thao tác trên dữ liệu của rạp mình (mục 2.2). Mọi thao tác thay đổi dữ liệu ở mục này ghi audit_logs.

### 5.1 Nhân viên rạp

#### UC32 — Quét mã QR soát vé

Tác nhân là nhân viên bán vé có quyền `ve:kiem_tra` tại rạp được phân công. Mức ưu tiên P0.

1. Khách mở QR trong **Vé của tôi**. Nhân viên mở [trang Soát vé](../../GiaoDien/staff/soat-ve.html), đọc QR bằng camera hoặc ảnh, hoặc nhập số vé hay mã UUID.
2. Hệ thống tra cứu trong phạm vi rạp của nhân viên và hiển thị số vé, phim, rạp, phòng, giờ chiếu, ghế và bắp nước của đơn. Vé vẫn giữ trạng thái ban đầu ở bước này.
3. Nhân viên bấm **Cho vào rạp**. Backend lấy danh tính nhân viên từ phiên đăng nhập rồi gọi `fn_soat_ve`. Hàm kiểm tra quyền, phạm vi rạp, trạng thái vé và suất, cửa sổ soát và điều kiện xác thực vé.
4. Soát thành công chuyển vé từ `CHUA_SU_DUNG` sang `DA_SOAT` và ghi `thoi_gian_soat` và `ma_nguoi_soat`. Quét lại hiển thị thời điểm đã soát và khóa nút xác nhận.

Tra cứu có thể thực hiện trước giờ chiếu. Chỉ xác nhận từ 30 phút trước giờ chiếu đến khi suất kết thúc theo seed hiện tại. Vé sai rạp, đã hủy, đã dùng hoặc thuộc suất đã hủy bị từ chối. Khi báo `CAN_XAC_THUC`, nhân viên cần xác thực giấy tờ theo UC52 rồi tra lại. Hàm có thể kiểm tra một suất được chỉ định. Giao diện hiện tại lấy suất từ vé. Trạng thái giao bắp nước trên màn hình là thông tin tra cứu của đơn theo UC54.

#### UC33 — Bán vé tại quầy

Staff bán qua fn_tao_don với kênh TAI_QUAY và ca làm của rạp. CHILD và SENIOR có thể bán tại quầy. Nhân viên thu tiền và phát hành qua fn_xac_nhan_thanh_toan. Đối với vé đã phát hành cần giấy tờ, thực hiện UC52 trước khi soát.

#### UC34 — Tra cứu vé

Actor: Staff. Mức: P0. Staff nhập booking_code hoặc SĐT. Hệ thống chỉ trả bookings có suất chiếu tại rạp của Staff, kèm vé, trạng thái và bắp nước chưa nhận. Tra theo SĐT chỉ hiển đơn có suất từ hôm nay trở đi.

#### UC35 — Xử lý sự cố

Actor: Staff. Mức: P1.

- Đổi ghế cùng suất sang ghế AVAILABLE: nhả ghế cũ, gán ghế mới cho tickets. Nếu ghế mới đắt hơn thì thu chênh lệch.

- Phương án thu chênh lệch hoặc đổi loại vé sau khi phát hành thuộc thiết kế xử lý sự cố. Hai hàm xác thực và soát vé hiện chỉ kiểm tra điều kiện, không thực hiện thu chênh lệch.

- Hoàn vé tại chỗ do lỗi rạp hoặc thiết bị: Staff tạo refunds REQUESTED với reason_code = COUNTER_INCIDENT, Manager duyệt (cần nhóm xác nhận, mục 9).

#### UC52 — Xác thực đối tượng ưu đãi

Actor: Staff, Thành viên. Mức: P1.

- ADULT là mặc định khi mua online. CHILD và SENIOR chỉ bán tại quầy. U23 (FanC) áp dụng từ đủ 12 đến dưới 23 tuổi. Với loại vé online cần xác thực, fn_tao_don yêu cầu customer_verifications đúng loại vé, trạng thái VERIFIED, còn hạn, có verified_at và verified_by. Thiếu hồ sơ hợp lệ trả CAN_XAC_THUC_TRUOC. Khi phát hành, fn_xac_nhan_thanh_toan sao chép verified_at và verified_by từ hồ sơ hợp lệ.

- Nhân viên có quyền ve:xac_thuc tại đúng rạp gọi fn_xac_thuc_ve(p_ma, p_nhan_vien, p_loai_giay_to) sau khi kiểm tra giấy tờ. Vé phải thuộc loại cần xác thực, chưa soát và chưa hủy. Hàm ghi verified_at, verified_by và audit_logs. Gọi lặp giữ nguyên dữ liệu và nhật ký. Hàm chỉ cập nhật vé. fn_soat_ve trả CAN_XAC_THUC nếu vé cần xác thực còn thiếu một trong hai trường.

- Giấy tờ không hợp lệ thì vé chưa được xác thực và bị từ chối ở cổng. Xử lý sự cố theo phạm vi UC35.

Hệ thống không lưu số giấy tờ và không chụp ảnh giấy tờ.

### 5.2 Quản lý rạp

#### UC37 — Quản lý lịch chiếu

Actor: Manager, Admin. Mức: P0.

- Chọn rạp, phòng, phim, ngày giờ, định dạng, language_mode.

- Trigger của suat_chieu tính gio_ket_thuc theo thời lượng phim và gio_don_xong sau thời gian dọn. Ràng buộc loại trừ kiểm tra trùng phòng theo khoảng này.

- Lưu suat_chieu ở trạng thái NHAP hoặc MO_BAN tùy thao tác. Trigger sinh ghe_theo_suat theo sơ đồ phòng, ghế không hoạt động được đánh dấu BAO_TRI.

- Trùng lịch: báo lỗi. Sửa hoặc xóa suất đã có vé bán: không cho trực tiếp, chuyển sang UC51.

#### UC38 và UC56 — Giá vé, loại vé, ngày lễ

Quản lý ticket_types, holidays và price_rules theo quyền. Khi có nhiều luật khớp, fn_gia_ve ưu tiên priority, valid_from và id giảm dần. Sửa giá ảnh hưởng đơn tạo sau đó. Bảng giá mẫu ở §3.3 của Báo cáo Cơ sở dữ liệu.

#### UC51 — Rạp hủy hoặc dời suất chiếu

Actor: Manager, Admin, Hệ thống. Mức: P0.

- Quản lý đúng rạp chọn suất chưa bắt đầu và chọn Hủy. Nếu dời suất, hủy suất cũ rồi tạo suất mới.

- Hệ thống liệt kê các don_dat_ve DA_THANH_TOAN bị ảnh hưởng và tổng tiền phải hoàn. Manager nhập lý do và xác nhận.

- fn_huy_suat ghi suất DA_HUY, lý do và thời điểm hủy. Đơn chờ bị hủy.

- Đơn đã thu tiền được lập refunds REQUESTED với reason_code = SHOWTIME_CANCELLED, kể cả khi đã có vé soát. Đơn vẫn DA_THANH_TOAN đến khi khoản hoàn DONE.

- Vé chưa soát chuyển DA_HUY. Vé đã soát giữ DA_SOAT, thời điểm soát và nhân viên soát để đối chiếu. Suất DA_HUY dừng bán và chặn soát tiếp.

- Xếp thông báo cho khách. Đơn vãng lai dùng email nhận vé nếu có, rồi đến số điện thoại liên hệ.

- Ghi audit_logs.

Worker gọi cổng ngoài transaction SQL. Khoản hoàn lỗi có thể thử lại theo §7.4. Chuyển khách sang suất khác thuộc phạm vi P2.

### 5.3 Quản trị hệ thống

#### UC47 — Quản lý đơn và xử lý hoàn tiền

Máy trạng thái refunds cho phép REQUESTED → PROCESSING, DONE hoặc FAILED. PROCESSING → DONE hoặc FAILED. FAILED → PROCESSING hoặc DONE. DONE là trạng thái cuối, gọi DONE lặp qua fn_cap_nhat_hoan giữ nguyên kết quả. Chuyển sai báo SAI_TRANG_THAI_HOAN. Xác nhận DONE cần mã tham chiếu hoàn. Worker gọi cổng ngoài transaction SQL.

Khi xác nhận DONE cho đơn đã bán, hệ thống ghi nhận hoàn tiền và cập nhật doanh thu kể cả khi khách đã tiêu hết điểm. Điểm đã dùng trên đơn được bù trừ với điểm đã cộng. Phần cần thu hồi chỉ trừ tối đa số dư ví. Nếu còn thiếu, hệ thống ghi audit theo đơn và miễn thu phần thiếu. Gọi DONE lặp không thu thêm điểm hoặc ghi trùng audit.

#### UC49 — Cấu hình hệ thống

Admin đọc system_settings và cập nhật cấu hình qua cau_hinh_he_thong theo quyền. Xem §8.3 Báo cáo Cơ sở dữ liệu.

### 5.4 Use case quản trị còn lại

| Mã | Hành vi | Quy tắc chính |
| --- | --- | --- |
| UC36 | Phòng chiếu, sơ đồ ghế | Không đổi sơ đồ phòng đang có suất MO_BAN tương lai; ghế đôi phải trỏ hai chiều qua pair_seat_id |
| UC39 | Bắp nước, combo | Combo gồm các combo_items; tắt is_active thay vì xóa nếu đã từng bán |
| UC40 | Báo cáo rạp | fn_bao_cao_doanh_thu lọc lịch qua fn_lich_chieu. Khoản hoàn đã DONE mới làm giảm doanh thu. |
| UC41 | Nhân viên rạp | Manager thêm, gỡ cinema_staff cho rạp mình; không tự nâng quyền |
| UC42 | Quản lý phim | Xóa mềm; không xóa phim đã có suất chiếu |
| UC43 | Rạp, cụm rạp | Đóng rạp bằng status = CLOSED, không xóa |
| UC44 | Người dùng | Khóa, mở khóa, đổi vai trò; thao tác này ghi audit_logs |
| UC45 | Khuyến mãi, tích điểm | Quản lý promotions, membership_tiers và quy tắc tích điểm |
| UC46 | Banner, tin tức | news, banners có thời gian hiệu lực |
| UC48 | Báo cáo toàn hệ thống | Tổng hợp như UC40 cho mọi rạp |
| UC50 | Nhật ký hoạt động | audit_logs chỉ thêm, không sửa, không xóa |
| UC57 | Voucher, thẻ quà tặng | Tạo vouchers loại PROMO (mã dùng một lần) hoặc GIFT (có số dư dùng nhiều lần); có thể tạo hàng loạt |
| UC59 | Xuất hóa đơn điện tử (P2) | Lưu thông tin tại bookings.invoice_info; việc phát hành qua nhà cung cấp hóa đơn do nhóm chọn |

## 6. Quy tắc nghiệp vụ

Bảng BR ghi quy tắc nghiệp vụ và mặc định XiTrum. Các khóa cũ tương thích được đọc từ system_settings, cấu hình gốc lưu ở cau_hinh_he_thong.

| Mã | Quy tắc | Cấu hình | UC |
| --- | --- | --- | --- |
| BR-01 | Giữ tất cả ghế hoặc từ chối cả lượt. Ghế hết hạn giữ được coi là trống. | seat_hold_minutes = 5 | UC16, UC19, UC21 |
| BR-02 | Một đơn có tối đa 8 ghế | max_seats_per_booking = 8 | UC16 |
| BR-03 | Ghế đôi phải chọn cả cặp (pair_seat_id) | không | UC16 |
| BR-04 | Không để lẻ một ghế trống giữa hàng. Mặc định tắt vì chưa xác nhận được rạp lớn có bắt buộc hay không | block_single_seat_gap = false | UC16 |
| BR-05 | fn_gia_ve tra price_rules. Chỉ ADULT có giá dự phòng ở suat_chieu, loại khác báo THIEU_LUAT_GIA. | §6.1 | UC13, UC16, UC38 |
| BR-06 | ADULT là mặc định khi mua online. CHILD và SENIOR chỉ bán tại quầy. U23 (FanC) áp dụng từ đủ 12 đến dưới 23 tuổi. Với loại vé online cần xác thực, fn_tao_don yêu cầu customer_verifications đúng loại vé, trạng thái VERIFIED, còn hạn, có verified_at và verified_by. Thiếu hồ sơ hợp lệ trả CAN_XAC_THUC_TRUOC. Khi phát hành, fn_xac_nhan_thanh_toan sao chép verified_at và verified_by từ hồ sơ hợp lệ. Nhân viên có quyền ve:xac_thuc tại đúng rạp gọi fn_xac_thuc_ve(p_ma, p_nhan_vien, p_loai_giay_to) sau khi kiểm tra giấy tờ. Vé phải thuộc loại cần xác thực, chưa soát và chưa hủy. Hàm ghi verified_at, verified_by và audit_logs. Gọi lặp giữ nguyên dữ liệu và nhật ký. Hàm chỉ cập nhật vé. fn_soat_ve trả CAN_XAC_THUC nếu vé cần xác thực còn thiếu một trong hai trường. | ticket_types | UC16, UC32, UC33, UC52 |
| BR-07 | Nhãn phim P, K, T13, T16, T18. Nếu có date_of_birth mà chưa đủ tuổi thì chặn đặt. Nếu không có ngày sinh thì yêu cầu xác nhận và ghi age_confirmed_at. Nhãn T13 trở lên phải cảnh báo | không | UC15, UC16, UC32 |
| BR-08 | Áp mã khuyến mãi, voucher và điểm theo điều kiện của đơn. Voucher còn hiệu lực tới han_thanh_toan. Thiếu voucher hoặc điểm sau khi đã thu dẫn đến SYSTEM_ERROR và khoản hoàn. | Cấu hình ưu đãi của đơn | UC18, UC19 |
| BR-09 | Hạng lấy từ nguoi_dung.membership_tier_id, do fn_tinh_hang tính theo chi tiêu thực trả ở các đơn có thời điểm thanh toán trong 12 tháng gần nhất, sau khi trừ khoản hoàn đã hoàn tất. Chọn ngưỡng cao nhất đạt được, tính lại sau thanh toán và sau hoàn tiền thành công. Đổi điểm chỉ thay đổi số dư ví. Điểm cộng mỗi đơn bằng floor(tong_tien × earn_rate / 100 / 1000), dùng hạng trước khi ghi nhận đơn đó. Khi hoàn tiền, bù trừ điểm đã dùng với điểm đã cộng và chỉ thu hồi tối đa số dư. Khoản thiếu được ghi audit theo đơn, không thành nợ điểm. | membership_tiers | UC18, UC29, UC47 |
| BR-10 | Khách gửi yêu cầu hủy khi còn ít nhất 24 giờ trước giờ chiếu, đơn đã thanh toán và chưa có vé đã soát. Quản lý đúng rạp duyệt yêu cầu. Mức hoàn mặc định là 100% số tiền đơn thực trả. Khi duyệt, vé bị hủy và ghế được nhả, yêu cầu DA_DUYET và khoản hoàn REQUESTED. Đơn chỉ chuyển DA_HOAN_TIEN và doanh thu chỉ giảm khi khoản hoàn DONE. Quản lý đúng rạp có thể hủy suất chưa bắt đầu kể cả khi đã có vé soát. Vé đã soát giữ nguyên lịch sử, khoản hoàn có lý do SHOWTIME_CANCELLED. Callback hợp lệ báo đã thu tiền sau hạn giữ tạo refunds ở REQUESTED với reason_code = LATE_CALLBACK, kể cả ghế còn trống. Đơn còn chờ chuyển HET_HAN và nhả các ghế còn đang giữ cho đơn. Đơn đã hết hạn giữ nguyên HET_HAN. Hệ thống không lấy lại ghế hoặc phát hành vé. Giao dịch ghi CHO_DOI_SOAT, callback trả LATE_REFUND. Khi hoàn DONE, đơn quá hạn vẫn là HET_HAN. | 24 giờ, hoàn 100% | UC19, UC25, UC51 |
| BR-11 | fn_callback ghi payment_webhooks ngay khi nhận với processed = false. Phần xử lý chạy trong khối bắt lỗi riêng. Chữ ký hoặc tham chiếu không hợp lệ ghi IGNORED, sai số tiền ghi AMOUNT_MISMATCH, lặp ghi DUPLICATE, thất bại hợp lệ ghi FAILED và thành công ghi CONFIRMED. Lỗi nội bộ hoàn tác phần xử lý, trả ERROR, ghi SQLERRM vào error_message. Kết thúc cập nhật processed = true và process_result. Backend commit cả khi kết quả là ERROR để lưu nhật ký. Callback lặp không phát hành thêm vé. | fn_callback | UC19 |
| BR-12 | Nhân viên có quyền tại rạp của vé được tra vé trước giờ chiếu. Chỉ xác nhận vé còn hiệu lực, đáp ứng yêu cầu xác thực và trong khung từ mốc mở soát đến hết suất. Nếu truyền suất đối chiếu, hàm kiểm tra vé thuộc đúng suất đó. | `soat_ve.mo_truoc_phut = 30` | UC32 |
| BR-13 | booking_code dài 8 ký tự, ngẫu nhiên từ bảng chữ và số không gây nhầm (bỏ O, 0, I, 1), duy nhất, không đoán được theo thứ tự | booking_code_length = 8 | UC20, UC34, UC53 |
| BR-14 | Mật khẩu tối thiểu 8 ký tự. Đăng nhập sai 5 lần thì khóa tạm. OTP hết hạn sau 5 phút, nhập sai tối đa 5 lần, gửi lại tối đa 3 lần | login_max_failures = 5, login_lock_minutes = 15, otp_ttl_minutes = 5, otp_max_attempts = 5, otp_max_resends = 3 | UC01, UC02, UC04 |
| BR-15 | Thu thập dữ liệu cá nhân tối thiểu. Gửi khuyến mãi chỉ khi có consent_at. Không lưu số thẻ, không lưu số giấy tờ. Xóa tài khoản thì ẩn danh, giữ dữ liệu giao dịch | không | UC01, UC52, UC55, UC58 |
| BR-16 | Suất chiếu không được trùng giờ trong cùng phòng, tính cả thời lượng phim và cleaning_minutes. Sửa hoặc hủy suất đã có vé bán phải đi qua UC51 | không | UC37, UC51 |
| BR-17 | Mỗi người dùng hoặc phiên chỉ có một đơn PENDING tại một thời điểm. Tạo đơn mới thì đơn cũ bị CANCELLED và nhả ghế, để không ai giữ ghế hàng loạt | không | UC16, UC21 |

### 6.1 Thuật toán tính giá (BR-05)

- Với mỗi vé, lấy cinema_id của suất, seat_type_id của ghế, format_id của suất, ticket_type_id người mua chọn. Lấy ngày, thứ trong tuần và giờ bắt đầu theo giờ Việt Nam, và xác định ngày đó có trong holidays hay không.

- Lọc price_rules thỏa tất cả: is_active; ngày nằm trong valid_from đến valid_to; mỗi cột cinema_id, seat_type_id, format_id, ticket_type_id bằng giá trị của vé hoặc để NULL; days_of_week NULL hoặc chứa thứ đó; holiday_mode khớp (ANY, ONLY vào ngày lễ, EXCLUDE không vào ngày lễ); giờ chiếu nằm trong time_from đến time_to hoặc để NULL.

- Chọn theo priority, sau đó valid_from và id, cả ba theo thứ tự giảm dần.

- Nếu không có luật khớp, ADULT dùng giá theo loại ghế của suat_chieu. Các loại khác báo THIEU_LUAT_GIA.

- Giá tạm lưu ở ghe_theo_suat.gia_ban khi giữ và chốt ở ve_dien_tu.gia_ve khi phát hành. [Bảng giá mẫu XiTrum](bao-cao-co-so-du-lieu.md#33-lịch-chiếu-loại-vé-giá-và-bắp-nước) ghi các khung giá và phụ thu VIP 5.500đ, chưa xác minh với CGV.

## 7. Vòng đời trạng thái

Các mã dưới đây là mã lưu trong bảng gốc. View tiếng Anh dịch trạng thái để đọc. Các nhánh hoàn được thực hiện qua hàm nghiệp vụ.

### 7.1 Đơn đặt vé (don_dat_ve.trang_thai)

| Từ | Sự kiện | Đến |
| --- | --- | --- |
| Tạo đơn | Giữ ghế thành công | CHO_THANH_TOAN |
| CHO_THANH_TOAN | Thanh toán hợp lệ trong hạn, đủ ưu đãi | DA_THANH_TOAN |
| CHO_THANH_TOAN | Hết hạn giữ, hoặc đã thu nhưng thiếu ưu đãi | HET_HAN |
| CHO_THANH_TOAN | Hủy đơn chờ hoặc tạo đơn chờ thay thế | DA_HUY |
| DA_THANH_TOAN | Gửi hoặc duyệt yêu cầu hủy, khoản hoàn chưa DONE | DA_THANH_TOAN |
| DA_THANH_TOAN | Khoản hoàn hợp lệ DONE | DA_HOAN_TIEN |
| DA_THANH_TOAN | Hủy đơn không có tiền thực trả theo điều kiện của luồng | DA_HUY |
| HET_HAN | Hoàn do thanh toán đến muộn hoặc lỗi ưu đãi DONE | HET_HAN |

Mặc định UC25 là gửi trước ít nhất 24 giờ, quản lý duyệt, hoàn 100% số tiền thực trả. Trạng thái DA_DUYET nằm ở yeu_cau_huy_ve.

### 7.2 Ghế trong suất (ghe_theo_suat.trang_thai)

| Từ | Sự kiện | Đến |
| --- | --- | --- |
| TRONG | Giữ ghế | DANG_GIU |
| DANG_GIU | Hết hạn hoặc hủy đơn chờ | TRONG |
| DANG_GIU | Đơn được xác nhận đã thanh toán | DA_BAN |
| DA_BAN | Hủy vé và nhả ghế của suất còn bán được | TRONG |
| TRONG | Ghế ngừng hoạt động | BAO_TRI |
| BAO_TRI | Ghế hoạt động trở lại | TRONG |

### 7.3 Vé (ve_dien_tu.trang_thai)

| Từ | Sự kiện | Đến |
| --- | --- | --- |
| Phát hành | Đơn được xác nhận | CHUA_SU_DUNG |
| CHUA_SU_DUNG | Nhân viên xác nhận vào rạp và `fn_soat_ve` ghi thời điểm, người soát | DA_SOAT |
| CHUA_SU_DUNG | Duyệt hủy vé hoặc hủy suất | DA_HUY |
| DA_SOAT | Quản lý hủy suất. Lưu thời điểm và nhân viên đã soát | DA_SOAT |

### 7.4 Thanh toán (giao_dich_thanh_toan) và hoàn tiền (refunds)

| Đối tượng | Từ | Đến | Điều kiện |
| --- | --- | --- | --- |
| Giao dịch | Khởi tạo | CHO_XU_LY | Đăng ký lần thanh toán |
| Giao dịch | CHO_XU_LY | THANH_CONG | Đã thu trong hạn và đủ ưu đãi |
| Giao dịch | CHO_XU_LY | THAT_BAI | Callback thất bại hợp lệ |
| Giao dịch | Ghi nhận đã thu | CHO_DOI_SOAT | Đã thu sau hạn giữ hoặc ưu đãi không đủ |
| Khoản hoàn | Khởi tạo | REQUESTED | Hàm nghiệp vụ tạo yêu cầu |
| Khoản hoàn | REQUESTED | PROCESSING, DONE hoặc FAILED | Xử lý hoặc đã biết kết quả |
| Khoản hoàn | PROCESSING | DONE hoặc FAILED | Nhận kết quả |
| Khoản hoàn | FAILED | PROCESSING hoặc DONE | Thử lại hoặc đã xác nhận hoàn |

Máy trạng thái refunds cho phép REQUESTED → PROCESSING, DONE hoặc FAILED. PROCESSING → DONE hoặc FAILED. FAILED → PROCESSING hoặc DONE. DONE là trạng thái cuối, gọi DONE lặp qua fn_cap_nhat_hoan giữ nguyên kết quả. Chuyển sai báo SAI_TRANG_THAI_HOAN. Xác nhận DONE cần mã tham chiếu hoàn. Worker gọi cổng ngoài transaction SQL. Lần thử thanh toán mới dùng mã tham chiếu mới.

### 7.5 Suất chiếu (suat_chieu.trang_thai)

| Sự kiện | Mã gốc |
| --- | --- |
| Bản nháp | NHAP |
| Suất có thể mở bán theo điều kiện thời gian | MO_BAN |
| Quản lý đóng suất | CLOSED |
| Rạp hủy suất | DA_HUY |

## 8. Yêu cầu phi chức năng

Sáu nhóm yêu cầu dưới đây ảnh hưởng trực tiếp đến cách viết code. Chưa có mục tiêu định lượng về tải (số người dùng đồng thời, thời gian phản hồi); nhóm cần điền ở mục 9.

| Nhóm | Yêu cầu | Cách đáp ứng |
| --- | --- | --- |
| Đồng thời | Một ghế trong một suất chỉ bán một lần | fn_tao_don khóa dòng ghế, unique index trên ve_dien_tu bảo vệ vé còn hiệu lực. |
| Hiệu năng | Lọc lịch theo ngày và giảm tranh chấp khóa | Backend lập lịch gọi fn_nha_ghe_het_han() mỗi 30–60 giây trong transaction riêng hoặc dùng pg_cron nếu môi trường đã bật. Hàm dùng FOR UPDATE SKIP LOCKED, tối đa 100 đơn và 500 ghế mỗi lượt. Ghế quá hạn được coi là trống và có thể giữ lại ngay khi đặt đơn. fn_tao_don không chạy dọn theo lô. Lịch chiếu dùng fn_lich_chieu(p_tu, p_den, p_rap) lọc trước theo khoảng ngày bao gồm hai đầu theo giờ Việt Nam và theo rạp tùy chọn, rồi đếm ghế bằng LATERAL. Báo cáo doanh thu dùng hàm này. v_lich_chieu được giữ để tương thích và đã đánh dấu deprecated. |
| Bảo mật | Bảo vệ tài khoản, thanh toán và vé | API soát vé lấy nhân viên từ phiên đăng nhập và kiểm tra quyền cùng phạm vi rạp. QR chứa UUID, điều kiện sử dụng được kiểm tra trên máy chủ và lưu trong CSDL. Yêu cầu triển khai gồm băm mật khẩu và OTP, HTTPS, thanh toán qua cổng không lưu dữ liệu thẻ, chống brute-force (BR-14), giới hạn tần suất gọi API, ký số QR và xác minh chữ ký callback. |
| Quyền riêng tư | Tôn trọng dữ liệu cá nhân | Theo BR-15; mã hóa trường nhạy cảm khi cần; không ghi dữ liệu cá nhân vào log ứng dụng |
| Tương thích | Dùng tốt trên điện thoại | Giao diện responsive, ưu tiên sơ đồ ghế cảm ứng |
| Khả dụng và vận hành | Lưu vết tiền đã thu và yêu cầu hoàn | Backend đối soát và xử lý hàng đợi hoàn. CSDL lưu payment_webhooks và audit_logs. |
| Thời gian | Không lệch múi giờ | Lưu UTC, hiển thị UTC+7. Khung giờ giá (price_rules.time_from) hiểu theo giờ Việt Nam |
| Ngôn ngữ | Tiếng Việt mặc định; tiếng Anh là P2 | Tách chuỗi hiển thị khỏi code ngay từ đầu |

## 9. Đối chiếu thực tế và câu hỏi mở

Bảng đối chiếu tách nguồn tham khảo trong bản trước khỏi mặc định triển khai của XiTrum. Các mục nêu là mẫu chỉ áp dụng cho đồ án.

| Chủ đề | Bản thiết kế đầu | Thực tế | Quyết định trong tài liệu | Nguồn |
| --- | --- | --- | --- | --- |
| Hủy, hoàn vé | Tự hủy 2–4 giờ | Chính sách CGV chưa kiểm chứng | Khách gửi yêu cầu hủy khi còn ít nhất 24 giờ trước giờ chiếu, đơn đã thanh toán và chưa có vé đã soát. Quản lý đúng rạp duyệt yêu cầu. Mức hoàn mặc định là 100% số tiền đơn thực trả. Khi duyệt, vé bị hủy và ghế được nhả, yêu cầu DA_DUYET và khoản hoàn REQUESTED. Đơn chỉ chuyển DA_HOAN_TIEN và doanh thu chỉ giảm khi khoản hoàn DONE. | Quyết định XiTrum, BR-10 |
| Giá theo đối tượng và thời gian | Giá theo ghế và khung giờ | Giá thực tế từng rạp cần xác minh | U23, STUDENT, CHILD, SENIOR và giá mẫu theo khung giờ | db/seeds/sample_price_rules.sql |
| Phụ thu ghế VIP | Giá theo seat_types | Chưa kiểm chứng biểu giá CGV | 5.500đ trong bộ giá mẫu 2D | db/seeds/sample_price_rules.sql |
| Xuất trình giấy tờ | Không mô tả | Tài liệu bản trước có nguồn thứ cấp. Điều kiện thực tế cần kiểm chứng | Theo BR-06 và UC52 | Migration V002 |
| Nhận vé tại rạp | QR gửi qua email, SMS | Bản trước dẫn hướng dẫn nhận vé qua kiosk hoặc mã lấy vé | UC53, UC34, booking_code | [FPT Shop, cách lấy vé CGV](https://fptshop.com.vn/tin-tuc/thu-thuat/cach-lay-ve-xem-phim-khi-dat-online-cgv-198118); [MoMo, Galaxy Tân Bình](https://momo.vn/cinema/rap/galaxy-cinema/galaxy-tan-binh-145) |
| Kênh đặt vé | Website của hệ thống | Kênh đối tác là thông tin tham khảo | don_dat_ve.kenh_ban dùng ONLINE và TAI_QUAY | Migration V001 |

Cần đối chiếu với nguồn chính thức của CGV về chính sách hủy và hoàn vé, cách tính hạng thành viên (chu kỳ, ngưỡng, tỷ lệ tích điểm), và thời gian giữ ghế của các rạp lớn. Các giá mẫu, chính sách và cấu hình ở đây mô tả XiTrum.

### 9.1 Câu hỏi mở cần nhóm xác nhận

Các quyết định về thời hạn gửi yêu cầu hủy, callback đến muộn, U23 và hạng 12 tháng đã được ghi ở §6 và §7. Các câu hỏi sau tiếp tục mở.

- ☐ Đặt vé không đăng nhập (UC22) làm ở P0 hay P1? Đề xuất P1, cơ sở dữ liệu đã hỗ trợ sẵn.

- ☐ CGV có cho hủy, đổi hoặc hoàn vé đã thanh toán không? Cần xác minh theo kênh mua và loại vé. Quy tắc XiTrum áp dụng theo BR-10.

- ☐ Điều kiện ưu đãi, giấy tờ, giá và phụ thu ghế theo kênh của CGV hiện ra sao?

- ☐ Ngưỡng tuổi trẻ em và người cao tuổi tại CGV theo chính sách hiện hành là bao nhiêu?

- ☐ Hoàn vé do sự cố tại quầy cần Manager duyệt không? Đề xuất có.

- ☐ Dời suất chiếu: hoàn tiền hay chuyển vé sang suất mới? Đề xuất hoàn tiền ở P0, chuyển vé ở P2.

- ☐ Các rạp lớn giữ ghế bao lâu trên từng kênh đặt? XiTrum giữ 5 phút.

- ☐ CGV dùng chu kỳ, ngưỡng chi tiêu, tỷ lệ tích điểm và quy tắc hạ hạng nào? XiTrum dùng 12 tháng và ngưỡng mẫu.

- ☐ Quy tắc không để lẻ một ghế (BR-04) có bật không? Đề xuất tắt.

- ☐ Cổng thanh toán và nhà cung cấp SMS, email đầu tiên sẽ tích hợp là gì?

- ☐ Có làm hóa đơn điện tử (UC59) trong đồ án không? Đề xuất không, chỉ lưu thông tin.

- ☐ Mục tiêu tải: số người dùng đồng thời và thời gian phản hồi mong muốn.

## 10. Phụ lục: ánh xạ use case sang bảng và API gợi ý

Endpoint trong phụ lục là gợi ý thiết kế, trừ dòng ghi rõ API đã triển khai. Các view tiếng Anh trong bảng ánh xạ dùng để đọc. Ghi dữ liệu qua hàm nghiệp vụ hoặc bảng gốc theo quyền được cấp. Các bảng vật lý có tên tiếng Anh như ticket_types, price_rules, membership_tiers, customer_verifications, payment_webhooks và refunds giữ nguyên tên.

| UC | Bảng chính | Endpoint gợi ý |
| --- | --- | --- |
| UC01 | users, otp_codes | POST /auth/register, POST /auth/verify-otp |
| UC02 | users, social_accounts | POST /auth/login |
| UC03 | (phiên) | POST /auth/logout |
| UC04 | users, otp_codes | POST /auth/forgot-password, POST /auth/reset-password |
| UC05, UC06 | users | GET, PUT /me, PUT /me/password |
| UC07 | saved_payment_methods | GET, POST, DELETE /me/payment-methods |
| UC08–UC11 | movies, genres, movie_genres, people, movie_people, reviews | GET /movies, GET /movies/{slug} |
| UC12 | cinemas, cities, auditoriums, formats | GET /cinemas, GET /cinemas/{id} |
| UC13 | fn_lich_chieu, suat_chieu, ghe_theo_suat | GET /showtimes?movieId&cinemaId&cityId&date |
| UC14 | news, banners | GET /news, GET /banners |
| UC15, UC16 | showtimes, showtime_seats, seats, ticket_types, price_rules, bookings | GET /showtimes/{id}/seats, POST /bookings |
| UC17 | products, booking_products | GET /cinemas/{id}/products, PUT /bookings/{id}/products |
| UC18 | promotions, vouchers, users | POST /bookings/{id}/discounts |
| UC19 | fn_callback, fn_xac_nhan_thanh_toan, giao_dich_thanh_toan, payment_webhooks, refunds, ve_dien_tu | POST /bookings/{id}/pay, POST /payments/{provider}/callback, GET /payments/{provider}/return |
| UC20, UC24 | tickets, notifications | GET /me/bookings/{id}/tickets |
| UC21 | fn_tao_don, fn_nha_ghe_het_han, ghe_theo_suat và don_dat_ve | Tác vụ nội bộ |
| UC22 | bookings, otp_codes, showtime_seats | POST /guest/otp, các endpoint /bookings kèm session_id |
| UC23 | bookings | GET /me/bookings |
| UC25 | fn_gui_yeu_cau_huy, fn_duyet_yeu_cau_huy, fn_cap_nhat_hoan, yeu_cau_huy_ve, refunds | POST /me/bookings/{id}/cancel |
| UC26, UC27 | ve_dien_tu, ghe_theo_suat, don_dat_ve | POST /me/bookings/{id}/change-showtime, POST /me/tickets/{id}/share |
| UC28 | reviews, movies | POST /movies/{id}/reviews |
| UC29 | fn_tinh_hang, nguoi_dung, membership_tiers, lich_su_diem | GET /me/loyalty |
| UC30, UC58 | notifications, notification_preferences | GET /me/notifications, PUT /me/notification-preferences |
| UC31 | feedbacks | POST /feedbacks |
| UC32 | `ve_dien_tu`, `suat_chieu`, `phan_cong_nv`, `chi_tiet_combo`, `fn_soat_ve` | Đã triển khai `POST /api/tv2/staff/lookup` và `POST /api/tv2/staff/check-in` |
| UC33 | bookings, tickets, payments | POST /staff/bookings |
| UC34, UC53 | bookings, tickets, booking_products | GET /staff/bookings?code=&phone=, GET /bookings/lookup?code=&phone= |
| UC35 | tickets, refunds, payments | POST /staff/bookings/{id}/incidents |
| UC36 | auditoriums, seats | /manager/auditoriums |
| UC37 | showtimes, showtime_seats | /manager/showtimes |
| UC38, UC56 | price_rules, ticket_types, holidays | /manager/price-rules, /manager/ticket-types, /manager/holidays |
| UC39 | products, combo_items | /manager/products |
| UC40, UC48 | bookings, tickets, showtime_seats | GET /manager/reports, GET /admin/reports |
| UC41 | cinema_staff, users | /manager/staff |
| UC42, UC43 | movies, people, cinemas, cities | /admin/movies, /admin/cinemas |
| UC44 | users, roles | /admin/users |
| UC45, UC57 | promotions, membership_tiers, vouchers | /admin/promotions, /admin/vouchers |
| UC46 | news, banners | /admin/news, /admin/banners |
| UC47 | don_dat_ve, refunds, giao_dich_thanh_toan | /admin/bookings, /admin/refunds |
| UC49 | system_settings (đọc), cau_hinh_he_thong (ghi) | /admin/settings |
| UC50 | audit_logs | GET /admin/audit-logs |
| UC51 | fn_huy_suat, suat_chieu, don_dat_ve, ve_dien_tu, refunds, notifications | POST /manager/showtimes/{id}/cancel |
| UC52 | fn_xac_thuc_ve, ve_dien_tu, customer_verifications, audit_logs | POST /staff/tickets/{id}/verify |
| UC54 | booking_products | POST /staff/bookings/{id}/claim-products |
| UC55 | users và các bảng liên quan | DELETE /me |
| UC59 | bookings | PUT /bookings/{id}/invoice |

### 10.1 Ánh xạ view tiếng Anh sang bảng gốc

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

## Thay đổi so với bản trước

| Vị trí trong báo cáo | Nội dung cập nhật |
| --- | --- |
| §1; §1.2–1.3; §2.2 | Xác định nguồn đối chiếu, phân biệt view/bảng gốc và ghi rõ phạm vi quyền của nhân viên. |
| §2.2, ma trận quyền | Bổ sung quyền gửi, duyệt yêu cầu hủy và xác thực vé. |
| §3, UC25, UC29, UC52, UC56 | Cập nhật danh mục hủy vé, ví điểm, U23 và đối tượng xác thực. Giữ phân loại ưu tiên gốc. |
| §4.2, UC13, UC15–UC16 và UC21 | Đọc lịch bằng hàm mới, thêm điều kiện theo loại vé và giữ ghế 5 phút. |
| §4.2, UC17–UC19 | Cập nhật đường ghi, điều kiện voucher và toàn bộ các nhánh callback. |
| §4.3, UC25 | Chuyển luồng tự hủy thành yêu cầu trước ít nhất 24 giờ, quản lý rạp duyệt và chờ hoàn DONE. |
| §4.4, UC29 | Ghi cửa sổ 12 tháng, công thức earn_rate và vai trò ví điểm. |
| §5.1, UC32, UC33, UC35, UC52 | Nêu kiểm tra hai trường xác thực, quyền theo rạp và hành vi tại quầy. |
| §5.2–5.4, UC38, UC56, UC51, UC47, UC49 và UC40 | Áp luật giá thực tế trong code, tách duyệt hủy và hoàn tiền xong, cập nhật xử lý khi hủy suất. |
| §6, BR-01, BR-05, BR-06, BR-08 đến BR-12; §6.1 | Đồng bộ cấu hình và cách xử lý nghiệp vụ với hàm hiện hành. |
| §7.1–7.5, vòng đời | Dùng mã gốc, phân biệt duyệt hủy với khoản hoàn DONE, thêm giao dịch chờ đối soát và đủ chuyển trạng thái refunds. |
| §8, đồng thời, hiệu năng và vận hành | Thay đề xuất Redis/partition bằng luồng hiện có và trách nhiệm triển khai lịch. |
| §9 và §9.1, đối chiếu thực tế và câu hỏi mở | Chuyển các quyết định XiTrum đã chốt ra khỏi câu hỏi nội bộ, giữ các điểm CGV chưa kiểm chứng. |
| §10 và §10.1, phụ lục dữ liệu | Thêm ánh xạ 19 view, giải nghĩa đường ghi và cập nhật các UC dùng hàm hiện có. |
| §5.2, UC37 | Dùng bảng suất và ghế gốc, phân biệt thời gian phim với thời gian dọn phòng. |
| §2.1–2.2, §4.1, UC54, UC55 | Đồng bộ mã vai trò, trường tài khoản và tên bảng gốc khi ghi. Duy trì UC54 và UC55 dưới dạng thiết kế. |
| §4.2, UC15–UC16, UC19; §5.1, UC32–UC33 | Đồng bộ mã trạng thái gốc, làm rõ xác thực sau phát hành tại quầy và nhả phần ghế còn thuộc đơn trong luồng callback muộn. |
| §4.3, UC25; §5.2 và §5.4, UC36, UC51; §6.1; §9; §10 | Bổ sung trạng thái duyệt, chuẩn hóa tên gốc trong mô tả và phụ lục, dẫn bảng giá mẫu và ghi rõ nguồn đối chiếu nhận vé là bản trước. |
| V007 · §5.2 UC51, §6 BR-10 và §7.3 | Cho quản lý đúng rạp hủy suất chưa bắt đầu dù đã có vé soát. Giữ lịch sử soát và ghi rõ điều kiện hủy do khách yêu cầu. |
| V007 · §4.4 UC29, §5.3 UC47 và §6 BR-09 | Ghi nhận hoàn tiền khi ví thiếu điểm, thu hồi tối đa số dư và ghi audit phần thiếu. Làm rõ hành vi khi gọi DONE lặp. |
| §3 UC32, §4.2 UC20 và UC53, §4.4 UC24 | Cập nhật đường mở QR trong Vé của tôi, điều kiện hiển thị và phạm vi các kênh nhận vé trong thiết kế. |
| §5.1 UC32, §6 BR-12 và §7.3 | Mô tả tra vé và xác nhận vào rạp, khung giờ cấu hình, phân quyền, kiểm tra xác thực, ghi nhận và quét lại. |
| §8 và §10 | Ghi QR dạng UUID, phân biệt yêu cầu ký số và ghi hai API Soát vé đã triển khai. |
