import { IncomingMessage, ServerResponse } from 'node:http';
import { input, json } from '../common/http.js';
import { AuthUser } from '../models/index.js';
import { StaffService } from '../services/staff.service.js';

export class StaffRoutes {
  constructor(private readonly service = new StaffService()) {}

  async handle(req: IncomingMessage, res: ServerResponse, route: string, actor: string, user: AuthUser) {
    const data = await input(req);
    const result = route === 'POST /staff/lookup'
      ? await this.service.lookupTicket(actor, user, data.code)
      : await this.service.checkInTicket(actor, user, data.code);
    return json(res, 200, result);
  }
}
