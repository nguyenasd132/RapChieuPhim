-- =====================================================================
--  CSDL HỆ THỐNG QUẢN LÝ RẠP CHIẾU PHIM CGV  (PostgreSQL 14+ / JSONB / kho S3 RustFS)
--  File 01: Lược đồ bảng, khóa, ràng buộc CHECK/UNIQUE/EXCLUDE
--
--  Đối chiếu báo cáo (bản sửa v3): 18 bảng ở Bảng 3.2 giữ nguyên tên và ý nghĩa,
--  đổi sang snake_case để dùng trong PostgreSQL (maPhim -> ma_phim, SuatChieu -> suat_chieu).
--  Bổ sung theo kế hoạch backend: ca_lam (kết ca), khieu_nai, phim_dinh_dang,
--  tep_tin (đối tượng lưu trên kho S3), khieu_nai_tep, cau_hinh_he_thong.
--
--  Trạng thái lưu dạng mã chữ in hoa không dấu để API trả JSON gọn
--  (ví dụ 'DANG_GIU'); nhãn tiếng Việt hiển thị do giao diện ánh xạ.
--  Giờ lưu kiểu timestamptz; server đặt timezone = 'Asia/Ho_Chi_Minh'.
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS btree_gist;   -- cho ràng buộc EXCLUDE chặn trùng lịch phòng
CREATE EXTENSION IF NOT EXISTS pgcrypto;     -- gen_random_uuid() cho mã QR, crypt() cho mật khẩu mẫu

SET timezone = 'Asia/Ho_Chi_Minh';

