-- migrate:up
CREATE TABLE public.ma_loi (
    ma_loi text PRIMARY KEY,
    http_status smallint NOT NULL,
    mo_ta text NOT NULL,
    CONSTRAINT ck_ma_loi_code CHECK (ma_loi ~ '^[A-Z][A-Z0-9_]*$'),
    CONSTRAINT ck_ma_loi_http_status CHECK (http_status BETWEEN 400 AND 599)
);
COMMENT ON TABLE public.ma_loi IS 'Danh mục mã lỗi nghiệp vụ. API tra HTTP theo PG_EXCEPTION_DETAIL.';

ALTER FUNCTION public.fn_cho_hoan(bigint,text,numeric,bigint,text) RENAME TO fn_tao_yeu_cau_hoan;

-- Báo cáo tên cũ và mới. RENAME CONSTRAINT tự đổi tên chỉ mục UNIQUE đi kèm.
DO $$
DECLARE
    item record;
    ten_moi text;
    mapping text := format('%-13s | %-25s | %-57s | %s','Loại','Bảng','Tên cũ','Tên mới');
BEGIN
    FOR item IN
        SELECT c.contype,c.conname,t.relname
        FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid
        WHERE t.relnamespace='public'::regnamespace AND c.contype IN ('c','u','f')
          AND c.conname !~ CASE c.contype WHEN 'c' THEN '^ck_' WHEN 'u' THEN '^uq_' ELSE '^fk_' END
        ORDER BY t.relname,c.conname
    LOOP
        ten_moi := CASE item.contype WHEN 'c' THEN 'ck_' WHEN 'u' THEN 'uq_' ELSE 'fk_' END
            || regexp_replace(item.conname,'_(check|key|fkey)([0-9]*)$',E'_\\2');
        ten_moi := rtrim(ten_moi,'_');
        IF octet_length(ten_moi)>63 THEN
            ten_moi := left(ten_moi,54)||'_'||left(md5(item.conname),8);
        END IF;
        EXECUTE format('ALTER TABLE public.%I RENAME CONSTRAINT %I TO %I',item.relname,item.conname,ten_moi);
        mapping := mapping||E'\n'||format('%-13s | %-25s | %-57s | %s','CONSTRAINT',item.relname,item.conname,ten_moi);
    END LOOP;

    FOR item IN
        SELECT i.relname AS ten_cu,t.relname AS ten_bang,p.indisunique
        FROM pg_index p JOIN pg_class i ON i.oid=p.indexrelid JOIN pg_class t ON t.oid=p.indrelid
        WHERE i.relnamespace='public'::regnamespace
          AND NOT EXISTS(SELECT FROM pg_constraint c WHERE c.conindid=p.indexrelid AND c.contype IN ('p','u','x'))
          AND i.relname !~ CASE WHEN p.indisunique THEN '^uq_' ELSE '^ix_' END
        ORDER BY t.relname,i.relname
    LOOP
        ten_moi := CASE WHEN item.indisunique THEN 'uq_' ELSE 'ix_' END
            || regexp_replace(item.ten_cu,'^(ux_|uq_|ix_)','');
        IF octet_length(ten_moi)>63 THEN
            ten_moi := left(ten_moi,54)||'_'||left(md5(item.ten_cu),8);
        END IF;
        EXECUTE format('ALTER INDEX public.%I RENAME TO %I',item.ten_cu,ten_moi);
        mapping := mapping||E'\n'||format('%-13s | %-25s | %-57s | %s','INDEX',item.ten_bang,item.ten_cu,ten_moi);
    END LOOP;

    FOR item IN
        SELECT g.tgname,t.relname FROM pg_trigger g JOIN pg_class t ON t.oid=g.tgrelid
        WHERE t.relnamespace='public'::regnamespace AND NOT g.tgisinternal AND g.tgname !~ '^trg_'
        ORDER BY t.relname,g.tgname
    LOOP
        ten_moi := 'trg_'||regexp_replace(item.tgname,'^t_','');
        EXECUTE format('ALTER TRIGGER %I ON public.%I RENAME TO %I',item.tgname,item.relname,ten_moi);
        mapping := mapping||E'\n'||format('%-13s | %-25s | %-57s | %s','TRIGGER',item.relname,item.tgname,ten_moi);
    END LOOP;
    RAISE NOTICE '%',E'\n'||mapping;
