-- migrate:up
-- =============================================================================
-- V011: Đồng bộ tồn kho quầy bắp nước Express, trạng thái "Xong món" (ready_at),
--       và chặn Trưởng ca tự ký xác nhận ca làm của chính mình.
-- =============================================================================

ALTER TABLE public.san_pham_ban_kem
  ADD COLUMN IF NOT EXISTS ton_kho int NOT NULL DEFAULT 30;

ALTER TABLE public.san_pham_ban_kem
  DROP CONSTRAINT IF EXISTS ck_san_pham_ton_kho;
ALTER TABLE public.san_pham_ban_kem
  ADD CONSTRAINT ck_san_pham_ton_kho CHECK (ton_kho >= 0);

UPDATE public.san_pham_ban_kem SET ton_kho = 42 WHERE ma_san_pham = 1 AND ton_kho = 30;
UPDATE public.san_pham_ban_kem SET ton_kho = 28 WHERE ma_san_pham = 2 AND ton_kho = 30;
UPDATE public.san_pham_ban_kem SET ton_kho = 8  WHERE ma_san_pham = 3 AND ton_kho = 30;
UPDATE public.san_pham_ban_kem SET ton_kho = 26 WHERE ma_san_pham = 4 AND ton_kho = 30;

ALTER TABLE public.chi_tiet_combo
  ADD COLUMN IF NOT EXISTS ready_at timestamptz;

CREATE OR REPLACE FUNCTION public.fn_xac_nhan_chot_ca(
    p_ma_ca bigint,
    p_ma_truong_ca bigint,
    p_ghi_chu text DEFAULT NULL
) RETURNS public.ca_lam
    LANGUAGE plpgsql
AS $$
DECLARE
    v_ca public.ca_lam%ROWTYPE;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.nguoi_dung
        WHERE ma_nguoi_dung = p_ma_truong_ca
          AND ma_vai_tro = 'QUAN_LY_CA'
          AND trang_thai = 'HOAT_DONG'
    ) THEN
        RAISE EXCEPTION 'Chỉ Quản lý ca (Trưởng ca) mới có quyền xác nhận kết ca'
            USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_ca FROM public.ca_lam WHERE ma_ca = p_ma_ca FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Không tìm thấy ca làm #%', p_ma_ca USING ERRCODE = 'P0002';
    END IF;
    IF NOT public.fn_thuoc_rap(p_ma_truong_ca, v_ca.ma_rap) THEN
        RAISE EXCEPTION 'Ca làm không thuộc rạp Quản lý ca phụ trách' USING ERRCODE = '42501';
    END IF;
    IF v_ca.ma_nhan_vien = p_ma_truong_ca THEN
        RAISE EXCEPTION 'Trưởng ca không thể tự ký xác nhận ca làm của chính mình' USING ERRCODE = '42501';
    END IF;
    IF v_ca.trang_thai <> 'DA_CHOT' THEN
        RAISE EXCEPTION 'Ca làm chưa được nhân viên chốt két tiền' USING ERRCODE = 'P0001';
    END IF;

    UPDATE public.ca_lam
       SET ma_truong_ca_xac_nhan = p_ma_truong_ca,
           xac_nhan_luc          = clock_timestamp(),
           ghi_chu_truong_ca     = COALESCE(NULLIF(TRIM(p_ghi_chu), ''), ghi_chu_truong_ca)
     WHERE ma_ca = p_ma_ca
     RETURNING * INTO v_ca;

    RETURN v_ca;
END;
$$;

-- migrate:down
DO $$ BEGIN RAISE EXCEPTION 'V011 requires restoring a pre-migration backup'; END $$;
