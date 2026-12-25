-- =====================================================================
--  Dữ liệu mẫu (chạy sau khi áp dụng V001)
--  Lịch chiếu sinh theo ngày chạy script: từ hôm nay - 3 ngày đến hôm nay + 6 ngày,
--  nên nạp lại lúc nào cũng có suất sắp chiếu để demo.
--  Mật khẩu mọi tài khoản mẫu: XiTrum@12345 (bcrypt).
-- =====================================================================

BEGIN;
SET LOCAL search_path = public;
SET LOCAL timezone = 'Asia/Ho_Chi_Minh';
\ir ../tests/support/clock.sql
SELECT setseed(0.2026);

-- ---------------------------------------------------------------------
-- Cấu hình
-- Giá vé, ngưỡng hạng và tỷ lệ tích điểm là số mẫu, dành cho XiTrum, chưa xác minh theo biểu giá thực tế.
-- ---------------------------------------------------------------------
INSERT INTO cau_hinh_he_thong (khoa, gia_tri, mo_ta) VALUES
('dat_ve',          '{"giu_ghe_phut":5,"so_ghe_toi_da":8}', 'Giữ ghế 5 phút; tối đa 8 ghế/đơn'),
('hoan_ve',         '{"truoc_gio_chieu_phut":1440,"ty_le_hoan_phan_tram":100,"can_quan_ly_duyet":true}',
                    'Hủy vé trước giờ chiếu tối thiểu 24 giờ (1440 phút), hoàn 100%, quản lý duyệt. Nhóm chốt mức khác thì sửa truoc_gio_chieu_phut'),
('lich_chieu',      '{"don_phong_phut":15}', 'Khoảng dọn phòng giữa 2 suất cùng phòng'),
('soat_ve',         '{"mo_truoc_phut":30}', 'Cho kiểm tra vé từ 30 phút trước giờ chiếu đến hết suất'),
('tich_diem',       '{"diem_chao_mung":50}', 'Điểm chào mừng khi đăng ký'),
('kho_s3',          '{"endpoint":"http://localhost:9000","bucket_cong_khai":"xitrum-media","bucket_rieng":"xitrum-private","presign_giay":900,"force_path_style":true}',
                    'Kho S3 (RustFS): bucket công khai cho poster/combo, bucket riêng cho ảnh khiếu nại, ảnh đại diện');

-- ---------------------------------------------------------------------
INSERT INTO cau_hinh_he_thong(khoa,gia_tri) VALUES
    ('block_single_seat_gap','false'),('max_points_percent','50'),('points_to_vnd','1000'),
    ('sales_close_minutes_before_start','0'),('booking_code_length','8'),('login_max_failures','5'),
    ('login_lock_minutes','15'),('otp_ttl_minutes','5'),('otp_max_attempts','5'),('otp_max_resends','3'),
    ('reconcile_interval_minutes','5'),('reminder_minutes_before','120')
ON CONFLICT DO NOTHING;

-- Vai trò & quyền (mã quyền API dùng cho middleware phân quyền)
-- ---------------------------------------------------------------------
INSERT INTO vai_tro (ma_vai_tro, ten_vai_tro, quyen) VALUES
('KHACH_HANG', 'Khách hàng', '["phim:xem","lich_chieu:xem","ve:dat_online","thanh_toan:tao","ve:xem_cua_toi","ve:yeu_cau_huy","khieu_nai:gui","tai_khoan:sua"]'),
('NHAN_VIEN_BAN_VE', 'Nhân viên bán vé', '["phim:xem","lich_chieu:xem","ca:mo","ca:chot","ve:ban_tai_quay","ve:tra_cuu","ve:in","ve:kiem_tra","ve:xac_thuc"]'),
('QUAN_LY_CA', 'Quản lý ca (Trưởng ca)', '["phim:xem","lich_chieu:xem","ca:mo","ca:chot","ca:doi_soat_tat_ca","ca:duyet_chot","su_co:ghi_nhan","ve:ban_tai_quay","ve:tra_cuu","ve:in","ve:kiem_tra","ve:xac_thuc"]'),
('QUAN_LY_RAP', 'Quản lý rạp', '["phim:xem","lich_chieu:xem","phim:quan_ly","phong:quan_ly","lich_chieu:quan_ly","khuyen_mai:quan_ly","doanh_thu:xem","khieu_nai:duyet","hoan_ve:duyet","nhan_vien:quan_ly","ve:tra_cuu"]')
ON CONFLICT (ma_vai_tro) DO NOTHING;

-- ---------------------------------------------------------------------
INSERT INTO vai_tro VALUES ('ADMIN','Quản trị hệ thống',
    '["he_thong:quan_ly","nguoi_dung:quan_ly","doanh_thu:xem","nhat_ky:xem"]');
INSERT INTO membership_tiers(name,min_spending,earn_rate,sort_order) VALUES
    ('Standard',0,5,1),('Silver',1000000,5,2),('Gold',3000000,5,3),('Platinum',5000000,5,4);
INSERT INTO ticket_types(code,name,requires_verification,online_allowed,min_age,max_age,sort_order) VALUES
    ('ADULT','Người lớn',false,true,NULL,NULL,1),
    ('U22','Thành viên U22 (≤ 22 tuổi)',true,true,12,22,2),
    ('STUDENT','Học sinh, sinh viên',true,true,NULL,NULL,3),
    ('CHILD','Trẻ em',true,false,NULL,NULL,4),
    ('SENIOR','Người cao tuổi',true,false,NULL,NULL,5);
INSERT INTO seat_types(code,name,legacy_code) VALUES ('STANDARD','Thường','THUONG'),('VIP','VIP','VIP'),
    ('COUPLE','Ghế đôi','SWEETBOX'),('DELUXE','Deluxe','DELUXE');

-- Rạp, định dạng
-- ---------------------------------------------------------------------
INSERT INTO rap_chieu_phim (ma_code, ten_rap, dia_chi, thanh_pho, hotline) VALUES
('Q1', 'XiTrum Quận 1',     '135 Hai Bà Trưng, Phường Bến Nghé, Quận 1', 'TP.HCM', '19006868'),
('Q7', 'XiTrum Quận 7',     '101 Tôn Dật Tiên, Phường Tân Phú, Quận 7', 'TP.HCM', '19006868'),
('TD', 'XiTrum Thảo Điền',  '12 Quốc Hương, Phường Thảo Điền, TP. Thủ Đức', 'TP.HCM', '19006868');

INSERT INTO dinh_dang_chieu (ky_hieu, ten_dinh_dang) VALUES
('IMAX2D', 'IMAX 2D'), ('2D_PD', '2D Phụ đề'), ('2D_LT', '2D Lồng tiếng');

-- ---------------------------------------------------------------------
INSERT INTO cities(name) SELECT DISTINCT thanh_pho FROM rap_chieu_phim;
UPDATE rap_chieu_phim SET city_id=c.id FROM cities c WHERE c.name=thanh_pho;
INSERT INTO dinh_dang_chieu(ky_hieu,ten_dinh_dang) VALUES ('2D','2D'),('3D','3D'),('IMAX','IMAX'),('4DX','4DX')
    ON CONFLICT DO NOTHING;

-- Tệp tin trên kho S3 (file thật nằm ở GiaoDien/assets/images, đẩy lên bằng kho-s3/khoi_tao_kho_s3.sh)
-- ---------------------------------------------------------------------
INSERT INTO tep_tin (bucket, object_key, ten_goc, content_type, loai_tep, cong_khai) VALUES
('xitrum-media', 'phim/poster-hanh-tinh-cat.png',        'poster-hanh-tinh-cat.png',        'image/png', 'POSTER',   true),
('xitrum-media', 'phim/poster-mua-dong-ha-noi-1946.png', 'poster-mua-dong-ha-noi-1946.png', 'image/png', 'POSTER',   true),
('xitrum-media', 'phim/poster-mat-ma-dem-mua.png',       'poster-mat-ma-dem-mua.png',       'image/png', 'POSTER',   true),
('xitrum-media', 'phim/poster-khu-vuon-den-long.png',    'poster-khu-vuon-den-long.png',    'image/png', 'POSTER',   true),
('xitrum-media', 'phim/banner-hanh-tinh-cat.png',        'banner-hanh-tinh-cat.png',        'image/png', 'BANNER',   true),
('xitrum-media', 'combo/combo-couple.png',               'combo-couple.png',                'image/png', 'ANH_COMBO', true),
('xitrum-media', 'combo/combo-solo.png',                 'combo-solo.png',                  'image/png', 'ANH_COMBO', true),
('xitrum-media', 'combo/snack-bap-caramel.png',          'snack-bap-caramel.png',           'image/png', 'ANH_COMBO', true),
('xitrum-media', 'combo/drink-tra-dao-cam-sa.png',       'drink-tra-dao-cam-sa.png',        'image/png', 'ANH_COMBO', true),
('xitrum-media', 'rap/cinema-imax-laser.png',            'cinema-imax-laser.png',           'image/png', 'BANNER',   true);

