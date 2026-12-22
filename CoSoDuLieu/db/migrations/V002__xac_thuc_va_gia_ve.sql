-- migrate:up
ALTER TABLE public.ticket_types DROP CONSTRAINT ticket_types_code_check;
-- Đổi mã tại chỗ để giữ ID và các liên kết vé, bảng giá, hồ sơ xác thực.
UPDATE public.ticket_types
SET code='U23', name='Dưới 23 tuổi (FanC)', min_age=12, max_age=22
WHERE code='U22';
UPDATE public.ticket_types SET online_allowed=false WHERE code IN ('CHILD','SENIOR');
ALTER TABLE public.ticket_types ADD CONSTRAINT ticket_types_code_check
    CHECK (code IN ('ADULT','U23','STUDENT','CHILD','SENIOR'));

UPDATE public.vai_tro
SET quyen=quyen || '["ve:xac_thuc"]'::jsonb
WHERE ma_vai_tro='NHAN_VIEN_BAN_VE' AND NOT quyen ? 've:xac_thuc';

-- Chỉ hồ sơ có đủ dấu thời gian, người xác thực và hạn sử dụng mới được sao sang vé.
CREATE FUNCTION public.fn_xac_thuc_khach_hop_le(p_khach bigint, p_loai bigint)
RETURNS TABLE (verified_at timestamptz, verified_by bigint)
LANGUAGE sql STABLE AS $$
    SELECT cv.verified_at, cv.verified_by
    FROM public.customer_verifications cv
    WHERE cv.user_id=p_khach AND cv.ticket_type_id=p_loai
      AND cv.status='VERIFIED' AND cv.expires_at>statement_timestamp()
      AND cv.verified_at<=statement_timestamp() AND cv.verified_by IS NOT NULL
    ORDER BY cv.verified_at DESC, cv.id DESC
    LIMIT 1
$$;

CREATE FUNCTION public.fn_xac_thuc_ve(p_ma text, p_nhan_vien bigint, p_loai_giay_to text)
RETURNS public.ve_dien_tu LANGUAGE plpgsql AS $$
DECLARE
    ve public.ve_dien_tu;
    rap smallint;
    ma_chuan text := upper(trim(p_ma));
    loai_giay_to text := upper(trim(p_loai_giay_to));
BEGIN
    IF NOT fn_co_quyen(p_nhan_vien,'ve:xac_thuc') THEN
        PERFORM fn_loi('KHONG_CO_QUYEN','Nhân viên không có quyền xác thực vé');
    END IF;
    SELECT * INTO ve FROM ve_dien_tu
    WHERE so_ve=ma_chuan OR ma_qr=CASE
        WHEN ma_chuan ~ '^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$'
        THEN ma_chuan::uuid END
    FOR UPDATE;
    IF NOT FOUND THEN PERFORM fn_loi('VE_KHONG_TON_TAI','Không tìm thấy vé'); END IF;

    SELECT p.ma_rap INTO rap FROM suat_chieu s JOIN phong_chieu p USING (ma_phong)
    WHERE s.ma_suat=ve.ma_suat;
    IF NOT fn_thuoc_rap(p_nhan_vien,rap) THEN
        PERFORM fn_loi('SAI_RAP','Vé không thuộc rạp nhân viên được phân công');
    END IF;
    IF ve.trang_thai='DA_SOAT' THEN PERFORM fn_loi('VE_DA_SU_DUNG','Vé đã được soát'); END IF;
    IF ve.trang_thai='DA_HUY' THEN PERFORM fn_loi('VE_DA_HUY','Vé đã hủy'); END IF;
    IF NOT ve.requires_verification THEN
        PERFORM fn_loi('VE_KHONG_CAN_XAC_THUC','Vé này không yêu cầu xác thực');
    END IF;
    IF ve.verified_at IS NOT NULL AND ve.verified_by IS NOT NULL THEN RETURN ve; END IF;
    IF loai_giay_to IS NULL OR loai_giay_to NOT IN ('CCCD','VNEID','BIRTH_CERT','STUDENT_CARD') THEN
        PERFORM fn_loi('GIAY_TO_KHONG_HOP_LE','Loại giấy tờ không nằm trong danh mục xác thực');
    END IF;

    UPDATE ve_dien_tu
    SET verified_at=clock_timestamp(), verified_by=p_nhan_vien
    WHERE ma_ve=ve.ma_ve RETURNING * INTO ve;
    INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,new_value)
    VALUES (p_nhan_vien,'XAC_THUC_VE','ve_dien_tu',ve.ma_ve,
            jsonb_build_object('doc_type',loai_giay_to,'verified_at',ve.verified_at,'verified_by',ve.verified_by));
    RETURN ve;
