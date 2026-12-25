import { IncomingMessage, ServerResponse } from 'node:http';
import { json } from '../common/http.js';
import { AdminService } from '../services/admin.service.js';

export class AdminRoutes {
  constructor(private readonly service = new AdminService()) {}

  async handle(req: IncomingMessage, res: ServerResponse, entity: string, actor: string, data: Record<string, unknown>, query?: URLSearchParams) {
    const { status, body } = await this.service.execute(req.method, entity, actor, data, query);
    return json(res, status, body);
  }
}
