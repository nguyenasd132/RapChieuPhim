\set ON_ERROR_STOP on
BEGIN;
SET LOCAL timezone = 'Asia/Ho_Chi_Minh';
SET LOCAL plpgsql.check_asserts = on;
\ir support/clock.sql
\ir support/fixtures.sql

DO $$
DECLARE
    khach bigint;
    quan_ly bigint;
    suat bigint;
    ghe_ids int[];
    hang_co_ban bigint;
    hang_cao bigint;
    don_dau don_dat_ve;
    don_hai don_dat_ve;
    yeu_cau yeu_cau_huy_ve;
    khoan_hoan bigint;
    ket_qua jsonb;
    so_du int;
BEGIN
    SELECT ma_nguoi_dung INTO STRICT quan_ly FROM nguoi_dung WHERE email='quanly.q1@xitrum.vn';
    SELECT id INTO STRICT hang_co_ban FROM membership_tiers WHERE name='Standard';
    SELECT id INTO STRICT hang_cao FROM membership_tiers WHERE name='Silver';
    UPDATE membership_tiers SET min_spending=200000,earn_rate=10 WHERE id=hang_cao;
    UPDATE membership_tiers SET earn_rate=5 WHERE id=hang_co_ban;
    INSERT INTO nguoi_dung(ma_vai_tro,ho_ten,email,ma_the_tv)
    VALUES('KHACH_HANG','Khách kiểm thử hạng','test-hang@example.invalid','XT-TEST-HANG')
    RETURNING ma_nguoi_dung INTO khach;
    INSERT INTO price_rules(ticket_type_id,price,priority,valid_from)
    SELECT id,200000,1000,now()::date FROM ticket_types WHERE code='ADULT';
    suat := pg_temp.suat_mau('Test 004 hạng', now() + interval '3 days');
    ghe_ids := pg_temp.ghe_trong(suat, 2);

    don_dau := fn_tao_don('ONLINE',suat,ARRAY[ghe_ids[1]],khach);
    ket_qua := fn_xac_nhan_thanh_toan(don_dau.ma_don,'TEST-HANG-1','MOMO','THANH_CONG');
    ASSERT (ket_qua->>'diem_cong')::int=10;
    ASSERT (SELECT membership_tier_name FROM users WHERE id=khach)='Silver';

    INSERT INTO lich_su_diem(ma_nguoi_dung,so_diem_thay_doi,ly_do) VALUES(khach,-1,'DOI_QUA');
    ASSERT (SELECT membership_tier_id FROM nguoi_dung WHERE ma_nguoi_dung=khach)=hang_cao;
    SELECT diem_tich_luy INTO STRICT so_du FROM nguoi_dung WHERE ma_nguoi_dung=khach;
    ASSERT so_du=9;
    BEGIN
        INSERT INTO lich_su_diem(ma_nguoi_dung,so_diem_thay_doi,ly_do) VALUES(khach,-10,'DOI_QUA');
        RAISE EXCEPTION 'Sổ điểm đã cho trừ quá số dư';
    EXCEPTION WHEN SQLSTATE 'P0001' THEN
        IF split_part(SQLERRM, ':', 1)<>'DIEM_KHONG_DU' THEN RAISE; END IF;
    END;
    ASSERT (SELECT diem_tich_luy FROM nguoi_dung WHERE ma_nguoi_dung=khach)=so_du;
    ASSERT NOT EXISTS (SELECT FROM lich_su_diem WHERE ma_nguoi_dung=khach AND so_diem_thay_doi=-10);

    don_hai := fn_tao_don('ONLINE',suat,ARRAY[ghe_ids[2]],khach,p_points=>1);
    ket_qua := fn_xac_nhan_thanh_toan(don_hai.ma_don,'TEST-HANG-2','MOMO','THANH_CONG');
    ASSERT don_hai.tong_tien=199000 AND (ket_qua->>'diem_cong')::int=19;
    ASSERT (SELECT membership_tier_id FROM nguoi_dung WHERE ma_nguoi_dung=khach)=hang_cao;

    yeu_cau := fn_gui_yeu_cau_huy(don_dau.ma_don,khach,'HUY_VE','Kiểm thử hạng');
    PERFORM fn_duyet_yeu_cau_huy(yeu_cau.ma_yeu_cau,quan_ly,true);
    SELECT id INTO STRICT khoan_hoan FROM refunds WHERE booking_id=don_dau.ma_don;
    PERFORM fn_cap_nhat_hoan(khoan_hoan,'PROCESSING');
    ASSERT (SELECT membership_tier_id FROM nguoi_dung WHERE ma_nguoi_dung=khach)=hang_cao;
    PERFORM fn_cap_nhat_hoan(khoan_hoan,'DONE','TEST-HANG-HOAN');
    ASSERT (SELECT membership_tier_id FROM nguoi_dung WHERE ma_nguoi_dung=khach)=hang_co_ban;

    UPDATE membership_tiers SET min_spending=199000 WHERE id=hang_cao;
    ASSERT fn_tinh_hang(khach)=hang_cao;
    UPDATE don_dat_ve SET ngay_thanh_toan=now()-interval '13 months' WHERE ma_don=don_hai.ma_don;
    ASSERT fn_tinh_hang(khach)=hang_co_ban;
    ASSERT (SELECT diem_tich_luy FROM nguoi_dung WHERE ma_nguoi_dung=khach)=(
        SELECT sum(so_diem_thay_doi) FROM lich_su_diem WHERE ma_nguoi_dung=khach
    );
    RAISE NOTICE 'PASS hạng theo chi tiêu, earn_rate, hoàn tiền và kiểm tra số dư điểm';
END $$;
ROLLBACK;
