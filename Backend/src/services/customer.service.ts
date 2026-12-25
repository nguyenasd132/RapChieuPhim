import { toString as qrSvg } from 'qrcode';
import { demo, demoWallets } from '../common/config.js';
import { ApiError, field, id } from '../common/http.js';
import { ComboProductInput } from '../models/index.js';
import { CustomerRepository } from '../repositories/customer.repo.js';

export class CustomerService {
  constructor(private readonly repo = new CustomerRepository()) {}

  publicCatalog() {
    return this.repo.publicCatalog();
  }

  listOrders(actor: string) {
    return this.repo.listOrders(actor);
  }

  listScreenings(actor: string, exchangeParam: string | null) {
    return this.repo.listScreenings(actor, exchangeParam === null ? null : id(exchangeParam));
  }

  listSeats(screeningParam: string | null, mapParam: string | null) {
    return this.repo.listSeats(id(screeningParam), mapParam === '1');
  }

  listProducts(screeningParam: string | null) {
    return this.repo.listProducts(id(screeningParam));
  }

  createOrder(actor: string, data: Record<string, unknown>) {
    const seats = data.seats;
    if (!Array.isArray(seats) || seats.length < 1 || seats.length > 8 || new Set(seats).size !== seats.length ||
        !seats.every(s => Number.isInteger(s) && s > 0 && s <= 2147483647)) {
      throw new ApiError(422, 'Chọn từ 1 đến 8 ghế khác nhau.');
    }
    const screening = id(data.screening);
    const promo = data.promo ? field(data.promo, 50) : null;
    const products = (data.products ?? []) as ComboProductInput[];
    if (!Array.isArray(products) || products.length > 20 || products.some(p => !p || !Number.isInteger(p.id) ||
        p.id < 1 || p.id > 2147483647 || !Number.isInteger(p.quantity) || p.quantity < 1 || p.quantity > 10) ||
        new Set(products.map(p => p.id)).size !== products.length) {
      throw new ApiError(422, 'Kiểm tra lại số lượng bắp nước.');
    }
    return this.repo.createOrder(actor, screening, seats, products, promo, data.mobile === true);
  }

  async payDemoOrder(actor: string, data: Record<string, unknown>) {
    if (!demo) throw new ApiError(503, 'Cổng thanh toán chưa được cấu hình.');
    const method = field(data.method, 20);
    const token = field(data.attempt, 36);
    const balance = demoWallets.get(method);
    if (balance === undefined || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(token)) {
      throw new ApiError(422, 'Phương thức hoặc mã thanh toán không hợp lệ.');
    }
    const result = await this.repo.payDemoOrder(actor, id(data.order), method, 'TV2-' + token, balance);
    return { result };
  }

  createRequest(actor: string, data: Record<string, unknown>) {
    const order = id(data.order);
    const type = data.type;
    const reason = field(data.reason, 255);
    if (type !== 'HUY_VE' && type !== 'DOI_SUAT') throw new ApiError(422, 'Yêu cầu không hợp lệ.');
    const target = type === 'DOI_SUAT' ? id(data.target) : null;
    return this.repo.createRequest(actor, order, type, reason, target);
  }

  async generateQrSvg(orderParam: string | null, ticketParam: string | null, actor: string) {
    if (orderParam) {
      const order = await this.repo.findQrOrder(id(orderParam), actor);
      if (!order) throw new ApiError(404, 'Hóa đơn không còn hiệu lực hoặc không thuộc tài khoản.');
      return qrSvg(order.code, { type: 'svg', width: 220, margin: 3 });
    }
    const ticket = await this.repo.findQrTicket(id(ticketParam), actor);
    if (!ticket) throw new ApiError(404, 'Vé không còn hiệu lực hoặc không thuộc tài khoản.');
    return qrSvg(ticket.code || ticket.ma_qr, { type: 'svg', width: 220, margin: 3 });
  }

  listComplaints(actor: string) {
    return this.repo.listComplaints(actor);
  }

  async createComplaint(actor: string, data: Record<string, unknown>) {
    const type = field(data.type, 15);
    const phone = field(data.phone, 15);
    if (!['THANH_TOAN', 'PHONG_CHIEU', 'BAP_NUOC', 'HOAN_DOI_VE', 'KHAC'].includes(type) || !/^\+?[0-9]{8,15}$/.test(phone)) {
      throw new ApiError(422, 'Kiểm tra loại khiếu nại và số điện thoại.');
    }
    const created = await this.repo.createComplaint(
      actor,
      id(data.order),
      type,
      field(data.title, 150),
      field(data.details, 2000),
      phone
    );
    if (!created) throw new ApiError(404, 'Không tìm thấy đơn của bạn.');
    return created;
  }
}