-- ---------------------------------------------------------------------
-- Phim
-- ---------------------------------------------------------------------
INSERT INTO phim (ten_phim, slug, the_loai, thoi_luong, phan_loai_tuoi, mo_ta, dao_dien, dien_vien, ngon_ngu,
                  ma_tep_poster, ma_tep_banner, diem_danh_gia, ngay_khoi_chieu, trang_thai) VALUES
('Biên Niên Sử Hành Tinh Cát', 'bien-nien-su-hanh-tinh-cat', '{Viễn tưởng,Phiêu lưu}', 154, 'T16',
 'Cuộc chiến giành quyền kiểm soát hành tinh sa mạc và nguồn tài nguyên quý giá nhất thiên hà.',
 'Trần Khải Minh', '["Lê Hoàng Phúc","Ngô Thanh Vân Anh","Đỗ Quang Huy"]', 'Tiếng Anh',
 (SELECT ma_tep FROM tep_tin WHERE object_key = 'phim/poster-hanh-tinh-cat.png'),
 (SELECT ma_tep FROM tep_tin WHERE object_key = 'phim/banner-hanh-tinh-cat.png'), 8.9, now()::date - 28, 'DANG_CHIEU'),
('Mùa Đông Hà Nội 1946', 'mua-dong-ha-noi-1946', '{Lịch sử,Tâm lý}', 108, 'T13',
 'Những ngày đông khói lửa của Thủ đô qua góc nhìn một gia đình phố cổ.',
 'Nguyễn Hữu Tâm', '["Phạm Minh Đức","Trần Thu Trang"]', 'Tiếng Việt',
 (SELECT ma_tep FROM tep_tin WHERE object_key = 'phim/poster-mua-dong-ha-noi-1946.png'), NULL, 8.4, now()::date - 35, 'DANG_CHIEU'),
('Mật Mã Đêm Mưa', 'mat-ma-dem-mua', '{Hình sự,Giật gân}', 118, 'T18',
 'Một chuỗi án mạng bí ẩn chỉ xảy ra vào những đêm mưa lớn.',
 'Lý Gia Bảo', '["Vũ Thành Long","Hà My"]', 'Tiếng Việt',
 (SELECT ma_tep FROM tep_tin WHERE object_key = 'phim/poster-mat-ma-dem-mua.png'), NULL, 7.8, now()::date - 31, 'DANG_CHIEU'),
('Khu Vườn Đèn Lồng', 'khu-vuon-den-long', '{Hoạt hình,Gia đình}', 96, 'P',
 'Cô bé Mai lạc vào khu vườn nơi mỗi chiếc đèn lồng giữ một điều ước.',
 'Hoàng Anh Thư', '["Lồng tiếng: Bảo Ngọc","Minh Tuấn"]', 'Tiếng Việt',
 (SELECT ma_tep FROM tep_tin WHERE object_key = 'phim/poster-khu-vuon-den-long.png'), NULL, 8.6, now()::date - 25, 'DANG_CHIEU'),
('Ánh Trăng Phương Nam', 'anh-trang-phuong-nam', '{Tâm lý,Âm nhạc}', 115, 'T13',
 'Hành trình trở về miền Tây của một nhạc công đờn ca tài tử.',
 'Đặng Thái Sơn', '["Quách Ngọc Lan","Trịnh Bảo"]', 'Tiếng Việt', NULL, NULL, NULL, now()::date + 7, 'SAP_CHIEU'),
('Tiếng Vọng Đại Dương', 'tieng-vong-dai-duong', '{Phiêu lưu,Gia đình}', 102, 'P',
 'Chú rùa biển nhỏ vượt đại dương để tìm về bãi cát nơi mình chào đời.',
 'Mai Khánh Linh', '["Lồng tiếng: Gia Hân"]', 'Tiếng Việt', NULL, NULL, NULL, now()::date + 14, 'SAP_CHIEU');

INSERT INTO phim_dinh_dang (ma_phim, ma_dinh_dang)
SELECT p.ma_phim, d.ma_dinh_dang FROM phim p JOIN dinh_dang_chieu d ON
   (p.slug = 'bien-nien-su-hanh-tinh-cat' AND d.ky_hieu IN ('IMAX2D','2D_PD'))
OR (p.slug IN ('mua-dong-ha-noi-1946','mat-ma-dem-mua','anh-trang-phuong-nam') AND d.ky_hieu = '2D_PD')
OR (p.slug IN ('khu-vuon-den-long','tieng-vong-dai-duong') AND d.ky_hieu = '2D_LT');

-- ---------------------------------------------------------------------
INSERT INTO genres(name) SELECT DISTINCT unnest(the_loai) FROM phim;
INSERT INTO movie_genres SELECT ma_phim,id FROM phim JOIN genres ON name = ANY(the_loai);
CREATE TEMP TABLE credits ON COMMIT DROP AS
    SELECT ma_phim,dao_dien AS name,'DIRECTOR' AS role,0 AS position FROM phim WHERE dao_dien IS NOT NULL
    UNION ALL SELECT ma_phim,actor,'ACTOR',ord FROM phim,
    jsonb_array_elements_text(dien_vien) WITH ORDINALITY AS a(actor,ord);
INSERT INTO people(full_name) SELECT DISTINCT name FROM credits;
INSERT INTO movie_people SELECT ma_phim,id,role,NULL,min(position)
    FROM credits JOIN people ON full_name=name GROUP BY ma_phim,id,role;

-- Phòng chiếu & ghế
--   IMAX 120 ghế: hàng A–E thường, F–I VIP, J Sweetbox (12 ghế/hàng)
--   2D 90 ghế:    hàng A–D thường, E–H VIP, I Sweetbox (10 ghế/hàng)
--   2D 100 ghế:   hàng A–E thường, F–I VIP, J Sweetbox (10 ghế/hàng)
-- ---------------------------------------------------------------------
INSERT INTO phong_chieu (ma_rap, ten_phong, loai_phong, suc_chua, so_do)
SELECT r.ma_rap, x.ten, x.loai, x.suc_chua, x.so_do::jsonb
FROM rap_chieu_phim r JOIN (VALUES
  ('Q1','Phòng 01','IMAX',120,'{"so_hang":10,"so_cot":12,"loi_di_sau_cot":[6],"hang_vip":"F-I","hang_sweetbox":"J"}'),
  ('Q1','Phòng 02','2D',   90,'{"so_hang":9,"so_cot":10,"loi_di_sau_cot":[5],"hang_vip":"E-H","hang_sweetbox":"I"}'),
  ('Q1','Phòng 03','2D',   90,'{"so_hang":9,"so_cot":10,"loi_di_sau_cot":[5],"hang_vip":"E-H","hang_sweetbox":"I"}'),
  ('Q1','Phòng 04','2D',  100,'{"so_hang":10,"so_cot":10,"loi_di_sau_cot":[5],"hang_vip":"F-I","hang_sweetbox":"J"}'),
  ('Q7','Phòng 01','2D',   90,'{"so_hang":9,"so_cot":10,"loi_di_sau_cot":[5],"hang_vip":"E-H","hang_sweetbox":"I"}'),
  ('Q7','Phòng 02','2D',   90,'{"so_hang":9,"so_cot":10,"loi_di_sau_cot":[5],"hang_vip":"E-H","hang_sweetbox":"I"}'),
  ('TD','Phòng 01','2D',   90,'{"so_hang":9,"so_cot":10,"loi_di_sau_cot":[5],"hang_vip":"E-H","hang_sweetbox":"I"}'),
  ('TD','Phòng 02','2D',   90,'{"so_hang":9,"so_cot":10,"loi_di_sau_cot":[5],"hang_vip":"E-H","hang_sweetbox":"I"}')
) AS x(rap, ten, loai, suc_chua, so_do) ON x.rap = r.ma_code;

