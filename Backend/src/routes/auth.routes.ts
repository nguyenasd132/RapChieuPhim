import { IncomingMessage, ServerResponse } from 'node:http';
import { cookie, input, json } from '../common/http.js';
import { AuthUser } from '../models/index.js';
import { AuthService } from '../services/auth.service.js';

export class AuthRoutes {
  constructor(private readonly service = new AuthService()) {}

  async login(req: IncomingMessage, res: ServerResponse) {
    const data = await input(req);
    const setCookie = await this.service.login(req.socket.remoteAddress || 'local', cookie(req), data);
    res.setHeader('Set-Cookie', setCookie);
    return json(res, 200, { ok: true });
  }

  async register(req: IncomingMessage, res: ServerResponse) {
    const data = await input(req);
    return json(res, 201, await this.service.register(data));
  }

  async resetPassword(req: IncomingMessage, res: ServerResponse) {
    const data = await input(req);
    return json(res, 200, await this.service.resetPassword(data));
  }

  requireSession(req: IncomingMessage) {
    return this.service.requireSession(cookie(req) || '');
  }

  async getSession(res: ServerResponse, user: AuthUser) {
    return json(res, 200, await this.service.getSessionInfo(user));
  }

  async logout(req: IncomingMessage, res: ServerResponse, token: string) {
    await input(req);
    res.setHeader('Set-Cookie', this.service.logout(token));
    return json(res, 200, { ok: true });
  }

  findErrorByCode(code: string) {
    return this.service.findErrorByCode(code);
  }
}
