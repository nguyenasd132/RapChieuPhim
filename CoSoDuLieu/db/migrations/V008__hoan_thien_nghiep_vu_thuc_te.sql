-- migrate:up
-- Hoàn thiện các ràng buộc nghiệp vụ thực tế rạp chiếu phim khớp báo cáo phân tích – thiết kế:
-- 1. fn_soat_ve: kiểm tra suất đã hủy (SUAT_DA_HUY) trước khung giờ soát (NGOAI_GIO_SOAT).
-- 2. fn_chot_ca: loại vé đã hủy (DA_HUY) khỏi v_so_ve và chỉ tính combo của đơn DA_THANH_TOAN.
-- 3. fn_gui_yeu_cau_huy: chặn gửi trùng yêu cầu CHO_DUYET/DA_DUYET và ràng buộc suất đích hợp lệ khi DOI_SUAT.
-- 4. fn_duyet_yeu_cau_huy: kiểm tra suất đích vẫn mở bán khi duyệt DOI_SUAT.
-- 5. fn_tao_don: kiểm tra nhãn độ tuổi phim (T13, T16, T18) theo ngay_sinh tại ngày chiếu (UTC+7).

-- 1. fn_soat_ve: ưu tiên báo SUAT_DA_HUY trước NGOAI_GIO_SOAT
CREATE OR REPLACE FUNCTION public.fn_soat_ve(p_ma text, p_ma_nhan_vien bigint, p_ma_suat bigint DEFAULT NULL::bigint) RETURNS jsonb
    LANGUAGE plpgsql
    AS $_$
DECLARE
    v  ve_dien_tu%ROWTYPE;
    s  suat_chieu%ROWTYPE;
    v_rap smallint;
    v_som int := coalesce((fn_cau_hinh('soat_ve','mo_truoc_phut'))::int, 30);
BEGIN
    SELECT * INTO v FROM ve_dien_tu
     WHERE so_ve = upper(trim(p_ma))
        OR ma_qr = CASE
            WHEN trim(p_ma) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            THEN trim(p_ma)::uuid END
     FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('hop_le', false, 'ma_loi', 'VE_KHONG_TON_TAI', 'thong_bao', 'Không tìm thấy vé'); END IF;

    SELECT * INTO s FROM suat_chieu WHERE ma_suat = v.ma_suat;
    SELECT ma_rap INTO v_rap FROM phong_chieu WHERE ma_phong = s.ma_phong;

    IF NOT fn_thuoc_rap(p_ma_nhan_vien, v_rap) OR NOT fn_co_quyen(p_ma_nhan_vien, 've:kiem_tra') THEN
        RETURN jsonb_build_object('hop_le', false, 'ma_loi', 'SAI_RAP', 'thong_bao', 'Vé không thuộc rạp bạn được phân công');
    END IF;
    IF v.trang_thai = 'DA_SOAT' THEN
        RETURN jsonb_build_object('hop_le', false, 'ma_loi', 'VE_DA_SU_DUNG', 'thong_bao', 'Vé đã được sử dụng lúc ' || to_char(v.thoi_gian_soat, 'HH24:MI DD/MM'));
    END IF;
    IF v.trang_thai = 'DA_HUY' THEN
        RETURN jsonb_build_object('hop_le', false, 'ma_loi', 'VE_DA_HUY', 'thong_bao', 'Vé đã hủy/hoàn tiền');
    END IF;
    IF s.trang_thai = 'DA_HUY' THEN
        RETURN jsonb_build_object('hop_le', false, 'ma_loi', 'SUAT_DA_HUY', 'thong_bao', 'Suất chiếu đã bị hủy');
    END IF;
    IF p_ma_suat IS NOT NULL AND p_ma_suat <> v.ma_suat THEN
        RETURN jsonb_build_object('hop_le', false, 'ma_loi', 'SAI_SUAT', 'thong_bao', 'Vé không thuộc suất chiếu này');
    END IF;
    IF now() < s.gio_bat_dau - make_interval(mins => v_som) OR now() > s.gio_ket_thuc THEN
        RETURN jsonb_build_object('hop_le', false, 'ma_loi', 'NGOAI_GIO_SOAT',
                                  'thong_bao', format('Chỉ soát từ %s phút trước giờ chiếu đến hết suất', v_som));
    END IF;
    IF v.requires_verification AND (v.verified_at IS NULL OR v.verified_by IS NULL) THEN
        RETURN jsonb_build_object('hop_le', false, 'ma_loi', 'CAN_XAC_THUC', 'thong_bao', 'Vé ưu đãi cần xác thực giấy tờ trước khi soát');
    END IF;
    UPDATE ve_dien_tu SET trang_thai = 'DA_SOAT', thoi_gian_soat = now(), ma_nguoi_soat = p_ma_nhan_vien WHERE ma_ve = v.ma_ve;
    RETURN jsonb_build_object('hop_le', true, 'so_ve', v.so_ve, 'ma_suat', v.ma_suat,
                              'ghe', (SELECT ten_ghe FROM ghe WHERE ma_ghe = v.ma_ghe), 'thong_bao', 'Mời khách vào phòng');
