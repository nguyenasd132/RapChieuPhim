#!/bin/sh
set -eu

race_dir=$(mktemp -d)
source_url=$DATABASE_URL
race_db="xitrum_race_${race_dir##*.}"
# mktemp tạo hậu tố ngẫu nhiên. Chỉ nội suy mã định danh SQL hợp lệ.
case "$race_db" in
    *[!a-zA-Z0-9_]*) echo 'Tên CSDL kiểm thử không hợp lệ' >&2; exit 1 ;;
esac
export RACE_DIR=$race_dir
created=no
first_pid=

cleanup() {
    status=$?
    trap - EXIT
    if [ -n "$first_pid" ]; then
        kill "$first_pid" 2>/dev/null || true
        wait "$first_pid" 2>/dev/null || true
    fi
    if [ "$created" = yes ]; then
        psql -X -v ON_ERROR_STOP=1 "$source_url" -q -c "DROP DATABASE \"$race_db\" WITH (FORCE)" || status=1
    fi
    rm -f "$race_dir/first.log" "$race_dir/second.log" "$race_dir/ready"
    rmdir "$race_dir" || status=1
    exit "$status"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

race_psql() {
    if [ -n "${TEST_AS_OF:-}" ]; then
        set -- -v "test_as_of=$TEST_AS_OF" "$@"
    fi
    psql -X -v ON_ERROR_STOP=1 "$DATABASE_URL" "$@"
}

url_base=${source_url%%\?*}
url_suffix=${source_url#"$url_base"}
url_authority=${url_base#*://}
url_authority=${url_authority%%/*}
DATABASE_URL="${url_base%%://*}://$url_authority/$race_db$url_suffix"
export DATABASE_URL
psql -X -v ON_ERROR_STOP=1 "$source_url" -q -c "CREATE DATABASE \"$race_db\""
created=yes
sh run.sh migrate
sh run.sh seed >"$race_dir/first.log" 2>&1 || { cat "$race_dir/first.log" >&2; exit 1; }

ids=$(race_psql -qAt -F ' ' -f tests/support/race_setup.sql)
read -r screening seat <<EOF
$ids
EOF

PGAPPNAME=xitrum-race-first race_psql -q -v "screening=$screening" -v "seat=$seat" \
    -f tests/support/race_first.sql >"$race_dir/first.log" 2>&1 &
first_pid=$!

attempt=0
until [ -f "$race_dir/ready" ]; do
    if [ "$attempt" -ge 100 ] || ! kill -0 "$first_pid" 2>/dev/null; then
        echo 'Phiên thứ nhất chưa giữ được ghế' >&2
        cat "$race_dir/first.log" >&2
        exit 1
    fi
    attempt=$((attempt + 1))
    sleep 0.1
done

second_status=0
PGAPPNAME=xitrum-race-second race_psql -q -v "screening=$screening" -v "seat=$seat" \
    -f tests/support/race_second.sql >"$race_dir/second.log" 2>&1 || second_status=$?
first_status=0
wait "$first_pid" || first_status=$?
first_pid=
if [ "$first_status" -ne 0 ] || [ "$second_status" -ne 3 ] || ! grep -q 'ERROR:.*GHE_DA_CO_NGUOI_GIU:' "$race_dir/second.log"; then
    cat "$race_dir/first.log" "$race_dir/second.log" >&2
    echo 'Tranh ghế thất bại: cần đúng một phiên thành công và một phiên nhận lỗi nghiệp vụ giữ ghế' >&2
    exit 1
fi

race_psql -q -v "screening=$screening" -v "seat=$seat" -f tests/support/race_verify.sql
echo 'PASS đồng thời: phiên thứ hai chờ khóa và chỉ phiên thứ nhất giữ được ghế'
