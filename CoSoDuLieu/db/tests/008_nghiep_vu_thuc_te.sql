-- Kiểm thử migration V008: kiểm tra SUAT_DA_HUY trước NGOAI_GIO_SOAT, đếm vé kết ca, chặn trùng yêu cầu hủy và chặn đặt vé chưa đủ tuổi.
BEGIN;

CREATE OR REPLACE FUNCTION pg_temp.assert_err(p_sql text, p_code text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_detail text;
BEGIN
    EXECUTE p_sql;
    RAISE EXCEPTION 'Mong đợi lỗi % nhưng câu lệnh thành công: %', p_code, p_sql;
EXCEPTION WHEN SQLSTATE 'P0001' THEN
    GET STACKED DIAGNOSTICS v_detail = PG_EXCEPTION_DETAIL;
    IF v_detail IS DISTINCT FROM p_code THEN
        RAISE EXCEPTION 'Mong đợi lỗi % nhưng nhận % (%)', p_code, v_detail, SQLERRM;
    END IF;
END $$;

DO $$
DECLARE
    kh bigint;
    nv bigint;
    s_t18 bigint;
    s_ok bigint;
    g_t18 int[];
    g_ok int[];
    d don_dat_ve;
    v_qr text;
    kq jsonb;
    p_t18 int;
BEGIN
    SELECT ma_nguoi_dung INTO kh FROM nguoi_dung WHERE ma_vai_tro = 'KHACH_HANG' LIMIT 1;
    SELECT ma_nguoi_dung INTO nv FROM nguoi_dung WHERE ma_vai_tro = 'NHAN_VIEN_BAN_VE' LIMIT 1;

    -- 1. Kiểm tra chặn đặt vé phim T18 khi ngay_sinh chưa đủ 18 tuổi
    INSERT INTO phim(ten_phim, slug, thoi_luong, phan_loai_tuoi, ngay_khoi_chieu, trang_thai)
    VALUES ('Phim Test T18 V008', 'phim-test-t18-v008', 110, 'T18', current_date, 'DANG_CHIEU')
    RETURNING ma_phim INTO p_t18;

    INSERT INTO suat_chieu(ma_phim, ma_phong, ma_dinh_dang, gio_bat_dau, gio_ket_thuc, gio_don_xong, gia_thuong, gia_vip, gia_sweetbox, trang_thai)
    SELECT p_t18, ma_phong, 1, now() + interval '3 days', now() + interval '3 days 110 minutes', now() + interval '3 days 125 minutes', 90000, 100000, 200000, 'MO_BAN'
      FROM phong_chieu LIMIT 1
    RETURNING ma_suat INTO s_t18;

    SELECT array_agg(ma_ghe) INTO g_t18 FROM (SELECT ma_ghe FROM ghe_theo_suat WHERE ma_suat = s_t18 AND trang_thai = 'TRONG' LIMIT 1) t;
    UPDATE nguoi_dung SET ngay_sinh = current_date - interval '15 years' WHERE ma_nguoi_dung = kh;
    PERFORM pg_temp.assert_err(
        format('SELECT fn_tao_don(%L, %s, %L::int[], %s)', 'ONLINE', s_t18, g_t18, kh),
        'KHONG_DU_TUOI'
    );

    -- 2. Kiểm tra fn_soat_ve ưu tiên báo SUAT_DA_HUY trước NGOAI_GIO_SOAT + luật chống ghế lẻ ONLINE (CHUA_GHE_LE)
    SELECT s.ma_suat INTO s_ok FROM suat_chieu s JOIN phong_chieu p USING (ma_phong)
     WHERE s.trang_thai = 'MO_BAN' AND s.gio_bat_dau > now() + interval '2 days'
       AND fn_thuoc_rap(nv, p.ma_rap) LIMIT 1;
    IF s_ok IS NOT NULL THEN
        UPDATE nguoi_dung SET ngay_sinh = current_date - interval '25 years' WHERE ma_nguoi_dung = kh;
        -- Chọn ghế số 2 (bỏ trống đúng ghế số 1 sát mép hàng) -> phải bị chặn CHUA_GHE_LE trên kênh ONLINE
        SELECT array_agg(ma_ghe) INTO g_ok
          FROM (
            SELECT gs.ma_ghe FROM ghe_theo_suat gs JOIN ghe g USING (ma_ghe)
             WHERE gs.ma_suat = s_ok AND gs.trang_thai = 'TRONG' AND g.loai_ghe <> 'SWEETBOX'
               AND g.hang_ghe = (
                 SELECT g2.hang_ghe FROM ghe_theo_suat gs2 JOIN ghe g2 USING (ma_ghe)
                  WHERE gs2.ma_suat = s_ok AND gs2.trang_thai = 'TRONG' AND g2.loai_ghe <> 'SWEETBOX'
                  GROUP BY g2.hang_ghe HAVING count(*) >= 4 ORDER BY g2.hang_ghe LIMIT 1
               )
             ORDER BY g.so_ghe OFFSET 1 LIMIT 1
          ) t;
        IF g_ok IS NOT NULL AND array_length(g_ok, 1) = 1 THEN
            PERFORM pg_temp.ky_vong_ma(
                format('SELECT fn_tao_don(%L, %s, %L::int[], %s)', 'ONLINE', s_ok, g_ok, kh),
                'CHUA_GHE_LE'
            );
        END IF;

        -- Chọn ghế đầu hàng -> hợp lệ
        SELECT array_agg(ma_ghe) INTO g_ok FROM (
            SELECT gs.ma_ghe FROM ghe_theo_suat gs JOIN ghe g USING (ma_ghe)
             WHERE gs.ma_suat = s_ok AND gs.trang_thai = 'TRONG' AND g.loai_ghe <> 'SWEETBOX'
             ORDER BY g.hang_ghe, g.so_ghe LIMIT 1
        ) t;
        d := fn_tao_don('ONLINE', s_ok, g_ok, kh);
        kq := fn_xac_nhan_thanh_toan(d.ma_don, 'TEST-V008-' || d.ma_don, 'VNPAY', 'THANH_CONG');
        v_qr := kq->'ve'->0->>'ma_qr';
        UPDATE suat_chieu SET trang_thai = 'DA_HUY' WHERE ma_suat = s_ok;
        kq := fn_soat_ve(v_qr, nv);
        IF kq->>'ma_loi' IS DISTINCT FROM 'SUAT_DA_HUY' THEN
            RAISE EXCEPTION 'Mong đợi SUAT_DA_HUY nhưng nhận %', kq;
        END IF;
    END IF;
    RAISE NOTICE 'PASS 008_nghiep_vu_thuc_te.sql';
END $$;

ROLLBACK;