END $$;

CREATE OR REPLACE FUNCTION public.fn_gia_ve(p_suat bigint, p_ghe integer, p_loai bigint) RETURNS numeric
    LANGUAGE plpgsql STABLE
    AS $$
DECLARE
    gia_khop numeric;
    gia_mac_dinh numeric;
    ma_loai text;
BEGIN
    SELECT (
        SELECT pr.price FROM price_rules pr
        WHERE pr.is_active AND (pr.cinema_id IS NULL OR pr.cinema_id=pc.ma_rap)
          AND (pr.seat_type_id IS NULL OR pr.seat_type_id=st.id)
          AND (pr.format_id IS NULL OR pr.format_id=s.ma_dinh_dang)
          AND (pr.ticket_type_id=p_loai OR (pr.ticket_type_id IS NULL AND tt.code='ADULT'))
          AND local_time::date>=pr.valid_from AND (pr.valid_to IS NULL OR local_time::date<=pr.valid_to)
          AND (pr.days_of_week IS NULL OR extract(isodow FROM local_time)=ANY(pr.days_of_week))
          AND (pr.holiday_mode='ANY' OR (pr.holiday_mode='ONLY')=
              EXISTS(SELECT FROM holidays WHERE holiday_date=local_time::date))
          AND CASE WHEN pr.time_from>pr.time_to THEN local_time::time>=pr.time_from OR local_time::time<pr.time_to
              ELSE (pr.time_from IS NULL OR local_time::time>=pr.time_from)
               AND (pr.time_to IS NULL OR local_time::time<pr.time_to) END
        ORDER BY pr.priority DESC,pr.valid_from DESC,pr.id DESC LIMIT 1
    ), CASE g.loai_ghe WHEN 'VIP' THEN s.gia_vip WHEN 'SWEETBOX' THEN s.gia_sweetbox ELSE s.gia_thuong END, tt.code
      INTO gia_khop, gia_mac_dinh, ma_loai
    FROM suat_chieu s JOIN phong_chieu pc USING(ma_phong) JOIN ghe g USING(ma_phong)
    JOIN seat_types st ON st.legacy_code=g.loai_ghe
    LEFT JOIN ticket_types tt ON tt.id=p_loai
    CROSS JOIN LATERAL (SELECT s.gio_bat_dau AT TIME ZONE 'Asia/Ho_Chi_Minh' AS local_time) t
    WHERE s.ma_suat=p_suat AND g.ma_ghe=p_ghe;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF gia_khop IS NOT NULL THEN RETURN gia_khop; END IF;
    IF ma_loai='ADULT' THEN RETURN gia_mac_dinh; END IF;
    PERFORM fn_loi('THIEU_LUAT_GIA','Chưa có luật giá phù hợp cho loại vé này');
    RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.fn_tao_don(p_kenh_ban text, p_ma_suat bigint, p_ds_ma_ghe integer[], p_ma_nguoi_dung bigint DEFAULT NULL::bigint, p_combo jsonb DEFAULT '[]'::jsonb, p_ma_code text DEFAULT NULL::text, p_ma_ca bigint DEFAULT NULL::bigint, p_doi_tuong_khach text DEFAULT NULL::text, p_nen_tang text DEFAULT NULL::text, p_loai_ve text[] DEFAULT NULL::text[], p_session_id text DEFAULT NULL::text, p_guest_phone text DEFAULT NULL::text, p_guest_email text DEFAULT NULL::text, p_voucher text DEFAULT NULL::text, p_points integer DEFAULT 0) RETURNS public.don_dat_ve
    LANGUAGE plpgsql
    AS $$