-- ---------------------------------------------------------------------
-- 0. Cấu hình hệ thống (JSONB): giữ ghế 5 phút, chính sách hoàn vé, tích điểm...
-- ---------------------------------------------------------------------
CREATE TABLE cau_hinh_he_thong (
    khoa        varchar(50) PRIMARY KEY,
    gia_tri     jsonb       NOT NULL,
    mo_ta       text,
    cap_nhat_luc timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- 1. Tệp tin lưu trên kho lưu trữ đối tượng chuẩn S3 (RustFS) (poster phim, ảnh combo, ảnh đại diện, ảnh khiếu nại, ảnh QR)
--    CSDL chỉ lưu bucket + object_key; file nằm trên kho S3.
-- ---------------------------------------------------------------------
CREATE TABLE tep_tin (
    ma_tep        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    bucket        varchar(63)  NOT NULL DEFAULT 'cgv-media',
    object_key    varchar(512) NOT NULL,
    ten_goc       varchar(255),
    content_type  varchar(100) NOT NULL,
    kich_thuoc    bigint       CHECK (kich_thuoc IS NULL OR kich_thuoc >= 0),
    etag          varchar(100),
    loai_tep      varchar(20)  NOT NULL
                  CHECK (loai_tep IN ('POSTER','BANNER','ANH_COMBO','ANH_DAI_DIEN','KHIEU_NAI','VE_QR','KHAC')),
    cong_khai     boolean      NOT NULL DEFAULT false,   -- true: đọc trực tiếp qua URL công khai; false: cấp presigned URL
    ma_nguoi_tai  bigint,                                -- FK thêm sau khi có bảng nguoi_dung
    ngay_tao      timestamptz  NOT NULL DEFAULT now(),
    UNIQUE (bucket, object_key)
);

-- ---------------------------------------------------------------------
-- 2. Tài khoản & phân quyền: VaiTro, NguoiDung, PhanCongNV, LichSuDiem
-- ---------------------------------------------------------------------
CREATE TABLE vai_tro (
    ma_vai_tro  varchar(20) PRIMARY KEY
                CHECK (ma_vai_tro IN ('KHACH_HANG','NHAN_VIEN_BAN_VE','QUAN_LY_RAP')),
    ten_vai_tro varchar(50) NOT NULL,
    quyen       jsonb       NOT NULL DEFAULT '[]'::jsonb      -- danh sách mã quyền API, vd ["ve:dat","ve:xem_cua_toi"]
                CHECK (jsonb_typeof(quyen) = 'array')
);

CREATE TABLE rap_chieu_phim (
    ma_rap      smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ma_code     varchar(10)  NOT NULL UNIQUE,                 -- 'Q1', 'Q7', 'TD'
    ten_rap     varchar(100) NOT NULL,
    dia_chi     varchar(255) NOT NULL,
    thanh_pho   varchar(50)  NOT NULL,
    hotline     varchar(20),
    dang_hoat_dong boolean   NOT NULL DEFAULT true
);

CREATE TABLE nguoi_dung (
    ma_nguoi_dung   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ma_vai_tro      varchar(20)  NOT NULL REFERENCES vai_tro(ma_vai_tro),
    ma_rap_yeu_thich smallint    REFERENCES rap_chieu_phim(ma_rap),
    ho_ten          varchar(100) NOT NULL,
    email           varchar(150) UNIQUE,
    so_dien_thoai   varchar(15)  UNIQUE,
    mat_khau_hash   varchar(255) NOT NULL,                     -- bcrypt; KHÔNG lưu mật khẩu gốc
    ngay_sinh       date,
    ma_tep_anh_dai_dien bigint   REFERENCES tep_tin(ma_tep),
    -- Thành viên (chỉ có ý nghĩa với KHACH_HANG)
    ma_the_tv       varchar(20)  UNIQUE,
    hang_thanh_vien varchar(10)  CHECK (hang_thanh_vien IN ('MEMBER','VIP','VVIP')),
    diem_tich_luy   integer      NOT NULL DEFAULT 0 CHECK (diem_tich_luy >= 0),
    trang_thai      varchar(10)  NOT NULL DEFAULT 'HOAT_DONG' CHECK (trang_thai IN ('HOAT_DONG','BI_KHOA')),
    lan_dang_nhap_cuoi timestamptz,
    ngay_tao        timestamptz  NOT NULL DEFAULT now(),
    CHECK (email IS NOT NULL OR so_dien_thoai IS NOT NULL),
    CHECK (ma_vai_tro <> 'KHACH_HANG' OR (ma_the_tv IS NOT NULL AND hang_thanh_vien IS NOT NULL))
);
ALTER TABLE tep_tin ADD CONSTRAINT fk_tep_nguoi_tai
    FOREIGN KEY (ma_nguoi_tai) REFERENCES nguoi_dung(ma_nguoi_dung);

-- Nhân viên / quản lý chỉ thao tác trên rạp được phân công (R6, RBTV7)
CREATE TABLE phan_cong_nv (
    ma_nguoi_dung  bigint   NOT NULL REFERENCES nguoi_dung(ma_nguoi_dung) ON DELETE CASCADE,
    ma_rap         smallint NOT NULL REFERENCES rap_chieu_phim(ma_rap),
    ngay_phan_cong date     NOT NULL DEFAULT current_date,
    PRIMARY KEY (ma_nguoi_dung, ma_rap)
);

-- ---------------------------------------------------------------------
-- 3. Phim & hạ tầng rạp: Phim, DinhDangChieu, PhongChieu, Ghe
-- ---------------------------------------------------------------------
CREATE TABLE dinh_dang_chieu (
    ma_dinh_dang smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ky_hieu      varchar(20) NOT NULL UNIQUE,                  -- 'IMAX2D', '2D_PD', '2D_LT'
    ten_dinh_dang varchar(50) NOT NULL
);

CREATE TABLE phim (
    ma_phim         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ten_phim        varchar(200) NOT NULL,
    slug            varchar(200) NOT NULL UNIQUE,
    the_loai        text[]       NOT NULL DEFAULT '{}',
    thoi_luong      smallint     NOT NULL CHECK (thoi_luong BETWEEN 30 AND 300),   -- phút
    phan_loai_tuoi  varchar(3)   NOT NULL CHECK (phan_loai_tuoi IN ('P','K','T13','T16','T18')),
    mo_ta           text,
    dao_dien        varchar(150),
    dien_vien       jsonb        NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(dien_vien) = 'array'),
    ngon_ngu        varchar(50),
    ma_tep_poster   bigint       REFERENCES tep_tin(ma_tep),
    ma_tep_banner   bigint       REFERENCES tep_tin(ma_tep),
    trailer_url     varchar(500),
    diem_danh_gia   numeric(3,1) CHECK (diem_danh_gia BETWEEN 0 AND 10),
    ngay_khoi_chieu date         NOT NULL,
    trang_thai      varchar(12)  NOT NULL DEFAULT 'SAP_CHIEU'
                    CHECK (trang_thai IN ('SAP_CHIEU','DANG_CHIEU','NGUNG_CHIEU')),
    ngay_tao        timestamptz  NOT NULL DEFAULT now()
);

