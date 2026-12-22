BEGIN;
SET LOCAL timezone = 'Asia/Ho_Chi_Minh';
SET LOCAL statement_timeout = '20s';
\ir clock_session.sql
SELECT ma_don FROM fn_tao_don('ONLINE', :screening, ARRAY[:seat],
    p_session_id => 'test-race-first', p_guest_phone => '0900000001');
\! cmd /c "type nul > \"%RACE_DIR:\=\\%\\ready\""

-- Chỉ commit sau khi PostgreSQL xác nhận phiên hai đang bị chính phiên này chặn.
DO $$
DECLARE
    deadline timestamptz := pg_catalog.clock_timestamp() + interval '10 seconds';
BEGIN
    LOOP
        PERFORM pg_stat_clear_snapshot();
        EXIT WHEN EXISTS (
            SELECT FROM pg_stat_activity
            WHERE application_name = 'xitrum-race-second'
              AND pg_backend_pid() = ANY(pg_blocking_pids(pid))
        );
        IF pg_catalog.clock_timestamp() >= deadline THEN
            RAISE EXCEPTION 'Phiên thứ hai chưa chờ khóa của phiên thứ nhất';
        END IF;
        PERFORM pg_sleep(0.05);
    END LOOP;
END $$;
COMMIT;
