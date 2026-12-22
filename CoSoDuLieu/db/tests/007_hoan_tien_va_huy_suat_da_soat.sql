\set ON_ERROR_STOP on
BEGIN;
SET LOCAL timezone = 'Asia/Ho_Chi_Minh';
SET LOCAL plpgsql.check_asserts = on;
\ir support/clock.sql
\ir support/fixtures.sql

DO $hoan_tien_khi_thieu_diem$
DECLARE
    suat_id bigint := pg_temp.suat_mau('Test 007 hoàn khi thiếu điểm', now() + interval '3 days');
    quan_ly bigint := (SELECT ma_nguoi_dung FROM nguoi_dung WHERE email='quanly.q1@xitrum.vn');
    khach bigint;
    don don_dat_ve;
    yeu_cau yeu_cau_huy_ve;
    khoan_hoan refunds;
    ghi_nhan jsonb;
    so_du_con_lai int;
BEGIN
    FOREACH so_du_con_lai IN ARRAY ARRAY[0, 1] LOOP
        INSERT INTO nguoi_dung(ma_vai_tro,ho_ten,email,ma_the_tv)
        VALUES('KHACH_HANG','Khách kiểm thử hoàn điểm',
            format('test-007-diem-%s@example.invalid',so_du_con_lai), 'XT-TEST-007-'||so_du_con_lai)
        RETURNING ma_nguoi_dung INTO khach;
        don := fn_tao_don('ONLINE',suat_id,pg_temp.ghe_trong(suat_id,1),khach);
        ASSERT fn_xac_nhan_thanh_toan(don.ma_don,'TEST-007-DIEM-'||so_du_con_lai,'MOMO','THANH_CONG')
            ->>'ket_qua'='THANH_CONG';
        SELECT * INTO STRICT don FROM don_dat_ve WHERE ma_don=don.ma_don;
        ASSERT don.diem_cong > so_du_con_lai, 'Fixture phải có điểm để tiêu';
        INSERT INTO lich_su_diem(ma_nguoi_dung,so_diem_thay_doi,ly_do)
        VALUES(khach,so_du_con_lai-don.diem_cong,'DOI_QUA');
        ASSERT (SELECT diem_tich_luy FROM nguoi_dung WHERE ma_nguoi_dung=khach)=so_du_con_lai;

        yeu_cau := fn_gui_yeu_cau_huy(don.ma_don,khach,'HUY_VE','Test hoàn khi thiếu điểm');
        PERFORM fn_duyet_yeu_cau_huy(yeu_cau.ma_yeu_cau,quan_ly,true);
        SELECT * INTO STRICT khoan_hoan FROM refunds WHERE booking_id=don.ma_don;
        ASSERT khoan_hoan.status='REQUESTED';
        ASSERT (SELECT doanh_thu_thuan FROM v_doanh_thu_don WHERE ma_don=don.ma_don)=don.tong_tien;

        khoan_hoan := fn_cap_nhat_hoan(khoan_hoan.id,'DONE','TEST-007-HOAN-'||so_du_con_lai);
        ASSERT khoan_hoan.status='DONE' AND khoan_hoan.amount=don.tong_tien;
        ASSERT (SELECT trang_thai FROM don_dat_ve WHERE ma_don=don.ma_don)='DA_HOAN_TIEN';
        ASSERT (SELECT trang_thai FROM yeu_cau_huy_ve WHERE ma_yeu_cau=yeu_cau.ma_yeu_cau)='DA_HOAN_TIEN';
        ASSERT (SELECT doanh_thu_thuan FROM v_doanh_thu_don WHERE ma_don=don.ma_don)=0;
        ASSERT (SELECT diem_tich_luy FROM nguoi_dung WHERE ma_nguoi_dung=khach)=0;
        ASSERT (SELECT coalesce(sum(so_diem_thay_doi),0) FROM lich_su_diem
            WHERE ma_don=don.ma_don AND ly_do='HOAN_VE')=-so_du_con_lai;
        SELECT new_value INTO STRICT ghi_nhan FROM audit_logs
        WHERE action='THIEU_DIEM_KHI_HOAN' AND entity_type='don_dat_ve' AND entity_id=don.ma_don;
        ASSERT (ghi_nhan->>'diem_can_thu_hoi')::int=don.diem_cong
            AND (ghi_nhan->>'diem_da_thu_hoi')::int=so_du_con_lai
            AND (ghi_nhan->>'diem_thieu')::int=don.diem_cong-so_du_con_lai;

        -- Điểm cộng lần sau vẫn dùng được và lệnh DONE lặp không thu thêm.
        INSERT INTO lich_su_diem(ma_nguoi_dung,so_diem_thay_doi,ly_do) VALUES(khach,2,'DIEU_CHINH');
        PERFORM fn_cap_nhat_hoan(khoan_hoan.id,'DONE','TEST-007-HOAN-'||so_du_con_lai);
        ASSERT (SELECT diem_tich_luy FROM nguoi_dung WHERE ma_nguoi_dung=khach)=2;
        ASSERT (SELECT count(*) FROM audit_logs
            WHERE action='THIEU_DIEM_KHI_HOAN' AND entity_type='don_dat_ve' AND entity_id=don.ma_don)=1;
        ASSERT (SELECT count(*) FROM giao_dich_thanh_toan
            WHERE ma_don=don.ma_don AND loai_giao_dich='HOAN_TIEN')=1;
    END LOOP;