INSERT INTO ghe (ma_phong, hang_ghe, so_ghe, loai_ghe)
SELECT p.ma_phong, chr(64 + h), c,
       CASE WHEN h = (p.so_do->>'so_hang')::int THEN 'SWEETBOX'
            WHEN h >  (p.so_do->>'so_hang')::int - 5 THEN 'VIP'
            ELSE 'THUONG' END
FROM phong_chieu p,
     generate_series(1, (p.so_do->>'so_hang')::int) h,
     generate_series(1, (p.so_do->>'so_cot')::int) c;

UPDATE ghe SET pos_x=so_ghe,pos_y=ascii(hang_ghe)-64;
UPDATE ghe a SET pair_seat_id=b.ma_ghe FROM ghe b WHERE a.ma_phong=b.ma_phong AND a.hang_ghe=b.hang_ghe
    AND a.loai_ghe='SWEETBOX' AND b.loai_ghe='SWEETBOX'
    AND b.so_ghe=a.so_ghe+CASE WHEN a.so_ghe%2=1 THEN 1 ELSE -1 END;

-- 2 ghế bảo trì ở Phòng 01 Q1 (đúng như trang phong-chieu.html)
UPDATE ghe SET dang_hoat_dong = false
 WHERE ma_phong = (SELECT ma_phong FROM phong_chieu p JOIN rap_chieu_phim r USING (ma_rap) WHERE r.ma_code='Q1' AND p.ten_phong='Phòng 01')
   AND ten_ghe IN ('A01','A12');

-- ---------------------------------------------------------------------
-- Combo / bắp nước bán kèm
-- ---------------------------------------------------------------------
INSERT INTO san_pham_ban_kem (ten_san_pham, mo_ta, don_gia, gia_goc, la_combo, thanh_phan, ma_tep_anh, nhan) VALUES
('Combo Couple XiTrum', '1 Bắp lớn vị bơ hoặc caramel + 2 Nước ngọt lớn tự chọn', 115000, 140000, true,
 '[{"ten":"Bắp lớn","so_luong":1},{"ten":"Nước ngọt lớn","so_luong":2}]',
 (SELECT ma_tep FROM tep_tin WHERE object_key='combo/combo-couple.png'), 'Bán chạy'),
('Combo Solo Tiết Kiệm', '1 Bắp lớn + 1 Nước ngọt vừa', 85000, 100000, true,
 '[{"ten":"Bắp lớn","so_luong":1},{"ten":"Nước ngọt vừa","so_luong":1}]',
 (SELECT ma_tep FROM tep_tin WHERE object_key='combo/combo-solo.png'), 'Tiết kiệm 15k'),
('Bắp Caramel Thượng Hạng', 'Hộp lớn bắp rang phủ caramel mật ong', 65000, NULL, false, '[]',
 (SELECT ma_tep FROM tep_tin WHERE object_key='combo/snack-bap-caramel.png'), NULL),
('Trà Đào Cam Sả Đá', 'Ly lớn 700ml kèm lát đào tươi', 49000, NULL, false, '[]',
 (SELECT ma_tep FROM tep_tin WHERE object_key='combo/drink-tra-dao-cam-sa.png'), NULL);

-- ---------------------------------------------------------------------
-- Khuyến mãi (như trang admin/khuyen-mai.html và web/combo.html)
-- ---------------------------------------------------------------------
INSERT INTO khuyen_mai (ma_code, ten_chuong_trinh, loai_giam, gia_tri_giam, giam_toi_da, ap_dung_tren, so_ve_toi_thieu,
                        yeu_cau_combo, loai_ghe_ap_dung, ma_dinh_dang_ap_dung, ma_rap_ap_dung, dieu_kien_them,
                        gioi_han_luot, so_luot_da_dung, ngay_bat_dau, han_su_dung, trang_thai) VALUES
('XITRUM20', 'Giảm 20% tối đa 50.000đ/vé, đơn từ 2 vé tại Quận 1', 'PHAN_TRAM', 20, 50000, 'VE', 2, false, NULL, NULL,
 (SELECT ma_rap FROM rap_chieu_phim WHERE ma_code='Q1'), '{}', 500, 342, now() - interval '21 days', now() + interval '15 days', 'DANG_CHAY'),
('IMAXVIP30', 'Giảm 30.000đ mỗi ghế VIP định dạng IMAX', 'SO_TIEN', 30000, NULL, 'VE', 1, false, 'VIP',
 (SELECT ma_dinh_dang FROM dinh_dang_chieu WHERE ky_hieu='IMAX2D'), NULL, '{}', 300, 189, now() - interval '21 days', now() + interval '30 days', 'DANG_CHAY'),
('XITRUM40', 'Giảm 40.000đ khi mua kèm combo bắp nước', 'SO_TIEN', 40000, NULL, 'DON', 1, true, NULL, NULL, NULL, '{}',
 1000, 120, now() - interval '21 days', now() + interval '15 days', 'DANG_CHAY'),
('HSSV30', 'Học sinh - sinh viên giảm 30.000đ/đơn tại quầy', 'SO_TIEN', 30000, NULL, 'DON', 1, false, NULL, NULL, NULL,
 '{"kenh_ban":["TAI_QUAY"]}', 5000, 87, now() - interval '90 days', now() + interval '180 days', 'DANG_CHAY'),
('THU3VUIVE', 'Đồng giá vé 75.000đ thứ Ba', 'DONG_GIA', 75000, NULL, 'VE', 1, false, NULL, NULL, NULL,
 '{"thu_trong_tuan":[2]}', 1200, 1200, now() - interval '45 days', now() + interval '7 days', 'TAM_DUNG');

-- ---------------------------------------------------------------------
-- Người dùng (mật khẩu XiTrum@12345)
-- ---------------------------------------------------------------------
INSERT INTO nguoi_dung (ma_vai_tro, ho_ten, email, so_dien_thoai, mat_khau_hash, ma_rap_yeu_thich,
                        ma_the_tv, ngay_sinh, ngay_tao)
SELECT x.vai_tro, x.ho_ten, x.email, x.sdt, crypt('XiTrum@12345', gen_salt('bf', 10)),
       (SELECT ma_rap FROM rap_chieu_phim WHERE ma_code = x.rap),
       x.the, x.ns::date, now() - interval '60 days'
FROM (VALUES
  ('QUAN_LY_RAP',      'Dương Trung Nguyên', 'quanly.q1@xitrum.vn',  '0901000001', 'Q1', NULL, '1990-04-12'),
  ('QUAN_LY_RAP',      'Phạm Minh Thư',      'quanly.q7@xitrum.vn',  '0901000002', 'Q7', NULL, '1988-09-30'),
  ('QUAN_LY_CA',       'Nguyễn Hoàng Minh',  'truongca.q1@xitrum.vn','0901500001', 'Q1', NULL, '1996-06-15'),
  ('NHAN_VIEN_BAN_VE', 'Lê Thu Hà',          'thuha.nv@xitrum.vn',   '0902000001', 'Q1', NULL, '2002-02-14'),
  ('NHAN_VIEN_BAN_VE', 'Trần Quốc Việt',     'quocviet.nv@xitrum.vn','0902000002', 'Q1', NULL, '2001-07-08'),
  ('NHAN_VIEN_BAN_VE', 'Phạm Gia Huy',       'giahuy.fb@xitrum.vn',  '0902000004', 'Q1', NULL, '2002-08-19'),
  ('NHAN_VIEN_BAN_VE', 'Võ Ngọc Ánh',        'ngocanh.nv@xitrum.vn', '0902000003', 'Q7', NULL, '2003-11-21'),
  ('KHACH_HANG',       'Trung Nguyên',       'khach.demo@example.com','0909123482','Q1', 'XT0000001', '2004-05-20'),
  ('KHACH_HANG',       'Lan Phương',         'lanphuong@example.com','0909234567', 'Q7', 'XT0000002', '2003-03-03'),
  ('KHACH_HANG',       'Minh Khôi',          'minhkhoi@example.com', '0909345678', 'Q1', 'XT0000003', '1999-12-01'),
  ('KHACH_HANG',       'Quốc Bảo',           'quocbao@example.com',  '0909456789', 'TD', 'XT0000004', '2000-08-18'),
  ('KHACH_HANG',       'Ngọc Hân',           'ngochan@example.com',  '0909567890', 'Q1', 'XT0000005', '2005-01-25'),
  ('KHACH_HANG',       'Thanh Tùng',         'thanhtung@example.com','0909678901', 'Q7', 'XT0000006', '1997-06-11'),
  ('KHACH_HANG',       'Bảo Anh',            'baoanh@example.com',   '0909789012', 'TD', 'XT0000007', '2001-10-09'),
  ('KHACH_HANG',       'Hoài Nam',           'hoainam@example.com',  '0909890123', 'Q1', 'XT0000008', '1995-04-27')
) AS x(vai_tro, ho_ten, email, sdt, rap, the, ns);

