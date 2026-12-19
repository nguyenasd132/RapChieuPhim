-- =====================================================================
--  File 02: Trigger bảo vệ RBTV1–RBTV7 và các hàm nghiệp vụ dùng chung
--  API của TV1–TV4 gọi các hàm này thay vì tự UPDATE nhiều bảng, để mọi
--  luồng (web, mobile, quầy) đi chung một bộ quy tắc.
--
--  Hàm chính:
--    fn_nha_ghe_het_han()                      tự nhả ghế/đơn quá 5 phút
--    fn_tao_don(...)                           giữ ghế 5 phút + combo + khuyến mãi + tổng tiền
--    fn_huy_don_chua_thanh_toan(ma_don)        khách bỏ đơn trước khi trả tiền
--    fn_xac_nhan_thanh_toan(...)               4 trạng thái cổng, phát hành vé QR, cộng điểm
--    fn_soat_ve(ma, nhan_vien, ma_suat)        vé QR chỉ dùng 1 lần, đúng suất, đúng rạp
--    fn_gui_yeu_cau_huy(...) / fn_duyet_yeu_cau_huy(...)   hoàn vé sau khi quản lý duyệt
--    fn_chot_ca(ma_ca, bang_ke, ghi_chu)       đối soát kết ca, chốt không sửa được
--    fn_bao_cao_doanh_thu(...)                 doanh thu online + quầy, trừ hoàn tiền
-- =====================================================================

SET timezone = 'Asia/Ho_Chi_Minh';

-- ---------------------------------------------------------------------
-- Tiện ích đọc cấu hình
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_cau_hinh(p_khoa text, p_truong text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN p_truong IS NULL THEN gia_tri ELSE gia_tri -> p_truong END
    FROM cau_hinh_he_thong WHERE khoa = p_khoa
$$;

CREATE OR REPLACE FUNCTION fn_loi(p_ma text, p_thong_bao text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    -- Mã lỗi nghiệp vụ dạng 'GHE_DA_CO_NGUOI_GIU: ...' để API tách mã trả về JSON
    RAISE EXCEPTION '%: %', p_ma, p_thong_bao USING ERRCODE = 'P0001';
END $$;

-- Quyền theo vai trò (phân quyền API)
CREATE OR REPLACE FUNCTION fn_co_quyen(p_ma_nguoi_dung bigint, p_quyen text)
RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM nguoi_dung n JOIN vai_tro v USING (ma_vai_tro)
        WHERE n.ma_nguoi_dung = p_ma_nguoi_dung AND n.trang_thai = 'HOAT_DONG'
          AND v.quyen ? p_quyen)
$$;

-- Nhân viên/quản lý có được phân công rạp này không (R6)
CREATE OR REPLACE FUNCTION fn_thuoc_rap(p_ma_nguoi_dung bigint, p_ma_rap smallint)
RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM phan_cong_nv WHERE ma_nguoi_dung = p_ma_nguoi_dung AND ma_rap = p_ma_rap)
$$;

-- =====================================================================
-- A. TRIGGER
-- =====================================================================

-- A1. Suất chiếu: tự tính giờ kết thúc + 15' dọn phòng (RBTV2), kiểm định dạng của phim,
--     khóa đổi phòng/giờ/xóa khi đã có vé (RBTV3)
CREATE OR REPLACE FUNCTION trg_suat_chieu_truoc_ghi() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_thoi_luong int;
    v_don_phong  int := coalesce((fn_cau_hinh('lich_chieu','don_phong_phut'))::int, 15);
    v_da_ban     boolean;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        SELECT EXISTS (SELECT 1 FROM don_dat_ve d WHERE d.ma_suat = OLD.ma_suat
                         AND d.trang_thai IN ('DA_THANH_TOAN','CHO_THANH_TOAN'))
          INTO v_da_ban;
        IF v_da_ban AND (NEW.ma_phong <> OLD.ma_phong OR NEW.gio_bat_dau <> OLD.gio_bat_dau
                         OR NEW.ma_phim <> OLD.ma_phim OR NEW.ma_dinh_dang <> OLD.ma_dinh_dang
                         OR (NEW.trang_thai = 'DA_HUY' AND OLD.trang_thai <> 'DA_HUY')) THEN
            PERFORM fn_loi('SUAT_DA_CO_VE', 'Suất chiếu đã có vé/đơn, không được đổi phòng, giờ, phim hoặc hủy');
        END IF;
    END IF;

    SELECT thoi_luong INTO v_thoi_luong FROM phim WHERE ma_phim = NEW.ma_phim;
    IF NOT EXISTS (SELECT 1 FROM phim_dinh_dang WHERE ma_phim = NEW.ma_phim AND ma_dinh_dang = NEW.ma_dinh_dang) THEN
        PERFORM fn_loi('DINH_DANG_KHONG_HOP_LE', 'Phim không có định dạng chiếu này');
    END IF;
    NEW.gio_ket_thuc := NEW.gio_bat_dau + make_interval(mins => v_thoi_luong);
    NEW.gio_don_xong := NEW.gio_ket_thuc + make_interval(mins => v_don_phong);
    RETURN NEW;
END $$;
CREATE TRIGGER t_suat_chieu_truoc_ghi BEFORE INSERT OR UPDATE ON suat_chieu
    FOR EACH ROW EXECUTE FUNCTION trg_suat_chieu_truoc_ghi();

CREATE OR REPLACE FUNCTION trg_suat_chieu_truoc_xoa() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM don_dat_ve WHERE ma_suat = OLD.ma_suat) THEN
        PERFORM fn_loi('SUAT_DA_CO_VE', 'Suất chiếu đã phát sinh đơn/vé, không được xóa (hãy chuyển sang DA_HUY nếu chưa bán)');
    END IF;
    RETURN OLD;
END $$;
CREATE TRIGGER t_suat_chieu_truoc_xoa BEFORE DELETE ON suat_chieu
    FOR EACH ROW EXECUTE FUNCTION trg_suat_chieu_truoc_xoa();

-- Đổi chuỗi bắt lỗi EXCLUDE thành thông báo dễ hiểu: API bắt SQLSTATE 23P01 -> 'TRUNG_LICH_PHONG'

-- A2. Sinh sơ đồ ghế theo suất khi tạo suất; cập nhật giá ghế trống khi đổi giá
CREATE OR REPLACE FUNCTION trg_suat_chieu_sinh_ghe() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO ghe_theo_suat (ma_suat, ma_ghe, trang_thai, gia_ban)
        SELECT NEW.ma_suat, g.ma_ghe,
               CASE WHEN g.dang_hoat_dong THEN 'TRONG' ELSE 'BAO_TRI' END,
               CASE g.loai_ghe WHEN 'VIP' THEN NEW.gia_vip WHEN 'SWEETBOX' THEN NEW.gia_sweetbox ELSE NEW.gia_thuong END
        FROM ghe g WHERE g.ma_phong = NEW.ma_phong;
    ELSIF (NEW.gia_thuong, NEW.gia_vip, NEW.gia_sweetbox) IS DISTINCT FROM (OLD.gia_thuong, OLD.gia_vip, OLD.gia_sweetbox) THEN
        UPDATE ghe_theo_suat gs
           SET gia_ban = CASE g.loai_ghe WHEN 'VIP' THEN NEW.gia_vip WHEN 'SWEETBOX' THEN NEW.gia_sweetbox ELSE NEW.gia_thuong END
          FROM ghe g
         WHERE gs.ma_ghe = g.ma_ghe AND gs.ma_suat = NEW.ma_suat AND gs.trang_thai IN ('TRONG','BAO_TRI');
    END IF;
    RETURN NULL;
END $$;
CREATE TRIGGER t_suat_chieu_sinh_ghe AFTER INSERT OR UPDATE ON suat_chieu
    FOR EACH ROW EXECUTE FUNCTION trg_suat_chieu_sinh_ghe();

-- A3. Ghế bảo trì / đổi loại ghế -> cập nhật các suất chưa chiếu (RBTV3)
CREATE OR REPLACE FUNCTION trg_ghe_cap_nhat() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.dang_hoat_dong IS DISTINCT FROM OLD.dang_hoat_dong OR NEW.loai_ghe IS DISTINCT FROM OLD.loai_ghe THEN
        UPDATE ghe_theo_suat gs
           SET trang_thai = CASE WHEN NEW.dang_hoat_dong THEN 'TRONG' ELSE 'BAO_TRI' END,
               gia_ban = CASE NEW.loai_ghe WHEN 'VIP' THEN s.gia_vip WHEN 'SWEETBOX' THEN s.gia_sweetbox ELSE s.gia_thuong END
          FROM suat_chieu s
         WHERE gs.ma_suat = s.ma_suat AND gs.ma_ghe = NEW.ma_ghe
           AND s.gio_bat_dau > now() AND s.trang_thai <> 'DA_HUY'
           AND gs.trang_thai IN ('TRONG','BAO_TRI');     -- ghế đang giữ/đã bán không bị ảnh hưởng
    END IF;
    RETURN NULL;