DECLARE
    v_suat   suat_chieu%ROWTYPE;
    v_ca     ca_lam%ROWTYPE;
    v_don    don_dat_ve%ROWTYPE;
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
BEGIN
    PERFORM fn_nha_ghe_het_han();

    IF p_ds_ma_ghe IS NULL OR cardinality(p_ds_ma_ghe) = 0 THEN PERFORM fn_loi('CHUA_CHON_GHE', 'Chưa chọn ghế'); END IF;
    IF cardinality(p_ds_ma_ghe) > v_toi_da THEN PERFORM fn_loi('QUA_SO_GHE', format('Tối đa %s ghế mỗi đơn', v_toi_da)); END IF;

    SELECT * INTO v_suat FROM suat_chieu WHERE ma_suat = p_ma_suat FOR SHARE;
    IF NOT FOUND OR v_suat.trang_thai <> 'MO_BAN' THEN PERFORM fn_loi('SUAT_KHONG_MO_BAN', 'Suất chiếu không mở bán'); END IF;
    IF v_suat.gio_bat_dau <= clock_timestamp()+make_interval(mins=>fn_cau_hinh('sales_close_minutes_before_start')::int) THEN
        PERFORM fn_loi('SUAT_DA_CHIEU', 'Suất chiếu đã đóng bán');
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
        RAISE EXCEPTION 'THIEU_LOAI_VE';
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
        RAISE EXCEPTION 'CHON_CA_CAP_GHE';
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

    -- tiền vé, combo và tổng tiền cập nhật cùng lúc để thỏa CHECK RBTV4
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
                k.so_luot_da_dung+(SELECT count(*) FROM don_dat_ve d WHERE d.ma_km=k.ma_km AND d.trang_thai='CHO_THANH_TOAN')>=k.gioi_han_luot
                OR (k.per_user_limit IS NOT NULL AND (p_ma_nguoi_dung IS NULL OR k.per_user_limit<=
                    (SELECT count(*) FROM promotion_usages u WHERE u.promotion_id=k.ma_km AND u.user_id=p_ma_nguoi_dung)))
            )
        ) THEN RAISE EXCEPTION 'KM_HET_LUOT'; END IF;
        UPDATE don_dat_ve SET ma_km = v_km.ma_km, so_tien_giam = v_km.so_tien_giam,
                              tong_tien = tien_ve + tien_combo - v_km.so_tien_giam
         WHERE ma_don = v_don.ma_don;
    END IF;

    SELECT * INTO v_don FROM don_dat_ve WHERE ma_don = v_don.ma_don;
    IF v_don.ma_km IS NOT NULL AND EXISTS (SELECT FROM khuyen_mai WHERE ma_km=v_don.ma_km
        AND (min_order_amount>v_don.tien_ve+v_don.tien_combo OR (NOT stackable AND (p_points>0 OR p_voucher IS NOT NULL)))) THEN
        RAISE EXCEPTION 'KM_KHONG_HOP_LE';
    END IF;
    IF p_voucher IS NOT NULL THEN
        SELECT * INTO v_voucher FROM vouchers WHERE code=p_voucher AND status='ACTIVE' AND expires_at>now()
            AND (owner_user_id IS NULL OR owner_user_id=p_ma_nguoi_dung) FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'VOUCHER_KHONG_HOP_LE'; END IF;
        SELECT least(v_don.tong_tien,v_voucher.balance-coalesce(sum(voucher_amount),0)) INTO v_amount
            FROM don_dat_ve WHERE voucher_id=v_voucher.id AND trang_thai='CHO_THANH_TOAN';
        IF v_amount<=0 OR (v_voucher.kind='PROMO' AND v_amount<v_voucher.balance) THEN
            RAISE EXCEPTION 'VOUCHER_KHONG_DU';
        END IF;
    END IF;
    v_discount := p_points::numeric*(fn_cau_hinh('points_to_vnd')::text)::int;
    IF p_points>0 THEN
        SELECT diem_tich_luy INTO v_points FROM nguoi_dung WHERE ma_nguoi_dung=p_ma_nguoi_dung FOR UPDATE;
        IF NOT FOUND OR v_points<p_points OR v_discount>v_don.tong_tien*(fn_cau_hinh('max_points_percent')::text)::numeric/100 THEN
            RAISE EXCEPTION 'DIEM_KHONG_HOP_LE';
        END IF;
    END IF;
    UPDATE don_dat_ve SET voucher_id=v_voucher.id,voucher_amount=v_amount,points_used=p_points,
        points_discount=v_discount,tong_tien=tong_tien-v_amount-v_discount
        WHERE ma_don=v_don.ma_don RETURNING * INTO v_don;
    RETURN v_don;
