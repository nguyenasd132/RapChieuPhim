\set ON_ERROR_STOP on
BEGIN;
SET LOCAL timezone = 'Asia/Ho_Chi_Minh';
SET LOCAL plpgsql.check_asserts = on;

DO $tv3_quay_bap_nuoc$
DECLARE
    nhan_vien bigint := (SELECT ma_nguoi_dung FROM nguoi_dung WHERE email='thuha.nv@xitrum.vn');
BEGIN
    ASSERT EXISTS (SELECT 1 FROM information_schema.columns
        WHERE table_schema='public' AND table_name='chi_tiet_combo' AND column_name='prepared_at'),
        'Thiếu thời điểm chuẩn bị món';
    ASSERT EXISTS (SELECT 1 FROM information_schema.columns
        WHERE table_schema='public' AND table_name='chi_tiet_combo' AND column_name='prepared_by'),
        'Thiếu nhân viên chuẩn bị món';
    ASSERT to_regclass('public.tv3_ton_kho') IS NOT NULL, 'Thiếu bảng tồn kho TV3';
    ASSERT to_regclass('public.tv3_lich_su_kho') IS NOT NULL, 'Thiếu nhật ký kho TV3';
    ASSERT fn_co_quyen(nhan_vien,'bap_nuoc:xem'), 'Nhân viên bán vé thiếu quyền xem hàng đợi';
    ASSERT fn_co_quyen(nhan_vien,'bap_nuoc:chuan_bi'), 'Nhân viên bán vé thiếu quyền chuẩn bị món';
    ASSERT fn_co_quyen(nhan_vien,'bap_nuoc:giao'), 'Nhân viên bán vé thiếu quyền giao món';
    ASSERT fn_co_quyen(nhan_vien,'bap_nuoc:nhap_kho'), 'Nhân viên bán vé thiếu quyền nhập kho';
END $tv3_quay_bap_nuoc$;

ROLLBACK;
