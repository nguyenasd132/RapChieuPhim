-- =====================================================================
--  File 04: Kiểm thử quy tắc nghiệp vụ và 3 luồng chính.
--  Chạy sau khi nạp 01–03. Toàn bộ nằm trong BEGIN ... ROLLBACK nên không làm bẩn dữ liệu mẫu.
--  Mỗi dòng in ra "OK ..." là đạt; "LOI ..." là sai.
-- =====================================================================
\set ON_ERROR_STOP on
SET client_min_messages = notice;
BEGIN;

CREATE FUNCTION pg_temp.nd(p text) RETURNS bigint LANGUAGE sql AS $$ SELECT ma_nguoi_dung FROM nguoi_dung WHERE email = p $$;
CREATE FUNCTION pg_temp.suat_sap_toi(p_rap text, p_sau interval) RETURNS bigint LANGUAGE sql AS $$
  SELECT s.ma_suat FROM suat_chieu s JOIN phong_chieu pc USING (ma_phong) JOIN rap_chieu_phim r USING (ma_rap)
   WHERE r.ma_code = p_rap AND s.gio_bat_dau > now() + p_sau ORDER BY s.gio_bat_dau LIMIT 1 $$;
CREATE FUNCTION pg_temp.ghe_trong(p_suat bigint, p_so int) RETURNS int[] LANGUAGE sql AS $$
  SELECT array_agg(ma_ghe) FROM (SELECT ma_ghe FROM ghe_theo_suat WHERE ma_suat = p_suat AND trang_thai = 'TRONG' ORDER BY ma_ghe LIMIT p_so) x $$;
