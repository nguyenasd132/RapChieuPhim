-- migrate:up
CREATE OR REPLACE FUNCTION public.fn_tra_uu_dai(p_don bigint) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    d don_dat_ve;
    v vouchers;
    redemption voucher_redemptions;
    reversed_time timestamptz;
    diem_thay_doi int;
    diem_can_thu_hoi int;
    so_du_diem int;
    diem_thu_hoi int;
BEGIN
    SELECT * INTO STRICT d FROM don_dat_ve WHERE ma_don=p_don FOR UPDATE;
    diem_thay_doi := d.points_used - d.diem_cong;
    IF diem_thay_doi < 0 THEN
        -- Khóa cùng dòng mà trigger sổ điểm cập nhật khi khách đổi điểm.
        SELECT diem_tich_luy INTO STRICT so_du_diem
        FROM nguoi_dung WHERE ma_nguoi_dung=d.ma_nguoi_dung FOR UPDATE;
        diem_can_thu_hoi := -diem_thay_doi;
        diem_thu_hoi := least(diem_can_thu_hoi, so_du_diem);
        diem_thay_doi := -diem_thu_hoi;

        IF diem_thu_hoi < diem_can_thu_hoi THEN
            INSERT INTO audit_logs(action,entity_type,entity_id,new_value)
            VALUES ('THIEU_DIEM_KHI_HOAN','don_dat_ve',d.ma_don,
                jsonb_build_object('ma_nguoi_dung',d.ma_nguoi_dung,
                    'diem_can_thu_hoi',diem_can_thu_hoi,'diem_da_thu_hoi',diem_thu_hoi,
                    'diem_thieu',diem_can_thu_hoi-diem_thu_hoi));
        END IF;
    END IF;
    IF diem_thay_doi <> 0 THEN
        INSERT INTO lich_su_diem(ma_nguoi_dung,ma_don,so_diem_thay_doi,ly_do)
        VALUES(d.ma_nguoi_dung,d.ma_don,diem_thay_doi,'HOAN_VE');
    END IF;

    UPDATE promotion_usages SET reversed_at=clock_timestamp()
    WHERE booking_id=d.ma_don AND reversed_at IS NULL;
    IF FOUND THEN UPDATE khuyen_mai SET so_luot_da_dung=greatest(0,so_luot_da_dung-1) WHERE ma_km=d.ma_km; END IF;

    UPDATE voucher_redemptions SET reversed_at=clock_timestamp()
    WHERE booking_id=d.ma_don AND voucher_id=d.voucher_id AND reversed_at IS NULL
    RETURNING * INTO redemption;
    IF NOT FOUND THEN RETURN; END IF;

    SELECT * INTO STRICT v FROM vouchers WHERE id=redemption.voucher_id FOR UPDATE;
    reversed_time := clock_timestamp();
    IF v.expires_at<=reversed_time THEN
        INSERT INTO audit_logs(action,entity_type,entity_id,new_value)
        VALUES('VOUCHER_HET_HAN_KHI_HOAN','voucher_redemptions',redemption.id,
            jsonb_build_object('booking_id',d.ma_don,'voucher_id',v.id,'amount',redemption.amount,'expires_at',v.expires_at));
    ELSE
        -- Hoàn số dư. Chỉ mở lại voucher đã dùng hết, giữ nguyên voucher bị vô hiệu hóa.
        UPDATE vouchers SET balance=balance+redemption.amount,
            status=CASE WHEN status='USED_UP' THEN 'ACTIVE' ELSE status END
        WHERE id=v.id;
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.fn_tao_yeu_cau_hoan(p_don bigint, p_reason text, p_amount numeric, p_actor bigint, p_note text) RETURNS void
    LANGUAGE plpgsql AS $$
DECLARE payment giao_dich_thanh_toan;
BEGIN
    SELECT * INTO STRICT payment FROM giao_dich_thanh_toan WHERE ma_don=p_don
        AND loai_giao_dich='THANH_TOAN' AND trang_thai='THANH_CONG';
    IF p_amount>payment.so_tien THEN PERFORM fn_loi('SAI_SO_TIEN','Số tiền hoàn không hợp lệ'); END IF;
    PERFORM 1 FROM ve_dien_tu WHERE ma_don=p_don ORDER BY ma_ve FOR UPDATE;
    IF p_reason IS DISTINCT FROM 'SHOWTIME_CANCELLED'
       AND EXISTS(SELECT FROM ve_dien_tu WHERE ma_don=p_don AND trang_thai='DA_SOAT') THEN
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
    -- Giữ lịch sử của vé đã soát khi quản lý hủy suất.
    UPDATE ve_dien_tu SET trang_thai='DA_HUY' WHERE ma_don=p_don AND trang_thai='CHUA_SU_DUNG';
    UPDATE ghe_theo_suat SET trang_thai='TRONG',ma_don_giu=NULL,han_giu_ghe=NULL WHERE ma_don_giu=p_don;
END $$;

-- migrate:down
DO $$ BEGIN RAISE EXCEPTION 'V007 requires restoring a pre-migration backup'; END $$;