END $hoan_tien_khi_thieu_diem$;

DO $huy_suat_co_ve_da_soat$
DECLARE
    suat_id bigint := pg_temp.suat_mau('Test 007 hủy suất',now() + interval '25 minutes');
    ca ca_lam := pg_temp.ca_mau('test-007-soat');
    quan_ly bigint := (SELECT ma_nguoi_dung FROM nguoi_dung WHERE email='quanly.q1@xitrum.vn');
    quan_ly_khac_rap bigint := (SELECT ma_nguoi_dung FROM nguoi_dung WHERE email='quanly.q7@xitrum.vn');
    khach bigint := (SELECT ma_nguoi_dung FROM nguoi_dung WHERE email='khach.demo@example.com');
    don don_dat_ve;
    don_khac don_dat_ve;
    ve_da_soat ve_dien_tu;
    ve_chua_soat ve_dien_tu;
    khoan_hoan refunds;
    loai_loi text;
BEGIN
    don := fn_tao_don('ONLINE',suat_id,pg_temp.ghe_trong(suat_id,2),khach);
    ASSERT fn_xac_nhan_thanh_toan(don.ma_don,'TEST-007-SOAT','MOMO','THANH_CONG')->>'ket_qua'='THANH_CONG';
    don_khac := fn_tao_don('ONLINE',suat_id,pg_temp.ghe_trong(suat_id,1),
        p_session_id=>'test-007-khach-le',p_guest_phone=>'0900000007');
    ASSERT fn_xac_nhan_thanh_toan(don_khac.ma_don,'TEST-007-KHACH-LE','MOMO','THANH_CONG')->>'ket_qua'='THANH_CONG';

    SELECT * INTO STRICT ve_da_soat FROM ve_dien_tu WHERE ma_don=don.ma_don ORDER BY ma_ve LIMIT 1;
    SELECT * INTO STRICT ve_chua_soat FROM ve_dien_tu WHERE ma_don=don.ma_don AND ma_ve<>ve_da_soat.ma_ve;
    ASSERT (fn_soat_ve(ve_da_soat.ma_qr::text,ca.ma_nhan_vien,suat_id)->>'hop_le')::boolean;
    SELECT * INTO STRICT ve_da_soat FROM ve_dien_tu WHERE ma_ve=ve_da_soat.ma_ve;

    -- Bỏ qua điều kiện thời gian trong fixture để kiểm tra đúng lý do từ chối.
    UPDATE cau_hinh_he_thong SET gia_tri=jsonb_set(gia_tri,'{truoc_gio_chieu_phut}','0')
    WHERE khoa='hoan_ve';
    BEGIN
        PERFORM fn_gui_yeu_cau_huy(don.ma_don,khach,'HUY_VE','Đơn có vé đã soát');
        RAISE EXCEPTION 'Khách gửi được yêu cầu hủy cho vé đã soát';
    EXCEPTION WHEN SQLSTATE 'P0001' THEN
        GET STACKED DIAGNOSTICS loai_loi=PG_EXCEPTION_DETAIL;
        ASSERT loai_loi='VE_DA_SU_DUNG';
    END;
    BEGIN
        PERFORM fn_huy_suat(suat_id,quan_ly_khac_rap,'Ngoài phạm vi rạp');
        RAISE EXCEPTION 'Quản lý rạp khác hủy được suất';
    EXCEPTION WHEN SQLSTATE 'P0001' THEN
        GET STACKED DIAGNOSTICS loai_loi=PG_EXCEPTION_DETAIL;
        ASSERT loai_loi='KHONG_THE_HUY_SUAT';
    END;

    PERFORM fn_huy_suat(suat_id,quan_ly,'Sự cố phòng chiếu');
    ASSERT (SELECT trang_thai FROM suat_chieu WHERE ma_suat=suat_id)='DA_HUY';
    ASSERT (SELECT count(*) FROM refunds WHERE booking_id IN (don.ma_don,don_khac.ma_don)
        AND reason_code='SHOWTIME_CANCELLED' AND status='REQUESTED')=2;
    ASSERT EXISTS (SELECT FROM refunds WHERE booking_id=don_khac.ma_don AND amount=don_khac.tong_tien);
    ASSERT EXISTS (SELECT FROM ve_dien_tu WHERE ma_ve=ve_da_soat.ma_ve AND trang_thai='DA_SOAT'
        AND thoi_gian_soat=ve_da_soat.thoi_gian_soat AND ma_nguoi_soat=ca.ma_nhan_vien);
    ASSERT (SELECT trang_thai FROM ve_dien_tu WHERE ma_ve=ve_chua_soat.ma_ve)='DA_HUY';
    ASSERT (SELECT trang_thai FROM ve_dien_tu WHERE ma_don=don_khac.ma_don)='DA_HUY';
    ASSERT NOT (fn_soat_ve(ve_chua_soat.ma_qr::text,ca.ma_nhan_vien,suat_id)->>'hop_le')::boolean;
    ASSERT NOT EXISTS (SELECT FROM ghe_theo_suat WHERE ma_suat=suat_id AND ma_don_giu IS NOT NULL);
    BEGIN
        PERFORM fn_tao_don('ONLINE',suat_id,ARRAY[ve_chua_soat.ma_ghe],khach);
        RAISE EXCEPTION 'Suất đã hủy vẫn nhận đơn mới';
    EXCEPTION WHEN SQLSTATE 'P0001' THEN
        GET STACKED DIAGNOSTICS loai_loi=PG_EXCEPTION_DETAIL;
        ASSERT loai_loi='SUAT_KHONG_MO_BAN';
    END;

    SELECT * INTO STRICT khoan_hoan FROM refunds WHERE booking_id=don.ma_don;
    ASSERT khoan_hoan.amount=don.tong_tien;
    ASSERT (SELECT trang_thai FROM don_dat_ve WHERE ma_don=don.ma_don)='DA_THANH_TOAN';
    PERFORM fn_cap_nhat_hoan(khoan_hoan.id,'DONE','TEST-007-HOAN-SUAT');
    ASSERT (SELECT trang_thai FROM don_dat_ve WHERE ma_don=don.ma_don)='DA_HOAN_TIEN';
    ASSERT (SELECT doanh_thu_thuan FROM v_doanh_thu_don WHERE ma_don=don.ma_don)=0;
    ASSERT (SELECT trang_thai FROM ve_dien_tu WHERE ma_ve=ve_da_soat.ma_ve)='DA_SOAT';
END $huy_suat_co_ve_da_soat$;

ROLLBACK;
\echo 'PASS 007: hoàn tiền khi thiếu điểm và hủy suất có vé đã soát'