-- Phim được chiếu ở những định dạng nào (trang admin/phim.html)
CREATE TABLE phim_dinh_dang (
    ma_phim      integer  NOT NULL REFERENCES phim(ma_phim) ON DELETE CASCADE,
    ma_dinh_dang smallint NOT NULL REFERENCES dinh_dang_chieu(ma_dinh_dang),
    PRIMARY KEY (ma_phim, ma_dinh_dang)
);

CREATE TABLE phong_chieu (
    ma_phong     integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ma_rap       smallint    NOT NULL REFERENCES rap_chieu_phim(ma_rap),
    ten_phong    varchar(30) NOT NULL,                        -- 'Phòng 01'
    loai_phong   varchar(20) NOT NULL CHECK (loai_phong IN ('IMAX','2D','3D','4DX','GOLD_CLASS')),
    suc_chua     smallint    NOT NULL CHECK (suc_chua > 0),
    so_do        jsonb       NOT NULL DEFAULT '{}'::jsonb,    -- bố cục vẽ sơ đồ: {"so_hang":11,"so_cot":12,"loi_di":[6]}
    dang_hoat_dong boolean   NOT NULL DEFAULT true,
    UNIQUE (ma_rap, ten_phong)
);

CREATE TABLE ghe (
    ma_ghe         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ma_phong       integer    NOT NULL REFERENCES phong_chieu(ma_phong) ON DELETE CASCADE,
    hang_ghe       varchar(2) NOT NULL,                       -- 'A'..'K'
    so_ghe         smallint   NOT NULL CHECK (so_ghe > 0),
    loai_ghe       varchar(10) NOT NULL CHECK (loai_ghe IN ('THUONG','VIP','SWEETBOX')),
    dang_hoat_dong boolean    NOT NULL DEFAULT true,          -- false = đang bảo trì (RBTV3)
    ten_ghe        varchar(5) GENERATED ALWAYS AS (hang_ghe || lpad(so_ghe::text, 2, '0')) STORED,  -- 'D05'
    UNIQUE (ma_phong, hang_ghe, so_ghe)
);

-- ---------------------------------------------------------------------
-- 4. Lịch chiếu & giữ ghế: SuatChieu, GheTheoSuat
-- ---------------------------------------------------------------------
CREATE TABLE suat_chieu (
    ma_suat       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ma_phim       integer     NOT NULL REFERENCES phim(ma_phim),
    ma_phong      integer     NOT NULL REFERENCES phong_chieu(ma_phong),
    ma_dinh_dang  smallint    NOT NULL REFERENCES dinh_dang_chieu(ma_dinh_dang),
    gio_bat_dau   timestamptz NOT NULL,
    gio_ket_thuc  timestamptz NOT NULL,          -- = gio_bat_dau + thời lượng phim (trigger tự tính)
    gio_don_xong  timestamptz NOT NULL,          -- = gio_ket_thuc + 15 phút dọn phòng (trigger tự tính)
    gia_thuong    integer     NOT NULL CHECK (gia_thuong  > 0),
    gia_vip       integer     NOT NULL CHECK (gia_vip     > 0),
    gia_sweetbox  integer     NOT NULL CHECK (gia_sweetbox > 0),   -- giá 1 ghế trong cặp Sweetbox
    trang_thai    varchar(10) NOT NULL DEFAULT 'MO_BAN'
                  CHECK (trang_thai IN ('NHAP','MO_BAN','DA_HUY')),
    ma_nguoi_tao  bigint      REFERENCES nguoi_dung(ma_nguoi_dung),
    ngay_tao      timestamptz NOT NULL DEFAULT now(),
    CHECK (gio_ket_thuc > gio_bat_dau AND gio_don_xong >= gio_ket_thuc),
    -- RBTV2: hai suất chưa hủy cùng phòng không được giao nhau (đã tính 15 phút dọn phòng)
    CONSTRAINT ex_suat_chieu_trung_phong
        EXCLUDE USING gist (ma_phong WITH =, tstzrange(gio_bat_dau, gio_don_xong, '[)') WITH &&)
        WHERE (trang_thai <> 'DA_HUY')
);
CREATE INDEX ix_suat_chieu_ngay ON suat_chieu (gio_bat_dau);
CREATE INDEX ix_suat_chieu_phim ON suat_chieu (ma_phim, gio_bat_dau);

