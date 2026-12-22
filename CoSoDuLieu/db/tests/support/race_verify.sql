SET plpgsql.check_asserts = on;
SELECT set_config('xitrum.race_screening', :'screening', false) AS screening \gset
SELECT set_config('xitrum.race_seat', :'seat', false) AS seat \gset

DO $$
DECLARE
    suat_id bigint := current_setting('xitrum.race_screening')::bigint;
    ghe_id int := current_setting('xitrum.race_seat')::int;
BEGIN
    ASSERT (SELECT count(*) FROM don_dat_ve WHERE ma_suat = suat_id) = 1, 'Chỉ có một đơn';
    ASSERT EXISTS (
        SELECT FROM don_dat_ve d JOIN ghe_theo_suat g ON g.ma_don_giu = d.ma_don
        WHERE d.ma_suat = suat_id AND g.ma_suat = suat_id AND g.ma_ghe = ghe_id
          AND d.session_id = 'test-race-first' AND d.trang_thai = 'CHO_THANH_TOAN'
          AND g.trang_thai = 'DANG_GIU'
    ), 'Ghế phải thuộc đơn đầu tiên';
END $$;
