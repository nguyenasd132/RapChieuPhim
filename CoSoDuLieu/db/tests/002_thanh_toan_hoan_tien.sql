\set ON_ERROR_STOP on
BEGIN;
SET LOCAL timezone = 'Asia/Ho_Chi_Minh';
SET LOCAL plpgsql.check_asserts = on;
\ir support/clock.sql
\ir support/fixtures.sql
DO $$
DECLARE
    s bigint;
    g int;
    customer bigint := (SELECT ma_nguoi_dung FROM nguoi_dung WHERE email='khach.demo@example.com');
    manager bigint := (SELECT ma_nguoi_dung FROM nguoi_dung WHERE email='quanly.q1@xitrum.vn');
    d don_dat_ve;
    r refunds;
    voucher bigint;
    original_points int;
BEGIN
    s := pg_temp.suat_mau('Test 002 callback', now() + interval '4 days');
    g := (pg_temp.ghe_trong(s, 1))[1];
    d := fn_tao_don('ONLINE',s,ARRAY[g],p_session_id=>'tv2',p_guest_phone=>'0900000000');
    PERFORM fn_xac_nhan_thanh_toan(d.ma_don,'LATE','MOMO','CHO_XU_LY');
    ASSERT fn_callback('LATE','MOMO','A',d.tong_tien,true,false,'{}')='IGNORED';
    ASSERT fn_callback('LATE','MOMO','A',1,true,true,'{}')='AMOUNT_MISMATCH';
    UPDATE don_dat_ve SET han_thanh_toan=now()-interval '1 minute' WHERE ma_don=d.ma_don;
    UPDATE ghe_theo_suat SET han_giu_ghe=now()-interval '1 minute' WHERE ma_don_giu=d.ma_don;
    PERFORM fn_nha_ghe_het_han();
    ASSERT fn_callback('LATE','MOMO','A',d.tong_tien,true,true,'{}')='LATE_REFUND';
    ASSERT fn_callback('LATE','MOMO','A',d.tong_tien,true,true,'{}')='DUPLICATE';
    SELECT * INTO STRICT r FROM refunds WHERE booking_id=d.ma_don;
    ASSERT r.status='REQUESTED' AND NOT EXISTS(SELECT FROM ve_dien_tu WHERE ma_don=d.ma_don);
    PERFORM fn_cap_nhat_hoan(r.id,'FAILED');
    ASSERT (SELECT trang_thai FROM don_dat_ve WHERE ma_don=d.ma_don)='HET_HAN';
    PERFORM fn_cap_nhat_hoan(r.id,'DONE','LATE-REFUND');
    ASSERT (SELECT trang_thai FROM don_dat_ve WHERE ma_don=d.ma_don)='HET_HAN';
    ASSERT (SELECT count(*) FROM payment_webhooks WHERE merchant_txn_ref='LATE')=4;
    INSERT INTO price_rules(ticket_type_id,valid_from,price,priority)
        SELECT id,now()::date,100000,100 FROM ticket_types WHERE code='STUDENT';
    INSERT INTO customer_verifications(user_id,ticket_type_id,doc_type,status,verified_by,verified_at,expires_at)
        SELECT customer,id,'STUDENT_CARD','VERIFIED',manager,now()-interval '1 minute',now()+interval '1 day'
        FROM ticket_types WHERE code='STUDENT';
    INSERT INTO vouchers(code,kind,initial_value,balance,expires_at)
        VALUES('TEST-GIFT','GIFT',50000,50000,now()+interval '1 day') RETURNING id INTO voucher;
    SELECT diem_tich_luy INTO STRICT original_points FROM nguoi_dung WHERE ma_nguoi_dung=customer;
    d := fn_tao_don('ONLINE',s,ARRAY[g],customer,p_loai_ve=>ARRAY['STUDENT'],p_voucher=>'TEST-GIFT',p_points=>1);
    ASSERT d.tong_tien=49000;
    BEGIN
        PERFORM fn_tao_don('ONLINE',s,ARRAY[g],p_session_id=>'other',p_guest_phone=>'0900000001');
        RAISE EXCEPTION 'Seat lock missing';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT LIKE 'GHE_DA_CO_NGUOI_GIU%' THEN RAISE; END IF;
    END;
    PERFORM fn_xac_nhan_thanh_toan(d.ma_don,'OK-1','MOMO','CHO_XU_LY');
    ASSERT fn_callback('OK-1','MOMO','B',49000,true,true,'{}')='CONFIRMED';
    ASSERT fn_callback('OK-1','MOMO','B',49000,true,true,'{}')='DUPLICATE';
    ASSERT (SELECT count(*) FROM ve_dien_tu WHERE ma_don=d.ma_don AND requires_verification AND gia_ve=100000)=1;
    ASSERT (SELECT balance FROM vouchers WHERE id=voucher)=0;
    PERFORM fn_huy_suat(s,manager,'TEST');
    SELECT * INTO STRICT r FROM refunds WHERE booking_id=d.ma_don;
    ASSERT r.status='REQUESTED' AND (SELECT trang_thai FROM don_dat_ve WHERE ma_don=d.ma_don)='DA_THANH_TOAN';
    PERFORM fn_cap_nhat_hoan(r.id,'PROCESSING');
    PERFORM fn_cap_nhat_hoan(r.id,'FAILED');
    ASSERT (SELECT doanh_thu_thuan FROM v_doanh_thu_don WHERE ma_don=d.ma_don)=49000;
    PERFORM fn_cap_nhat_hoan(r.id,'DONE','REFUND-TEST');
    PERFORM fn_cap_nhat_hoan(r.id,'DONE','REFUND-TEST');
    ASSERT (SELECT doanh_thu_thuan FROM v_doanh_thu_don WHERE ma_don=d.ma_don)=0;
    ASSERT (SELECT balance FROM vouchers WHERE id=voucher)=50000;
    ASSERT (SELECT reversed_at FROM voucher_redemptions WHERE booking_id=d.ma_don) IS NOT NULL;
    ASSERT (SELECT diem_tich_luy FROM nguoi_dung WHERE ma_nguoi_dung=customer)=original_points;
    ASSERT (SELECT count(*) FROM audit_logs WHERE entity_type='refunds' AND entity_id=r.id)>=4;
    RAISE NOTICE 'PASS callback, refund, prices, guest, voucher, points, cancelled screening';
