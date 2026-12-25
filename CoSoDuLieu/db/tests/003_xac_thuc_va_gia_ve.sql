\set ON_ERROR_STOP on
BEGIN;
SET LOCAL timezone = 'Asia/Ho_Chi_Minh';
SET LOCAL plpgsql.check_asserts = on;
\ir support/clock.sql
\ir support/fixtures.sql

CREATE FUNCTION pg_temp.ky_vong_ma(p_sql text, p_ma text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    BEGIN
        EXECUTE p_sql;
    EXCEPTION WHEN SQLSTATE 'P0001' THEN
        IF split_part(SQLERRM, ':', 1)=p_ma THEN RETURN; END IF;
        RAISE;
    END;
    RAISE EXCEPTION 'Không nhận được lỗi %', p_ma;
END $$;

DO $$
DECLARE
    ca ca_lam;
    s bigint;
    ghe_id int;
    ghe_vip int;
    khach bigint;
    nv_rap_khac bigint;
    loai bigint;
    loai_tre bigint;
    loai_nguoi_lon bigint;
    ho_so customer_verifications;
    don don_dat_ve;
    ve ve_dien_tu;
    ve_da_xac_thuc ve_dien_tu;
    ket_qua jsonb;
BEGIN
    ca := pg_temp.ca_mau('test-003-xac-thuc');
    SELECT ma_nguoi_dung INTO STRICT khach FROM nguoi_dung WHERE email='khach.demo@example.com';
    SELECT ma_nguoi_dung INTO STRICT nv_rap_khac FROM nguoi_dung WHERE email='ngocanh.nv@xitrum.vn';
    SELECT id INTO STRICT loai FROM ticket_types
    WHERE code='U22' AND name='Thành viên U22 (≤ 22 tuổi)' AND min_age=12 AND max_age=22;
    ASSERT NOT EXISTS(SELECT FROM ticket_types WHERE code='U23' OR (code IN ('CHILD','SENIOR') AND online_allowed));
    SELECT id INTO STRICT loai_tre FROM ticket_types WHERE code='CHILD';
    SELECT id INTO STRICT loai_nguoi_lon FROM ticket_types WHERE code='ADULT';
    s := pg_temp.suat_mau('Test 003 xác thực', now() + interval '1 hour');
    ghe_id := (pg_temp.ghe_trong(s, 1))[1];
    ghe_vip := (pg_temp.ghe_trong(s, 1, 'VIP'))[1];

    ASSERT fn_gia_ve(s,ghe_vip,loai_nguoi_lon)-fn_gia_ve(s,ghe_id,loai_nguoi_lon)=5500;
    ASSERT fn_gia_ve(s,ghe_vip,loai)-fn_gia_ve(s,ghe_id,loai)=5500;
    ASSERT (SELECT array_agg(DISTINCT price ORDER BY price) FROM price_rules
        WHERE ticket_type_id=loai_nguoi_lon AND seat_type_id IS NULL)=ARRAY[70000,85000,100000]::numeric[];
    UPDATE price_rules SET is_active=false WHERE ticket_type_id=loai_nguoi_lon;
    ASSERT fn_gia_ve(s,ghe_id,loai_nguoi_lon)=(SELECT gia_thuong FROM suat_chieu WHERE ma_suat=s);
    UPDATE price_rules SET is_active=true WHERE ticket_type_id=loai_nguoi_lon;
    PERFORM pg_temp.ky_vong_ma(
        format('SELECT fn_tao_don(%L,%s,ARRAY[%s],%s,p_loai_ve=>ARRAY[%L])','ONLINE',s,ghe_id,khach,'CHILD'),
        'LOAI_VE_KHONG_HOP_LE');
    PERFORM pg_temp.ky_vong_ma(
        format('SELECT fn_tao_don(%L,%s,ARRAY[%s],%s,p_loai_ve=>ARRAY[%L])','ONLINE',s,ghe_id,khach,'SENIOR'),
        'LOAI_VE_KHONG_HOP_LE');
    -- Hồ sơ khác loại và hồ sơ U22 hết hạn đều không mở khóa giá U22 online.
    INSERT INTO customer_verifications(user_id,ticket_type_id,doc_type,status,verified_by,verified_at,expires_at)
    VALUES (khach,loai,'CCCD','VERIFIED',ca.ma_nhan_vien,now()-interval '2 days',now()-interval '1 day'),
           (khach,loai_tre,'BIRTH_CERT','VERIFIED',ca.ma_nhan_vien,now()-interval '1 day',now()+interval '1 day');
    PERFORM pg_temp.ky_vong_ma(
        format('SELECT fn_tao_don(%L,%s,ARRAY[%s],%s,p_loai_ve=>ARRAY[%L])','ONLINE',s,ghe_id,khach,'U22'),
        'CAN_XAC_THUC_TRUOC');

    UPDATE price_rules SET is_active=false WHERE ticket_type_id=loai;
    INSERT INTO price_rules(price,valid_from,priority) VALUES (1,now()::date,1000);
    PERFORM pg_temp.ky_vong_ma(
        format('SELECT fn_tao_don(%L,%s,ARRAY[%s],p_ma_ca=>%s,p_loai_ve=>ARRAY[%L])','TAI_QUAY',s,ghe_id,ca.ma_ca,'U22'),
        'THIEU_LUAT_GIA');
    DELETE FROM price_rules WHERE ticket_type_id IS NULL AND price=1 AND priority=1000;
    UPDATE price_rules SET is_active=true WHERE ticket_type_id=loai;

    -- Mua tại quầy không có hồ sơ. Vé cần được nhân viên xác thực trước khi soát.
    don := fn_tao_don('TAI_QUAY',s,ARRAY[ghe_id],p_ma_ca=>ca.ma_ca,p_loai_ve=>ARRAY['U22']);
    PERFORM fn_xac_nhan_thanh_toan(don.ma_don,'U22-QUAY','TIEN_MAT','THANH_CONG');
    SELECT * INTO STRICT ve FROM ve_dien_tu WHERE ma_don=don.ma_don;
    UPDATE cau_hinh_he_thong SET gia_tri=jsonb_set(gia_tri,'{mo_truoc_phut}','1440') WHERE khoa='soat_ve';
    ket_qua := fn_soat_ve(ve.ma_qr::text,ca.ma_nhan_vien,s);
    ASSERT ket_qua->>'ma_loi'='CAN_XAC_THUC';
    PERFORM pg_temp.ky_vong_ma(
        format('SELECT fn_xac_thuc_ve(%L,%s,%L)',ve.so_ve,khach,'CCCD'),'KHONG_CO_QUYEN');
    PERFORM pg_temp.ky_vong_ma(
        format('SELECT fn_xac_thuc_ve(%L,%s,%L)',ve.so_ve,nv_rap_khac,'CCCD'),'SAI_RAP');
    PERFORM pg_temp.ky_vong_ma(
        format('SELECT fn_xac_thuc_ve(%L,%s,%L)',ve.so_ve,ca.ma_nhan_vien,'XXX'),'GIAY_TO_KHONG_HOP_LE');
    ve_da_xac_thuc := fn_xac_thuc_ve(ve.so_ve,ca.ma_nhan_vien,'CCCD');
    ASSERT ve_da_xac_thuc.verified_by=ca.ma_nhan_vien AND ve_da_xac_thuc.verified_at IS NOT NULL;
    ASSERT to_jsonb(fn_xac_thuc_ve(ve.ma_qr::text,ca.ma_nhan_vien,'VNEID'))=to_jsonb(ve_da_xac_thuc);
    ASSERT (SELECT count(*) FROM audit_logs WHERE entity_type='ve_dien_tu'
        AND entity_id=ve.ma_ve AND action='XAC_THUC_VE' AND actor_id=ca.ma_nhan_vien)=1;
    ASSERT fn_soat_ve(repeat('-',36),ca.ma_nhan_vien,s)->>'ma_loi'='VE_KHONG_TON_TAI';
    ASSERT (fn_soat_ve(ve.so_ve,ca.ma_nhan_vien,s)->>'hop_le')::boolean;
    PERFORM pg_temp.ky_vong_ma(
        format('SELECT fn_xac_thuc_ve(%L,%s,%L)',ve.so_ve,ca.ma_nhan_vien,'CCCD'),'VE_DA_SU_DUNG');

    INSERT INTO customer_verifications(user_id,ticket_type_id,doc_type,status,verified_by,verified_at,expires_at)
    VALUES(khach,loai,'CCCD','VERIFIED',ca.ma_nhan_vien,now()-interval '1 minute',now()+interval '1 day')
    RETURNING * INTO ho_so;
    SELECT gs.ma_ghe INTO STRICT ghe_id FROM ghe_theo_suat gs JOIN ghe g USING(ma_ghe)
        WHERE gs.ma_suat=s AND gs.trang_thai='TRONG' AND g.loai_ghe='THUONG'
        ORDER BY gs.ma_ghe LIMIT 1;
    don := fn_tao_don('ONLINE',s,ARRAY[ghe_id],khach,p_nen_tang=>'MOBILE',p_loai_ve=>ARRAY['U22']);
    PERFORM fn_xac_nhan_thanh_toan(don.ma_don,'U22-ONLINE','MOMO','THANH_CONG');
    SELECT * INTO STRICT ve FROM ve_dien_tu WHERE ma_don=don.ma_don;
    ASSERT ve.verified_at=ho_so.verified_at AND ve.verified_by=ho_so.verified_by;
    UPDATE ve_dien_tu SET trang_thai='DA_HUY' WHERE ma_ve=ve.ma_ve;
    PERFORM pg_temp.ky_vong_ma(
        format('SELECT fn_xac_thuc_ve(%L,%s,%L)',ve.so_ve,ca.ma_nhan_vien,'CCCD'),'VE_DA_HUY');
    RAISE NOTICE 'PASS U22 tại quầy và online, kiểm tra quyền, loại vé chỉ bán tại quầy và luật giá';
END $$;

ROLLBACK;
