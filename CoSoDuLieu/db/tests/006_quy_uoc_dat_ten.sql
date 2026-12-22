\set ON_ERROR_STOP on
BEGIN;
SET LOCAL plpgsql.check_asserts = on;
\ir support/clock.sql

DO $$
DECLARE
    detail_code text;
    old_count int;
BEGIN
    ASSERT NOT EXISTS (
        SELECT FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid
        WHERE t.relnamespace='public'::regnamespace AND c.contype IN ('c','u','f')
          AND c.conname !~ CASE c.contype WHEN 'c' THEN '^ck_' WHEN 'u' THEN '^uq_' ELSE '^fk_' END
    );
    ASSERT NOT EXISTS (
        SELECT FROM pg_trigger g JOIN pg_class t ON t.oid=g.tgrelid
        WHERE t.relnamespace='public'::regnamespace AND NOT g.tgisinternal AND g.tgname !~ '^trg_'
    );
    ASSERT to_regclass('public.uq_ve_hieu_luc_ghe_suat') IS NOT NULL;
    ASSERT to_regprocedure('public.fn_tao_yeu_cau_hoan(bigint,text,numeric,bigint,text)') IS NOT NULL;
    ASSERT to_regprocedure('public.fn_cho_hoan(bigint,text,numeric,bigint,text)') IS NULL;

    ASSERT (SELECT http_status FROM ma_loi WHERE ma_loi='KHONG_CO_QUYEN')=403;
    BEGIN
        PERFORM fn_loi('KHONG_CO_QUYEN','Thông báo kiểm thử');
        RAISE EXCEPTION 'fn_loi phải trả lỗi';
    EXCEPTION WHEN SQLSTATE 'P0001' THEN
        GET STACKED DIAGNOSTICS detail_code=PG_EXCEPTION_DETAIL;
        ASSERT detail_code='KHONG_CO_QUYEN' AND SQLERRM='KHONG_CO_QUYEN: Thông báo kiểm thử';
    END;
    ASSERT NOT EXISTS (
        SELECT FROM pg_proc p
        CROSS JOIN LATERAL regexp_matches(p.prosrc,$regex$(?:fn_loi\(\s*|'ma_loi',\s*)'([A-Z_]+)'$regex$,'g') AS m
        LEFT JOIN ma_loi l ON l.ma_loi=m[1]
        WHERE p.pronamespace='public'::regnamespace AND l.ma_loi IS NULL
    );
    ASSERT NOT EXISTS (
        SELECT FROM pg_proc p WHERE p.pronamespace='public'::regnamespace
          AND p.prosrc ~ $regex$RAISE +EXCEPTION +'[A-Z][A-Z_]+(?:'|:)$regex$
    );
    ASSERT NOT EXISTS (
        SELECT FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='password_hash'
    );
    ASSERT (SELECT membership_tier_name FROM users WHERE email='khach.demo@example.com') IS NOT NULL;
    SELECT count(*) INTO old_count FROM dinh_dang_chieu;
    BEGIN
        INSERT INTO formats(code,name) VALUES('TEST-V006','Test chỉ đọc');
        RAISE EXCEPTION 'View phải ngăn ghi trực tiếp';
    EXCEPTION WHEN SQLSTATE 'P0001' THEN
        GET STACKED DIAGNOSTICS detail_code=PG_EXCEPTION_DETAIL;
        ASSERT detail_code='VIEW_CHI_DOC';
    END;
    ASSERT (SELECT count(*) FROM dinh_dang_chieu)=old_count;
    ASSERT col_description('nguoi_dung'::regclass,
       (SELECT attnum FROM pg_attribute WHERE attrelid='nguoi_dung'::regclass AND attname='ngay_tao')) LIKE 'Nguồn chuẩn%';
    ASSERT NOT EXISTS (SELECT FROM tep_tin WHERE bucket IN ('cgv-media','cgv-private'));
    ASSERT (fn_cau_hinh('kho_s3','bucket_cong_khai') #>> '{}')='xitrum-media';
    RAISE NOTICE 'PASS V006: tên đối tượng, mã lỗi, view chỉ đọc và bucket XiTrum';
END $$;

ROLLBACK;