END $$;
CREATE TRIGGER t_ghe_cap_nhat AFTER UPDATE ON ghe
    FOR EACH ROW EXECUTE FUNCTION trg_ghe_cap_nhat();

-- A4. Ca làm: chỉ nhân viên bán vé được phân công rạp mới mở ca; ca đã chốt không sửa/xóa
CREATE OR REPLACE FUNCTION trg_ca_lam() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.trang_thai = 'DA_CHOT' THEN PERFORM fn_loi('CA_DA_CHOT', 'Ca đã chốt, không được xóa'); END IF;
        RETURN OLD;
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.trang_thai = 'DA_CHOT' THEN
        PERFORM fn_loi('CA_DA_CHOT', 'Ca đã chốt, không được sửa');
    END IF;
    IF TG_OP = 'INSERT' THEN
        IF NOT EXISTS (SELECT 1 FROM nguoi_dung WHERE ma_nguoi_dung = NEW.ma_nhan_vien
                         AND ma_vai_tro = 'NHAN_VIEN_BAN_VE' AND trang_thai = 'HOAT_DONG') THEN
            PERFORM fn_loi('KHONG_CO_QUYEN', 'Chỉ nhân viên bán vé mới được mở ca');
        END IF;
        IF NOT fn_thuoc_rap(NEW.ma_nhan_vien, NEW.ma_rap) THEN
            PERFORM fn_loi('SAI_RAP', 'Nhân viên không được phân công tại rạp này');
        END IF;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER t_ca_lam BEFORE INSERT OR UPDATE OR DELETE ON ca_lam
    FOR EACH ROW EXECUTE FUNCTION trg_ca_lam();

-- A5. Đơn đặt vé: đúng chuyển trạng thái, hạn giữ ghế (RBTV4), quầy phải có ca đang mở đúng rạp
CREATE OR REPLACE FUNCTION trg_don_dat_ve() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_ca ca_lam%ROWTYPE;
    v_rap_suat smallint;
BEGIN
    IF TG_OP = 'INSERT' AND NEW.kenh_ban = 'TAI_QUAY' THEN
        SELECT * INTO v_ca FROM ca_lam WHERE ma_ca = NEW.ma_ca;
        SELECT p.ma_rap INTO v_rap_suat FROM suat_chieu s JOIN phong_chieu p USING (ma_phong) WHERE s.ma_suat = NEW.ma_suat;
        IF v_ca.trang_thai IS DISTINCT FROM 'DANG_MO' THEN PERFORM fn_loi('CA_DA_CHOT', 'Ca không mở, không bán được vé'); END IF;
        IF v_ca.ma_nhan_vien <> NEW.ma_nhan_vien THEN PERFORM fn_loi('SAI_CA', 'Đơn phải thuộc ca của chính nhân viên bán'); END IF;
        IF v_ca.ma_rap <> v_rap_suat THEN PERFORM fn_loi('SAI_RAP', 'Suất chiếu không thuộc rạp của ca'); END IF;
    END IF;

    IF TG_OP = 'UPDATE' AND NEW.trang_thai <> OLD.trang_thai THEN
        IF NOT (   (OLD.trang_thai = 'CHO_THANH_TOAN' AND NEW.trang_thai IN ('DA_THANH_TOAN','HET_HAN','DA_HUY'))
                OR (OLD.trang_thai = 'DA_THANH_TOAN'  AND NEW.trang_thai = 'DA_HOAN_TIEN')) THEN
            PERFORM fn_loi('CHUYEN_TRANG_THAI_SAI', format('Không chuyển đơn từ %s sang %s', OLD.trang_thai, NEW.trang_thai));
        END IF;
        IF NEW.trang_thai = 'DA_THANH_TOAN' AND now() > OLD.han_thanh_toan THEN
            PERFORM fn_loi('HET_GIO_GIU_GHE', 'Đơn đã quá hạn giữ ghế');
        END IF;
    END IF;

    IF TG_OP = 'UPDATE' AND OLD.trang_thai <> 'CHO_THANH_TOAN'
       AND (NEW.tien_ve, NEW.tien_combo, NEW.so_tien_giam, NEW.ma_km, NEW.ma_suat)
           IS DISTINCT FROM (OLD.tien_ve, OLD.tien_combo, OLD.so_tien_giam, OLD.ma_km, OLD.ma_suat) THEN
        PERFORM fn_loi('DON_DA_KHOA', 'Đơn đã thanh toán/đóng, không sửa tiền hoặc suất');
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER t_don_dat_ve BEFORE INSERT OR UPDATE ON don_dat_ve
    FOR EACH ROW EXECUTE FUNCTION trg_don_dat_ve();

-- A6. Giao dịch: thanh toán thành công phải đúng tổng tiền (RBTV5), hoàn không vượt số đã trả
CREATE OR REPLACE FUNCTION trg_giao_dich() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_tong int; v_da_tra int;
BEGIN
    IF NEW.trang_thai = 'THANH_CONG' THEN
        SELECT tong_tien INTO v_tong FROM don_dat_ve WHERE ma_don = NEW.ma_don;
        IF NEW.loai_giao_dich = 'THANH_TOAN' AND NEW.so_tien <> v_tong THEN
            PERFORM fn_loi('SAI_SO_TIEN', format('Số tiền %s khác tổng đơn %s', NEW.so_tien, v_tong));
        END IF;
        IF NEW.loai_giao_dich = 'HOAN_TIEN' THEN
            SELECT so_tien INTO v_da_tra FROM giao_dich_thanh_toan
             WHERE ma_don = NEW.ma_don AND loai_giao_dich = 'THANH_TOAN' AND trang_thai = 'THANH_CONG';
            IF v_da_tra IS NULL OR NEW.so_tien > v_da_tra THEN
                PERFORM fn_loi('SAI_SO_TIEN', 'Tiền hoàn vượt số tiền đã thanh toán');
            END IF;
        END IF;
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.trang_thai = 'THANH_CONG' AND NEW.trang_thai <> 'THANH_CONG' THEN
        PERFORM fn_loi('GIAO_DICH_DA_CHOT', 'Giao dịch thành công không được đổi trạng thái');
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER t_giao_dich BEFORE INSERT OR UPDATE ON giao_dich_thanh_toan
    FOR EACH ROW EXECUTE FUNCTION trg_giao_dich();

-- A7. Vé: đã soát thì không đổi lại; đã hủy là trạng thái cuối (vé QR dùng 1 lần)
CREATE OR REPLACE FUNCTION trg_ve_dien_tu() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.trang_thai <> OLD.trang_thai AND OLD.trang_thai IN ('DA_SOAT','DA_HUY') THEN
        PERFORM fn_loi('VE_DA_DONG', format('Vé đang ở trạng thái %s, không thay đổi được', OLD.trang_thai));
    END IF;
    IF NEW.ma_qr <> OLD.ma_qr OR NEW.ma_ghe <> OLD.ma_ghe OR NEW.ma_suat <> OLD.ma_suat OR NEW.gia_ve <> OLD.gia_ve THEN
        PERFORM fn_loi('VE_DA_DONG', 'Không sửa mã QR, ghế, suất hoặc giá của vé đã phát hành');
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER t_ve_dien_tu BEFORE UPDATE ON ve_dien_tu
    FOR EACH ROW EXECUTE FUNCTION trg_ve_dien_tu();

-- A8. Lịch sử điểm -> cập nhật điểm và hạng thành viên (RBTV7)
CREATE OR REPLACE FUNCTION trg_lich_su_diem() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_hang jsonb := fn_cau_hinh('hang_thanh_vien');
BEGIN
    UPDATE nguoi_dung n
       SET diem_tich_luy = greatest(0, n.diem_tich_luy + NEW.so_diem_thay_doi),
           hang_thanh_vien = CASE
               WHEN n.diem_tich_luy + NEW.so_diem_thay_doi >= (v_hang->>'VVIP')::int THEN 'VVIP'
               WHEN n.diem_tich_luy + NEW.so_diem_thay_doi >= (v_hang->>'VIP')::int  THEN 'VIP'
               ELSE 'MEMBER' END
     WHERE n.ma_nguoi_dung = NEW.ma_nguoi_dung AND n.ma_vai_tro = 'KHACH_HANG';
    RETURN NULL;
END $$;
CREATE TRIGGER t_lich_su_diem AFTER INSERT ON lich_su_diem
    FOR EACH ROW EXECUTE FUNCTION trg_lich_su_diem();

