namespace TV2Client {
  export const draftKey = 'xitrum.booking.selection';

  export const labels: Record<string, string> = {
    CHO_THANH_TOAN: 'Chờ thanh toán',
    DA_THANH_TOAN: 'Đã thanh toán',
    DA_HOAN_TIEN: 'Đã hoàn tiền',
    HET_HAN: 'Hết hạn giữ ghế',
    DA_HUY: 'Đã hủy',
    CHO_DUYET: 'Chờ quản lý duyệt',
    DA_DUYET: 'Đã duyệt',
    TU_CHOI: 'Từ chối',
    REQUESTED: 'Chờ xử lý hoàn',
    PROCESSING: 'Đang hoàn',
    DONE: 'Đã hoàn tiền',
    FAILED: 'Thất bại',
    CHO_XU_LY: 'Chờ xử lý',
    DANG_XU_LY: 'Đang xử lý',
    DA_GIAI_QUYET: 'Đã giải quyết',
    DA_SOAT: 'Đã soát',
    CHUA_SU_DUNG: 'Chưa sử dụng',
    SHOWTIME_CANCELLED: 'Rạp hủy suất',
    CUSTOMER_REQUEST: 'Khách yêu cầu',
    LATE_CALLBACK: 'Thu tiền sau hạn',
    SYSTEM_ERROR: 'Lỗi xác nhận thanh toán',
    HUY_VE: 'Hủy vé',
    DOI_SUAT: 'Đổi suất'
  };

  export type Session = {
    name: string;
    role: string;
    demo: boolean;
    policy: { minutes: number; percent: number };
  };

  export type Ticket = {
    id: string;
    code: string;
    seat: string;
    status: string;
    canScan: boolean;
  };

  export type Refund = {
    id: string;
    booking: string;
    status: string;
    reason: string;
    amount: number;
  };

  export type Order = {
    id: string;
    code: string;
    status: string;
    amount: number;
    deadline: string;
    starts: string;
    fare: number;
    snacks: number;
    discount: number;
    seats: string[];
    screening_status: string;
    film: string;
    cinema: string;
    room: string;
    poster: string | null;
    tickets: Ticket[];
    refunds: Refund[] | null;
    payment_method: string | null;
    request: { type: string; status: string; note: string | null } | null;
  };

  export type Screening = {
    id: string;
    movieId?: number;
    slug?: string;
    film: string;
    cinema: string;
    room: string;
    format?: string;
    starts: string;
    poster: string | null;
  };

  export type Seat = {
    id: number;
    label: string;
    row: string;
    number: number;
    type: string;
    available: boolean;
    price: string | null;
    pairId: number | null;
  };

  export type Draft = {
    screening: Screening;
    seats: Seat[];
  };

  export type Product = {
    id: number;
    name: string;
    description: string | null;
    price: number;
    image: string | null;
  };

  export type Complaint = {
    id: string;
    code: string;
    title: string;
    status: string;
    reply: string | null;
    details: string;
  };

  export type Review = {
    id: string;
    code: string;
    type: string;
    status: string;
    booking: string;
    amount: number;
    reason: string;
  };

  export interface Context {
    page: string;
    root: HTMLElement;
    original: string;
    mobile: boolean;
    params: URLSearchParams;
    session: Session;
    ticketFilter: string;
    queueFilter: string;
    clock: number | undefined;
    render: () => Promise<void>;
    start: () => Promise<void>;
  }
}
