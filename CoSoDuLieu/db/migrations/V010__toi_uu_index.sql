-- migrate:up
-- =============================================================================
-- V010: Tối ưu hóa indexing CSDL
--   - Thêm index đầy đủ cho yeu_cau_huy_ve(ma_don, ma_yeu_cau DESC) loại bỏ Seq Scan
--   - Thêm index cho khieu_nai(ma_nguoi_dung, ngay_gui DESC) cho lịch sử khiếu nại khách
--   - Gỡ bỏ 3 index trùng lặp thừa trên refunds, don_dat_ve, ghe_theo_suat
-- =============================================================================

CREATE INDEX IF NOT EXISTS ix_yeu_cau_huy_ve_ma_don_moi_nhat
    ON public.yeu_cau_huy_ve (ma_don, ma_yeu_cau DESC);

CREATE INDEX IF NOT EXISTS ix_khieu_nai_nguoi_dung_ngay_gui
    ON public.khieu_nai (ma_nguoi_dung, ngay_gui DESC);

-- Xóa các index trùng lặp hoàn toàn với index đã có
DROP INDEX IF EXISTS public.ix_refunds_booking_id_idx1;
DROP INDEX IF EXISTS public.ix_don_dat_ve_ma_ca_idx;
DROP INDEX IF EXISTS public.ix_ghe_theo_suat_ma_don_giu_idx;

-- migrate:down
DROP INDEX IF EXISTS public.ix_yeu_cau_huy_ve_ma_don_moi_nhat;
DROP INDEX IF EXISTS public.ix_khieu_nai_nguoi_dung_ngay_gui;
