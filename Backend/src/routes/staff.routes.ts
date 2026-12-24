import { IncomingMessage, ServerResponse } from 'node:http';
import { input, json } from '../common/http.js';
import { AuthUser } from '../models/index.js';
import { StaffService } from '../services/staff.service.js';
import { StaffOperations } from '../services/staff.operations.js';

export class StaffRoutes {
  constructor(private readonly service = new StaffService(), private readonly ops = new StaffOperations()) {}

  async handle(req: IncomingMessage, res: ServerResponse, route: string, actor: string, user: AuthUser, url?: URL) {
    if (route === 'POST /staff/lookup' || route === 'POST /staff/check-in') {
      const data = await input(req);
      const result = route === 'POST /staff/lookup'
        ? await this.service.lookupTicket(actor, user, data.code)
        : await this.service.checkInTicket(actor, user, data.code);
      return json(res, 200, result);
    }
    if (user.role !== 'NHAN_VIEN_BAN_VE') return json(res,403,{message:'Chỉ nhân viên bán vé được sử dụng chức năng này.'});
    if (route === 'POST /staff/verify-ticket') {
      const data=await input(req);
      await this.ops.verifyTicket(actor,data.code,data.docType);
      return json(res,200,await this.service.lookupTicket(actor,user,data.code));
    }
    if (route === 'GET /staff/shift/current') return json(res,200,await this.ops.currentShift(actor));
    if (route === 'GET /staff/shift/reconcile') return json(res,200,await this.ops.reconcile(actor));
    if (route === 'POST /staff/shift/open') return json(res,201,await this.ops.openShift(actor,await input(req)));
    if (route === 'POST /staff/shift/close') return json(res,200,await this.ops.closeShift(actor,await input(req)));
    if (route === 'GET /staff/pos/screenings') return json(res,200,await this.ops.screenings(actor));
    if (route === 'GET /staff/pos/seats') return json(res,200,await this.ops.seats(actor,url?.searchParams.get('screening')));
    if (route === 'GET /staff/pos/products') return json(res,200,await this.ops.products(actor));
    if (route === 'POST /staff/pos/orders') return json(res,201,await this.ops.createOrder(actor,await input(req)));
    if (route === 'POST /staff/pos/pay') return json(res,200,await this.ops.pay(actor,await input(req)));
    if (route === 'GET /staff/combos') return json(res,200,await this.ops.combos(actor,url?.searchParams || new URLSearchParams()));
    if (route === 'POST /staff/combos/claim') return json(res,200,await this.ops.claimCombo(actor,await input(req)));
    return json(res,404,{message:'Không tìm thấy chức năng.'});
  }
}
