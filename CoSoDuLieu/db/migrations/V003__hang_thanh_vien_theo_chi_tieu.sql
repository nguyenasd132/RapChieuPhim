-- migrate:up
ALTER TABLE public.membership_tiers DROP COLUMN discount_percent;
COMMENT ON COLUMN public.membership_tiers.min_spending IS 'Ngưỡng chi tiêu 12 tháng mẫu, chưa xác minh với CGV.';
COMMENT ON COLUMN public.membership_tiers.earn_rate IS 'Tỷ lệ tích điểm mẫu, chưa xác minh với CGV.';

ALTER TABLE public.nguoi_dung DROP CONSTRAINT nguoi_dung_check1,
    ADD CONSTRAINT nguoi_dung_check1 CHECK (ma_vai_tro<>'KHACH_HANG' OR ma_the_tv IS NOT NULL);
COMMENT ON COLUMN public.nguoi_dung.hang_thanh_vien IS 'Deprecated. Hạng hiện tại lấy từ membership_tier_id và membership_tiers.';
DELETE FROM public.cau_hinh_he_thong WHERE khoa='hang_thanh_vien';
UPDATE public.cau_hinh_he_thong SET gia_tri=gia_tri-'phan_tram',mo_ta='Điểm chào mừng khi đăng ký'
WHERE khoa='tich_diem';

CREATE OR REPLACE FUNCTION public.trg_lich_su_diem() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    -- UPDATE có điều kiện kiểm tra lại số dư dưới khóa dòng khi hai lượt trừ đồng thời.
    UPDATE nguoi_dung SET diem_tich_luy=diem_tich_luy+NEW.so_diem_thay_doi
    WHERE ma_nguoi_dung=NEW.ma_nguoi_dung AND ma_vai_tro='KHACH_HANG'
      AND diem_tich_luy::bigint+NEW.so_diem_thay_doi>=0;
    IF NOT FOUND AND EXISTS (
        SELECT FROM nguoi_dung WHERE ma_nguoi_dung=NEW.ma_nguoi_dung AND ma_vai_tro='KHACH_HANG'
    ) THEN
        PERFORM fn_loi('DIEM_KHONG_DU','Số điểm không đủ để ghi nhận giao dịch');
    END IF;
    RETURN NULL;
END $$;

CREATE FUNCTION public.fn_tinh_hang(p_nguoi_dung bigint) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
    moc_hien_tai timestamptz := statement_timestamp();
    chi_tieu numeric;
    hang_moi bigint;
BEGIN
    PERFORM 1 FROM nguoi_dung WHERE ma_nguoi_dung=p_nguoi_dung AND ma_vai_tro='KHACH_HANG' FOR UPDATE;
    IF NOT FOUND THEN RETURN NULL; END IF;

    SELECT coalesce(sum(doanh_thu.doanh_thu_thuan),0) INTO chi_tieu
    FROM don_dat_ve don JOIN v_doanh_thu_don doanh_thu USING(ma_don)
    WHERE don.ma_nguoi_dung=p_nguoi_dung
      AND don.ngay_thanh_toan >= moc_hien_tai - interval '12 months'
      AND don.ngay_thanh_toan <= moc_hien_tai;

    SELECT id INTO hang_moi FROM membership_tiers
    WHERE min_spending<=chi_tieu ORDER BY min_spending DESC,sort_order DESC LIMIT 1;
    UPDATE nguoi_dung SET membership_tier_id=hang_moi
    WHERE ma_nguoi_dung=p_nguoi_dung AND membership_tier_id IS DISTINCT FROM hang_moi;
    RETURN hang_moi;
END $$;

CREATE OR REPLACE VIEW public.users AS
 SELECT u.ma_nguoi_dung AS id,
    r.id AS role_id,
    u.membership_tier_id,
    u.ho_ten AS full_name,
    u.email,
    u.so_dien_thoai AS phone,
    u.mat_khau_hash AS password_hash,
    u.ngay_sinh AS date_of_birth,
    u.gender,
    t.object_key AS avatar_url,
    u.diem_tich_luy AS loyalty_points,
        CASE u.trang_thai
            WHEN 'HOAT_DONG'::text THEN 'ACTIVE'::character varying
            WHEN 'BI_KHOA'::text THEN 'LOCKED'::character varying
            ELSE u.trang_thai
        END AS status,
    u.failed_login_count,
    u.locked_until,
    u.email_verified_at,
    u.phone_verified_at,
    u.lan_dang_nhap_cuoi AS last_login_at,
    u.anonymized_at,
    u.deleted_at,
    u.ngay_tao AS created_at,
    u.updated_at,
    tier.name AS membership_tier_name
   FROM ((public.nguoi_dung u
     JOIN public.vai_tro r USING (ma_vai_tro))
     LEFT JOIN public.tep_tin t ON ((t.ma_tep = u.ma_tep_anh_dai_dien)))
     LEFT JOIN public.membership_tiers tier ON tier.id=u.membership_tier_id;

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