END $$;

CREATE OR REPLACE FUNCTION public.fn_xac_nhan_thanh_toan(p_ma_don bigint, p_ma_tham_chieu text, p_phuong_thuc text, p_ket_qua text, p_du_lieu_cong jsonb DEFAULT '{}'::jsonb, p_ma_loi text DEFAULT NULL::text, p_ly_do_loi text DEFAULT NULL::text, p_tien_khach_dua integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql
    AS $$
DECLARE
    d   don_dat_ve%ROWTYPE;
    gd  giao_dich_thanh_toan%ROWTYPE;
    v_ty_le numeric := coalesce((fn_cau_hinh('tich_diem','phan_tram'))::numeric, 5);
    v_diem int := 0;
    v_ds_ve jsonb;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('payment:'||p_ma_tham_chieu,0));
    SELECT * INTO d FROM don_dat_ve WHERE ma_don = p_ma_don FOR UPDATE;
    IF NOT FOUND THEN PERFORM fn_loi('KHONG_TIM_THAY_DON', 'Không tìm thấy đơn'); END IF;

    -- Phản hồi trùng: trả kết quả đã ghi nhận
    SELECT * INTO gd FROM giao_dich_thanh_toan WHERE ma_tham_chieu = p_ma_tham_chieu;
    IF FOUND AND (gd.ma_don<>d.ma_don OR gd.phuong_thuc<>p_phuong_thuc OR gd.loai_giao_dich<>'THANH_TOAN') THEN
        RAISE EXCEPTION 'SAI_THAM_CHIEU';
    END IF;
    IF FOUND AND gd.trang_thai<>'CHO_XU_LY'
       AND NOT (gd.trang_thai IN ('HET_HAN','THAT_BAI') AND p_ket_qua='THANH_CONG') THEN
        RETURN jsonb_build_object('ket_qua', gd.trang_thai, 'trung_lap', true, 'ma_giao_dich', gd.ma_giao_dich, 'so_don', d.so_don);
    END IF;

    IF p_ket_qua IS NULL OR p_ket_qua NOT IN ('CHO_XU_LY','THANH_CONG','THAT_BAI') THEN
        PERFORM fn_loi('KET_QUA_KHONG_HOP_LE', 'p_ket_qua phải là CHO_XU_LY, THANH_CONG hoặc THAT_BAI');
    END IF;

    -- Hết giờ giữ ghế: không phát hành vé; nếu cổng báo đã trừ tiền -> chờ đối soát hoàn
    IF d.trang_thai='CHO_THANH_TOAN' THEN
        PERFORM 1 FROM ghe_theo_suat WHERE ma_don_giu=d.ma_don ORDER BY ma_ghe FOR UPDATE;
        IF NOT FOUND OR clock_timestamp()>=d.han_thanh_toan
           OR (SELECT sum(gia_ban) FROM ghe_theo_suat WHERE ma_don_giu=d.ma_don) IS DISTINCT FROM d.tien_ve::bigint OR EXISTS (
            SELECT FROM ghe_theo_suat WHERE ma_don_giu=d.ma_don
              AND (trang_thai<>'DANG_GIU' OR han_giu_ghe<=clock_timestamp())
        ) THEN
            UPDATE don_dat_ve SET trang_thai='HET_HAN' WHERE ma_don=d.ma_don RETURNING * INTO d;
            UPDATE ghe_theo_suat SET trang_thai='TRONG',ma_don_giu=NULL,han_giu_ghe=NULL
                WHERE ma_don_giu=d.ma_don AND trang_thai='DANG_GIU';
        END IF;
    END IF;
    IF d.trang_thai <> 'CHO_THANH_TOAN' THEN
        INSERT INTO giao_dich_thanh_toan (ma_don, ma_tham_chieu, phuong_thuc, so_tien, trang_thai, du_lieu_cong, ly_do_loi)
        VALUES (d.ma_don, p_ma_tham_chieu, p_phuong_thuc, d.tong_tien,
                CASE WHEN p_ket_qua = 'THANH_CONG' THEN 'CHO_DOI_SOAT' ELSE 'HET_HAN' END,
                p_du_lieu_cong, 'Đơn ' || d.trang_thai)
        ON CONFLICT (ma_tham_chieu) DO UPDATE
            SET trang_thai = EXCLUDED.trang_thai, du_lieu_cong = EXCLUDED.du_lieu_cong, ly_do_loi = EXCLUDED.ly_do_loi
        RETURNING * INTO gd;
        IF gd.trang_thai='CHO_DOI_SOAT' AND gd.so_tien>0 THEN
            INSERT INTO refunds(booking_id,payment_id,amount,reason_code)
            VALUES(d.ma_don,gd.ma_giao_dich,gd.so_tien,'LATE_CALLBACK') ON CONFLICT(payment_id) DO NOTHING;
        END IF;
        RETURN jsonb_build_object('ket_qua', 'HET_GIO_GIU_GHE', 'trang_thai_don', d.trang_thai,
                                  'ma_giao_dich', gd.ma_giao_dich, 'so_don', d.so_don,
                                  'can_doi_soat', gd.trang_thai = 'CHO_DOI_SOAT');
    END IF;

    IF p_ket_qua IN ('CHO_XU_LY','THAT_BAI') THEN
        INSERT INTO giao_dich_thanh_toan (ma_don, ma_tham_chieu, phuong_thuc, so_tien, trang_thai, ma_loi, ly_do_loi, du_lieu_cong)
        VALUES (d.ma_don, p_ma_tham_chieu, p_phuong_thuc, d.tong_tien, p_ket_qua, p_ma_loi, p_ly_do_loi, p_du_lieu_cong)
        ON CONFLICT (ma_tham_chieu) DO UPDATE
            SET trang_thai = EXCLUDED.trang_thai, ma_loi = EXCLUDED.ma_loi, ly_do_loi = EXCLUDED.ly_do_loi, du_lieu_cong = EXCLUDED.du_lieu_cong
        RETURNING * INTO gd;
        -- Thất bại: ghế vẫn giữ tới hết 5 phút để khách thử lại
        RETURN jsonb_build_object('ket_qua', p_ket_qua, 'ma_giao_dich', gd.ma_giao_dich, 'so_don', d.so_don,
                                  'han_thanh_toan', d.han_thanh_toan);
    END IF;

    -- THÀNH CÔNG
    IF p_phuong_thuc = 'TIEN_MAT' AND coalesce(p_tien_khach_dua, d.tong_tien) < d.tong_tien THEN
        PERFORM fn_loi('THIEU_TIEN', 'Tiền khách đưa ít hơn tổng thu');
    END IF;
    INSERT INTO giao_dich_thanh_toan (ma_don, ma_tham_chieu, phuong_thuc, so_tien, trang_thai, du_lieu_cong,
                                      thoi_gian_xac_nhan, tien_khach_dua, tien_thua)
    VALUES (d.ma_don, p_ma_tham_chieu, p_phuong_thuc, d.tong_tien, 'THANH_CONG', p_du_lieu_cong, now(),
            CASE WHEN p_phuong_thuc = 'TIEN_MAT' THEN coalesce(p_tien_khach_dua, d.tong_tien) END,
            CASE WHEN p_phuong_thuc = 'TIEN_MAT' THEN coalesce(p_tien_khach_dua, d.tong_tien) - d.tong_tien END)
    ON CONFLICT (ma_tham_chieu) DO UPDATE
        SET trang_thai = 'THANH_CONG', so_tien = EXCLUDED.so_tien, du_lieu_cong = EXCLUDED.du_lieu_cong,
            thoi_gian_xac_nhan = now(), tien_khach_dua = EXCLUDED.tien_khach_dua, tien_thua = EXCLUDED.tien_thua
    RETURNING * INTO gd;

    UPDATE ghe_theo_suat SET trang_thai = 'DA_BAN', han_giu_ghe = NULL WHERE ma_don_giu = d.ma_don AND trang_thai = 'DANG_GIU';

    INSERT INTO ve_dien_tu (so_ve, ma_don, ma_suat, ma_ghe, loai_ghe, gia_ve, ticket_type_id, requires_verification,
                            verified_at, verified_by)
    SELECT d.ma_dat_cho || '-' || lpad(row_number() OVER (ORDER BY g.hang_ghe, g.so_ghe)::text, 2, '0'),
           d.ma_don, gs.ma_suat, gs.ma_ghe, g.loai_ghe, gs.gia_ban, gs.ticket_type_id, gs.requires_verification,
           verification.verified_at, verification.verified_by
      FROM ghe_theo_suat gs JOIN ghe g USING (ma_ghe)
      LEFT JOIN LATERAL fn_xac_thuc_khach_hop_le(d.ma_nguoi_dung,gs.ticket_type_id) verification
        ON gs.requires_verification
     WHERE gs.ma_don_giu = d.ma_don;

    IF d.voucher_id IS NOT NULL THEN
        UPDATE vouchers SET balance=balance-d.voucher_amount,
            status=CASE WHEN balance=d.voucher_amount THEN 'USED_UP' ELSE status END
            WHERE id=d.voucher_id AND balance>=d.voucher_amount;
        IF NOT FOUND THEN RAISE EXCEPTION 'VOUCHER_KHONG_DU'; END IF;
        INSERT INTO voucher_redemptions(voucher_id,booking_id,amount) VALUES(d.voucher_id,d.ma_don,d.voucher_amount);
    END IF;
    IF d.points_used>0 THEN
        PERFORM 1 FROM nguoi_dung WHERE ma_nguoi_dung=d.ma_nguoi_dung AND diem_tich_luy>=d.points_used FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'DIEM_KHONG_DU'; END IF;
        INSERT INTO lich_su_diem(ma_nguoi_dung,ma_don,so_diem_thay_doi,ly_do)
        VALUES(d.ma_nguoi_dung,d.ma_don,-d.points_used,'DOI_QUA');
    END IF;
    INSERT INTO notifications(user_id,type,title,body,channel,ref_type,ref_id)
        SELECT d.ma_nguoi_dung,'BOOKING','Vé đã phát hành',d.ma_dat_cho,c,'bookings',d.ma_don
        FROM unnest(ARRAY['EMAIL','SMS']) c WHERE (c='EMAIL' AND d.email_nhan_ve IS NOT NULL)
            OR (c='SMS' AND d.so_dien_thoai_lien_he IS NOT NULL);
    IF d.ma_km IS NOT NULL THEN
        INSERT INTO promotion_usages(promotion_id,user_id,booking_id) VALUES(d.ma_km,d.ma_nguoi_dung,d.ma_don);
        UPDATE khuyen_mai SET so_luot_da_dung = so_luot_da_dung + 1 WHERE ma_km = d.ma_km;
    END IF;

    IF d.ma_nguoi_dung IS NOT NULL AND EXISTS (SELECT 1 FROM nguoi_dung WHERE ma_nguoi_dung = d.ma_nguoi_dung AND ma_vai_tro = 'KHACH_HANG') THEN
        v_diem := floor(d.tong_tien * v_ty_le / 100 / 1000);
        IF v_diem > 0 THEN
            INSERT INTO lich_su_diem (ma_nguoi_dung, ma_don, so_diem_thay_doi, ly_do) VALUES (d.ma_nguoi_dung, d.ma_don, v_diem, 'MUA_VE');
        END IF;
    END IF;

    UPDATE don_dat_ve SET trang_thai = 'DA_THANH_TOAN', ngay_thanh_toan = now(), diem_cong = v_diem WHERE ma_don = d.ma_don;

    SELECT jsonb_agg(jsonb_build_object('so_ve', v.so_ve, 'ghe', g.ten_ghe, 'ma_qr', v.ma_qr) ORDER BY v.so_ve)
      INTO v_ds_ve FROM ve_dien_tu v JOIN ghe g USING (ma_ghe) WHERE v.ma_don = d.ma_don;

    RETURN jsonb_build_object('ket_qua', 'THANH_CONG', 'ma_giao_dich', gd.ma_giao_dich, 'so_don', d.so_don,
                              'ma_dat_cho', d.ma_dat_cho, 'tong_tien', d.tong_tien, 'diem_cong', v_diem,
                              'tien_thua', gd.tien_thua, 've', v_ds_ve);