-- Đơn đặt vé cần trước vì ghe_theo_suat tham chiếu ma_don_giu
CREATE TABLE khuyen_mai (
    ma_km            integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ma_code          varchar(30)  NOT NULL UNIQUE,
    ten_chuong_trinh varchar(150) NOT NULL,
    loai_giam        varchar(10)  NOT NULL CHECK (loai_giam IN ('PHAN_TRAM','SO_TIEN','DONG_GIA')),
    gia_tri_giam     integer      NOT NULL CHECK (gia_tri_giam > 0),   -- % hoặc số tiền/đơn hoặc giá đồng giá/vé
    giam_toi_da      integer      CHECK (giam_toi_da IS NULL OR giam_toi_da > 0),  -- trần giảm (cho PHAN_TRAM)
    ap_dung_tren     varchar(10)  NOT NULL DEFAULT 'DON' CHECK (ap_dung_tren IN ('DON','VE')),  -- giảm theo đơn hay theo từng vé
    so_ve_toi_thieu  smallint     NOT NULL DEFAULT 1 CHECK (so_ve_toi_thieu >= 1),
    yeu_cau_combo    boolean      NOT NULL DEFAULT false,
    loai_ghe_ap_dung varchar(10)  CHECK (loai_ghe_ap_dung IN ('THUONG','VIP','SWEETBOX')),  -- NULL = mọi loại
    ma_dinh_dang_ap_dung smallint REFERENCES dinh_dang_chieu(ma_dinh_dang),               -- NULL = mọi định dạng
    ma_rap_ap_dung   smallint     REFERENCES rap_chieu_phim(ma_rap),                       -- NULL = mọi rạp
    dieu_kien_them   jsonb        NOT NULL DEFAULT '{}'::jsonb,   -- vd {"thu_trong_tuan":[3]} cho THU3VUIVE
    gioi_han_luot    integer      NOT NULL CHECK (gioi_han_luot > 0),
    so_luot_da_dung  integer      NOT NULL DEFAULT 0,
    ngay_bat_dau     timestamptz  NOT NULL DEFAULT now(),
    han_su_dung      timestamptz  NOT NULL,
    trang_thai       varchar(10)  NOT NULL DEFAULT 'DANG_CHAY' CHECK (trang_thai IN ('DANG_CHAY','TAM_DUNG','KET_THUC')),
    CHECK (so_luot_da_dung BETWEEN 0 AND gioi_han_luot),
    CHECK (han_su_dung > ngay_bat_dau),
    CHECK (loai_giam <> 'PHAN_TRAM' OR gia_tri_giam <= 100)
);

CREATE TABLE san_pham_ban_kem (
    ma_san_pham  integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ten_san_pham varchar(100) NOT NULL,
    mo_ta        varchar(255),
    don_gia      integer      NOT NULL CHECK (don_gia > 0),
    gia_goc      integer      CHECK (gia_goc IS NULL OR gia_goc >= don_gia),   -- hiển thị "Tiết kiệm ..."
    la_combo     boolean      NOT NULL DEFAULT false,
    thanh_phan   jsonb        NOT NULL DEFAULT '[]'::jsonb,                    -- [{"ten":"Bắp lớn","so_luong":1}]
    ma_tep_anh   bigint       REFERENCES tep_tin(ma_tep),
    nhan         varchar(30),                                                  -- 'Bán chạy'
    dang_ban     boolean      NOT NULL DEFAULT true
);