CREATE OR REPLACE FUNCTION trg_khieu_nai() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.ngay_cap_nhat := now();
    IF NEW.trang_thai IN ('DA_GIAI_QUYET','TU_CHOI') AND NEW.ngay_xu_ly IS NULL THEN NEW.ngay_xu_ly := now(); END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER t_khieu_nai BEFORE UPDATE ON khieu_nai
    FOR EACH ROW EXECUTE FUNCTION trg_khieu_nai();

-- =====================================================================
-- B. HÀM NGHIỆP VỤ
-- =====================================================================

-- B1. Nhả ghế và hủy đơn quá 5 phút chưa thanh toán. Gọi ở đầu mỗi API đặt vé/sơ đồ ghế,
--     hoặc chạy định kỳ mỗi phút (pg_cron / setInterval ở backend).
CREATE OR REPLACE FUNCTION fn_nha_ghe_het_han() RETURNS integer LANGUAGE plpgsql AS $$
DECLARE v_so_don int;
BEGIN
    WITH het AS (
        UPDATE don_dat_ve SET trang_thai = 'HET_HAN'
         WHERE trang_thai = 'CHO_THANH_TOAN' AND han_thanh_toan < now()
        RETURNING ma_don
    ), gd AS (
        UPDATE giao_dich_thanh_toan SET trang_thai = 'HET_HAN'
         WHERE ma_don IN (SELECT ma_don FROM het) AND trang_thai = 'CHO_XU_LY'
    )
    SELECT count(*) INTO v_so_don FROM het;

    UPDATE ghe_theo_suat SET trang_thai = 'TRONG', ma_don_giu = NULL, han_giu_ghe = NULL
     WHERE trang_thai = 'DANG_GIU' AND han_giu_ghe < now();
    RETURN v_so_don;
END $$;

-- B2. Tính tiền giảm của mã khuyến mãi (RBTV6). Trả về số tiền giảm; mã không hợp lệ -> lỗi.
CREATE OR REPLACE FUNCTION fn_tinh_giam_gia(p_ma_code text, p_ma_don bigint)
RETURNS TABLE (ma_km int, so_tien_giam int) LANGUAGE plpgsql AS $$
DECLARE
    k  khuyen_mai%ROWTYPE;
    d  don_dat_ve%ROWTYPE;
    s  suat_chieu%ROWTYPE;
    v_rap smallint;
    v_so_ve_hop_le int;
    v_tien_ve_hop_le int;
    v_giam int := 0;
BEGIN
    SELECT * INTO k FROM khuyen_mai WHERE upper(khuyen_mai.ma_code) = upper(trim(p_ma_code));
    IF NOT FOUND THEN PERFORM fn_loi('KM_KHONG_TON_TAI', 'Mã khuyến mãi không tồn tại'); END IF;
    SELECT * INTO d FROM don_dat_ve WHERE don_dat_ve.ma_don = p_ma_don;
    SELECT * INTO s FROM suat_chieu WHERE suat_chieu.ma_suat = d.ma_suat;
    SELECT p.ma_rap INTO v_rap FROM phong_chieu p WHERE p.ma_phong = s.ma_phong;

    IF k.trang_thai <> 'DANG_CHAY' THEN PERFORM fn_loi('KM_TAM_DUNG', 'Mã đang tạm dừng hoặc đã kết thúc'); END IF;
    IF now() NOT BETWEEN k.ngay_bat_dau AND k.han_su_dung THEN PERFORM fn_loi('KM_HET_HAN', 'Mã đã hết hạn sử dụng'); END IF;
    IF k.so_luot_da_dung >= k.gioi_han_luot THEN PERFORM fn_loi('KM_HET_LUOT', 'Mã đã hết lượt sử dụng'); END IF;
    IF k.ma_rap_ap_dung IS NOT NULL AND k.ma_rap_ap_dung <> v_rap THEN PERFORM fn_loi('KM_SAI_RAP', 'Mã không áp dụng tại rạp này'); END IF;
    IF k.ma_dinh_dang_ap_dung IS NOT NULL AND k.ma_dinh_dang_ap_dung <> s.ma_dinh_dang THEN
        PERFORM fn_loi('KM_SAI_DINH_DANG', 'Mã không áp dụng cho định dạng chiếu này'); END IF;
    IF k.yeu_cau_combo AND d.tien_combo = 0 THEN PERFORM fn_loi('KM_CAN_COMBO', 'Mã chỉ áp dụng khi mua kèm combo'); END IF;
    IF k.dieu_kien_them ? 'thu_trong_tuan'
       AND NOT (k.dieu_kien_them->'thu_trong_tuan') @> to_jsonb(extract(isodow FROM s.gio_bat_dau)::int) THEN
        PERFORM fn_loi('KM_SAI_NGAY', 'Mã không áp dụng cho ngày chiếu này'); END IF;
    IF k.dieu_kien_them ? 'kenh_ban' AND NOT (k.dieu_kien_them->'kenh_ban') ? d.kenh_ban THEN
        PERFORM fn_loi('KM_SAI_KENH', 'Mã không áp dụng cho kênh bán này'); END IF;

    SELECT count(*), coalesce(sum(gs.gia_ban),0) INTO v_so_ve_hop_le, v_tien_ve_hop_le
      FROM ghe_theo_suat gs JOIN ghe g USING (ma_ghe)
     WHERE gs.ma_don_giu = p_ma_don AND (k.loai_ghe_ap_dung IS NULL OR g.loai_ghe = k.loai_ghe_ap_dung);
    IF v_so_ve_hop_le < k.so_ve_toi_thieu THEN
        PERFORM fn_loi('KM_CHUA_DU_DIEU_KIEN', format('Cần tối thiểu %s vé hợp lệ (loại ghế %s)', k.so_ve_toi_thieu, coalesce(k.loai_ghe_ap_dung,'bất kỳ')));
    END IF;

    IF k.ap_dung_tren = 'VE' THEN
        SELECT coalesce(sum(CASE k.loai_giam
                    WHEN 'PHAN_TRAM' THEN least(gs.gia_ban * k.gia_tri_giam / 100, coalesce(k.giam_toi_da, gs.gia_ban))
                    WHEN 'SO_TIEN'   THEN least(k.gia_tri_giam, gs.gia_ban)
                    WHEN 'DONG_GIA'  THEN greatest(gs.gia_ban - k.gia_tri_giam, 0) END), 0)
          INTO v_giam
          FROM ghe_theo_suat gs JOIN ghe g USING (ma_ghe)
         WHERE gs.ma_don_giu = p_ma_don AND (k.loai_ghe_ap_dung IS NULL OR g.loai_ghe = k.loai_ghe_ap_dung);
    ELSE
        v_giam := CASE k.loai_giam
                    WHEN 'PHAN_TRAM' THEN least((d.tien_ve + d.tien_combo) * k.gia_tri_giam / 100, coalesce(k.giam_toi_da, d.tien_ve + d.tien_combo))
                    WHEN 'SO_TIEN'   THEN k.gia_tri_giam
                    ELSE 0 END;
    END IF;
    ma_km := k.ma_km;
    so_tien_giam := least(v_giam, d.tien_ve + d.tien_combo);
    RETURN NEXT;
END $$;

-- B3. Tạo đơn: giữ ghế 5 phút (chống 2 người giữ cùng ghế bằng khóa dòng), thêm combo,
--     áp khuyến mãi, tính tổng tiền. Dùng chung cho web, mobile và quầy.
--     p_combo: '[{"ma_san_pham":1,"so_luong":2}]'
CREATE OR REPLACE FUNCTION fn_tao_don(
    p_kenh_ban       text,
    p_ma_suat        bigint,
    p_ds_ma_ghe      int[],
    p_ma_nguoi_dung  bigint  DEFAULT NULL,
    p_combo          jsonb   DEFAULT '[]'::jsonb,
    p_ma_code        text    DEFAULT NULL,
    p_ma_ca          bigint  DEFAULT NULL,
    p_doi_tuong_khach text   DEFAULT NULL,
    p_nen_tang       text    DEFAULT NULL
) RETURNS don_dat_ve LANGUAGE plpgsql AS $$
DECLARE
    v_suat   suat_chieu%ROWTYPE;
    v_ca     ca_lam%ROWTYPE;
    v_don    don_dat_ve%ROWTYPE;
    v_giu_phut int := coalesce((fn_cau_hinh('dat_ve','giu_ghe_phut'))::int, 5);
    v_toi_da   int := coalesce((fn_cau_hinh('dat_ve','so_ghe_toi_da'))::int, 8);
    v_so_hieu  bigint;
    v_ma_ngan  text;
    v_khoa     int;
    v_km       record;