-- Điểm chào mừng cho thành viên + 1.100 điểm ví từ trước cho khách demo.
INSERT INTO lich_su_diem (ma_nguoi_dung, so_diem_thay_doi, ly_do, ngay_tao)
SELECT ma_nguoi_dung, 50, 'CHAO_MUNG', ngay_tao FROM nguoi_dung WHERE ma_vai_tro = 'KHACH_HANG';
INSERT INTO lich_su_diem (ma_nguoi_dung, so_diem_thay_doi, ly_do, ngay_tao)
SELECT ma_nguoi_dung, 1100, 'DIEU_CHINH', now() - interval '30 days' FROM nguoi_dung WHERE email = 'khach.demo@example.com';

-- Phân công rạp
INSERT INTO phan_cong_nv (ma_nguoi_dung, ma_rap, ngay_phan_cong)
SELECT n.ma_nguoi_dung, r.ma_rap, now()::date - 60
FROM nguoi_dung n JOIN rap_chieu_phim r ON
   (n.email IN ('quanly.q1@xitrum.vn','truongca.q1@xitrum.vn','thuha.nv@xitrum.vn','quocviet.nv@xitrum.vn','giahuy.fb@xitrum.vn') AND r.ma_code = 'Q1')
OR (n.email = 'quanly.q7@xitrum.vn' AND r.ma_code IN ('Q7','TD'))
OR (n.email = 'ngocanh.nv@xitrum.vn' AND r.ma_code = 'Q7');

-- ---------------------------------------------------------------------
INSERT INTO nguoi_dung(ma_vai_tro,ho_ten,email,trang_thai,must_change_password)
VALUES ('ADMIN','Quản trị hệ thống','admin@xitrum.invalid','BI_KHOA',true);

-- Lịch chiếu: hôm nay-3 .. hôm nay+6, mỗi phòng theo khung giờ cố định
-- (trigger tự tính giờ kết thúc, sinh ghế theo suất, chặn trùng phòng)
-- ---------------------------------------------------------------------
INSERT INTO suat_chieu (ma_phim, ma_phong, ma_dinh_dang, gio_bat_dau, gia_thuong, gia_vip, gia_sweetbox, ma_nguoi_tao)
SELECT p.ma_phim, pc.ma_phong, dd.ma_dinh_dang,
       (d::date + x.gio::time) AT TIME ZONE 'Asia/Ho_Chi_Minh',
       CASE WHEN dd.ky_hieu = 'IMAX2D' THEN 145000 ELSE 95000 END,
       CASE WHEN dd.ky_hieu = 'IMAX2D' THEN 165000 ELSE 110000 END,
       CASE WHEN dd.ky_hieu = 'IMAX2D' THEN 170000 ELSE 115000 END,
       (SELECT ma_nguoi_dung FROM nguoi_dung WHERE email = CASE WHEN x.rap = 'Q1' THEN 'quanly.q1@xitrum.vn' ELSE 'quanly.q7@xitrum.vn' END)
FROM generate_series(now()::date - 3, now()::date + 6, interval '1 day') d
CROSS JOIN (VALUES
  ('Q1','Phòng 01','bien-nien-su-hanh-tinh-cat','IMAX2D','15:00'),
  ('Q1','Phòng 01','bien-nien-su-hanh-tinh-cat','IMAX2D','18:30'),
  ('Q1','Phòng 01','bien-nien-su-hanh-tinh-cat','IMAX2D','21:30'),
  ('Q1','Phòng 02','khu-vuon-den-long','2D_LT','13:30'),
  ('Q1','Phòng 02','khu-vuon-den-long','2D_LT','16:00'),
  ('Q1','Phòng 02','khu-vuon-den-long','2D_LT','18:15'),
  ('Q1','Phòng 03','mua-dong-ha-noi-1946','2D_PD','14:15'),
  ('Q1','Phòng 03','mua-dong-ha-noi-1946','2D_PD','16:40'),
  ('Q1','Phòng 03','mua-dong-ha-noi-1946','2D_PD','19:30'),
  ('Q1','Phòng 04','mat-ma-dem-mua','2D_PD','16:00'),
  ('Q1','Phòng 04','mat-ma-dem-mua','2D_PD','19:00'),
  ('Q1','Phòng 04','mat-ma-dem-mua','2D_PD','22:10'),
  ('Q7','Phòng 01','khu-vuon-den-long','2D_LT','10:00'),
  ('Q7','Phòng 01','khu-vuon-den-long','2D_LT','14:00'),
  ('Q7','Phòng 01','bien-nien-su-hanh-tinh-cat','2D_PD','17:00'),
  ('Q7','Phòng 01','bien-nien-su-hanh-tinh-cat','2D_PD','20:30'),
  ('Q7','Phòng 02','mat-ma-dem-mua','2D_PD','18:00'),
  ('Q7','Phòng 02','mat-ma-dem-mua','2D_PD','21:00'),
  ('TD','Phòng 01','mua-dong-ha-noi-1946','2D_PD','15:00'),
  ('TD','Phòng 01','mua-dong-ha-noi-1946','2D_PD','19:30'),
  ('TD','Phòng 02','bien-nien-su-hanh-tinh-cat','2D_PD','16:00'),
  ('TD','Phòng 02','mat-ma-dem-mua','2D_PD','20:00')
) AS x(rap, phong, slug, dinh_dang, gio)
JOIN rap_chieu_phim r ON r.ma_code = x.rap
JOIN phong_chieu pc ON pc.ma_rap = r.ma_rap AND pc.ten_phong = x.phong
JOIN phim p ON p.slug = x.slug
JOIN dinh_dang_chieu dd ON dd.ky_hieu = x.dinh_dang
ORDER BY 4;

-- =====================================================================
UPDATE suat_chieu s SET language_mode=CASE WHEN d.ky_hieu='2D_LT' THEN 'DUBBED' ELSE 'SUBTITLED' END
    FROM dinh_dang_chieu d WHERE s.ma_dinh_dang=d.ma_dinh_dang AND d.ky_hieu IN ('2D_LT','2D_PD');

-- Đơn & vé lịch sử (các suất đã qua). Các hàm nghiệp vụ chỉ chạy với thời điểm hiện tại,
-- nên lịch sử được ghi bằng hàm tạm _seed_don_qua_khu (xóa ở cuối file) — vẫn qua đủ trigger/CHECK.
-- =====================================================================
CREATE FUNCTION _seed_don_qua_khu(
    p_kenh text, p_ma_suat bigint, p_ds_ghe int[], p_ma_nguoi_dung bigint, p_ma_ca bigint,
    p_phuong_thuc text, p_luc timestamptz, p_combo jsonb DEFAULT '[]', p_soat boolean DEFAULT true
) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
    v_ma_don bigint; v_so bigint := nextval('seq_so_don'); v_ngan text;
    v_tien_ve int; v_tien_combo int; v_nv bigint; v_diem int := 0; v_s suat_chieu%ROWTYPE;