-- Ca làm của nhân viên bán vé (kết ca, đối soát) — bổ sung theo kế hoạch backend
CREATE TABLE ca_lam (
    ma_ca            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    so_bien_ban      varchar(30)  NOT NULL UNIQUE,             -- 'KC-1912-Q02-CHIEU'
    ma_nhan_vien     bigint       NOT NULL REFERENCES nguoi_dung(ma_nguoi_dung),
    ma_rap           smallint     NOT NULL REFERENCES rap_chieu_phim(ma_rap),
    quay             varchar(20)  NOT NULL,                    -- 'Quầy 02'
    ten_ca           varchar(10)  NOT NULL CHECK (ten_ca IN ('SANG','CHIEU','TOI')),
    gio_bat_dau_ca   timestamptz  NOT NULL,                    -- theo lịch, vd 14:00
    gio_ket_thuc_ca  timestamptz  NOT NULL,                    -- theo lịch, vd 22:00
    mo_ca_luc        timestamptz  NOT NULL DEFAULT now(),
    tien_dau_ca      integer      NOT NULL DEFAULT 0 CHECK (tien_dau_ca >= 0),   -- tiền lẻ trong két đầu ca
    trang_thai       varchar(10)  NOT NULL DEFAULT 'DANG_MO' CHECK (trang_thai IN ('DANG_MO','DA_CHOT')),
    -- Số liệu hệ thống chốt lúc kết ca (fn_chot_ca tự tính)
    so_ve_he_thong      integer,
    so_combo_he_thong   integer,
    tong_thu_he_thong   integer,
    tien_mat_he_thong   integer,                    -- gồm tiền đầu ca
    khong_tien_mat_he_thong integer,                -- QR ngân hàng + quẹt thẻ
    tong_hop_phuong_thuc jsonb,                     -- {"TIEN_MAT":{"so_don":..,"so_tien":..},"THE_POS":{...}}
    -- Nhân viên nhập khi kiểm két
    bang_ke_tien_mat    jsonb,                      -- {"500000":8,"200000":7,...}
    tien_mat_kiem_dem   integer CHECK (tien_mat_kiem_dem IS NULL OR tien_mat_kiem_dem >= 0),
    chenh_lech          integer,                    -- kiểm đếm - hệ thống
    ghi_chu_chenh_lech  text,
    chot_ca_luc         timestamptz,
    CHECK (gio_ket_thuc_ca > gio_bat_dau_ca),
    CHECK (trang_thai = 'DANG_MO' OR (chot_ca_luc IS NOT NULL AND tien_mat_kiem_dem IS NOT NULL AND chenh_lech IS NOT NULL)),
    CHECK (chenh_lech IS NULL OR chenh_lech = 0 OR coalesce(trim(ghi_chu_chenh_lech),'') <> '')  -- lệch thì bắt buộc ghi chú
);
-- Mỗi nhân viên chỉ có 1 ca đang mở; mỗi quầy của một rạp chỉ có 1 ca đang mở
CREATE UNIQUE INDEX ux_ca_mo_theo_nv   ON ca_lam (ma_nhan_vien)        WHERE trang_thai = 'DANG_MO';
CREATE UNIQUE INDEX ux_ca_mo_theo_quay ON ca_lam (ma_rap, quay)        WHERE trang_thai = 'DANG_MO';

-- ---------------------------------------------------------------------
-- 5. Đặt vé & thanh toán: DonDatVe, ChiTietCombo, GiaoDichThanhToan, VeDienTu, YeuCauHuyVe
-- ---------------------------------------------------------------------
CREATE SEQUENCE seq_so_don START 8800;

CREATE TABLE don_dat_ve (
    ma_don         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    so_don         varchar(20) NOT NULL UNIQUE,                -- 'DH-2612-8841' (online) / 'POS-2612-8842' (quầy)
    ma_dat_cho     varchar(20) NOT NULL UNIQUE,                -- 'XT-2612-8841' mã khách đọc khi tra cứu
    kenh_ban       varchar(10) NOT NULL CHECK (kenh_ban IN ('ONLINE','TAI_QUAY')),
    nen_tang       varchar(10) CHECK (nen_tang IN ('WEB','MOBILE','POS')),
    ma_nguoi_dung  bigint      REFERENCES nguoi_dung(ma_nguoi_dung),   -- NULL: khách lẻ tại quầy
    ma_suat        bigint      NOT NULL REFERENCES suat_chieu(ma_suat),
    ma_km          integer     REFERENCES khuyen_mai(ma_km),
    ma_ca          bigint      REFERENCES ca_lam(ma_ca),               -- bắt buộc khi bán tại quầy
    ma_nhan_vien   bigint      REFERENCES nguoi_dung(ma_nguoi_dung),   -- người bán tại quầy
    doi_tuong_khach varchar(12) NOT NULL DEFAULT 'THANH_VIEN'
                   CHECK (doi_tuong_khach IN ('KHACH_LE','HSSV','THANH_VIEN')),
    so_dien_thoai_lien_he varchar(15),
    email_nhan_ve  varchar(150),
    tien_ve        integer     NOT NULL DEFAULT 0 CHECK (tien_ve    >= 0),
    tien_combo     integer     NOT NULL DEFAULT 0 CHECK (tien_combo >= 0),
    so_tien_giam   integer     NOT NULL DEFAULT 0 CHECK (so_tien_giam >= 0),
    tong_tien      integer     NOT NULL DEFAULT 0,
    han_thanh_toan timestamptz NOT NULL,                       -- = ngay_dat + 5 phút (giữ ghế)
    trang_thai     varchar(15) NOT NULL DEFAULT 'CHO_THANH_TOAN'
                   CHECK (trang_thai IN ('CHO_THANH_TOAN','DA_THANH_TOAN','HET_HAN','DA_HUY','DA_HOAN_TIEN')),
    diem_cong      integer     NOT NULL DEFAULT 0,
    ngay_dat       timestamptz NOT NULL DEFAULT now(),
    ngay_thanh_toan timestamptz,
    -- RBTV4: tổng tiền = tiền vé + combo - giảm >= 0
    CHECK (tong_tien = tien_ve + tien_combo - so_tien_giam AND tong_tien >= 0),
    CHECK (kenh_ban = 'ONLINE'   OR (ma_ca IS NOT NULL AND ma_nhan_vien IS NOT NULL)),
    CHECK (kenh_ban = 'TAI_QUAY' OR ma_nguoi_dung IS NOT NULL),
    CHECK (trang_thai NOT IN ('DA_THANH_TOAN','DA_HOAN_TIEN') OR ngay_thanh_toan IS NOT NULL)
);
CREATE INDEX ix_don_nguoi_dung ON don_dat_ve (ma_nguoi_dung, ngay_dat DESC);
CREATE INDEX ix_don_suat       ON don_dat_ve (ma_suat);
CREATE INDEX ix_don_ca         ON don_dat_ve (ma_ca) WHERE ma_ca IS NOT NULL;
CREATE INDEX ix_don_cho_tt     ON don_dat_ve (han_thanh_toan) WHERE trang_thai = 'CHO_THANH_TOAN';