END $$;

-- Danh mục chuẩn dùng cho API, được nạp cả khi chỉ chạy migrate.
INSERT INTO public.ma_loi(ma_loi,http_status,mo_ta) VALUES
    ('CA_DA_CHOT',409,'Ca làm đã chốt hoặc không mở'),
    ('CAN_GHI_CHU_CHENH_LECH',422,'Lệch  đ, vui lòng ghi chú lý do'),
    ('CAN_LY_DO_HUY',422,'Cần ghi lý do hủy suất'),
    ('CAN_XAC_THUC',422,'Vé cần xác thực trước khi soát'),
    ('CAN_XAC_THUC_TRUOC',422,'Khách cần xác thực loại vé trước khi đặt online'),
    ('CHON_CA_CAP_GHE',422,'Ghế Sweetbox phải được chọn theo cặp'),
    ('CHUA_CHON_GHE',422,'Chưa chọn ghế'),
    ('CHUA_MO_CA',409,'Nhân viên chưa mở ca'),
    ('CHUA_XAC_NHAN_HOAN',409,'Khoản hoàn chưa được xác nhận thành công'),
    ('CHUYEN_TRANG_THAI_SAI',409,'Trạng thái đích không hợp lệ cho đơn'),
    ('DIEM_KHONG_DU',409,'Số điểm không đủ để đặt vé'),
    ('DIEM_KHONG_HOP_LE',422,'Giá trị điểm vượt mức được phép dùng cho đơn'),
    ('DINH_DANG_KHONG_HOP_LE',422,'Phim không có định dạng chiếu này'),
    ('DON_DA_KHOA',409,'Đơn đã thanh toán/đóng, không sửa tiền hoặc suất'),
    ('GHE_BAO_TRI',409,'Có ghế đang bảo trì'),
    ('GHE_DA_CO_NGUOI_GIU',409,'Có ghế vừa được người khác giữ hoặc đã bán'),
    ('GHE_KHONG_THUOC_SUAT',422,'Có ghế không thuộc phòng của suất này'),
    ('GIAO_DICH_DA_CHOT',409,'Giao dịch thành công không được đổi trạng thái'),
    ('GIAY_TO_KHONG_HOP_LE',422,'Loại giấy tờ không nằm trong danh mục xác thực'),
    ('HET_GIO_GIU_GHE',409,'Đơn đã quá hạn giữ ghế'),
    ('KET_QUA_KHONG_HOP_LE',422,'Kết quả thanh toán không hợp lệ'),
    ('KHONG_CO_QUYEN',403,'Chỉ quản lý của rạp này được duyệt'),
    ('KHONG_THE_HUY',409,'Chỉ hủy/đổi được đơn đã thanh toán'),
    ('KHONG_THE_HUY_SUAT',409,'Không thể hủy suất đã bắt đầu, đã hủy hoặc nằm ngoài quyền của bạn'),
    ('KHONG_TIM_THAY_CA',404,'Không tìm thấy ca'),
    ('KHONG_TIM_THAY_DON',404,'Không tìm thấy đơn của bạn'),
    ('KM_CAN_COMBO',422,'Mã chỉ áp dụng khi mua kèm combo'),
    ('KM_CHUA_DU_DIEU_KIEN',422,'Cần tối thiểu  vé hợp lệ (loại ghế )'),
    ('KM_HET_HAN',409,'Mã đã hết hạn sử dụng'),
    ('KM_HET_LUOT',409,'Khuyến mãi đã hết lượt sử dụng'),
    ('KM_KHONG_HOP_LE',422,'Khuyến mãi không hợp lệ với đơn này'),
    ('KM_KHONG_TON_TAI',404,'Mã khuyến mãi không tồn tại'),
    ('KM_SAI_DINH_DANG',422,'Mã không áp dụng cho định dạng chiếu này'),
    ('KM_SAI_KENH',422,'Mã không áp dụng cho kênh bán này'),
    ('KM_SAI_NGAY',422,'Mã không áp dụng cho ngày chiếu này'),
    ('KM_SAI_RAP',422,'Mã không áp dụng tại rạp này'),
    ('KM_TAM_DUNG',409,'Mã đang tạm dừng hoặc đã kết thúc'),
    ('LICH_SU_BAT_BIEN',403,'Không được sửa hoặc xóa lịch sử'),
    ('LOAI_VE_KHONG_HOP_LE',422,'Loại vé này chỉ bán tại quầy'),
    ('NGOAI_GIO_SOAT',409,'Chưa đến giờ soát hoặc suất đã kết thúc'),
    ('QUA_HAN_HUY',409,'Chỉ hủy/đổi trước giờ chiếu tối thiểu  phút'),
    ('QUA_SO_GHE',422,'Số ghế vượt giới hạn của một đơn'),
    ('SAI_CA',422,'Đơn phải thuộc ca của chính nhân viên bán'),
    ('SAI_RAP',403,'Nhân viên không được phân công tại rạp này'),
    ('SAI_SO_TIEN',422,'Số tiền hoàn không hợp lệ'),
    ('SAI_SUAT',422,'Vé không thuộc suất chiếu này'),
    ('SAI_THAM_CHIEU',422,'Mã tham chiếu không khớp với đơn, phương thức hoặc loại giao dịch'),
    ('SAI_TRANG_THAI_HOAN',409,'Trạng thái đích không hợp lệ cho khoản hoàn'),
    ('SUAT_DA_CHIEU',409,'Suất chiếu đã đóng bán'),
    ('SUAT_DA_CO_VE',409,'Suất chiếu đã có vé/đơn, không được đổi phòng, giờ, phim hoặc hủy'),
    ('SUAT_DA_HUY',409,'Suất chiếu đã hủy'),
    ('SUAT_KHONG_MO_BAN',409,'Suất chiếu không mở bán'),
    ('THIEU_LOAI_VE',422,'Số loại vé phải khớp số ghế'),
    ('THIEU_LUAT_GIA',422,'Chưa có luật giá phù hợp cho loại vé này'),
    ('THIEU_MA_HOAN',422,'Cần mã hoàn tiền của cổng để xác nhận đã hoàn'),
    ('THIEU_TIEN',422,'Tiền khách đưa ít hơn tổng thu'),
    ('VE_DA_DONG',409,'Vé đã đóng hoặc trường cần sửa đã bị khóa'),
    ('VE_DA_HUY',409,'Vé đã hủy'),
    ('VE_DA_SU_DUNG',409,'Vé đã được sử dụng'),
    ('VE_KHONG_CAN_XAC_THUC',422,'Vé này không yêu cầu xác thực'),
    ('VE_KHONG_TON_TAI',404,'Không tìm thấy vé'),
    ('VIEW_CHI_DOC',403,'View tương thích chỉ phục vụ đọc dữ liệu'),
    ('VOUCHER_KHONG_DU',409,'Số dư voucher không đủ'),
    ('VOUCHER_KHONG_HOP_LE',422,'Voucher phải còn hiệu lực đến hạn thanh toán của đơn'),
    ('YC_DA_XU_LY',409,'Yêu cầu không tồn tại hoặc đã xử lý');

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
    IF r.status='DONE' THEN
        IF p_status IS DISTINCT FROM 'DONE' THEN
            PERFORM fn_loi('SAI_TRANG_THAI_HOAN','Khoản hoàn đã hoàn tất');
        END IF;
        RETURN r;
    END IF;
    IF p_status IS NULL OR p_status NOT IN ('PROCESSING','FAILED','DONE') THEN
        PERFORM fn_loi('SAI_TRANG_THAI_HOAN','Trạng thái đích không hợp lệ');
    END IF;
    IF p_status='DONE' AND nullif(trim(p_ref),'') IS NULL THEN PERFORM fn_loi('THIEU_MA_HOAN','Cần mã hoàn tiền của cổng để xác nhận đã hoàn'); END IF;
    UPDATE refunds SET status=p_status,provider_refund_id=coalesce(p_ref,provider_refund_id),
        processed_at=clock_timestamp() WHERE id=p_id RETURNING * INTO r;
    IF p_status<>'DONE' THEN RETURN r; END IF;
    SELECT * INTO STRICT d FROM don_dat_ve WHERE ma_don=r.booking_id FOR UPDATE;
    SELECT * INTO STRICT payment FROM giao_dich_thanh_toan WHERE ma_giao_dich=r.payment_id;
    -- Thu sau hạn không thuộc doanh thu vé. Giữ nguyên trạng thái đơn.
    IF payment.trang_thai='THANH_CONG' AND d.trang_thai='DA_THANH_TOAN' THEN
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
    PERFORM fn_thong_bao_don(d,'REFUND','Đã hoàn tiền',d.ma_dat_cho,'refunds',r.id);
    RETURN r;