BEGIN
    SELECT * INTO v_s FROM suat_chieu WHERE ma_suat = p_ma_suat;
    v_ngan := to_char(p_luc, 'DDMM') || '-' || v_so;
    SELECT coalesce(sum(gia_ban),0) INTO v_tien_ve FROM ghe_theo_suat WHERE ma_suat = p_ma_suat AND ma_ghe = ANY(p_ds_ghe);
    SELECT coalesce(sum(sp.don_gia * c.so_luong),0) INTO v_tien_combo
      FROM jsonb_to_recordset(p_combo) c(ma_san_pham int, so_luong int) JOIN san_pham_ban_kem sp USING (ma_san_pham);
    SELECT ma_nhan_vien INTO v_nv FROM ca_lam WHERE ma_ca = p_ma_ca;
    IF p_ma_nguoi_dung IS NOT NULL THEN
        PERFORM fn_tinh_hang(p_ma_nguoi_dung);
        SELECT coalesce(floor((v_tien_ve + v_tien_combo) * t.earn_rate / 100 / 1000),0)
          INTO v_diem FROM nguoi_dung n
          LEFT JOIN membership_tiers t ON t.id=n.membership_tier_id
         WHERE n.ma_nguoi_dung=p_ma_nguoi_dung;
    END IF;

    INSERT INTO don_dat_ve (so_don, ma_dat_cho, kenh_ban, nen_tang, ma_nguoi_dung, ma_suat, ma_ca, ma_nhan_vien, doi_tuong_khach,
                            tien_ve, tien_combo, tong_tien, han_thanh_toan, trang_thai, ngay_dat, ngay_thanh_toan, diem_cong)
    VALUES (CASE WHEN p_kenh='ONLINE' THEN 'DH-' ELSE 'POS-' END || v_ngan, 'XT-' || v_ngan, p_kenh,
            CASE WHEN p_kenh='ONLINE' THEN (ARRAY['WEB','MOBILE'])[1 + (v_so % 2)] ELSE 'POS' END,
            p_ma_nguoi_dung, p_ma_suat, p_ma_ca, v_nv,
            CASE WHEN p_ma_nguoi_dung IS NULL THEN 'KHACH_LE' ELSE 'THANH_VIEN' END,
            v_tien_ve, v_tien_combo, v_tien_ve + v_tien_combo, p_luc + interval '5 min', 'DA_THANH_TOAN',
            p_luc - interval '2 min', p_luc, v_diem)
    RETURNING ma_don INTO v_ma_don;

    UPDATE ghe_theo_suat SET trang_thai = 'DA_BAN', ma_don_giu = v_ma_don WHERE ma_suat = p_ma_suat AND ma_ghe = ANY(p_ds_ghe);
    INSERT INTO chi_tiet_combo (ma_don, ma_san_pham, so_luong, don_gia_ban)
    SELECT v_ma_don, sp.ma_san_pham, c.so_luong, sp.don_gia
      FROM jsonb_to_recordset(p_combo) c(ma_san_pham int, so_luong int) JOIN san_pham_ban_kem sp USING (ma_san_pham);
    INSERT INTO giao_dich_thanh_toan (ma_don, ma_tham_chieu, phuong_thuc, so_tien, trang_thai, ngay_tao, thoi_gian_xac_nhan,
                                      tien_khach_dua, tien_thua, du_lieu_cong)
    VALUES (v_ma_don, 'GD-' || (56000000 + v_so), p_phuong_thuc, v_tien_ve + v_tien_combo, 'THANH_CONG', p_luc - interval '1 min', p_luc,
            CASE WHEN p_phuong_thuc = 'TIEN_MAT' THEN (ceil((v_tien_ve + v_tien_combo) / 50000.0) * 50000)::int END,
            CASE WHEN p_phuong_thuc = 'TIEN_MAT' THEN (ceil((v_tien_ve + v_tien_combo) / 50000.0) * 50000)::int - (v_tien_ve + v_tien_combo) END,
            jsonb_build_object('moi_truong','gia_lap','cong', p_phuong_thuc));
    INSERT INTO ve_dien_tu (so_ve, ma_don, ma_suat, ma_ghe, loai_ghe, gia_ve, ngay_phat_hanh, so_lan_in)
    SELECT 'XT-' || v_ngan || '-' || lpad(row_number() OVER (ORDER BY g.hang_ghe, g.so_ghe)::text, 2, '0'),
           v_ma_don, p_ma_suat, g.ma_ghe, g.loai_ghe, gs.gia_ban, p_luc, CASE WHEN p_kenh = 'TAI_QUAY' THEN 1 ELSE 0 END
      FROM ghe g JOIN ghe_theo_suat gs ON gs.ma_ghe = g.ma_ghe AND gs.ma_suat = p_ma_suat
     WHERE g.ma_ghe = ANY(p_ds_ghe);
    IF p_soat AND v_s.gio_bat_dau < now() THEN
        UPDATE ve_dien_tu SET trang_thai = 'DA_SOAT', thoi_gian_soat = v_s.gio_bat_dau - interval '10 min',
               ma_nguoi_soat = (SELECT pc.ma_nguoi_dung FROM phan_cong_nv pc JOIN nguoi_dung n USING (ma_nguoi_dung)
                                 JOIN phong_chieu ph ON ph.ma_rap = pc.ma_rap
                                WHERE ph.ma_phong = v_s.ma_phong AND n.ma_vai_tro = 'NHAN_VIEN_BAN_VE' LIMIT 1)
         WHERE ma_don = v_ma_don;
    END IF;
    IF v_diem > 0 THEN
        INSERT INTO lich_su_diem (ma_nguoi_dung, ma_don, so_diem_thay_doi, ly_do, ngay_tao) VALUES (p_ma_nguoi_dung, v_ma_don, v_diem, 'MUA_VE', p_luc);
    END IF;
    RETURN v_ma_don;
END $$;

-- Giữ riêng ghế của các đơn lịch sử cố định để dữ liệu ngẫu nhiên không chiếm trước.
CREATE TEMP TABLE seed_reserved_seats (ma_suat bigint, ma_ghe int) ON COMMIT DROP;

-- Ghế ngẫu nhiên còn trống của 1 suất
CREATE FUNCTION _seed_ghe_ngau_nhien(p_ma_suat bigint, p_so int) RETURNS int[] LANGUAGE sql AS $$
    SELECT array_agg(ma_ghe) FROM (
        SELECT gs.ma_ghe FROM ghe_theo_suat gs JOIN ghe g USING(ma_ghe) JOIN suat_chieu s USING(ma_suat)
        WHERE gs.ma_suat = p_ma_suat AND gs.trang_thai = 'TRONG'
          AND (s.gio_bat_dau < now() OR g.loai_ghe <> 'SWEETBOX')
          AND NOT EXISTS (SELECT FROM seed_reserved_seats r WHERE r.ma_suat=gs.ma_suat AND r.ma_ghe=gs.ma_ghe)
        ORDER BY CASE WHEN s.gio_bat_dau >= now() THEN g.hang_ghe END,
                 CASE WHEN s.gio_bat_dau >= now() THEN g.so_ghe END,
                 random()
        LIMIT p_so) x
$$;

CREATE FUNCTION _seed_ghe(p_ma_suat bigint, p_ten text[]) RETURNS int[] LANGUAGE sql AS $$
    SELECT array_agg(g.ma_ghe) FROM suat_chieu s JOIN ghe g ON g.ma_phong = s.ma_phong
     WHERE s.ma_suat = p_ma_suat AND g.ten_ghe = ANY(p_ten)
$$;

CREATE FUNCTION _seed_suat(p_rap text, p_phong text, p_ngay date, p_gio text) RETURNS bigint LANGUAGE sql AS $$
    SELECT s.ma_suat FROM suat_chieu s JOIN phong_chieu pc USING (ma_phong) JOIN rap_chieu_phim r USING (ma_rap)
     WHERE r.ma_code = p_rap AND pc.ten_phong = p_phong
       AND s.gio_bat_dau = (p_ngay + p_gio::time) AT TIME ZONE 'Asia/Ho_Chi_Minh'
$$;

CREATE FUNCTION _seed_nd(p_email text) RETURNS bigint LANGUAGE sql AS $$
    SELECT ma_nguoi_dung FROM nguoi_dung WHERE email = p_email
