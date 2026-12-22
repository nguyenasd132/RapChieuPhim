-- migrate:up
-- XiTrum · PostgreSQL 16
-- Cấu hình và tài khoản, phim và rạp, lịch chiếu và bảng giá.
-- Đặt vé và ưu đãi, thanh toán và hoàn tiền, báo cáo và nhật ký.
-- Định nghĩa từ schema sau nâng cấp, theo thứ tự phụ thuộc khi khôi phục.

SET LOCAL search_path = '';
SET LOCAL check_function_bodies = false;

--
-- Name: btree_gist; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;


--
-- Name: EXTENSION btree_gist; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON EXTENSION btree_gist IS 'support for indexing common datatypes in GiST';


--
-- Name: pgcrypto; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;


--
-- Name: EXTENSION pgcrypto; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON EXTENSION pgcrypto IS 'cryptographic functions';


--
-- Name: audit_state(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.audit_state() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    previous jsonb := to_jsonb(OLD);
    current_row jsonb := to_jsonb(NEW);
BEGIN
    INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,old_value,new_value)
    VALUES(nullif(current_setting('xitrum.actor_id',true),'')::bigint,TG_OP,TG_TABLE_NAME,
        (coalesce(current_row,previous)->>TG_ARGV[0])::bigint,
        previous->TG_ARGV[1],current_row->TG_ARGV[1]);
    RETURN NULL;
END $$;


