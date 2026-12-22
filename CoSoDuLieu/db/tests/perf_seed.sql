\set ON_ERROR_STOP on
BEGIN;
SET LOCAL timezone = 'Asia/Ho_Chi_Minh';

-- Dữ liệu tổng hợp để benchmark. Các giá dưới đây là giá mẫu, dành cho XiTrum, chưa xác minh theo biểu giá thực tế.
-- Chạy một lần sau dev_seed trên CSDL thử nghiệm riêng.
INSERT INTO phong_chieu(ma_rap,ten_phong,loai_phong,suc_chua)
SELECT r.ma_rap,'PERF-'||room.no,'2D',30
FROM (SELECT ma_rap,row_number() OVER (ORDER BY ma_rap) AS no FROM rap_chieu_phim) r
JOIN generate_series(1,20) AS room(no) ON r.no=1+(room.no-1)%3;

INSERT INTO ghe(ma_phong,hang_ghe,so_ghe,loai_ghe)
SELECT p.ma_phong,chr(65+row_no),seat_no,'THUONG'
FROM phong_chieu p CROSS JOIN generate_series(0,2) row_no
CROSS JOIN generate_series(1,10) seat_no
WHERE p.ten_phong LIKE 'PERF-%';

WITH titles AS (
    SELECT fd.ma_phim,fd.ma_dinh_dang,row_number() OVER (ORDER BY fd.ma_phim,fd.ma_dinh_dang) AS no,
           count(*) OVER () AS total
    FROM phim_dinh_dang fd
    JOIN phim p USING(ma_phim)
    WHERE p.thoi_luong<=225
)
INSERT INTO suat_chieu(ma_phim,ma_phong,ma_dinh_dang,gio_bat_dau,gia_thuong,gia_vip,gia_sweetbox)
SELECT f.ma_phim,p.ma_phong,f.ma_dinh_dang,
       timestamptz '2030-01-01 08:00:00+07'+slot.no*interval '4 hours',80000,85500,100000
FROM phong_chieu p CROSS JOIN generate_series(0,4999) slot(no)
JOIN titles f ON f.no=1+slot.no%f.total
WHERE p.ten_phong LIKE 'PERF-%';

-- Đơn đã bán của 1/5 số suất để benchmark doanh thu và tỷ lệ lấp đầy.
INSERT INTO don_dat_ve(so_don,ma_dat_cho,kenh_ban,ma_nguoi_dung,ma_suat,tien_ve,tong_tien,
    han_thanh_toan,trang_thai,ngay_dat,ngay_thanh_toan)
SELECT 'PERF-'||s.ma_suat,'PERF-'||s.ma_suat,'ONLINE',
       (SELECT ma_nguoi_dung FROM nguoi_dung WHERE email='khach.demo@example.com'),s.ma_suat,80000,80000,
       s.gio_bat_dau-interval '30 minutes','DA_THANH_TOAN',
       s.gio_bat_dau-interval '35 minutes',s.gio_bat_dau-interval '33 minutes'
FROM suat_chieu s JOIN phong_chieu p USING(ma_phong)
WHERE p.ten_phong LIKE 'PERF-%' AND mod(extract(epoch FROM (s.gio_bat_dau-timestamptz '2030-01-01 08:00:00+07'))::bigint,72000)=0;

INSERT INTO giao_dich_thanh_toan(ma_don,ma_tham_chieu,phuong_thuc,so_tien,trang_thai,thoi_gian_xac_nhan)
SELECT d.ma_don,d.so_don,'MOMO',d.tong_tien,'THANH_CONG',d.ngay_thanh_toan
FROM don_dat_ve d WHERE d.so_don LIKE 'PERF-%';

UPDATE ghe_theo_suat gs SET trang_thai='DA_BAN',ma_don_giu=d.ma_don
FROM don_dat_ve d JOIN suat_chieu s USING(ma_suat) JOIN ghe g USING(ma_phong)
WHERE d.so_don LIKE 'PERF-%' AND g.hang_ghe='A' AND g.so_ghe=1
  AND gs.ma_suat=d.ma_suat AND gs.ma_ghe=g.ma_ghe;

INSERT INTO ve_dien_tu(so_ve,ma_don,ma_suat,ma_ghe,loai_ghe,gia_ve,ticket_type_id)
SELECT d.so_don,d.ma_don,gs.ma_suat,gs.ma_ghe,'THUONG',80000,
       (SELECT id FROM ticket_types WHERE code='ADULT')
FROM don_dat_ve d JOIN ghe_theo_suat gs ON gs.ma_don_giu=d.ma_don
WHERE d.so_don LIKE 'PERF-%';

COMMIT;
ANALYZE;