-- kỳ vọng lỗi: chạy câu lệnh, đạt nếu lỗi chứa p_ma
CREATE FUNCTION pg_temp.ky_vong_loi(p_ten text, p_sql text, p_ma text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RAISE NOTICE 'LOI  % (không bị chặn)', p_ten;
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM LIKE '%' || p_ma || '%' OR SQLSTATE = p_ma THEN RAISE NOTICE 'OK   % -> %', p_ten, left(SQLERRM, 90);
  ELSE RAISE NOTICE 'LOI  % -> lỗi khác: % %', p_ten, SQLSTATE, SQLERRM; END IF;
END $$;

DO $$
DECLARE
  kh bigint := pg_temp.nd('khach.demo@example.com'); kh2 bigint := pg_temp.nd('lanphuong@example.com');
  nv bigint := pg_temp.nd('thuha.nv@xitrum.vn'); nv_q7 bigint := pg_temp.nd('ngocanh.nv@xitrum.vn');
  ql bigint := pg_temp.nd('quanly.q1@xitrum.vn'); ql7 bigint := pg_temp.nd('quanly.q7@xitrum.vn');
  s bigint; g int[]; d don_dat_ve; d2 don_dat_ve; kq jsonb; v_qr text; yc yeu_cau_huy_ve; v_ca bigint; c ca_lam;
  dt_truoc bigint; dt_sau bigint; v_rap smallint;
BEGIN
  ---------------- Luồng 1: đặt online -> thanh toán -> vé QR ----------------
  s := pg_temp.suat_sap_toi('Q1', interval '1 day'); g := pg_temp.ghe_trong(s, 2);
  d := fn_tao_don('ONLINE', s, g, kh, '[{"ma_san_pham":2,"so_luong":1}]');
  IF d.trang_thai = 'CHO_THANH_TOAN' AND d.han_thanh_toan BETWEEN now() + interval '4 min 59 s' AND now() + interval '5 min 1 s'
     THEN RAISE NOTICE 'OK   Luồng 1: tạo đơn, giữ ghế 5 phút (%), tổng %', d.so_don, d.tong_tien; ELSE RAISE NOTICE 'LOI  Luồng 1 tạo đơn'; END IF;

  PERFORM pg_temp.ky_vong_loi('Hai người không giữ cùng ghế',
     format('SELECT fn_tao_don(%L, %s, %L::int[], %s)', 'ONLINE', s, g, kh2), 'GHE_DA_CO_NGUOI_GIU');

  kq := fn_xac_nhan_thanh_toan(d.ma_don, 'TEST-GD-1', 'MOMO', 'CHO_XU_LY');
  kq := fn_xac_nhan_thanh_toan(d.ma_don, 'TEST-GD-1', 'MOMO', 'THAT_BAI', '{}', '51', 'Số dư không đủ');
  IF kq->>'ket_qua' = 'THAT_BAI' AND (SELECT trang_thai FROM ghe_theo_suat WHERE ma_suat = s AND ma_ghe = g[1]) = 'DANG_GIU'
     THEN RAISE NOTICE 'OK   Thanh toán thất bại: ghế vẫn được giữ'; ELSE RAISE NOTICE 'LOI  thất bại %', kq; END IF;
  kq := fn_xac_nhan_thanh_toan(d.ma_don, 'TEST-GD-2', 'MOMO', 'THANH_CONG');
  IF kq->>'ket_qua' = 'THANH_CONG' AND jsonb_array_length(kq->'ve') = 2
     THEN RAISE NOTICE 'OK   Thanh toán thành công, phát hành % vé QR, +% điểm', jsonb_array_length(kq->'ve'), kq->>'diem_cong';
     ELSE RAISE NOTICE 'LOI  thành công %', kq; END IF;
  kq := fn_xac_nhan_thanh_toan(d.ma_don, 'TEST-GD-2', 'MOMO', 'THANH_CONG');
  IF (kq->>'trung_lap')::boolean AND (SELECT count(*) FROM ve_dien_tu WHERE ma_don = d.ma_don) = 2
     THEN RAISE NOTICE 'OK   Phản hồi trùng mã giao dịch bị bỏ qua, không cấp trùng vé'; ELSE RAISE NOTICE 'LOI  trùng %', kq; END IF;

  -- Hết giờ giữ ghế
  g := pg_temp.ghe_trong(s, 1);
  d2 := fn_tao_don('ONLINE', s, g, kh2);
  UPDATE don_dat_ve SET han_thanh_toan = now() - interval '1 s' WHERE ma_don = d2.ma_don;
  UPDATE ghe_theo_suat SET han_giu_ghe = now() - interval '1 s' WHERE ma_don_giu = d2.ma_don;
  kq := fn_xac_nhan_thanh_toan(d2.ma_don, 'TEST-GD-3', 'ZALOPAY', 'THANH_CONG');
  IF kq->>'ket_qua' = 'HET_GIO_GIU_GHE' AND (SELECT trang_thai FROM ghe_theo_suat WHERE ma_suat = s AND ma_ghe = g[1]) = 'TRONG'
     THEN RAISE NOTICE 'OK   Hết giờ giữ ghế: đơn HET_HAN, nhả ghế, giao dịch chờ đối soát'; ELSE RAISE NOTICE 'LOI  hết giờ %', kq; END IF;
  d2 := fn_tao_don('ONLINE', s, g, kh);
  RAISE NOTICE 'OK   Ghế hết hạn giữ được người khác giữ lại (%)', d2.so_don;
  PERFORM fn_huy_don_chua_thanh_toan(d2.ma_don);

  -- Ghế bảo trì, khuyến mãi
  SELECT ma_suat INTO s FROM suat_chieu sc JOIN phong_chieu pc USING (ma_phong) JOIN rap_chieu_phim r USING (ma_rap)
   WHERE r.ma_code='Q1' AND pc.ten_phong='Phòng 01' AND sc.gio_bat_dau > now() ORDER BY sc.gio_bat_dau LIMIT 1;
  PERFORM pg_temp.ky_vong_loi('Không giữ ghế bảo trì A01',
     format('SELECT fn_tao_don(%L, %s, (SELECT array_agg(ma_ghe) FROM ghe g JOIN suat_chieu s USING (ma_phong) WHERE s.ma_suat=%s AND g.ten_ghe=%L), %s)', 'ONLINE', s, s, 'A01', kh), 'GHE_BAO_TRI');
  PERFORM pg_temp.ky_vong_loi('XITRUM20 cần tối thiểu 2 vé',
     format('SELECT fn_tao_don(%L, %s, %L::int[], %s, %L, %L)', 'ONLINE', s, pg_temp.ghe_trong(s,1), kh, '[]', 'XITRUM20'), 'KM_CHUA_DU_DIEU_KIEN');
  PERFORM pg_temp.ky_vong_loi('THU3VUIVE đang tạm dừng',
     format('SELECT fn_tao_don(%L, %s, %L::int[], %s, %L, %L)', 'ONLINE', s, pg_temp.ghe_trong(s,1), kh, '[]', 'THU3VUIVE'), 'KM_TAM_DUNG');
  PERFORM pg_temp.ky_vong_loi('XITRUM40 cần mua combo',
     format('SELECT fn_tao_don(%L, %s, %L::int[], %s, %L, %L)', 'ONLINE', s, pg_temp.ghe_trong(s,1), kh, '[]', 'XITRUM40'), 'KM_CAN_COMBO');
  d2 := fn_tao_don('ONLINE', s, pg_temp.ghe_trong(s, 2), kh, '[]', 'XITRUM20');
  RAISE NOTICE 'OK   XITRUM20 cho 2 vé: tiền vé %, giảm %, tổng %', d2.tien_ve, d2.so_tien_giam, d2.tong_tien;
  PERFORM fn_huy_don_chua_thanh_toan(d2.ma_don);

  ---------------- Lịch chiếu: chặn trùng phòng, khóa suất có vé ----------------
  PERFORM pg_temp.ky_vong_loi('Chặn trùng lịch phòng (kể cả 15 phút dọn phòng)',
     format('INSERT INTO suat_chieu (ma_phim, ma_phong, ma_dinh_dang, gio_bat_dau, gia_thuong, gia_vip, gia_sweetbox)
             SELECT ma_phim, ma_phong, ma_dinh_dang, gio_ket_thuc + interval %L, 1, 1, 1 FROM suat_chieu WHERE ma_suat = %s', '10 min', s), '23P01');
  PERFORM pg_temp.ky_vong_loi('Không đổi giờ suất đã bán vé',
     format('UPDATE suat_chieu SET gio_bat_dau = gio_bat_dau + interval %L WHERE ma_suat = %s', '1 hour', d.ma_suat), 'SUAT_DA_CO_VE');
  PERFORM pg_temp.ky_vong_loi('Không xóa suất đã bán vé', format('DELETE FROM suat_chieu WHERE ma_suat = %s', d.ma_suat), 'SUAT_DA_CO_VE');

  ---------------- Luồng 2: bán tại quầy -> in vé -> kiểm tra vé -> kết ca ----------------
  SELECT ma_ca INTO v_ca FROM ca_lam WHERE ma_nhan_vien = nv AND trang_thai = 'DANG_MO';
  s := pg_temp.suat_sap_toi('Q1', interval '20 min');
  d2 := fn_tao_don('TAI_QUAY', s, pg_temp.ghe_trong(s, 2), NULL, '[{"ma_san_pham":1,"so_luong":1}]', NULL, v_ca);
  kq := fn_xac_nhan_thanh_toan(d2.ma_don, 'POS-TEST-1', 'TIEN_MAT', 'THANH_CONG', '{}', NULL, NULL, 500000);
  RAISE NOTICE 'OK   Luồng 2: bán tại quầy % tổng %, khách đưa 500.000 thối %', d2.so_don, d2.tong_tien, kq->>'tien_thua';
  UPDATE ve_dien_tu SET so_lan_in = so_lan_in + 1 WHERE ma_don = d2.ma_don;
  PERFORM pg_temp.ky_vong_loi('Quầy Q1 không bán suất của Q7',
     format('SELECT fn_tao_don(%L, %s, %L::int[], NULL, %L, NULL, %s)', 'TAI_QUAY', pg_temp.suat_sap_toi('Q7', interval '1 hour'),
            pg_temp.ghe_trong(pg_temp.suat_sap_toi('Q7', interval '1 hour'),1), '[]', v_ca), 'SAI_RAP');

  -- Kiểm tra vé: dời giờ chiếu của 1 vé về gần hiện tại để nằm trong khung soát (chỉ trong giao dịch test)
  SELECT ma_qr::text INTO v_qr FROM ve_dien_tu WHERE ma_don = d2.ma_don ORDER BY so_ve LIMIT 1;
  ALTER TABLE suat_chieu DISABLE TRIGGER t_suat_chieu_truoc_ghi;
  UPDATE suat_chieu SET gio_bat_dau = now() + interval '10 min', gio_ket_thuc = now() + interval '2 hours', gio_don_xong = now() + interval '2 hours 15 min' WHERE ma_suat = s;
  ALTER TABLE suat_chieu ENABLE TRIGGER t_suat_chieu_truoc_ghi;
  kq := fn_soat_ve(v_qr, nv_q7);
  IF kq->>'ma_loi' = 'SAI_RAP' THEN RAISE NOTICE 'OK   Nhân viên rạp khác không kiểm tra được vé'; ELSE RAISE NOTICE 'LOI  sai rạp %', kq; END IF;
  kq := fn_soat_ve(v_qr, nv, s + 1);
  IF kq->>'ma_loi' = 'SAI_SUAT' THEN RAISE NOTICE 'OK   Vé sai suất bị từ chối'; ELSE RAISE NOTICE 'LOI  sai suất %', kq; END IF;
  kq := fn_soat_ve(v_qr, nv, s);
  IF (kq->>'hop_le')::boolean THEN RAISE NOTICE 'OK   Vé QR hợp lệ, cho vào ghế %', kq->>'ghe'; ELSE RAISE NOTICE 'LOI  soát %', kq; END IF;
  kq := fn_soat_ve(v_qr, nv, s);
  IF kq->>'ma_loi' = 'VE_DA_SU_DUNG' THEN RAISE NOTICE 'OK   Vé QR chỉ dùng một lần'; ELSE RAISE NOTICE 'LOI  dùng lại %', kq; END IF;

  SELECT * INTO kq FROM (SELECT to_jsonb(v) FROM v_doi_soat_ca v WHERE ma_ca = v_ca) x;
  PERFORM pg_temp.ky_vong_loi('Lệch tiền phải ghi chú',
     format('SELECT fn_chot_ca(%s, %L::jsonb)', v_ca, '{"500000":1}'), 'CAN_GHI_CHU_CHENH_LECH');
  c := fn_chot_ca(v_ca, jsonb_build_object('1000', (kq->>'tien_mat_trong_ket')::int / 1000));
  IF c.chenh_lech = 0 AND c.so_ve_he_thong = (kq->>'so_ve')::int
     THEN RAISE NOTICE 'OK   Kết ca khớp: % vé, tổng thu %, tiền mặt %', c.so_ve_he_thong, c.tong_thu_he_thong, c.tien_mat_he_thong;
     ELSE RAISE NOTICE 'LOI  kết ca %', to_jsonb(c); END IF;
  PERFORM pg_temp.ky_vong_loi('Ca đã chốt không sửa được', format('UPDATE ca_lam SET tien_dau_ca = 0 WHERE ma_ca = %s', v_ca), 'CA_DA_CHOT');
  PERFORM pg_temp.ky_vong_loi('Ca đã chốt không bán được vé',
     format('SELECT fn_tao_don(%L, %s, %L::int[], NULL, %L, NULL, %s)', 'TAI_QUAY', pg_temp.suat_sap_toi('Q1', interval '1 day'), pg_temp.ghe_trong(pg_temp.suat_sap_toi('Q1', interval '1 day'),1), '[]', v_ca), 'CA_DA_CHOT');

  ---------------- Luồng 3: khách hủy vé -> quản lý duyệt -> doanh thu trừ hoàn ----------------
  SELECT d3.* INTO d FROM don_dat_ve d3 JOIN suat_chieu sc USING (ma_suat)
   WHERE d3.ma_nguoi_dung = kh AND d3.trang_thai = 'DA_THANH_TOAN' AND sc.gio_bat_dau > now() + interval '1 day 1 hour'
   ORDER BY sc.gio_bat_dau DESC LIMIT 1;
  SELECT pc.ma_rap INTO v_rap FROM suat_chieu sc JOIN phong_chieu pc USING (ma_phong) WHERE sc.ma_suat = d.ma_suat;
  SELECT sum(doanh_thu_thuan) INTO dt_truoc FROM v_doanh_thu_don WHERE ma_rap = v_rap;
  yc := fn_gui_yeu_cau_huy(d.ma_don, kh, 'HUY_VE', 'Thay đổi lịch trình cá nhân');
  RAISE NOTICE 'OK   Luồng 3: gửi yêu cầu % hoàn %', yc.so_yeu_cau, yc.tien_hoan;
  PERFORM pg_temp.ky_vong_loi('Khách không tự duyệt hoàn',
     format('SELECT fn_duyet_yeu_cau_huy(%s, %s, true)', yc.ma_yeu_cau, kh), 'KHONG_CO_QUYEN');
  PERFORM pg_temp.ky_vong_loi('Quản lý rạp khác không duyệt',
     format('SELECT fn_duyet_yeu_cau_huy(%s, %s, true)', yc.ma_yeu_cau, CASE WHEN v_rap = 1 THEN ql7 ELSE ql END), 'KHONG_CO_QUYEN');
  yc := fn_duyet_yeu_cau_huy(yc.ma_yeu_cau, CASE WHEN v_rap = 1 THEN ql ELSE ql7 END, true, 'Đủ điều kiện');
  SELECT sum(doanh_thu_thuan) INTO dt_sau FROM v_doanh_thu_don WHERE ma_rap = v_rap;
  IF yc.trang_thai = 'DA_HOAN_TIEN' AND dt_truoc - dt_sau = yc.tien_hoan
     AND NOT EXISTS (SELECT 1 FROM ve_dien_tu WHERE ma_don = d.ma_don AND trang_thai <> 'DA_HUY')
     AND NOT EXISTS (SELECT 1 FROM ghe_theo_suat WHERE ma_don_giu = d.ma_don)
     THEN RAISE NOTICE 'OK   Duyệt hoàn: vé hủy, ghế mở bán lại, doanh thu giảm đúng % đ', dt_truoc - dt_sau;
     ELSE RAISE NOTICE 'LOI  hoàn vé % % %', yc.trang_thai, dt_truoc, dt_sau; END IF;

  PERFORM pg_temp.ky_vong_loi('Không hủy vé khi còn dưới 24 giờ',
     format('SELECT fn_gui_yeu_cau_huy((SELECT d.ma_don FROM don_dat_ve d JOIN suat_chieu s USING (ma_suat) WHERE d.trang_thai=%L AND d.ma_nguoi_dung IS NOT NULL AND s.gio_bat_dau BETWEEN now() AND now() + interval %L LIMIT 1), (SELECT d.ma_nguoi_dung FROM don_dat_ve d JOIN suat_chieu s USING (ma_suat) WHERE d.trang_thai=%L AND d.ma_nguoi_dung IS NOT NULL AND s.gio_bat_dau BETWEEN now() AND now() + interval %L LIMIT 1), %L, %L)',
            'DA_THANH_TOAN', '20 hours', 'DA_THANH_TOAN', '20 hours', 'HUY_VE', 'test'), 'QUA_HAN_HUY');

  ---------------- Phân quyền ----------------
  IF fn_co_quyen(kh, 've:dat_online') AND NOT fn_co_quyen(kh, 'doanh_thu:xem') AND fn_co_quyen(ql, 'doanh_thu:xem') AND NOT fn_co_quyen(nv, 'hoan_ve:duyet')
     THEN RAISE NOTICE 'OK   Phân quyền theo vai trò đúng'; ELSE RAISE NOTICE 'LOI  phân quyền'; END IF;
  PERFORM pg_temp.ky_vong_loi('Khách hàng không mở ca bán vé',
     format('INSERT INTO ca_lam (so_bien_ban, ma_nhan_vien, ma_rap, quay, ten_ca, gio_bat_dau_ca, gio_ket_thuc_ca) VALUES (%L, %s, 1, %L, %L, now(), now() + interval %L)', 'KC-TEST', kh, 'Quầy 09', 'TOI', '8 hours'), 'KHONG_CO_QUYEN');
END $$;

ROLLBACK;