--
-- Name: fn_bao_cao_doanh_thu(date, date, smallint, integer, smallint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_bao_cao_doanh_thu(p_tu_ngay date, p_den_ngay date, p_ma_rap smallint DEFAULT NULL::smallint, p_ma_phim integer DEFAULT NULL::integer, p_ma_dinh_dang smallint DEFAULT NULL::smallint) RETURNS TABLE(ma_phim integer, ten_phim character varying, so_suat bigint, ve_ban bigint, ty_le_lap_day numeric, dt_ve bigint, dt_combo bigint, giam_gia bigint, hoan_tien bigint, dt_thuan bigint)
    LANGUAGE sql STABLE
    AS $$
    WITH suat AS (
        SELECT l.ma_suat, l.ma_phim, l.ten_phim, l.tong_ghe, l.ghe_da_ban
          FROM v_lich_chieu l
         WHERE l.ngay_chieu BETWEEN p_tu_ngay AND p_den_ngay AND l.trang_thai <> 'DA_HUY'
           AND (p_ma_rap IS NULL OR l.ma_rap = p_ma_rap)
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


--
-- Name: fn_callback(text, text, text, numeric, boolean, boolean, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

-- Backend kiểm tra chữ ký trước khi gọi hàm.
CREATE FUNCTION public.fn_callback(p_ref text, p_provider text, p_txn text, p_amount numeric, p_success boolean, p_valid boolean, p_payload jsonb) RETURNS text
    LANGUAGE plpgsql
    AS $$
DECLARE
    payment giao_dich_thanh_toan;
    result jsonb;
    outcome text := 'IGNORED';
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('payment:'||p_ref,0));
    SELECT * INTO payment FROM giao_dich_thanh_toan WHERE ma_tham_chieu=p_ref AND loai_giao_dich='THANH_TOAN';
    IF FOUND AND p_valid AND p_success IS NOT NULL AND nullif(trim(p_txn),'') IS NOT NULL
       AND p_provider=coalesce(payment.provider,CASE payment.phuong_thuc WHEN 'THE_ATM_VISA' THEN 'CARD' ELSE payment.phuong_thuc END) THEN
        PERFORM pg_advisory_xact_lock(hashtextextended('provider:'||p_provider||':'||p_txn,0));
        IF EXISTS(SELECT FROM giao_dich_thanh_toan WHERE provider=p_provider AND provider_txn_id=p_txn
                  AND ma_giao_dich<>payment.ma_giao_dich) THEN
            outcome := 'IGNORED';
        ELSIF payment.so_tien IS DISTINCT FROM p_amount THEN
            outcome := 'AMOUNT_MISMATCH';
        ELSIF payment.trang_thai IN ('THANH_CONG','CHO_DOI_SOAT')
            OR (payment.trang_thai='THAT_BAI' AND NOT p_success) THEN
            outcome := 'DUPLICATE';
        ELSIF payment.provider_txn_id IS NULL OR payment.provider_txn_id=p_txn THEN
            result := fn_xac_nhan_thanh_toan(payment.ma_don,p_ref,payment.phuong_thuc,
                CASE WHEN p_success THEN 'THANH_CONG' ELSE 'THAT_BAI' END,p_payload);
            UPDATE giao_dich_thanh_toan SET provider=p_provider,provider_txn_id=p_txn
                WHERE ma_giao_dich=payment.ma_giao_dich;
            IF p_success THEN
                outcome := CASE WHEN result->>'ket_qua'='HET_GIO_GIU_GHE' THEN 'LATE_REFUND' ELSE 'CONFIRMED' END;
            END IF;
        END IF;
    END IF;
    INSERT INTO payment_webhooks(provider,merchant_txn_ref,payload,signature_valid,processed,process_result)
        VALUES(p_provider,p_ref,p_payload,coalesce(p_valid,false),true,outcome);
    RETURN outcome;
END $$;


SET LOCAL default_tablespace = '';

SET LOCAL default_table_access_method = heap;

--
-- Name: refunds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.refunds (
    id bigint NOT NULL,
    booking_id bigint NOT NULL,
    payment_id bigint NOT NULL,
    amount numeric(12,0) NOT NULL,
    refund_to text DEFAULT 'SOURCE'::text NOT NULL,
    reason_code text NOT NULL,
    reason text,
    status text DEFAULT 'REQUESTED'::text NOT NULL,
    provider_refund_id character varying(100),
    processed_by bigint,
    processed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT refunds_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT refunds_check CHECK (((status <> 'DONE'::text) OR ((processed_at IS NOT NULL) AND (provider_refund_id IS NOT NULL)))),
    CONSTRAINT refunds_reason_code_check CHECK ((reason_code = ANY (ARRAY['SHOWTIME_CANCELLED'::text, 'SYSTEM_ERROR'::text, 'LATE_CALLBACK'::text, 'CUSTOMER_REQUEST'::text, 'COUNTER_INCIDENT'::text]))),
    CONSTRAINT refunds_refund_to_check CHECK ((refund_to = ANY (ARRAY['SOURCE'::text, 'POINTS'::text]))),
    CONSTRAINT refunds_status_check CHECK ((status = ANY (ARRAY['REQUESTED'::text, 'PROCESSING'::text, 'DONE'::text, 'FAILED'::text])))
);


--
-- Name: fn_cap_nhat_hoan(bigint, text, text); Type: FUNCTION; Schema: public; Owner: -
--

-- Chỉ ghi nhận hoàn tiền khi cổng xác nhận DONE.
CREATE FUNCTION public.fn_cap_nhat_hoan(p_id bigint, p_status text, p_ref text DEFAULT NULL::text) RETURNS public.refunds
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
    END IF;
    INSERT INTO notifications(user_id,type,title,body,channel,ref_type,ref_id)
        VALUES(d.ma_nguoi_dung,'REFUND','Đã hoàn tiền',d.ma_dat_cho,'INAPP','refunds',r.id);
    RETURN r;
END $$;


--
-- Name: fn_cau_hinh(text, text); Type: FUNCTION; Schema: public; Owner: -
--

-- Đọc cấu hình JSONB theo nhóm và theo khóa.
CREATE FUNCTION public.fn_cau_hinh(p_khoa text, p_truong text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE sql STABLE
    AS $$
    SELECT CASE WHEN p_truong IS NULL THEN gia_tri ELSE gia_tri -> p_truong END
    FROM cau_hinh_he_thong WHERE khoa = p_khoa
$$;


--
-- Name: fn_cho_hoan(bigint, text, numeric, bigint, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_cho_hoan(p_don bigint, p_reason text, p_amount numeric, p_actor bigint, p_note text) RETURNS void
    LANGUAGE plpgsql
    AS $$
DECLARE payment giao_dich_thanh_toan;
BEGIN
    SELECT * INTO STRICT payment FROM giao_dich_thanh_toan WHERE ma_don=p_don
        AND loai_giao_dich='THANH_TOAN' AND trang_thai='THANH_CONG';
    IF p_amount>payment.so_tien THEN RAISE EXCEPTION 'SAI_SO_TIEN'; END IF;
    PERFORM 1 FROM ve_dien_tu WHERE ma_don=p_don ORDER BY ma_ve FOR UPDATE;
    IF EXISTS(SELECT FROM ve_dien_tu WHERE ma_don=p_don AND trang_thai='DA_SOAT') THEN
        RAISE EXCEPTION 'VE_DA_SU_DUNG';
    END IF;
    IF p_amount>0 THEN
        INSERT INTO refunds(booking_id,payment_id,amount,reason_code,processed_by,reason)
            VALUES(p_don,payment.ma_giao_dich,p_amount,p_reason,p_actor,p_note);
    ELSIF payment.so_tien=0 THEN
        -- Đơn được chi trả toàn bộ bằng ưu đãi, không có khoản thu qua cổng.
        PERFORM fn_tra_uu_dai(p_don);
        UPDATE don_dat_ve SET trang_thai='DA_HUY',cancelled_at=now(),cancel_reason=p_note WHERE ma_don=p_don;
    ELSE
        RAISE EXCEPTION 'SAI_SO_TIEN';
    END IF;
    UPDATE ve_dien_tu SET trang_thai='DA_HUY' WHERE ma_don=p_don AND trang_thai='CHUA_SU_DUNG';
    UPDATE ghe_theo_suat SET trang_thai='TRONG',ma_don_giu=NULL,han_giu_ghe=NULL WHERE ma_don_giu=p_don;
END $$;


--
-- Name: ca_lam; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ca_lam (
    ma_ca bigint NOT NULL,
    so_bien_ban character varying(30) NOT NULL,
    ma_nhan_vien bigint NOT NULL,
    ma_rap smallint NOT NULL,
    quay character varying(20) NOT NULL,
    ten_ca character varying(10) NOT NULL,
    gio_bat_dau_ca timestamp with time zone NOT NULL,
    gio_ket_thuc_ca timestamp with time zone NOT NULL,
    mo_ca_luc timestamp with time zone DEFAULT now() NOT NULL,
    tien_dau_ca integer DEFAULT 0 NOT NULL,
    trang_thai character varying(10) DEFAULT 'DANG_MO'::character varying NOT NULL,
    so_ve_he_thong integer,
    so_combo_he_thong integer,
    tong_thu_he_thong integer,
    tien_mat_he_thong integer,
    khong_tien_mat_he_thong integer,
    tong_hop_phuong_thuc jsonb,
    bang_ke_tien_mat jsonb,
    tien_mat_kiem_dem integer,
    chenh_lech integer,
    ghi_chu_chenh_lech text,
    chot_ca_luc timestamp with time zone,
    CONSTRAINT ca_lam_check CHECK ((gio_ket_thuc_ca > gio_bat_dau_ca)),
    CONSTRAINT ca_lam_check1 CHECK ((((trang_thai)::text = 'DANG_MO'::text) OR ((chot_ca_luc IS NOT NULL) AND (tien_mat_kiem_dem IS NOT NULL) AND (chenh_lech IS NOT NULL)))),
    CONSTRAINT ca_lam_check2 CHECK (((chenh_lech IS NULL) OR (chenh_lech = 0) OR (COALESCE(TRIM(BOTH FROM ghi_chu_chenh_lech), ''::text) <> ''::text))),
    CONSTRAINT ca_lam_ten_ca_check CHECK ((ten_ca IN ('SANG', 'CHIEU', 'TOI'))),
    CONSTRAINT ca_lam_tien_dau_ca_check CHECK ((tien_dau_ca >= 0)),
    CONSTRAINT ca_lam_tien_mat_kiem_dem_check CHECK (((tien_mat_kiem_dem IS NULL) OR (tien_mat_kiem_dem >= 0))),
    CONSTRAINT ca_lam_trang_thai_check CHECK ((trang_thai IN ('DANG_MO', 'DA_CHOT')))
);


--
-- Name: fn_chot_ca(bigint, jsonb, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_chot_ca(p_ma_ca bigint, p_bang_ke jsonb, p_ghi_chu text DEFAULT NULL::text) RETURNS public.ca_lam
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

    SELECT count(*) INTO v_so_ve FROM ve_dien_tu v JOIN don_dat_ve d USING (ma_don) WHERE d.ma_ca = p_ma_ca;
    SELECT coalesce(sum(ct.so_luong),0) INTO v_so_combo FROM chi_tiet_combo ct JOIN don_dat_ve d USING (ma_don)
     WHERE d.ma_ca = p_ma_ca AND d.trang_thai IN ('DA_THANH_TOAN','DA_HOAN_TIEN');
    v_tien_mat := c.tien_dau_ca + coalesce((v_tong->'TIEN_MAT'->>'so_tien')::int, 0);
    SELECT coalesce(sum((value->>'so_tien')::int),0) INTO v_tong_thu FROM jsonb_each(v_tong);
    v_khac := v_tong_thu - coalesce((v_tong->'TIEN_MAT'->>'so_tien')::int, 0);

    IF v_kiem_dem <> v_tien_mat AND coalesce(trim(p_ghi_chu),'') = '' THEN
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


--
-- Name: fn_co_quyen(bigint, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_co_quyen(p_ma_nguoi_dung bigint, p_quyen text) RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
    SELECT EXISTS (
        SELECT 1 FROM nguoi_dung n JOIN vai_tro v USING (ma_vai_tro)
        WHERE n.ma_nguoi_dung = p_ma_nguoi_dung AND n.trang_thai = 'HOAT_DONG'
          AND v.quyen ? p_quyen)
$$;


--
-- Name: yeu_cau_huy_ve; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.yeu_cau_huy_ve (
    ma_yeu_cau bigint NOT NULL,
    so_yeu_cau character varying(20) NOT NULL,
    ma_don bigint NOT NULL,
    loai_yeu_cau character varying(10) NOT NULL,
    ma_suat_moi bigint,
    ly_do character varying(255) NOT NULL,
    tien_hoan integer DEFAULT 0 NOT NULL,
    trang_thai character varying(12) DEFAULT 'CHO_DUYET'::character varying NOT NULL,
    ma_giao_dich_hoan bigint,
    ma_nguoi_duyet bigint,
    ghi_chu_duyet text,
    ngay_gui timestamp with time zone DEFAULT now() NOT NULL,
    ngay_duyet timestamp with time zone,
    CONSTRAINT yeu_cau_huy_ve_check CHECK ((((loai_yeu_cau)::text <> 'DOI_SUAT'::text) OR (ma_suat_moi IS NOT NULL))),
    CONSTRAINT yeu_cau_huy_ve_check1 CHECK ((((trang_thai)::text = 'CHO_DUYET'::text) OR ((ma_nguoi_duyet IS NOT NULL) AND (ngay_duyet IS NOT NULL)))),
    CONSTRAINT yeu_cau_huy_ve_check2 CHECK ((((trang_thai)::text <> 'DA_HOAN_TIEN'::text) OR (ma_giao_dich_hoan IS NOT NULL))),
    CONSTRAINT yeu_cau_huy_ve_loai_yeu_cau_check CHECK ((loai_yeu_cau IN ('HUY_VE', 'DOI_SUAT'))),
    CONSTRAINT yeu_cau_huy_ve_tien_hoan_check CHECK ((tien_hoan >= 0)),
    CONSTRAINT yeu_cau_huy_ve_trang_thai_check CHECK ((trang_thai IN ('CHO_DUYET', 'DA_DUYET', 'TU_CHOI', 'DA_HOAN_TIEN')))
);


--
-- Name: fn_duyet_yeu_cau_huy(bigint, bigint, boolean, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_duyet_yeu_cau_huy(p_ma_yeu_cau bigint, p_ma_quan_ly bigint, p_dong_y boolean, p_ghi_chu text DEFAULT NULL::text) RETURNS public.yeu_cau_huy_ve
    LANGUAGE plpgsql
    AS $$
DECLARE
    yc yeu_cau_huy_ve%ROWTYPE;
    d  don_dat_ve%ROWTYPE;
    v_rap smallint;

BEGIN
    SELECT * INTO yc FROM yeu_cau_huy_ve WHERE ma_yeu_cau = p_ma_yeu_cau FOR UPDATE;
    IF NOT FOUND OR yc.trang_thai <> 'CHO_DUYET' THEN PERFORM fn_loi('YC_DA_XU_LY', 'Yêu cầu không tồn tại hoặc đã xử lý'); END IF;
    SELECT * INTO d FROM don_dat_ve WHERE ma_don = yc.ma_don FOR UPDATE;
    SELECT p.ma_rap INTO v_rap FROM suat_chieu s JOIN phong_chieu p USING (ma_phong) WHERE s.ma_suat = d.ma_suat;
    IF NOT fn_co_quyen(p_ma_quan_ly, 'hoan_ve:duyet') OR NOT fn_thuoc_rap(p_ma_quan_ly, v_rap) THEN
        PERFORM fn_loi('KHONG_CO_QUYEN', 'Chỉ quản lý của rạp này được duyệt');
    END IF;

    IF NOT p_dong_y THEN
        UPDATE yeu_cau_huy_ve SET trang_thai = 'TU_CHOI', ma_nguoi_duyet = p_ma_quan_ly, ngay_duyet = now(), ghi_chu_duyet = p_ghi_chu
         WHERE ma_yeu_cau = p_ma_yeu_cau RETURNING * INTO yc;
        RETURN yc;
    END IF;

    IF yc.loai_yeu_cau = 'DOI_SUAT' THEN
        UPDATE yeu_cau_huy_ve SET trang_thai = 'DA_DUYET', ma_nguoi_duyet = p_ma_quan_ly, ngay_duyet = now(), ghi_chu_duyet = p_ghi_chu
         WHERE ma_yeu_cau = p_ma_yeu_cau RETURNING * INTO yc;
        RETURN yc;
    END IF;

    PERFORM fn_cho_hoan(d.ma_don,'CUSTOMER_REQUEST',yc.tien_hoan,p_ma_quan_ly,yc.ly_do);
    UPDATE yeu_cau_huy_ve SET trang_thai='DA_DUYET',
                              ma_nguoi_duyet = p_ma_quan_ly, ngay_duyet = now(), ghi_chu_duyet = p_ghi_chu
     WHERE ma_yeu_cau = p_ma_yeu_cau RETURNING * INTO yc;
    RETURN yc;
END $$;


--
-- Name: fn_gia_ve(bigint, integer, bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_gia_ve(p_suat bigint, p_ghe integer, p_loai bigint) RETURNS numeric
    LANGUAGE sql STABLE
    AS $$
    SELECT coalesce((
        SELECT pr.price FROM price_rules pr
        WHERE pr.is_active AND (pr.cinema_id IS NULL OR pr.cinema_id=pc.ma_rap)
          AND (pr.seat_type_id IS NULL OR pr.seat_type_id=st.id)
          AND (pr.format_id IS NULL OR pr.format_id=s.ma_dinh_dang)
          AND (pr.ticket_type_id IS NULL OR pr.ticket_type_id=p_loai)
          AND local_time::date>=pr.valid_from AND (pr.valid_to IS NULL OR local_time::date<=pr.valid_to)
          AND (pr.days_of_week IS NULL OR extract(isodow FROM local_time)=ANY(pr.days_of_week))
          AND (pr.holiday_mode='ANY' OR (pr.holiday_mode='ONLY')=
              EXISTS(SELECT FROM holidays WHERE holiday_date=local_time::date))
          AND CASE WHEN pr.time_from>pr.time_to THEN local_time::time>=pr.time_from OR local_time::time<pr.time_to
              ELSE (pr.time_from IS NULL OR local_time::time>=pr.time_from)
               AND (pr.time_to IS NULL OR local_time::time<pr.time_to) END
        ORDER BY pr.priority DESC,pr.valid_from DESC,pr.id DESC LIMIT 1
    ), CASE g.loai_ghe WHEN 'VIP' THEN s.gia_vip WHEN 'SWEETBOX' THEN s.gia_sweetbox ELSE s.gia_thuong END)
    FROM suat_chieu s JOIN phong_chieu pc USING(ma_phong) JOIN ghe g USING(ma_phong)
    JOIN seat_types st ON st.legacy_code=g.loai_ghe
    CROSS JOIN LATERAL (SELECT s.gio_bat_dau AT TIME ZONE 'Asia/Ho_Chi_Minh' AS local_time) t
    WHERE s.ma_suat=p_suat AND g.ma_ghe=p_ghe
$$;


--
-- Name: fn_gui_yeu_cau_huy(bigint, bigint, text, text, bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_gui_yeu_cau_huy(p_ma_don bigint, p_ma_nguoi_dung bigint, p_loai text, p_ly_do text, p_ma_suat_moi bigint DEFAULT NULL::bigint) RETURNS public.yeu_cau_huy_ve
    LANGUAGE plpgsql
    AS $$
DECLARE
    d don_dat_ve%ROWTYPE;
    s suat_chieu%ROWTYPE;
    v_truoc int := coalesce((fn_cau_hinh('hoan_ve','truoc_gio_chieu_phut'))::int, 1440);
    v_ty_le int := coalesce((fn_cau_hinh('hoan_ve','ty_le_hoan_phan_tram'))::int, 100);
    yc yeu_cau_huy_ve%ROWTYPE;
BEGIN
    SELECT * INTO d FROM don_dat_ve WHERE ma_don = p_ma_don FOR UPDATE;
    IF NOT FOUND OR d.ma_nguoi_dung IS DISTINCT FROM p_ma_nguoi_dung THEN PERFORM fn_loi('KHONG_TIM_THAY_DON', 'Không tìm thấy đơn của bạn'); END IF;
    IF d.trang_thai <> 'DA_THANH_TOAN' THEN PERFORM fn_loi('KHONG_THE_HUY', 'Chỉ hủy/đổi được đơn đã thanh toán'); END IF;
    SELECT * INTO s FROM suat_chieu WHERE ma_suat = d.ma_suat;
    IF now() > s.gio_bat_dau - make_interval(mins => v_truoc) THEN
        PERFORM fn_loi('QUA_HAN_HUY', format('Chỉ hủy/đổi trước giờ chiếu tối thiểu %s phút', v_truoc));
    END IF;
    IF EXISTS (SELECT 1 FROM ve_dien_tu WHERE ma_don = p_ma_don AND trang_thai = 'DA_SOAT') THEN
        PERFORM fn_loi('VE_DA_SU_DUNG', 'Đơn có vé đã sử dụng');
    END IF;
    INSERT INTO yeu_cau_huy_ve (so_yeu_cau, ma_don, loai_yeu_cau, ma_suat_moi, ly_do, tien_hoan)
    VALUES ('RF-' || substr(d.ma_dat_cho, 4), p_ma_don, p_loai, p_ma_suat_moi, p_ly_do,
            CASE WHEN p_loai = 'HUY_VE' THEN d.tong_tien * v_ty_le / 100 ELSE 0 END)
    RETURNING * INTO yc;
    RETURN yc;
END $$;


--
-- Name: fn_huy_don_chua_thanh_toan(bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_huy_don_chua_thanh_toan(p_ma_don bigint) RETURNS void
    LANGUAGE plpgsql
    AS $$
BEGIN
    UPDATE don_dat_ve SET trang_thai = 'DA_HUY' WHERE ma_don = p_ma_don AND trang_thai = 'CHO_THANH_TOAN';
    IF NOT FOUND THEN PERFORM fn_loi('CHUYEN_TRANG_THAI_SAI', 'Chỉ hủy được đơn đang chờ thanh toán'); END IF;
    UPDATE ghe_theo_suat SET trang_thai = 'TRONG', ma_don_giu = NULL, han_giu_ghe = NULL
     WHERE ma_don_giu = p_ma_don AND trang_thai = 'DANG_GIU';
    UPDATE giao_dich_thanh_toan SET trang_thai = 'THAT_BAI', ly_do_loi = 'Khách hủy đơn'
     WHERE ma_don = p_ma_don AND trang_thai = 'CHO_XU_LY';
END $$;


--
-- Name: fn_huy_suat(bigint, bigint, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_huy_suat(p_suat bigint, p_actor bigint, p_reason text) RETURNS void
    LANGUAGE plpgsql
    AS $$
DECLARE d don_dat_ve;
BEGIN
    PERFORM 1 FROM suat_chieu s JOIN phong_chieu pc USING(ma_phong)
        WHERE s.ma_suat=p_suat AND s.gio_bat_dau>now() AND s.trang_thai<>'DA_HUY'
          AND fn_thuoc_rap(p_actor,pc.ma_rap) AND fn_co_quyen(p_actor,'lich_chieu:quan_ly') FOR UPDATE OF s;
    IF NOT FOUND THEN RAISE EXCEPTION 'KHONG_THE_HUY_SUAT'; END IF;
    FOR d IN SELECT * FROM don_dat_ve WHERE ma_suat=p_suat AND trang_thai IN ('DA_THANH_TOAN','CHO_THANH_TOAN')
        ORDER BY ma_don FOR UPDATE LOOP
        IF d.trang_thai='CHO_THANH_TOAN' THEN
            PERFORM fn_huy_don_chua_thanh_toan(d.ma_don);
        ELSIF NOT EXISTS(SELECT FROM refunds WHERE booking_id=d.ma_don AND reason_code<>'LATE_CALLBACK') THEN
            PERFORM fn_cho_hoan(d.ma_don,'SHOWTIME_CANCELLED',d.tong_tien,p_actor,p_reason);
        END IF;
        INSERT INTO notifications(user_id,type,title,body,channel,ref_type,ref_id)
            VALUES(d.ma_nguoi_dung,'SHOWTIME_CANCELLED','Suất chiếu đã hủy',p_reason,'INAPP','bookings',d.ma_don);
    END LOOP;
    UPDATE suat_chieu SET trang_thai='DA_HUY',cancel_reason=p_reason WHERE ma_suat=p_suat;
END $$;


--
-- Name: fn_loi(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_loi(p_ma text, p_thong_bao text) RETURNS void
    LANGUAGE plpgsql
    AS $$
BEGIN
    -- Mã lỗi nghiệp vụ dạng 'GHE_DA_CO_NGUOI_GIU: ...' để API tách mã trả về JSON
    RAISE EXCEPTION '%: %', p_ma, p_thong_bao USING ERRCODE = 'P0001';
END $$;


--
-- Name: fn_nha_ghe_het_han(); Type: FUNCTION; Schema: public; Owner: -
--

-- Kết thúc lượt giữ quá hạn và trả ghế về sơ đồ.
CREATE FUNCTION public.fn_nha_ghe_het_han() RETURNS integer
    LANGUAGE plpgsql
    AS $$
DECLARE v_so_don int;
BEGIN
    WITH het AS (
        UPDATE don_dat_ve SET trang_thai = 'HET_HAN'
         WHERE trang_thai = 'CHO_THANH_TOAN' AND han_thanh_toan < now()
        RETURNING ma_don
    ), gd AS (
        UPDATE giao_dich_thanh_toan SET trang_thai = 'HET_HAN'
         WHERE ma_don IN (SELECT ma_don FROM het) AND trang_thai = 'CHO_XU_LY'
    )
    SELECT count(*) INTO v_so_don FROM het;

    UPDATE ghe_theo_suat SET trang_thai = 'TRONG', ma_don_giu = NULL, han_giu_ghe = NULL
     WHERE trang_thai = 'DANG_GIU' AND han_giu_ghe < now();
    RETURN v_so_don;
END $$;


--
-- Name: fn_soat_ve(text, bigint, bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_soat_ve(p_ma text, p_ma_nhan_vien bigint, p_ma_suat bigint DEFAULT NULL::bigint) RETURNS jsonb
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
        OR (p_ma ~* '^[0-9a-f-]{36}$' AND ma_qr = p_ma::uuid)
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


--
-- Name: don_dat_ve; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.don_dat_ve (
    ma_don bigint NOT NULL,
    so_don character varying(20) NOT NULL,
    ma_dat_cho character varying(20) NOT NULL,
    kenh_ban character varying(10) NOT NULL,
    nen_tang character varying(10),
    ma_nguoi_dung bigint,
    ma_suat bigint NOT NULL,
    ma_km integer,
    ma_ca bigint,
    ma_nhan_vien bigint,
    doi_tuong_khach character varying(12) DEFAULT 'THANH_VIEN'::character varying NOT NULL,
    so_dien_thoai_lien_he character varying(15),
    email_nhan_ve character varying(150),
    tien_ve integer DEFAULT 0 NOT NULL,
    tien_combo integer DEFAULT 0 NOT NULL,
    so_tien_giam integer DEFAULT 0 NOT NULL,
    tong_tien integer DEFAULT 0 NOT NULL,
    han_thanh_toan timestamp with time zone NOT NULL,
    trang_thai character varying(15) DEFAULT 'CHO_THANH_TOAN'::character varying NOT NULL,
    diem_cong integer DEFAULT 0 NOT NULL,
    ngay_dat timestamp with time zone DEFAULT now() NOT NULL,
    ngay_thanh_toan timestamp with time zone,
    session_id character varying(64),
    age_confirmed_at timestamp with time zone,
    invoice_requested boolean DEFAULT false NOT NULL,
    invoice_info jsonb,
    cancelled_at timestamp with time zone,
    cancel_reason text,
    voucher_id bigint,
    voucher_amount numeric(12,0) DEFAULT 0 NOT NULL,
    points_used integer DEFAULT 0 NOT NULL,
    points_discount numeric(12,0) DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT don_dat_ve_check CHECK ((((tong_tien)::numeric = (((((tien_ve + tien_combo) - so_tien_giam))::numeric - voucher_amount) - points_discount)) AND (tong_tien >= 0))),
    CONSTRAINT don_dat_ve_check1 CHECK ((((kenh_ban)::text = 'ONLINE'::text) OR ((ma_ca IS NOT NULL) AND (ma_nhan_vien IS NOT NULL)))),
    CONSTRAINT don_dat_ve_check2 CHECK ((((kenh_ban)::text = 'TAI_QUAY'::text) OR (ma_nguoi_dung IS NOT NULL) OR ((NULLIF(TRIM(BOTH FROM session_id), ''::text) IS NOT NULL) AND (NULLIF(TRIM(BOTH FROM so_dien_thoai_lien_he), ''::text) IS NOT NULL)))),
    CONSTRAINT don_dat_ve_check3 CHECK (((trang_thai NOT IN ('DA_THANH_TOAN', 'DA_HOAN_TIEN')) OR (ngay_thanh_toan IS NOT NULL))),
    CONSTRAINT don_dat_ve_doi_tuong_khach_check CHECK ((doi_tuong_khach IN ('KHACH_LE', 'HSSV', 'THANH_VIEN'))),
    CONSTRAINT don_dat_ve_kenh_ban_check CHECK ((kenh_ban IN ('ONLINE', 'TAI_QUAY'))),
    CONSTRAINT don_dat_ve_nen_tang_check CHECK ((nen_tang IN ('WEB', 'MOBILE', 'POS'))),
    CONSTRAINT don_dat_ve_points_discount_check CHECK ((points_discount >= (0)::numeric)),
    CONSTRAINT don_dat_ve_points_used_check CHECK ((points_used >= 0)),
    CONSTRAINT don_dat_ve_so_tien_giam_check CHECK ((so_tien_giam >= 0)),
    CONSTRAINT don_dat_ve_tien_combo_check CHECK ((tien_combo >= 0)),
    CONSTRAINT don_dat_ve_tien_ve_check CHECK ((tien_ve >= 0)),
    CONSTRAINT don_dat_ve_trang_thai_check CHECK ((trang_thai IN ('CHO_THANH_TOAN', 'DA_THANH_TOAN', 'HET_HAN', 'DA_HUY', 'DA_HOAN_TIEN'))),
    CONSTRAINT don_dat_ve_voucher_amount_check CHECK ((voucher_amount >= (0)::numeric))
);


--
-- Name: fn_tao_don(text, bigint, integer[], bigint, jsonb, text, bigint, text, text, text[], text, text, text, text, integer); Type: FUNCTION; Schema: public; Owner: -
--

-- Khóa ghế theo thứ tự cố định và chốt giá tại lúc đặt.
CREATE FUNCTION public.fn_tao_don(p_kenh_ban text, p_ma_suat bigint, p_ds_ma_ghe integer[], p_ma_nguoi_dung bigint DEFAULT NULL::bigint, p_combo jsonb DEFAULT '[]'::jsonb, p_ma_code text DEFAULT NULL::text, p_ma_ca bigint DEFAULT NULL::bigint, p_doi_tuong_khach text DEFAULT NULL::text, p_nen_tang text DEFAULT NULL::text, p_loai_ve text[] DEFAULT NULL::text[], p_session_id text DEFAULT NULL::text, p_guest_phone text DEFAULT NULL::text, p_guest_email text DEFAULT NULL::text, p_voucher text DEFAULT NULL::text, p_points integer DEFAULT 0) RETURNS public.don_dat_ve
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
    IF v_khoa<>cardinality(p_ds_ma_ghe) THEN RAISE EXCEPTION 'LOAI_VE_KHONG_HOP_LE'; END IF;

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


--
-- Name: fn_thuoc_rap(bigint, smallint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_thuoc_rap(p_ma_nguoi_dung bigint, p_ma_rap smallint) RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
    SELECT EXISTS (SELECT 1 FROM phan_cong_nv WHERE ma_nguoi_dung = p_ma_nguoi_dung AND ma_rap = p_ma_rap)
$$;


--
-- Name: fn_tinh_giam_gia(text, bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_tinh_giam_gia(p_ma_code text, p_ma_don bigint) RETURNS TABLE(ma_km integer, so_tien_giam integer)
    LANGUAGE plpgsql
    AS $$
DECLARE
    k  khuyen_mai%ROWTYPE;
    d  don_dat_ve%ROWTYPE;
    s  suat_chieu%ROWTYPE;
    v_rap smallint;
    v_so_ve_hop_le int;
    v_tien_ve_hop_le int;
    v_giam int := 0;
BEGIN
    SELECT * INTO k FROM khuyen_mai WHERE upper(khuyen_mai.ma_code) = upper(trim(p_ma_code));
    IF NOT FOUND THEN PERFORM fn_loi('KM_KHONG_TON_TAI', 'Mã khuyến mãi không tồn tại'); END IF;
    SELECT * INTO d FROM don_dat_ve WHERE don_dat_ve.ma_don = p_ma_don;
    SELECT * INTO s FROM suat_chieu WHERE suat_chieu.ma_suat = d.ma_suat;
    SELECT p.ma_rap INTO v_rap FROM phong_chieu p WHERE p.ma_phong = s.ma_phong;

    IF k.trang_thai <> 'DANG_CHAY' THEN PERFORM fn_loi('KM_TAM_DUNG', 'Mã đang tạm dừng hoặc đã kết thúc'); END IF;
    IF now() NOT BETWEEN k.ngay_bat_dau AND k.han_su_dung THEN PERFORM fn_loi('KM_HET_HAN', 'Mã đã hết hạn sử dụng'); END IF;
    IF k.so_luot_da_dung >= k.gioi_han_luot THEN PERFORM fn_loi('KM_HET_LUOT', 'Mã đã hết lượt sử dụng'); END IF;
    IF k.ma_rap_ap_dung IS NOT NULL AND k.ma_rap_ap_dung <> v_rap THEN PERFORM fn_loi('KM_SAI_RAP', 'Mã không áp dụng tại rạp này'); END IF;
    IF k.ma_dinh_dang_ap_dung IS NOT NULL AND k.ma_dinh_dang_ap_dung <> s.ma_dinh_dang THEN
        PERFORM fn_loi('KM_SAI_DINH_DANG', 'Mã không áp dụng cho định dạng chiếu này'); END IF;
    IF k.yeu_cau_combo AND d.tien_combo = 0 THEN PERFORM fn_loi('KM_CAN_COMBO', 'Mã chỉ áp dụng khi mua kèm combo'); END IF;
    IF k.dieu_kien_them ? 'thu_trong_tuan'
       AND NOT (k.dieu_kien_them->'thu_trong_tuan') @> to_jsonb(extract(isodow FROM s.gio_bat_dau)::int) THEN
        PERFORM fn_loi('KM_SAI_NGAY', 'Mã không áp dụng cho ngày chiếu này'); END IF;
    IF k.dieu_kien_them ? 'kenh_ban' AND NOT (k.dieu_kien_them->'kenh_ban') ? d.kenh_ban THEN
        PERFORM fn_loi('KM_SAI_KENH', 'Mã không áp dụng cho kênh bán này'); END IF;

    SELECT count(*), coalesce(sum(gs.gia_ban),0) INTO v_so_ve_hop_le, v_tien_ve_hop_le
      FROM ghe_theo_suat gs JOIN ghe g USING (ma_ghe)
     WHERE gs.ma_don_giu = p_ma_don AND (k.loai_ghe_ap_dung IS NULL OR g.loai_ghe = k.loai_ghe_ap_dung);
    IF v_so_ve_hop_le < k.so_ve_toi_thieu THEN
        PERFORM fn_loi('KM_CHUA_DU_DIEU_KIEN', format('Cần tối thiểu %s vé hợp lệ (loại ghế %s)', k.so_ve_toi_thieu, coalesce(k.loai_ghe_ap_dung,'bất kỳ')));
    END IF;

    IF k.ap_dung_tren = 'VE' THEN
        SELECT coalesce(sum(CASE k.loai_giam
                    WHEN 'PHAN_TRAM' THEN least(gs.gia_ban * k.gia_tri_giam / 100, coalesce(k.giam_toi_da, gs.gia_ban))
                    WHEN 'SO_TIEN'   THEN least(k.gia_tri_giam, gs.gia_ban)
                    WHEN 'DONG_GIA'  THEN greatest(gs.gia_ban - k.gia_tri_giam, 0) END), 0)
          INTO v_giam
          FROM ghe_theo_suat gs JOIN ghe g USING (ma_ghe)
         WHERE gs.ma_don_giu = p_ma_don AND (k.loai_ghe_ap_dung IS NULL OR g.loai_ghe = k.loai_ghe_ap_dung);
    ELSE
        v_giam := CASE k.loai_giam
                    WHEN 'PHAN_TRAM' THEN least((d.tien_ve + d.tien_combo) * k.gia_tri_giam / 100, coalesce(k.giam_toi_da, d.tien_ve + d.tien_combo))
                    WHEN 'SO_TIEN'   THEN k.gia_tri_giam
                    ELSE 0 END;
    END IF;
    ma_km := k.ma_km;
    so_tien_giam := least(v_giam, d.tien_ve + d.tien_combo);
    RETURN NEXT;
END $$;


--
-- Name: fn_tra_uu_dai(bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_tra_uu_dai(p_don bigint) RETURNS void
    LANGUAGE plpgsql
    AS $$
DECLARE d don_dat_ve;
BEGIN
    SELECT * INTO STRICT d FROM don_dat_ve WHERE ma_don=p_don FOR UPDATE;
    IF d.points_used<>d.diem_cong THEN
        INSERT INTO lich_su_diem(ma_nguoi_dung,ma_don,so_diem_thay_doi,ly_do)
        VALUES(d.ma_nguoi_dung,d.ma_don,d.points_used-d.diem_cong,'HOAN_VE');
    END IF;
    DELETE FROM promotion_usages WHERE booking_id=d.ma_don;
    IF FOUND THEN UPDATE khuyen_mai SET so_luot_da_dung=greatest(0,so_luot_da_dung-1) WHERE ma_km=d.ma_km; END IF;
    UPDATE vouchers SET balance=balance+d.voucher_amount,status='ACTIVE'
        WHERE id=d.voucher_id AND expires_at>now() AND status IN ('USED_UP','ACTIVE');
END $$;


--
-- Name: fn_xac_nhan_thanh_toan(bigint, text, text, text, jsonb, text, text, integer); Type: FUNCTION; Schema: public; Owner: -
--

-- Ghi kết quả thanh toán. Khoản thu muộn được xếp hàng hoàn.
CREATE FUNCTION public.fn_xac_nhan_thanh_toan(p_ma_don bigint, p_ma_tham_chieu text, p_phuong_thuc text, p_ket_qua text, p_du_lieu_cong jsonb DEFAULT '{}'::jsonb, p_ma_loi text DEFAULT NULL::text, p_ly_do_loi text DEFAULT NULL::text, p_tien_khach_dua integer DEFAULT NULL::integer) RETURNS jsonb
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

    INSERT INTO ve_dien_tu (so_ve, ma_don, ma_suat, ma_ghe, loai_ghe, gia_ve, ticket_type_id, requires_verification)
    SELECT d.ma_dat_cho || '-' || lpad(row_number() OVER (ORDER BY g.hang_ghe, g.so_ghe)::text, 2, '0'),
           d.ma_don, gs.ma_suat, gs.ma_ghe, g.loai_ghe, gs.gia_ban, gs.ticket_type_id, gs.requires_verification
      FROM ghe_theo_suat gs JOIN ghe g USING (ma_ghe)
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


--
-- Name: reject_history_edit(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.reject_history_edit() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION 'LICH_SU_BAT_BIEN: %', TG_TABLE_NAME;
END $$;


--
-- Name: touch_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.touch_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    NEW.updated_at := clock_timestamp();
    RETURN NEW;
END $$;


--
-- Name: trg_ca_lam(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.trg_ca_lam() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.trang_thai = 'DA_CHOT' THEN PERFORM fn_loi('CA_DA_CHOT', 'Ca đã chốt, không được xóa'); END IF;
        RETURN OLD;
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.trang_thai = 'DA_CHOT' THEN
        PERFORM fn_loi('CA_DA_CHOT', 'Ca đã chốt, không được sửa');
    END IF;
    IF TG_OP = 'INSERT' THEN
        IF NOT EXISTS (SELECT 1 FROM nguoi_dung WHERE ma_nguoi_dung = NEW.ma_nhan_vien
                         AND ma_vai_tro = 'NHAN_VIEN_BAN_VE' AND trang_thai = 'HOAT_DONG') THEN
            PERFORM fn_loi('KHONG_CO_QUYEN', 'Chỉ nhân viên bán vé mới được mở ca');
        END IF;
        IF NOT fn_thuoc_rap(NEW.ma_nhan_vien, NEW.ma_rap) THEN
            PERFORM fn_loi('SAI_RAP', 'Nhân viên không được phân công tại rạp này');
        END IF;
    END IF;
    RETURN NEW;
END $$;


--
-- Name: trg_don_dat_ve(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.trg_don_dat_ve() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    v_ca ca_lam%ROWTYPE;
    v_rap_suat smallint;
BEGIN
    IF TG_OP = 'INSERT' AND NEW.kenh_ban = 'TAI_QUAY' THEN
        SELECT * INTO v_ca FROM ca_lam WHERE ma_ca = NEW.ma_ca;
        SELECT p.ma_rap INTO v_rap_suat FROM suat_chieu s JOIN phong_chieu p USING (ma_phong) WHERE s.ma_suat = NEW.ma_suat;
        IF v_ca.trang_thai IS DISTINCT FROM 'DANG_MO' THEN PERFORM fn_loi('CA_DA_CHOT', 'Ca không mở, không bán được vé'); END IF;
        IF v_ca.ma_nhan_vien <> NEW.ma_nhan_vien THEN PERFORM fn_loi('SAI_CA', 'Đơn phải thuộc ca của chính nhân viên bán'); END IF;
        IF v_ca.ma_rap <> v_rap_suat THEN PERFORM fn_loi('SAI_RAP', 'Suất chiếu không thuộc rạp của ca'); END IF;
    END IF;

    IF TG_OP='UPDATE' AND NEW.trang_thai='DA_HOAN_TIEN' AND OLD.trang_thai<>'DA_HOAN_TIEN'
       AND NOT EXISTS(SELECT FROM refunds WHERE booking_id=OLD.ma_don AND status='DONE' AND reason_code<>'LATE_CALLBACK') THEN
        RAISE EXCEPTION 'CHUA_XAC_NHAN_HOAN';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.trang_thai <> OLD.trang_thai THEN
        IF NEW.trang_thai='DA_HUY' THEN NEW.cancelled_at:=now(); END IF;
        IF NOT (   (OLD.trang_thai = 'CHO_THANH_TOAN' AND NEW.trang_thai IN ('DA_THANH_TOAN','HET_HAN','DA_HUY'))
                OR (OLD.trang_thai = 'DA_THANH_TOAN'  AND (NEW.trang_thai='DA_HOAN_TIEN'
                    OR (NEW.trang_thai='DA_HUY' AND OLD.tong_tien=0)))) THEN
            PERFORM fn_loi('CHUYEN_TRANG_THAI_SAI', format('Không chuyển đơn từ %s sang %s', OLD.trang_thai, NEW.trang_thai));
        END IF;
        IF NEW.trang_thai = 'DA_THANH_TOAN' AND now() > OLD.han_thanh_toan THEN
            PERFORM fn_loi('HET_GIO_GIU_GHE', 'Đơn đã quá hạn giữ ghế');
        END IF;
    END IF;

    IF TG_OP = 'UPDATE' AND OLD.trang_thai <> 'CHO_THANH_TOAN'
       AND (NEW.tien_ve, NEW.tien_combo, NEW.so_tien_giam, NEW.ma_km, NEW.ma_suat)
           IS DISTINCT FROM (OLD.tien_ve, OLD.tien_combo, OLD.so_tien_giam, OLD.ma_km, OLD.ma_suat) THEN
        PERFORM fn_loi('DON_DA_KHOA', 'Đơn đã thanh toán/đóng, không sửa tiền hoặc suất');
    END IF;
    RETURN NEW;
END $$;


--
-- Name: trg_ghe_cap_nhat(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.trg_ghe_cap_nhat() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF NEW.dang_hoat_dong IS DISTINCT FROM OLD.dang_hoat_dong OR NEW.loai_ghe IS DISTINCT FROM OLD.loai_ghe THEN
        UPDATE ghe_theo_suat gs
           SET trang_thai = CASE WHEN NEW.dang_hoat_dong THEN 'TRONG' ELSE 'BAO_TRI' END,
               gia_ban = CASE NEW.loai_ghe WHEN 'VIP' THEN s.gia_vip WHEN 'SWEETBOX' THEN s.gia_sweetbox ELSE s.gia_thuong END
          FROM suat_chieu s
         WHERE gs.ma_suat = s.ma_suat AND gs.ma_ghe = NEW.ma_ghe
           AND s.gio_bat_dau > now() AND s.trang_thai <> 'DA_HUY'
           AND gs.trang_thai IN ('TRONG','BAO_TRI');     -- ghế đang giữ/đã bán không bị ảnh hưởng
    END IF;
    RETURN NULL;
END $$;


--
-- Name: trg_giao_dich(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.trg_giao_dich() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE v_tong int; v_da_tra int;
BEGIN
    IF NEW.trang_thai = 'THANH_CONG' THEN
        SELECT tong_tien INTO v_tong FROM don_dat_ve WHERE ma_don = NEW.ma_don;
        IF NEW.loai_giao_dich = 'THANH_TOAN' AND NEW.so_tien <> v_tong THEN
            PERFORM fn_loi('SAI_SO_TIEN', format('Số tiền %s khác tổng đơn %s', NEW.so_tien, v_tong));
        END IF;
        IF NEW.loai_giao_dich = 'HOAN_TIEN' THEN
            SELECT so_tien INTO v_da_tra FROM giao_dich_thanh_toan
             WHERE ma_don = NEW.ma_don AND loai_giao_dich = 'THANH_TOAN' AND trang_thai = 'THANH_CONG';
            IF v_da_tra IS NULL OR NEW.so_tien > v_da_tra THEN
                PERFORM fn_loi('SAI_SO_TIEN', 'Tiền hoàn vượt số tiền đã thanh toán');
            END IF;
        END IF;
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.trang_thai = 'THANH_CONG' AND NEW.trang_thai <> 'THANH_CONG' THEN
        PERFORM fn_loi('GIAO_DICH_DA_CHOT', 'Giao dịch thành công không được đổi trạng thái');
    END IF;
    RETURN NEW;
END $$;


--
-- Name: trg_khieu_nai(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.trg_khieu_nai() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    NEW.ngay_cap_nhat := now();
    IF NEW.trang_thai IN ('DA_GIAI_QUYET','TU_CHOI') AND NEW.ngay_xu_ly IS NULL THEN NEW.ngay_xu_ly := now(); END IF;
    RETURN NEW;
END $$;


--
-- Name: trg_lich_su_diem(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.trg_lich_su_diem() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE v_hang jsonb := fn_cau_hinh('hang_thanh_vien');
BEGIN
    UPDATE nguoi_dung n
       SET diem_tich_luy = greatest(0, n.diem_tich_luy + NEW.so_diem_thay_doi),
           hang_thanh_vien = CASE
               WHEN n.diem_tich_luy + NEW.so_diem_thay_doi >= (v_hang->>'VVIP')::int THEN 'VVIP'
               WHEN n.diem_tich_luy + NEW.so_diem_thay_doi >= (v_hang->>'VIP')::int  THEN 'VIP'
               ELSE 'MEMBER' END
     WHERE n.ma_nguoi_dung = NEW.ma_nguoi_dung AND n.ma_vai_tro = 'KHACH_HANG';
    RETURN NULL;
END $$;


--
-- Name: trg_suat_chieu_sinh_ghe(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.trg_suat_chieu_sinh_ghe() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO ghe_theo_suat (ma_suat, ma_ghe, trang_thai, gia_ban)
        SELECT NEW.ma_suat, g.ma_ghe,
               CASE WHEN g.dang_hoat_dong THEN 'TRONG' ELSE 'BAO_TRI' END,
               CASE g.loai_ghe WHEN 'VIP' THEN NEW.gia_vip WHEN 'SWEETBOX' THEN NEW.gia_sweetbox ELSE NEW.gia_thuong END
        FROM ghe g WHERE g.ma_phong = NEW.ma_phong;
    ELSIF (NEW.gia_thuong, NEW.gia_vip, NEW.gia_sweetbox) IS DISTINCT FROM (OLD.gia_thuong, OLD.gia_vip, OLD.gia_sweetbox) THEN
        UPDATE ghe_theo_suat gs
           SET gia_ban = CASE g.loai_ghe WHEN 'VIP' THEN NEW.gia_vip WHEN 'SWEETBOX' THEN NEW.gia_sweetbox ELSE NEW.gia_thuong END
          FROM ghe g
         WHERE gs.ma_ghe = g.ma_ghe AND gs.ma_suat = NEW.ma_suat AND gs.trang_thai IN ('TRONG','BAO_TRI');
    END IF;
    RETURN NULL;
END $$;


--
-- Name: trg_suat_chieu_truoc_ghi(); Type: FUNCTION; Schema: public; Owner: -
--

-- Tính giờ kết thúc và bảo vệ lịch đã phát sinh đơn.
CREATE FUNCTION public.trg_suat_chieu_truoc_ghi() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    v_thoi_luong int;
    v_don_phong  int := coalesce((fn_cau_hinh('lich_chieu','don_phong_phut'))::int, 15);
    v_da_ban     boolean;
BEGIN
    SELECT coalesce(cleaning_minutes,v_don_phong) INTO v_don_phong FROM phong_chieu WHERE ma_phong=NEW.ma_phong;
    IF NEW.trang_thai='DA_HUY' THEN
        IF nullif(trim(NEW.cancel_reason),'') IS NULL THEN RAISE EXCEPTION 'CAN_LY_DO_HUY'; END IF;
        NEW.cancelled_at := coalesce(NEW.cancelled_at,now());
    END IF;
    IF TG_OP = 'UPDATE' THEN
        SELECT EXISTS (SELECT 1 FROM don_dat_ve d WHERE d.ma_suat = OLD.ma_suat
                         AND d.trang_thai IN ('DA_THANH_TOAN','CHO_THANH_TOAN'))
          INTO v_da_ban;
        IF v_da_ban AND (NEW.ma_phong <> OLD.ma_phong OR NEW.gio_bat_dau <> OLD.gio_bat_dau
                         OR NEW.ma_phim <> OLD.ma_phim OR NEW.ma_dinh_dang <> OLD.ma_dinh_dang
                         OR (NEW.trang_thai = 'DA_HUY' AND OLD.trang_thai <> 'DA_HUY' AND EXISTS (
                            SELECT FROM don_dat_ve d WHERE d.ma_suat=OLD.ma_suat AND
                            (d.trang_thai='CHO_THANH_TOAN' OR (d.trang_thai='DA_THANH_TOAN' AND NOT EXISTS (
                                SELECT FROM refunds r WHERE r.booking_id=d.ma_don AND r.reason_code<>'LATE_CALLBACK'
                            )))
                         ))) THEN
            PERFORM fn_loi('SUAT_DA_CO_VE', 'Suất chiếu đã có vé/đơn, không được đổi phòng, giờ, phim hoặc hủy');
        END IF;
    END IF;

    SELECT thoi_luong INTO v_thoi_luong FROM phim WHERE ma_phim = NEW.ma_phim;
    IF NOT EXISTS (SELECT 1 FROM phim_dinh_dang WHERE ma_phim = NEW.ma_phim AND ma_dinh_dang = NEW.ma_dinh_dang) THEN
        PERFORM fn_loi('DINH_DANG_KHONG_HOP_LE', 'Phim không có định dạng chiếu này');
    END IF;
    NEW.gio_ket_thuc := NEW.gio_bat_dau + make_interval(mins => v_thoi_luong);
    NEW.gio_don_xong := NEW.gio_ket_thuc + make_interval(mins => v_don_phong);
    RETURN NEW;
END $$;


--
-- Name: trg_suat_chieu_truoc_xoa(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.trg_suat_chieu_truoc_xoa() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM don_dat_ve WHERE ma_suat = OLD.ma_suat) THEN
        PERFORM fn_loi('SUAT_DA_CO_VE', 'Suất chiếu đã phát sinh đơn/vé, không được xóa (hãy chuyển sang DA_HUY nếu chưa bán)');
    END IF;
    RETURN OLD;
END $$;


--
-- Name: trg_ve_dien_tu(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.trg_ve_dien_tu() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF NEW.trang_thai <> OLD.trang_thai AND OLD.trang_thai IN ('DA_SOAT','DA_HUY') THEN
        PERFORM fn_loi('VE_DA_DONG', format('Vé đang ở trạng thái %s, không thay đổi được', OLD.trang_thai));
    END IF;
    IF NEW.ma_qr <> OLD.ma_qr OR NEW.ma_ghe <> OLD.ma_ghe OR NEW.ma_suat <> OLD.ma_suat OR NEW.gia_ve <> OLD.gia_ve THEN
        PERFORM fn_loi('VE_DA_DONG', 'Không sửa mã QR, ghế, suất hoặc giá của vé đã phát hành');
    END IF;
    RETURN NEW;
END $$;


--
-- Name: audit_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_logs (
    id bigint NOT NULL,
    actor_id bigint,
    action text NOT NULL,
    entity_type text NOT NULL,
    entity_id bigint,
    old_value jsonb,
    new_value jsonb,
    ip_address inet,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: audit_logs_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.audit_logs ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.audit_logs_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: ghe; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ghe (
    ma_ghe integer NOT NULL,
    ma_phong integer NOT NULL,
    hang_ghe character varying(2) NOT NULL,
    so_ghe smallint NOT NULL,
    loai_ghe character varying(10) NOT NULL,
    dang_hoat_dong boolean DEFAULT true NOT NULL,
    ten_ghe character varying(5) GENERATED ALWAYS AS (((hang_ghe)::text || lpad((so_ghe)::text, 2, '0'::text))) STORED,
    pair_seat_id integer,
    pos_x integer,
    pos_y integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ghe_check CHECK ((pair_seat_id <> ma_ghe)),
    CONSTRAINT ghe_so_ghe_check CHECK ((so_ghe > 0))
);


--
-- Name: phong_chieu; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.phong_chieu (
    ma_phong integer NOT NULL,
    ma_rap smallint NOT NULL,
    ten_phong character varying(30) NOT NULL,
    loai_phong character varying(20) NOT NULL,
    suc_chua smallint NOT NULL,
    so_do jsonb DEFAULT '{}'::jsonb NOT NULL,
    dang_hoat_dong boolean DEFAULT true NOT NULL,
    cleaning_minutes integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT phong_chieu_cleaning_minutes_check CHECK ((cleaning_minutes >= 0)),
    CONSTRAINT phong_chieu_loai_phong_check CHECK ((loai_phong IN ('IMAX', '2D', '3D', '4DX', 'GOLD_CLASS'))),
    CONSTRAINT phong_chieu_suc_chua_check CHECK ((suc_chua > 0))
);


--
-- Name: auditoriums; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.auditoriums AS
 SELECT ma_phong AS id,
    ma_rap AS cinema_id,
    ten_phong AS name,
    ( SELECT count(*) AS count
           FROM public.ghe g
          WHERE ((g.ma_phong = p.ma_phong) AND g.dang_hoat_dong)) AS total_seats,
    COALESCE(cleaning_minutes, (public.fn_cau_hinh('lich_chieu'::text, 'don_phong_phut'::text))::integer, 15) AS cleaning_minutes,
        CASE
            WHEN dang_hoat_dong THEN 'ACTIVE'::text
            ELSE 'MAINTENANCE'::text
        END AS status,
    created_at,
    updated_at
   FROM public.phong_chieu p;


--
-- Name: banners; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.banners (
    id bigint NOT NULL,
    image_url text NOT NULL,
    link_url text,
    "position" text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    start_at timestamp with time zone,
    end_at timestamp with time zone,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: banners_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.banners ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.banners_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: chi_tiet_combo; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.chi_tiet_combo (
    ma_don bigint NOT NULL,
    ma_san_pham integer NOT NULL,
    so_luong smallint NOT NULL,
    don_gia_ban integer NOT NULL,
    claimed_at timestamp with time zone,
    claimed_by bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chi_tiet_combo_don_gia_ban_check CHECK ((don_gia_ban >= 0)),
    CONSTRAINT chi_tiet_combo_so_luong_check CHECK ((so_luong > 0))
);


--
-- Name: booking_products; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.booking_products AS
 SELECT ma_don AS booking_id,
    ma_san_pham AS product_id,
    so_luong AS quantity,
    don_gia_ban AS unit_price,
    claimed_at,
    claimed_by,
    created_at,
    updated_at
   FROM public.chi_tiet_combo;


--
-- Name: bookings; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.bookings AS
 SELECT ma_don AS id,
    ma_dat_cho AS booking_code,
    ma_nguoi_dung AS user_id,
    session_id,
    email_nhan_ve AS guest_email,
    so_dien_thoai_lien_he AS guest_phone,
    ma_suat AS showtime_id,
        CASE kenh_ban
            WHEN 'ONLINE'::text THEN 'ONLINE'::text
            ELSE 'COUNTER'::text
        END AS channel,
    ma_nhan_vien AS staff_id,
        CASE trang_thai
            WHEN 'CHO_THANH_TOAN'::text THEN 'PENDING'::text
            WHEN 'DA_THANH_TOAN'::text THEN 'PAID'::text
            WHEN 'HET_HAN'::text THEN 'EXPIRED'::text
            WHEN 'DA_HUY'::text THEN 'CANCELLED'::text
            ELSE 'REFUNDED'::text
        END AS status,
    (tien_ve + tien_combo) AS subtotal,
    ma_km AS promotion_id,
    so_tien_giam AS discount_amount,
    voucher_amount,
    points_used,
    points_discount,
    tong_tien AS total_amount,
    age_confirmed_at,
    invoice_requested,
    invoice_info,
    han_thanh_toan AS expires_at,
    ngay_thanh_toan AS paid_at,
    cancelled_at,
    cancel_reason,
    ngay_dat AS created_at,
    updated_at
   FROM public.don_dat_ve;


--
-- Name: ca_lam_ma_ca_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.ca_lam ALTER COLUMN ma_ca ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.ca_lam_ma_ca_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: cau_hinh_he_thong; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cau_hinh_he_thong (
    khoa character varying(50) NOT NULL,
    gia_tri jsonb NOT NULL,
    mo_ta text,
    cap_nhat_luc timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by bigint
);


--
-- Name: nguoi_dung; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.nguoi_dung (
    ma_nguoi_dung bigint NOT NULL,
    ma_vai_tro character varying(20) NOT NULL,
    ma_rap_yeu_thich smallint,
    ho_ten character varying(100) NOT NULL,
    email character varying(150),
    so_dien_thoai character varying(15),
    mat_khau_hash character varying(255),
    ngay_sinh date,
    ma_tep_anh_dai_dien bigint,
    ma_the_tv character varying(20),
    hang_thanh_vien character varying(10),
    diem_tich_luy integer DEFAULT 0 NOT NULL,
    trang_thai character varying(10) DEFAULT 'HOAT_DONG'::character varying NOT NULL,
    lan_dang_nhap_cuoi timestamp with time zone,
    ngay_tao timestamp with time zone DEFAULT now() NOT NULL,
    membership_tier_id bigint,
    gender text,
    failed_login_count integer DEFAULT 0 NOT NULL,
    locked_until timestamp with time zone,
    email_verified_at timestamp with time zone,
    phone_verified_at timestamp with time zone,
    anonymized_at timestamp with time zone,
    deleted_at timestamp with time zone,
    must_change_password boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT nguoi_dung_check CHECK (((email IS NOT NULL) OR (so_dien_thoai IS NOT NULL))),
    CONSTRAINT nguoi_dung_check1 CHECK ((((ma_vai_tro)::text <> 'KHACH_HANG'::text) OR ((ma_the_tv IS NOT NULL) AND (hang_thanh_vien IS NOT NULL)))),
    CONSTRAINT nguoi_dung_diem_tich_luy_check CHECK ((diem_tich_luy >= 0)),
    CONSTRAINT nguoi_dung_failed_login_count_check CHECK ((failed_login_count >= 0)),
    CONSTRAINT nguoi_dung_gender_check CHECK ((gender = ANY (ARRAY['MALE'::text, 'FEMALE'::text, 'OTHER'::text]))),
    CONSTRAINT nguoi_dung_hang_thanh_vien_check CHECK ((hang_thanh_vien IN ('MEMBER', 'VIP', 'VVIP'))),
    CONSTRAINT nguoi_dung_trang_thai_check CHECK ((trang_thai IN ('HOAT_DONG', 'BI_KHOA', 'PENDING', 'DELETED')))
);


--
-- Name: phan_cong_nv; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.phan_cong_nv (
    ma_nguoi_dung bigint NOT NULL,
    ma_rap smallint NOT NULL,
    ngay_phan_cong date DEFAULT CURRENT_DATE NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: cinema_staff; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.cinema_staff AS
 SELECT a.ma_nguoi_dung AS user_id,
    a.ma_rap AS cinema_id,
        CASE
            WHEN ((u.ma_vai_tro)::text = 'QUAN_LY_RAP'::text) THEN 'MANAGER'::text
            ELSE 'STAFF'::text
        END AS "position",
    a.created_at,
    a.updated_at
   FROM (public.phan_cong_nv a
     JOIN public.nguoi_dung u USING (ma_nguoi_dung));


--
-- Name: rap_chieu_phim; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.rap_chieu_phim (
    ma_rap smallint NOT NULL,
    ma_code character varying(10) NOT NULL,
    ten_rap character varying(100) NOT NULL,
    dia_chi character varying(255) NOT NULL,
    thanh_pho character varying(50) NOT NULL,
    hotline character varying(20),
    dang_hoat_dong boolean DEFAULT true NOT NULL,
    city_id bigint,
    latitude numeric(9,6),
    longitude numeric(9,6),
    description text,
    image_url text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: cinemas; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.cinemas AS
 SELECT ma_rap AS id,
    city_id,
    ten_rap AS name,
    dia_chi AS address,
    latitude,
    longitude,
    hotline AS phone,
    description,
    image_url,
        CASE
            WHEN dang_hoat_dong THEN 'ACTIVE'::text
            ELSE 'CLOSED'::text
        END AS status,
    created_at,
    updated_at
   FROM public.rap_chieu_phim;


--
-- Name: cities; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cities (
    id bigint NOT NULL,
    name text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: cities_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.cities ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.cities_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: combo_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.combo_items (
    combo_id integer NOT NULL,
    item_id integer NOT NULL,
    quantity integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT combo_items_check CHECK ((combo_id <> item_id)),
    CONSTRAINT combo_items_quantity_check CHECK ((quantity > 0))
);


--
-- Name: customer_verifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.customer_verifications (
    id bigint NOT NULL,
    user_id bigint NOT NULL,
    ticket_type_id bigint NOT NULL,
    doc_type text NOT NULL,
    status text DEFAULT 'PENDING'::text NOT NULL,
    verified_by bigint,
    verified_at timestamp with time zone,
    expires_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT customer_verifications_doc_type_check CHECK ((doc_type = ANY (ARRAY['CCCD'::text, 'VNEID'::text, 'BIRTH_CERT'::text, 'STUDENT_CARD'::text]))),
    CONSTRAINT customer_verifications_status_check CHECK ((status = ANY (ARRAY['PENDING'::text, 'VERIFIED'::text, 'REJECTED'::text, 'EXPIRED'::text])))
);


--
-- Name: customer_verifications_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.customer_verifications ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.customer_verifications_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: dinh_dang_chieu; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dinh_dang_chieu (
    ma_dinh_dang smallint NOT NULL,
    ky_hieu character varying(20) NOT NULL,
    ten_dinh_dang character varying(50) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: dinh_dang_chieu_ma_dinh_dang_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.dinh_dang_chieu ALTER COLUMN ma_dinh_dang ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.dinh_dang_chieu_ma_dinh_dang_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: don_dat_ve_ma_don_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.don_dat_ve ALTER COLUMN ma_don ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.don_dat_ve_ma_don_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: seq_so_khieu_nai; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.seq_so_khieu_nai
    START WITH 40900
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: khieu_nai; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.khieu_nai (
    ma_khieu_nai bigint NOT NULL,
    so_khieu_nai character varying(20) DEFAULT ('CS-'::text || nextval('public.seq_so_khieu_nai'::regclass)) NOT NULL,
    ma_nguoi_dung bigint NOT NULL,
    ma_don bigint,
    ma_rap smallint NOT NULL,
    loai_khieu_nai character varying(15) NOT NULL,
    tieu_de character varying(150) NOT NULL,
    noi_dung text NOT NULL,
    so_dien_thoai_lien_he character varying(15) NOT NULL,
    muc_uu_tien character varying(6) DEFAULT 'THUONG'::character varying NOT NULL,
    trang_thai character varying(15) DEFAULT 'CHO_XU_LY'::character varying NOT NULL,
    ghi_chu_noi_bo text,
    phan_hoi_khach text,
    ma_nguoi_xu_ly bigint,
    ngay_gui timestamp with time zone DEFAULT now() NOT NULL,
    ngay_cap_nhat timestamp with time zone DEFAULT now() NOT NULL,
    ngay_xu_ly timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT khieu_nai_check CHECK (((trang_thai NOT IN ('DA_GIAI_QUYET', 'TU_CHOI')) OR ((ma_nguoi_xu_ly IS NOT NULL) AND (ngay_xu_ly IS NOT NULL)))),
    CONSTRAINT khieu_nai_loai_khieu_nai_check CHECK ((loai_khieu_nai IN ('THANH_TOAN', 'PHONG_CHIEU', 'BAP_NUOC', 'HOAN_DOI_VE', 'KHAC'))),
    CONSTRAINT khieu_nai_muc_uu_tien_check CHECK ((muc_uu_tien IN ('THAP', 'THUONG', 'CAO'))),
    CONSTRAINT khieu_nai_trang_thai_check CHECK ((trang_thai IN ('CHO_XU_LY', 'DANG_XU_LY', 'DA_GIAI_QUYET', 'TU_CHOI')))
);


--
-- Name: feedbacks; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.feedbacks AS
 SELECT ma_khieu_nai AS id,
    ma_nguoi_dung AS user_id,
    ma_don AS booking_id,
    tieu_de AS subject,
    noi_dung AS content,
        CASE trang_thai
            WHEN 'CHO_XU_LY'::text THEN 'OPEN'::text
            WHEN 'DANG_XU_LY'::text THEN 'IN_PROGRESS'::text
            ELSE 'RESOLVED'::text
        END AS status,
    phan_hoi_khach AS response,
    ma_nguoi_xu_ly AS handled_by,
    ngay_xu_ly AS handled_at,
    ngay_gui AS created_at,
    ngay_cap_nhat AS updated_at
   FROM public.khieu_nai;


--
-- Name: formats; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.formats AS
 SELECT ma_dinh_dang AS id,
    ky_hieu AS code,
    ten_dinh_dang AS name,
    created_at,
    updated_at
   FROM public.dinh_dang_chieu;


--
-- Name: genres; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.genres (
    id bigint NOT NULL,
    name text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: genres_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.genres ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.genres_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: ghe_ma_ghe_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.ghe ALTER COLUMN ma_ghe ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.ghe_ma_ghe_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: ghe_theo_suat; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ghe_theo_suat (
    ma_ghe_suat bigint NOT NULL,
    ma_suat bigint NOT NULL,
    ma_ghe integer NOT NULL,
    trang_thai character varying(10) DEFAULT 'TRONG'::character varying NOT NULL,
    ma_don_giu bigint,
    han_giu_ghe timestamp with time zone,
    gia_ban integer NOT NULL,
    ticket_type_id bigint,
    requires_verification boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ghe_theo_suat_check CHECK (((((trang_thai)::text = 'DANG_GIU'::text) AND (ma_don_giu IS NOT NULL) AND (han_giu_ghe IS NOT NULL)) OR (((trang_thai)::text = 'DA_BAN'::text) AND (ma_don_giu IS NOT NULL)) OR ((trang_thai IN ('TRONG', 'BAO_TRI')) AND (ma_don_giu IS NULL) AND (han_giu_ghe IS NULL)))),
    CONSTRAINT ghe_theo_suat_gia_ban_check CHECK ((gia_ban >= 0)),
    CONSTRAINT ghe_theo_suat_trang_thai_check CHECK ((trang_thai IN ('TRONG', 'DANG_GIU', 'DA_BAN', 'BAO_TRI')))
);


--
-- Name: ghe_theo_suat_ma_ghe_suat_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.ghe_theo_suat ALTER COLUMN ma_ghe_suat ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.ghe_theo_suat_ma_ghe_suat_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: giao_dich_thanh_toan; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.giao_dich_thanh_toan (
    ma_giao_dich bigint NOT NULL,
    ma_don bigint NOT NULL,
    loai_giao_dich character varying(10) DEFAULT 'THANH_TOAN'::character varying NOT NULL,
    ma_tham_chieu character varying(50) NOT NULL,
    phuong_thuc character varying(15) NOT NULL,
    so_tien integer NOT NULL,
    trang_thai character varying(15) DEFAULT 'CHO_XU_LY'::character varying NOT NULL,
    ma_loi character varying(20),
    ly_do_loi character varying(255),
    tien_khach_dua integer,
    tien_thua integer,
    du_lieu_cong jsonb DEFAULT '{}'::jsonb NOT NULL,
    ngay_tao timestamp with time zone DEFAULT now() NOT NULL,
    thoi_gian_xac_nhan timestamp with time zone,
    provider text,
    method text,
    provider_txn_id character varying(100),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT giao_dich_thanh_toan_check CHECK ((((trang_thai)::text <> 'THANH_CONG'::text) OR (thoi_gian_xac_nhan IS NOT NULL))),
    CONSTRAINT giao_dich_thanh_toan_loai_giao_dich_check CHECK ((loai_giao_dich IN ('THANH_TOAN', 'HOAN_TIEN'))),
    CONSTRAINT giao_dich_thanh_toan_method_check CHECK ((method = ANY (ARRAY['QR'::text, 'ATM'::text, 'CREDIT_CARD'::text, 'WALLET'::text, 'CASH'::text]))),
    CONSTRAINT giao_dich_thanh_toan_phuong_thuc_check CHECK ((phuong_thuc IN ('MOMO', 'ZALOPAY', 'THE_ATM_VISA', 'TIEN_MAT', 'QR_NGAN_HANG', 'THE_POS', 'VI_XITRUM'))),
    CONSTRAINT giao_dich_thanh_toan_provider_check CHECK ((provider = ANY (ARRAY['VNPAY'::text, 'MOMO'::text, 'ZALOPAY'::text, 'CARD'::text, 'CASH'::text, 'POS'::text]))),
    CONSTRAINT giao_dich_thanh_toan_so_tien_check CHECK ((so_tien >= 0)),
    CONSTRAINT giao_dich_thanh_toan_tien_khach_dua_check CHECK (((tien_khach_dua IS NULL) OR (tien_khach_dua >= 0))),
    CONSTRAINT giao_dich_thanh_toan_tien_thua_check CHECK (((tien_thua IS NULL) OR (tien_thua >= 0))),
    CONSTRAINT giao_dich_thanh_toan_trang_thai_check CHECK ((trang_thai IN ('CHO_XU_LY', 'THANH_CONG', 'THAT_BAI', 'HET_HAN', 'CHO_DOI_SOAT')))
);


--
-- Name: giao_dich_thanh_toan_ma_giao_dich_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.giao_dich_thanh_toan ALTER COLUMN ma_giao_dich ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.giao_dich_thanh_toan_ma_giao_dich_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: holidays; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.holidays (
    id bigint NOT NULL,
    holiday_date date NOT NULL,
    name text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: holidays_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.holidays ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.holidays_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: khieu_nai_ma_khieu_nai_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.khieu_nai ALTER COLUMN ma_khieu_nai ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.khieu_nai_ma_khieu_nai_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: khieu_nai_tep; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.khieu_nai_tep (
    ma_khieu_nai bigint NOT NULL,
    ma_tep bigint NOT NULL
);


--
-- Name: khuyen_mai; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.khuyen_mai (
    ma_km integer NOT NULL,
    ma_code character varying(30) NOT NULL,
    ten_chuong_trinh character varying(150) NOT NULL,
    loai_giam character varying(10) NOT NULL,
    gia_tri_giam integer NOT NULL,
    giam_toi_da integer,
    ap_dung_tren character varying(10) DEFAULT 'DON'::character varying NOT NULL,
    so_ve_toi_thieu smallint DEFAULT 1 NOT NULL,
    yeu_cau_combo boolean DEFAULT false NOT NULL,
    loai_ghe_ap_dung character varying(10),
    ma_dinh_dang_ap_dung smallint,
    ma_rap_ap_dung smallint,
    dieu_kien_them jsonb DEFAULT '{}'::jsonb NOT NULL,
    gioi_han_luot integer NOT NULL,
    so_luot_da_dung integer DEFAULT 0 NOT NULL,
    ngay_bat_dau timestamp with time zone DEFAULT now() NOT NULL,
    han_su_dung timestamp with time zone NOT NULL,
    trang_thai character varying(10) DEFAULT 'DANG_CHAY'::character varying NOT NULL,
    stackable boolean DEFAULT false NOT NULL,
    min_order_amount numeric(12,0) DEFAULT 0 NOT NULL,
    per_user_limit integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT khuyen_mai_ap_dung_tren_check CHECK ((ap_dung_tren IN ('DON', 'VE'))),
    CONSTRAINT khuyen_mai_check CHECK (((so_luot_da_dung >= 0) AND (so_luot_da_dung <= gioi_han_luot))),
    CONSTRAINT khuyen_mai_check1 CHECK ((han_su_dung > ngay_bat_dau)),
    CONSTRAINT khuyen_mai_check2 CHECK ((((loai_giam)::text <> 'PHAN_TRAM'::text) OR (gia_tri_giam <= 100))),
    CONSTRAINT khuyen_mai_gia_tri_giam_check CHECK ((gia_tri_giam > 0)),
    CONSTRAINT khuyen_mai_giam_toi_da_check CHECK (((giam_toi_da IS NULL) OR (giam_toi_da > 0))),
    CONSTRAINT khuyen_mai_gioi_han_luot_check CHECK ((gioi_han_luot > 0)),
    CONSTRAINT khuyen_mai_loai_ghe_ap_dung_check CHECK ((loai_ghe_ap_dung IN ('THUONG', 'VIP', 'SWEETBOX'))),
    CONSTRAINT khuyen_mai_loai_giam_check CHECK ((loai_giam IN ('PHAN_TRAM', 'SO_TIEN', 'DONG_GIA'))),
    CONSTRAINT khuyen_mai_per_user_limit_check CHECK ((per_user_limit > 0)),
    CONSTRAINT khuyen_mai_so_ve_toi_thieu_check CHECK ((so_ve_toi_thieu >= 1)),
    CONSTRAINT khuyen_mai_trang_thai_check CHECK ((trang_thai IN ('DANG_CHAY', 'TAM_DUNG', 'KET_THUC')))
);


--
-- Name: khuyen_mai_ma_km_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.khuyen_mai ALTER COLUMN ma_km ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.khuyen_mai_ma_km_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: lich_su_diem; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lich_su_diem (
    ma_lich_su bigint NOT NULL,
    ma_nguoi_dung bigint NOT NULL,
    ma_don bigint,
    so_diem_thay_doi integer NOT NULL,
    ly_do character varying(30) NOT NULL,
    ngay_tao timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at date,
    CONSTRAINT lich_su_diem_ly_do_check CHECK ((ly_do IN ('CHAO_MUNG', 'MUA_VE', 'HOAN_VE', 'DOI_QUA', 'DIEU_CHINH'))),
    CONSTRAINT lich_su_diem_so_diem_thay_doi_check CHECK ((so_diem_thay_doi <> 0))
);


--
-- Name: lich_su_diem_ma_lich_su_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.lich_su_diem ALTER COLUMN ma_lich_su ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.lich_su_diem_ma_lich_su_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: loyalty_transactions; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.loyalty_transactions AS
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
    sum(so_diem_thay_doi) OVER (PARTITION BY ma_nguoi_dung ORDER BY ma_lich_su) AS balance_after,
    expires_at,
    ngay_tao AS created_at,
    updated_at
   FROM public.lich_su_diem;


--
-- Name: membership_tiers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.membership_tiers (
    id bigint NOT NULL,
    name character varying(50) NOT NULL,
    min_spending numeric(12,0) NOT NULL,
    earn_rate numeric(5,2) NOT NULL,
    discount_percent numeric(5,2) DEFAULT 0 NOT NULL,
    sort_order integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT membership_tiers_discount_percent_check CHECK (((discount_percent >= (0)::numeric) AND (discount_percent <= (100)::numeric))),
    CONSTRAINT membership_tiers_earn_rate_check CHECK (((earn_rate >= (0)::numeric) AND (earn_rate <= (100)::numeric))),
    CONSTRAINT membership_tiers_min_spending_check CHECK ((min_spending >= (0)::numeric))
);


--
-- Name: membership_tiers_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.membership_tiers ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.membership_tiers_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: movie_genres; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.movie_genres (
    movie_id integer NOT NULL,
    genre_id bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: movie_people; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.movie_people (
    movie_id integer NOT NULL,
    person_id bigint NOT NULL,
    role text NOT NULL,
    character_name text,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT movie_people_role_check CHECK ((role = ANY (ARRAY['ACTOR'::text, 'DIRECTOR'::text])))
);


--
-- Name: phim; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.phim (
    ma_phim integer NOT NULL,
    ten_phim character varying(200) NOT NULL,
    slug character varying(200) NOT NULL,
    the_loai text[] DEFAULT '{}'::text[] NOT NULL,
    thoi_luong smallint NOT NULL,
    phan_loai_tuoi character varying(3) NOT NULL,
    mo_ta text,
    dao_dien character varying(150),
    dien_vien jsonb DEFAULT '[]'::jsonb NOT NULL,
    ngon_ngu character varying(50),
    ma_tep_poster bigint,
    ma_tep_banner bigint,
    trailer_url character varying(500),
    diem_danh_gia numeric(3,1),
    ngay_khoi_chieu date NOT NULL,
    trang_thai character varying(12) DEFAULT 'SAP_CHIEU'::character varying NOT NULL,
    ngay_tao timestamp with time zone DEFAULT now() NOT NULL,
    original_title text,
    country text,
    end_date date,
    deleted_at timestamp with time zone,
    rating_count integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT phim_diem_danh_gia_check CHECK (((diem_danh_gia >= (0)::numeric) AND (diem_danh_gia <= (10)::numeric))),
    CONSTRAINT phim_dien_vien_check CHECK ((jsonb_typeof(dien_vien) = 'array'::text)),
    CONSTRAINT phim_phan_loai_tuoi_check CHECK ((phan_loai_tuoi IN ('P', 'K', 'T13', 'T16', 'T18'))),
    CONSTRAINT phim_thoi_luong_check CHECK (((thoi_luong >= 30) AND (thoi_luong <= 300))),
    CONSTRAINT phim_trang_thai_check CHECK ((trang_thai IN ('SAP_CHIEU', 'DANG_CHIEU', 'NGUNG_CHIEU')))
);


--
-- Name: reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reviews (
    id bigint NOT NULL,
    movie_id integer NOT NULL,
    user_id bigint,
    booking_id bigint,
    rating smallint NOT NULL,
    comment text,
    status text DEFAULT 'VISIBLE'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT reviews_rating_check CHECK (((rating >= 1) AND (rating <= 5))),
    CONSTRAINT reviews_status_check CHECK ((status = ANY (ARRAY['VISIBLE'::text, 'HIDDEN'::text])))
);


--
-- Name: tep_tin; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tep_tin (
    ma_tep bigint NOT NULL,
    bucket character varying(63) DEFAULT 'cgv-media'::character varying NOT NULL,
    object_key character varying(512) NOT NULL,
    ten_goc character varying(255),
    content_type character varying(100) NOT NULL,
    kich_thuoc bigint,
    etag character varying(100),
    loai_tep character varying(20) NOT NULL,
    cong_khai boolean DEFAULT false NOT NULL,
    ma_nguoi_tai bigint,
    ngay_tao timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tep_tin_kich_thuoc_check CHECK (((kich_thuoc IS NULL) OR (kich_thuoc >= 0))),
    CONSTRAINT tep_tin_loai_tep_check CHECK ((loai_tep IN ('POSTER', 'BANNER', 'ANH_COMBO', 'ANH_DAI_DIEN', 'KHIEU_NAI', 'VE_QR', 'KHAC')))
);


--
-- Name: movies; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.movies AS
 SELECT p.ma_phim AS id,
    p.ten_phim AS title,
    p.original_title,
    p.slug,
    p.mo_ta AS synopsis,
    p.thoi_luong AS duration_minutes,
    p.ngay_khoi_chieu AS release_date,
    p.end_date,
    p.phan_loai_tuoi AS age_rating,
    p.ngon_ngu AS original_language,
    p.country,
    poster.object_key AS poster_url,
    banner.object_key AS banner_url,
    p.trailer_url,
        CASE p.trang_thai
            WHEN 'SAP_CHIEU'::text THEN 'COMING_SOON'::text
            WHEN 'DANG_CHIEU'::text THEN 'NOW_SHOWING'::text
            ELSE 'ENDED'::text
        END AS status,
    COALESCE(( SELECT round(avg(reviews.rating), 1) AS round
           FROM public.reviews
          WHERE ((reviews.movie_id = p.ma_phim) AND (reviews.status = 'VISIBLE'::text))), (p.diem_danh_gia / (2)::numeric), (0)::numeric) AS avg_rating,
    ( SELECT count(*) AS count
           FROM public.reviews
          WHERE ((reviews.movie_id = p.ma_phim) AND (reviews.status = 'VISIBLE'::text))) AS rating_count,
    p.deleted_at,
    p.ngay_tao AS created_at,
    p.updated_at
   FROM ((public.phim p
     LEFT JOIN public.tep_tin poster ON ((poster.ma_tep = p.ma_tep_poster)))
     LEFT JOIN public.tep_tin banner ON ((banner.ma_tep = p.ma_tep_banner)));


--
-- Name: news; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.news (
    id bigint NOT NULL,
    title text NOT NULL,
    slug text NOT NULL,
    content text NOT NULL,
    thumbnail_url text,
    type text NOT NULL,
    status text DEFAULT 'DRAFT'::text NOT NULL,
    published_at timestamp with time zone,
    author_id bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT news_status_check CHECK ((status = ANY (ARRAY['DRAFT'::text, 'PUBLISHED'::text, 'HIDDEN'::text]))),
    CONSTRAINT news_type_check CHECK ((type = ANY (ARRAY['NEWS'::text, 'PROMO'::text])))
);


--
-- Name: news_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.news ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.news_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: nguoi_dung_ma_nguoi_dung_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.nguoi_dung ALTER COLUMN ma_nguoi_dung ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.nguoi_dung_ma_nguoi_dung_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: notification_preferences; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notification_preferences (
    id bigint NOT NULL,
    user_id bigint NOT NULL,
    type text NOT NULL,
    channel text NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT notification_preferences_channel_check CHECK ((channel = ANY (ARRAY['EMAIL'::text, 'SMS'::text, 'PUSH'::text, 'INAPP'::text]))),
    CONSTRAINT notification_preferences_type_check CHECK ((type = ANY (ARRAY['REMINDER'::text, 'PROMO'::text, 'NEW_MOVIE'::text])))
);


--
-- Name: notification_preferences_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.notification_preferences ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.notification_preferences_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notifications (
    id bigint NOT NULL,
    user_id bigint,
    type text NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    channel text NOT NULL,
    status text DEFAULT 'PENDING'::text NOT NULL,
    is_read boolean DEFAULT false NOT NULL,
    sent_at timestamp with time zone,
    ref_type text,
    ref_id bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT notifications_channel_check CHECK ((channel = ANY (ARRAY['EMAIL'::text, 'SMS'::text, 'PUSH'::text, 'INAPP'::text]))),
    CONSTRAINT notifications_status_check CHECK ((status = ANY (ARRAY['PENDING'::text, 'SENT'::text, 'FAILED'::text]))),
    CONSTRAINT notifications_type_check CHECK ((type = ANY (ARRAY['BOOKING'::text, 'REMINDER'::text, 'REFUND'::text, 'SHOWTIME_CANCELLED'::text, 'PROMO'::text, 'NEW_MOVIE'::text, 'SYSTEM'::text])))
);


--
-- Name: notifications_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.notifications ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.notifications_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: otp_codes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.otp_codes (
    id bigint NOT NULL,
    target character varying(150) NOT NULL,
    purpose text NOT NULL,
    code_hash character varying(255) NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    used_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT otp_codes_attempts_check CHECK ((attempts >= 0)),
    CONSTRAINT otp_codes_purpose_check CHECK ((purpose = ANY (ARRAY['REGISTER'::text, 'RESET_PASSWORD'::text, 'GUEST_CHECKOUT'::text])))
);


--
-- Name: otp_codes_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.otp_codes ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.otp_codes_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: payment_webhooks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payment_webhooks (
    id bigint NOT NULL,
    provider text NOT NULL,
    merchant_txn_ref character varying(50),
    payload jsonb NOT NULL,
    signature_valid boolean NOT NULL,
    processed boolean DEFAULT false NOT NULL,
    process_result text,
    received_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT payment_webhooks_process_result_check CHECK ((process_result = ANY (ARRAY['CONFIRMED'::text, 'DUPLICATE'::text, 'AMOUNT_MISMATCH'::text, 'LATE_REFUND'::text, 'IGNORED'::text])))
);


--
-- Name: payment_webhooks_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.payment_webhooks ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.payment_webhooks_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: payments; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.payments AS
 SELECT ma_giao_dich AS id,
    ma_don AS booking_id,
    COALESCE(provider, (
        CASE phuong_thuc
            WHEN 'TIEN_MAT'::text THEN 'CASH'::character varying
            WHEN 'THE_POS'::text THEN 'POS'::character varying
            WHEN 'THE_ATM_VISA'::text THEN 'CARD'::character varying
            ELSE phuong_thuc
        END)::text) AS provider,
    COALESCE(method,
        CASE phuong_thuc
            WHEN 'TIEN_MAT'::text THEN 'CASH'::text
            WHEN 'QR_NGAN_HANG'::text THEN 'QR'::text
            WHEN 'THE_ATM_VISA'::text THEN 'ATM'::text
            WHEN 'THE_POS'::text THEN 'CREDIT_CARD'::text
            ELSE 'WALLET'::text
        END) AS method,
    ma_tham_chieu AS merchant_txn_ref,
    provider_txn_id,
    so_tien AS amount,
        CASE
            WHEN (EXISTS ( SELECT
               FROM public.refunds
              WHERE ((refunds.payment_id = p.ma_giao_dich) AND (refunds.status = 'DONE'::text)))) THEN 'REFUNDED'::text
            WHEN (trang_thai IN ('THANH_CONG', 'CHO_DOI_SOAT')) THEN 'SUCCESS'::text
            WHEN ((trang_thai)::text = 'CHO_XU_LY'::text) THEN 'PENDING'::text
            ELSE 'FAILED'::text
        END AS status,
    thoi_gian_xac_nhan AS paid_at,
    du_lieu_cong AS raw_response,
    ngay_tao AS created_at,
    updated_at
   FROM public.giao_dich_thanh_toan p
  WHERE ((loai_giao_dich)::text = 'THANH_TOAN'::text);


--
-- Name: people; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.people (
    id bigint NOT NULL,
    full_name text NOT NULL,
    photo_url text,
    bio text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: people_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.people ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.people_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: phim_dinh_dang; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.phim_dinh_dang (
    ma_phim integer NOT NULL,
    ma_dinh_dang smallint NOT NULL
);


--
-- Name: phim_ma_phim_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.phim ALTER COLUMN ma_phim ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.phim_ma_phim_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: phong_chieu_ma_phong_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.phong_chieu ALTER COLUMN ma_phong ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.phong_chieu_ma_phong_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: price_rules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.price_rules (
    id bigint NOT NULL,
    cinema_id smallint,
    seat_type_id bigint,
    format_id smallint,
    ticket_type_id bigint,
    days_of_week smallint[],
    holiday_mode text DEFAULT 'ANY'::text NOT NULL,
    time_from time without time zone,
    time_to time without time zone,
    price numeric(12,0) NOT NULL,
    valid_from date NOT NULL,
    valid_to date,
    priority integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT price_rules_check CHECK ((valid_to >= valid_from)),
    CONSTRAINT price_rules_days_of_week_check CHECK ((days_of_week <@ ARRAY[(1)::smallint, (2)::smallint, (3)::smallint, (4)::smallint, (5)::smallint, (6)::smallint, (7)::smallint])),
    CONSTRAINT price_rules_holiday_mode_check CHECK ((holiday_mode = ANY (ARRAY['ANY'::text, 'ONLY'::text, 'EXCLUDE'::text]))),
    CONSTRAINT price_rules_price_check CHECK ((price >= (0)::numeric))
);


--
-- Name: price_rules_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.price_rules ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.price_rules_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: san_pham_ban_kem; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.san_pham_ban_kem (
    ma_san_pham integer NOT NULL,
    ten_san_pham character varying(100) NOT NULL,
    mo_ta character varying(255),
    don_gia integer NOT NULL,
    gia_goc integer,
    la_combo boolean DEFAULT false NOT NULL,
    thanh_phan jsonb DEFAULT '[]'::jsonb NOT NULL,
    ma_tep_anh bigint,
    nhan character varying(30),
    dang_ban boolean DEFAULT true NOT NULL,
    cinema_id smallint,
    deleted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT san_pham_ban_kem_check CHECK (((gia_goc IS NULL) OR (gia_goc >= don_gia))),
    CONSTRAINT san_pham_ban_kem_don_gia_check CHECK ((don_gia > 0))
);


--
-- Name: products; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.products AS
 SELECT p.ma_san_pham AS id,
    p.cinema_id,
    p.ten_san_pham AS name,
    p.mo_ta AS description,
    t.object_key AS image_url,
        CASE
            WHEN p.la_combo THEN 'COMBO'::text
            ELSE 'SINGLE'::text
        END AS type,
    p.don_gia AS price,
    p.dang_ban AS is_active,
    p.deleted_at,
    p.created_at,
    p.updated_at
   FROM (public.san_pham_ban_kem p
     LEFT JOIN public.tep_tin t ON ((t.ma_tep = p.ma_tep_anh)));


--
-- Name: promotion_usages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.promotion_usages (
    id bigint NOT NULL,
    promotion_id integer NOT NULL,
    user_id bigint,
    booking_id bigint NOT NULL,
    used_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: promotion_usages_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.promotion_usages ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.promotion_usages_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: promotions; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.promotions AS
 SELECT ma_km AS id,
    ma_code AS code,
    ten_chuong_trinh AS name,
    NULL::text AS description,
        CASE loai_giam
            WHEN 'PHAN_TRAM'::text THEN 'PERCENT'::character varying
            WHEN 'SO_TIEN'::text THEN 'FIXED'::character varying
            ELSE loai_giam
        END AS discount_type,
    gia_tri_giam AS discount_value,
    giam_toi_da AS max_discount,
    min_order_amount,
    dieu_kien_them AS conditions,
    stackable,
    ngay_bat_dau AS start_at,
    han_su_dung AS end_at,
    gioi_han_luot AS usage_limit,
    per_user_limit,
    so_luot_da_dung AS used_count,
        CASE trang_thai
            WHEN 'DANG_CHAY'::text THEN 'ACTIVE'::text
            WHEN 'TAM_DUNG'::text THEN 'PAUSED'::text
            ELSE 'EXPIRED'::text
        END AS status,
    created_at,
    updated_at
   FROM public.khuyen_mai;


--
-- Name: rap_chieu_phim_ma_rap_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.rap_chieu_phim ALTER COLUMN ma_rap ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.rap_chieu_phim_ma_rap_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: refunds_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.refunds ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.refunds_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: reviews_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.reviews ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.reviews_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: vai_tro; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vai_tro (
    ma_vai_tro character varying(20) NOT NULL,
    ten_vai_tro character varying(50) NOT NULL,
    quyen jsonb DEFAULT '[]'::jsonb NOT NULL,
    id bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT vai_tro_ma_vai_tro_check CHECK ((ma_vai_tro IN ('KHACH_HANG', 'NHAN_VIEN_BAN_VE', 'QUAN_LY_RAP', 'ADMIN'))),
    CONSTRAINT vai_tro_quyen_check CHECK ((jsonb_typeof(quyen) = 'array'::text))
);


--
-- Name: roles; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.roles AS
 SELECT id,
        CASE ma_vai_tro
            WHEN 'KHACH_HANG'::text THEN 'CUSTOMER'::text
            WHEN 'QUAN_LY_RAP'::text THEN 'MANAGER'::text
            WHEN 'NHAN_VIEN_BAN_VE'::text THEN 'STAFF'::text
            ELSE 'ADMIN'::text
        END AS code,
    ten_vai_tro AS name,
    created_at,
    updated_at
   FROM public.vai_tro;


--
-- Name: san_pham_ban_kem_ma_san_pham_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.san_pham_ban_kem ALTER COLUMN ma_san_pham ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.san_pham_ban_kem_ma_san_pham_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: saved_payment_methods; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.saved_payment_methods (
    id bigint NOT NULL,
    user_id bigint NOT NULL,
    provider text NOT NULL,
    token character varying(255) NOT NULL,
    brand text,
    last4 character varying(4),
    is_default boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT saved_payment_methods_provider_check CHECK ((provider = ANY (ARRAY['VNPAY'::text, 'MOMO'::text, 'ZALOPAY'::text, 'STRIPE'::text])))
);


--
-- Name: saved_payment_methods_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.saved_payment_methods ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.saved_payment_methods_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: seat_types; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.seat_types (
    id bigint NOT NULL,
    code text NOT NULL,
    name text NOT NULL,
    color character varying(7),
    legacy_code text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: seat_types_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.seat_types ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.seat_types_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: seats; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.seats AS
 SELECT g.ma_ghe AS id,
    g.ma_phong AS auditorium_id,
    t.id AS seat_type_id,
    g.hang_ghe AS row_label,
    g.so_ghe AS seat_number,
    g.pos_x,
    g.pos_y,
    g.pair_seat_id,
    g.dang_hoat_dong AS is_active,
    g.created_at,
    g.updated_at
   FROM (public.ghe g
     JOIN public.seat_types t ON ((t.legacy_code = (g.loai_ghe)::text)));


--
-- Name: seq_so_don; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.seq_so_don
    START WITH 8800
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: showtime_seats; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.showtime_seats AS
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
    g.created_at,
    g.updated_at
   FROM (public.ghe_theo_suat g
     LEFT JOIN public.don_dat_ve d ON ((d.ma_don = g.ma_don_giu)));


--
-- Name: suat_chieu; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.suat_chieu (
    ma_suat bigint NOT NULL,
    ma_phim integer NOT NULL,
    ma_phong integer NOT NULL,
    ma_dinh_dang smallint NOT NULL,
    gio_bat_dau timestamp with time zone NOT NULL,
    gio_ket_thuc timestamp with time zone NOT NULL,
    gio_don_xong timestamp with time zone NOT NULL,
    gia_thuong integer NOT NULL,
    gia_vip integer NOT NULL,
    gia_sweetbox integer NOT NULL,
    trang_thai character varying(10) DEFAULT 'MO_BAN'::character varying NOT NULL,
    ma_nguoi_tao bigint,
    ngay_tao timestamp with time zone DEFAULT now() NOT NULL,
    language_mode text DEFAULT 'ORIGINAL'::text NOT NULL,
    cancel_reason text,
    cancelled_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT suat_chieu_check CHECK (((gio_ket_thuc > gio_bat_dau) AND (gio_don_xong >= gio_ket_thuc))),
    CONSTRAINT suat_chieu_gia_sweetbox_check CHECK ((gia_sweetbox > 0)),
    CONSTRAINT suat_chieu_gia_thuong_check CHECK ((gia_thuong > 0)),
    CONSTRAINT suat_chieu_gia_vip_check CHECK ((gia_vip > 0)),
    CONSTRAINT suat_chieu_language_mode_check CHECK ((language_mode = ANY (ARRAY['SUBTITLED'::text, 'DUBBED'::text, 'ORIGINAL'::text]))),
    CONSTRAINT suat_chieu_trang_thai_check CHECK ((trang_thai IN ('NHAP', 'MO_BAN', 'DA_HUY', 'CLOSED')))
);


--
-- Name: showtimes; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.showtimes AS
 SELECT ma_suat AS id,
    ma_phim AS movie_id,
    ma_phong AS auditorium_id,
    ma_dinh_dang AS format_id,
    gio_bat_dau AS start_time,
    gio_don_xong AS end_time,
    language_mode,
        CASE trang_thai
            WHEN 'NHAP'::text THEN 'SCHEDULED'::text
            WHEN 'MO_BAN'::text THEN 'ON_SALE'::text
            WHEN 'DA_HUY'::text THEN 'CANCELLED'::text
            ELSE 'CLOSED'::text
        END AS status,
    cancel_reason,
    cancelled_at,
    ma_nguoi_tao AS created_by,
    ngay_tao AS created_at,
    updated_at
   FROM public.suat_chieu;


--
-- Name: social_accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.social_accounts (
    id bigint NOT NULL,
    user_id bigint NOT NULL,
    provider text NOT NULL,
    provider_uid character varying(100) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT social_accounts_provider_check CHECK ((provider = ANY (ARRAY['GOOGLE'::text, 'FACEBOOK'::text])))
);


--
-- Name: social_accounts_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.social_accounts ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.social_accounts_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: suat_chieu_ma_suat_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.suat_chieu ALTER COLUMN ma_suat ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.suat_chieu_ma_suat_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: system_settings; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.system_settings AS
 SELECT cau_hinh_he_thong.khoa AS key,
    cau_hinh_he_thong.gia_tri AS value,
    cau_hinh_he_thong.mo_ta AS description,
    cau_hinh_he_thong.updated_by,
    cau_hinh_he_thong.created_at,
    cau_hinh_he_thong.updated_at
   FROM public.cau_hinh_he_thong
UNION ALL
 SELECT a.key,
    (cau_hinh_he_thong.gia_tri -> a.field) AS value,
    cau_hinh_he_thong.mo_ta AS description,
    cau_hinh_he_thong.updated_by,
    cau_hinh_he_thong.created_at,
    cau_hinh_he_thong.updated_at
   FROM (public.cau_hinh_he_thong
     JOIN ( VALUES ('dat_ve'::text,'seat_hold_minutes'::text,'giu_ghe_phut'::text), ('dat_ve'::text,'max_seats_per_booking'::text,'so_ghe_toi_da'::text), ('soat_ve'::text,'checkin_open_minutes_before'::text,'mo_truoc_phut'::text)) a(group_key, key, field) ON (((cau_hinh_he_thong.khoa)::text = a.group_key)))
UNION ALL
 SELECT 'cancel_before_hours'::character varying AS key,
    to_jsonb((((cau_hinh_he_thong.gia_tri ->> 'truoc_gio_chieu_phut'::text))::numeric / (60)::numeric)) AS value,
    cau_hinh_he_thong.mo_ta AS description,
    cau_hinh_he_thong.updated_by,
    cau_hinh_he_thong.created_at,
    cau_hinh_he_thong.updated_at
   FROM public.cau_hinh_he_thong
  WHERE ((cau_hinh_he_thong.khoa)::text = 'hoan_ve'::text);


--
-- Name: tep_tin_ma_tep_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.tep_tin ALTER COLUMN ma_tep ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.tep_tin_ma_tep_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: ticket_types; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ticket_types (
    id bigint NOT NULL,
    code text NOT NULL,
    name character varying(50) NOT NULL,
    requires_verification boolean DEFAULT false NOT NULL,
    online_allowed boolean DEFAULT true NOT NULL,
    min_age smallint,
    max_age smallint,
    is_active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ticket_types_check CHECK (((min_age >= 0) AND (max_age >= 0) AND (min_age <= max_age))),
    CONSTRAINT ticket_types_code_check CHECK ((code = ANY (ARRAY['ADULT'::text, 'U22'::text, 'STUDENT'::text, 'CHILD'::text, 'SENIOR'::text])))
);


--
-- Name: ticket_types_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.ticket_types ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.ticket_types_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: ve_dien_tu; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ve_dien_tu (
    ma_ve bigint NOT NULL,
    so_ve character varying(25) NOT NULL,
    ma_don bigint NOT NULL,
    ma_suat bigint NOT NULL,
    ma_ghe integer NOT NULL,
    loai_ghe character varying(10) NOT NULL,
    gia_ve integer NOT NULL,
    ma_qr uuid DEFAULT gen_random_uuid() NOT NULL,
    ma_tep_qr bigint,
    trang_thai character varying(15) DEFAULT 'CHUA_SU_DUNG'::character varying NOT NULL,
    so_lan_in smallint DEFAULT 0 NOT NULL,
    thoi_gian_soat timestamp with time zone,
    ma_nguoi_soat bigint,
    ngay_phat_hanh timestamp with time zone DEFAULT now() NOT NULL,
    ticket_type_id bigint,
    requires_verification boolean DEFAULT false NOT NULL,
    verified_at timestamp with time zone,
    verified_by bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ve_dien_tu_check CHECK ((((trang_thai)::text = 'DA_SOAT'::text) = (thoi_gian_soat IS NOT NULL))),
    CONSTRAINT ve_dien_tu_gia_ve_check CHECK ((gia_ve >= 0)),
    CONSTRAINT ve_dien_tu_trang_thai_check CHECK ((trang_thai IN ('CHUA_SU_DUNG', 'DA_SOAT', 'DA_HUY')))
);


--
-- Name: tickets; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.tickets AS
 SELECT ma_ve AS id,
    ma_don AS booking_id,
    ma_suat AS showtime_id,
    ma_ghe AS seat_id,
    ticket_type_id,
    so_ve AS ticket_code,
    ma_qr AS qr_token,
    gia_ve AS price,
        CASE trang_thai
            WHEN 'CHUA_SU_DUNG'::text THEN 'VALID'::text
            WHEN 'DA_SOAT'::text THEN 'USED'::text
            ELSE 'CANCELLED'::text
        END AS status,
    requires_verification,
    verified_at,
    verified_by,
    thoi_gian_soat AS checked_in_at,
    ma_nguoi_soat AS checked_in_by,
    ngay_phat_hanh AS created_at,
    updated_at
   FROM public.ve_dien_tu;


--
-- Name: users; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.users AS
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
    u.updated_at
   FROM ((public.nguoi_dung u
     JOIN public.vai_tro r USING (ma_vai_tro))
     LEFT JOIN public.tep_tin t ON ((t.ma_tep = u.ma_tep_anh_dai_dien)));


--
-- Name: v_doanh_thu_don; Type: VIEW; Schema: public; Owner: -
--

-- Doanh thu theo đơn, trừ khoản hoàn đã xác nhận.
CREATE VIEW public.v_doanh_thu_don AS
 SELECT d.ma_don,
    d.so_don,
    d.ma_dat_cho,
    d.kenh_ban,
    d.ma_ca,
    ((d.ngay_thanh_toan AT TIME ZONE 'Asia/Ho_Chi_Minh'::text))::date AS ngay_ban,
    ((s.gio_bat_dau AT TIME ZONE 'Asia/Ho_Chi_Minh'::text))::date AS ngay_chieu,
    r.ma_rap,
    r.ten_rap,
    s.ma_suat,
    s.ma_phim,
    p.ten_phim,
    s.ma_dinh_dang,
    dd.ten_dinh_dang,
    tt.phuong_thuc,
    ( SELECT count(*) AS count
           FROM public.ve_dien_tu v
          WHERE (v.ma_don = d.ma_don)) AS so_ve,
    d.tien_ve,
    d.tien_combo,
    d.so_tien_giam,
    d.tong_tien,
    COALESCE(h.so_tien, 0) AS tien_hoan,
    (d.tong_tien - COALESCE(h.so_tien, 0)) AS doanh_thu_thuan,
    d.trang_thai
   FROM (((((((public.don_dat_ve d
     JOIN public.suat_chieu s ON ((s.ma_suat = d.ma_suat)))
     JOIN public.phim p ON ((p.ma_phim = s.ma_phim)))
     JOIN public.dinh_dang_chieu dd ON ((dd.ma_dinh_dang = s.ma_dinh_dang)))
     JOIN public.phong_chieu pc ON ((pc.ma_phong = s.ma_phong)))
     JOIN public.rap_chieu_phim r ON ((r.ma_rap = pc.ma_rap)))
     LEFT JOIN public.giao_dich_thanh_toan tt ON (((tt.ma_don = d.ma_don) AND ((tt.loai_giao_dich)::text = 'THANH_TOAN'::text) AND ((tt.trang_thai)::text = 'THANH_CONG'::text))))
     LEFT JOIN public.giao_dich_thanh_toan h ON (((h.ma_don = d.ma_don) AND ((h.loai_giao_dich)::text = 'HOAN_TIEN'::text) AND ((h.trang_thai)::text = 'THANH_CONG'::text))))
  WHERE (d.trang_thai IN ('DA_THANH_TOAN', 'DA_HOAN_TIEN'));


--
-- Name: v_doi_soat_ca; Type: VIEW; Schema: public; Owner: -
--

-- Đối soát tiền và vé cho ca bán tại quầy.
CREATE VIEW public.v_doi_soat_ca AS
SELECT
    NULL::bigint AS ma_ca,
    NULL::character varying(30) AS so_bien_ban,
    NULL::bigint AS ma_nhan_vien,
    NULL::smallint AS ma_rap,
    NULL::character varying(20) AS quay,
    NULL::character varying(10) AS ten_ca,
    NULL::character varying(10) AS trang_thai,
    NULL::integer AS tien_dau_ca,
    NULL::bigint AS so_ve,
    NULL::bigint AS so_combo,
    NULL::bigint AS tong_thu,
    NULL::bigint AS tien_mat_trong_ket;


--
-- Name: v_lich_chieu; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_lich_chieu AS
SELECT
    NULL::bigint AS ma_suat,
    NULL::timestamp with time zone AS gio_bat_dau,
    NULL::timestamp with time zone AS gio_ket_thuc,
    NULL::character varying(10) AS trang_thai,
    NULL::integer AS gia_thuong,
    NULL::integer AS gia_vip,
    NULL::integer AS gia_sweetbox,
    NULL::integer AS ma_phim,
    NULL::character varying(200) AS ten_phim,
    NULL::character varying(200) AS slug,
    NULL::smallint AS thoi_luong,
    NULL::character varying(3) AS phan_loai_tuoi,
    NULL::smallint AS ma_dinh_dang,
    NULL::character varying(20) AS dinh_dang,
    NULL::character varying(50) AS ten_dinh_dang,
    NULL::integer AS ma_phong,
    NULL::character varying(30) AS ten_phong,
    NULL::character varying(20) AS loai_phong,
    NULL::smallint AS ma_rap,
    NULL::character varying(10) AS ma_code_rap,
    NULL::character varying(100) AS ten_rap,
    NULL::date AS ngay_chieu,
    NULL::bigint AS tong_ghe,
    NULL::bigint AS ghe_da_ban,
    NULL::bigint AS ghe_trong;


--
-- Name: v_so_do_ghe_suat; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_so_do_ghe_suat AS
 SELECT gs.ma_suat,
    gs.ma_ghe,
    g.ten_ghe,
    g.hang_ghe,
    g.so_ghe,
    g.loai_ghe,
    gs.gia_ban,
        CASE
            WHEN (((gs.trang_thai)::text = 'DANG_GIU'::text) AND (gs.han_giu_ghe < now())) THEN 'TRONG'::character varying
            ELSE gs.trang_thai
        END AS trang_thai,
        CASE
            WHEN (((gs.trang_thai)::text = 'DANG_GIU'::text) AND (gs.han_giu_ghe >= now())) THEN gs.ma_don_giu
            ELSE NULL::bigint
        END AS ma_don_giu,
        CASE
            WHEN (((gs.trang_thai)::text = 'DANG_GIU'::text) AND (gs.han_giu_ghe >= now())) THEN gs.han_giu_ghe
            ELSE NULL::timestamp with time zone
        END AS han_giu_ghe
   FROM (public.ghe_theo_suat gs
     JOIN public.ghe g USING (ma_ghe));


--
-- Name: v_trang_thai_hoan; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_trang_thai_hoan AS
 SELECT b.id AS booking_id,
    b.status AS booking_status,
    r.id AS refund_id,
    r.amount,
    r.status AS refund_status,
        CASE
            WHEN (r.status = 'DONE'::text) THEN 'Đã hoàn tiền'::text
            WHEN (r.status = 'FAILED'::text) THEN 'Đang đối soát'::text
            WHEN (r.id IS NOT NULL) THEN 'Đang hoàn tiền'::text
            ELSE NULL::text
        END AS nhan_hoan
   FROM (public.bookings b
     LEFT JOIN public.refunds r ON ((r.booking_id = b.id)));


--
-- Name: v_ve_cua_toi; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_ve_cua_toi AS
SELECT
    NULL::bigint AS ma_don,
    NULL::character varying(20) AS ma_dat_cho,
    NULL::character varying(20) AS so_don,
    NULL::bigint AS ma_nguoi_dung,
    NULL::character varying(15) AS trang_thai_don,
    NULL::integer AS tong_tien,
    NULL::bigint AS ma_suat,
    NULL::timestamp with time zone AS gio_bat_dau,
    NULL::character varying(200) AS ten_phim,
    NULL::character varying(3) AS phan_loai_tuoi,
    NULL::character varying(50) AS ten_dinh_dang,
    NULL::character varying(100) AS ten_rap,
    NULL::character varying(30) AS ten_phong,
    NULL::text AS ds_ghe,
    NULL::bigint AS so_ve,
    NULL::jsonb AS ve,
    NULL::integer AS tien_da_hoan,
    NULL::character varying(12) AS trang_thai_yeu_cau_huy,
    NULL::text AS nhom,
    NULL::text AS refund_status;


--
-- Name: vai_tro_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.vai_tro ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.vai_tro_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: ve_dien_tu_ma_ve_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.ve_dien_tu ALTER COLUMN ma_ve ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.ve_dien_tu_ma_ve_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: voucher_redemptions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.voucher_redemptions (
    id bigint NOT NULL,
    voucher_id bigint NOT NULL,
    booking_id bigint NOT NULL,
    amount numeric(12,0) NOT NULL,
    redeemed_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT voucher_redemptions_amount_check CHECK ((amount > (0)::numeric))
);


--
-- Name: voucher_redemptions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.voucher_redemptions ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.voucher_redemptions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: vouchers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vouchers (
    id bigint NOT NULL,
    code character varying(30) NOT NULL,
    kind text NOT NULL,
    initial_value numeric(12,0) NOT NULL,
    balance numeric(12,0) NOT NULL,
    owner_user_id bigint,
    expires_at timestamp with time zone NOT NULL,
    status text DEFAULT 'ACTIVE'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT vouchers_check CHECK (((balance >= (0)::numeric) AND (balance <= initial_value))),
    CONSTRAINT vouchers_initial_value_check CHECK ((initial_value > (0)::numeric)),
    CONSTRAINT vouchers_kind_check CHECK ((kind = ANY (ARRAY['PROMO'::text, 'GIFT'::text]))),
    CONSTRAINT vouchers_status_check CHECK ((status = ANY (ARRAY['ACTIVE'::text, 'USED_UP'::text, 'EXPIRED'::text, 'DISABLED'::text])))
);


--
-- Name: vouchers_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.vouchers ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.vouchers_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: yeu_cau_huy_ve_ma_yeu_cau_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.yeu_cau_huy_ve ALTER COLUMN ma_yeu_cau ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.yeu_cau_huy_ve_ma_yeu_cau_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: audit_logs audit_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_pkey PRIMARY KEY (id);


--
-- Name: banners banners_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.banners
    ADD CONSTRAINT banners_pkey PRIMARY KEY (id);


--
-- Name: ca_lam ca_lam_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ca_lam
    ADD CONSTRAINT ca_lam_pkey PRIMARY KEY (ma_ca);


--
-- Name: ca_lam ca_lam_so_bien_ban_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ca_lam
    ADD CONSTRAINT ca_lam_so_bien_ban_key UNIQUE (so_bien_ban);


--
-- Name: cau_hinh_he_thong cau_hinh_he_thong_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cau_hinh_he_thong
    ADD CONSTRAINT cau_hinh_he_thong_pkey PRIMARY KEY (khoa);


--
-- Name: chi_tiet_combo chi_tiet_combo_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chi_tiet_combo
    ADD CONSTRAINT chi_tiet_combo_pkey PRIMARY KEY (ma_don, ma_san_pham);


--
-- Name: cities cities_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cities
    ADD CONSTRAINT cities_name_key UNIQUE (name);


--
-- Name: cities cities_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cities
    ADD CONSTRAINT cities_pkey PRIMARY KEY (id);


--
-- Name: combo_items combo_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.combo_items
    ADD CONSTRAINT combo_items_pkey PRIMARY KEY (combo_id, item_id);


--
-- Name: customer_verifications customer_verifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customer_verifications
    ADD CONSTRAINT customer_verifications_pkey PRIMARY KEY (id);


--
-- Name: dinh_dang_chieu dinh_dang_chieu_ky_hieu_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dinh_dang_chieu
    ADD CONSTRAINT dinh_dang_chieu_ky_hieu_key UNIQUE (ky_hieu);


--
-- Name: dinh_dang_chieu dinh_dang_chieu_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dinh_dang_chieu
    ADD CONSTRAINT dinh_dang_chieu_pkey PRIMARY KEY (ma_dinh_dang);


--
-- Name: don_dat_ve don_dat_ve_ma_dat_cho_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.don_dat_ve
    ADD CONSTRAINT don_dat_ve_ma_dat_cho_key UNIQUE (ma_dat_cho);


--
-- Name: don_dat_ve don_dat_ve_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.don_dat_ve
    ADD CONSTRAINT don_dat_ve_pkey PRIMARY KEY (ma_don);


--
-- Name: don_dat_ve don_dat_ve_so_don_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.don_dat_ve
    ADD CONSTRAINT don_dat_ve_so_don_key UNIQUE (so_don);


--
-- Name: suat_chieu ex_suat_chieu_trung_phong; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suat_chieu
    ADD CONSTRAINT ex_suat_chieu_trung_phong EXCLUDE USING gist (ma_phong WITH =, tstzrange(gio_bat_dau, gio_don_xong, '[)'::text) WITH &&) WHERE (((trang_thai)::text <> 'DA_HUY'::text));


--
-- Name: genres genres_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.genres
    ADD CONSTRAINT genres_name_key UNIQUE (name);


--
-- Name: genres genres_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.genres
    ADD CONSTRAINT genres_pkey PRIMARY KEY (id);


--
-- Name: ghe ghe_ma_phong_hang_ghe_so_ghe_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ghe
    ADD CONSTRAINT ghe_ma_phong_hang_ghe_so_ghe_key UNIQUE (ma_phong, hang_ghe, so_ghe);


--
-- Name: ghe ghe_pair_seat_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ghe
    ADD CONSTRAINT ghe_pair_seat_id_key UNIQUE (pair_seat_id);


--
-- Name: ghe ghe_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ghe
    ADD CONSTRAINT ghe_pkey PRIMARY KEY (ma_ghe);


--
-- Name: ghe_theo_suat ghe_theo_suat_ma_suat_ma_ghe_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ghe_theo_suat
    ADD CONSTRAINT ghe_theo_suat_ma_suat_ma_ghe_key UNIQUE (ma_suat, ma_ghe);


--
-- Name: ghe_theo_suat ghe_theo_suat_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ghe_theo_suat
    ADD CONSTRAINT ghe_theo_suat_pkey PRIMARY KEY (ma_ghe_suat);


--
-- Name: giao_dich_thanh_toan giao_dich_thanh_toan_ma_don_ma_giao_dich_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.giao_dich_thanh_toan
    ADD CONSTRAINT giao_dich_thanh_toan_ma_don_ma_giao_dich_key UNIQUE (ma_don, ma_giao_dich);


--
-- Name: giao_dich_thanh_toan giao_dich_thanh_toan_ma_tham_chieu_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.giao_dich_thanh_toan
    ADD CONSTRAINT giao_dich_thanh_toan_ma_tham_chieu_key UNIQUE (ma_tham_chieu);


--
-- Name: giao_dich_thanh_toan giao_dich_thanh_toan_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.giao_dich_thanh_toan
    ADD CONSTRAINT giao_dich_thanh_toan_pkey PRIMARY KEY (ma_giao_dich);


--
-- Name: giao_dich_thanh_toan giao_dich_thanh_toan_provider_provider_txn_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.giao_dich_thanh_toan
    ADD CONSTRAINT giao_dich_thanh_toan_provider_provider_txn_id_key UNIQUE (provider, provider_txn_id);


--
-- Name: holidays holidays_holiday_date_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.holidays
    ADD CONSTRAINT holidays_holiday_date_key UNIQUE (holiday_date);


--
-- Name: holidays holidays_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.holidays
    ADD CONSTRAINT holidays_pkey PRIMARY KEY (id);


--
-- Name: khieu_nai khieu_nai_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.khieu_nai
    ADD CONSTRAINT khieu_nai_pkey PRIMARY KEY (ma_khieu_nai);


--
-- Name: khieu_nai khieu_nai_so_khieu_nai_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.khieu_nai
    ADD CONSTRAINT khieu_nai_so_khieu_nai_key UNIQUE (so_khieu_nai);


--
-- Name: khieu_nai_tep khieu_nai_tep_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.khieu_nai_tep
    ADD CONSTRAINT khieu_nai_tep_pkey PRIMARY KEY (ma_khieu_nai, ma_tep);


--
-- Name: khuyen_mai khuyen_mai_ma_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.khuyen_mai
    ADD CONSTRAINT khuyen_mai_ma_code_key UNIQUE (ma_code);


--
-- Name: khuyen_mai khuyen_mai_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.khuyen_mai
    ADD CONSTRAINT khuyen_mai_pkey PRIMARY KEY (ma_km);


--
-- Name: lich_su_diem lich_su_diem_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lich_su_diem
    ADD CONSTRAINT lich_su_diem_pkey PRIMARY KEY (ma_lich_su);


--
-- Name: membership_tiers membership_tiers_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.membership_tiers
    ADD CONSTRAINT membership_tiers_name_key UNIQUE (name);


--
-- Name: membership_tiers membership_tiers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.membership_tiers
    ADD CONSTRAINT membership_tiers_pkey PRIMARY KEY (id);


--
-- Name: membership_tiers membership_tiers_sort_order_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.membership_tiers
    ADD CONSTRAINT membership_tiers_sort_order_key UNIQUE (sort_order);


--
-- Name: movie_genres movie_genres_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.movie_genres
    ADD CONSTRAINT movie_genres_pkey PRIMARY KEY (movie_id, genre_id);


--
-- Name: movie_people movie_people_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.movie_people
    ADD CONSTRAINT movie_people_pkey PRIMARY KEY (movie_id, person_id, role);


--
-- Name: news news_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.news
    ADD CONSTRAINT news_pkey PRIMARY KEY (id);


--
-- Name: news news_slug_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.news
    ADD CONSTRAINT news_slug_key UNIQUE (slug);


--
-- Name: nguoi_dung nguoi_dung_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nguoi_dung
    ADD CONSTRAINT nguoi_dung_email_key UNIQUE (email);


--
-- Name: nguoi_dung nguoi_dung_ma_the_tv_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nguoi_dung
    ADD CONSTRAINT nguoi_dung_ma_the_tv_key UNIQUE (ma_the_tv);


--
-- Name: nguoi_dung nguoi_dung_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nguoi_dung
    ADD CONSTRAINT nguoi_dung_pkey PRIMARY KEY (ma_nguoi_dung);


--
-- Name: nguoi_dung nguoi_dung_so_dien_thoai_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nguoi_dung
    ADD CONSTRAINT nguoi_dung_so_dien_thoai_key UNIQUE (so_dien_thoai);


--
-- Name: notification_preferences notification_preferences_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_preferences
    ADD CONSTRAINT notification_preferences_pkey PRIMARY KEY (id);


--
-- Name: notification_preferences notification_preferences_user_id_type_channel_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_preferences
    ADD CONSTRAINT notification_preferences_user_id_type_channel_key UNIQUE (user_id, type, channel);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);


--
-- Name: otp_codes otp_codes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.otp_codes
    ADD CONSTRAINT otp_codes_pkey PRIMARY KEY (id);


--
-- Name: payment_webhooks payment_webhooks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_webhooks
    ADD CONSTRAINT payment_webhooks_pkey PRIMARY KEY (id);


--
-- Name: people people_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.people
    ADD CONSTRAINT people_pkey PRIMARY KEY (id);


--
-- Name: phan_cong_nv phan_cong_nv_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.phan_cong_nv
    ADD CONSTRAINT phan_cong_nv_pkey PRIMARY KEY (ma_nguoi_dung, ma_rap);


--
-- Name: phim_dinh_dang phim_dinh_dang_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.phim_dinh_dang
    ADD CONSTRAINT phim_dinh_dang_pkey PRIMARY KEY (ma_phim, ma_dinh_dang);


--
-- Name: phim phim_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.phim
    ADD CONSTRAINT phim_pkey PRIMARY KEY (ma_phim);


--
-- Name: phim phim_slug_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.phim
    ADD CONSTRAINT phim_slug_key UNIQUE (slug);


--
-- Name: phong_chieu phong_chieu_ma_rap_ten_phong_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.phong_chieu
    ADD CONSTRAINT phong_chieu_ma_rap_ten_phong_key UNIQUE (ma_rap, ten_phong);


--
-- Name: phong_chieu phong_chieu_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.phong_chieu
    ADD CONSTRAINT phong_chieu_pkey PRIMARY KEY (ma_phong);


--
-- Name: price_rules price_rules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.price_rules
    ADD CONSTRAINT price_rules_pkey PRIMARY KEY (id);


--
-- Name: promotion_usages promotion_usages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotion_usages
    ADD CONSTRAINT promotion_usages_pkey PRIMARY KEY (id);


--
-- Name: promotion_usages promotion_usages_promotion_id_booking_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotion_usages
    ADD CONSTRAINT promotion_usages_promotion_id_booking_id_key UNIQUE (promotion_id, booking_id);


--
-- Name: rap_chieu_phim rap_chieu_phim_ma_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rap_chieu_phim
    ADD CONSTRAINT rap_chieu_phim_ma_code_key UNIQUE (ma_code);


--
-- Name: rap_chieu_phim rap_chieu_phim_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rap_chieu_phim
    ADD CONSTRAINT rap_chieu_phim_pkey PRIMARY KEY (ma_rap);


--
-- Name: refunds refunds_payment_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_payment_id_key UNIQUE (payment_id);


--
-- Name: refunds refunds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_pkey PRIMARY KEY (id);


--
-- Name: refunds refunds_provider_refund_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_provider_refund_id_key UNIQUE (provider_refund_id);


--
-- Name: reviews reviews_movie_id_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_movie_id_user_id_key UNIQUE (movie_id, user_id);


--
-- Name: reviews reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_pkey PRIMARY KEY (id);


--
-- Name: san_pham_ban_kem san_pham_ban_kem_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.san_pham_ban_kem
    ADD CONSTRAINT san_pham_ban_kem_pkey PRIMARY KEY (ma_san_pham);


--
-- Name: saved_payment_methods saved_payment_methods_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saved_payment_methods
    ADD CONSTRAINT saved_payment_methods_pkey PRIMARY KEY (id);


--
-- Name: seat_types seat_types_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seat_types
    ADD CONSTRAINT seat_types_code_key UNIQUE (code);


--
-- Name: seat_types seat_types_legacy_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seat_types
    ADD CONSTRAINT seat_types_legacy_code_key UNIQUE (legacy_code);


--
-- Name: seat_types seat_types_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seat_types
    ADD CONSTRAINT seat_types_pkey PRIMARY KEY (id);


--
-- Name: social_accounts social_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.social_accounts
    ADD CONSTRAINT social_accounts_pkey PRIMARY KEY (id);


--
-- Name: social_accounts social_accounts_provider_provider_uid_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.social_accounts
    ADD CONSTRAINT social_accounts_provider_provider_uid_key UNIQUE (provider, provider_uid);


--
-- Name: suat_chieu suat_chieu_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suat_chieu
    ADD CONSTRAINT suat_chieu_pkey PRIMARY KEY (ma_suat);


--
-- Name: tep_tin tep_tin_bucket_object_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tep_tin
    ADD CONSTRAINT tep_tin_bucket_object_key_key UNIQUE (bucket, object_key);


--
-- Name: tep_tin tep_tin_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tep_tin
    ADD CONSTRAINT tep_tin_pkey PRIMARY KEY (ma_tep);


--
-- Name: ticket_types ticket_types_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ticket_types
    ADD CONSTRAINT ticket_types_code_key UNIQUE (code);


--
-- Name: ticket_types ticket_types_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ticket_types
    ADD CONSTRAINT ticket_types_pkey PRIMARY KEY (id);


--
-- Name: vai_tro vai_tro_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vai_tro
    ADD CONSTRAINT vai_tro_id_key UNIQUE (id);


--
-- Name: vai_tro vai_tro_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vai_tro
    ADD CONSTRAINT vai_tro_pkey PRIMARY KEY (ma_vai_tro);


--
-- Name: ve_dien_tu ve_dien_tu_ma_qr_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ve_dien_tu
    ADD CONSTRAINT ve_dien_tu_ma_qr_key UNIQUE (ma_qr);


--
-- Name: ve_dien_tu ve_dien_tu_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ve_dien_tu
    ADD CONSTRAINT ve_dien_tu_pkey PRIMARY KEY (ma_ve);


--
-- Name: ve_dien_tu ve_dien_tu_so_ve_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ve_dien_tu
    ADD CONSTRAINT ve_dien_tu_so_ve_key UNIQUE (so_ve);


--
-- Name: voucher_redemptions voucher_redemptions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.voucher_redemptions
    ADD CONSTRAINT voucher_redemptions_pkey PRIMARY KEY (id);


--
-- Name: voucher_redemptions voucher_redemptions_voucher_id_booking_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.voucher_redemptions
    ADD CONSTRAINT voucher_redemptions_voucher_id_booking_id_key UNIQUE (voucher_id, booking_id);


--
-- Name: vouchers vouchers_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vouchers
    ADD CONSTRAINT vouchers_code_key UNIQUE (code);


--
-- Name: vouchers vouchers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vouchers
    ADD CONSTRAINT vouchers_pkey PRIMARY KEY (id);


--
-- Name: yeu_cau_huy_ve yeu_cau_huy_ve_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.yeu_cau_huy_ve
    ADD CONSTRAINT yeu_cau_huy_ve_pkey PRIMARY KEY (ma_yeu_cau);


--
-- Name: yeu_cau_huy_ve yeu_cau_huy_ve_so_yeu_cau_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.yeu_cau_huy_ve
    ADD CONSTRAINT yeu_cau_huy_ve_so_yeu_cau_key UNIQUE (so_yeu_cau);


--
-- Name: audit_logs_actor_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_logs_actor_id_idx ON public.audit_logs USING btree (actor_id);


--
-- Name: chi_tiet_combo_claimed_by_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX chi_tiet_combo_claimed_by_idx ON public.chi_tiet_combo USING btree (claimed_by);


--
-- Name: chi_tiet_combo_ma_san_pham_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX chi_tiet_combo_ma_san_pham_idx ON public.chi_tiet_combo USING btree (ma_san_pham);


--
-- Name: combo_items_item_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX combo_items_item_id_idx ON public.combo_items USING btree (item_id);


--
-- Name: customer_verifications_ticket_type_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX customer_verifications_ticket_type_id_idx ON public.customer_verifications USING btree (ticket_type_id);


--
-- Name: customer_verifications_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX customer_verifications_user_id_idx ON public.customer_verifications USING btree (user_id);


--
-- Name: customer_verifications_verified_by_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX customer_verifications_verified_by_idx ON public.customer_verifications USING btree (verified_by);


--
-- Name: don_dat_ve_ma_ca_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX don_dat_ve_ma_ca_idx ON public.don_dat_ve USING btree (ma_ca);


--
-- Name: don_dat_ve_ma_km_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX don_dat_ve_ma_km_idx ON public.don_dat_ve USING btree (ma_km);


--
-- Name: don_dat_ve_ma_nhan_vien_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX don_dat_ve_ma_nhan_vien_idx ON public.don_dat_ve USING btree (ma_nhan_vien);


--
-- Name: don_dat_ve_voucher_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX don_dat_ve_voucher_id_idx ON public.don_dat_ve USING btree (voucher_id);


--
-- Name: ghe_loai_ghe_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ghe_loai_ghe_idx ON public.ghe USING btree (loai_ghe);


--
-- Name: ghe_theo_suat_ma_don_giu_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ghe_theo_suat_ma_don_giu_idx ON public.ghe_theo_suat USING btree (ma_don_giu);


--
-- Name: ghe_theo_suat_ma_ghe_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ghe_theo_suat_ma_ghe_idx ON public.ghe_theo_suat USING btree (ma_ghe);


--
-- Name: ghe_theo_suat_ticket_type_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ghe_theo_suat_ticket_type_id_idx ON public.ghe_theo_suat USING btree (ticket_type_id);


--
-- Name: ix_audit_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_audit_created ON public.audit_logs USING btree (created_at);


--
-- Name: ix_audit_entity; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_audit_entity ON public.audit_logs USING btree (entity_type, entity_id);


--
-- Name: ix_don_ca; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_don_ca ON public.don_dat_ve USING btree (ma_ca) WHERE (ma_ca IS NOT NULL);


--
-- Name: ix_don_cho_tt; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_don_cho_tt ON public.don_dat_ve USING btree (han_thanh_toan) WHERE ((trang_thai)::text = 'CHO_THANH_TOAN'::text);


--
-- Name: ix_don_nguoi_dung; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_don_nguoi_dung ON public.don_dat_ve USING btree (ma_nguoi_dung, ngay_dat DESC);


--
-- Name: ix_don_suat; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_don_suat ON public.don_dat_ve USING btree (ma_suat);


--
-- Name: ix_gd_don; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_gd_don ON public.giao_dich_thanh_toan USING btree (ma_don);


--
-- Name: ix_ghe_suat_don; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ghe_suat_don ON public.ghe_theo_suat USING btree (ma_don_giu) WHERE (ma_don_giu IS NOT NULL);


--
-- Name: ix_ghe_suat_het_han; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ghe_suat_het_han ON public.ghe_theo_suat USING btree (han_giu_ghe) WHERE ((trang_thai)::text = 'DANG_GIU'::text);


--
-- Name: ix_guest_phone; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_guest_phone ON public.don_dat_ve USING btree (so_dien_thoai_lien_he);


--
-- Name: ix_kn_rap_trang_thai; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_kn_rap_trang_thai ON public.khieu_nai USING btree (ma_rap, trang_thai, ngay_gui DESC);


--
-- Name: ix_lsd_nguoi_dung; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_lsd_nguoi_dung ON public.lich_su_diem USING btree (ma_nguoi_dung, ngay_tao DESC);


--
-- Name: ix_movie_title; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_movie_title ON public.phim USING gin (to_tsvector('simple'::regconfig, (ten_phim)::text));


--
-- Name: ix_notification_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_notification_user ON public.notifications USING btree (user_id, is_read, created_at DESC);


--
-- Name: ix_otp_target; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_otp_target ON public.otp_codes USING btree (target, purpose, expires_at);


--
-- Name: ix_refund_queue; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_refund_queue ON public.refunds USING btree (status, id);


--
-- Name: ix_room_schedule; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_room_schedule ON public.suat_chieu USING btree (ma_phong, gio_bat_dau);


--
-- Name: ix_rule_lookup; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_rule_lookup ON public.price_rules USING btree (cinema_id, ticket_type_id, valid_from);


--
-- Name: ix_show_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_show_status ON public.ghe_theo_suat USING btree (ma_suat, trang_thai);


--
-- Name: ix_suat_chieu_ngay; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_suat_chieu_ngay ON public.suat_chieu USING btree (gio_bat_dau);


--
-- Name: ix_suat_chieu_phim; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_suat_chieu_phim ON public.suat_chieu USING btree (ma_phim, gio_bat_dau);


--
-- Name: ix_ve_don; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ve_don ON public.ve_dien_tu USING btree (ma_don);


--
-- Name: ix_webhook_received; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_webhook_received ON public.payment_webhooks USING btree (processed, received_at);


--
-- Name: ix_webhook_ref; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_webhook_ref ON public.payment_webhooks USING btree (merchant_txn_ref);


--
-- Name: khieu_nai_ma_don_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX khieu_nai_ma_don_idx ON public.khieu_nai USING btree (ma_don);


--
-- Name: khieu_nai_ma_nguoi_dung_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX khieu_nai_ma_nguoi_dung_idx ON public.khieu_nai USING btree (ma_nguoi_dung);


--
-- Name: khieu_nai_ma_nguoi_xu_ly_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX khieu_nai_ma_nguoi_xu_ly_idx ON public.khieu_nai USING btree (ma_nguoi_xu_ly);


--
-- Name: khuyen_mai_ma_dinh_dang_ap_dung_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX khuyen_mai_ma_dinh_dang_ap_dung_idx ON public.khuyen_mai USING btree (ma_dinh_dang_ap_dung);


--
-- Name: khuyen_mai_ma_rap_ap_dung_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX khuyen_mai_ma_rap_ap_dung_idx ON public.khuyen_mai USING btree (ma_rap_ap_dung);


--
-- Name: lich_su_diem_ma_don_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX lich_su_diem_ma_don_idx ON public.lich_su_diem USING btree (ma_don);


--
-- Name: movie_genres_genre_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX movie_genres_genre_id_idx ON public.movie_genres USING btree (genre_id);


--
-- Name: movie_people_person_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX movie_people_person_id_idx ON public.movie_people USING btree (person_id);


--
-- Name: news_author_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX news_author_id_idx ON public.news USING btree (author_id);


--
-- Name: nguoi_dung_ma_rap_yeu_thich_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX nguoi_dung_ma_rap_yeu_thich_idx ON public.nguoi_dung USING btree (ma_rap_yeu_thich);


--
-- Name: nguoi_dung_ma_tep_anh_dai_dien_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX nguoi_dung_ma_tep_anh_dai_dien_idx ON public.nguoi_dung USING btree (ma_tep_anh_dai_dien);


--
-- Name: nguoi_dung_ma_vai_tro_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX nguoi_dung_ma_vai_tro_idx ON public.nguoi_dung USING btree (ma_vai_tro);


--
-- Name: nguoi_dung_membership_tier_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX nguoi_dung_membership_tier_id_idx ON public.nguoi_dung USING btree (membership_tier_id);


--
-- Name: notifications_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notifications_user_id_idx ON public.notifications USING btree (user_id);


--
-- Name: phan_cong_nv_ma_rap_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX phan_cong_nv_ma_rap_idx ON public.phan_cong_nv USING btree (ma_rap);


--
-- Name: phim_ma_tep_banner_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX phim_ma_tep_banner_idx ON public.phim USING btree (ma_tep_banner);


--
-- Name: phim_ma_tep_poster_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX phim_ma_tep_poster_idx ON public.phim USING btree (ma_tep_poster);


--
-- Name: price_rules_format_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX price_rules_format_id_idx ON public.price_rules USING btree (format_id);


--
-- Name: price_rules_seat_type_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX price_rules_seat_type_id_idx ON public.price_rules USING btree (seat_type_id);


--
-- Name: price_rules_ticket_type_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX price_rules_ticket_type_id_idx ON public.price_rules USING btree (ticket_type_id);


--
-- Name: promotion_usages_booking_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX promotion_usages_booking_id_idx ON public.promotion_usages USING btree (booking_id);


--
-- Name: promotion_usages_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX promotion_usages_user_id_idx ON public.promotion_usages USING btree (user_id);


--
-- Name: rap_chieu_phim_city_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX rap_chieu_phim_city_id_idx ON public.rap_chieu_phim USING btree (city_id);


--
-- Name: refunds_booking_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX refunds_booking_id_idx ON public.refunds USING btree (booking_id);


--
-- Name: refunds_booking_id_idx1; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX refunds_booking_id_idx1 ON public.refunds USING btree (booking_id);


--
-- Name: refunds_processed_by_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX refunds_processed_by_idx ON public.refunds USING btree (processed_by);


--
-- Name: reviews_booking_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reviews_booking_id_idx ON public.reviews USING btree (booking_id);


--
-- Name: reviews_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reviews_user_id_idx ON public.reviews USING btree (user_id);


--
-- Name: san_pham_ban_kem_cinema_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX san_pham_ban_kem_cinema_id_idx ON public.san_pham_ban_kem USING btree (cinema_id);


--
-- Name: san_pham_ban_kem_ma_tep_anh_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX san_pham_ban_kem_ma_tep_anh_idx ON public.san_pham_ban_kem USING btree (ma_tep_anh);


--
-- Name: saved_payment_methods_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX saved_payment_methods_user_id_idx ON public.saved_payment_methods USING btree (user_id);


--
-- Name: social_accounts_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX social_accounts_user_id_idx ON public.social_accounts USING btree (user_id);


--
-- Name: suat_chieu_ma_dinh_dang_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX suat_chieu_ma_dinh_dang_idx ON public.suat_chieu USING btree (ma_dinh_dang);


--
-- Name: suat_chieu_ma_nguoi_tao_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX suat_chieu_ma_nguoi_tao_idx ON public.suat_chieu USING btree (ma_nguoi_tao);


--
-- Name: uq_booking_pending_session; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_booking_pending_session ON public.don_dat_ve USING btree (session_id) WHERE ((trang_thai)::text = 'CHO_THANH_TOAN'::text);


--
-- Name: uq_booking_pending_user; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_booking_pending_user ON public.don_dat_ve USING btree (ma_nguoi_dung) WHERE ((trang_thai)::text = 'CHO_THANH_TOAN'::text);


--
-- Name: uq_default_method; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_default_method ON public.saved_payment_methods USING btree (user_id) WHERE is_default;


--
-- Name: uq_users_email; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_users_email ON public.nguoi_dung USING btree (lower((email)::text)) WHERE (email IS NOT NULL);


--
-- Name: ux_ca_mo_theo_nv; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_ca_mo_theo_nv ON public.ca_lam USING btree (ma_nhan_vien) WHERE ((trang_thai)::text = 'DANG_MO'::text);


--
-- Name: ux_ca_mo_theo_quay; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_ca_mo_theo_quay ON public.ca_lam USING btree (ma_rap, quay) WHERE ((trang_thai)::text = 'DANG_MO'::text);


--
-- Name: ux_gd_thanh_cong_moi_don; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_gd_thanh_cong_moi_don ON public.giao_dich_thanh_toan USING btree (ma_don, loai_giao_dich) WHERE ((trang_thai)::text = 'THANH_CONG'::text);


--
-- Name: ux_ve_hieu_luc_ghe_suat; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_ve_hieu_luc_ghe_suat ON public.ve_dien_tu USING btree (ma_suat, ma_ghe) WHERE (trang_thai IN ('CHUA_SU_DUNG', 'DA_SOAT'));


--
-- Name: ux_yc_cho_duyet; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_yc_cho_duyet ON public.yeu_cau_huy_ve USING btree (ma_don) WHERE ((trang_thai)::text = 'CHO_DUYET'::text);


--
-- Name: ve_dien_tu_ma_ghe_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ve_dien_tu_ma_ghe_idx ON public.ve_dien_tu USING btree (ma_ghe);


--
-- Name: ve_dien_tu_ma_nguoi_soat_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ve_dien_tu_ma_nguoi_soat_idx ON public.ve_dien_tu USING btree (ma_nguoi_soat);


--
-- Name: ve_dien_tu_ma_suat_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ve_dien_tu_ma_suat_idx ON public.ve_dien_tu USING btree (ma_suat);


--
-- Name: ve_dien_tu_ma_tep_qr_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ve_dien_tu_ma_tep_qr_idx ON public.ve_dien_tu USING btree (ma_tep_qr);


--
-- Name: ve_dien_tu_ticket_type_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ve_dien_tu_ticket_type_id_idx ON public.ve_dien_tu USING btree (ticket_type_id);


--
-- Name: ve_dien_tu_verified_by_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ve_dien_tu_verified_by_idx ON public.ve_dien_tu USING btree (verified_by);


--
-- Name: voucher_redemptions_booking_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX voucher_redemptions_booking_id_idx ON public.voucher_redemptions USING btree (booking_id);


--
-- Name: vouchers_owner_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX vouchers_owner_user_id_idx ON public.vouchers USING btree (owner_user_id);


--
-- Name: v_doi_soat_ca _RETURN; Type: RULE; Schema: public; Owner: -
--

CREATE OR REPLACE VIEW public.v_doi_soat_ca AS
 SELECT c.ma_ca,
    c.so_bien_ban,
    c.ma_nhan_vien,
    c.ma_rap,
    c.quay,
    c.ten_ca,
    c.trang_thai,
    c.tien_dau_ca,
    count(DISTINCT v.ma_ve) AS so_ve,
    COALESCE(( SELECT sum(ct.so_luong) AS sum
           FROM (public.chi_tiet_combo ct
             JOIN public.don_dat_ve d2 USING (ma_don))
          WHERE ((d2.ma_ca = c.ma_ca) AND (d2.trang_thai IN ('DA_THANH_TOAN', 'DA_HOAN_TIEN')))), (0)::bigint) AS so_combo,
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


--
-- Name: v_lich_chieu _RETURN; Type: RULE; Schema: public; Owner: -
--

CREATE OR REPLACE VIEW public.v_lich_chieu AS
 SELECT s.ma_suat,
    s.gio_bat_dau,
    s.gio_ket_thuc,
    s.trang_thai,
    s.gia_thuong,
    s.gia_vip,
    s.gia_sweetbox,
    p.ma_phim,
    p.ten_phim,
    p.slug,
    p.thoi_luong,
    p.phan_loai_tuoi,
    dd.ma_dinh_dang,
    dd.ky_hieu AS dinh_dang,
    dd.ten_dinh_dang,
    pc.ma_phong,
    pc.ten_phong,
    pc.loai_phong,
    r.ma_rap,
    r.ma_code AS ma_code_rap,
    r.ten_rap,
    ((s.gio_bat_dau AT TIME ZONE 'Asia/Ho_Chi_Minh'::text))::date AS ngay_chieu,
    count(gs.*) FILTER (WHERE ((gs.trang_thai)::text <> 'BAO_TRI'::text)) AS tong_ghe,
    count(gs.*) FILTER (WHERE ((gs.trang_thai)::text = 'DA_BAN'::text)) AS ghe_da_ban,
    count(gs.*) FILTER (WHERE (((gs.trang_thai)::text = 'TRONG'::text) OR (((gs.trang_thai)::text = 'DANG_GIU'::text) AND (gs.han_giu_ghe < now())))) AS ghe_trong
   FROM (((((public.suat_chieu s
     JOIN public.phim p USING (ma_phim))
     JOIN public.dinh_dang_chieu dd USING (ma_dinh_dang))
     JOIN public.phong_chieu pc USING (ma_phong))
     JOIN public.rap_chieu_phim r ON ((r.ma_rap = pc.ma_rap)))
     LEFT JOIN public.ghe_theo_suat gs ON ((gs.ma_suat = s.ma_suat)))
  GROUP BY s.ma_suat, p.ma_phim, dd.ma_dinh_dang, pc.ma_phong, r.ma_rap;


--
-- Name: v_ve_cua_toi _RETURN; Type: RULE; Schema: public; Owner: -
--

CREATE OR REPLACE VIEW public.v_ve_cua_toi AS
 SELECT d.ma_don,
    d.ma_dat_cho,
    d.so_don,
    d.ma_nguoi_dung,
    d.trang_thai AS trang_thai_don,
    d.tong_tien,
    s.ma_suat,
    s.gio_bat_dau,
    p.ten_phim,
    p.phan_loai_tuoi,
    dd.ten_dinh_dang,
    r.ten_rap,
    pc.ten_phong,
    string_agg((g.ten_ghe)::text, ', '::text ORDER BY g.hang_ghe, g.so_ghe) AS ds_ghe,
    count(v.ma_ve) AS so_ve,
    jsonb_agg(jsonb_build_object('so_ve', v.so_ve, 'ghe', g.ten_ghe, 'loai_ghe', v.loai_ghe, 'ma_qr', v.ma_qr, 'trang_thai', v.trang_thai) ORDER BY g.hang_ghe, g.so_ghe) AS ve,
    ( SELECT h.so_tien
           FROM public.giao_dich_thanh_toan h
          WHERE ((h.ma_don = d.ma_don) AND ((h.loai_giao_dich)::text = 'HOAN_TIEN'::text) AND ((h.trang_thai)::text = 'THANH_CONG'::text))) AS tien_da_hoan,
    ( SELECT y.trang_thai
           FROM public.yeu_cau_huy_ve y
          WHERE (y.ma_don = d.ma_don)
          ORDER BY y.ngay_gui DESC
         LIMIT 1) AS trang_thai_yeu_cau_huy,
        CASE
            WHEN (bool_and(((v.trang_thai)::text = 'DA_HUY'::text)) OR ((d.trang_thai)::text = 'DA_HOAN_TIEN'::text)) THEN 'DA_HUY'::text
            WHEN ((s.gio_ket_thuc < now()) OR bool_and(((v.trang_thai)::text = 'DA_SOAT'::text))) THEN 'DA_XEM'::text
            ELSE 'SAP_CHIEU'::text
        END AS nhom,
    ( SELECT refunds.status
           FROM public.refunds
          WHERE ((refunds.booking_id = d.ma_don) AND (refunds.reason_code <> 'LATE_CALLBACK'::text))) AS refund_status
   FROM (((((((public.don_dat_ve d
     JOIN public.ve_dien_tu v USING (ma_don))
     JOIN public.ghe g ON ((g.ma_ghe = v.ma_ghe)))
     JOIN public.suat_chieu s ON ((s.ma_suat = d.ma_suat)))
     JOIN public.phim p ON ((p.ma_phim = s.ma_phim)))
     JOIN public.dinh_dang_chieu dd ON ((dd.ma_dinh_dang = s.ma_dinh_dang)))
     JOIN public.phong_chieu pc ON ((pc.ma_phong = s.ma_phong)))
     JOIN public.rap_chieu_phim r ON ((r.ma_rap = pc.ma_rap)))
  WHERE (d.ma_nguoi_dung IS NOT NULL)
  GROUP BY d.ma_don, s.ma_suat, p.ma_phim, dd.ma_dinh_dang, r.ma_rap, pc.ma_phong;


--
-- Name: don_dat_ve audit_booking; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER audit_booking AFTER INSERT OR UPDATE OF trang_thai ON public.don_dat_ve FOR EACH ROW EXECUTE FUNCTION public.audit_state('ma_don', 'trang_thai');


--
-- Name: giao_dich_thanh_toan audit_payment; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER audit_payment AFTER INSERT OR UPDATE OF trang_thai ON public.giao_dich_thanh_toan FOR EACH ROW EXECUTE FUNCTION public.audit_state('ma_giao_dich', 'trang_thai');


--
-- Name: price_rules audit_price; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER audit_price AFTER INSERT OR DELETE OR UPDATE ON public.price_rules FOR EACH ROW EXECUTE FUNCTION public.audit_state('id', 'price');


--
-- Name: refunds audit_refund; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER audit_refund AFTER INSERT OR UPDATE OF status ON public.refunds FOR EACH ROW EXECUTE FUNCTION public.audit_state('id', 'status');


--
-- Name: audit_logs immutable_audit; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER immutable_audit BEFORE DELETE OR UPDATE ON public.audit_logs FOR EACH ROW EXECUTE FUNCTION public.reject_history_edit();


--
-- Name: lich_su_diem immutable_points; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER immutable_points BEFORE DELETE OR UPDATE ON public.lich_su_diem FOR EACH ROW EXECUTE FUNCTION public.reject_history_edit();


--
-- Name: payment_webhooks immutable_webhook; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER immutable_webhook BEFORE DELETE OR UPDATE ON public.payment_webhooks FOR EACH ROW EXECUTE FUNCTION public.reject_history_edit();


--
-- Name: don_dat_ve retain_booking; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER retain_booking BEFORE DELETE ON public.don_dat_ve FOR EACH ROW EXECUTE FUNCTION public.reject_history_edit();


--
-- Name: giao_dich_thanh_toan retain_payment; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER retain_payment BEFORE DELETE ON public.giao_dich_thanh_toan FOR EACH ROW EXECUTE FUNCTION public.reject_history_edit();


--
-- Name: refunds retain_refund; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER retain_refund BEFORE DELETE ON public.refunds FOR EACH ROW EXECUTE FUNCTION public.reject_history_edit();


--
-- Name: ve_dien_tu retain_ticket; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER retain_ticket BEFORE DELETE ON public.ve_dien_tu FOR EACH ROW EXECUTE FUNCTION public.reject_history_edit();


--
-- Name: ca_lam t_ca_lam; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER t_ca_lam BEFORE INSERT OR DELETE OR UPDATE ON public.ca_lam FOR EACH ROW EXECUTE FUNCTION public.trg_ca_lam();


--
-- Name: don_dat_ve t_don_dat_ve; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER t_don_dat_ve BEFORE INSERT OR UPDATE ON public.don_dat_ve FOR EACH ROW EXECUTE FUNCTION public.trg_don_dat_ve();


--
-- Name: ghe t_ghe_cap_nhat; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER t_ghe_cap_nhat AFTER UPDATE ON public.ghe FOR EACH ROW EXECUTE FUNCTION public.trg_ghe_cap_nhat();


--
-- Name: giao_dich_thanh_toan t_giao_dich; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER t_giao_dich BEFORE INSERT OR UPDATE ON public.giao_dich_thanh_toan FOR EACH ROW EXECUTE FUNCTION public.trg_giao_dich();


--
-- Name: khieu_nai t_khieu_nai; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER t_khieu_nai BEFORE UPDATE ON public.khieu_nai FOR EACH ROW EXECUTE FUNCTION public.trg_khieu_nai();


--
-- Name: lich_su_diem t_lich_su_diem; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER t_lich_su_diem AFTER INSERT ON public.lich_su_diem FOR EACH ROW EXECUTE FUNCTION public.trg_lich_su_diem();


--
-- Name: suat_chieu t_suat_chieu_sinh_ghe; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER t_suat_chieu_sinh_ghe AFTER INSERT OR UPDATE ON public.suat_chieu FOR EACH ROW EXECUTE FUNCTION public.trg_suat_chieu_sinh_ghe();


--
-- Name: suat_chieu t_suat_chieu_truoc_ghi; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER t_suat_chieu_truoc_ghi BEFORE INSERT OR UPDATE ON public.suat_chieu FOR EACH ROW EXECUTE FUNCTION public.trg_suat_chieu_truoc_ghi();


--
-- Name: suat_chieu t_suat_chieu_truoc_xoa; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER t_suat_chieu_truoc_xoa BEFORE DELETE ON public.suat_chieu FOR EACH ROW EXECUTE FUNCTION public.trg_suat_chieu_truoc_xoa();


--
-- Name: ve_dien_tu t_ve_dien_tu; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER t_ve_dien_tu BEFORE UPDATE ON public.ve_dien_tu FOR EACH ROW EXECUTE FUNCTION public.trg_ve_dien_tu();


--
-- Name: audit_logs touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.audit_logs FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: banners touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.banners FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: cau_hinh_he_thong touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.cau_hinh_he_thong FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: chi_tiet_combo touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.chi_tiet_combo FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: cities touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.cities FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: combo_items touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.combo_items FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: customer_verifications touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.customer_verifications FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: dinh_dang_chieu touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.dinh_dang_chieu FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: don_dat_ve touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.don_dat_ve FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: genres touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.genres FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: ghe touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.ghe FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: ghe_theo_suat touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.ghe_theo_suat FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: giao_dich_thanh_toan touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.giao_dich_thanh_toan FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: holidays touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.holidays FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: khieu_nai touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.khieu_nai FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: khuyen_mai touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.khuyen_mai FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: lich_su_diem touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.lich_su_diem FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: membership_tiers touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.membership_tiers FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: movie_genres touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.movie_genres FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: movie_people touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.movie_people FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: news touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.news FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: nguoi_dung touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.nguoi_dung FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: notification_preferences touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.notification_preferences FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: notifications touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: otp_codes touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.otp_codes FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: payment_webhooks touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.payment_webhooks FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: people touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.people FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: phan_cong_nv touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.phan_cong_nv FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: phim touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.phim FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: phong_chieu touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.phong_chieu FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: price_rules touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.price_rules FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: promotion_usages touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.promotion_usages FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: rap_chieu_phim touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.rap_chieu_phim FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: refunds touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.refunds FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: reviews touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.reviews FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: san_pham_ban_kem touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.san_pham_ban_kem FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: saved_payment_methods touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.saved_payment_methods FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: seat_types touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.seat_types FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: social_accounts touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.social_accounts FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: suat_chieu touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.suat_chieu FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: ticket_types touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.ticket_types FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: vai_tro touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.vai_tro FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: ve_dien_tu touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.ve_dien_tu FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: voucher_redemptions touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.voucher_redemptions FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: vouchers touch_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER touch_updated BEFORE UPDATE ON public.vouchers FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: audit_logs audit_logs_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.nguoi_dung(ma_nguoi_dung) ON DELETE SET NULL;


--
-- Name: ca_lam ca_lam_ma_nhan_vien_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ca_lam
    ADD CONSTRAINT ca_lam_ma_nhan_vien_fkey FOREIGN KEY (ma_nhan_vien) REFERENCES public.nguoi_dung(ma_nguoi_dung);


--
-- Name: ca_lam ca_lam_ma_rap_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ca_lam
    ADD CONSTRAINT ca_lam_ma_rap_fkey FOREIGN KEY (ma_rap) REFERENCES public.rap_chieu_phim(ma_rap);


--
-- Name: cau_hinh_he_thong cau_hinh_he_thong_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cau_hinh_he_thong
    ADD CONSTRAINT cau_hinh_he_thong_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.nguoi_dung(ma_nguoi_dung);


--
-- Name: chi_tiet_combo chi_tiet_combo_claimed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chi_tiet_combo
    ADD CONSTRAINT chi_tiet_combo_claimed_by_fkey FOREIGN KEY (claimed_by) REFERENCES public.nguoi_dung(ma_nguoi_dung);


--
-- Name: chi_tiet_combo chi_tiet_combo_ma_don_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chi_tiet_combo
    ADD CONSTRAINT chi_tiet_combo_ma_don_fkey FOREIGN KEY (ma_don) REFERENCES public.don_dat_ve(ma_don) ON DELETE CASCADE;


--
-- Name: chi_tiet_combo chi_tiet_combo_ma_san_pham_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chi_tiet_combo
    ADD CONSTRAINT chi_tiet_combo_ma_san_pham_fkey FOREIGN KEY (ma_san_pham) REFERENCES public.san_pham_ban_kem(ma_san_pham);


--
-- Name: combo_items combo_items_combo_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.combo_items
    ADD CONSTRAINT combo_items_combo_id_fkey FOREIGN KEY (combo_id) REFERENCES public.san_pham_ban_kem(ma_san_pham) ON DELETE CASCADE;


--
-- Name: combo_items combo_items_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.combo_items
    ADD CONSTRAINT combo_items_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.san_pham_ban_kem(ma_san_pham) ON DELETE CASCADE;


--
-- Name: customer_verifications customer_verifications_ticket_type_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customer_verifications
    ADD CONSTRAINT customer_verifications_ticket_type_id_fkey FOREIGN KEY (ticket_type_id) REFERENCES public.ticket_types(id);


--
-- Name: customer_verifications customer_verifications_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customer_verifications
    ADD CONSTRAINT customer_verifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.nguoi_dung(ma_nguoi_dung) ON DELETE CASCADE;


--
-- Name: customer_verifications customer_verifications_verified_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customer_verifications
    ADD CONSTRAINT customer_verifications_verified_by_fkey FOREIGN KEY (verified_by) REFERENCES public.nguoi_dung(ma_nguoi_dung);


--
-- Name: don_dat_ve don_dat_ve_ma_ca_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.don_dat_ve
    ADD CONSTRAINT don_dat_ve_ma_ca_fkey FOREIGN KEY (ma_ca) REFERENCES public.ca_lam(ma_ca);


--
-- Name: don_dat_ve don_dat_ve_ma_km_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.don_dat_ve
    ADD CONSTRAINT don_dat_ve_ma_km_fkey FOREIGN KEY (ma_km) REFERENCES public.khuyen_mai(ma_km);


--
-- Name: don_dat_ve don_dat_ve_ma_nguoi_dung_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.don_dat_ve
    ADD CONSTRAINT don_dat_ve_ma_nguoi_dung_fkey FOREIGN KEY (ma_nguoi_dung) REFERENCES public.nguoi_dung(ma_nguoi_dung);


--
-- Name: don_dat_ve don_dat_ve_ma_nhan_vien_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.don_dat_ve
    ADD CONSTRAINT don_dat_ve_ma_nhan_vien_fkey FOREIGN KEY (ma_nhan_vien) REFERENCES public.nguoi_dung(ma_nguoi_dung);


--
-- Name: don_dat_ve don_dat_ve_ma_suat_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.don_dat_ve
    ADD CONSTRAINT don_dat_ve_ma_suat_fkey FOREIGN KEY (ma_suat) REFERENCES public.suat_chieu(ma_suat);


--
-- Name: don_dat_ve don_dat_ve_voucher_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.don_dat_ve
    ADD CONSTRAINT don_dat_ve_voucher_id_fkey FOREIGN KEY (voucher_id) REFERENCES public.vouchers(id);


--
-- Name: tep_tin fk_tep_nguoi_tai; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tep_tin
    ADD CONSTRAINT fk_tep_nguoi_tai FOREIGN KEY (ma_nguoi_tai) REFERENCES public.nguoi_dung(ma_nguoi_dung);


--
-- Name: ghe ghe_loai_ghe_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ghe
    ADD CONSTRAINT ghe_loai_ghe_fkey FOREIGN KEY (loai_ghe) REFERENCES public.seat_types(legacy_code);


--
-- Name: ghe ghe_ma_phong_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ghe
    ADD CONSTRAINT ghe_ma_phong_fkey FOREIGN KEY (ma_phong) REFERENCES public.phong_chieu(ma_phong) ON DELETE CASCADE;


--
-- Name: ghe ghe_pair_seat_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ghe
    ADD CONSTRAINT ghe_pair_seat_id_fkey FOREIGN KEY (pair_seat_id) REFERENCES public.ghe(ma_ghe) ON DELETE SET NULL;


--
-- Name: ghe_theo_suat ghe_theo_suat_ma_don_giu_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ghe_theo_suat
    ADD CONSTRAINT ghe_theo_suat_ma_don_giu_fkey FOREIGN KEY (ma_don_giu) REFERENCES public.don_dat_ve(ma_don);


--
-- Name: ghe_theo_suat ghe_theo_suat_ma_ghe_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ghe_theo_suat
    ADD CONSTRAINT ghe_theo_suat_ma_ghe_fkey FOREIGN KEY (ma_ghe) REFERENCES public.ghe(ma_ghe);


--
-- Name: ghe_theo_suat ghe_theo_suat_ma_suat_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ghe_theo_suat
    ADD CONSTRAINT ghe_theo_suat_ma_suat_fkey FOREIGN KEY (ma_suat) REFERENCES public.suat_chieu(ma_suat) ON DELETE CASCADE;


--
-- Name: ghe_theo_suat ghe_theo_suat_ticket_type_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ghe_theo_suat
    ADD CONSTRAINT ghe_theo_suat_ticket_type_id_fkey FOREIGN KEY (ticket_type_id) REFERENCES public.ticket_types(id);


--
-- Name: giao_dich_thanh_toan giao_dich_thanh_toan_ma_don_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.giao_dich_thanh_toan
    ADD CONSTRAINT giao_dich_thanh_toan_ma_don_fkey FOREIGN KEY (ma_don) REFERENCES public.don_dat_ve(ma_don);


--
-- Name: khieu_nai khieu_nai_ma_don_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.khieu_nai
    ADD CONSTRAINT khieu_nai_ma_don_fkey FOREIGN KEY (ma_don) REFERENCES public.don_dat_ve(ma_don);


--
-- Name: khieu_nai khieu_nai_ma_nguoi_dung_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.khieu_nai
    ADD CONSTRAINT khieu_nai_ma_nguoi_dung_fkey FOREIGN KEY (ma_nguoi_dung) REFERENCES public.nguoi_dung(ma_nguoi_dung);


--
-- Name: khieu_nai khieu_nai_ma_nguoi_xu_ly_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.khieu_nai
    ADD CONSTRAINT khieu_nai_ma_nguoi_xu_ly_fkey FOREIGN KEY (ma_nguoi_xu_ly) REFERENCES public.nguoi_dung(ma_nguoi_dung);


--
-- Name: khieu_nai khieu_nai_ma_rap_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.khieu_nai
    ADD CONSTRAINT khieu_nai_ma_rap_fkey FOREIGN KEY (ma_rap) REFERENCES public.rap_chieu_phim(ma_rap);


--
-- Name: khieu_nai_tep khieu_nai_tep_ma_khieu_nai_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.khieu_nai_tep
    ADD CONSTRAINT khieu_nai_tep_ma_khieu_nai_fkey FOREIGN KEY (ma_khieu_nai) REFERENCES public.khieu_nai(ma_khieu_nai) ON DELETE CASCADE;


--
-- Name: khieu_nai_tep khieu_nai_tep_ma_tep_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.khieu_nai_tep
    ADD CONSTRAINT khieu_nai_tep_ma_tep_fkey FOREIGN KEY (ma_tep) REFERENCES public.tep_tin(ma_tep);


--
-- Name: khuyen_mai khuyen_mai_ma_dinh_dang_ap_dung_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.khuyen_mai
    ADD CONSTRAINT khuyen_mai_ma_dinh_dang_ap_dung_fkey FOREIGN KEY (ma_dinh_dang_ap_dung) REFERENCES public.dinh_dang_chieu(ma_dinh_dang);


--
-- Name: khuyen_mai khuyen_mai_ma_rap_ap_dung_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.khuyen_mai
    ADD CONSTRAINT khuyen_mai_ma_rap_ap_dung_fkey FOREIGN KEY (ma_rap_ap_dung) REFERENCES public.rap_chieu_phim(ma_rap);


--
-- Name: lich_su_diem lich_su_diem_ma_don_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lich_su_diem
    ADD CONSTRAINT lich_su_diem_ma_don_fkey FOREIGN KEY (ma_don) REFERENCES public.don_dat_ve(ma_don);


--
-- Name: lich_su_diem lich_su_diem_ma_nguoi_dung_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lich_su_diem
    ADD CONSTRAINT lich_su_diem_ma_nguoi_dung_fkey FOREIGN KEY (ma_nguoi_dung) REFERENCES public.nguoi_dung(ma_nguoi_dung);


--
-- Name: movie_genres movie_genres_genre_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.movie_genres
    ADD CONSTRAINT movie_genres_genre_id_fkey FOREIGN KEY (genre_id) REFERENCES public.genres(id) ON DELETE CASCADE;


--
-- Name: movie_genres movie_genres_movie_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.movie_genres
    ADD CONSTRAINT movie_genres_movie_id_fkey FOREIGN KEY (movie_id) REFERENCES public.phim(ma_phim) ON DELETE CASCADE;


--
-- Name: movie_people movie_people_movie_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.movie_people
    ADD CONSTRAINT movie_people_movie_id_fkey FOREIGN KEY (movie_id) REFERENCES public.phim(ma_phim) ON DELETE CASCADE;


--
-- Name: movie_people movie_people_person_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.movie_people
    ADD CONSTRAINT movie_people_person_id_fkey FOREIGN KEY (person_id) REFERENCES public.people(id) ON DELETE CASCADE;


--
-- Name: news news_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.news
    ADD CONSTRAINT news_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.nguoi_dung(ma_nguoi_dung);


--
-- Name: nguoi_dung nguoi_dung_ma_rap_yeu_thich_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nguoi_dung
    ADD CONSTRAINT nguoi_dung_ma_rap_yeu_thich_fkey FOREIGN KEY (ma_rap_yeu_thich) REFERENCES public.rap_chieu_phim(ma_rap);


--
-- Name: nguoi_dung nguoi_dung_ma_tep_anh_dai_dien_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nguoi_dung
    ADD CONSTRAINT nguoi_dung_ma_tep_anh_dai_dien_fkey FOREIGN KEY (ma_tep_anh_dai_dien) REFERENCES public.tep_tin(ma_tep);


--
-- Name: nguoi_dung nguoi_dung_ma_vai_tro_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nguoi_dung
    ADD CONSTRAINT nguoi_dung_ma_vai_tro_fkey FOREIGN KEY (ma_vai_tro) REFERENCES public.vai_tro(ma_vai_tro);


--
-- Name: nguoi_dung nguoi_dung_membership_tier_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nguoi_dung
    ADD CONSTRAINT nguoi_dung_membership_tier_id_fkey FOREIGN KEY (membership_tier_id) REFERENCES public.membership_tiers(id) ON DELETE SET NULL;


--
-- Name: notification_preferences notification_preferences_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_preferences
    ADD CONSTRAINT notification_preferences_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.nguoi_dung(ma_nguoi_dung) ON DELETE CASCADE;


--
-- Name: notifications notifications_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.nguoi_dung(ma_nguoi_dung) ON DELETE CASCADE;


--
-- Name: phan_cong_nv phan_cong_nv_ma_nguoi_dung_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.phan_cong_nv
    ADD CONSTRAINT phan_cong_nv_ma_nguoi_dung_fkey FOREIGN KEY (ma_nguoi_dung) REFERENCES public.nguoi_dung(ma_nguoi_dung) ON DELETE CASCADE;


--
-- Name: phan_cong_nv phan_cong_nv_ma_rap_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.phan_cong_nv
    ADD CONSTRAINT phan_cong_nv_ma_rap_fkey FOREIGN KEY (ma_rap) REFERENCES public.rap_chieu_phim(ma_rap);


--
-- Name: phim_dinh_dang phim_dinh_dang_ma_dinh_dang_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.phim_dinh_dang
    ADD CONSTRAINT phim_dinh_dang_ma_dinh_dang_fkey FOREIGN KEY (ma_dinh_dang) REFERENCES public.dinh_dang_chieu(ma_dinh_dang);


--
-- Name: phim_dinh_dang phim_dinh_dang_ma_phim_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.phim_dinh_dang
    ADD CONSTRAINT phim_dinh_dang_ma_phim_fkey FOREIGN KEY (ma_phim) REFERENCES public.phim(ma_phim) ON DELETE CASCADE;


--
-- Name: phim phim_ma_tep_banner_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.phim
    ADD CONSTRAINT phim_ma_tep_banner_fkey FOREIGN KEY (ma_tep_banner) REFERENCES public.tep_tin(ma_tep);


--
-- Name: phim phim_ma_tep_poster_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.phim
    ADD CONSTRAINT phim_ma_tep_poster_fkey FOREIGN KEY (ma_tep_poster) REFERENCES public.tep_tin(ma_tep);


--
-- Name: phong_chieu phong_chieu_ma_rap_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.phong_chieu
    ADD CONSTRAINT phong_chieu_ma_rap_fkey FOREIGN KEY (ma_rap) REFERENCES public.rap_chieu_phim(ma_rap);


--
-- Name: price_rules price_rules_cinema_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.price_rules
    ADD CONSTRAINT price_rules_cinema_id_fkey FOREIGN KEY (cinema_id) REFERENCES public.rap_chieu_phim(ma_rap);


--
-- Name: price_rules price_rules_format_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.price_rules
    ADD CONSTRAINT price_rules_format_id_fkey FOREIGN KEY (format_id) REFERENCES public.dinh_dang_chieu(ma_dinh_dang);


--
-- Name: price_rules price_rules_seat_type_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.price_rules
    ADD CONSTRAINT price_rules_seat_type_id_fkey FOREIGN KEY (seat_type_id) REFERENCES public.seat_types(id);


--
-- Name: price_rules price_rules_ticket_type_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.price_rules
    ADD CONSTRAINT price_rules_ticket_type_id_fkey FOREIGN KEY (ticket_type_id) REFERENCES public.ticket_types(id);


--
-- Name: promotion_usages promotion_usages_booking_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotion_usages
    ADD CONSTRAINT promotion_usages_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.don_dat_ve(ma_don);


--
-- Name: promotion_usages promotion_usages_promotion_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotion_usages
    ADD CONSTRAINT promotion_usages_promotion_id_fkey FOREIGN KEY (promotion_id) REFERENCES public.khuyen_mai(ma_km);


--
-- Name: promotion_usages promotion_usages_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotion_usages
    ADD CONSTRAINT promotion_usages_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.nguoi_dung(ma_nguoi_dung);


--
-- Name: rap_chieu_phim rap_chieu_phim_city_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rap_chieu_phim
    ADD CONSTRAINT rap_chieu_phim_city_id_fkey FOREIGN KEY (city_id) REFERENCES public.cities(id);


--
-- Name: refunds refunds_booking_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.don_dat_ve(ma_don);


--
-- Name: refunds refunds_booking_id_payment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_booking_id_payment_id_fkey FOREIGN KEY (booking_id, payment_id) REFERENCES public.giao_dich_thanh_toan(ma_don, ma_giao_dich);


--
-- Name: refunds refunds_processed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_processed_by_fkey FOREIGN KEY (processed_by) REFERENCES public.nguoi_dung(ma_nguoi_dung);


--
-- Name: reviews reviews_booking_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.don_dat_ve(ma_don);


--
-- Name: reviews reviews_movie_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_movie_id_fkey FOREIGN KEY (movie_id) REFERENCES public.phim(ma_phim) ON DELETE CASCADE;


--
-- Name: reviews reviews_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.nguoi_dung(ma_nguoi_dung) ON DELETE SET NULL;


--
-- Name: san_pham_ban_kem san_pham_ban_kem_cinema_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.san_pham_ban_kem
    ADD CONSTRAINT san_pham_ban_kem_cinema_id_fkey FOREIGN KEY (cinema_id) REFERENCES public.rap_chieu_phim(ma_rap);


--
-- Name: san_pham_ban_kem san_pham_ban_kem_ma_tep_anh_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.san_pham_ban_kem
    ADD CONSTRAINT san_pham_ban_kem_ma_tep_anh_fkey FOREIGN KEY (ma_tep_anh) REFERENCES public.tep_tin(ma_tep);


--
-- Name: saved_payment_methods saved_payment_methods_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saved_payment_methods
    ADD CONSTRAINT saved_payment_methods_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.nguoi_dung(ma_nguoi_dung) ON DELETE CASCADE;


--
-- Name: social_accounts social_accounts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.social_accounts
    ADD CONSTRAINT social_accounts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.nguoi_dung(ma_nguoi_dung) ON DELETE CASCADE;


--
-- Name: suat_chieu suat_chieu_ma_dinh_dang_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suat_chieu
    ADD CONSTRAINT suat_chieu_ma_dinh_dang_fkey FOREIGN KEY (ma_dinh_dang) REFERENCES public.dinh_dang_chieu(ma_dinh_dang);


--
-- Name: suat_chieu suat_chieu_ma_nguoi_tao_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suat_chieu
    ADD CONSTRAINT suat_chieu_ma_nguoi_tao_fkey FOREIGN KEY (ma_nguoi_tao) REFERENCES public.nguoi_dung(ma_nguoi_dung);


--
-- Name: suat_chieu suat_chieu_ma_phim_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suat_chieu
    ADD CONSTRAINT suat_chieu_ma_phim_fkey FOREIGN KEY (ma_phim) REFERENCES public.phim(ma_phim);


--
-- Name: suat_chieu suat_chieu_ma_phong_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suat_chieu
    ADD CONSTRAINT suat_chieu_ma_phong_fkey FOREIGN KEY (ma_phong) REFERENCES public.phong_chieu(ma_phong);


--
-- Name: ve_dien_tu ve_dien_tu_ma_don_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ve_dien_tu
    ADD CONSTRAINT ve_dien_tu_ma_don_fkey FOREIGN KEY (ma_don) REFERENCES public.don_dat_ve(ma_don);


--
-- Name: ve_dien_tu ve_dien_tu_ma_ghe_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ve_dien_tu
    ADD CONSTRAINT ve_dien_tu_ma_ghe_fkey FOREIGN KEY (ma_ghe) REFERENCES public.ghe(ma_ghe);


--
-- Name: ve_dien_tu ve_dien_tu_ma_nguoi_soat_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ve_dien_tu
    ADD CONSTRAINT ve_dien_tu_ma_nguoi_soat_fkey FOREIGN KEY (ma_nguoi_soat) REFERENCES public.nguoi_dung(ma_nguoi_dung);


--
-- Name: ve_dien_tu ve_dien_tu_ma_suat_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ve_dien_tu
    ADD CONSTRAINT ve_dien_tu_ma_suat_fkey FOREIGN KEY (ma_suat) REFERENCES public.suat_chieu(ma_suat);


--
-- Name: ve_dien_tu ve_dien_tu_ma_tep_qr_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ve_dien_tu
    ADD CONSTRAINT ve_dien_tu_ma_tep_qr_fkey FOREIGN KEY (ma_tep_qr) REFERENCES public.tep_tin(ma_tep);


--
-- Name: ve_dien_tu ve_dien_tu_ticket_type_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ve_dien_tu
    ADD CONSTRAINT ve_dien_tu_ticket_type_id_fkey FOREIGN KEY (ticket_type_id) REFERENCES public.ticket_types(id);


--
-- Name: ve_dien_tu ve_dien_tu_verified_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ve_dien_tu
    ADD CONSTRAINT ve_dien_tu_verified_by_fkey FOREIGN KEY (verified_by) REFERENCES public.nguoi_dung(ma_nguoi_dung);


--
-- Name: voucher_redemptions voucher_redemptions_booking_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.voucher_redemptions
    ADD CONSTRAINT voucher_redemptions_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.don_dat_ve(ma_don);


--
-- Name: voucher_redemptions voucher_redemptions_voucher_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.voucher_redemptions
    ADD CONSTRAINT voucher_redemptions_voucher_id_fkey FOREIGN KEY (voucher_id) REFERENCES public.vouchers(id);


--
-- Name: vouchers vouchers_owner_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vouchers
    ADD CONSTRAINT vouchers_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES public.nguoi_dung(ma_nguoi_dung);


--
-- Name: yeu_cau_huy_ve yeu_cau_huy_ve_ma_don_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.yeu_cau_huy_ve
    ADD CONSTRAINT yeu_cau_huy_ve_ma_don_fkey FOREIGN KEY (ma_don) REFERENCES public.don_dat_ve(ma_don);


--
-- Name: yeu_cau_huy_ve yeu_cau_huy_ve_ma_giao_dich_hoan_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.yeu_cau_huy_ve
    ADD CONSTRAINT yeu_cau_huy_ve_ma_giao_dich_hoan_fkey FOREIGN KEY (ma_giao_dich_hoan) REFERENCES public.giao_dich_thanh_toan(ma_giao_dich);


--
-- Name: yeu_cau_huy_ve yeu_cau_huy_ve_ma_nguoi_duyet_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.yeu_cau_huy_ve
    ADD CONSTRAINT yeu_cau_huy_ve_ma_nguoi_duyet_fkey FOREIGN KEY (ma_nguoi_duyet) REFERENCES public.nguoi_dung(ma_nguoi_dung);


--
-- Name: yeu_cau_huy_ve yeu_cau_huy_ve_ma_suat_moi_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.yeu_cau_huy_ve
    ADD CONSTRAINT yeu_cau_huy_ve_ma_suat_moi_fkey FOREIGN KEY (ma_suat_moi) REFERENCES public.suat_chieu(ma_suat);

SET LOCAL search_path TO DEFAULT;

-- migrate:down
-- Dùng reset để tạo lại CSDL phát triển từ đầu.
DO $$ BEGIN RAISE EXCEPTION 'V001 baseline cannot be rolled back'; END $$;
