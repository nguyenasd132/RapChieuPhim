#!/bin/sh
# Tạo bucket trên kho S3 (RustFS) và đẩy ảnh mẫu.
# object_key phải khớp bảng tep_tin trong db/seeds/dev_seed.sql.
set -e
S3="aws --endpoint-url $S3_ENDPOINT s3"
API="aws --endpoint-url $S3_ENDPOINT s3api"

until $S3 ls >/dev/null 2>&1; do echo "Đang chờ kho S3 khởi động..."; sleep 2; done

for b in xitrum-media xitrum-private; do
  $API head-bucket --bucket "$b" >/dev/null 2>&1 || $S3 mb "s3://$b"
done

# xitrum-media: ai cũng đọc được (poster, banner, ảnh combo). xitrum-private: chỉ qua presigned URL.
$API put-bucket-policy --bucket xitrum-media --policy '{
  "Version":"2012-10-17",
  "Statement":[{"Effect":"Allow","Principal":{"AWS":["*"]},"Action":["s3:GetObject"],"Resource":["arn:aws:s3:::xitrum-media/*"]}]
}'

day_len() {  # day_len <file trong /anh> <object_key>
  if [ -f "/anh/$1" ]; then $S3 cp --only-show-errors --content-type image/png "/anh/$1" "s3://xitrum-media/$2"; else echo "Thiếu /anh/$1, bỏ qua"; fi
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

$S3 ls --recursive s3://xitrum-media
echo "Kho S3 sẵn sàng. Ví dụ: http://localhost:9000/xitrum-media/phim/poster-hanh-tinh-cat.png"