END $$;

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
    IF p_ma_suat IS NOT NULL AND p_ma_suat <> v.ma_suat THEN
        RETURN jsonb_build_object('hop_le', false, 'ma_loi', 'SAI_SUAT', 'thong_bao', 'Vé không thuộc suất chiếu này');
    END IF;
    IF now() < s.gio_bat_dau - make_interval(mins => v_som) OR now() > s.gio_ket_thuc THEN
        RETURN jsonb_build_object('hop_le', false, 'ma_loi', 'NGOAI_GIO_SOAT',
                                  'thong_bao', format('Chỉ soát từ %s phút trước giờ chiếu đến hết suất', v_som));
    END IF;

    IF s.trang_thai='DA_HUY' THEN RETURN jsonb_build_object('hop_le',false,'ma_loi','SUAT_DA_HUY'); END IF;
    IF v.requires_verification AND (v.verified_at IS NULL OR v.verified_by IS NULL) THEN
        RETURN jsonb_build_object('hop_le',false,'ma_loi','CAN_XAC_THUC');
    END IF;
    UPDATE ve_dien_tu SET trang_thai = 'DA_SOAT', thoi_gian_soat = now(), ma_nguoi_soat = p_ma_nhan_vien WHERE ma_ve = v.ma_ve;
    RETURN jsonb_build_object('hop_le', true, 'so_ve', v.so_ve, 'ma_suat', v.ma_suat,
                              'ghe', (SELECT ten_ghe FROM ghe WHERE ma_ghe = v.ma_ghe), 'thong_bao', 'Mời khách vào phòng');
END $_$;

-- migrate:down
-- Giữ lịch sử xác thực vé và dữ liệu U23 khi hoàn nguyên môi trường bằng bản sao lưu.
DO $$ BEGIN RAISE EXCEPTION 'V002 requires restoring a pre-migration backup'; END $$;