END $$;

CREATE OR REPLACE FUNCTION public.fn_tao_yeu_cau_hoan(p_don bigint, p_reason text, p_amount numeric, p_actor bigint, p_note text) RETURNS void
    LANGUAGE plpgsql
    AS $$
DECLARE payment giao_dich_thanh_toan;
BEGIN
    SELECT * INTO STRICT payment FROM giao_dich_thanh_toan WHERE ma_don=p_don
        AND loai_giao_dich='THANH_TOAN' AND trang_thai='THANH_CONG';
    IF p_amount>payment.so_tien THEN PERFORM fn_loi('SAI_SO_TIEN','Số tiền hoàn không hợp lệ'); END IF;
    PERFORM 1 FROM ve_dien_tu WHERE ma_don=p_don ORDER BY ma_ve FOR UPDATE;
    IF EXISTS(SELECT FROM ve_dien_tu WHERE ma_don=p_don AND trang_thai='DA_SOAT') THEN
        PERFORM fn_loi('VE_DA_SU_DUNG','Vé đã được sử dụng');
    END IF;
    IF p_amount>0 THEN
        INSERT INTO refunds(booking_id,payment_id,amount,reason_code,processed_by,reason)
            VALUES(p_don,payment.ma_giao_dich,p_amount,p_reason,p_actor,p_note);
    ELSIF payment.so_tien=0 THEN
        -- Đơn được chi trả toàn bộ bằng ưu đãi, không có khoản thu qua cổng.
        PERFORM fn_tra_uu_dai(p_don);
        UPDATE don_dat_ve SET trang_thai='DA_HUY',cancelled_at=now(),cancel_reason=p_note WHERE ma_don=p_don;
    ELSE
        PERFORM fn_loi('SAI_SO_TIEN','Số tiền hoàn không hợp lệ');
    END IF;
    UPDATE ve_dien_tu SET trang_thai='DA_HUY' WHERE ma_don=p_don AND trang_thai='CHUA_SU_DUNG';
    UPDATE ghe_theo_suat SET trang_thai='TRONG',ma_don_giu=NULL,han_giu_ghe=NULL WHERE ma_don_giu=p_don;
