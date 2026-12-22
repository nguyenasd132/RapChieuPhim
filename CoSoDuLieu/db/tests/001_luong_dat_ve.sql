-- Kiểm thử luồng đặt vé. Mỗi khối tạo dữ liệu giao dịch của riêng nó.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL timezone = 'Asia/Ho_Chi_Minh';
SET LOCAL plpgsql.check_asserts = on;
\ir support/clock.sql
\ir support/fixtures.sql

CREATE FUNCTION pg_temp.nd(p_email text) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  khach_id bigint;
BEGIN
  SELECT ma_nguoi_dung INTO STRICT khach_id FROM nguoi_dung WHERE email = p_email;
  RETURN khach_id;
END $$;

CREATE FUNCTION pg_temp.ky_vong_loi(p_ten text, p_sql text, p_ma text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF split_part(SQLERRM, ':', 1) = p_ma OR SQLSTATE = p_ma THEN
      RETURN;
    END IF;
    RAISE EXCEPTION 'LOI % -> lỗi khác: % %', p_ten, SQLSTATE, SQLERRM;
  END;
  RAISE EXCEPTION 'LOI % (không bị chặn)', p_ten;
END $$;


DO $dat_ve_online$
DECLARE
  kh bigint := pg_temp.nd('khach.demo@example.com');
  kh2 bigint := pg_temp.nd('lanphuong@example.com');
  s bigint; g int[]; d don_dat_ve; kq jsonb;
BEGIN
  s := pg_temp.suat_mau('Test 001 online', now() + interval '2 days'); g := pg_temp.ghe_trong(s, 2);
  d := fn_tao_don('ONLINE', s, g, kh, '[{"ma_san_pham":2,"so_luong":1}]');
  ASSERT d.trang_thai = 'CHO_THANH_TOAN' AND d.han_thanh_toan BETWEEN now() + interval '4 min 59 s' AND now() + interval '5 min 1 s', 'Luồng 1 tạo đơn';

  PERFORM pg_temp.ky_vong_loi('Hai người không giữ cùng ghế',
     format('SELECT fn_tao_don(%L, %s, %L::int[], %s)', 'ONLINE', s, g, kh2), 'GHE_DA_CO_NGUOI_GIU');

  kq := fn_xac_nhan_thanh_toan(d.ma_don, 'TEST-GD-1', 'MOMO', 'CHO_XU_LY');
  ASSERT kq->>'ket_qua' = 'CHO_XU_LY', 'Giao dịch chờ xác nhận';
  kq := fn_xac_nhan_thanh_toan(d.ma_don, 'TEST-GD-1', 'MOMO', 'THAT_BAI', '{}', '51', 'Số dư không đủ');
  ASSERT kq->>'ket_qua' = 'THAT_BAI' AND (SELECT trang_thai FROM ghe_theo_suat WHERE ma_suat = s AND ma_ghe = g[1]) = 'DANG_GIU', 'thất bại';
  kq := fn_xac_nhan_thanh_toan(d.ma_don, 'TEST-GD-2', 'MOMO', 'THANH_CONG');
  ASSERT kq->>'ket_qua' = 'THANH_CONG' AND jsonb_array_length(kq->'ve') = 2, 'thành công';
  kq := fn_xac_nhan_thanh_toan(d.ma_don, 'TEST-GD-2', 'MOMO', 'THANH_CONG');
  ASSERT (kq->>'trung_lap')::boolean AND (SELECT count(*) FROM ve_dien_tu WHERE ma_don = d.ma_don) = 2, 'trùng';
END $dat_ve_online$;

DO $het_gio_giu_ghe$
DECLARE
  kh bigint := pg_temp.nd('khach.demo@example.com');
  kh2 bigint := pg_temp.nd('lanphuong@example.com');
  s bigint; g int[]; d2 don_dat_ve; kq jsonb;
BEGIN
  s := pg_temp.suat_mau('Test 001 hết hạn', now() + interval '2 days');
  g := pg_temp.ghe_trong(s, 1);
  d2 := fn_tao_don('ONLINE', s, g, kh2);
  UPDATE don_dat_ve SET han_thanh_toan = now() - interval '1 s' WHERE ma_don = d2.ma_don;
  UPDATE ghe_theo_suat SET han_giu_ghe = now() - interval '1 s' WHERE ma_don_giu = d2.ma_don;
  kq := fn_xac_nhan_thanh_toan(d2.ma_don, 'TEST-GD-3', 'ZALOPAY', 'THANH_CONG');
  ASSERT kq->>'ket_qua' = 'HET_GIO_GIU_GHE' AND (SELECT trang_thai FROM ghe_theo_suat WHERE ma_suat = s AND ma_ghe = g[1]) = 'TRONG', 'hết giờ';
  d2 := fn_tao_don('ONLINE', s, g, kh);
  ASSERT d2.trang_thai = 'CHO_THANH_TOAN';
  ASSERT (SELECT ma_don_giu FROM ghe_theo_suat WHERE ma_suat = s AND ma_ghe = g[1]) = d2.ma_don;
  PERFORM fn_huy_don_chua_thanh_toan(d2.ma_don);
END $het_gio_giu_ghe$;

DO $bao_tri_va_khuyen_mai$
DECLARE
  kh bigint := pg_temp.nd('khach.demo@example.com');
  s bigint; d2 don_dat_ve;
BEGIN
  s := pg_temp.suat_mau('Test 001 khuyến mãi', now() + interval '2 days');
  PERFORM pg_temp.ky_vong_loi('Không giữ ghế bảo trì A01',
     format('SELECT fn_tao_don(%L, %s, (SELECT array_agg(ma_ghe) FROM ghe g JOIN suat_chieu s USING (ma_phong) WHERE s.ma_suat=%s AND g.ten_ghe=%L), %s)', 'ONLINE', s, s, 'A01', kh), 'GHE_BAO_TRI');
  PERFORM pg_temp.ky_vong_loi('XITRUM20 cần tối thiểu 2 vé',
     format('SELECT fn_tao_don(%L, %s, %L::int[], %s, %L, %L)', 'ONLINE', s, pg_temp.ghe_trong(s,1), kh, '[]', 'XITRUM20'), 'KM_CHUA_DU_DIEU_KIEN');
  PERFORM pg_temp.ky_vong_loi('THU3VUIVE đang tạm dừng',
     format('SELECT fn_tao_don(%L, %s, %L::int[], %s, %L, %L)', 'ONLINE', s, pg_temp.ghe_trong(s,1), kh, '[]', 'THU3VUIVE'), 'KM_TAM_DUNG');
  PERFORM pg_temp.ky_vong_loi('XITRUM40 cần mua combo',
     format('SELECT fn_tao_don(%L, %s, %L::int[], %s, %L, %L)', 'ONLINE', s, pg_temp.ghe_trong(s,1), kh, '[]', 'XITRUM40'), 'KM_CAN_COMBO');
  d2 := fn_tao_don('ONLINE', s, pg_temp.ghe_trong(s, 2), kh, '[]', 'XITRUM20');
  ASSERT d2.so_tien_giam = round(d2.tien_ve * 0.2) AND d2.tong_tien = d2.tien_ve - d2.so_tien_giam;
  PERFORM fn_huy_don_chua_thanh_toan(d2.ma_don);
END $bao_tri_va_khuyen_mai$;

DO $lich_chieu$
DECLARE
  kh bigint := pg_temp.nd('khach.demo@example.com');
  s bigint; d don_dat_ve; kq jsonb;
BEGIN
  s := pg_temp.suat_mau('Test 001 khóa suất', now() + interval '2 days');
  d := fn_tao_don('ONLINE', s, pg_temp.ghe_trong(s, 1), kh);
  kq := fn_xac_nhan_thanh_toan(d.ma_don, 'TEST-GD-LICH', 'MOMO', 'THANH_CONG');
  ASSERT kq->>'ket_qua' = 'THANH_CONG';
  PERFORM pg_temp.ky_vong_loi('Chặn trùng lịch phòng (kể cả 15 phút dọn phòng)',
     format('INSERT INTO suat_chieu (ma_phim, ma_phong, ma_dinh_dang, gio_bat_dau, gia_thuong, gia_vip, gia_sweetbox)
             SELECT ma_phim, ma_phong, ma_dinh_dang, gio_ket_thuc + interval %L, 1, 1, 1 FROM suat_chieu WHERE ma_suat = %s', '10 min', s), '23P01');
  PERFORM pg_temp.ky_vong_loi('Không đổi giờ suất đã bán vé',
     format('UPDATE suat_chieu SET gio_bat_dau = gio_bat_dau + interval %L WHERE ma_suat = %s', '1 hour', d.ma_suat), 'SUAT_DA_CO_VE');
  PERFORM pg_temp.ky_vong_loi('Không xóa suất đã bán vé', format('DELETE FROM suat_chieu WHERE ma_suat = %s', d.ma_suat), 'SUAT_DA_CO_VE');
END $lich_chieu$;

DO $ban_quay_soat_ve_ket_ca$
DECLARE
  nv bigint; nv_q7 bigint := pg_temp.nd('ngocanh.nv@xitrum.vn');
  s bigint; s_khac bigint; v_ca bigint; c ca_lam; d2 don_dat_ve; kq jsonb; v_qr text;
BEGIN
  c := pg_temp.ca_mau('test-001-quay');
  v_ca := c.ma_ca;
  nv := c.ma_nhan_vien;
  s := pg_temp.suat_mau('Test 001 soát vé', now() + interval '1 hour');
  s_khac := pg_temp.suat_mau('Test 001 sai rạp', now() + interval '1 hour', 'Q7');
  d2 := fn_tao_don('TAI_QUAY', s, pg_temp.ghe_trong(s, 2), NULL, '[{"ma_san_pham":1,"so_luong":1}]', NULL, v_ca);
  kq := fn_xac_nhan_thanh_toan(d2.ma_don, 'POS-TEST-1', 'TIEN_MAT', 'THANH_CONG', '{}', NULL, NULL, 500000);
  ASSERT kq->>'ket_qua' = 'THANH_CONG' AND (kq->>'tien_thua')::int = 500000 - d2.tong_tien;
  UPDATE ve_dien_tu SET so_lan_in = so_lan_in + 1 WHERE ma_don = d2.ma_don;
  ASSERT (SELECT count(*) FROM ve_dien_tu WHERE ma_don = d2.ma_don AND so_lan_in = 1) = 2;
  PERFORM pg_temp.ky_vong_loi('Quầy Q1 không bán suất của Q7',
     format('SELECT fn_tao_don(%L, %s, %L::int[], NULL, %L, NULL, %s)', 'TAI_QUAY', s_khac,
            pg_temp.ghe_trong(s_khac,1), '[]', v_ca), 'SAI_RAP');

  -- Mở khung soát để kiểm tra vé của suất fixture sau một giờ.
  SELECT ma_qr::text INTO v_qr FROM ve_dien_tu WHERE ma_don = d2.ma_don ORDER BY so_ve LIMIT 1;
  UPDATE cau_hinh_he_thong SET gia_tri=jsonb_set(gia_tri,'{mo_truoc_phut}','1440') WHERE khoa='soat_ve';
  kq := fn_soat_ve(v_qr, nv_q7);
  ASSERT kq->>'ma_loi' = 'SAI_RAP', 'sai rạp';
  kq := fn_soat_ve(v_qr, nv, s_khac);
  ASSERT kq->>'ma_loi' = 'SAI_SUAT', 'sai suất';
  kq := fn_soat_ve(v_qr, nv, s);
  ASSERT (kq->>'hop_le')::boolean, 'soát';
  kq := fn_soat_ve(v_qr, nv, s);
  ASSERT kq->>'ma_loi' = 'VE_DA_SU_DUNG', 'dùng lại';

  SELECT * INTO kq FROM (SELECT to_jsonb(v) FROM v_doi_soat_ca v WHERE ma_ca = v_ca) x;
  PERFORM pg_temp.ky_vong_loi('Lệch tiền phải ghi chú',
     format('SELECT fn_chot_ca(%s, %L::jsonb)', v_ca, '{"500000":1}'), 'CAN_GHI_CHU_CHENH_LECH');
  c := fn_chot_ca(v_ca, jsonb_build_object('1000', (kq->>'tien_mat_trong_ket')::int / 1000,
      '500', ((kq->>'tien_mat_trong_ket')::int % 1000) / 500));
  ASSERT c.chenh_lech = 0 AND c.so_ve_he_thong = (kq->>'so_ve')::int, 'kết ca';
  PERFORM pg_temp.ky_vong_loi('Ca đã chốt không sửa được', format('UPDATE ca_lam SET tien_dau_ca = 0 WHERE ma_ca = %s', v_ca), 'CA_DA_CHOT');
  PERFORM pg_temp.ky_vong_loi('Ca đã chốt không bán được vé',
     format('SELECT fn_tao_don(%L, %s, %L::int[], NULL, %L, NULL, %s)', 'TAI_QUAY', s, pg_temp.ghe_trong(s,1), '[]', v_ca), 'CA_DA_CHOT');
END $ban_quay_soat_ve_ket_ca$;

DO $huy_ve_va_hoan_tien$
DECLARE
  kh bigint := pg_temp.nd('khach.demo@example.com');
  ql bigint := pg_temp.nd('quanly.q1@xitrum.vn'); ql7 bigint := pg_temp.nd('quanly.q7@xitrum.vn');
  s bigint; d don_dat_ve; kq jsonb; yc yeu_cau_huy_ve; dt_truoc bigint; dt_sau bigint; v_rap smallint;
BEGIN
  s := pg_temp.suat_mau('Test 001 đủ hạn hủy', now() + interval '2 days');
  d := fn_tao_don('ONLINE', s, pg_temp.ghe_trong(s, 1), kh);
  kq := fn_xac_nhan_thanh_toan(d.ma_don, 'TEST-GD-HUY', 'MOMO', 'THANH_CONG');
  ASSERT kq->>'ket_qua' = 'THANH_CONG';
  SELECT pc.ma_rap INTO v_rap FROM suat_chieu sc JOIN phong_chieu pc USING (ma_phong) WHERE sc.ma_suat = d.ma_suat;
  SELECT sum(doanh_thu_thuan) INTO dt_truoc FROM v_doanh_thu_don WHERE ma_rap = v_rap;
  yc := fn_gui_yeu_cau_huy(d.ma_don, kh, 'HUY_VE', 'Thay đổi lịch trình cá nhân');
  ASSERT yc.ma_yeu_cau IS NOT NULL AND yc.tien_hoan = d.tong_tien;
  PERFORM pg_temp.ky_vong_loi('Khách không tự duyệt hoàn',
     format('SELECT fn_duyet_yeu_cau_huy(%s, %s, true)', yc.ma_yeu_cau, kh), 'KHONG_CO_QUYEN');
  PERFORM pg_temp.ky_vong_loi('Quản lý rạp khác không duyệt',
     format('SELECT fn_duyet_yeu_cau_huy(%s, %s, true)', yc.ma_yeu_cau, ql7), 'KHONG_CO_QUYEN');
  yc := fn_duyet_yeu_cau_huy(yc.ma_yeu_cau, ql, true, 'Đủ điều kiện');
  ASSERT yc.trang_thai='DA_DUYET' AND (SELECT sum(doanh_thu_thuan) FROM v_doanh_thu_don WHERE ma_rap=v_rap)=dt_truoc;
  PERFORM fn_cap_nhat_hoan((SELECT id FROM refunds WHERE booking_id=d.ma_don AND reason_code='CUSTOMER_REQUEST'),'DONE','TEST-HT-1');
  SELECT * INTO yc FROM yeu_cau_huy_ve WHERE ma_yeu_cau=yc.ma_yeu_cau;
  SELECT sum(doanh_thu_thuan) INTO dt_sau FROM v_doanh_thu_don WHERE ma_rap = v_rap;
  ASSERT yc.trang_thai = 'DA_HOAN_TIEN' AND dt_truoc - dt_sau = yc.tien_hoan
     AND NOT EXISTS (SELECT 1 FROM ve_dien_tu WHERE ma_don = d.ma_don AND trang_thai <> 'DA_HUY')
     AND NOT EXISTS (SELECT 1 FROM ghe_theo_suat WHERE ma_don_giu = d.ma_don), 'hoàn vé';
END $huy_ve_va_hoan_tien$;

DO $tu_choi_huy_sat_gio$
DECLARE
  kh bigint := pg_temp.nd('khach.demo@example.com');
  s bigint; d don_dat_ve; kq jsonb;
BEGIN
  s := pg_temp.suat_mau('Test 001 dưới 24 giờ', now() + interval '20 hours');
  d := fn_tao_don('ONLINE', s, pg_temp.ghe_trong(s, 1), kh);
  kq := fn_xac_nhan_thanh_toan(d.ma_don, 'TEST-GD-HUY-MUON', 'MOMO', 'THANH_CONG');
  ASSERT kq->>'ket_qua' = 'THANH_CONG';
  PERFORM pg_temp.ky_vong_loi('Không hủy vé khi còn dưới 24 giờ',
     format('SELECT fn_gui_yeu_cau_huy(%s, %s, %L, %L)', d.ma_don, kh, 'HUY_VE', 'Hủy sát giờ'), 'QUA_HAN_HUY');
END $tu_choi_huy_sat_gio$;

DO $phan_quyen$
DECLARE
  kh bigint := pg_temp.nd('khach.demo@example.com');
  ql bigint := pg_temp.nd('quanly.q1@xitrum.vn'); nv bigint := pg_temp.nd('thuha.nv@xitrum.vn');
BEGIN
  ASSERT fn_co_quyen(kh, 've:dat_online') AND NOT fn_co_quyen(kh, 'doanh_thu:xem') AND fn_co_quyen(ql, 'doanh_thu:xem') AND NOT fn_co_quyen(nv, 'hoan_ve:duyet'), 'phân quyền';
  PERFORM pg_temp.ky_vong_loi('Khách hàng không mở ca bán vé',
     format('INSERT INTO ca_lam (so_bien_ban, ma_nhan_vien, ma_rap, quay, ten_ca, gio_bat_dau_ca, gio_ket_thuc_ca) VALUES (%L, %s, 1, %L, %L, now(), now() + interval %L)', 'KC-TEST', kh, 'Quầy 09', 'TOI', '8 hours'), 'KHONG_CO_QUYEN');
END $phan_quyen$;

ROLLBACK;
\echo 'PASS 001 Luồng đặt vé: 8/8 kịch bản'
