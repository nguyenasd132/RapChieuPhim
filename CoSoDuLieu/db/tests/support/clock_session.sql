\if :{?test_as_of}
SELECT set_config('xitrum.test_clock_offset', (:'test_as_of'::timestamptz - pg_catalog.now())::text, true) AS clock_offset \gset
SET LOCAL search_path = xitrum_test_clock, pg_catalog, public;
\endif