END $$;

CREATE OR REPLACE FUNCTION public.fn_duyet_yeu_cau_huy(p_ma_yeu_cau bigint, p_ma_quan_ly bigint, p_dong_y boolean, p_ghi_chu text DEFAULT NULL::text) RETURNS public.yeu_cau_huy_ve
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

    PERFORM fn_tao_yeu_cau_hoan(d.ma_don,'CUSTOMER_REQUEST',yc.tien_hoan,p_ma_quan_ly,yc.ly_do);
    UPDATE yeu_cau_huy_ve SET trang_thai='DA_DUYET',
                              ma_nguoi_duyet = p_ma_quan_ly, ngay_duyet = now(), ghi_chu_duyet = p_ghi_chu
     WHERE ma_yeu_cau = p_ma_yeu_cau RETURNING * INTO yc;
    RETURN yc;
END $$;

CREATE OR REPLACE FUNCTION public.fn_huy_suat(p_suat bigint, p_actor bigint, p_reason text) RETURNS void
    LANGUAGE plpgsql
    AS $$
DECLARE d don_dat_ve;
BEGIN
    PERFORM 1 FROM suat_chieu s JOIN phong_chieu pc USING(ma_phong)
        WHERE s.ma_suat=p_suat AND s.gio_bat_dau>now() AND s.trang_thai<>'DA_HUY'
          AND fn_thuoc_rap(p_actor,pc.ma_rap) AND fn_co_quyen(p_actor,'lich_chieu:quan_ly') FOR UPDATE OF s;
    IF NOT FOUND THEN PERFORM fn_loi('KHONG_THE_HUY_SUAT','Không thể hủy suất đã bắt đầu, đã hủy hoặc nằm ngoài quyền của bạn'); END IF;
    FOR d IN SELECT * FROM don_dat_ve WHERE ma_suat=p_suat AND trang_thai IN ('DA_THANH_TOAN','CHO_THANH_TOAN')
        ORDER BY ma_don FOR UPDATE LOOP
        IF d.trang_thai='CHO_THANH_TOAN' THEN
            PERFORM fn_huy_don_chua_thanh_toan(d.ma_don);
        ELSIF NOT EXISTS(SELECT FROM refunds WHERE booking_id=d.ma_don AND reason_code<>'LATE_CALLBACK') THEN
            PERFORM fn_tao_yeu_cau_hoan(d.ma_don,'SHOWTIME_CANCELLED',d.tong_tien,p_actor,p_reason);
        END IF;
        PERFORM fn_thong_bao_don(d,'SHOWTIME_CANCELLED','Suất chiếu đã hủy',p_reason,'bookings',d.ma_don);
    END LOOP;
    UPDATE suat_chieu SET trang_thai='DA_HUY',cancel_reason=p_reason WHERE ma_suat=p_suat;
