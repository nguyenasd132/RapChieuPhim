\set ON_ERROR_STOP on
BEGIN;
SET LOCAL timezone = 'Asia/Ho_Chi_Minh';
SET LOCAL plpgsql.check_asserts = on;
\ir support/clock.sql
\ir support/fixtures.sql

DO $$
DECLARE
    suat bigint;
    ghe_id int;
    khach bigint;
    don_cu don_dat_ve;
    don_moi don_dat_ve;
    diem_truoc int;
    but_toan bigint;
    dem int;
BEGIN
    SELECT ma_nguoi_dung,diem_tich_luy INTO STRICT khach,diem_truoc
    FROM nguoi_dung WHERE email='khach.demo@example.com';
    INSERT INTO lich_su_diem(ma_nguoi_dung,so_diem_thay_doi,ly_do)
        VALUES(khach,7,'DIEU_CHINH') RETURNING ma_lich_su INTO but_toan;
    ASSERT (SELECT balance_after FROM loyalty_transactions WHERE id=but_toan)=diem_truoc+7;

    suat := pg_temp.suat_mau('Test 005 lịch chiếu', now() + interval '1 day');
    ghe_id := (pg_temp.ghe_trong(suat, 1))[1];
    ASSERT EXISTS (SELECT FROM fn_lich_chieu(now()::date, now()::date + 2) WHERE ma_suat = suat);

    ASSERT NOT EXISTS (
        (SELECT * FROM fn_lich_chieu(now()::date,now()::date+2)
         EXCEPT ALL SELECT * FROM v_lich_chieu WHERE ngay_chieu BETWEEN now()::date AND now()::date+2)
        UNION ALL
        (SELECT * FROM v_lich_chieu WHERE ngay_chieu BETWEEN now()::date AND now()::date+2
         EXCEPT ALL SELECT * FROM fn_lich_chieu(now()::date,now()::date+2))
    );
    ASSERT NOT EXISTS (SELECT FROM fn_lich_chieu(now()::date,now()::date+2,1::smallint) WHERE ma_rap<>1);

    INSERT INTO vouchers(code,kind,initial_value,balance,expires_at)
    VALUES('V005-STALE','GIFT',10000,10000,now()+interval '1 day');
    don_cu := fn_tao_don('ONLINE',suat,ARRAY[ghe_id],p_session_id=>'v005-stale',
        p_guest_phone=>'0900000001',p_voucher=>'V005-STALE');
    UPDATE don_dat_ve SET han_thanh_toan=now()-interval '1 minute' WHERE ma_don=don_cu.ma_don;
    UPDATE ghe_theo_suat SET han_giu_ghe=now()-interval '1 minute' WHERE ma_don_giu=don_cu.ma_don;
    don_moi := fn_tao_don('ONLINE',suat,ARRAY[ghe_id],p_session_id=>'v005-new',
        p_guest_phone=>'0900000002',p_voucher=>'V005-STALE');
    ASSERT (SELECT trang_thai FROM don_dat_ve WHERE ma_don=don_cu.ma_don)='CHO_THANH_TOAN';
    ASSERT don_moi.voucher_amount=10000;
    ASSERT (SELECT ma_don_giu FROM ghe_theo_suat WHERE ma_suat=suat AND ma_ghe=ghe_id)=don_moi.ma_don;

    INSERT INTO don_dat_ve(so_don,ma_dat_cho,kenh_ban,session_id,so_dien_thoai_lien_he,ma_suat,han_thanh_toan)
    SELECT 'V005-'||i,'V005-'||i,'ONLINE','V005-batch-'||i,'0900000000',suat,now()-interval '2 days'
    FROM generate_series(1,101) i;
    dem := fn_nha_ghe_het_han();
    ASSERT dem=100;
    ASSERT (SELECT count(*) FROM don_dat_ve WHERE session_id LIKE 'V005-batch-%' AND trang_thai='HET_HAN')=100;
    PERFORM fn_nha_ghe_het_han();
    ASSERT (SELECT trang_thai FROM don_dat_ve WHERE ma_don=don_cu.ma_don)='HET_HAN';
    ASSERT (SELECT ma_don_giu FROM ghe_theo_suat WHERE ma_suat=suat AND ma_ghe=ghe_id)=don_moi.ma_don;

    ASSERT EXISTS(SELECT FROM fn_tim_phim('den long') WHERE ten_phim ILIKE '%Đèn Lồng%');
    ASSERT EXISTS(SELECT FROM fn_tim_phim('ĐÈN LỒNG'));
    ASSERT NOT EXISTS(SELECT FROM fn_tim_phim('%'));
    ASSERT NOT EXISTS(SELECT FROM fn_tim_phim('  '));
    RAISE NOTICE 'PASS V005: nhả ghế theo lô, lịch chiếu, sổ điểm và tìm phim không dấu';
