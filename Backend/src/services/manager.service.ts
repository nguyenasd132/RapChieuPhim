import { demo } from '../common/config.js';
import { ApiError, id } from '../common/http.js';
import { ManagerRepository } from '../repositories/manager.repo.js';

export class ManagerService {
  constructor(private readonly repo = new ManagerRepository()) {}

  getQueue(actor: string) {
    return this.repo.getQueue(actor);
  }

  async getRevenueReport(actor: string, params: URLSearchParams) {
    const parseDate = (value: string | null, fallback: string) => {
      const v = value || fallback;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v + 'T00:00:00Z')) ||
          new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) !== v) {
        throw new ApiError(422, 'Ngày báo cáo không hợp lệ.');
      }
      return v;
    };
    const vnToday = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date());
    const from = parseDate(params.get('from'), vnToday.slice(0, 8) + '01');
    const to = parseDate(params.get('to'), vnToday);
    if (from > to) throw new ApiError(422, 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.');
    const movie = params.get('movie');
    const format = params.get('format');
    const cinema = params.get('cinema');
    if (movie && !/^[1-9][0-9]{0,8}$/.test(movie)) throw new ApiError(422, 'Mã phim không hợp lệ.');
    if (format && !/^[1-9][0-9]{0,4}$/.test(format)) throw new ApiError(422, 'Mã định dạng không hợp lệ.');
    if (cinema && !/^[1-9][0-9]{0,3}$/.test(cinema)) throw new ApiError(422, 'Mã rạp không hợp lệ.');

    const access = await this.repo.resolveRevenueCinema(actor, cinema || null);
    if (!access.allowed) throw new ApiError(403, 'Tài khoản không có quyền xem báo cáo.');
    if (!access.cinema || !access.inScope) throw new ApiError(403, 'Rạp nằm ngoài phạm vi được phân công.');
    return this.repo.getRevenueReport(from, to, access.cinema, movie || null, format || null);
  }

  reviewRequest(actor: string, data: Record<string, unknown>) {
    if (typeof data.approve !== 'boolean') throw new ApiError(422, 'Chọn quyết định duyệt.');
    const note = typeof data.note === 'string' ? data.note.trim().slice(0, 255) : '';
    if (!data.approve && !note) throw new ApiError(422, 'Cần nhập lý do khi từ chối yêu cầu.');
    return this.repo.reviewRequest(actor, id(data.request), data.approve, note || null);
  }

  async completeDemoRefund(actor: string, data: Record<string, unknown>) {
    if (!demo) throw new ApiError(503, 'Cổng mô phỏng chưa bật.');
    const result = await this.repo.completeDemoRefund(actor, id(data.refund));
    if (!result) throw new ApiError(404, 'Không tìm thấy khoản hoàn của rạp.');
    return result;
  }

  async resolveComplaint(actor: string, data: Record<string, unknown>) {
    const decision = data.approve === undefined ? true : data.approve;
    if (typeof decision !== 'boolean') throw new ApiError(422, 'Chọn giải quyết hoặc từ chối khiếu nại.');
    const reply = typeof data.reply === 'string' ? data.reply.trim() : '';
    if (!decision && !reply) throw new ApiError(422, 'Cần nhập lý do khi từ chối khiếu nại.');
    if (reply.length > 2000) throw new ApiError(422, 'Phản hồi không được vượt quá 2.000 ký tự.');
    const updated = await this.repo.resolveComplaint(actor, id(data.complaint), decision, reply);
    if (!updated) throw new ApiError(404, 'Khiếu nại đã xử lý hoặc nằm ngoài rạp.');
    return updated;
  }
}
