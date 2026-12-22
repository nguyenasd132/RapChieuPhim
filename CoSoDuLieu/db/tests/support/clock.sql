-- Gọi trong transaction của seed hoặc test. Schema chỉ tồn tại trong lần chạy giả lập.
\if :{?test_as_of}
CREATE SCHEMA xitrum_test_clock;

CREATE FUNCTION xitrum_test_clock.now() RETURNS timestamptz LANGUAGE sql STABLE AS $$
    SELECT pg_catalog.now() + current_setting('xitrum.test_clock_offset')::interval
$$;
CREATE FUNCTION xitrum_test_clock.statement_timestamp() RETURNS timestamptz LANGUAGE sql STABLE AS $$
    SELECT pg_catalog.statement_timestamp() + current_setting('xitrum.test_clock_offset')::interval
$$;
CREATE FUNCTION xitrum_test_clock.clock_timestamp() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$
    SELECT pg_catalog.clock_timestamp() + current_setting('xitrum.test_clock_offset')::interval
$$;

\ir clock_session.sql
\endif