END $_$;

-- 2. fn_chot_ca: không đếm vé đã hủy và combo của đơn đã hoàn tiền
CREATE OR REPLACE FUNCTION public.fn_chot_ca(p_ma_ca bigint, p_bang_ke jsonb, p_ghi_chu text DEFAULT NULL::text) RETURNS public.ca_lam
    LANGUAGE plpgsql
    AS $$
DECLARE
    c ca_lam%ROWTYPE;
    v_kiem_dem int;
    v_tong jsonb;
    v_so_ve int; v_so_combo int; v_tong_thu int; v_tien_mat int; v_khac int;
BEGIN
    SELECT * INTO c FROM ca_lam WHERE ma_ca = p_ma_ca FOR UPDATE;
    IF NOT FOUND THEN PERFORM fn_loi('KHONG_TIM_THAY_CA', 'Không tìm thấy ca'); END IF;
    IF c.trang_thai = 'DA_CHOT' THEN PERFORM fn_loi('CA_DA_CHOT', 'Ca đã chốt'); END IF;

    -- Đơn quầy còn treo trong ca: hủy và nhả ghế
    UPDATE ghe_theo_suat SET trang_thai = 'TRONG', ma_don_giu = NULL, han_giu_ghe = NULL
     WHERE trang_thai = 'DANG_GIU' AND ma_don_giu IN (SELECT ma_don FROM don_dat_ve WHERE ma_ca = p_ma_ca AND trang_thai = 'CHO_THANH_TOAN');
    UPDATE don_dat_ve SET trang_thai = 'DA_HUY' WHERE ma_ca = p_ma_ca AND trang_thai = 'CHO_THANH_TOAN';

    SELECT coalesce(sum((k)::int * (v)::int), 0) INTO v_kiem_dem FROM jsonb_each_text(coalesce(p_bang_ke, '{}'::jsonb)) AS e(k, v);

    SELECT coalesce(jsonb_object_agg(phuong_thuc, jsonb_build_object('so_don', so_don, 'so_tien', so_tien)), '{}'::jsonb)
      INTO v_tong
      FROM (SELECT g.phuong_thuc, count(*) so_don, sum(g.so_tien) so_tien
              FROM giao_dich_thanh_toan g JOIN don_dat_ve d USING (ma_don)
             WHERE d.ma_ca = p_ma_ca AND g.loai_giao_dich = 'THANH_TOAN' AND g.trang_thai = 'THANH_CONG'
             GROUP BY g.phuong_thuc) t;

    SELECT count(*) INTO v_so_ve
      FROM ve_dien_tu v JOIN don_dat_ve d USING (ma_don)
     WHERE d.ma_ca = p_ma_ca AND v.trang_thai <> 'DA_HUY';
    SELECT coalesce(sum(ct.so_luong), 0) INTO v_so_combo
      FROM chi_tiet_combo ct JOIN don_dat_ve d USING (ma_don)
     WHERE d.ma_ca = p_ma_ca AND d.trang_thai = 'DA_THANH_TOAN';
    v_tien_mat := c.tien_dau_ca + coalesce((v_tong->'TIEN_MAT'->>'so_tien')::int, 0);
    SELECT coalesce(sum((value->>'so_tien')::int), 0) INTO v_tong_thu FROM jsonb_each(v_tong);
    v_khac := v_tong_thu - coalesce((v_tong->'TIEN_MAT'->>'so_tien')::int, 0);

    IF v_kiem_dem <> v_tien_mat AND coalesce(trim(p_ghi_chu), '') = '' THEN
        PERFORM fn_loi('CAN_GHI_CHU_CHENH_LECH', format('Lệch %s đ, vui lòng ghi chú lý do', v_kiem_dem - v_tien_mat));
    END IF;

    UPDATE ca_lam SET
        so_ve_he_thong = v_so_ve, so_combo_he_thong = v_so_combo, tong_thu_he_thong = v_tong_thu,
        tien_mat_he_thong = v_tien_mat, khong_tien_mat_he_thong = v_khac, tong_hop_phuong_thuc = v_tong,
        bang_ke_tien_mat = p_bang_ke, tien_mat_kiem_dem = v_kiem_dem, chenh_lech = v_kiem_dem - v_tien_mat,
        ghi_chu_chenh_lech = p_ghi_chu, chot_ca_luc = now(), trang_thai = 'DA_CHOT'
     WHERE ma_ca = p_ma_ca RETURNING * INTO c;
    RETURN c;
END $$;

-- 3. fn_gui_yeu_cau_huy: chặn gửi trùng yêu cầu và kiểm tra suất đích hợp lệ khi DOI_SUAT
CREATE OR REPLACE FUNCTION public.fn_gui_yeu_cau_huy(p_ma_don bigint, p_ma_nguoi_dung bigint, p_loai text, p_ly_do text, p_ma_suat_moi bigint DEFAULT NULL::bigint) RETURNS public.yeu_cau_huy_ve
    LANGUAGE plpgsql
    AS $$
