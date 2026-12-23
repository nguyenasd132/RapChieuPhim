#!/bin/sh
set -eu

cd "$(dirname "$0")"

case ${1:-} in
    reset|migrate|seed|test) ;;
    *)
        echo "Usage: sh db/run.sh {reset|migrate|seed|test}" >&2
        exit 2
        ;;
esac

: "${DATABASE_URL:?Set DATABASE_URL to the PostgreSQL development database}"

psql_db() {
    if [ -n "${TEST_AS_OF:-}" ]; then
        set -- -v "test_as_of=$TEST_AS_OF" "$@"
    fi
    psql -X -v ON_ERROR_STOP=1 "$DATABASE_URL" "$@"
}

case "$1" in
    reset)
        dbmate drop
        dbmate create
        ;;
    migrate)
        # dbmate đọc tiền tố số. Kho mã giữ quy ước V001__, V002__.
        staged=$(mktemp -d)
        trap 'rm -rf -- "$staged"' EXIT
        for migration in migrations/V[0-9]*__*.sql; do
            if [ ! -f "$migration" ]; then
                echo "No versioned migrations found" >&2
                exit 1
            fi
            filename=${migration##*/}
            cp "$migration" "$staged/${filename#V}"
        done
        dbmate --migration-lock --no-dump-schema --migrations-dir "$staged" migrate
        ;;
    seed)
        psql_db -f seeds/dev_seed.sql
        ;;
    test)
        psql_db \
            -f tests/001_luong_dat_ve.sql \
            -f tests/002_thanh_toan_hoan_tien.sql \
            -f tests/003_xac_thuc_va_gia_ve.sql \
            -f tests/004_hang_thanh_vien.sql \
            -f tests/005_hieu_nang.sql \
            -f tests/006_quy_uoc_dat_ten.sql \
            -f tests/007_hoan_tien_va_huy_suat_da_soat.sql \
            -f tests/008_tv3_quay_bap_nuoc.sql
        sh tests/concurrent_booking.sh
        ;;
esac