CREATE TABLE ghe_theo_suat (
    ma_ghe_suat  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ma_suat      bigint      NOT NULL REFERENCES suat_chieu(ma_suat) ON DELETE CASCADE,
    ma_ghe       integer     NOT NULL REFERENCES ghe(ma_ghe),
    trang_thai   varchar(10) NOT NULL DEFAULT 'TRONG'
                 CHECK (trang_thai IN ('TRONG','DANG_GIU','DA_BAN','BAO_TRI')),
    ma_don_giu   bigint      REFERENCES don_dat_ve(ma_don),
    han_giu_ghe  timestamptz,
    gia_ban      integer     NOT NULL CHECK (gia_ban > 0),
    -- RBTV1: mỗi ghế chỉ xuất hiện 1 lần trong 1 suất
    UNIQUE (ma_suat, ma_ghe),
    CHECK ((trang_thai = 'DANG_GIU' AND ma_don_giu IS NOT NULL AND han_giu_ghe IS NOT NULL)
        OR (trang_thai = 'DA_BAN'   AND ma_don_giu IS NOT NULL)
        OR (trang_thai IN ('TRONG','BAO_TRI') AND ma_don_giu IS NULL AND han_giu_ghe IS NULL))
);
CREATE INDEX ix_ghe_suat_don ON ghe_theo_suat (ma_don_giu) WHERE ma_don_giu IS NOT NULL;
CREATE INDEX ix_ghe_suat_het_han ON ghe_theo_suat (han_giu_ghe) WHERE trang_thai = 'DANG_GIU';

CREATE TABLE chi_tiet_combo (
    ma_don       bigint  NOT NULL REFERENCES don_dat_ve(ma_don) ON DELETE CASCADE,
    ma_san_pham  integer NOT NULL REFERENCES san_pham_ban_kem(ma_san_pham),
    so_luong     smallint NOT NULL CHECK (so_luong > 0),
    don_gia_ban  integer  NOT NULL CHECK (don_gia_ban >= 0),   -- giá tại thời điểm mua
    PRIMARY KEY (ma_don, ma_san_pham)
);