DECLARE
    d don_dat_ve%ROWTYPE;
    s suat_chieu%ROWTYPE;
    v_rap smallint;
    v_truoc int := coalesce((fn_cau_hinh('hoan_ve','truoc_gio_chieu_phut'))::int, 1440);
    v_ty_le int := coalesce((fn_cau_hinh('hoan_ve','ty_le_hoan_phan_tram'))::int, 100);
    yc yeu_cau_huy_ve%ROWTYPE;
BEGIN
    SELECT * INTO d FROM don_dat_ve WHERE ma_don = p_ma_don FOR UPDATE;
    IF NOT FOUND OR d.ma_nguoi_dung IS DISTINCT FROM p_ma_nguoi_dung THEN PERFORM fn_loi('KHONG_TIM_THAY_DON', 'Không tìm thấy đơn của bạn'); END IF;
    IF d.trang_thai <> 'DA_THANH_TOAN' THEN PERFORM fn_loi('KHONG_THE_HUY', 'Chỉ hủy/đổi được đơn đã thanh toán'); END IF;
    IF p_loai NOT IN ('HUY_VE', 'DOI_SUAT') THEN PERFORM fn_loi('LOAI_YEU_CAU_KHONG_HOP_LE', 'Loại yêu cầu phải là HUY_VE hoặc DOI_SUAT'); END IF;
    IF EXISTS (SELECT 1 FROM yeu_cau_huy_ve WHERE ma_don = p_ma_don AND trang_thai IN ('CHO_DUYET', 'DA_DUYET')) THEN
        PERFORM fn_loi('DA_CO_YEU_CAU', 'Đơn đã có yêu cầu hủy/đổi đang xử lý hoặc đã duyệt');
    END IF;
    SELECT * INTO s FROM suat_chieu WHERE ma_suat = d.ma_suat;
    SELECT ma_rap INTO v_rap FROM phong_chieu WHERE ma_phong = s.ma_phong;
    IF now() > s.gio_bat_dau - make_interval(mins => v_truoc) THEN
        PERFORM fn_loi('QUA_HAN_HUY', format('Chỉ hủy/đổi trước giờ chiếu tối thiểu %s phút', v_truoc));
    END IF;
    IF EXISTS (SELECT 1 FROM ve_dien_tu WHERE ma_don = p_ma_don AND trang_thai = 'DA_SOAT') THEN
        PERFORM fn_loi('VE_DA_SU_DUNG', 'Đơn có vé đã sử dụng');
    END IF;
    IF p_loai = 'DOI_SUAT' AND NOT EXISTS (
        SELECT 1 FROM suat_chieu t JOIN phong_chieu pt USING (ma_phong)
         WHERE t.ma_suat = p_ma_suat_moi
           AND t.ma_suat <> s.ma_suat
           AND t.ma_phim = s.ma_phim
           AND pt.ma_rap = v_rap
           AND t.trang_thai = 'MO_BAN'
           AND t.gio_bat_dau > now()
    ) THEN
        PERFORM fn_loi('SUAT_DOI_KHONG_HOP_LE', 'Suất chiếu đổi sang phải cùng phim, cùng rạp, đang mở bán và chưa bắt đầu');
    END IF;
    INSERT INTO yeu_cau_huy_ve (so_yeu_cau, ma_don, loai_yeu_cau, ma_suat_moi, ly_do, tien_hoan)
    VALUES ('RF-' || substr(d.ma_dat_cho, 4), p_ma_don, p_loai, p_ma_suat_moi, p_ly_do,
            CASE WHEN p_loai = 'HUY_VE' THEN d.tong_tien * v_ty_le / 100 ELSE 0 END)
    RETURNING * INTO yc;
    RETURN yc;
END $$;

-- 4. fn_duyet_yeu_cau_huy: kiểm tra lại suất đích khi duyệt DOI_SUAT
CREATE OR REPLACE FUNCTION public.fn_duyet_yeu_cau_huy(p_ma_yeu_cau bigint, p_ma_quan_ly bigint, p_dong_y boolean, p_ghi_chu text DEFAULT NULL::text) RETURNS public.yeu_cau_huy_ve
    LANGUAGE plpgsql
    AS $$
DECLARE
    yc yeu_cau_huy_ve%ROWTYPE;
    d  don_dat_ve%ROWTYPE;
    v_rap smallint;
    v_phim int;