END $$;

CREATE OR REPLACE FUNCTION public.fn_loi(p_ma text, p_thong_bao text) RETURNS void
    LANGUAGE plpgsql
    AS $$
BEGIN
    -- Mã lỗi nghiệp vụ dạng 'GHE_DA_CO_NGUOI_GIU: ...' để API tách mã trả về JSON
    RAISE EXCEPTION '%: %', p_ma, p_thong_bao USING ERRCODE = 'P0001', DETAIL = p_ma;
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

CREATE OR REPLACE FUNCTION public.fn_xac_nhan_thanh_toan(p_ma_don bigint, p_ma_tham_chieu text, p_phuong_thuc text, p_ket_qua text, p_du_lieu_cong jsonb DEFAULT '{}'::jsonb, p_ma_loi text DEFAULT NULL::text, p_ly_do_loi text DEFAULT NULL::text, p_tien_khach_dua integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql
    AS $$
DECLARE
    d   don_dat_ve%ROWTYPE;
    gd  giao_dich_thanh_toan%ROWTYPE;
    v_ty_le numeric;
    v_diem int := 0;
    v_ds_ve jsonb;
    v_ly_do_hoan text := 'LATE_CALLBACK';
    v_loi_uu_dai text;
    v_ghe_hop_le boolean;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('payment:'||p_ma_tham_chieu,0));
    SELECT * INTO d FROM don_dat_ve WHERE ma_don = p_ma_don FOR UPDATE;
    IF NOT FOUND THEN PERFORM fn_loi('KHONG_TIM_THAY_DON', 'Không tìm thấy đơn'); END IF;

    -- Phản hồi trùng: trả kết quả đã ghi nhận
    SELECT * INTO gd FROM giao_dich_thanh_toan WHERE ma_tham_chieu = p_ma_tham_chieu;
    IF FOUND AND (gd.ma_don<>d.ma_don OR gd.phuong_thuc<>p_phuong_thuc OR gd.loai_giao_dich<>'THANH_TOAN') THEN
        PERFORM fn_loi('SAI_THAM_CHIEU','Mã tham chiếu không khớp với đơn, phương thức hoặc loại giao dịch');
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
        v_ghe_hop_le := FOUND AND (SELECT sum(gia_ban) FROM ghe_theo_suat WHERE ma_don_giu=d.ma_don)=d.tien_ve;
        IF v_ghe_hop_le AND clock_timestamp()<d.han_thanh_toan AND p_ket_qua='THANH_CONG' THEN
            IF d.voucher_id IS NOT NULL THEN
                PERFORM 1 FROM vouchers WHERE id=d.voucher_id AND status='ACTIVE'
                    AND balance>=d.voucher_amount AND expires_at>clock_timestamp()
                    AND (owner_user_id IS NULL OR owner_user_id=d.ma_nguoi_dung) FOR UPDATE;
                IF NOT FOUND THEN v_loi_uu_dai := 'VOUCHER_KHONG_DU'; END IF;
            END IF;
            IF v_loi_uu_dai IS NULL AND d.points_used>0 THEN
                PERFORM 1 FROM nguoi_dung WHERE ma_nguoi_dung=d.ma_nguoi_dung
                    AND ma_vai_tro='KHACH_HANG' AND diem_tich_luy>=d.points_used FOR UPDATE;
                IF NOT FOUND THEN v_loi_uu_dai := 'DIEM_KHONG_DU'; END IF;
            END IF;
        END IF;
        IF v_loi_uu_dai IS NOT NULL THEN v_ly_do_hoan := 'SYSTEM_ERROR'; END IF;
        IF v_ghe_hop_le IS NOT TRUE OR clock_timestamp()>=d.han_thanh_toan OR v_loi_uu_dai IS NOT NULL OR EXISTS (
            SELECT FROM ghe_theo_suat WHERE ma_don_giu=d.ma_don
              AND (trang_thai<>'DANG_GIU' OR han_giu_ghe<=clock_timestamp())
        ) THEN
            UPDATE don_dat_ve SET trang_thai='HET_HAN' WHERE ma_don=d.ma_don RETURNING * INTO d;
            UPDATE ghe_theo_suat SET trang_thai='TRONG',ma_don_giu=NULL,han_giu_ghe=NULL
                WHERE ma_don_giu=d.ma_don AND trang_thai='DANG_GIU';
        END IF;
    END IF;
    IF d.trang_thai <> 'CHO_THANH_TOAN' THEN
        INSERT INTO giao_dich_thanh_toan (ma_don, ma_tham_chieu, phuong_thuc, so_tien, trang_thai, du_lieu_cong, ly_do_loi, ma_loi)
        VALUES (d.ma_don, p_ma_tham_chieu, p_phuong_thuc, d.tong_tien,
                CASE WHEN p_ket_qua = 'THANH_CONG' THEN 'CHO_DOI_SOAT' ELSE 'HET_HAN' END,
                p_du_lieu_cong, coalesce(v_loi_uu_dai,'Đơn ' || d.trang_thai), v_loi_uu_dai)
        ON CONFLICT (ma_tham_chieu) DO UPDATE
            SET trang_thai = EXCLUDED.trang_thai, du_lieu_cong = EXCLUDED.du_lieu_cong, ly_do_loi = EXCLUDED.ly_do_loi,
                ma_loi = EXCLUDED.ma_loi
        RETURNING * INTO gd;
        IF gd.trang_thai='CHO_DOI_SOAT' AND gd.so_tien>0 THEN
            INSERT INTO refunds(booking_id,payment_id,amount,reason_code)
            VALUES(d.ma_don,gd.ma_giao_dich,gd.so_tien,v_ly_do_hoan) ON CONFLICT(payment_id) DO NOTHING;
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
        INSERT INTO voucher_redemptions(voucher_id,booking_id,amount) VALUES(d.voucher_id,d.ma_don,d.voucher_amount);
    END IF;
    IF d.points_used>0 THEN
        INSERT INTO lich_su_diem(ma_nguoi_dung,ma_don,so_diem_thay_doi,ly_do)
        VALUES(d.ma_nguoi_dung,d.ma_don,-d.points_used,'DOI_QUA');
    END IF;
    INSERT INTO notifications(user_id,recipient,type,title,body,channel,ref_type,ref_id)
        SELECT d.ma_nguoi_dung,contact.recipient,'BOOKING','Vé đã phát hành',d.ma_dat_cho,contact.channel,'bookings',d.ma_don
        FROM (VALUES ('EMAIL',nullif(trim(d.email_nhan_ve),'')),
                     ('SMS',nullif(trim(d.so_dien_thoai_lien_he),''))) contact(channel,recipient)
        WHERE contact.recipient IS NOT NULL;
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

