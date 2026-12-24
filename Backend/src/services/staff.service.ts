import { pool } from '../common/config.js';
import { ApiError, field } from '../common/http.js';
import { AuthUser } from '../models/index.js';
import { StaffRepository } from '../repositories/staff.repo.js';

export class StaffService {
  constructor(private readonly repo = new StaffRepository()) {}

  private async ensureCanCheckIn(actor: string, user: AuthUser) {
    if (user.role !== 'NHAN_VIEN_BAN_VE' || !(await this.repo.hasCheckInPermission(actor))) {
      throw new ApiError(403, 'Chức năng này cần quyền soát vé.');
    }
  }

  async lookupTicket(actor: string, user: AuthUser, rawCode: unknown) {
    await this.ensureCanCheckIn(actor, user);
    const code = field(rawCode, 36);
    const ticket = await this.repo.findTicket(pool, actor, code);
    if (!ticket) throw new ApiError(404, 'Không tìm thấy vé tại rạp bạn phụ trách.');
    return { ticket };
  }

  async checkInTicket(actor: string, user: AuthUser, rawCode: unknown) {
    await this.ensureCanCheckIn(actor, user);
    const code = field(rawCode, 36);
    return this.repo.checkIn(actor, code);
  }
}
