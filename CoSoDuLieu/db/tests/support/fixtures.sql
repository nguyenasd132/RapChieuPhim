-- Fixture giao dịch. Chỉ dùng danh mục tĩnh của seed như phim, rạp và định dạng.
CREATE OR REPLACE FUNCTION pg_temp.suat_mau(p_ten text, p_gio timestamptz, p_rap text DEFAULT 'Q1')
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
    rap_id smallint;
    phong_id int;
    phim_id int;
    dinh_dang_id smallint;
    suat_id bigint;
BEGIN
    SELECT ma_rap INTO STRICT rap_id FROM rap_chieu_phim WHERE ma_code = p_rap;
    SELECT pd.ma_phim, pd.ma_dinh_dang INTO STRICT phim_id, dinh_dang_id
    FROM phim_dinh_dang pd JOIN dinh_dang_chieu dd USING (ma_dinh_dang) JOIN phim p USING (ma_phim)
    WHERE dd.ky_hieu = '2D_PD' AND p.trang_thai = 'DANG_CHIEU'
    ORDER BY pd.ma_phim LIMIT 1;

    INSERT INTO phong_chieu(ma_rap, ten_phong, loai_phong, suc_chua, cleaning_minutes)
    VALUES (rap_id, p_ten, '2D', 6, 15) RETURNING ma_phong INTO phong_id;
    INSERT INTO ghe(ma_phong, hang_ghe, so_ghe, loai_ghe, dang_hoat_dong)
    VALUES (phong_id, 'A', 1, 'THUONG', false), (phong_id, 'B', 1, 'THUONG', true),
           (phong_id, 'B', 2, 'THUONG', true), (phong_id, 'B', 3, 'THUONG', true),
           (phong_id, 'B', 4, 'THUONG', true), (phong_id, 'C', 1, 'VIP', true);
    INSERT INTO suat_chieu(ma_phim, ma_phong, ma_dinh_dang, gio_bat_dau, gia_thuong, gia_vip, gia_sweetbox)
    VALUES (phim_id, phong_id, dinh_dang_id, p_gio, 80000, 90000, 100000)
    RETURNING ma_suat INTO suat_id;
    RETURN suat_id;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.ghe_trong(p_suat bigint, p_so int, p_loai text DEFAULT 'THUONG')
RETURNS int[] LANGUAGE plpgsql AS $$
DECLARE
    ds int[];
BEGIN
    ds := ARRAY(SELECT gs.ma_ghe FROM ghe_theo_suat gs JOIN ghe g USING (ma_ghe)
                WHERE gs.ma_suat = p_suat AND gs.trang_thai = 'TRONG' AND g.loai_ghe = p_loai
                ORDER BY gs.ma_ghe LIMIT p_so);
    ASSERT cardinality(ds) = p_so, 'Fixture thiếu ghế theo yêu cầu';
    RETURN ds;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.ca_mau(p_ten text) RETURNS ca_lam LANGUAGE plpgsql AS $$
DECLARE
    rap_id smallint := (SELECT ma_rap FROM rap_chieu_phim WHERE ma_code = 'Q1');
    nhan_vien_id bigint;
    ca ca_lam;
BEGIN
    INSERT INTO nguoi_dung(ma_vai_tro, ho_ten, email)
    VALUES ('NHAN_VIEN_BAN_VE', 'Nhân viên kiểm thử', p_ten || '@example.invalid')
    RETURNING ma_nguoi_dung INTO nhan_vien_id;
    INSERT INTO phan_cong_nv(ma_nguoi_dung, ma_rap, ngay_phan_cong)
    VALUES (nhan_vien_id, rap_id, now()::date);
    INSERT INTO ca_lam(so_bien_ban, ma_nhan_vien, ma_rap, quay, ten_ca, gio_bat_dau_ca, gio_ket_thuc_ca, mo_ca_luc, tien_dau_ca)
    VALUES (p_ten, nhan_vien_id, rap_id, p_ten, 'TOI', now() - interval '1 hour',
            now() + interval '7 hours', now(), 100000)
    RETURNING * INTO ca;
    RETURN ca;
END $$;
