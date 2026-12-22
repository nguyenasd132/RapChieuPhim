# Quy ước đặt tên CSDL XiTrum

- Bảng và cột mới dùng tiếng Việt không dấu, viết `snake_case`. Các tên hiện có được giữ để tương thích.
- Khóa chính và khóa ngoại dùng `ma_<doi_tuong>`. Dành tiền tố `ma_` cho khóa. Mã chữ nghiệp vụ dùng `_code`. Các mã chữ cũ bắt đầu bằng `ma_` cần ghi chú ý nghĩa, chẳng hạn `ma_dat_cho` là mã hiển thị cho khách.
- Cột thời gian mới có hậu tố `_at`. Dùng `timestamptz` cho thời điểm và `date` cho ngày lịch. Khi hai cột cũ có nghĩa gần nhau, đọc COMMENT của cột để biết nguồn chuẩn.
- Trạng thái ở bảng gốc dùng UPPER_SNAKE tiếng Việt không dấu, như `CHO_THANH_TOAN` và `DA_THANH_TOAN`. Mã lịch sử và trạng thái dịch trong view tiếng Anh theo hợp đồng hiện có.

| Tiền tố | Đối tượng | Ví dụ |
|---|---|---|
| `ck_` | CHECK | `ck_don_dat_ve_tong_tien` |
| `uq_` | UNIQUE và unique index | `uq_ve_hieu_luc_ghe_suat` |
| `fk_` | Khóa ngoại | `fk_ve_dien_tu_ma_don` |
| `ix_` | Index thường | `ix_suat_chieu_ngay` |
| `trg_` | Trigger | `trg_ca_lam` |
| `fn_` | Hàm | `fn_tao_yeu_cau_hoan` |
| `v_` | View tiếng Việt | `v_doanh_thu_don` |

Tên khóa chính và ràng buộc loại trừ hiện có tiếp tục theo quy ước cũ. Khi tham chiếu ràng buộc từ API, dùng SQLSTATE khi phù hợp. Lỗi nghiệp vụ gọi `fn_loi(ma_loi, thong_bao)`. API đọc mã ở trường DETAIL và tra `ma_loi.http_status`. MESSAGE vẫn bắt đầu bằng mã để các trình đọc cũ hoạt động.

## View tương thích tiếng Anh

Các view dưới đây dùng để đọc. Ghi dữ liệu qua hàm nghiệp vụ hoặc bảng gốc.

| View | Bảng gốc chính |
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

View `users` chỉ cung cấp các trường hồ sơ được xuất ra theo hợp đồng của view. Xác thực mật khẩu dùng dữ liệu trong `nguoi_dung` theo quyền truy cập của backend.
