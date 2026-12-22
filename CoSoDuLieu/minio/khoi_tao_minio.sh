#!/bin/sh
# Tạo bucket MinIO và đẩy ảnh mẫu. object_key phải khớp bảng tep_tin trong db/seeds/dev_seed.sql.
set -e
until mc alias set xitrum http://minio:9000 "$MINIO_USER" "$MINIO_PASSWORD" >/dev/null 2>&1; do
  echo "Đang chờ MinIO khởi động..."; sleep 2
done

mc mb --ignore-existing xitrum/xitrum-media     # công khai: poster, banner, ảnh combo
mc mb --ignore-existing xitrum/xitrum-private   # riêng tư: ảnh khiếu nại, ảnh đại diện, ảnh QR (cấp presigned URL)
mc anonymous set download xitrum/xitrum-media

day_len() {  # day_len <file trong /anh> <object_key>
  if [ -f "/anh/$1" ]; then mc cp --quiet "/anh/$1" "xitrum/xitrum-media/$2"; else echo "Thiếu /anh/$1, bỏ qua"; fi
}
day_len poster-hanh-tinh-cat.png        phim/poster-hanh-tinh-cat.png
day_len poster-mua-dong-ha-noi-1946.png phim/poster-mua-dong-ha-noi-1946.png
day_len poster-mat-ma-dem-mua.png       phim/poster-mat-ma-dem-mua.png
day_len poster-khu-vuon-den-long.png    phim/poster-khu-vuon-den-long.png
day_len banner-hanh-tinh-cat.png        phim/banner-hanh-tinh-cat.png
day_len combo-couple.png                combo/combo-couple.png
day_len combo-solo.png                  combo/combo-solo.png
day_len snack-bap-caramel.png           combo/snack-bap-caramel.png
day_len drink-tra-dao-cam-sa.png        combo/drink-tra-dao-cam-sa.png
day_len cinema-imax-laser.png           rap/cinema-imax-laser.png

echo "MinIO sẵn sàng. Ví dụ: http://localhost:9000/xitrum-media/phim/poster-hanh-tinh-cat.png"