$$;

INSERT INTO seed_reserved_seats
SELECT v.ma_suat, unnest(_seed_ghe(v.ma_suat, v.ds_ghe))
FROM (VALUES
    (_seed_suat('Q1','Phòng 03',now()::date - 3,'19:30'), ARRAY['F04','F05']),
    (_seed_suat('TD','Phòng 02',now()::date - 2,'20:00'), ARRAY['H10']),
    (_seed_suat('Q1','Phòng 01',now()::date - 1,'15:00'), ARRAY['G07'])
) v(ma_suat,ds_ghe);

-- Bán online ngẫu nhiên 15–45% ghế cho các suất đã chiếu (để có số liệu doanh thu, lấp đầy)
DO $$
DECLARE s record; v_so_don int; i int; v_khach bigint; v_ghe int[]; v_pt text; v_combo jsonb;
BEGIN
    FOR s IN SELECT ma_suat, gio_bat_dau FROM suat_chieu WHERE gio_bat_dau < now() - interval '3 hours' ORDER BY gio_bat_dau LOOP
        v_so_don := 4 + floor(random() * 10)::int;
        FOR i IN 1..v_so_don LOOP
            v_ghe := _seed_ghe_ngau_nhien(s.ma_suat, 1 + floor(random() * 3)::int);
            EXIT WHEN v_ghe IS NULL;
            SELECT ma_nguoi_dung INTO v_khach FROM nguoi_dung WHERE ma_vai_tro = 'KHACH_HANG'
               AND email <> 'khach.demo@example.com' ORDER BY random() LIMIT 1;
            v_pt := (ARRAY['MOMO','MOMO','ZALOPAY','THE_ATM_VISA'])[1 + floor(random() * 4)::int];
            v_combo := CASE WHEN random() < 0.45 THEN jsonb_build_array(jsonb_build_object('ma_san_pham', 1 + floor(random() * 4)::int, 'so_luong', 1)) ELSE '[]' END;
            PERFORM _seed_don_qua_khu('ONLINE', s.ma_suat, v_ghe, v_khach, NULL, v_pt,
                                      s.gio_bat_dau - make_interval(hours => 1 + floor(random() * 30)::int), v_combo, random() < 0.9);
        END LOOP;
    END LOOP;
END $$;

-- Lịch sử của khách demo: 2 đơn đã xem + 1 đơn đã hủy/hoàn tiền
DO $$
DECLARE v_khach bigint := _seed_nd('khach.demo@example.com'); v_s bigint; v_don bigint; v_ql bigint := _seed_nd('quanly.q1@xitrum.vn');
        v_tien int; v_yc bigint;
BEGIN
    v_s := _seed_suat('Q1','Phòng 03', now()::date - 3, '19:30');
    PERFORM _seed_don_qua_khu('ONLINE', v_s, _seed_ghe(v_s, '{F04,F05}'), v_khach, NULL, 'MOMO', now() - interval '4 days');
    v_s := _seed_suat('TD','Phòng 02', now()::date - 2, '20:00');
    PERFORM _seed_don_qua_khu('ONLINE', v_s, _seed_ghe(v_s, '{H10}'), v_khach, NULL, 'ZALOPAY', now() - interval '3 days');

    -- Đơn bị hủy trước 24h và đã được quản lý duyệt hoàn tiền
    v_s := _seed_suat('Q1','Phòng 01', now()::date - 1, '15:00');
    v_don := _seed_don_qua_khu('ONLINE', v_s, _seed_ghe(v_s, '{G07}'), v_khach, NULL, 'MOMO', now() - interval '5 days', '[]', false);
    SELECT tong_tien INTO v_tien FROM don_dat_ve WHERE ma_don = v_don;
    INSERT INTO yeu_cau_huy_ve (so_yeu_cau, ma_don, loai_yeu_cau, ly_do, tien_hoan, ngay_gui)
    SELECT 'RF-' || substr(ma_dat_cho, 4), v_don, 'HUY_VE', 'Thay đổi lịch trình cá nhân', v_tien, now() - interval '4 days'
      FROM don_dat_ve WHERE ma_don = v_don RETURNING ma_yeu_cau INTO v_yc;
    INSERT INTO giao_dich_thanh_toan (ma_don, loai_giao_dich, ma_tham_chieu, phuong_thuc, so_tien, trang_thai, ngay_tao, thoi_gian_xac_nhan)
    VALUES (v_don, 'HOAN_TIEN', 'HT-' || (SELECT so_yeu_cau FROM yeu_cau_huy_ve WHERE ma_yeu_cau = v_yc), 'MOMO', v_tien, 'THANH_CONG',
            now() - interval '4 days' + interval '2 hours', now() - interval '4 days' + interval '2 hours');
    UPDATE ve_dien_tu SET trang_thai = 'DA_HUY' WHERE ma_don = v_don;
    UPDATE ghe_theo_suat SET trang_thai = 'TRONG', ma_don_giu = NULL WHERE ma_don_giu = v_don;
INSERT INTO refunds(booking_id,payment_id,amount,reason_code,status,provider_refund_id,processed_at)
    SELECT h.ma_don,p.ma_giao_dich,h.so_tien,'CUSTOMER_REQUEST','DONE',h.ma_tham_chieu,h.thoi_gian_xac_nhan
    FROM giao_dich_thanh_toan h JOIN giao_dich_thanh_toan p USING(ma_don)
    WHERE h.loai_giao_dich='HOAN_TIEN' AND h.trang_thai='THANH_CONG'
      AND p.loai_giao_dich='THANH_TOAN' AND p.trang_thai='THANH_CONG' AND h.so_tien>0 AND h.ma_don=v_don;
    UPDATE don_dat_ve SET trang_thai = 'DA_HOAN_TIEN' WHERE ma_don = v_don;
    INSERT INTO lich_su_diem (ma_nguoi_dung, ma_don, so_diem_thay_doi, ly_do, ngay_tao)
    SELECT v_khach, v_don, -diem_cong, 'HOAN_VE', now() - interval '4 days' + interval '2 hours' FROM don_dat_ve WHERE ma_don = v_don AND diem_cong > 0;
    UPDATE yeu_cau_huy_ve SET trang_thai = 'DA_HOAN_TIEN',
           ma_giao_dich_hoan = (SELECT ma_giao_dich FROM giao_dich_thanh_toan WHERE ma_don = v_don AND loai_giao_dich = 'HOAN_TIEN'),
           ma_nguoi_duyet = v_ql, ngay_duyet = now() - interval '4 days' + interval '2 hours', ghi_chu_duyet = 'Hủy trước 24 giờ, hoàn 100%'
     WHERE ma_yeu_cau = v_yc;
END $$;

-- =====================================================================
-- Ca làm đã chốt hôm qua tại Q1 (bán tại quầy, đối soát khớp và một ca lệch có ghi chú)
-- =====================================================================
DO $$
DECLARE
    v_ca bigint; s record; i int; v_tien_mat int; v_bang_ke jsonb; v_con int; v_menh int; v_sl int;
    v_ngay date := now()::date - 1;
