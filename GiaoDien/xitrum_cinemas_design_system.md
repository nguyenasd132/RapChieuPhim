---
name: "XiTrum Cinemas — Modern Blue Cinema"
description: "Hệ thống thiết kế hiện đại, trẻ trung với sắc xanh dương chủ đạo cho nền tảng đặt vé và quản lý rạp chiếu phim XiTrum Cinemas."
---

## Overview

XiTrum Cinemas mang đến trải nghiệm đặt vé xem phim trực tuyến trẻ trung, trực quan theo phong cách các nền tảng giải trí và rạp chiếu hiện đại như Galaxy Cinema và Netflix. Giao diện tập trung vào áp phích phim kích thước lớn, bộ đặt vé nhanh ngay dưới banner nổi bật và lưới phim trực quan thay vì các thẻ dạng bài viết nhiều chữ.

Phong cách chủ đạo là **Modern Blue Cinema**: sắc xanh dương cobalt nổi bật trên nền sáng thoáng đãng, kết hợp các phân khu banner tối giàu tính điện ảnh và kiểu chữ sans-serif hình học sắc nét.

## Colors

Bảng màu sử dụng sắc xanh dương (**Cobalt Blue**) làm màu chủ đạo cho các nút đặt vé, trạng thái đang chọn và điểm nhấn thương hiệu, kết hợp sắc hổ phách (**Amber**) cho nhãn suất chiếu đặc biệt (IMAX, 4DX) và đánh giá sao.

- **Primary:** Dùng cho nút đặt vé chính, suất chiếu đang chọn, trạng thái kích hoạt và liên kết điều hướng quan trọng.
- **Tertiary / Accent:** Dùng cho huy hiệu suất chiếu đặc biệt, đánh giá sao và thông báo nổi bật.
- **Surface & Containers:** Phân tầng độ sâu từ nền trang `#F7F9FB` đến thẻ nội dung `#FFFFFF` và thanh đặt vé nhanh `#F2F4F6`, kết hợp nền tối `#0B0F10` cho banner phim nổi bật.
- **Semantic:** Chỉ dùng `success`, `warning`, `error` để biểu thị trạng thái ghế, thanh toán hoặc cảnh báo vận hành.

```yaml
colors:
  accent: "#FACC15"
  promo-pink: "#EC4899"
  promo-cyan: "#22D3EE"
  success: "#15803D"
  warning: "#B45309"
  info: "#0369A1"
  light:
    primary: "#004AC6"
    on-primary: "#FFFFFF"
    primary-container: "#2563EB"
    on-primary-container: "#EEEFFF"
    secondary: "#712AE2"
    on-secondary: "#FFFFFF"
    secondary-container: "#8A4CFC"
    on-secondary-container: "#FFFBFF"
    tertiary: "#784B00"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#996100"
    on-tertiary-container: "#FFEEDD"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    background: "#F8F9FF"
    on-background: "#181C21"
    surface: "#F8F9FF"
    surface-dim: "#D7DAE2"
    surface-bright: "#F8F9FF"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F1F3FB"
    surface-container: "#EBEEF6"
    surface-container-high: "#E6E8F0"
    surface-container-highest: "#E0E2EA"
    on-surface: "#181C21"
    surface-variant: "#DFE1F4"
    on-surface-variant: "#434655"
    outline: "#737686"
    outline-variant: "#C3C6D7"
    inverse-surface: "#2D3137"
    inverse-on-surface: "#EEF0F8"
    inverse-primary: "#B4C5FF"
  dark:
    primary: "#B4C5FF"
    on-primary: "#002A78"
    primary-container: "#2563EB"
    on-primary-container: "#EEEFFF"
    secondary: "#D2BBFF"
    on-secondary: "#3F008E"
    secondary-container: "#6001D1"
    on-secondary-container: "#C9AEFF"
    tertiary: "#FFB95F"
    on-tertiary: "#472A00"
    tertiary-container: "#996100"
    on-tertiary-container: "#FFEEDD"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#101419"
    on-background: "#E0E2EA"
    surface: "#101419"
    surface-dim: "#101419"
    surface-bright: "#36393F"
    surface-container-lowest: "#0B0E14"
    surface-container-low: "#181C21"
    surface-container: "#1C2025"
    surface-container-high: "#272A30"
    surface-container-highest: "#31353B"
    on-surface: "#E0E2EA"
    surface-variant: "#434655"
    on-surface-variant: "#C3C6D7"
    outline: "#8D90A0"
    outline-variant: "#434655"
    inverse-surface: "#E0E2EA"
    inverse-on-surface: "#2D3137"
    inverse-primary: "#0053DB"
```

