namespace StaffCheckIn {
  export type Issue = 'VE_DA_SU_DUNG' | 'VE_DA_HUY' | 'SUAT_DA_HUY' | 'NGOAI_GIO_SOAT' | 'CAN_XAC_THUC';

  export type Ticket = {
    code: string;
    film: string;
    cinema: string;
    room: string;
    starts: string;
    seat: string;
    checkedAt: string | null;
    issue: Issue | null;
    minutes: number;
    combos: { name: string; quantity: number; claimed: boolean }[];
  };

  export type Session = { role: string; name: string };
  export type Outcome = { hop_le: boolean; ma_loi?: Issue; thong_bao?: string };
  export type Decode = (pixels: Uint8ClampedArray, width: number, height: number) => { data: string } | null;

  export const date = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

  export class RequestError extends Error {
    constructor(readonly status: number, message: string) { super(message); }
  }

  export async function api<T>(path: string, data?: object): Promise<T> {
    const res = await fetch('/api/tv2' + path, data === undefined ? {} : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    if (!res.headers.get('content-type')?.includes('application/json')) {
      throw new Error('Mở trang Soát vé qua máy chủ XiTrum.');
    }
    const payload = await res.json();
    if (!res.ok) throw new RequestError(res.status, payload.message);
    return payload as T;
  }

  export function issueText(ticket: Ticket, issue: Issue | null): string {
    switch (issue) {
      case 'VE_DA_SU_DUNG':
        return ticket.checkedAt
          ? 'Vé đã sử dụng lúc ' + date.format(new Date(ticket.checkedAt))
          : 'Vé đã được sử dụng.';
      case 'VE_DA_HUY':
        return 'Vé đã hủy hoặc hoàn tiền.';
      case 'SUAT_DA_HUY':
        return 'Suất chiếu đã hủy.';
      case 'NGOAI_GIO_SOAT':
        return 'Chỉ soát từ ' + ticket.minutes + ' phút trước giờ chiếu đến hết suất.';
      case 'CAN_XAC_THUC':
        return 'Vé cần xác thực giấy tờ trước khi vào rạp.';
      default:
        return 'Vé hợp lệ · Chờ xác nhận vào rạp';
    }
  }
}
