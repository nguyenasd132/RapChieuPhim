-- migrate:up
-- =============================================================================
-- V009: Bổ sung vai trò Quản lý ca (Trưởng ca) và Lịch trực nhân viên
--   - Quản lý ca (QUAN_LY_CA) kế thừa toàn bộ quyền của Nhân viên bán vé,
--     bổ sung quyền đối chiếu kết ca toàn rạp, ký xác nhận chốt ca & ghi nhận sự cố.
--   - Quản lý rạp (QUAN_LY_RAP) là người xếp lịch trực tuần (lich_truc_nv) cho NV.
-- =============================================================================

-- 1. Thêm vai trò QUAN_LY_CA (Trưởng ca — một nhân viên làm trưởng ca)
ALTER TABLE public.vai_tro DROP CONSTRAINT IF EXISTS ck_vai_tro_ma_vai_tro;
ALTER TABLE public.vai_tro
  ADD CONSTRAINT ck_vai_tro_ma_vai_tro
  CHECK (ma_vai_tro::text = ANY (ARRAY['KHACH_HANG'::text, 'NHAN_VIEN_BAN_VE'::text, 'QUAN_LY_CA'::text, 'QUAN_LY_RAP'::text, 'ADMIN'::text]));

INSERT INTO public.vai_tro (ma_vai_tro, ten_vai_tro, quyen)
VALUES (
  'QUAN_LY_CA',
  'Quản lý ca (Trưởng ca)',
  '["phim:xem","lich_chieu:xem","ca:mo","ca:chot","ca:doi_soat_tat_ca","ca:duyet_chot","su_co:ghi_nhan","ve:ban_tai_quay","ve:tra_cuu","ve:in","ve:kiem_tra","ve:xac_thuc"]'::jsonb
)
ON CONFLICT (ma_vai_tro) DO UPDATE
  SET ten_vai_tro = EXCLUDED.ten_vai_tro,
      quyen       = EXCLUDED.quyen;

-- 2. Cho phép cả NHAN_VIEN_BAN_VE và QUAN_LY_CA mở/vận hành ca làm trong trg_ca_lam()
CREATE OR REPLACE FUNCTION public.trg_ca_lam() RETURNS trigger
    LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.nguoi_dung
            WHERE ma_nguoi_dung = NEW.ma_nhan_vien
              AND ma_vai_tro IN ('NHAN_VIEN_BAN_VE', 'QUAN_LY_CA')
              AND trang_thai = 'HOAT_DONG'
        ) THEN
            RAISE EXCEPTION 'Chỉ nhân viên bán vé hoặc quản lý ca đang hoạt động mới được mở ca'
                USING ERRCODE = '42501';
        END IF;
        IF NOT public.fn_thuoc_rap(NEW.ma_nhan_vien, NEW.ma_rap) THEN
            RAISE EXCEPTION 'Nhân viên chưa được phân công tại rạp này'
                USING ERRCODE = '42501';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

-- 3. Bổ sung thông tin Trưởng ca ký xác nhận đối chiếu kết ca trên bảng ca_lam
ALTER TABLE public.ca_lam
  ADD COLUMN IF NOT EXISTS ma_truong_ca_xac_nhan bigint REFERENCES public.nguoi_dung(ma_nguoi_dung),
  ADD COLUMN IF NOT EXISTS xac_nhan_luc timestamptz,
  ADD COLUMN IF NOT EXISTS ghi_chu_truong_ca text;

-- 4. Hàm Trưởng ca ký xác nhận đối chiếu ca đã chốt tại rạp phụ trách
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

-- 5. Bảng Lịch trực nhân viên (do Quản lý rạp xếp lịch hàng tuần)
CREATE TABLE IF NOT EXISTS public.lich_truc_nv (
    ma_lich_truc   bigserial PRIMARY KEY,
    ma_rap         smallint    NOT NULL REFERENCES public.rap_chieu_phim(ma_rap) ON DELETE CASCADE,
    ma_nhan_vien   bigint      NOT NULL REFERENCES public.nguoi_dung(ma_nguoi_dung) ON DELETE CASCADE,
    ngay_truc      date        NOT NULL,
    ten_ca         varchar(10) NOT NULL CHECK (ten_ca IN ('SANG', 'CHIEU', 'TOI')),
    vi_tri         varchar(20) NOT NULL CHECK (vi_tri IN ('QUAY_VE', 'BAP_NUOC', 'SOAT_VE', 'TRUONG_CA')),
    nguoi_xep_lich bigint      NOT NULL REFERENCES public.nguoi_dung(ma_nguoi_dung),
    ghi_chu        text,
    ngay_tao       timestamptz NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT uq_lich_truc_nv_ca UNIQUE (ma_nhan_vien, ngay_truc, ten_ca)
);

CREATE INDEX IF NOT EXISTS idx_lich_truc_nv_rap_ngay
    ON public.lich_truc_nv (ma_rap, ngay_truc, ten_ca);

-- migrate:down
DO $$ BEGIN RAISE EXCEPTION 'V009 requires restoring a pre-migration backup'; END $$;
