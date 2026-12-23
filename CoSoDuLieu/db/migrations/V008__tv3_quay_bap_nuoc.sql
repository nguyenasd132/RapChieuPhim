-- migrate:up
UPDATE public.phim SET ten_phim='Mật Mã Đêm Mưa', updated_at=now() WHERE slug='mat-ma-dem-mua' AND ten_phim IS DISTINCT FROM 'Mật Mã Đêm Mưa';

ALTER TABLE public.chi_tiet_combo
  ADD COLUMN prepared_at timestamptz,
  ADD COLUMN prepared_by bigint REFERENCES public.nguoi_dung(ma_nguoi_dung);

CREATE TABLE public.tv3_ton_kho (
  ma_rap smallint NOT NULL REFERENCES public.rap_chieu_phim(ma_rap),
  ma_san_pham integer NOT NULL REFERENCES public.san_pham_ban_kem(ma_san_pham),
  so_luong_ton integer NOT NULL DEFAULT 0 CHECK (so_luong_ton >= 0),
  nguong_canh_bao integer NOT NULL DEFAULT 5 CHECK (nguong_canh_bao >= 0),
  updated_by bigint REFERENCES public.nguoi_dung(ma_nguoi_dung),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ma_rap, ma_san_pham)
);

CREATE TABLE public.tv3_lich_su_kho (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ma_rap smallint NOT NULL REFERENCES public.rap_chieu_phim(ma_rap),
  ma_san_pham integer NOT NULL REFERENCES public.san_pham_ban_kem(ma_san_pham),
  ma_nhan_vien bigint NOT NULL REFERENCES public.nguoi_dung(ma_nguoi_dung),
  loai varchar(20) NOT NULL CHECK (loai IN ('NHAP','XUAT_GIAO','DIEU_CHINH')),
  so_luong integer NOT NULL CHECK (so_luong <> 0),
  ma_don bigint REFERENCES public.don_dat_ve(ma_don),
  ghi_chu varchar(255),
  ngay_tao timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tv3_lich_su_kho_rap_ngay_idx ON public.tv3_lich_su_kho(ma_rap,ngay_tao DESC);
CREATE INDEX chi_tiet_combo_prepared_idx ON public.chi_tiet_combo(prepared_at) WHERE claimed_at IS NULL;

UPDATE public.vai_tro
SET quyen = quyen || '["bap_nuoc:xem","bap_nuoc:chuan_bi","bap_nuoc:giao","bap_nuoc:nhap_kho"]'::jsonb
WHERE ma_vai_tro='NHAN_VIEN_BAN_VE'
  AND NOT (quyen ? 'bap_nuoc:xem');

-- migrate:down
UPDATE public.vai_tro
SET quyen = quyen - 'bap_nuoc:xem' - 'bap_nuoc:chuan_bi' - 'bap_nuoc:giao' - 'bap_nuoc:nhap_kho'
WHERE ma_vai_tro='NHAN_VIEN_BAN_VE';
DROP INDEX IF EXISTS public.chi_tiet_combo_prepared_idx;
DROP TABLE IF EXISTS public.tv3_lich_su_kho;
DROP TABLE IF EXISTS public.tv3_ton_kho;
ALTER TABLE public.chi_tiet_combo DROP COLUMN IF EXISTS prepared_by, DROP COLUMN IF EXISTS prepared_at;
