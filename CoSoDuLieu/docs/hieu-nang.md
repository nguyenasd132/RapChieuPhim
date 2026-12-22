# Hiệu năng truy vấn PostgreSQL 16

## Kết quả đo V004 → V005

Cùng một CSDL thử nghiệm trên PostgreSQL 16.16, nạp dữ liệu demo rồi chạy `db/tests/perf_seed.sql` một lần. Seed thêm 100.000 suất, 3.000.000 ghế theo suất và 20.000 đơn đã bán. CSDL đo có tổng cộng 100.220 suất và 3.021.000 ghế theo suất.

Ngày lọc là **11/05/2030**, tất cả rạp. Mỗi truy vấn làm nóng một lần rồi đo ba lần bằng `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)`. Cả hai phía dùng `jit=off`. Bảng dùng trung vị `Execution Time` và số block shared hit của các lần đo sau làm nóng. Mỗi lần đo trong bảng có 0 shared read.

| Truy vấn | Dòng kết quả | V004 (ms) | V005 (ms) | Nhanh hơn | Shared hit V004 → V005 |
|---|---:|---:|---:|---:|---:|
| Lịch chiếu theo ngày | 120 | 30,293 | 1,984 | 15,27 lần | 2.382 → 614 |
| Báo cáo doanh thu theo ngày | 6 | 158,041 | 81,233 | 1,95 lần | 5.241 → 3.250 |

Kết quả mỗi truy vấn được chuyển sang JSON, sắp xếp và so sánh checksum. Trước và sau trùng nhau ở cả hai truy vấn. Trên chính bộ dữ liệu này, kế hoạch cũ đã dùng chỉ mục ghế theo suất nhưng quét tuần tự bảng suất để lọc biểu thức ngày địa phương. Kế hoạch mới dùng `ix_suat_chieu_ngay` cho khoảng `gio_bat_dau` và LATERAL đếm ghế của 120 suất đã lọc. Báo cáo doanh thu vẫn có một nhánh quét bảng suất khi đọc `v_doanh_thu_don`.

| Truy vấn | Thời gian từng lần V004 (ms) | Thời gian từng lần V005 (ms) |
|---|---|---|
| Lịch chiếu | 35,955 · 30,293 · 28,329 | 1,984 · 2,216 · 1,916 |
| Doanh thu | 158,041 · 160,649 · 148,124 | 80,420 · 89,484 · 81,233 |

## Lặp phép đo

Chuẩn bị CSDL riêng với các migration V001–V004 rồi nạp `dev_seed.sql`. Từ `CoSoDuLieu`, nạp bộ dữ liệu lớn bằng psql cho CSDL benchmark. Script đã gọi `ANALYZE` sau khi nạp.

```sh
psql -X -v ON_ERROR_STOP=1 "$DATABASE_URL" -f db/tests/perf_seed.sql
```

Kế hoạch trước nâng cấp.

```sql
SET jit=off;
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM v_lich_chieu
WHERE ngay_chieu=date '2030-05-11' ORDER BY gio_bat_dau,ma_suat;
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM fn_bao_cao_doanh_thu(date '2030-05-11',date '2030-05-11');
```

Áp dụng V005 trên cùng CSDL, chạy `ANALYZE` rồi đo lại.

```sql
SET jit=off;
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM fn_lich_chieu(date '2030-05-11',date '2030-05-11')
ORDER BY gio_bat_dau,ma_suat;
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM fn_bao_cao_doanh_thu(date '2030-05-11',date '2030-05-11');
```

## Kế hoạch partition audit_logs

Nếu dung lượng nhật ký hoặc truy vấn theo thời gian trở thành điểm nghẽn, có thể partition RANGE theo `ngay_tao` từng tháng. Tạo trước partition cho tháng tiếp theo, có partition mặc định cho thời điểm ngoài khoảng, và đặt chỉ mục theo thời gian và thực thể trên từng partition. PostgreSQL yêu cầu khóa chính hoặc unique toàn bảng partition chứa cột partition. Cần kiểm tra truy vấn phụ thuộc ID, khóa ngoại và quy trình sao lưu trước khi chọn khóa tổng hợp `(ngay_tao, id)`. Di chuyển lịch sử theo lô, đối chiếu số dòng và kiểm tra chặn sửa/xóa trên từng partition trước khi chuyển ghi. Chính sách lưu trữ và xóa partition cần được nhóm chốt trước khi thực hiện.