BEGIN
    SELECT * INTO yc FROM yeu_cau_huy_ve WHERE ma_yeu_cau = p_ma_yeu_cau FOR UPDATE;
    IF NOT FOUND OR yc.trang_thai <> 'CHO_DUYET' THEN PERFORM fn_loi('YC_DA_XU_LY', 'Yêu cầu không tồn tại hoặc đã xử lý'); END IF;
    SELECT * INTO d FROM don_dat_ve WHERE ma_don = yc.ma_don FOR UPDATE;
    SELECT p.ma_rap, s.ma_phim INTO v_rap, v_phim FROM suat_chieu s JOIN phong_chieu p USING (ma_phong) WHERE s.ma_suat = d.ma_suat;
    IF NOT fn_co_quyen(p_ma_quan_ly, 'hoan_ve:duyet') OR NOT fn_thuoc_rap(p_ma_quan_ly, v_rap) THEN
        PERFORM fn_loi('KHONG_CO_QUYEN', 'Chỉ quản lý của rạp này được duyệt');
    END IF;

    IF NOT p_dong_y THEN
        UPDATE yeu_cau_huy_ve SET trang_thai = 'TU_CHOI', ma_nguoi_duyet = p_ma_quan_ly, ngay_duyet = now(), ghi_chu_duyet = p_ghi_chu
         WHERE ma_yeu_cau = p_ma_yeu_cau RETURNING * INTO yc;
        RETURN yc;
    END IF;

    IF yc.loai_yeu_cau = 'DOI_SUAT' THEN
        IF NOT EXISTS (
            SELECT 1 FROM suat_chieu t JOIN phong_chieu pt USING (ma_phong)
             WHERE t.ma_suat = yc.ma_suat_moi
               AND t.ma_phim = v_phim
               AND pt.ma_rap = v_rap
               AND t.trang_thai = 'MO_BAN'
               AND t.gio_bat_dau > now()
        ) THEN
            PERFORM fn_loi('SUAT_DOI_KHONG_HOP_LE', 'Suất chiếu đích không còn mở bán hoặc đã bắt đầu');
        END IF;
        UPDATE yeu_cau_huy_ve SET trang_thai = 'DA_DUYET', ma_nguoi_duyet = p_ma_quan_ly, ngay_duyet = now(), ghi_chu_duyet = p_ghi_chu
         WHERE ma_yeu_cau = p_ma_yeu_cau RETURNING * INTO yc;
        RETURN yc;
    END IF;

    PERFORM fn_tao_yeu_cau_hoan(d.ma_don, 'CUSTOMER_REQUEST', yc.tien_hoan, p_ma_quan_ly, yc.ly_do);
    UPDATE yeu_cau_huy_ve SET trang_thai = 'DA_DUYET',
                              ma_nguoi_duyet = p_ma_quan_ly, ngay_duyet = now(), ghi_chu_duyet = p_ghi_chu
     WHERE ma_yeu_cau = p_ma_yeu_cau RETURNING * INTO yc;
    RETURN yc;
END $$;

-- 5. fn_tao_don: bổ sung kiểm tra nhãn độ tuổi phim (T13, T16, T18) theo ngay_sinh khách hàng
CREATE OR REPLACE FUNCTION public.fn_tao_don(p_kenh_ban text, p_ma_suat bigint, p_ds_ma_ghe integer[], p_ma_nguoi_dung bigint DEFAULT NULL::bigint, p_combo jsonb DEFAULT '[]'::jsonb, p_ma_code text DEFAULT NULL::text, p_ma_ca bigint DEFAULT NULL::bigint, p_doi_tuong_khach text DEFAULT NULL::text, p_nen_tang text DEFAULT NULL::text, p_loai_ve text[] DEFAULT NULL::text[], p_session_id text DEFAULT NULL::text, p_guest_phone text DEFAULT NULL::text, p_guest_email text DEFAULT NULL::text, p_voucher text DEFAULT NULL::text, p_points integer DEFAULT 0) RETURNS public.don_dat_ve
    LANGUAGE plpgsql
    AS $$
DECLARE
    v_suat     suat_chieu%ROWTYPE;
    v_ca       ca_lam%ROWTYPE;
    v_don      don_dat_ve%ROWTYPE;
    v_giu_phut int := coalesce((fn_cau_hinh('dat_ve','giu_ghe_phut'))::int, 5);
    v_toi_da   int := coalesce((fn_cau_hinh('dat_ve','so_ghe_toi_da'))::int, 8);
    v_so_hieu  bigint;
    v_ma_ngan  text;
    v_khoa     int;
    v_km record;
    v_old bigint;
    v_voucher vouchers;
    v_points int;
    v_discount numeric;
    v_amount numeric := 0;
    v_nhan_tuoi text;
    v_tuoi_toi_thieu int := 0;
    v_ngay_sinh date;