BEGIN
    PERFORM fn_nha_ghe_het_han();

    IF p_ds_ma_ghe IS NULL OR cardinality(p_ds_ma_ghe) = 0 THEN PERFORM fn_loi('CHUA_CHON_GHE', 'Chưa chọn ghế'); END IF;
    IF cardinality(p_ds_ma_ghe) > v_toi_da THEN PERFORM fn_loi('QUA_SO_GHE', format('Tối đa %s ghế mỗi đơn', v_toi_da)); END IF;

    SELECT * INTO v_suat FROM suat_chieu WHERE ma_suat = p_ma_suat;
    IF NOT FOUND OR v_suat.trang_thai <> 'MO_BAN' THEN PERFORM fn_loi('SUAT_KHONG_MO_BAN', 'Suất chiếu không mở bán'); END IF;
    IF v_suat.gio_bat_dau <= now() THEN PERFORM fn_loi('SUAT_DA_CHIEU', 'Suất chiếu đã bắt đầu'); END IF;

    IF p_kenh_ban = 'ONLINE' AND (p_ma_nguoi_dung IS NULL OR NOT fn_co_quyen(p_ma_nguoi_dung, 've:dat_online')) THEN
        PERFORM fn_loi('KHONG_CO_QUYEN', 'Cần đăng nhập tài khoản khách hàng để đặt vé online');
    END IF;
    IF p_kenh_ban = 'TAI_QUAY' THEN
        SELECT * INTO v_ca FROM ca_lam WHERE ma_ca = p_ma_ca;
        IF NOT FOUND THEN PERFORM fn_loi('CHUA_MO_CA', 'Nhân viên chưa mở ca'); END IF;
    END IF;

    -- Khóa các ghế theo thứ tự để 2 giao dịch đồng thời không giữ cùng ghế
    SELECT count(*) INTO v_khoa FROM (
        SELECT 1 FROM ghe_theo_suat WHERE ma_suat = p_ma_suat AND ma_ghe = ANY(p_ds_ma_ghe)
        ORDER BY ma_ghe FOR UPDATE) x;
    IF v_khoa <> cardinality(p_ds_ma_ghe) THEN PERFORM fn_loi('GHE_KHONG_THUOC_SUAT', 'Có ghế không thuộc phòng của suất này'); END IF;
    IF EXISTS (SELECT 1 FROM ghe_theo_suat WHERE ma_suat = p_ma_suat AND ma_ghe = ANY(p_ds_ma_ghe) AND trang_thai = 'BAO_TRI') THEN
        PERFORM fn_loi('GHE_BAO_TRI', 'Có ghế đang bảo trì');
    END IF;
    IF EXISTS (SELECT 1 FROM ghe_theo_suat WHERE ma_suat = p_ma_suat AND ma_ghe = ANY(p_ds_ma_ghe)
                 AND (trang_thai = 'DA_BAN' OR (trang_thai = 'DANG_GIU' AND han_giu_ghe >= now()))) THEN
        PERFORM fn_loi('GHE_DA_CO_NGUOI_GIU', 'Có ghế vừa được người khác giữ hoặc đã bán');
    END IF;

    v_so_hieu := nextval('seq_so_don');
    v_ma_ngan := to_char(now(), 'DDMM') || '-' || v_so_hieu;
    INSERT INTO don_dat_ve (so_don, ma_dat_cho, kenh_ban, nen_tang, ma_nguoi_dung, ma_suat, ma_ca, ma_nhan_vien,
                            doi_tuong_khach, han_thanh_toan, so_dien_thoai_lien_he, email_nhan_ve)
    SELECT CASE WHEN p_kenh_ban = 'ONLINE' THEN 'DH-' ELSE 'POS-' END || v_ma_ngan,
           'XT-' || v_ma_ngan, p_kenh_ban,
           coalesce(p_nen_tang, CASE WHEN p_kenh_ban = 'TAI_QUAY' THEN 'POS' ELSE 'WEB' END),
           p_ma_nguoi_dung, p_ma_suat, v_ca.ma_ca, v_ca.ma_nhan_vien,
           coalesce(p_doi_tuong_khach, CASE WHEN p_ma_nguoi_dung IS NULL THEN 'KHACH_LE' ELSE 'THANH_VIEN' END),
           now() + make_interval(mins => v_giu_phut), n.so_dien_thoai, n.email
      FROM (SELECT 1) one LEFT JOIN nguoi_dung n ON n.ma_nguoi_dung = p_ma_nguoi_dung
    RETURNING * INTO v_don;

    UPDATE ghe_theo_suat SET trang_thai = 'DANG_GIU', ma_don_giu = v_don.ma_don, han_giu_ghe = v_don.han_thanh_toan
     WHERE ma_suat = p_ma_suat AND ma_ghe = ANY(p_ds_ma_ghe);

    INSERT INTO chi_tiet_combo (ma_don, ma_san_pham, so_luong, don_gia_ban)
    SELECT v_don.ma_don, sp.ma_san_pham, c.so_luong, sp.don_gia
      FROM jsonb_to_recordset(coalesce(p_combo, '[]'::jsonb)) AS c(ma_san_pham int, so_luong int)
      JOIN san_pham_ban_kem sp ON sp.ma_san_pham = c.ma_san_pham AND sp.dang_ban
     WHERE c.so_luong > 0;

    -- tiền vé, combo và tổng tiền cập nhật cùng lúc để thỏa CHECK RBTV4
    UPDATE don_dat_ve d SET tien_ve = t.tv, tien_combo = t.tc, tong_tien = t.tv + t.tc - d.so_tien_giam
      FROM (SELECT (SELECT coalesce(sum(gia_ban),0) FROM ghe_theo_suat WHERE ma_don_giu = v_don.ma_don) AS tv,
                   (SELECT coalesce(sum(so_luong * don_gia_ban),0) FROM chi_tiet_combo WHERE ma_don = v_don.ma_don) AS tc) t
     WHERE d.ma_don = v_don.ma_don
    RETURNING d.* INTO v_don;

    IF p_ma_code IS NOT NULL AND trim(p_ma_code) <> '' THEN
        SELECT * INTO v_km FROM fn_tinh_giam_gia(p_ma_code, v_don.ma_don);
        UPDATE don_dat_ve SET ma_km = v_km.ma_km, so_tien_giam = v_km.so_tien_giam,
                              tong_tien = tien_ve + tien_combo - v_km.so_tien_giam
         WHERE ma_don = v_don.ma_don;
    END IF;

    SELECT * INTO v_don FROM don_dat_ve WHERE ma_don = v_don.ma_don;
    RETURN v_don;
END $$;

-- B4. Khách bỏ đơn trước khi thanh toán -> nhả ghế ngay
CREATE OR REPLACE FUNCTION fn_huy_don_chua_thanh_toan(p_ma_don bigint) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    UPDATE don_dat_ve SET trang_thai = 'DA_HUY' WHERE ma_don = p_ma_don AND trang_thai = 'CHO_THANH_TOAN';
    IF NOT FOUND THEN PERFORM fn_loi('CHUYEN_TRANG_THAI_SAI', 'Chỉ hủy được đơn đang chờ thanh toán'); END IF;
    UPDATE ghe_theo_suat SET trang_thai = 'TRONG', ma_don_giu = NULL, han_giu_ghe = NULL
     WHERE ma_don_giu = p_ma_don AND trang_thai = 'DANG_GIU';
    UPDATE giao_dich_thanh_toan SET trang_thai = 'THAT_BAI', ly_do_loi = 'Khách hủy đơn'
     WHERE ma_don = p_ma_don AND trang_thai = 'CHO_XU_LY';
END $$;