END $$;

DO $bao_cao_doanh_thu$
DECLARE
    gio timestamptz := date_trunc('day', now()) + interval '10 days 12 hours';
    ngay date := gio::date;
    suat bigint;
    suat_khac bigint;
    rap_id smallint;
    phim_id int;
    dinh_dang_id smallint;
    don don_dat_ve;
    bao_cao record;
BEGIN
    suat := pg_temp.suat_mau('Test 005 báo cáo Q1', gio);
    suat_khac := pg_temp.suat_mau('Test 005 báo cáo Q7', gio, 'Q7');
    SELECT p.ma_rap, s.ma_phim, s.ma_dinh_dang INTO STRICT rap_id, phim_id, dinh_dang_id
    FROM suat_chieu s JOIN phong_chieu p USING (ma_phong) WHERE s.ma_suat = suat;

    don := fn_tao_don('ONLINE', suat_khac, pg_temp.ghe_trong(suat_khac, 2),
        p_session_id => 'test-report-q7', p_guest_phone => '0900000001');
    ASSERT fn_xac_nhan_thanh_toan(don.ma_don, 'TEST-REPORT-Q7', 'MOMO', 'THANH_CONG')->>'ket_qua' = 'THANH_CONG';
    don := fn_tao_don('ONLINE', suat, pg_temp.ghe_trong(suat, 1),
        p_session_id => 'test-report-q1', p_guest_phone => '0900000002');
    ASSERT fn_xac_nhan_thanh_toan(don.ma_don, 'TEST-REPORT-Q1', 'MOMO', 'THANH_CONG')->>'ket_qua' = 'THANH_CONG';

    SELECT * INTO STRICT bao_cao FROM fn_bao_cao_doanh_thu(ngay, ngay, rap_id, phim_id, dinh_dang_id);
    ASSERT bao_cao.so_suat = 1 AND bao_cao.ve_ban = 1 AND bao_cao.ty_le_lap_day = 20.0;
    ASSERT bao_cao.dt_ve = don.tien_ve AND bao_cao.dt_thuan = don.tong_tien;
    ASSERT NOT EXISTS (SELECT FROM fn_bao_cao_doanh_thu(ngay + 1, ngay + 1, rap_id, phim_id, dinh_dang_id));
    RAISE NOTICE 'PASS V005: doanh thu, số vé và tỷ lệ lấp đầy theo ngày, rạp, phim và định dạng';
END $bao_cao_doanh_thu$;

DO $cot_thoi_gian$
BEGIN
    ASSERT NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name IN ('audit_logs', 'payment_webhooks', 'lich_su_diem', 'ghe_theo_suat')
          AND column_name IN ('created_at', 'updated_at')
    );
    ASSERT NOT EXISTS (
        SELECT FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
        WHERE t.tgrelid IN ('audit_logs'::regclass, 'payment_webhooks'::regclass, 'lich_su_diem'::regclass, 'ghe_theo_suat'::regclass)
          AND p.proname = 'touch_updated_at'
    );
    RAISE NOTICE 'PASS V005: các bảng được chỉ định không còn cột và trigger cập nhật thời gian tự động';
END $cot_thoi_gian$;
ROLLBACK;
