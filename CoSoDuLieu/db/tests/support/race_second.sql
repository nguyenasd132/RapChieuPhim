BEGIN;
SET LOCAL timezone = 'Asia/Ho_Chi_Minh';
SET LOCAL statement_timeout = '20s';
\ir clock_session.sql
SELECT ma_don FROM fn_tao_don('ONLINE', :screening, ARRAY[:seat],
    p_session_id => 'test-race-second', p_guest_phone => '0900000002');
COMMIT;