-- B5. Ghi nhận kết quả cổng thanh toán (giả lập) — 4 trạng thái:
--     CHO_XU_LY (chờ) | THANH_CONG | THAT_BAI | HET_GIO_GIU_GHE
--     Mỗi ma_tham_chieu chỉ ghi nhận 1 lần; phản hồi trùng trả lại kết quả cũ (RBTV5).
CREATE OR REPLACE FUNCTION fn_xac_nhan_thanh_toan(
    p_ma_don        bigint,
    p_ma_tham_chieu text,
    p_phuong_thuc   text,
    p_ket_qua       text,                    -- 'CHO_XU_LY' | 'THANH_CONG' | 'THAT_BAI'
    p_du_lieu_cong  jsonb  DEFAULT '{}'::jsonb,
    p_ma_loi        text   DEFAULT NULL,
    p_ly_do_loi     text   DEFAULT NULL,
    p_tien_khach_dua int   DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    d   don_dat_ve%ROWTYPE;
    gd  giao_dich_thanh_toan%ROWTYPE;
    v_ty_le numeric := coalesce((fn_cau_hinh('tich_diem','phan_tram'))::numeric, 5);
    v_diem int := 0;
    v_ds_ve jsonb;
BEGIN
    SELECT * INTO d FROM don_dat_ve WHERE ma_don = p_ma_don FOR UPDATE;
    IF NOT FOUND THEN PERFORM fn_loi('KHONG_TIM_THAY_DON', 'Không tìm thấy đơn'); END IF;

    -- Phản hồi trùng: trả kết quả đã ghi nhận
    SELECT * INTO gd FROM giao_dich_thanh_toan WHERE ma_tham_chieu = p_ma_tham_chieu;
    IF FOUND AND gd.trang_thai <> 'CHO_XU_LY' THEN
        RETURN jsonb_build_object('ket_qua', gd.trang_thai, 'trung_lap', true, 'ma_giao_dich', gd.ma_giao_dich, 'so_don', d.so_don);
    END IF;

    IF p_ket_qua NOT IN ('CHO_XU_LY','THANH_CONG','THAT_BAI') THEN
        PERFORM fn_loi('KET_QUA_KHONG_HOP_LE', 'p_ket_qua phải là CHO_XU_LY, THANH_CONG hoặc THAT_BAI');
    END IF;

    -- Hết giờ giữ ghế: không phát hành vé; nếu cổng báo đã trừ tiền -> chờ đối soát hoàn
    IF d.trang_thai = 'CHO_THANH_TOAN' AND now() > d.han_thanh_toan THEN
        PERFORM fn_nha_ghe_het_han();
        SELECT * INTO d FROM don_dat_ve WHERE ma_don = p_ma_don;
    END IF;
    IF d.trang_thai <> 'CHO_THANH_TOAN' THEN
        INSERT INTO giao_dich_thanh_toan (ma_don, ma_tham_chieu, phuong_thuc, so_tien, trang_thai, du_lieu_cong, ly_do_loi)
        VALUES (d.ma_don, p_ma_tham_chieu, p_phuong_thuc, d.tong_tien,
                CASE WHEN p_ket_qua = 'THANH_CONG' THEN 'CHO_DOI_SOAT' ELSE 'HET_HAN' END,
                p_du_lieu_cong, 'Đơn ' || d.trang_thai)
        ON CONFLICT (ma_tham_chieu) DO UPDATE
            SET trang_thai = EXCLUDED.trang_thai, du_lieu_cong = EXCLUDED.du_lieu_cong, ly_do_loi = EXCLUDED.ly_do_loi
        RETURNING * INTO gd;
        RETURN jsonb_build_object('ket_qua', 'HET_GIO_GIU_GHE', 'trang_thai_don', d.trang_thai,
                                  'ma_giao_dich', gd.ma_giao_dich, 'so_don', d.so_don,
                                  'can_doi_soat', gd.trang_thai = 'CHO_DOI_SOAT');
    END IF;

    IF p_ket_qua IN ('CHO_XU_LY','THAT_BAI') THEN
        INSERT INTO giao_dich_thanh_toan (ma_don, ma_tham_chieu, phuong_thuc, so_tien, trang_thai, ma_loi, ly_do_loi, du_lieu_cong)
        VALUES (d.ma_don, p_ma_tham_chieu, p_phuong_thuc, d.tong_tien, p_ket_qua, p_ma_loi, p_ly_do_loi, p_du_lieu_cong)
        ON CONFLICT (ma_tham_chieu) DO UPDATE
            SET trang_thai = EXCLUDED.trang_thai, ma_loi = EXCLUDED.ma_loi, ly_do_loi = EXCLUDED.ly_do_loi, du_lieu_cong = EXCLUDED.du_lieu_cong
        RETURNING * INTO gd;
        -- Thất bại: ghế vẫn giữ tới hết 5 phút để khách thử lại
        RETURN jsonb_build_object('ket_qua', p_ket_qua, 'ma_giao_dich', gd.ma_giao_dich, 'so_don', d.so_don,
                                  'han_thanh_toan', d.han_thanh_toan);
    END IF;

    -- THÀNH CÔNG
    IF p_phuong_thuc = 'TIEN_MAT' AND coalesce(p_tien_khach_dua, d.tong_tien) < d.tong_tien THEN
        PERFORM fn_loi('THIEU_TIEN', 'Tiền khách đưa ít hơn tổng thu');
    END IF;
    INSERT INTO giao_dich_thanh_toan (ma_don, ma_tham_chieu, phuong_thuc, so_tien, trang_thai, du_lieu_cong,
                                      thoi_gian_xac_nhan, tien_khach_dua, tien_thua)
    VALUES (d.ma_don, p_ma_tham_chieu, p_phuong_thuc, d.tong_tien, 'THANH_CONG', p_du_lieu_cong, now(),
            CASE WHEN p_phuong_thuc = 'TIEN_MAT' THEN coalesce(p_tien_khach_dua, d.tong_tien) END,
            CASE WHEN p_phuong_thuc = 'TIEN_MAT' THEN coalesce(p_tien_khach_dua, d.tong_tien) - d.tong_tien END)
    ON CONFLICT (ma_tham_chieu) DO UPDATE
        SET trang_thai = 'THANH_CONG', so_tien = EXCLUDED.so_tien, du_lieu_cong = EXCLUDED.du_lieu_cong,
            thoi_gian_xac_nhan = now(), tien_khach_dua = EXCLUDED.tien_khach_dua, tien_thua = EXCLUDED.tien_thua
    RETURNING * INTO gd;

    UPDATE ghe_theo_suat SET trang_thai = 'DA_BAN', han_giu_ghe = NULL WHERE ma_don_giu = d.ma_don AND trang_thai = 'DANG_GIU';

    INSERT INTO ve_dien_tu (so_ve, ma_don, ma_suat, ma_ghe, loai_ghe, gia_ve)
    SELECT d.ma_dat_cho || '-' || lpad(row_number() OVER (ORDER BY g.hang_ghe, g.so_ghe)::text, 2, '0'),
           d.ma_don, gs.ma_suat, gs.ma_ghe, g.loai_ghe, gs.gia_ban
      FROM ghe_theo_suat gs JOIN ghe g USING (ma_ghe)
     WHERE gs.ma_don_giu = d.ma_don;

    IF d.ma_km IS NOT NULL THEN
        UPDATE khuyen_mai SET so_luot_da_dung = so_luot_da_dung + 1 WHERE ma_km = d.ma_km;
    END IF;

    IF d.ma_nguoi_dung IS NOT NULL AND EXISTS (SELECT 1 FROM nguoi_dung WHERE ma_nguoi_dung = d.ma_nguoi_dung AND ma_vai_tro = 'KHACH_HANG') THEN
        v_diem := floor(d.tong_tien * v_ty_le / 100 / 1000);
        IF v_diem > 0 THEN
            INSERT INTO lich_su_diem (ma_nguoi_dung, ma_don, so_diem_thay_doi, ly_do) VALUES (d.ma_nguoi_dung, d.ma_don, v_diem, 'MUA_VE');
        END IF;
    END IF;

    UPDATE don_dat_ve SET trang_thai = 'DA_THANH_TOAN', ngay_thanh_toan = now(), diem_cong = v_diem WHERE ma_don = d.ma_don;

    SELECT jsonb_agg(jsonb_build_object('so_ve', v.so_ve, 'ghe', g.ten_ghe, 'ma_qr', v.ma_qr) ORDER BY v.so_ve)
      INTO v_ds_ve FROM ve_dien_tu v JOIN ghe g USING (ma_ghe) WHERE v.ma_don = d.ma_don;

    RETURN jsonb_build_object('ket_qua', 'THANH_CONG', 'ma_giao_dich', gd.ma_giao_dich, 'so_don', d.so_don,
                              'ma_dat_cho', d.ma_dat_cho, 'tong_tien', d.tong_tien, 'diem_cong', v_diem,
                              'tien_thua', gd.tien_thua, 've', v_ds_ve);
END $$;

-- B6. Kiểm tra mã vé khi khách vào (nhân viên bán vé đảm nhận). p_ma: nội dung QR (uuid) hoặc số vé.
CREATE OR REPLACE FUNCTION fn_soat_ve(p_ma text, p_ma_nhan_vien bigint, p_ma_suat bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    v  ve_dien_tu%ROWTYPE;
    s  suat_chieu%ROWTYPE;
    v_rap smallint;
    v_som int := coalesce((fn_cau_hinh('soat_ve','mo_truoc_phut'))::int, 30);
BEGIN
    SELECT * INTO v FROM ve_dien_tu
     WHERE so_ve = upper(trim(p_ma))
        OR (p_ma ~* '^[0-9a-f-]{36}$' AND ma_qr = p_ma::uuid)
     FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('hop_le', false, 'ma_loi', 'VE_KHONG_TON_TAI', 'thong_bao', 'Không tìm thấy vé'); END IF;

    SELECT * INTO s FROM suat_chieu WHERE ma_suat = v.ma_suat;
    SELECT ma_rap INTO v_rap FROM phong_chieu WHERE ma_phong = s.ma_phong;

    IF NOT fn_thuoc_rap(p_ma_nhan_vien, v_rap) OR NOT fn_co_quyen(p_ma_nhan_vien, 've:kiem_tra') THEN
        RETURN jsonb_build_object('hop_le', false, 'ma_loi', 'SAI_RAP', 'thong_bao', 'Vé không thuộc rạp bạn được phân công');
    END IF;
    IF v.trang_thai = 'DA_SOAT' THEN
        RETURN jsonb_build_object('hop_le', false, 'ma_loi', 'VE_DA_SU_DUNG', 'thong_bao', 'Vé đã được sử dụng lúc ' || to_char(v.thoi_gian_soat, 'HH24:MI DD/MM'));
    END IF;
    IF v.trang_thai = 'DA_HUY' THEN
        RETURN jsonb_build_object('hop_le', false, 'ma_loi', 'VE_DA_HUY', 'thong_bao', 'Vé đã hủy/hoàn tiền');
    END IF;
    IF p_ma_suat IS NOT NULL AND p_ma_suat <> v.ma_suat THEN
        RETURN jsonb_build_object('hop_le', false, 'ma_loi', 'SAI_SUAT', 'thong_bao', 'Vé không thuộc suất chiếu này');
    END IF;
    IF now() < s.gio_bat_dau - make_interval(mins => v_som) OR now() > s.gio_ket_thuc THEN
        RETURN jsonb_build_object('hop_le', false, 'ma_loi', 'NGOAI_GIO_SOAT',
                                  'thong_bao', format('Chỉ soát từ %s phút trước giờ chiếu đến hết suất', v_som));
    END IF;

    UPDATE ve_dien_tu SET trang_thai = 'DA_SOAT', thoi_gian_soat = now(), ma_nguoi_soat = p_ma_nhan_vien WHERE ma_ve = v.ma_ve;
    RETURN jsonb_build_object('hop_le', true, 'so_ve', v.so_ve, 'ma_suat', v.ma_suat,
                              'ghe', (SELECT ten_ghe FROM ghe WHERE ma_ghe = v.ma_ghe), 'thong_bao', 'Mời khách vào phòng');
END $$;

-- B7. Khách gửi yêu cầu hủy vé/đổi suất (chỉ vé chưa dùng, trước giờ chiếu theo chính sách)
CREATE OR REPLACE FUNCTION fn_gui_yeu_cau_huy(
    p_ma_don bigint, p_ma_nguoi_dung bigint, p_loai text, p_ly_do text, p_ma_suat_moi bigint DEFAULT NULL
) RETURNS yeu_cau_huy_ve LANGUAGE plpgsql AS $$
DECLARE
    d don_dat_ve%ROWTYPE;
    s suat_chieu%ROWTYPE;
    v_truoc int := coalesce((fn_cau_hinh('hoan_ve','truoc_gio_chieu_phut'))::int, 1440);
    v_ty_le int := coalesce((fn_cau_hinh('hoan_ve','ty_le_hoan_phan_tram'))::int, 100);
    yc yeu_cau_huy_ve%ROWTYPE;
BEGIN
    SELECT * INTO d FROM don_dat_ve WHERE ma_don = p_ma_don FOR UPDATE;
    IF NOT FOUND OR d.ma_nguoi_dung IS DISTINCT FROM p_ma_nguoi_dung THEN PERFORM fn_loi('KHONG_TIM_THAY_DON', 'Không tìm thấy đơn của bạn'); END IF;
    IF d.trang_thai <> 'DA_THANH_TOAN' THEN PERFORM fn_loi('KHONG_THE_HUY', 'Chỉ hủy/đổi được đơn đã thanh toán'); END IF;
    SELECT * INTO s FROM suat_chieu WHERE ma_suat = d.ma_suat;
    IF now() > s.gio_bat_dau - make_interval(mins => v_truoc) THEN
        PERFORM fn_loi('QUA_HAN_HUY', format('Chỉ hủy/đổi trước giờ chiếu tối thiểu %s phút', v_truoc));
    END IF;
    IF EXISTS (SELECT 1 FROM ve_dien_tu WHERE ma_don = p_ma_don AND trang_thai = 'DA_SOAT') THEN
        PERFORM fn_loi('VE_DA_SU_DUNG', 'Đơn có vé đã sử dụng');
    END IF;
    INSERT INTO yeu_cau_huy_ve (so_yeu_cau, ma_don, loai_yeu_cau, ma_suat_moi, ly_do, tien_hoan)
    VALUES ('RF-' || substr(d.ma_dat_cho, 4), p_ma_don, p_loai, p_ma_suat_moi, p_ly_do,
            CASE WHEN p_loai = 'HUY_VE' THEN d.tong_tien * v_ty_le / 100 ELSE 0 END)
    RETURNING * INTO yc;
    RETURN yc;
END $$;

-- B8. Quản lý duyệt/từ chối. Duyệt HUY_VE: tạo giao dịch hoàn, hủy vé, nhả ghế, trừ điểm, đơn -> DA_HOAN_TIEN.
--     Duyệt DOI_SUAT: chỉ ghi DA_DUYET; API đổi suất tạo đơn mới (tiền 0đ chênh) và hủy vé cũ.
CREATE OR REPLACE FUNCTION fn_duyet_yeu_cau_huy(
    p_ma_yeu_cau bigint, p_ma_quan_ly bigint, p_dong_y boolean, p_ghi_chu text DEFAULT NULL
) RETURNS yeu_cau_huy_ve LANGUAGE plpgsql AS $$
DECLARE
    yc yeu_cau_huy_ve%ROWTYPE;
    d  don_dat_ve%ROWTYPE;
    gd_tt giao_dich_thanh_toan%ROWTYPE;
    v_rap smallint;
    v_ma_gd bigint;
BEGIN
    SELECT * INTO yc FROM yeu_cau_huy_ve WHERE ma_yeu_cau = p_ma_yeu_cau FOR UPDATE;
    IF NOT FOUND OR yc.trang_thai <> 'CHO_DUYET' THEN PERFORM fn_loi('YC_DA_XU_LY', 'Yêu cầu không tồn tại hoặc đã xử lý'); END IF;
    SELECT * INTO d FROM don_dat_ve WHERE ma_don = yc.ma_don FOR UPDATE;
    SELECT p.ma_rap INTO v_rap FROM suat_chieu s JOIN phong_chieu p USING (ma_phong) WHERE s.ma_suat = d.ma_suat;
    IF NOT fn_co_quyen(p_ma_quan_ly, 'hoan_ve:duyet') OR NOT fn_thuoc_rap(p_ma_quan_ly, v_rap) THEN
        PERFORM fn_loi('KHONG_CO_QUYEN', 'Chỉ quản lý của rạp này được duyệt');
    END IF;

    IF NOT p_dong_y THEN
        UPDATE yeu_cau_huy_ve SET trang_thai = 'TU_CHOI', ma_nguoi_duyet = p_ma_quan_ly, ngay_duyet = now(), ghi_chu_duyet = p_ghi_chu
         WHERE ma_yeu_cau = p_ma_yeu_cau RETURNING * INTO yc;
        RETURN yc;
    END IF;

    IF yc.loai_yeu_cau = 'DOI_SUAT' THEN
        UPDATE yeu_cau_huy_ve SET trang_thai = 'DA_DUYET', ma_nguoi_duyet = p_ma_quan_ly, ngay_duyet = now(), ghi_chu_duyet = p_ghi_chu
         WHERE ma_yeu_cau = p_ma_yeu_cau RETURNING * INTO yc;
        RETURN yc;
    END IF;

    IF EXISTS (SELECT 1 FROM ve_dien_tu WHERE ma_don = d.ma_don AND trang_thai = 'DA_SOAT') THEN
        PERFORM fn_loi('VE_DA_SU_DUNG', 'Đơn có vé đã sử dụng, không hoàn được');
    END IF;
    SELECT * INTO gd_tt FROM giao_dich_thanh_toan
     WHERE ma_don = d.ma_don AND loai_giao_dich = 'THANH_TOAN' AND trang_thai = 'THANH_CONG';

    INSERT INTO giao_dich_thanh_toan (ma_don, loai_giao_dich, ma_tham_chieu, phuong_thuc, so_tien, trang_thai, thoi_gian_xac_nhan, du_lieu_cong)
    VALUES (d.ma_don, 'HOAN_TIEN', 'HT-' || yc.so_yeu_cau, gd_tt.phuong_thuc, yc.tien_hoan, 'THANH_CONG', now(),
            jsonb_build_object('hoan_ve_giao_dich_goc', gd_tt.ma_tham_chieu))
    RETURNING ma_giao_dich INTO v_ma_gd;

    UPDATE ve_dien_tu SET trang_thai = 'DA_HUY' WHERE ma_don = d.ma_don AND trang_thai = 'CHUA_SU_DUNG';
    UPDATE ghe_theo_suat SET trang_thai = 'TRONG', ma_don_giu = NULL, han_giu_ghe = NULL
     WHERE ma_don_giu = d.ma_don AND trang_thai = 'DA_BAN';
    UPDATE don_dat_ve SET trang_thai = 'DA_HOAN_TIEN' WHERE ma_don = d.ma_don;

    IF d.diem_cong > 0 THEN
        INSERT INTO lich_su_diem (ma_nguoi_dung, ma_don, so_diem_thay_doi, ly_do) VALUES (d.ma_nguoi_dung, d.ma_don, -d.diem_cong, 'HOAN_VE');
    END IF;

    UPDATE yeu_cau_huy_ve SET trang_thai = 'DA_HOAN_TIEN', ma_giao_dich_hoan = v_ma_gd,
                              ma_nguoi_duyet = p_ma_quan_ly, ngay_duyet = now(), ghi_chu_duyet = p_ghi_chu
     WHERE ma_yeu_cau = p_ma_yeu_cau RETURNING * INTO yc;
    RETURN yc;
END $$;

-- B9. Kết ca: tổng hợp tiền và vé theo phương thức, so với tiền mặt kiểm đếm, chốt ca
--     p_bang_ke: {"500000":8,"200000":7,"100000":6,"50000":4,"20000":2}
CREATE OR REPLACE FUNCTION fn_chot_ca(p_ma_ca bigint, p_bang_ke jsonb, p_ghi_chu text DEFAULT NULL)
RETURNS ca_lam LANGUAGE plpgsql AS $$
DECLARE
    c ca_lam%ROWTYPE;
    v_kiem_dem int;
    v_tong jsonb;
    v_so_ve int; v_so_combo int; v_tong_thu int; v_tien_mat int; v_khac int;
BEGIN
    SELECT * INTO c FROM ca_lam WHERE ma_ca = p_ma_ca FOR UPDATE;
    IF NOT FOUND THEN PERFORM fn_loi('KHONG_TIM_THAY_CA', 'Không tìm thấy ca'); END IF;
    IF c.trang_thai = 'DA_CHOT' THEN PERFORM fn_loi('CA_DA_CHOT', 'Ca đã chốt'); END IF;

    -- Đơn quầy còn treo trong ca: hủy và nhả ghế
    UPDATE ghe_theo_suat SET trang_thai = 'TRONG', ma_don_giu = NULL, han_giu_ghe = NULL
     WHERE trang_thai = 'DANG_GIU' AND ma_don_giu IN (SELECT ma_don FROM don_dat_ve WHERE ma_ca = p_ma_ca AND trang_thai = 'CHO_THANH_TOAN');
    UPDATE don_dat_ve SET trang_thai = 'DA_HUY' WHERE ma_ca = p_ma_ca AND trang_thai = 'CHO_THANH_TOAN';

    SELECT coalesce(sum((k)::int * (v)::int), 0) INTO v_kiem_dem FROM jsonb_each_text(coalesce(p_bang_ke, '{}'::jsonb)) AS e(k, v);

    SELECT coalesce(jsonb_object_agg(phuong_thuc, jsonb_build_object('so_don', so_don, 'so_tien', so_tien)), '{}'::jsonb)
      INTO v_tong
      FROM (SELECT g.phuong_thuc, count(*) so_don, sum(g.so_tien) so_tien
              FROM giao_dich_thanh_toan g JOIN don_dat_ve d USING (ma_don)
             WHERE d.ma_ca = p_ma_ca AND g.loai_giao_dich = 'THANH_TOAN' AND g.trang_thai = 'THANH_CONG'
             GROUP BY g.phuong_thuc) t;

    SELECT count(*) INTO v_so_ve FROM ve_dien_tu v JOIN don_dat_ve d USING (ma_don) WHERE d.ma_ca = p_ma_ca;
    SELECT coalesce(sum(ct.so_luong),0) INTO v_so_combo FROM chi_tiet_combo ct JOIN don_dat_ve d USING (ma_don)
     WHERE d.ma_ca = p_ma_ca AND d.trang_thai IN ('DA_THANH_TOAN','DA_HOAN_TIEN');
    v_tien_mat := c.tien_dau_ca + coalesce((v_tong->'TIEN_MAT'->>'so_tien')::int, 0);
    SELECT coalesce(sum((value->>'so_tien')::int),0) INTO v_tong_thu FROM jsonb_each(v_tong);
    v_khac := v_tong_thu - coalesce((v_tong->'TIEN_MAT'->>'so_tien')::int, 0);

    IF v_kiem_dem <> v_tien_mat AND coalesce(trim(p_ghi_chu),'') = '' THEN
        PERFORM fn_loi('CAN_GHI_CHU_CHENH_LECH', format('Lệch %s đ, vui lòng ghi chú lý do', v_kiem_dem - v_tien_mat));
    END IF;

    UPDATE ca_lam SET
        so_ve_he_thong = v_so_ve, so_combo_he_thong = v_so_combo, tong_thu_he_thong = v_tong_thu,
        tien_mat_he_thong = v_tien_mat, khong_tien_mat_he_thong = v_khac, tong_hop_phuong_thuc = v_tong,
        bang_ke_tien_mat = p_bang_ke, tien_mat_kiem_dem = v_kiem_dem, chenh_lech = v_kiem_dem - v_tien_mat,
        ghi_chu_chenh_lech = p_ghi_chu, chot_ca_luc = now(), trang_thai = 'DA_CHOT'
     WHERE ma_ca = p_ma_ca RETURNING * INTO c;
    RETURN c;
END $$;

-- =====================================================================
-- C. VIEW cho giao diện và báo cáo
-- =====================================================================

-- C1. Sơ đồ ghế theo suất (trống / đang giữ / đã bán / bảo trì), ghế giữ quá hạn coi như trống
CREATE OR REPLACE VIEW v_so_do_ghe_suat AS
SELECT gs.ma_suat, gs.ma_ghe, g.ten_ghe, g.hang_ghe, g.so_ghe, g.loai_ghe, gs.gia_ban,
       CASE WHEN gs.trang_thai = 'DANG_GIU' AND gs.han_giu_ghe < now() THEN 'TRONG' ELSE gs.trang_thai END AS trang_thai,
       CASE WHEN gs.trang_thai = 'DANG_GIU' AND gs.han_giu_ghe >= now() THEN gs.ma_don_giu END AS ma_don_giu,
       CASE WHEN gs.trang_thai = 'DANG_GIU' AND gs.han_giu_ghe >= now() THEN gs.han_giu_ghe END AS han_giu_ghe
FROM ghe_theo_suat gs JOIN ghe g USING (ma_ghe);

-- C2. Lịch chiếu (trang chủ, đặt vé nhanh, admin lịch chiếu)
CREATE OR REPLACE VIEW v_lich_chieu AS
SELECT s.ma_suat, s.gio_bat_dau, s.gio_ket_thuc, s.trang_thai,
       s.gia_thuong, s.gia_vip, s.gia_sweetbox,
       p.ma_phim, p.ten_phim, p.slug, p.thoi_luong, p.phan_loai_tuoi,
       dd.ma_dinh_dang, dd.ky_hieu AS dinh_dang, dd.ten_dinh_dang,
       pc.ma_phong, pc.ten_phong, pc.loai_phong,
       r.ma_rap, r.ma_code AS ma_code_rap, r.ten_rap,
       (s.gio_bat_dau AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS ngay_chieu,
       count(gs.*) FILTER (WHERE gs.trang_thai <> 'BAO_TRI')              AS tong_ghe,
       count(gs.*) FILTER (WHERE gs.trang_thai = 'DA_BAN')                AS ghe_da_ban,
       count(gs.*) FILTER (WHERE gs.trang_thai = 'TRONG'
                              OR (gs.trang_thai = 'DANG_GIU' AND gs.han_giu_ghe < now())) AS ghe_trong
FROM suat_chieu s
JOIN phim p USING (ma_phim)
JOIN dinh_dang_chieu dd USING (ma_dinh_dang)
JOIN phong_chieu pc USING (ma_phong)
JOIN rap_chieu_phim r ON r.ma_rap = pc.ma_rap
LEFT JOIN ghe_theo_suat gs ON gs.ma_suat = s.ma_suat
GROUP BY s.ma_suat, p.ma_phim, dd.ma_dinh_dang, pc.ma_phong, r.ma_rap;

-- C3. Vé của tôi: mỗi đơn 1 dòng, chia nhóm Sắp chiếu / Đã xem / Đã hủy
CREATE OR REPLACE VIEW v_ve_cua_toi AS
SELECT d.ma_don, d.ma_dat_cho, d.so_don, d.ma_nguoi_dung, d.trang_thai AS trang_thai_don, d.tong_tien,
       s.ma_suat, s.gio_bat_dau, p.ten_phim, p.phan_loai_tuoi, dd.ten_dinh_dang, r.ten_rap, pc.ten_phong,
       string_agg(g.ten_ghe, ', ' ORDER BY g.hang_ghe, g.so_ghe) AS ds_ghe,
       count(v.ma_ve) AS so_ve,
       jsonb_agg(jsonb_build_object('so_ve', v.so_ve, 'ghe', g.ten_ghe, 'loai_ghe', v.loai_ghe,
                                    'ma_qr', v.ma_qr, 'trang_thai', v.trang_thai) ORDER BY g.hang_ghe, g.so_ghe) AS ve,
       (SELECT so_tien FROM giao_dich_thanh_toan h WHERE h.ma_don = d.ma_don AND h.loai_giao_dich = 'HOAN_TIEN' AND h.trang_thai = 'THANH_CONG') AS tien_da_hoan,
       (SELECT trang_thai FROM yeu_cau_huy_ve y WHERE y.ma_don = d.ma_don ORDER BY y.ngay_gui DESC LIMIT 1) AS trang_thai_yeu_cau_huy,
       CASE WHEN d.trang_thai = 'DA_HOAN_TIEN' THEN 'DA_HUY'
            WHEN s.gio_ket_thuc < now() OR bool_and(v.trang_thai = 'DA_SOAT') THEN 'DA_XEM'
            ELSE 'SAP_CHIEU' END AS nhom
FROM don_dat_ve d
JOIN ve_dien_tu v USING (ma_don)
JOIN ghe g ON g.ma_ghe = v.ma_ghe
JOIN suat_chieu s ON s.ma_suat = d.ma_suat
JOIN phim p ON p.ma_phim = s.ma_phim
JOIN dinh_dang_chieu dd ON dd.ma_dinh_dang = s.ma_dinh_dang
JOIN phong_chieu pc ON pc.ma_phong = s.ma_phong
JOIN rap_chieu_phim r ON r.ma_rap = pc.ma_rap
WHERE d.ma_nguoi_dung IS NOT NULL
GROUP BY d.ma_don, s.ma_suat, p.ma_phim, dd.ma_dinh_dang, r.ma_rap, pc.ma_phong;

-- C4. Doanh thu mỗi đơn (online + quầy), trừ tiền hoàn. Chỉ đơn DA_THANH_TOAN / DA_HOAN_TIEN.
CREATE OR REPLACE VIEW v_doanh_thu_don AS
SELECT d.ma_don, d.so_don, d.ma_dat_cho, d.kenh_ban, d.ma_ca,
       (d.ngay_thanh_toan AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS ngay_ban,
       (s.gio_bat_dau AT TIME ZONE 'Asia/Ho_Chi_Minh')::date     AS ngay_chieu,
       r.ma_rap, r.ten_rap, s.ma_suat, s.ma_phim, p.ten_phim, s.ma_dinh_dang, dd.ten_dinh_dang,
       tt.phuong_thuc,
       (SELECT count(*) FROM ve_dien_tu v WHERE v.ma_don = d.ma_don) AS so_ve,
       d.tien_ve, d.tien_combo, d.so_tien_giam, d.tong_tien,
       coalesce(h.so_tien, 0) AS tien_hoan,
       d.tong_tien - coalesce(h.so_tien, 0) AS doanh_thu_thuan,
       d.trang_thai
FROM don_dat_ve d
JOIN suat_chieu s ON s.ma_suat = d.ma_suat
JOIN phim p ON p.ma_phim = s.ma_phim
JOIN dinh_dang_chieu dd ON dd.ma_dinh_dang = s.ma_dinh_dang
JOIN phong_chieu pc ON pc.ma_phong = s.ma_phong
JOIN rap_chieu_phim r ON r.ma_rap = pc.ma_rap
LEFT JOIN giao_dich_thanh_toan tt ON tt.ma_don = d.ma_don AND tt.loai_giao_dich = 'THANH_TOAN' AND tt.trang_thai = 'THANH_CONG'
LEFT JOIN giao_dich_thanh_toan h  ON h.ma_don  = d.ma_don AND h.loai_giao_dich  = 'HOAN_TIEN'  AND h.trang_thai  = 'THANH_CONG'
WHERE d.trang_thai IN ('DA_THANH_TOAN','DA_HOAN_TIEN');

-- C5. Báo cáo doanh thu theo phim có bộ lọc (trang admin/doanh-thu.html)
CREATE OR REPLACE FUNCTION fn_bao_cao_doanh_thu(
    p_tu_ngay date, p_den_ngay date, p_ma_rap smallint DEFAULT NULL,
    p_ma_phim int DEFAULT NULL, p_ma_dinh_dang smallint DEFAULT NULL
) RETURNS TABLE (ma_phim int, ten_phim varchar, so_suat bigint, ve_ban bigint, ty_le_lap_day numeric,
                 dt_ve bigint, dt_combo bigint, giam_gia bigint, hoan_tien bigint, dt_thuan bigint)
LANGUAGE sql STABLE AS $$
    WITH suat AS (
        SELECT l.ma_suat, l.ma_phim, l.ten_phim, l.tong_ghe, l.ghe_da_ban
          FROM v_lich_chieu l
         WHERE l.ngay_chieu BETWEEN p_tu_ngay AND p_den_ngay AND l.trang_thai <> 'DA_HUY'
           AND (p_ma_rap IS NULL OR l.ma_rap = p_ma_rap)
           AND (p_ma_phim IS NULL OR l.ma_phim = p_ma_phim)
           AND (p_ma_dinh_dang IS NULL OR l.ma_dinh_dang = p_ma_dinh_dang)
    ), dt AS (
        SELECT v.ma_phim, sum(v.so_ve) FILTER (WHERE v.trang_thai = 'DA_THANH_TOAN') ve,
               sum(v.tien_ve) tv, sum(v.tien_combo) tc, sum(v.so_tien_giam) gg, sum(v.tien_hoan) th, sum(v.doanh_thu_thuan) tt
          FROM v_doanh_thu_don v WHERE v.ma_suat IN (SELECT ma_suat FROM suat)
         GROUP BY v.ma_phim
    )
    SELECT s.ma_phim, s.ten_phim, count(*), coalesce(max(dt.ve),0)::bigint,
           round(100.0 * sum(s.ghe_da_ban) / nullif(sum(s.tong_ghe),0), 1),
           coalesce(max(dt.tv),0)::bigint, coalesce(max(dt.tc),0)::bigint, coalesce(max(dt.gg),0)::bigint,
           coalesce(max(dt.th),0)::bigint, coalesce(max(dt.tt),0)::bigint
      FROM suat s LEFT JOIN dt ON dt.ma_phim = s.ma_phim
     GROUP BY s.ma_phim, s.ten_phim
     ORDER BY 10 DESC
$$;

-- C6. Đối soát ca đang mở (trang staff/ca-truc.html, trước khi bấm chốt)
CREATE OR REPLACE VIEW v_doi_soat_ca AS
SELECT c.ma_ca, c.so_bien_ban, c.ma_nhan_vien, c.ma_rap, c.quay, c.ten_ca, c.trang_thai, c.tien_dau_ca,
       count(DISTINCT v.ma_ve) AS so_ve,
       coalesce((SELECT sum(ct.so_luong) FROM chi_tiet_combo ct JOIN don_dat_ve d2 USING (ma_don)
                  WHERE d2.ma_ca = c.ma_ca AND d2.trang_thai IN ('DA_THANH_TOAN','DA_HOAN_TIEN')), 0) AS so_combo,
       coalesce((SELECT sum(g.so_tien) FROM giao_dich_thanh_toan g JOIN don_dat_ve d3 USING (ma_don)
                  WHERE d3.ma_ca = c.ma_ca AND g.loai_giao_dich = 'THANH_TOAN' AND g.trang_thai = 'THANH_CONG'), 0) AS tong_thu,
       c.tien_dau_ca + coalesce((SELECT sum(g.so_tien) FROM giao_dich_thanh_toan g JOIN don_dat_ve d4 USING (ma_don)
                  WHERE d4.ma_ca = c.ma_ca AND g.phuong_thuc = 'TIEN_MAT' AND g.loai_giao_dich = 'THANH_TOAN' AND g.trang_thai = 'THANH_CONG'), 0) AS tien_mat_trong_ket
FROM ca_lam c
LEFT JOIN don_dat_ve d ON d.ma_ca = c.ma_ca
LEFT JOIN ve_dien_tu v ON v.ma_don = d.ma_don
GROUP BY c.ma_ca;
