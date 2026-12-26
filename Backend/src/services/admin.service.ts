import { ApiError, field, id } from '../common/http.js';
import { adminPolicies, AdminRepository } from '../repositories/admin.repo.js';

export class AdminService {
  constructor(private readonly repo = new AdminRepository()) {}

  async execute(method: string | undefined, entity: string, actor: string, data: Record<string, unknown>, query?: URLSearchParams) {
    const config = adminPolicies[entity];
    if (!config) throw new ApiError(404, 'Không tìm thấy mục quản trị.');
    if (!(await this.repo.hasPermission(actor, config.permission))) {
      throw new ApiError(403, 'Tài khoản không có quyền quản lý mục này.');
    }
    if (method === 'GET') {
      if (entity === 'movies' && query?.get('include_hidden') === '1') {
        return { status: 200, body: await this.repo.listMoviesWithHidden(actor) };
      }
      if (entity === 'seats' && query?.get('room')) {
        return { status: 200, body: await this.repo.listSeatsByRoom(actor, id(query.get('room'))) };
      }
      if (!config.sql) throw new ApiError(405, 'Mục này không hỗ trợ GET.');
      return { status: 200, body: await this.repo.list(config.sql, actor) };
    }

    if (entity === 'staff' && method === 'POST') {
      const name = field(data.name, 100);
      const email = field(data.email, 150).toLowerCase();
      const password = field(data.password, 72);
      const cinema = id(data.cinema);
      const phone = typeof data.phone === 'string' ? data.phone.trim() : null;
      const role = typeof data.role === 'string' && data.role.trim() ? data.role.trim() : 'NHAN_VIEN_BAN_VE';
      if (!['NHAN_VIEN_BAN_VE', 'QUAN_LY_CA'].includes(role)) {
        throw new ApiError(422, 'Vai trò nhân viên không hợp lệ.');
      }
      if (password.length < 10 || !/^\S+@\S+\.\S+$/.test(email) || (phone && !/^\+?[0-9]{8,15}$/.test(phone))) {
        throw new ApiError(422, 'Kiểm tra email, mật khẩu (ít nhất 10 ký tự) và số điện thoại.');
      }
      const created = await this.repo.createStaff(actor, name, email, phone, password, cinema, role);
      if (!created) throw new ApiError(403, 'Rạp nằm ngoài phạm vi phân công.');
      return { status: 201, body: created };
    }
    if (entity === 'staff' && method === 'PATCH') {
      const status = field(data.status, 10);
      const role = field(data.role, 20);
      if (!['HOAT_DONG', 'BI_KHOA'].includes(status) || !['NHAN_VIEN_BAN_VE', 'QUAN_LY_CA'].includes(role)) {
        throw new ApiError(422, 'Trạng thái hoặc vai trò nhân viên không hợp lệ.');
      }
      const updated = await this.repo.updateStaff(actor, id(data.id), status, role);
      if (!updated) throw new ApiError(404, 'Không tìm thấy nhân viên thuộc rạp.');
      return { status: 200, body: updated };
    }
    if (entity === 'schedules' && method === 'POST') {
      const cinema = id(data.cinema);
      const staffId = id(data.staff_id);
      const workDate = field(data.work_date, 10);
      const shift = field(data.shift, 10);
      const position = field(data.position, 20);
      const note = typeof data.note === 'string' ? data.note.trim().slice(0, 300) : null;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(workDate) || !['SANG', 'CHIEU', 'TOI'].includes(shift) || !['QUAY_VE', 'BAP_NUOC', 'SOAT_VE', 'TRUONG_CA'].includes(position)) {
        throw new ApiError(422, 'Ngày trực, ca trực hoặc vị trí trực không hợp lệ.');
      }
      const created = await this.repo.createSchedule(actor, cinema, staffId, workDate, shift, position, note);
      if (!created) throw new ApiError(403, 'Nhân viên hoặc rạp nằm ngoài phạm vi quản lý.');
      return { status: 201, body: created };
    }
    if (entity === 'schedules' && method === 'DELETE') {
      const deleted = await this.repo.deleteSchedule(actor, id(data.id));
      if (!deleted) throw new ApiError(404, 'Không tìm thấy lịch trực thuộc rạp.');
      return { status: 200, body: deleted };
    }
    if (method === 'PATCH' && entity === 'seats') {
      const active = typeof data.active === 'boolean' ? data.active : null;
      const type = typeof data.type === 'string' && data.type.trim() ? data.type.trim().toUpperCase() : null;
      if (active === null && type === null) {
        throw new ApiError(422, 'Cần chọn trạng thái hoặc loại ghế để cập nhật.');
      }
      if (type !== null && !['THUONG', 'VIP', 'SWEETBOX'].includes(type)) {
        throw new ApiError(422, 'Loại ghế không hợp lệ (chỉ nhận THUONG, VIP, SWEETBOX).');
      }
      const updated = await this.repo.updateSeat(actor, id(data.id), active, type);
      if (!updated) throw new ApiError(409, 'Không tìm thấy ghế thuộc rạp hoặc ghế đang có vé/giữ chỗ ở suất sắp chiếu.');
      return { status: 200, body: updated };
    }
    if (method === 'DELETE' && entity === 'seats') {
      const result = await this.repo.deleteSeat(actor, id(data.id));
      if (result.status === 'NOT_FOUND') throw new ApiError(404, 'Không tìm thấy ghế thuộc rạp.');
      if (result.status === 'IN_USE') {
        throw new ApiError(409, 'Ghế đã phát sinh vé hoặc lịch sử suất chiếu — hãy chuyển sang Bảo trì thay vì xóa.');
      }
      return { status: 200, body: result.row };
    }
    if (entity === 'seats-batch' && method === 'PATCH') {
      const rawIds = data.ids;
      if (!Array.isArray(rawIds) || !rawIds.length || rawIds.length > 400) {
        throw new ApiError(422, 'Chọn từ 1 đến 400 ghế để cập nhật hàng loạt.');
      }
      const seatIds = [...new Set(rawIds.map(v => id(String(v))))];
      const active = typeof data.active === 'boolean' ? data.active : null;
      const type = typeof data.type === 'string' && data.type.trim() ? data.type.trim().toUpperCase() : null;
      if (active === null && type === null) {
        throw new ApiError(422, 'Cần chọn trạng thái hoặc loại ghế để cập nhật.');
      }
      if (type !== null && !['THUONG', 'VIP', 'SWEETBOX'].includes(type)) {
        throw new ApiError(422, 'Loại ghế không hợp lệ (chỉ nhận THUONG, VIP, SWEETBOX).');
      }
      const result = await this.repo.batchUpdateSeats(actor, seatIds, active, type);
      if (!result.updated) {
        throw new ApiError(409, 'Không có ghế nào được cập nhật (ghế đang có vé/giữ chỗ hoặc không thuộc rạp).');
      }
      return { status: 200, body: result };
    }
    if (entity === 'seats-batch' && method === 'DELETE') {
      const rawIds = data.ids;
      if (!Array.isArray(rawIds) || !rawIds.length || rawIds.length > 400) {
        throw new ApiError(422, 'Chọn từ 1 đến 400 ghế để xóa hàng loạt.');
      }
      const seatIds = [...new Set(rawIds.map(v => id(String(v))))];
      const result = await this.repo.batchDeleteSeats(actor, seatIds);
      if (!result.deleted) {
        throw new ApiError(409, 'Các ghế đã chọn đều có lịch sử vé/suất chiếu — hãy chuyển sang Bảo trì thay vì xóa.');
      }
      return { status: 200, body: result };
    }
    if (entity === 'seats-bulk' && method === 'POST') {
      const room = id(data.room);
      const rowsCount = Number(data.rows);
      const colsCount = Number(data.cols);
      if (!Number.isInteger(rowsCount) || rowsCount < 1 || rowsCount > 20 || !Number.isInteger(colsCount) || colsCount < 2 || colsCount > 24) {
        throw new ApiError(422, 'Số hàng (1–20) hoặc số ghế mỗi hàng (2–24) không hợp lệ.');
      }
      if (rowsCount * colsCount > 400) {
        throw new ApiError(422, 'Tổng số ghế tạo tự động không vượt quá 400 ghế.');
      }
      const vipRows = Array.isArray(data.vip_rows)
        ? data.vip_rows.filter((x): x is string => typeof x === 'string' && /^[A-Z]$/i.test(x.trim())).map(x => x.trim().toUpperCase())
        : [];
      const sweetboxLastRow = Boolean(data.sweetbox_last_row);
      const result = await this.repo.bulkGenerateSeats(actor, room, rowsCount, colsCount, vipRows, sweetboxLastRow);
      if (!result) throw new ApiError(403, 'Phòng không thuộc rạp được phân công.');
      return { status: 201, body: result };
    }
    if (entity === 'seats' && method === 'POST') {
      const room = id(data.room);
      const row = field(data.row, 2).toUpperCase();
      const number = Number(data.number);
      const type = field(data.type, 10);
      if (!/^[A-Z]{1,2}$/.test(row) || !Number.isInteger(number) || number < 1 || number > 99 || !['THUONG', 'VIP', 'SWEETBOX'].includes(type)) {
        throw new ApiError(422, 'Hàng ghế phải là chữ cái (A–Z), số ghế từ 1–99 và loại ghế hợp lệ.');
      }
      const created = await this.repo.createSeat(actor, room, row, number, type);
      if (!created) throw new ApiError(409, 'Phòng không thuộc rạp hoặc đã đạt sức chứa tối đa.');
      return { status: 201, body: created };
    }
    if (entity === 'movies' && method === 'POST') {
      const name = field(data.name, 200);
      const slug = field(data.slug, 200);
      const minutes = Number(data.minutes);
      const rating = field(data.rating, 3);
      const release = field(data.release_date, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(release) || !Number.isInteger(minutes) || minutes < 30 || minutes > 300 || !['P', 'K', 'T13', 'T16', 'T18'].includes(rating)) {
        throw new ApiError(422, 'Thời lượng, ngày khởi chiếu hoặc phân loại tuổi không hợp lệ.');
      }
      const description = typeof data.description === 'string' ? data.description.slice(0, 5000) : null;
      return { status: 201, body: await this.repo.createMovie(actor, name, slug, minutes, rating, description, release) };
    }
    if (entity === 'movies' && method === 'PATCH') {
      const movie = id(data.id);
      if (data.restore === true) {
        const nextStatus = typeof data.status === 'string' && ['SAP_CHIEU', 'DANG_CHIEU', 'NGUNG_CHIEU'].includes(data.status)
          ? data.status
          : 'SAP_CHIEU';
        const restored = await this.repo.restoreMovie(actor, movie, nextStatus);
        if (!restored) throw new ApiError(404, 'Không tìm thấy phim đã ẩn để khôi phục.');
        return { status: 200, body: restored };
      }
      const status = typeof data.status === 'string' ? data.status : 'SAP_CHIEU';
      const name = typeof data.name === 'string' ? data.name.trim() : null;
      const slug = typeof data.slug === 'string' ? data.slug.trim() : null;
      const minutes = data.minutes === undefined ? null : Number(data.minutes);
      const rating = typeof data.rating === 'string' ? data.rating : null;
      const release = typeof data.release_date === 'string' ? data.release_date : null;
      const description = typeof data.description === 'string' ? data.description : null;
      if (!['SAP_CHIEU', 'DANG_CHIEU', 'NGUNG_CHIEU'].includes(status) || (release !== null && !/^\d{4}-\d{2}-\d{2}$/.test(release)) || (minutes !== null && (!Number.isInteger(minutes) || minutes < 30 || minutes > 300)) || (rating !== null && !['P', 'K', 'T13', 'T16', 'T18'].includes(rating))) {
        throw new ApiError(422, 'Dữ liệu cập nhật phim không hợp lệ.');
      }
      const updated = await this.repo.updateMovie(actor, movie, status, name, slug, minutes, rating, release, description);
      if (!updated) throw new ApiError(404, 'Không tìm thấy phim.');
      return { status: 200, body: updated };
    }
    if (entity === 'movies' && method === 'DELETE') {
      const deleted = await this.repo.deleteMovie(actor, id(data.id));
      if (!deleted) throw new ApiError(409, 'Phim còn suất tương lai hoặc không tồn tại.');
      return { status: 200, body: deleted };
    }
    if (entity === 'rooms' && method === 'POST') {
      const cinema = id(data.cinema);
      const name = field(data.name, 30);
      const type = field(data.type, 20);
      const capacity = Number(data.capacity);
      if (!['IMAX', '2D', '3D', '4DX', 'GOLD_CLASS'].includes(type) || !Number.isInteger(capacity) || capacity < 1 || capacity > 500) {
        throw new ApiError(422, 'Loại phòng hoặc sức chứa không hợp lệ.');
      }
      const created = await this.repo.createRoom(actor, cinema, name, type, capacity);
      if (!created) throw new ApiError(403, 'Rạp nằm ngoài phạm vi phân công.');
      if (data.auto_seats === true || data.auto_seats === 'true' || data.auto_seats === 'on') {
        const cols = capacity >= 100 ? 12 : capacity >= 40 ? 10 : Math.max(4, Math.min(8, capacity));
        const rowsCount = Math.max(1, Math.min(20, Math.ceil(capacity / cols)));
        const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
        const vipRows: string[] = [];
        for (let i = Math.floor(rowsCount * 0.4); i < Math.max(1, rowsCount - 1); i++) {
          vipRows.push(letters[i]);
        }
        const sweetbox = rowsCount >= 4 && cols % 2 === 0;
        await this.repo.bulkGenerateSeats(actor, String(created.id), rowsCount, cols, vipRows, sweetbox, capacity);
      }
      return { status: 201, body: created };
    }
    if (entity === 'rooms' && method === 'DELETE') {
      const deleted = await this.repo.deleteRoom(actor, id(data.id));
      if (!deleted) throw new ApiError(409, 'Không thể xóa phòng đang có suất chiếu hoặc nằm ngoài rạp phụ trách.');
      return { status: 200, body: deleted };
    }
    if (entity === 'rooms' && method === 'PATCH') {
      const room = id(data.id);
      const active = typeof data.active === 'boolean' ? data.active : null;
      const name = typeof data.name === 'string' ? data.name.trim() : null;
      const type = typeof data.type === 'string' ? data.type : null;
      const capacity = data.capacity === undefined ? null : Number(data.capacity);
      if ((type !== null && !['IMAX', '2D', '3D', '4DX', 'GOLD_CLASS'].includes(type)) || (capacity !== null && (!Number.isInteger(capacity) || capacity < 1 || capacity > 500))) {
        throw new ApiError(422, 'Thông tin phòng không hợp lệ.');
      }
      const result = await this.repo.updateRoom(actor, room, active, name, type, capacity);
      if (result.status === 'NOT_FOUND') throw new ApiError(404, 'Không tìm thấy phòng thuộc rạp.');
      if (result.status === 'CAPACITY_TOO_SMALL') throw new ApiError(409, 'Sức chứa mới nhỏ hơn số ghế hiện có trong phòng.');
      return { status: 200, body: result.row };
    }
    if (entity === 'promotions' && method === 'PATCH') {
      const status = typeof data.status === 'string' ? data.status : 'DANG_CHAY';
      const value = data.discount_value === undefined ? null : Number(data.discount_value);
      const limit = data.usage_limit === undefined ? null : Number(data.usage_limit);
      const name = typeof data.name === 'string' ? data.name.trim() : null;
      if (!['DANG_CHAY', 'TAM_DUNG', 'KET_THUC'].includes(status) || (value !== null && (!Number.isInteger(value) || value < 1 || value > 10000000)) || (limit !== null && (!Number.isInteger(limit) || limit < 1))) {
        throw new ApiError(422, 'Dữ liệu khuyến mãi không hợp lệ.');
      }
      const result = await this.repo.updatePromotion(actor, id(data.id), status, name, value, limit);
      if (result.status === 'NOT_FOUND') throw new ApiError(404, 'Không tìm thấy khuyến mãi.');
      if (result.status === 'PERCENT_OVER_100') throw new ApiError(422, 'Mức giảm theo phần trăm phải nằm trong khoảng 1% đến 100%.');
      return { status: 200, body: result.row };
    }
    if (entity === 'promotions' && method === 'POST') {
      const code = field(data.code, 30).toUpperCase();
      const name = field(data.name, 150);
      const kind = field(data.discount_type, 10);
      const value = Number(data.discount_value);
      const limit = Number(data.usage_limit);
      const starts = field(data.starts, 40);
      const ends = field(data.ends, 40);
      if (!['PHAN_TRAM', 'SO_TIEN', 'DONG_GIA'].includes(kind) || !Number.isInteger(value) || value < 1 || value > 10000000 || !Number.isInteger(limit) || limit < 1) {
        throw new ApiError(422, 'Kiểm tra loại giảm, giá trị và giới hạn lượt.');
      }
      if (kind === 'PHAN_TRAM' && value > 100) {
        throw new ApiError(422, 'Mức giảm theo phần trăm phải nằm trong khoảng 1% đến 100%.');
      }
      const startMs = Date.parse(starts);
      const endMs = Date.parse(ends);
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
        throw new ApiError(422, 'Thời gian kết thúc khuyến mãi phải sau thời gian bắt đầu.');
      }
      return { status: 201, body: await this.repo.createPromotion(actor, code, name, kind, value, limit, starts, ends) };
    }
    if (entity === 'screenings' && method === 'POST') {
      const movie = id(data.movie);
      const room = id(data.room);
      const format = id(data.format);
      const starts = field(data.starts, 40);
      const ends = field(data.ends, 40);
      const clean = field(data.clean_until, 40);
      const startMs = Date.parse(starts);
      const endMs = Date.parse(ends);
      const cleanMs = Date.parse(clean);
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || !Number.isFinite(cleanMs) || endMs <= startMs || cleanMs < endMs) {
        throw new ApiError(422, 'Giờ kết thúc phải sau giờ bắt đầu và giờ dọn xong phải từ giờ kết thúc trở đi.');
      }
      const prices = [data.regular_price, data.vip_price, data.sweetbox_price].map(Number);
      if (prices.some(v => !Number.isInteger(v) || v < 1 || v > 10000000)) {
        throw new ApiError(422, 'Giá vé phải là số nguyên dương.');
      }
      const language = typeof data.language === 'string' ? data.language : 'ORIGINAL';
      if (!['ORIGINAL', 'SUBTITLED', 'DUBBED'].includes(language)) {
        throw new ApiError(422, 'Ngôn ngữ suất chiếu không hợp lệ.');
      }
      const created = await this.repo.createScreening(actor, room, movie, format, starts, ends, clean, prices, language);
      if (created.status === 'INCOMPATIBLE_FORMAT') {
        throw new ApiError(422, 'Định dạng chiếu không tương thích với loại phòng đã chọn (VD: IMAX cần phòng IMAX).');
      }
      if (created.status === 'FORBIDDEN') {
        throw new ApiError(403, 'Phòng hoặc phim không tồn tại hay nằm ngoài rạp được phân công.');
      }
      return { status: 201, body: created.row };
    }
    if (entity === 'screenings' && method === 'PATCH') {
      const status = typeof data.status === 'string' ? data.status : 'MO_BAN';
      if (!['NHAP', 'MO_BAN', 'CLOSED'].includes(status)) {
        throw new ApiError(422, 'Trạng thái suất chỉ nhận Bản nháp (NHAP), Mở bán (MO_BAN) hoặc Đã đóng (CLOSED).');
      }
      const start = typeof data.starts === 'string' ? data.starts : null;
      const end = typeof data.ends === 'string' ? data.ends : null;
      const clean = typeof data.clean_until === 'string' ? data.clean_until : null;
      if ((start !== null && !Number.isFinite(Date.parse(start))) || (end !== null && !Number.isFinite(Date.parse(end))) || (clean !== null && !Number.isFinite(Date.parse(clean)))) {
        throw new ApiError(422, 'Thời gian suất chiếu không hợp lệ.');
      }
      if (start !== null && end !== null && Date.parse(end) <= Date.parse(start)) {
        throw new ApiError(422, 'Giờ kết thúc phải sau giờ bắt đầu.');
      }
      if (end !== null && clean !== null && Date.parse(clean) < Date.parse(end)) {
        throw new ApiError(422, 'Giờ dọn xong phải từ giờ kết thúc trở đi.');
      }
      const price = [data.regular_price, data.vip_price, data.sweetbox_price].map(v => v === undefined ? null : Number(v));
      if (price.some(v => v !== null && (!Number.isInteger(v) || v < 1 || v > 10000000))) {
        throw new ApiError(422, 'Giá vé không hợp lệ.');
      }
      const updated = await this.repo.updateScreening(actor, id(data.id), status, start, end, clean, price);
      if (!updated) throw new ApiError(404, 'Không tìm thấy suất thuộc rạp.');
      return { status: 200, body: updated };
    }
    if (entity === 'screenings' && method === 'DELETE') {
      const reason = typeof data.reason === 'string' && data.reason.trim() ? data.reason.trim().slice(0, 300) : 'Quản lý rạp hủy suất chiếu';
      return { status: 200, body: await this.repo.cancelScreening(actor, id(data.id), reason) };
    }
    throw new ApiError(405, 'Mục này hiện chỉ hỗ trợ xem dữ liệu' + (entity === 'seats' ? ' và cập nhật trạng thái ghế.' : '.'));
  }
}