BEGIN
    FOR i IN 1..2 LOOP
        INSERT INTO ca_lam (so_bien_ban, ma_nhan_vien, ma_rap, quay, ten_ca, gio_bat_dau_ca, gio_ket_thuc_ca, mo_ca_luc, tien_dau_ca)
        VALUES (CASE i WHEN 1 THEN 'KC-' || to_char(v_ngay,'DDMM') || '-Q02-CHIEU' ELSE 'KC-' || to_char(v_ngay,'DDMM') || '-Q01-SANG' END,
                CASE i WHEN 1 THEN _seed_nd('thuha.nv@xitrum.vn') ELSE _seed_nd('quocviet.nv@xitrum.vn') END,
                (SELECT ma_rap FROM rap_chieu_phim WHERE ma_code = 'Q1'),
                CASE i WHEN 1 THEN 'Quầy 02' ELSE 'Quầy 01' END,
                CASE i WHEN 1 THEN 'CHIEU' ELSE 'SANG' END,
                (v_ngay + CASE i WHEN 1 THEN time '14:00' ELSE time '08:00' END) AT TIME ZONE 'Asia/Ho_Chi_Minh',
                (v_ngay + CASE i WHEN 1 THEN time '22:00' ELSE time '14:00' END) AT TIME ZONE 'Asia/Ho_Chi_Minh',
                (v_ngay + CASE i WHEN 1 THEN time '13:55' ELSE time '07:55' END) AT TIME ZONE 'Asia/Ho_Chi_Minh',
                1000000)
        RETURNING ma_ca INTO v_ca;

        FOR s IN SELECT sc.ma_suat, sc.gio_bat_dau FROM suat_chieu sc JOIN phong_chieu pc USING (ma_phong) JOIN rap_chieu_phim r USING (ma_rap)
                  WHERE r.ma_code = 'Q1' AND (sc.gio_bat_dau AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = v_ngay
                    AND (sc.gio_bat_dau AT TIME ZONE 'Asia/Ho_Chi_Minh')::time BETWEEN
                        CASE i WHEN 1 THEN time '14:30' ELSE time '08:30' END AND CASE i WHEN 1 THEN time '22:30' ELSE time '16:30' END
                  ORDER BY sc.gio_bat_dau LOOP
            PERFORM _seed_don_qua_khu('TAI_QUAY', s.ma_suat, _seed_ghe_ngau_nhien(s.ma_suat, 2), NULL, v_ca,
                                      (ARRAY['TIEN_MAT','TIEN_MAT','THE_POS','QR_NGAN_HANG'])[1 + floor(random() * 4)::int],
                                      s.gio_bat_dau - interval '40 min', '[{"ma_san_pham":1,"so_luong":1}]');
            PERFORM _seed_don_qua_khu('TAI_QUAY', s.ma_suat, _seed_ghe_ngau_nhien(s.ma_suat, 1), NULL, v_ca, 'TIEN_MAT',
                                      s.gio_bat_dau - interval '25 min');
        END LOOP;

        -- Bảng kê tiền mặt: ca 1 khớp, ca 2 thiếu 20.000đ
        SELECT tien_mat_trong_ket INTO v_tien_mat FROM v_doi_soat_ca WHERE ma_ca = v_ca;
        v_con := v_tien_mat - CASE i WHEN 2 THEN 20000 ELSE 0 END;
        v_bang_ke := '{}';
        FOREACH v_menh IN ARRAY ARRAY[500000,200000,100000,50000,20000,10000,5000,2000,1000] LOOP
            v_sl := v_con / v_menh;
            IF v_sl > 0 THEN v_bang_ke := v_bang_ke || jsonb_build_object(v_menh::text, v_sl); v_con := v_con - v_sl * v_menh; END IF;
        END LOOP;
        PERFORM fn_chot_ca(v_ca, v_bang_ke, CASE i WHEN 2 THEN 'Thối nhầm 20.000đ cho khách lúc 11:40, đã báo quản lý' END);
    END LOOP;

    -- Ghi lại giờ chốt ca đúng ngày hôm qua (ca đã chốt bị trigger khóa nên tạm tắt trigger trong seed)
    ALTER TABLE ca_lam DISABLE TRIGGER trg_ca_lam;
    UPDATE ca_lam SET chot_ca_luc = gio_ket_thuc_ca + interval '5 min' WHERE trang_thai = 'DA_CHOT';
    ALTER TABLE ca_lam ENABLE TRIGGER trg_ca_lam;
END $$;

-- =====================================================================
\ir sample_price_rules.sql

-- Dữ liệu "hiện tại" tạo bằng đúng các hàm nghiệp vụ (cùng đường đi với API)
-- =====================================================================
DO $$
DECLARE
    v_khach bigint := _seed_nd('khach.demo@example.com');
    v_lan   bigint := _seed_nd('lanphuong@example.com');
    v_khoi  bigint := _seed_nd('minhkhoi@example.com');
    v_s bigint; d don_dat_ve; v_kq jsonb; v_ca bigint; s record; i int := 0;
BEGIN
    -- Luồng 1 mẫu: khách demo đặt IMAX ngày mai 18:30, ghế G08 G09 (VIP) + Combo Couple + mã XITRUM40, trả MoMo
    v_s := _seed_suat('Q1','Phòng 01', now()::date + 1, '18:30');
    d := fn_tao_don('ONLINE', v_s, _seed_ghe(v_s, '{G08,G09}'), v_khach, '[{"ma_san_pham":1,"so_luong":1}]', 'XITRUM40', NULL, NULL, 'WEB');
    PERFORM fn_xac_nhan_thanh_toan(d.ma_don, 'GD-56093317', 'MOMO', 'THANH_CONG', '{"moi_truong":"gia_lap","cong":"MOMO"}');

    -- Khách demo: Khu Vườn Đèn Lồng tại Q7 sau 2 ngày (dùng để demo Luồng 3: tự hủy vé)
    v_s := _seed_suat('Q7','Phòng 01', now()::date + 2, '14:00');
    d := fn_tao_don('ONLINE', v_s, _seed_ghe(v_s, '{E05,E06}'), v_khach, '[]', NULL, NULL, NULL, 'MOBILE');
    PERFORM fn_xac_nhan_thanh_toan(d.ma_don, 'GD-56093402', 'ZALOPAY', 'THANH_CONG');

    -- Lan Phương: đã thanh toán, gửi yêu cầu hủy -> đang chờ quản lý Q1 duyệt
    v_s := _seed_suat('Q1','Phòng 02', now()::date + 3, '16:00');
    d := fn_tao_don('ONLINE', v_s, _seed_ghe(v_s, '{E05,E06}'), v_lan, '[]', NULL, NULL, NULL, 'WEB');
    PERFORM fn_xac_nhan_thanh_toan(d.ma_don, 'GD-56093511', 'MOMO', 'THANH_CONG');
    PERFORM fn_gui_yeu_cau_huy(d.ma_don, v_lan, 'HUY_VE', 'Thay đổi lịch trình cá nhân');

    -- Minh Khôi: đặt nhầm suất 2D, xin đổi sang suất khác cùng phim & cùng rạp -> chờ duyệt
    v_s := _seed_suat('Q1','Phòng 04', now()::date + 2, '19:00');
    d := fn_tao_don('ONLINE', v_s, _seed_ghe(v_s, '{F07,F08}'), v_khoi, '[]', NULL, NULL, NULL, 'WEB');
    PERFORM fn_xac_nhan_thanh_toan(d.ma_don, 'GD-56093620', 'THE_ATM_VISA', 'THANH_CONG');
    PERFORM fn_gui_yeu_cau_huy(d.ma_don, v_khoi, 'DOI_SUAT', 'Đặt nhầm suất chiếu, xin đổi sang khung giờ khác',
                               (SELECT sc2.ma_suat
                                  FROM suat_chieu sc1
                                  JOIN phong_chieu pc1 ON pc1.ma_phong = sc1.ma_phong
                                  JOIN suat_chieu sc2 ON sc2.ma_phim = sc1.ma_phim AND sc2.ma_suat <> sc1.ma_suat
                                  JOIN phong_chieu pc2 ON pc2.ma_phong = sc2.ma_phong AND pc2.ma_rap = pc1.ma_rap
                                 WHERE sc1.ma_suat = v_s
                                   AND sc2.trang_thai = 'MO_BAN'
                                   AND sc2.gio_bat_dau > now()
                                 ORDER BY sc2.gio_bat_dau LIMIT 1));

    -- Khách demo: thanh toán thất bại (mã 51) rồi hết giờ giữ ghế, sau đó cổng báo đã trừ tiền -> chờ đối soát (gắn khiếu nại CS-40918)
    v_s := _seed_suat('Q1','Phòng 01', now()::date + 1, '21:30');
    d := fn_tao_don('ONLINE', v_s, _seed_ghe(v_s, '{G05,G06}'), v_khach, '[]', NULL, NULL, NULL, 'WEB');
    PERFORM fn_xac_nhan_thanh_toan(d.ma_don, 'GD-56093700', 'MOMO', 'THAT_BAI', '{"ma":"51"}', '51', 'Số dư ví không đủ');
    UPDATE don_dat_ve SET han_thanh_toan = now() - interval '1 second' WHERE ma_don = d.ma_don;
    UPDATE ghe_theo_suat SET han_giu_ghe = now() - interval '1 second' WHERE ma_don_giu = d.ma_don;
    v_kq := fn_xac_nhan_thanh_toan(d.ma_don, 'GD-56093701', 'MOMO', 'THANH_CONG', '{"ghi_chu":"phản hồi đến sau khi hết giờ giữ ghế"}');

    -- Thêm vài đơn online sắp chiếu của khách khác để sơ đồ ghế có ghế đã bán
    FOR s IN SELECT ma_suat FROM suat_chieu WHERE gio_bat_dau > now() + interval '1 hour' AND gio_bat_dau < now() + interval '3 days' ORDER BY ma_suat LOOP
        i := i + 1;
        d := fn_tao_don('ONLINE', s.ma_suat, _seed_ghe_ngau_nhien(s.ma_suat, 2),
                        (SELECT ma_nguoi_dung FROM nguoi_dung WHERE ma_vai_tro='KHACH_HANG' AND email NOT IN ('khach.demo@example.com') ORDER BY random() LIMIT 1),
                        CASE WHEN i % 3 = 0 THEN '[{"ma_san_pham":2,"so_luong":1}]'::jsonb ELSE '[]'::jsonb END, NULL, NULL, NULL, 'WEB');
        PERFORM fn_xac_nhan_thanh_toan(d.ma_don, 'GD-' || (57000000 + d.ma_don), (ARRAY['MOMO','ZALOPAY','THE_ATM_VISA'])[1 + i % 3], 'THANH_CONG');
    END LOOP;

    -- Ca chiều đang mở của Lê Thu Hà (Quầy 02, Q1) với 3 đơn tại quầy cho suất sắp chiếu gần nhất
    INSERT INTO ca_lam (so_bien_ban, ma_nhan_vien, ma_rap, quay, ten_ca, gio_bat_dau_ca, gio_ket_thuc_ca, mo_ca_luc, tien_dau_ca)
    VALUES ('KC-' || to_char(now()::date,'DDMM') || '-Q02-CHIEU', _seed_nd('thuha.nv@xitrum.vn'),
            (SELECT ma_rap FROM rap_chieu_phim WHERE ma_code='Q1'), 'Quầy 02', 'CHIEU',
            date_trunc('hour', now()) - interval '1 hour', date_trunc('hour', now()) + interval '7 hours',
            date_trunc('hour', now()) - interval '1 hour' - interval '5 min', 1000000)
    RETURNING ma_ca INTO v_ca;

    SELECT sc.ma_suat INTO v_s FROM suat_chieu sc JOIN phong_chieu pc USING (ma_phong) JOIN rap_chieu_phim r USING (ma_rap)
     WHERE r.ma_code = 'Q1' AND sc.gio_bat_dau > now() + interval '10 min' ORDER BY sc.gio_bat_dau LIMIT 1;
    d := fn_tao_don('TAI_QUAY', v_s, _seed_ghe_ngau_nhien(v_s, 2), NULL, '[{"ma_san_pham":1,"so_luong":1}]', NULL, v_ca);
    PERFORM fn_xac_nhan_thanh_toan(d.ma_don, 'POS-' || d.so_don, 'TIEN_MAT', 'THANH_CONG', '{}', NULL, NULL, (ceil(d.tong_tien / 100000.0) * 100000)::int);
    d := fn_tao_don('TAI_QUAY', v_s, _seed_ghe_ngau_nhien(v_s, 1), NULL, '[]', 'HSSV30', v_ca, 'HSSV');
    PERFORM fn_xac_nhan_thanh_toan(d.ma_don, 'POS-' || d.so_don, 'THE_POS', 'THANH_CONG');
    d := fn_tao_don('TAI_QUAY', v_s, _seed_ghe_ngau_nhien(v_s, 3), NULL, '[{"ma_san_pham":3,"so_luong":2}]', NULL, v_ca);
    PERFORM fn_xac_nhan_thanh_toan(d.ma_don, 'POS-' || d.so_don, 'QR_NGAN_HANG', 'THANH_CONG');
END $$;

-- =====================================================================
-- Khiếu nại (như trang web/khieu-nai.html và admin/khieu-nai.html)
-- =====================================================================
INSERT INTO khieu_nai (so_khieu_nai, ma_nguoi_dung, ma_don, ma_rap, loai_khieu_nai, tieu_de, noi_dung, so_dien_thoai_lien_he,
                       muc_uu_tien, trang_thai, ngay_gui)
SELECT 'CS-40918', d.ma_nguoi_dung, d.ma_don, (SELECT ma_rap FROM rap_chieu_phim WHERE ma_code='Q1'), 'THANH_TOAN',
       'Đã trừ tiền ví MoMo nhưng chưa nhận được mã QR vé',
       'Mình đặt 2 vé VIP và thanh toán qua MoMo. Tiền đã trừ nhưng mục Vé của tôi vẫn chưa hiển thị mã QR.',
       '0909123482', 'CAO', 'CHO_XU_LY', now() - interval '5 minutes'
FROM don_dat_ve d JOIN giao_dich_thanh_toan g USING (ma_don) WHERE g.ma_tham_chieu = 'GD-56093701';

INSERT INTO khieu_nai (so_khieu_nai, ma_nguoi_dung, ma_don, ma_rap, loai_khieu_nai, tieu_de, noi_dung, so_dien_thoai_lien_he,
                       muc_uu_tien, trang_thai, ghi_chu_noi_bo, ma_nguoi_xu_ly, ngay_gui)
SELECT 'CS-40812', _seed_nd('khach.demo@example.com'),
       (SELECT ma_don FROM don_dat_ve WHERE ma_nguoi_dung = _seed_nd('khach.demo@example.com') AND trang_thai = 'DA_THANH_TOAN' ORDER BY ma_don LIMIT 1),
       (SELECT ma_rap FROM rap_chieu_phim WHERE ma_code='Q1'), 'THANH_TOAN',
       'Hoàn tiền giao dịch trùng lặp MoMo', 'Ví MoMo bị trừ 2 lần cho cùng một đơn.', '0909123482',
       'THUONG', 'DANG_XU_LY', 'Bộ phận kế toán đang đối soát mã GD', _seed_nd('quanly.q1@xitrum.vn'), now() - interval '1 day';

INSERT INTO khieu_nai (so_khieu_nai, ma_nguoi_dung, ma_don, ma_rap, loai_khieu_nai, tieu_de, noi_dung, so_dien_thoai_lien_he,
                       muc_uu_tien, trang_thai, phan_hoi_khach, ma_nguoi_xu_ly, ngay_gui, ngay_xu_ly)
VALUES ('CS-40295', _seed_nd('quocbao@example.com'), NULL, (SELECT ma_rap FROM rap_chieu_phim WHERE ma_code='Q1'), 'PHONG_CHIEU',
        'Ghế D08 bị kẹt tay vịn tại Phòng 02', 'Tay vịn ghế D08 không gập được trong suốt suất chiếu.', '0909456789',
        'THUONG', 'DA_GIAI_QUYET', 'Đã đổi ghế VIP miễn phí và tặng 01 voucher Combo Solo.', _seed_nd('quanly.q1@xitrum.vn'),
        now() - interval '2 days', now() - interval '2 days' + interval '1 hour');

SELECT fn_tinh_hang(ma_nguoi_dung) FROM nguoi_dung WHERE ma_vai_tro='KHACH_HANG';
UPDATE ve_dien_tu SET ticket_type_id=(SELECT id FROM ticket_types WHERE code='ADULT');
UPDATE ghe_theo_suat SET ticket_type_id=(SELECT id FROM ticket_types WHERE code='ADULT') WHERE ma_don_giu IS NOT NULL;

-- Dọn hàm tạm
DROP FUNCTION _seed_don_qua_khu(text, bigint, int[], bigint, bigint, text, timestamptz, jsonb, boolean);
DROP FUNCTION _seed_ghe_ngau_nhien(bigint, int);
DROP FUNCTION _seed_ghe(bigint, text[]);
DROP FUNCTION _seed_suat(text, text, date, text);
DROP FUNCTION _seed_nd(text);

\if :{?test_as_of}
SET LOCAL search_path = public;
DROP SCHEMA xitrum_test_clock CASCADE;
\endif

COMMIT;
