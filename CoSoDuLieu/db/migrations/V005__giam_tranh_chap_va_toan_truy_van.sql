-- migrate:up
CREATE OR REPLACE FUNCTION public.fn_nha_ghe_het_han() RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
    so_don integer;
    moc timestamptz := statement_timestamp();
BEGIN
    WITH cho_xu_ly AS (
        SELECT ma_don FROM don_dat_ve
        WHERE trang_thai='CHO_THANH_TOAN' AND han_thanh_toan<moc
        ORDER BY han_thanh_toan,ma_don LIMIT 100 FOR UPDATE SKIP LOCKED
    ), het AS (
        UPDATE don_dat_ve d SET trang_thai='HET_HAN'
        FROM cho_xu_ly c WHERE d.ma_don=c.ma_don RETURNING d.ma_don
    ), gd AS (
        UPDATE giao_dich_thanh_toan g SET trang_thai='HET_HAN'
        FROM het WHERE g.ma_don=het.ma_don AND g.trang_thai='CHO_XU_LY'
    )
    SELECT count(*) INTO so_don FROM het;

    -- Quét riêng ghế để lần sau nhả được cả ghế đang có phiên khác khóa.
    WITH cho_nha AS (
        SELECT ma_ghe_suat FROM ghe_theo_suat
        WHERE trang_thai='DANG_GIU' AND han_giu_ghe<moc
        ORDER BY han_giu_ghe,ma_ghe_suat LIMIT 500 FOR UPDATE SKIP LOCKED
    )
    UPDATE ghe_theo_suat g SET trang_thai='TRONG',ma_don_giu=NULL,han_giu_ghe=NULL
    FROM cho_nha WHERE g.ma_ghe_suat=cho_nha.ma_ghe_suat;
    RETURN so_don;
END $$;

-- Với máy chủ đã bật pg_cron:
-- SELECT cron.schedule('xitrum-nha-ghe', '* * * * *', 'SELECT public.fn_nha_ghe_het_han()');
-- Backend có thể thay bằng một lần gọi mỗi 30–60 giây trong transaction riêng và commit ngay.

COMMENT ON VIEW public.v_lich_chieu IS 'Deprecated. Dùng fn_lich_chieu để lọc suất trước khi đếm ghế.';