END $$;

CREATE FUNCTION pg_temp.ky_vong_loi_002(p_sql text,p_ma text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    BEGIN
        EXECUTE p_sql;
    EXCEPTION WHEN SQLSTATE 'P0001' OR check_violation THEN
        IF split_part(SQLERRM,':',1)=p_ma OR SQLSTATE=p_ma THEN RETURN; END IF;
        RAISE;
    END;
    RAISE EXCEPTION 'Không nhận được lỗi kỳ vọng %',p_ma;
END $$;

DO $$
DECLARE
    suat bigint;
    ghe_ids int[];
    khach bigint;
    quan_ly bigint;
    the_gift bigint;
    ma_km_test int;
    don don_dat_ve;
    don_khach_le don_dat_ve;
    khoan_hoan refunds;
    v_ref text;
    v_loi text;
    points_left int;
    usage_id bigint;
BEGIN
    SELECT ma_nguoi_dung INTO STRICT khach FROM nguoi_dung WHERE email='khach.demo@example.com';
    SELECT ma_nguoi_dung INTO STRICT quan_ly FROM nguoi_dung WHERE email='quanly.q1@xitrum.vn';
    suat := pg_temp.suat_mau('Test 002 hoàn tiền', now() + interval '3 days');
    ghe_ids := pg_temp.ghe_trong(suat, 3);
    INSERT INTO vouchers(code,kind,initial_value,balance,expires_at)
        VALUES('TEST-V004','GIFT',10000,10000,now()+interval '1 minute') RETURNING id INTO the_gift;
    PERFORM pg_temp.ky_vong_loi_002(format(
        'SELECT fn_tao_don(%L,%s,ARRAY[%s],%s,p_voucher=>%L)','ONLINE',suat,ghe_ids[1],khach,'TEST-V004'),
        'VOUCHER_KHONG_HOP_LE');
    UPDATE vouchers SET expires_at=now()+interval '1 day' WHERE id=the_gift;

    FOREACH v_loi IN ARRAY ARRAY['VOUCHER_KHONG_DU','DIEM_KHONG_DU'] LOOP
        v_ref := 'TV4-'||v_loi;
        IF v_loi='VOUCHER_KHONG_DU' THEN
            don := fn_tao_don('ONLINE',suat,ARRAY[ghe_ids[1]],khach,p_voucher=>'TEST-V004');
            UPDATE vouchers SET balance=0 WHERE id=the_gift;
        ELSE
            don := fn_tao_don('ONLINE',suat,ARRAY[ghe_ids[1]],khach,p_points=>1);
            SELECT diem_tich_luy INTO STRICT points_left FROM nguoi_dung WHERE ma_nguoi_dung=khach;
            INSERT INTO lich_su_diem(ma_nguoi_dung,so_diem_thay_doi,ly_do) VALUES(khach,-points_left,'DOI_QUA');
        END IF;
        PERFORM fn_xac_nhan_thanh_toan(don.ma_don,v_ref,'MOMO','CHO_XU_LY');
        ASSERT fn_callback(v_ref,'MOMO',v_ref,don.tong_tien,true,true,'{}')='LATE_REFUND';
        ASSERT fn_callback(v_ref,'MOMO',v_ref,don.tong_tien,true,true,'{}')='DUPLICATE';
        ASSERT (SELECT trang_thai FROM don_dat_ve WHERE ma_don=don.ma_don)='HET_HAN';
        ASSERT (SELECT ma_loi FROM giao_dich_thanh_toan WHERE ma_tham_chieu=v_ref AND trang_thai='CHO_DOI_SOAT')=v_loi;
        ASSERT (SELECT trang_thai FROM ghe_theo_suat WHERE ma_suat=suat AND ma_ghe=ghe_ids[1])='TRONG';
        ASSERT NOT EXISTS(SELECT FROM ve_dien_tu WHERE ma_don=don.ma_don);
        SELECT * INTO STRICT khoan_hoan FROM refunds WHERE booking_id=don.ma_don;
        ASSERT khoan_hoan.reason_code='SYSTEM_ERROR' AND khoan_hoan.amount=don.tong_tien;
        PERFORM fn_cap_nhat_hoan(khoan_hoan.id,'DONE',v_ref||'-REFUND');
        ASSERT (SELECT trang_thai FROM don_dat_ve WHERE ma_don=don.ma_don)='HET_HAN';
        PERFORM pg_temp.ky_vong_loi_002(format(
            'SELECT fn_cap_nhat_hoan(%s,%L)',khoan_hoan.id,'PROCESSING'),'SAI_TRANG_THAI_HOAN');
    END LOOP;

    don_khach_le := fn_tao_don('ONLINE',suat,ARRAY[ghe_ids[1]],p_session_id=>'V004-GUEST',
        p_guest_email=>'guest-test@example.invalid',p_guest_phone=>'0900000040');
    PERFORM pg_temp.ky_vong_loi_002(format(
        'UPDATE don_dat_ve SET trang_thai=%L,tong_tien=tong_tien-1,points_discount=points_discount+1 WHERE ma_don=%s',
        'HET_HAN',don_khach_le.ma_don),'DON_DA_KHOA');
    PERFORM fn_xac_nhan_thanh_toan(don_khach_le.ma_don,'V004-FAIL','MOMO','CHO_XU_LY');
    ASSERT fn_callback('V004-FAIL','MOMO','V004-FAIL-TXN',don_khach_le.tong_tien,false,true,'{}')='FAILED';
    ASSERT (SELECT process_result FROM payment_webhooks WHERE merchant_txn_ref='V004-FAIL')='FAILED';
    ASSERT (SELECT trang_thai FROM giao_dich_thanh_toan WHERE ma_tham_chieu='V004-FAIL')='THAT_BAI';

    PERFORM fn_xac_nhan_thanh_toan(don_khach_le.ma_don,'V004-ERROR','MOMO','CHO_XU_LY');
    -- Giả lập lỗi nội bộ sau khi nhận webhook, ngay ở bước ghi giao dịch.
    ALTER TABLE giao_dich_thanh_toan ADD CONSTRAINT test_v004_force_error
        CHECK (ma_tham_chieu<>'V004-ERROR' OR trang_thai<>'THANH_CONG');
    ASSERT fn_callback('V004-ERROR','MOMO','V004-ERROR-TXN',don_khach_le.tong_tien,true,true,'{}')='ERROR';
    ASSERT EXISTS(SELECT FROM payment_webhooks WHERE merchant_txn_ref='V004-ERROR' AND processed
        AND process_result='ERROR' AND error_message LIKE '%test_v004_force_error%');
    ASSERT (SELECT trang_thai FROM giao_dich_thanh_toan WHERE ma_tham_chieu='V004-ERROR')='CHO_XU_LY';
    ASSERT NOT EXISTS(SELECT FROM ve_dien_tu WHERE ma_don=don_khach_le.ma_don);
    ALTER TABLE giao_dich_thanh_toan DROP CONSTRAINT test_v004_force_error;
    ASSERT fn_callback('V004-ERROR','MOMO','V004-ERROR-TXN',don_khach_le.tong_tien,true,true,'{}')='CONFIRMED';

    -- Giữ đẳng thức tổng tiền để các case kiểm tra trigger thay vì CHECK số học.
    PERFORM pg_temp.ky_vong_loi_002(format(
        'UPDATE don_dat_ve SET tong_tien=tong_tien-1,voucher_amount=voucher_amount+1 WHERE ma_don=%s',don_khach_le.ma_don),'DON_DA_KHOA');
    PERFORM pg_temp.ky_vong_loi_002(format(
        'UPDATE don_dat_ve SET points_used=points_used+1 WHERE ma_don=%s',don_khach_le.ma_don),'DON_DA_KHOA');
    PERFORM pg_temp.ky_vong_loi_002(format(
        'UPDATE don_dat_ve SET tong_tien=tong_tien-1,points_discount=points_discount+1 WHERE ma_don=%s',don_khach_le.ma_don),'DON_DA_KHOA');
    PERFORM pg_temp.ky_vong_loi_002(
        'INSERT INTO notifications(type,title,body,channel) VALUES (''REFUND'',''test'',''test'',''INAPP'')','23514');

    INSERT INTO khuyen_mai(ma_code,ten_chuong_trinh,loai_giam,gia_tri_giam,gioi_han_luot,han_su_dung,stackable,per_user_limit)
        VALUES ('TEST-V004','Test đảo ưu đãi','SO_TIEN',1000,10,now()+interval '1 day',true,1)
        RETURNING ma_km INTO ma_km_test;
    UPDATE vouchers SET balance=10000 WHERE id=the_gift;
    don := fn_tao_don('ONLINE',suat,ARRAY[ghe_ids[2]],khach,p_ma_code=>'TEST-V004',p_voucher=>'TEST-V004');
    PERFORM fn_xac_nhan_thanh_toan(don.ma_don,'V004-REVERSAL','MOMO','THANH_CONG');
    SELECT id INTO STRICT usage_id FROM promotion_usages WHERE booking_id=don.ma_don;
    UPDATE vouchers SET expires_at=now()-interval '1 minute' WHERE id=the_gift;

    PERFORM fn_tao_don('ONLINE',suat,ARRAY[ghe_ids[3]],p_session_id=>'V004-SMS',p_guest_phone=>'0900000041');
    PERFORM fn_huy_suat(suat,quan_ly,'Kiểm tra thông báo và hoàn tiền');
    ASSERT EXISTS(SELECT FROM notifications WHERE type='SHOWTIME_CANCELLED' AND channel='EMAIL'
        AND user_id IS NULL AND recipient='guest-test@example.invalid' AND ref_id=don_khach_le.ma_don);
    ASSERT EXISTS(SELECT FROM notifications WHERE type='SHOWTIME_CANCELLED' AND channel='SMS'
        AND user_id IS NULL AND recipient='0900000041');
    SELECT * INTO STRICT khoan_hoan FROM refunds WHERE booking_id=don_khach_le.ma_don;
    PERFORM fn_cap_nhat_hoan(khoan_hoan.id,'FAILED');
    PERFORM pg_temp.ky_vong_loi_002(format(
        'UPDATE refunds SET status=%L WHERE id=%s','REQUESTED',khoan_hoan.id),'SAI_TRANG_THAI_HOAN');
    PERFORM fn_cap_nhat_hoan(khoan_hoan.id,'PROCESSING');
    PERFORM fn_cap_nhat_hoan(khoan_hoan.id,'DONE','V004-GUEST-REFUND');
    ASSERT EXISTS(SELECT FROM notifications WHERE type='REFUND' AND channel='EMAIL' AND user_id IS NULL
        AND recipient='guest-test@example.invalid' AND ref_id=khoan_hoan.id);

    SELECT * INTO STRICT khoan_hoan FROM refunds WHERE booking_id=don.ma_don;
    PERFORM fn_cap_nhat_hoan(khoan_hoan.id,'DONE','V004-REVERSAL-REFUND');
    ASSERT (SELECT reversed_at FROM promotion_usages WHERE id=usage_id) IS NOT NULL;
    ASSERT (SELECT so_luot_da_dung FROM khuyen_mai WHERE ma_km=ma_km_test)=0;
    ASSERT (SELECT reversed_at FROM voucher_redemptions WHERE booking_id=don.ma_don) IS NOT NULL;
    ASSERT (SELECT balance FROM vouchers WHERE id=the_gift)=0;
    ASSERT EXISTS(SELECT FROM audit_logs WHERE action='VOUCHER_HET_HAN_KHI_HOAN'
        AND (new_value->>'booking_id')::bigint=don.ma_don);
    RAISE NOTICE 'PASS V004: webhook, thiếu ưu đãi, hoàn tiền, đảo ưu đãi và thông báo khách vãng lai';
END $$;

ROLLBACK;