## Typography

Hệ thống chữ sử dụng **Plus Jakarta Sans** cho tiêu đề lớn và tên phim mạnh mẽ, hiện đại; **Be Vietnam Pro** cho toàn bộ giao diện tiếng Việt rõ nét; và **JetBrains Mono** cho mã vé, giờ chiếu và số liệu ghế. Mọi con số về giá vé, giờ chiếu và doanh thu đều sử dụng `tabular-nums`.

```yaml
typography:
  display-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 44px
    fontWeight: 800
    lineHeight: 52px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 28px
    fontWeight: 800
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 32px
    fontWeight: 700
    lineHeight: 40px
    letterSpacing: -0.25px
  headline-lg-mobile:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 22px
    fontWeight: 700
    lineHeight: 28px
    letterSpacing: 0px
  headline-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 22px
    fontWeight: 700
    lineHeight: 28px
    letterSpacing: 0px
  title-lg:
    fontFamily: "Be Vietnam Pro"
    fontSize: 18px
    fontWeight: 700
    lineHeight: 26px
    letterSpacing: 0px
  title-md:
    fontFamily: "Be Vietnam Pro"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Be Vietnam Pro"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Be Vietnam Pro"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Be Vietnam Pro"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Be Vietnam Pro"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.2px
  mono-md:
    fontFamily: "JetBrains Mono"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
```

## Layout & Spacing

Bố cục sử dụng lưới **12 cột linh hoạt** với chiều rộng tối đa `1280px` trên máy tính và lưới **4 cột** trên thiết bị di động. Thang khoảng cách dựa trên bước cơ sở `8px` (kèm bước nửa `4px`).

- **Desktop (>= 1024px):** Thanh điều hướng ngang, banner phim nổi bật toàn chiều rộng kèm thanh đặt vé nhanh (chọn phim, rạp, ngày, suất), lưới poster 4 cột kiểu rạp phim hiện đại, và bảng lịch chiếu theo suất.
- **Mobile (< 768px):** Banner phim nổi bật, thanh chọn nhanh, lưới poster 2 cột và thẻ phim gọn gàng.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 48px
  page-margin: 24px
```

## Elevation & Depth

Hệ thống ưu tiên **Tonal Layers** kết hợp viền mảnh độ tương phản thấp (`outline-variant`) và bóng đổ nhẹ trên các thẻ poster phim. Không sử dụng hiệu ứng kính mờ (`backdrop-blur`) trên nội dung chính.

## Shapes

Ngôn ngữ hình khối **Modern Cinema**: bo góc `12px` cho thẻ poster phim và bảng đặt vé nhanh, `8px` cho nút bấm và ô chọn, và bo tròn hoàn toàn (`9999px`) cho nhãn lọc và huy hiệu trạng thái.

```yaml
rounded:
  sm: 4px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Chuyển động nhanh, mượt mà trong `100ms` cho các nút giờ chiếu và thẻ poster, tuân thủ `prefers-reduced-motion` và chỉ tạo hoạt ảnh trên `transform`, `opacity` và màu sắc.

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 240ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Giọng văn:** Trẻ trung, súc tích, đúng chất rạp chiếu hiện đại.
- **Viết hoa:** Sentence case cho tiêu đề mục và nút bấm; tên phim giữ đúng định dạng phát hành.
- **Thuật ngữ nhất quán:** Dùng *Cụm rạp*, *Suất chiếu*, *Mua vé* hoặc *Đặt vé ngay*.
- **Định dạng số liệu:** Giờ chiếu 24 giờ (`19:30`), giá vé chuẩn Việt Nam (`85.000đ`), thời lượng `128 phút`.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Chip** → `@components/chip.html` — `chip-action`, `chip-input`, `chip-with-icon`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
