import { randomUUID } from 'node:crypto';
import { demo, failures, secure, sessions } from '../common/config.js';
import { ApiError, field } from '../common/http.js';
import { AuthUser, SessionContext } from '../models/index.js';
import { AuthRepository } from '../repositories/auth.repo.js';
import { defaultOtpService, OtpError, OtpService } from './otp.service.js';

export class AuthService {
  constructor(
    private readonly repo = new AuthRepository(),
    private readonly otpService: OtpService = defaultOtpService
  ) {}

  async register(data: Record<string, unknown>) {
    const name = field(data.name, 100);
    if (typeof data.password !== 'string' || data.password.length < 8 || Buffer.byteLength(data.password) > 72) {
      throw new ApiError(422, 'Mật khẩu phải từ 8 đến 72 ký tự.');
    }
    try {
      const { target, channel } = await this.otpService.requireAndConsumeVerified(data.target, data.channel, 'REGISTER');
      const user = await this.repo.registerCustomer(name, target, channel, data.password);
      return { ok: true, persisted: true, user };
    } catch (error) {
      if (error instanceof OtpError) throw new ApiError(error.status, error.message);
      throw error;
    }
  }

  async resetPassword(data: Record<string, unknown>) {
    if (typeof data.password !== 'string' || data.password.length < 8 || Buffer.byteLength(data.password) > 72) {
      throw new ApiError(422, 'Mật khẩu mới phải từ 8 đến 72 ký tự.');
    }
    try {
      const { target, channel } = await this.otpService.requireAndConsumeVerified(data.target, data.channel, 'RESET_PASSWORD');
      const user = await this.repo.resetCustomerPassword(target, channel, data.password);
      return { ok: true, persisted: true, user };
    } catch (error) {
      if (error instanceof OtpError) throw new ApiError(error.status, error.message);
      throw error;
    }
  }

  async login(remoteKey: string, previousToken: string | undefined, data: Record<string, unknown>) {
    const email = field(data.email, 150).toLowerCase();
    if (typeof data.password !== 'string' || !data.password || Buffer.byteLength(data.password) > 72) {
      throw new ApiError(422, 'Mật khẩu không hợp lệ.');
    }
    const prior = failures.get(remoteKey);
    if (prior && prior.until > Date.now() && prior.count >= 12) {
      throw new ApiError(429, 'Thử lại sau vài phút.');
    }
    const userId = await this.repo.findLoginUser(email, data.password);
    if (!userId) {
      failures.set(
        remoteKey,
        prior && prior.until > Date.now() ? { ...prior, count: prior.count + 1 } : { count: 1, until: Date.now() + 300000 }
      );
      throw new ApiError(401, 'Email hoặc mật khẩu không đúng.');
    }
    failures.delete(remoteKey);
    sessions.delete(previousToken || '');
    const token = randomUUID();
    sessions.set(token, { id: userId, until: Date.now() + 28800000 });
    return `xitrum_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800${secure}`;
  }

  async requireSession(token: string): Promise<SessionContext> {
    const session = sessions.get(token);
    if (!session || session.until <= Date.now()) throw new ApiError(401, 'Vui lòng đăng nhập.');
    const user = await this.repo.findActiveUser(session.id);
    if (!user) throw new ApiError(401, 'Tài khoản không hoạt động.');
    return { token, actor: session.id, user };
  }

  async getSessionInfo(user: AuthUser) {
    const policy = await this.repo.getRefundPolicy();
    return { ...user, demo, policy };
  }

  logout(token: string): string {
    sessions.delete(token);
    return `xitrum_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`;
  }

  findErrorByCode(code: string) {
    return this.repo.findErrorByCode(code);
  }
}