CREATE TABLE giao_dich_thanh_toan (
    ma_giao_dich   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ma_don         bigint      NOT NULL REFERENCES don_dat_ve(ma_don),
    loai_giao_dich varchar(10) NOT NULL DEFAULT 'THANH_TOAN' CHECK (loai_giao_dich IN ('THANH_TOAN','HOAN_TIEN')),
    ma_tham_chieu  varchar(50) NOT NULL UNIQUE,                -- 'GD-56093317' do cổng trả về; chống ghi nhận trùng
    phuong_thuc    varchar(15) NOT NULL
                   CHECK (phuong_thuc IN ('MOMO','ZALOPAY','THE_ATM_VISA','TIEN_MAT','QR_NGAN_HANG','THE_POS','VI_XITRUM')),
    so_tien        integer     NOT NULL CHECK (so_tien >= 0),
    trang_thai     varchar(15) NOT NULL DEFAULT 'CHO_XU_LY'
                   CHECK (trang_thai IN ('CHO_XU_LY','THANH_CONG','THAT_BAI','HET_HAN','CHO_DOI_SOAT')),
    ma_loi         varchar(20),                                -- mã lỗi cổng, vd '51'
    ly_do_loi      varchar(255),
    tien_khach_dua integer CHECK (tien_khach_dua IS NULL OR tien_khach_dua >= 0),   -- chỉ tiền mặt tại quầy
    tien_thua      integer CHECK (tien_thua IS NULL OR tien_thua >= 0),
    du_lieu_cong   jsonb       NOT NULL DEFAULT '{}'::jsonb,   -- payload gốc của cổng thanh toán giả lập
    ngay_tao       timestamptz NOT NULL DEFAULT now(),
    thoi_gian_xac_nhan timestamptz,
    CHECK (trang_thai <> 'THANH_CONG' OR thoi_gian_xac_nhan IS NOT NULL)
);
-- RBTV5: mỗi đơn chỉ có 1 giao dịch thanh toán thành công và 1 giao dịch hoàn tiền thành công
CREATE UNIQUE INDEX ux_gd_thanh_cong_moi_don ON giao_dich_thanh_toan (ma_don, loai_giao_dich)
    WHERE trang_thai = 'THANH_CONG';
CREATE INDEX ix_gd_don ON giao_dich_thanh_toan (ma_don);

CREATE TABLE ve_dien_tu (
    ma_ve        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    so_ve        varchar(25) NOT NULL UNIQUE,                  -- 'XT-2612-8841-01'
    ma_don       bigint      NOT NULL REFERENCES don_dat_ve(ma_don),
    ma_suat      bigint      NOT NULL REFERENCES suat_chieu(ma_suat),
    ma_ghe       integer     NOT NULL REFERENCES ghe(ma_ghe),
    loai_ghe     varchar(10) NOT NULL,
    gia_ve       integer     NOT NULL CHECK (gia_ve >= 0),     -- đơn giá tại thời điểm mua
    ma_qr        uuid        NOT NULL UNIQUE DEFAULT gen_random_uuid(),  -- nội dung mã QR, duy nhất, khó đoán
    ma_tep_qr    bigint      REFERENCES tep_tin(ma_tep),       -- ảnh QR lưu trên kho S3 (tùy chọn)
    trang_thai   varchar(15) NOT NULL DEFAULT 'CHUA_SU_DUNG'
                 CHECK (trang_thai IN ('CHUA_SU_DUNG','DA_SOAT','DA_HUY')),
    so_lan_in    smallint    NOT NULL DEFAULT 0,
    thoi_gian_soat timestamptz,
    ma_nguoi_soat  bigint    REFERENCES nguoi_dung(ma_nguoi_dung),
    ngay_phat_hanh timestamptz NOT NULL DEFAULT now(),
    CHECK ((trang_thai = 'DA_SOAT') = (thoi_gian_soat IS NOT NULL))
);
-- RBTV1: mỗi (suất, ghế) chỉ gắn tối đa 1 vé còn hiệu lực
CREATE UNIQUE INDEX ux_ve_hieu_luc_ghe_suat ON ve_dien_tu (ma_suat, ma_ghe)
    WHERE trang_thai IN ('CHUA_SU_DUNG','DA_SOAT');
CREATE INDEX ix_ve_don ON ve_dien_tu (ma_don);

CREATE TABLE yeu_cau_huy_ve (
    ma_yeu_cau     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    so_yeu_cau     varchar(20) NOT NULL UNIQUE,                -- 'RF-2612-9012'
    ma_don         bigint      NOT NULL REFERENCES don_dat_ve(ma_don),
    loai_yeu_cau   varchar(10) NOT NULL CHECK (loai_yeu_cau IN ('HUY_VE','DOI_SUAT')),
    ma_suat_moi    bigint      REFERENCES suat_chieu(ma_suat), -- khi DOI_SUAT
    ly_do          varchar(255) NOT NULL,
    tien_hoan      integer     NOT NULL DEFAULT 0 CHECK (tien_hoan >= 0),
    trang_thai     varchar(12) NOT NULL DEFAULT 'CHO_DUYET'
                   CHECK (trang_thai IN ('CHO_DUYET','DA_DUYET','TU_CHOI','DA_HOAN_TIEN')),
    ma_giao_dich_hoan bigint   REFERENCES giao_dich_thanh_toan(ma_giao_dich),
    ma_nguoi_duyet bigint      REFERENCES nguoi_dung(ma_nguoi_dung),
    ghi_chu_duyet  text,
    ngay_gui       timestamptz NOT NULL DEFAULT now(),
    ngay_duyet     timestamptz,
    CHECK (loai_yeu_cau <> 'DOI_SUAT' OR ma_suat_moi IS NOT NULL),
    CHECK (trang_thai = 'CHO_DUYET' OR (ma_nguoi_duyet IS NOT NULL AND ngay_duyet IS NOT NULL)),
    CHECK (trang_thai <> 'DA_HOAN_TIEN' OR ma_giao_dich_hoan IS NOT NULL)
);
-- Mỗi đơn chỉ có 1 yêu cầu đang chờ duyệt
CREATE UNIQUE INDEX ux_yc_cho_duyet ON yeu_cau_huy_ve (ma_don) WHERE trang_thai = 'CHO_DUYET';