CREATE OR REPLACE FUNCTION public.fn_xac_nhan_thanh_toan(p_ma_don bigint, p_ma_tham_chieu text, p_phuong_thuc text, p_ket_qua text, p_du_lieu_cong jsonb DEFAULT '{}'::jsonb, p_ma_loi text DEFAULT NULL::text, p_ly_do_loi text DEFAULT NULL::text, p_tien_khach_dua integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql
    AS $$
DECLARE
    d   don_dat_ve%ROWTYPE;
    gd  giao_dich_thanh_toan%ROWTYPE;
    v_ty_le numeric;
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
        IF NOT FOUND THEN PERFORM fn_loi('DIEM_KHONG_DU','Số điểm không đủ để thanh toán'); END IF;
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
        -- Tính theo hạng trước đơn này, kể cả khi chi tiêu cũ vừa ra khỏi kỳ 12 tháng.
        PERFORM fn_tinh_hang(d.ma_nguoi_dung);
        SELECT coalesce(t.earn_rate,0) INTO v_ty_le FROM nguoi_dung n
        LEFT JOIN membership_tiers t ON t.id=n.membership_tier_id
        WHERE n.ma_nguoi_dung=d.ma_nguoi_dung;
        v_diem := floor(d.tong_tien * v_ty_le / 100 / 1000);
        IF v_diem > 0 THEN
            INSERT INTO lich_su_diem (ma_nguoi_dung, ma_don, so_diem_thay_doi, ly_do) VALUES (d.ma_nguoi_dung, d.ma_don, v_diem, 'MUA_VE');
        END IF;
    END IF;

    UPDATE don_dat_ve SET trang_thai = 'DA_THANH_TOAN', ngay_thanh_toan = now(), diem_cong = v_diem WHERE ma_don = d.ma_don;

    PERFORM fn_tinh_hang(d.ma_nguoi_dung);

    SELECT jsonb_agg(jsonb_build_object('so_ve', v.so_ve, 'ghe', g.ten_ghe, 'ma_qr', v.ma_qr) ORDER BY v.so_ve)
      INTO v_ds_ve FROM ve_dien_tu v JOIN ghe g USING (ma_ghe) WHERE v.ma_don = d.ma_don;

    RETURN jsonb_build_object('ket_qua', 'THANH_CONG', 'ma_giao_dich', gd.ma_giao_dich, 'so_don', d.so_don,
                              'ma_dat_cho', d.ma_dat_cho, 'tong_tien', d.tong_tien, 'diem_cong', v_diem,
                              'tien_thua', gd.tien_thua, 've', v_ds_ve);
END $$;

CREATE OR REPLACE FUNCTION public.fn_cap_nhat_hoan(p_id bigint, p_status text, p_ref text DEFAULT NULL::text) RETURNS public.refunds
    LANGUAGE plpgsql
    AS $$
DECLARE
    r refunds;
    d don_dat_ve;
    payment giao_dich_thanh_toan;
    refund_tx bigint;
BEGIN
    SELECT * INTO STRICT r FROM refunds WHERE id=p_id FOR UPDATE;
    IF r.status='DONE' THEN RETURN r; END IF;
    IF p_status NOT IN ('PROCESSING','FAILED','DONE') THEN RAISE EXCEPTION 'SAI_TRANG_THAI_HOAN'; END IF;
    IF p_status='DONE' AND nullif(trim(p_ref),'') IS NULL THEN RAISE EXCEPTION 'THIEU_MA_HOAN'; END IF;
    UPDATE refunds SET status=p_status,provider_refund_id=coalesce(p_ref,provider_refund_id),
        processed_at=clock_timestamp() WHERE id=p_id RETURNING * INTO r;
    IF p_status<>'DONE' THEN RETURN r; END IF;
    SELECT * INTO STRICT d FROM don_dat_ve WHERE ma_don=r.booking_id FOR UPDATE;
    SELECT * INTO STRICT payment FROM giao_dich_thanh_toan WHERE ma_giao_dich=r.payment_id;
    -- Thu sau hạn không thuộc doanh thu vé. Giữ nguyên trạng thái đơn.
    IF r.reason_code<>'LATE_CALLBACK' THEN
        INSERT INTO giao_dich_thanh_toan(ma_don,loai_giao_dich,ma_tham_chieu,phuong_thuc,so_tien,
            trang_thai,thoi_gian_xac_nhan,du_lieu_cong)
        VALUES(d.ma_don,'HOAN_TIEN','REFUND-'||r.id,payment.phuong_thuc,r.amount,
            'THANH_CONG',now(),jsonb_build_object('provider_refund_id',p_ref)) RETURNING ma_giao_dich INTO refund_tx;
        UPDATE don_dat_ve SET trang_thai='DA_HOAN_TIEN' WHERE ma_don=d.ma_don;
        UPDATE yeu_cau_huy_ve SET trang_thai='DA_HOAN_TIEN',ma_giao_dich_hoan=refund_tx
            WHERE ma_don=d.ma_don AND loai_yeu_cau='HUY_VE' AND trang_thai='DA_DUYET';
        PERFORM fn_tra_uu_dai(d.ma_don);
        PERFORM fn_tinh_hang(d.ma_nguoi_dung);
    END IF;
    INSERT INTO notifications(user_id,type,title,body,channel,ref_type,ref_id)
        VALUES(d.ma_nguoi_dung,'REFUND','Đã hoàn tiền',d.ma_dat_cho,'INAPP','refunds',r.id);
    RETURN r;
END $$;

-- Tính lại hạng tài khoản cũ từ giao dịch thực tế.

SELECT fn_tinh_hang(ma_nguoi_dung) FROM nguoi_dung WHERE ma_vai_tro='KHACH_HANG';

-- migrate:down

DO $$ BEGIN RAISE EXCEPTION 'V003 requires restoring a pre-migration backup'; END $$;
