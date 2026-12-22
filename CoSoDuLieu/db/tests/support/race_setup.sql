BEGIN;
SET LOCAL timezone = 'Asia/Ho_Chi_Minh';
SET LOCAL plpgsql.check_asserts = on;
\ir clock.sql
\ir fixtures.sql

SELECT pg_temp.suat_mau('Test đồng thời', now() + interval '2 days') AS screening \gset
SELECT :screening, (pg_temp.ghe_trong(:screening, 1))[1];
COMMIT;