CREATE OR REPLACE FUNCTION public.reject_history_edit() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    PERFORM fn_loi('LICH_SU_BAT_BIEN',format('Không được sửa hoặc xóa lịch sử của %s',TG_TABLE_NAME));
END $$;

CREATE OR REPLACE FUNCTION public.trg_don_dat_ve() RETURNS trigger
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
        PERFORM fn_loi('CHUA_XAC_NHAN_HOAN','Khoản hoàn chưa được xác nhận thành công');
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

    IF TG_OP = 'UPDATE' AND (OLD.trang_thai <> 'CHO_THANH_TOAN' OR NEW.trang_thai <> 'CHO_THANH_TOAN')
       AND (NEW.tien_ve, NEW.tien_combo, NEW.so_tien_giam, NEW.ma_km, NEW.ma_suat,
                NEW.tong_tien, NEW.voucher_amount, NEW.points_used, NEW.points_discount)
           IS DISTINCT FROM (OLD.tien_ve, OLD.tien_combo, OLD.so_tien_giam, OLD.ma_km, OLD.ma_suat,
                OLD.tong_tien, OLD.voucher_amount, OLD.points_used, OLD.points_discount) THEN
        PERFORM fn_loi('DON_DA_KHOA', 'Đơn đã thanh toán/đóng, không sửa tiền hoặc suất');
    END IF;
    RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.trg_suat_chieu_truoc_ghi() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    v_thoi_luong int;
    v_don_phong  int := coalesce((fn_cau_hinh('lich_chieu','don_phong_phut'))::int, 15);
    v_da_ban     boolean;