-- RBTV7 (phần tích điểm): LichSuDiem
CREATE TABLE lich_su_diem (
    ma_lich_su      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ma_nguoi_dung   bigint      NOT NULL REFERENCES nguoi_dung(ma_nguoi_dung),
    ma_don          bigint      REFERENCES don_dat_ve(ma_don),
    so_diem_thay_doi integer    NOT NULL CHECK (so_diem_thay_doi <> 0),
    ly_do           varchar(30) NOT NULL CHECK (ly_do IN ('CHAO_MUNG','MUA_VE','HOAN_VE','DOI_QUA','DIEU_CHINH')),
    ngay_tao        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_lsd_nguoi_dung ON lich_su_diem (ma_nguoi_dung, ngay_tao DESC);

-- ---------------------------------------------------------------------
-- 6. Khiếu nại (bổ sung theo kế hoạch: khách gửi, quản lý duyệt)
-- ---------------------------------------------------------------------
CREATE SEQUENCE seq_so_khieu_nai START 40900;

CREATE TABLE khieu_nai (
    ma_khieu_nai   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    so_khieu_nai   varchar(20) NOT NULL UNIQUE
                   DEFAULT 'CS-' || nextval('seq_so_khieu_nai'),     -- '#CS-40918'
    ma_nguoi_dung  bigint      NOT NULL REFERENCES nguoi_dung(ma_nguoi_dung),
    ma_don         bigint      REFERENCES don_dat_ve(ma_don),  -- NULL: sự cố không gắn mã vé
    ma_rap         smallint    NOT NULL REFERENCES rap_chieu_phim(ma_rap),
    loai_khieu_nai varchar(15) NOT NULL
                   CHECK (loai_khieu_nai IN ('THANH_TOAN','PHONG_CHIEU','BAP_NUOC','HOAN_DOI_VE','KHAC')),
    tieu_de        varchar(150) NOT NULL,
    noi_dung       text        NOT NULL,
    so_dien_thoai_lien_he varchar(15) NOT NULL,
    muc_uu_tien    varchar(6)  NOT NULL DEFAULT 'THUONG' CHECK (muc_uu_tien IN ('THAP','THUONG','CAO')),
    trang_thai     varchar(15) NOT NULL DEFAULT 'CHO_XU_LY'
                   CHECK (trang_thai IN ('CHO_XU_LY','DANG_XU_LY','DA_GIAI_QUYET','TU_CHOI')),
    ghi_chu_noi_bo text,
    phan_hoi_khach text,
    ma_nguoi_xu_ly bigint      REFERENCES nguoi_dung(ma_nguoi_dung),
    ngay_gui       timestamptz NOT NULL DEFAULT now(),
    ngay_cap_nhat  timestamptz NOT NULL DEFAULT now(),
    ngay_xu_ly     timestamptz,
    CHECK (trang_thai NOT IN ('DA_GIAI_QUYET','TU_CHOI') OR (ma_nguoi_xu_ly IS NOT NULL AND ngay_xu_ly IS NOT NULL))
);
CREATE INDEX ix_kn_rap_trang_thai ON khieu_nai (ma_rap, trang_thai, ngay_gui DESC);

CREATE TABLE khieu_nai_tep (
    ma_khieu_nai bigint NOT NULL REFERENCES khieu_nai(ma_khieu_nai) ON DELETE CASCADE,
    ma_tep       bigint NOT NULL REFERENCES tep_tin(ma_tep),
    PRIMARY KEY (ma_khieu_nai, ma_tep)
);