BEGIN
    IF p_ds_ma_ghe IS NULL OR cardinality(p_ds_ma_ghe) = 0 THEN PERFORM fn_loi('CHUA_CHON_GHE', 'Chưa chọn ghế'); END IF;
    IF cardinality(p_ds_ma_ghe) > v_toi_da THEN PERFORM fn_loi('QUA_SO_GHE', format('Tối đa %s ghế mỗi đơn', v_toi_da)); END IF;

    SELECT * INTO v_suat FROM suat_chieu WHERE ma_suat = p_ma_suat FOR SHARE;
    IF NOT FOUND OR v_suat.trang_thai <> 'MO_BAN' THEN PERFORM fn_loi('SUAT_KHONG_MO_BAN', 'Suất chiếu không mở bán'); END IF;
    IF v_suat.gio_bat_dau <= clock_timestamp()+make_interval(mins=>fn_cau_hinh('sales_close_minutes_before_start')::int) THEN
        PERFORM fn_loi('SUAT_DA_CHIEU', 'Suất chiếu đã đóng bán');
    END IF;

    -- Kiểm tra nhãn độ tuổi phim (BR-07) nếu tài khoản đã khai báo ngày sinh
    SELECT phan_loai_tuoi INTO v_nhan_tuoi FROM phim WHERE ma_phim = v_suat.ma_phim;
    v_tuoi_toi_thieu := CASE v_nhan_tuoi WHEN 'T13' THEN 13 WHEN 'T16' THEN 16 WHEN 'T18' THEN 18 ELSE 0 END;
    IF v_tuoi_toi_thieu > 0 AND p_ma_nguoi_dung IS NOT NULL THEN
        SELECT ngay_sinh INTO v_ngay_sinh FROM nguoi_dung WHERE ma_nguoi_dung = p_ma_nguoi_dung;
        IF v_ngay_sinh IS NOT NULL AND extract(year FROM age((v_suat.gio_bat_dau AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, v_ngay_sinh)) < v_tuoi_toi_thieu THEN
            PERFORM fn_loi('KHONG_DU_TUOI', format('Phim gắn nhãn %s yêu cầu khán giả đủ %s tuổi', v_nhan_tuoi, v_tuoi_toi_thieu));
        END IF;
    END IF;

    IF p_kenh_ban='ONLINE' AND ((p_ma_nguoi_dung IS NULL AND (p_session_id IS NULL OR p_guest_phone IS NULL))
       OR (p_ma_nguoi_dung IS NOT NULL AND NOT fn_co_quyen(p_ma_nguoi_dung,'ve:dat_online'))) THEN
        PERFORM fn_loi('KHONG_CO_QUYEN', 'Cần đăng nhập tài khoản khách hàng để đặt vé online');
    END IF;
    IF p_kenh_ban = 'TAI_QUAY' THEN
        SELECT * INTO v_ca FROM ca_lam WHERE ma_ca = p_ma_ca;
        IF NOT FOUND THEN PERFORM fn_loi('CHUA_MO_CA', 'Nhân viên chưa mở ca'); END IF;
    END IF;

    IF p_ma_nguoi_dung IS NOT NULL OR p_session_id IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(hashtextextended(coalesce('user:'||p_ma_nguoi_dung,'session:'||p_session_id),0));
        SELECT ma_don INTO v_old FROM don_dat_ve WHERE trang_thai='CHO_THANH_TOAN'
            AND (ma_nguoi_dung=p_ma_nguoi_dung OR (p_ma_nguoi_dung IS NULL AND session_id=p_session_id)) FOR UPDATE;
        IF FOUND THEN PERFORM fn_huy_don_chua_thanh_toan(v_old); END IF;
    END IF;
    IF p_loai_ve IS NOT NULL AND cardinality(p_loai_ve)<>cardinality(p_ds_ma_ghe) THEN
        PERFORM fn_loi('THIEU_LOAI_VE','Số loại vé phải khớp số ghế');
    END IF;
    IF p_kenh_ban='ONLINE' AND EXISTS (
        SELECT FROM unnest(p_loai_ve) AS loai(code)
        JOIN ticket_types t ON t.code=loai.code AND t.is_active
        WHERE NOT t.online_allowed
    ) THEN
        PERFORM fn_loi('LOAI_VE_KHONG_HOP_LE','Loại vé này chỉ bán tại quầy');
    END IF;
    IF p_kenh_ban='ONLINE' AND EXISTS (
        SELECT FROM unnest(p_loai_ve) AS loai(code)
        JOIN ticket_types t ON t.code=loai.code AND t.is_active
        WHERE t.requires_verification
          AND NOT EXISTS (SELECT FROM fn_xac_thuc_khach_hop_le(p_ma_nguoi_dung,t.id))
    ) THEN
        PERFORM fn_loi('CAN_XAC_THUC_TRUOC','Khách cần xác thực loại vé trước khi đặt online');
    END IF;
    IF EXISTS (SELECT FROM ghe WHERE ma_ghe=ANY(p_ds_ma_ghe) AND loai_ghe='SWEETBOX'
        AND (pair_seat_id IS NULL OR NOT pair_seat_id=ANY(p_ds_ma_ghe))) THEN
        PERFORM fn_loi('CHON_CA_CAP_GHE','Ghế Sweetbox phải được chọn theo cặp');
    END IF;

    -- Khóa các ghế theo thứ tự để 2 giao dịch đồng thời không giữ cùng ghế
    SELECT count(*) INTO v_khoa FROM (
        SELECT 1 FROM ghe_theo_suat WHERE ma_suat = p_ma_suat AND ma_ghe = ANY(p_ds_ma_ghe)
        ORDER BY ma_ghe FOR UPDATE) x;
    IF v_khoa <> cardinality(p_ds_ma_ghe) THEN PERFORM fn_loi('GHE_KHONG_THUOC_SUAT', 'Có ghế không thuộc phòng của suất này'); END IF;
    IF EXISTS (SELECT 1 FROM ghe_theo_suat WHERE ma_suat = p_ma_suat AND ma_ghe = ANY(p_ds_ma_ghe) AND trang_thai = 'BAO_TRI') THEN
        PERFORM fn_loi('GHE_BAO_TRI', 'Có ghế đang bảo trì');
    END IF;
    IF EXISTS (SELECT 1 FROM ghe_theo_suat WHERE ma_suat = p_ma_suat AND ma_ghe = ANY(p_ds_ma_ghe)
                 AND (trang_thai = 'DA_BAN' OR (trang_thai = 'DANG_GIU' AND han_giu_ghe >= now()))) THEN
        PERFORM fn_loi('GHE_DA_CO_NGUOI_GIU', 'Có ghế vừa được người khác giữ hoặc đã bán');
    END IF;

    -- Chống để trống đúng 1 ghế lẻ (orphan seat) trên kênh ONLINE (theo chuẩn CGV Việt Nam; quầy TAI_QUAY được linh động)
    IF p_kenh_ban = 'ONLINE' AND EXISTS (
        WITH trang_thai_hang AS (
            SELECT g.hang_ghe, g.so_ghe, g.ma_ghe, g.loai_ghe,
                   (g.ma_ghe = ANY(p_ds_ma_ghe)) AS dang_chon,
                   (
                       g.ma_ghe <> ALL(p_ds_ma_ghe)
                       AND (gs.trang_thai = 'TRONG' OR (gs.trang_thai = 'DANG_GIU' AND gs.han_giu_ghe < now()))
                   ) AS con_trong
              FROM ghe_theo_suat gs
              JOIN ghe g USING (ma_ghe)
             WHERE gs.ma_suat = p_ma_suat
               AND g.hang_ghe IN (SELECT DISTINCT hang_ghe FROM ghe WHERE ma_ghe = ANY(p_ds_ma_ghe))
               AND g.loai_ghe <> 'SWEETBOX'
        )
        SELECT 1
          FROM trang_thai_hang cur
          LEFT JOIN trang_thai_hang tr ON tr.hang_ghe = cur.hang_ghe AND tr.so_ghe = cur.so_ghe - 1
          LEFT JOIN trang_thai_hang ph ON ph.hang_ghe = cur.hang_ghe AND ph.so_ghe = cur.so_ghe + 1
         WHERE cur.con_trong
           AND (coalesce(tr.dang_chon, false) OR coalesce(ph.dang_chon, false))
           AND NOT coalesce(tr.con_trong, false)
           AND NOT coalesce(ph.con_trong, false)
    ) THEN
        PERFORM fn_loi('CHUA_GHE_LE', 'Không được để trống một ghế lẻ cạnh ghế đã chọn');
    END IF;

    v_so_hieu := nextval('seq_so_don');
    v_ma_ngan := to_char(now(), 'DDMM') || '-' || v_so_hieu;
    INSERT INTO don_dat_ve (so_don, ma_dat_cho, kenh_ban, nen_tang, ma_nguoi_dung, ma_suat, ma_ca, ma_nhan_vien,
                            doi_tuong_khach, han_thanh_toan, so_dien_thoai_lien_he, email_nhan_ve, session_id)
    SELECT CASE WHEN p_kenh_ban = 'ONLINE' THEN 'DH-' ELSE 'POS-' END || v_ma_ngan,
           'XT-' || v_ma_ngan, p_kenh_ban,
           coalesce(p_nen_tang, CASE WHEN p_kenh_ban = 'TAI_QUAY' THEN 'POS' ELSE 'WEB' END),
           p_ma_nguoi_dung, p_ma_suat, v_ca.ma_ca, v_ca.ma_nhan_vien,
           coalesce(p_doi_tuong_khach, CASE WHEN p_ma_nguoi_dung IS NULL THEN 'KHACH_LE' ELSE 'THANH_VIEN' END),
           now() + make_interval(mins => v_giu_phut), coalesce(n.so_dien_thoai,p_guest_phone), coalesce(n.email,p_guest_email), CASE WHEN p_ma_nguoi_dung IS NULL THEN p_session_id END
      FROM (SELECT 1) one LEFT JOIN nguoi_dung n ON n.ma_nguoi_dung = p_ma_nguoi_dung
    RETURNING * INTO v_don;

    UPDATE ghe_theo_suat gs SET trang_thai='DANG_GIU', ma_don_giu=v_don.ma_don,
        han_giu_ghe=v_don.han_thanh_toan, ticket_type_id=t.id, requires_verification=t.requires_verification,
        gia_ban=fn_gia_ve(p_ma_suat,gs.ma_ghe,t.id)
    FROM unnest(p_ds_ma_ghe) WITH ORDINALITY a(seat_id,ord)
    JOIN ticket_types t ON t.code=coalesce(p_loai_ve[a.ord],'ADULT')
    WHERE gs.ma_suat=p_ma_suat AND gs.ma_ghe=a.seat_id AND t.is_active
      AND (t.online_allowed OR p_kenh_ban='TAI_QUAY');
    GET DIAGNOSTICS v_khoa = ROW_COUNT;
    IF v_khoa<>cardinality(p_ds_ma_ghe) THEN PERFORM fn_loi('LOAI_VE_KHONG_HOP_LE','Loại vé không tồn tại, đã tắt hoặc không bán qua kênh này'); END IF;

    INSERT INTO chi_tiet_combo (ma_don, ma_san_pham, so_luong, don_gia_ban)
    SELECT v_don.ma_don, sp.ma_san_pham, c.so_luong, sp.don_gia
      FROM jsonb_to_recordset(coalesce(p_combo, '[]'::jsonb)) AS c(ma_san_pham int, so_luong int)
      JOIN san_pham_ban_kem sp ON sp.ma_san_pham = c.ma_san_pham AND sp.dang_ban AND sp.deleted_at IS NULL
        AND (sp.cinema_id IS NULL OR sp.cinema_id=(SELECT ma_rap FROM phong_chieu WHERE ma_phong=v_suat.ma_phong))
     WHERE c.so_luong > 0;

    UPDATE don_dat_ve d SET tien_ve = t.tv, tien_combo = t.tc, tong_tien = t.tv + t.tc - d.so_tien_giam
      FROM (SELECT (SELECT coalesce(sum(gia_ban),0) FROM ghe_theo_suat WHERE ma_don_giu = v_don.ma_don) AS tv,
                   (SELECT coalesce(sum(so_luong * don_gia_ban),0) FROM chi_tiet_combo WHERE ma_don = v_don.ma_don) AS tc) t
     WHERE d.ma_don = v_don.ma_don
    RETURNING d.* INTO v_don;

    IF p_ma_code IS NOT NULL AND trim(p_ma_code) <> '' THEN
        PERFORM 1 FROM khuyen_mai WHERE upper(ma_code)=upper(trim(p_ma_code)) FOR UPDATE;
        SELECT * INTO v_km FROM fn_tinh_giam_gia(p_ma_code, v_don.ma_don);
        IF EXISTS (
            SELECT FROM khuyen_mai k WHERE k.ma_km=v_km.ma_km AND (
                k.so_luot_da_dung+(SELECT count(*) FROM don_dat_ve d WHERE d.ma_km=k.ma_km
                    AND d.trang_thai='CHO_THANH_TOAN' AND d.han_thanh_toan>=now())>=k.gioi_han_luot
                OR (k.per_user_limit IS NOT NULL AND (p_ma_nguoi_dung IS NULL OR k.per_user_limit<=
                    (SELECT count(*) FROM promotion_usages u WHERE u.promotion_id=k.ma_km AND u.user_id=p_ma_nguoi_dung AND u.reversed_at IS NULL)))
            )
        ) THEN PERFORM fn_loi('KM_HET_LUOT','Khuyến mãi đã hết lượt sử dụng'); END IF;
        UPDATE don_dat_ve SET ma_km = v_km.ma_km, so_tien_giam = v_km.so_tien_giam,
                              tong_tien = tien_ve + tien_combo - v_km.so_tien_giam
         WHERE ma_don = v_don.ma_don;
    END IF;

    SELECT * INTO v_don FROM don_dat_ve WHERE ma_don = v_don.ma_don;
    IF v_don.ma_km IS NOT NULL AND EXISTS (SELECT FROM khuyen_mai WHERE ma_km=v_don.ma_km
        AND (min_order_amount>v_don.tien_ve+v_don.tien_combo OR (NOT stackable AND (p_points>0 OR p_voucher IS NOT NULL)))) THEN
        PERFORM fn_loi('KM_KHONG_HOP_LE','Khuyến mãi không hợp lệ với đơn này');
    END IF;
    IF p_voucher IS NOT NULL THEN
        SELECT * INTO v_voucher FROM vouchers WHERE code=p_voucher AND status='ACTIVE' AND expires_at>=v_don.han_thanh_toan
            AND (owner_user_id IS NULL OR owner_user_id=p_ma_nguoi_dung) FOR UPDATE;
        IF NOT FOUND THEN PERFORM fn_loi('VOUCHER_KHONG_HOP_LE','Voucher phải còn hiệu lực đến hạn thanh toán của đơn'); END IF;
        SELECT least(v_don.tong_tien,v_voucher.balance-coalesce(sum(voucher_amount),0)) INTO v_amount
            FROM don_dat_ve WHERE voucher_id=v_voucher.id AND trang_thai='CHO_THANH_TOAN' AND han_thanh_toan>=now();
        IF v_amount<=0 OR (v_voucher.kind='PROMO' AND v_amount<v_voucher.balance) THEN
            PERFORM fn_loi('VOUCHER_KHONG_DU','Số dư voucher không đủ');
        END IF;
    END IF;
    v_discount := p_points::numeric*(fn_cau_hinh('points_to_vnd')::text)::int;
    IF p_points>0 THEN
        SELECT diem_tich_luy INTO v_points FROM nguoi_dung WHERE ma_nguoi_dung=p_ma_nguoi_dung FOR UPDATE;
        IF NOT FOUND OR v_points<p_points THEN
            PERFORM fn_loi('DIEM_KHONG_DU','Số điểm không đủ để đặt vé');
        END IF;
        IF v_discount>v_don.tong_tien*(fn_cau_hinh('max_points_percent')::text)::numeric/100 THEN
            PERFORM fn_loi('DIEM_KHONG_HOP_LE','Giá trị điểm vượt mức được phép dùng cho đơn');
        END IF;
    END IF;
    UPDATE don_dat_ve SET voucher_id=v_voucher.id,voucher_amount=v_amount,points_used=p_points,
        points_discount=v_discount,tong_tien=tong_tien-v_amount-v_discount
        WHERE ma_don=v_don.ma_don RETURNING * INTO v_don;
    RETURN v_don;
END $$;

-- 6. v_doi_soat_ca: đồng bộ số vé & số combo với fn_chot_ca (không đếm vé DA_HUY và combo đơn DA_HOAN_TIEN)
CREATE OR REPLACE VIEW public.v_doi_soat_ca AS
 SELECT c.ma_ca,
    c.so_bien_ban,
    c.ma_nhan_vien,
    c.ma_rap,
    c.quay,
    c.ten_ca,
    c.trang_thai,
    c.tien_dau_ca,
    count(DISTINCT v.ma_ve) FILTER (WHERE v.trang_thai <> 'DA_HUY') AS so_ve,
    COALESCE(( SELECT sum(ct.so_luong) AS sum
           FROM (public.chi_tiet_combo ct
             JOIN public.don_dat_ve d2 USING (ma_don))
          WHERE ((d2.ma_ca = c.ma_ca) AND (d2.trang_thai = 'DA_THANH_TOAN'))), (0)::bigint) AS so_combo,
    COALESCE(( SELECT sum(g.so_tien) AS sum
           FROM (public.giao_dich_thanh_toan g
             JOIN public.don_dat_ve d3 USING (ma_don))
          WHERE ((d3.ma_ca = c.ma_ca) AND ((g.loai_giao_dich)::text = 'THANH_TOAN'::text) AND ((g.trang_thai)::text = 'THANH_CONG'::text))), (0)::bigint) AS tong_thu,
    (c.tien_dau_ca + COALESCE(( SELECT sum(g.so_tien) AS sum
           FROM (public.giao_dich_thanh_toan g
             JOIN public.don_dat_ve d4 USING (ma_don))
          WHERE ((d4.ma_ca = c.ma_ca) AND ((g.phuong_thuc)::text = 'TIEN_MAT'::text) AND ((g.loai_giao_dich)::text = 'THANH_TOAN'::text) AND ((g.trang_thai)::text = 'THANH_CONG'::text))), (0)::bigint)) AS tien_mat_trong_ket
   FROM ((public.ca_lam c
     LEFT JOIN public.don_dat_ve d ON ((d.ma_ca = c.ma_ca)))
     LEFT JOIN public.ve_dien_tu v ON ((v.ma_don = d.ma_don)))
  GROUP BY c.ma_ca;

-- 7. Chuẩn hóa loại vé U22 đúng thực tế rạp CGV Việt Nam (<= 22 tuổi) & mã lỗi chống ghế lẻ
INSERT INTO public.ma_loi(ma_loi, http_status, mo_ta)
VALUES ('CHUA_GHE_LE', 422, 'Không được để trống một ghế lẻ cạnh ghế đã chọn')
ON CONFLICT (ma_loi) DO NOTHING;

ALTER TABLE public.ticket_types DROP CONSTRAINT IF EXISTS ticket_types_code_check;
ALTER TABLE public.ticket_types DROP CONSTRAINT IF EXISTS ck_ticket_types_code;
UPDATE public.ticket_types
   SET code = 'U22', name = 'Thành viên U22 (≤ 22 tuổi)', min_age = 12, max_age = 22
 WHERE code = 'U23';
ALTER TABLE public.ticket_types
  ADD CONSTRAINT ticket_types_code_check
  CHECK (code IN ('ADULT','U22','STUDENT','CHILD','SENIOR'));

-- migrate:down
DO $$ BEGIN RAISE EXCEPTION 'V008 requires restoring a pre-migration backup'; END $$;