BEGIN
    SELECT coalesce(cleaning_minutes,v_don_phong) INTO v_don_phong FROM phong_chieu WHERE ma_phong=NEW.ma_phong;
    IF NEW.trang_thai='DA_HUY' THEN
        IF nullif(trim(NEW.cancel_reason),'') IS NULL THEN PERFORM fn_loi('CAN_LY_DO_HUY','Cần ghi lý do hủy suất'); END IF;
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

DROP VIEW public.users;
CREATE VIEW public.users AS
 SELECT u.ma_nguoi_dung AS id,
    r.id AS role_id,
    u.membership_tier_id,
    u.ho_ten AS full_name,
    u.email,
    u.so_dien_thoai AS phone,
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

COMMENT ON VIEW public.roles IS 'Chỉ đọc. Ghi dữ liệu qua hàm nghiệp vụ hoặc bảng gốc.';
COMMENT ON VIEW public.users IS 'Chỉ đọc. Ghi dữ liệu qua hàm nghiệp vụ hoặc bảng gốc.';
COMMENT ON VIEW public.cinema_staff IS 'Chỉ đọc. Ghi dữ liệu qua hàm nghiệp vụ hoặc bảng gốc.';
COMMENT ON VIEW public.loyalty_transactions IS 'Chỉ đọc. Ghi dữ liệu qua hàm nghiệp vụ hoặc bảng gốc. Số dư được chốt trên bút toán.';
COMMENT ON VIEW public.movies IS 'Chỉ đọc. Ghi dữ liệu qua hàm nghiệp vụ hoặc bảng gốc.';
COMMENT ON VIEW public.cinemas IS 'Chỉ đọc. Ghi dữ liệu qua hàm nghiệp vụ hoặc bảng gốc.';
COMMENT ON VIEW public.auditoriums IS 'Chỉ đọc. Ghi dữ liệu qua hàm nghiệp vụ hoặc bảng gốc.';
COMMENT ON VIEW public.seats IS 'Chỉ đọc. Ghi dữ liệu qua hàm nghiệp vụ hoặc bảng gốc.';
COMMENT ON VIEW public.formats IS 'Chỉ đọc. Ghi dữ liệu qua hàm nghiệp vụ hoặc bảng gốc.';
COMMENT ON VIEW public.showtimes IS 'Chỉ đọc. Ghi dữ liệu qua hàm nghiệp vụ hoặc bảng gốc.';
COMMENT ON VIEW public.showtime_seats IS 'Chỉ đọc. Ghi dữ liệu qua hàm nghiệp vụ hoặc bảng gốc. created_at và updated_at trả NULL từ V005.';
COMMENT ON VIEW public.products IS 'Chỉ đọc. Ghi dữ liệu qua hàm nghiệp vụ hoặc bảng gốc.';
COMMENT ON VIEW public.bookings IS 'Chỉ đọc. Ghi dữ liệu qua hàm nghiệp vụ hoặc bảng gốc.';
COMMENT ON VIEW public.tickets IS 'Chỉ đọc. Ghi dữ liệu qua hàm nghiệp vụ hoặc bảng gốc.';
COMMENT ON VIEW public.booking_products IS 'Chỉ đọc. Ghi dữ liệu qua hàm nghiệp vụ hoặc bảng gốc.';
COMMENT ON VIEW public.payments IS 'Chỉ đọc. Ghi dữ liệu qua hàm nghiệp vụ hoặc bảng gốc.';
COMMENT ON VIEW public.promotions IS 'Chỉ đọc. Ghi dữ liệu qua hàm nghiệp vụ hoặc bảng gốc.';
COMMENT ON VIEW public.feedbacks IS 'Chỉ đọc. Ghi dữ liệu qua hàm nghiệp vụ hoặc bảng gốc.';
COMMENT ON VIEW public.system_settings IS 'Chỉ đọc. Ghi dữ liệu qua hàm nghiệp vụ hoặc bảng gốc.';