CREATE FUNCTION public.fn_lich_chieu(p_tu date,p_den date,p_rap smallint DEFAULT NULL)
RETURNS SETOF public.v_lich_chieu LANGUAGE sql STABLE AS $$
    SELECT s.ma_suat,s.gio_bat_dau,s.gio_ket_thuc,s.trang_thai,
           s.gia_thuong,s.gia_vip,s.gia_sweetbox,p.ma_phim,p.ten_phim,p.slug,p.thoi_luong,p.phan_loai_tuoi,
           dd.ma_dinh_dang,dd.ky_hieu,dd.ten_dinh_dang,pc.ma_phong,pc.ten_phong,pc.loai_phong,
           r.ma_rap,r.ma_code,r.ten_rap,(s.gio_bat_dau AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,
           ghe.tong_ghe,ghe.ghe_da_ban,ghe.ghe_trong
    FROM suat_chieu s
    JOIN phim p USING(ma_phim)
    JOIN dinh_dang_chieu dd USING(ma_dinh_dang)
    JOIN phong_chieu pc USING(ma_phong)
    JOIN rap_chieu_phim r ON r.ma_rap=pc.ma_rap
    CROSS JOIN LATERAL (
        SELECT count(*) FILTER (WHERE gs.trang_thai<>'BAO_TRI') AS tong_ghe,
               count(*) FILTER (WHERE gs.trang_thai='DA_BAN') AS ghe_da_ban,
               count(*) FILTER (WHERE gs.trang_thai='TRONG'
                   OR (gs.trang_thai='DANG_GIU' AND gs.han_giu_ghe<now())) AS ghe_trong
        FROM ghe_theo_suat gs WHERE gs.ma_suat=s.ma_suat
    ) ghe
    WHERE s.gio_bat_dau >= (p_tu::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
      AND s.gio_bat_dau < ((p_den+1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
      AND (p_rap IS NULL OR r.ma_rap=p_rap)
$$;

ALTER TABLE public.lich_su_diem ADD COLUMN so_du_sau bigint;
DROP TRIGGER touch_updated ON public.lich_su_diem;
ALTER TABLE public.lich_su_diem DISABLE TRIGGER immutable_points;
WITH lich_su AS (
    SELECT ma_lich_su,sum(so_diem_thay_doi) OVER (PARTITION BY ma_nguoi_dung ORDER BY ma_lich_su) AS so_du
    FROM lich_su_diem
)
UPDATE lich_su_diem l SET so_du_sau=h.so_du FROM lich_su h WHERE l.ma_lich_su=h.ma_lich_su;
ALTER TABLE public.lich_su_diem ENABLE TRIGGER immutable_points;
ALTER TABLE public.lich_su_diem ALTER COLUMN so_du_sau SET NOT NULL;

CREATE OR REPLACE FUNCTION public.trg_lich_su_diem() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE nguoi_dung SET diem_tich_luy=diem_tich_luy+NEW.so_diem_thay_doi
    WHERE ma_nguoi_dung=NEW.ma_nguoi_dung AND ma_vai_tro='KHACH_HANG'
      AND diem_tich_luy::bigint+NEW.so_diem_thay_doi>=0
    RETURNING diem_tich_luy INTO NEW.so_du_sau;
    IF NOT FOUND THEN
        PERFORM 1 FROM nguoi_dung WHERE ma_nguoi_dung=NEW.ma_nguoi_dung AND ma_vai_tro<>'KHACH_HANG' FOR UPDATE;
        IF NOT FOUND THEN
            PERFORM fn_loi('DIEM_KHONG_DU','Số điểm không đủ để ghi nhận giao dịch');
        END IF;
        -- Giữ lịch sử cũ ngoài ví khách hàng, không cập nhật ví nhân viên.
        SELECT coalesce((
            SELECT so_du_sau FROM lich_su_diem WHERE ma_nguoi_dung=NEW.ma_nguoi_dung
            ORDER BY ma_lich_su DESC LIMIT 1
        ),0)+NEW.so_diem_thay_doi INTO NEW.so_du_sau;
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER t_lich_su_diem ON public.lich_su_diem;
CREATE TRIGGER t_lich_su_diem BEFORE INSERT ON public.lich_su_diem
    FOR EACH ROW EXECUTE FUNCTION public.trg_lich_su_diem();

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
                k.so_luot_da_dung+(SELECT count(*) FROM don_dat_ve d WHERE d.ma_km=k.ma_km
                    AND d.trang_thai='CHO_THANH_TOAN' AND d.han_thanh_toan>=now())>=k.gioi_han_luot
                OR (k.per_user_limit IS NOT NULL AND (p_ma_nguoi_dung IS NULL OR k.per_user_limit<=
                    (SELECT count(*) FROM promotion_usages u WHERE u.promotion_id=k.ma_km AND u.user_id=p_ma_nguoi_dung AND u.reversed_at IS NULL)))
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
        SELECT * INTO v_voucher FROM vouchers WHERE code=p_voucher AND status='ACTIVE' AND expires_at>=v_don.han_thanh_toan
            AND (owner_user_id IS NULL OR owner_user_id=p_ma_nguoi_dung) FOR UPDATE;
        IF NOT FOUND THEN PERFORM fn_loi('VOUCHER_KHONG_HOP_LE','Voucher phải còn hiệu lực đến hạn thanh toán của đơn'); END IF;
        SELECT least(v_don.tong_tien,v_voucher.balance-coalesce(sum(voucher_amount),0)) INTO v_amount
            FROM don_dat_ve WHERE voucher_id=v_voucher.id AND trang_thai='CHO_THANH_TOAN' AND han_thanh_toan>=now();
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

CREATE OR REPLACE FUNCTION public.fn_bao_cao_doanh_thu(p_tu_ngay date, p_den_ngay date, p_ma_rap smallint DEFAULT NULL::smallint, p_ma_phim integer DEFAULT NULL::integer, p_ma_dinh_dang smallint DEFAULT NULL::smallint) RETURNS TABLE(ma_phim integer, ten_phim character varying, so_suat bigint, ve_ban bigint, ty_le_lap_day numeric, dt_ve bigint, dt_combo bigint, giam_gia bigint, hoan_tien bigint, dt_thuan bigint)
    LANGUAGE sql STABLE
    AS $$
    WITH suat AS (
        SELECT l.ma_suat, l.ma_phim, l.ten_phim, l.tong_ghe, l.ghe_da_ban
          FROM fn_lich_chieu(p_tu_ngay,p_den_ngay,p_ma_rap) l
         WHERE l.trang_thai <> 'DA_HUY'
           AND (p_ma_phim IS NULL OR l.ma_phim = p_ma_phim)
           AND (p_ma_dinh_dang IS NULL OR l.ma_dinh_dang = p_ma_dinh_dang)
    ), dt AS (
        SELECT v.ma_phim, sum(v.so_ve) FILTER (WHERE v.trang_thai = 'DA_THANH_TOAN') ve,
               sum(v.tien_ve) tv, sum(v.tien_combo) tc, sum(v.so_tien_giam) gg, sum(v.tien_hoan) th, sum(v.doanh_thu_thuan) tt
          FROM v_doanh_thu_don v WHERE v.ma_suat IN (SELECT ma_suat FROM suat)
         GROUP BY v.ma_phim
    )
    SELECT s.ma_phim, s.ten_phim, count(*), coalesce(max(dt.ve),0)::bigint,
           round(100.0 * sum(s.ghe_da_ban) / nullif(sum(s.tong_ghe),0), 1),
           coalesce(max(dt.tv),0)::bigint, coalesce(max(dt.tc),0)::bigint, coalesce(max(dt.gg),0)::bigint,
           coalesce(max(dt.th),0)::bigint, coalesce(max(dt.tt),0)::bigint
      FROM suat s LEFT JOIN dt ON dt.ma_phim = s.ma_phim
     GROUP BY s.ma_phim, s.ten_phim
     ORDER BY 10 DESC
$$;

CREATE OR REPLACE VIEW public.showtime_seats AS
 SELECT g.ma_ghe_suat AS id,
    g.ma_suat AS showtime_id,
    g.ma_ghe AS seat_id,
        CASE g.trang_thai
            WHEN 'TRONG'::text THEN 'AVAILABLE'::text
            WHEN 'DANG_GIU'::text THEN 'HELD'::text
            WHEN 'DA_BAN'::text THEN 'SOLD'::text
            ELSE 'BLOCKED'::text
        END AS status,
    d.ma_nguoi_dung AS held_by_user_id,
    d.session_id AS held_by_session_id,
    g.han_giu_ghe AS hold_expires_at,
    g.ma_don_giu AS booking_id,
    NULL::timestamptz AS created_at,
    NULL::timestamptz AS updated_at
   FROM (public.ghe_theo_suat g
     LEFT JOIN public.don_dat_ve d ON ((d.ma_don = g.ma_don_giu)));

CREATE OR REPLACE VIEW public.loyalty_transactions AS
 SELECT ma_lich_su AS id,
    ma_nguoi_dung AS user_id,
    ma_don AS booking_id,
        CASE ly_do
            WHEN 'MUA_VE'::text THEN 'EARN'::text
            WHEN 'HOAN_VE'::text THEN 'REFUND'::text
            WHEN 'DOI_QUA'::text THEN 'REDEEM'::text
            ELSE 'ADJUST'::text
        END AS type,
    so_diem_thay_doi AS points,
    so_du_sau AS balance_after,
    expires_at,
    ngay_tao AS created_at,
    ngay_tao AS updated_at
   FROM public.lich_su_diem;

DROP TRIGGER touch_updated ON public.audit_logs;
DROP TRIGGER touch_updated ON public.payment_webhooks;
DROP TRIGGER touch_updated ON public.ghe_theo_suat;
-- Giữ thời điểm sự kiện của audit. Đây không phải dấu thời gian quản lý dòng.
ALTER TABLE public.audit_logs RENAME COLUMN created_at TO ngay_tao;
ALTER TABLE public.audit_logs DROP COLUMN updated_at;
ALTER TABLE public.payment_webhooks DROP COLUMN created_at,DROP COLUMN updated_at;
ALTER TABLE public.lich_su_diem DROP COLUMN created_at,DROP COLUMN updated_at;
ALTER TABLE public.ghe_theo_suat DROP COLUMN created_at,DROP COLUMN updated_at;
COMMENT ON VIEW public.loyalty_transactions IS 'Số dư đã chốt trên từng bút toán. Dấu thời gian dùng ngay_tao của bút toán.';
COMMENT ON VIEW public.showtime_seats IS 'created_at và updated_at giữ vị trí tương thích, trả NULL từ V005.';

CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA public;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;
-- Biểu thức chỉ lập chỉ mục với từ điển unaccent chuẩn cố định.
-- Nếu thay đổi quy tắc từ điển, REINDEX ix_phim_ten_khong_dau để tạo lại khóa tìm kiếm.
CREATE FUNCTION public.fn_chuan_hoa_ten_phim(p_text text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$
    SELECT lower(public.unaccent('public.unaccent'::regdictionary,p_text))
$$;
DROP INDEX public.ix_movie_title;
CREATE INDEX ix_phim_ten_khong_dau ON public.phim
    USING gin (public.fn_chuan_hoa_ten_phim(ten_phim) public.gin_trgm_ops)
    WHERE deleted_at IS NULL;

CREATE FUNCTION public.fn_tim_phim(p_tu_khoa text) RETURNS SETOF public.phim
LANGUAGE sql STABLE AS $$
    SELECT p.* FROM public.phim p
    WHERE p.deleted_at IS NULL AND nullif(trim(p_tu_khoa),'') IS NOT NULL
      AND public.fn_chuan_hoa_ten_phim(p.ten_phim) LIKE
          '%' || replace(replace(replace(public.fn_chuan_hoa_ten_phim(trim(p_tu_khoa)),
              chr(92),chr(92)||chr(92)),'%',chr(92)||'%'),'_',chr(92)||'_') || '%'
    ORDER BY p.ten_phim,p.ma_phim
$$;

-- migrate:down
DO $$ BEGIN RAISE EXCEPTION 'V005 requires restoring a pre-migration backup'; END $$;
