import { ServerResponse } from 'node:http';
import { json } from '../common/http.js';
import { ManagerService } from '../services/manager.service.js';

export class ManagerRoutes {
  constructor(private readonly service = new ManagerService()) {}

  async handle(res: ServerResponse, url: URL, route: string, actor: string, data: Record<string, unknown>): Promise<boolean> {
    switch (route) {
      case 'GET /manager/queue':
        json(res, 200, await this.service.getQueue(actor));
        return true;
      case 'GET /manager/revenue':
        json(res, 200, await this.service.getRevenueReport(actor, url.searchParams));
        return true;
      case 'POST /manager/requests':
        json(res, 200, await this.service.reviewRequest(actor, data));
        return true;
      case 'POST /manager/demo-refund':
        json(res, 200, await this.service.completeDemoRefund(actor, data));
        return true;
      case 'POST /manager/complaints':
        json(res, 200, await this.service.resolveComplaint(actor, data));
        return true;
      default:
        return false;
    }
  }
}