CREATE FUNCTION public.trg_view_chi_doc() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM fn_loi('VIEW_CHI_DOC','Thao tác ghi đi qua hàm nghiệp vụ hoặc bảng gốc');
    RETURN NULL;
END $$;
DO $$
DECLARE
    v text;
    col_pair record;
BEGIN
    FOREACH v IN ARRAY ARRAY['roles','users','cinema_staff','loyalty_transactions','movies','cinemas','auditoriums','seats','formats','showtimes','showtime_seats','products','bookings','tickets','booking_products','payments','promotions','feedbacks','system_settings'] LOOP
        EXECUTE format('CREATE TRIGGER trg_view_chi_doc INSTEAD OF INSERT OR UPDATE OR DELETE ON public.%I
            FOR EACH ROW EXECUTE FUNCTION public.trg_view_chi_doc()',v);
    END LOOP;

    FOR col_pair IN
        SELECT a.table_name FROM information_schema.columns a JOIN information_schema.columns b
            USING(table_schema,table_name)
        JOIN information_schema.tables tbl USING(table_schema,table_name)
        WHERE a.table_schema='public' AND tbl.table_type='BASE TABLE'
          AND a.column_name='ngay_tao' AND b.column_name='created_at'
    LOOP
        EXECUTE format('COMMENT ON COLUMN public.%I.ngay_tao IS %L',col_pair.table_name,
            'Nguồn chuẩn cho thời điểm phát sinh nghiệp vụ.');
        EXECUTE format('COMMENT ON COLUMN public.%I.created_at IS %L',col_pair.table_name,
            'Thời điểm tạo dòng trong CSDL. Khi đọc thời điểm nghiệp vụ, dùng ngay_tao.');
    END LOOP;
END $$;
COMMENT ON COLUMN public.cau_hinh_he_thong.updated_at IS 'Nguồn chuẩn cho lần cập nhật cấu hình gần nhất, do trigger duy trì.';
COMMENT ON COLUMN public.cau_hinh_he_thong.cap_nhat_luc IS 'Cột tương thích cũ. Dùng updated_at cho lần cập nhật cấu hình gần nhất.';
COMMENT ON COLUMN public.khieu_nai.ngay_cap_nhat IS 'Nguồn chuẩn cho thời điểm cập nhật khiếu nại, được dùng trong feedbacks.';
COMMENT ON COLUMN public.khieu_nai.updated_at IS 'Dấu thời gian quản lý dòng. Khi hiển thị khiếu nại, dùng ngay_cap_nhat.';

COMMENT ON COLUMN public.membership_tiers.min_spending IS 'Ngưỡng chi tiêu 12 tháng mẫu dành cho XiTrum, chưa xác minh theo biểu giá thực tế.';
COMMENT ON COLUMN public.membership_tiers.earn_rate IS 'Tỷ lệ tích điểm mẫu dành cho XiTrum, chưa xác minh theo biểu giá thực tế.';

-- Trên môi trường có dữ liệu cũ, chuyển đối tượng S3 trước khi chạy migration (xem README).
ALTER TABLE public.tep_tin ALTER COLUMN bucket SET DEFAULT 'xitrum-media';
UPDATE public.tep_tin SET bucket = CASE bucket WHEN 'cgv-media' THEN 'xitrum-media' ELSE 'xitrum-private' END
WHERE bucket IN ('cgv-media','cgv-private');
UPDATE public.cau_hinh_he_thong SET gia_tri=gia_tri || jsonb_build_object(
    'bucket_cong_khai',CASE WHEN gia_tri->>'bucket_cong_khai'='cgv-media' THEN 'xitrum-media' ELSE gia_tri->>'bucket_cong_khai' END,
    'bucket_rieng',CASE WHEN gia_tri->>'bucket_rieng'='cgv-private' THEN 'xitrum-private' ELSE gia_tri->>'bucket_rieng' END
)
WHERE khoa='kho_s3' AND (gia_tri->>'bucket_cong_khai'='cgv-media' OR gia_tri->>'bucket_rieng'='cgv-private');

-- migrate:down
DO $$ BEGIN RAISE EXCEPTION 'V006 requires restoring a pre-migration backup'; END $$;
