# Tích hợp nghiệp vụ nhân viên XiTrum

## Phạm vi đã triển khai

- Backend đang chạy trong `Backend/tv2.ts` (repo không có `GiaoDien/server/tv2.ts` như mô tả trong yêu cầu).
- Thêm `Backend/src/services/staff.operations.ts` và mở rộng `Backend/src/routes/staff.routes.ts`.
- Định tuyến toàn bộ `/api/tv2/staff/*` qua kiểm tra session; các nghiệp vụ mới kiểm tra role `NHAN_VIEN_BAN_VE`, `fn_co_quyen` và phạm vi rạp bằng `fn_thuoc_rap`.
- Các thao tác ghi dùng transaction và `transaction()` hiện tại, hàm này đặt `xitrum.actor_id` ở transaction-local scope.
- Thêm `GiaoDien/assets/staff-operations.ts` vào `tsconfig.staff.json`; bundle được sinh tại `GiaoDien/assets/staff-check-in.js`.
- Ba trang nhân viên nạp bundle mới. Màn hình nghiệp vụ được dựng bằng các class Tailwind/design token sẵn có; thông tin tên nhân viên/rạp được lấy từ session và phân công thay vì tên mẫu.

## API mới

| Method | Endpoint | Chức năng |
|---|---|---|
| GET | `/api/tv2/staff/shift/current` | Ca đang mở, nhân viên và rạp |
| POST | `/api/tv2/staff/shift/open` | Mở ca |
| GET | `/api/tv2/staff/shift/reconcile` | Đối soát ca và tổng hợp phương thức thanh toán |
| POST | `/api/tv2/staff/shift/close` | Chốt ca qua `fn_chot_ca` |
| GET | `/api/tv2/staff/pos/screenings` | Suất chiếu mở bán tại rạp |
| GET | `/api/tv2/staff/pos/seats?screening=<id>` | Ghế, trạng thái và giá theo loại vé |
| GET | `/api/tv2/staff/pos/products` | Sản phẩm/combo đang bán |
| POST | `/api/tv2/staff/pos/orders` | Tạo đơn tại quầy bằng `fn_tao_don` |
| POST | `/api/tv2/staff/pos/pay` | Thanh toán bằng `fn_xac_nhan_thanh_toan` |
| GET | `/api/tv2/staff/combos` | Hàng đợi combo, lọc trạng thái/tìm mã |
| POST | `/api/tv2/staff/combos/claim` | Ghi nhận giao món |
| POST | `/api/tv2/staff/verify-ticket` | Xác thực giấy tờ vé ưu đãi qua `fn_xac_thuc_ve` |

Hai endpoint soát vé hiện có (`/staff/lookup`, `/staff/check-in`) được giữ nguyên; bổ sung `/staff/verify-ticket` cho trạng thái `CAN_XAC_THUC`. Script check-in có guard để không chạy trên ba trang nghiệp vụ mới.

## Kiểm tra đã thực hiện

- `tsc --project tsconfig.staff.json`: PASS.
- `node --check assets/staff-check-in.js`: PASS.
- Kiểm tra TypeScript backend với Node type definitions sẵn có và declaration stub tạm cho package `pg`/`qrcode`: PASS.
- Chưa thể xác nhận `npm run build` hoàn chỉnh: quá trình `npm ci` trong môi trường thực thi bị timeout khi tải/cài dependency, khiến các package trong `node_modules` không đầy đủ.
- Chưa chạy smoke test API/DB: môi trường hiện tại không có PostgreSQL client/server hoặc Docker khả dụng. Cần chạy trên DB đã áp dụng migrations V001–V007 và `dev_seed.sql`.

## Lưu ý về schema đối soát

`fn_chot_ca(ma_ca, bang_ke_jsonb, ghi_chu)` chỉ nhận bảng kê mệnh giá tiền mặt; phần không tiền mặt được hàm tự tổng hợp từ giao dịch. Giao diện có trường nhập số tiền không tiền mặt thực tế để đối chiếu và yêu cầu ghi chú nếu lệch, nhưng schema/hàm hiện tại không có tham số riêng để lưu số thực đếm không tiền mặt như một trường số độc lập. Thông tin lệch này được đưa vào ghi chú chốt ca.
