import { createServer, IncomingMessage, ServerResponse } from 'node:http';
import { failures, pool, port, sessions } from './src/common/config.js';
import { ApiError, input, json, staticFile } from './src/common/http.js';
import { DbErrorLike } from './src/models/index.js';
import { AdminRoutes } from './src/routes/admin.routes.js';
import { AuthRoutes } from './src/routes/auth.routes.js';
import { CustomerRoutes } from './src/routes/customer.routes.js';
import { ManagerRoutes } from './src/routes/manager.routes.js';
import { OtpRoutes } from './src/routes/otp.routes.js';
import { AuthService } from './src/services/auth.service.js';
import { OtpService, PostgresOtpStore, readSmtpConfigFromEnv } from './src/services/otp.service.js';
import { StaffRoutes } from './src/routes/staff.routes.js';

const otpService = new OtpService({ store: new PostgresOtpStore(pool) });
const authRoutes = new AuthRoutes(new AuthService(undefined, otpService));
const otpRoutes = new OtpRoutes(otpService);
const staffRoutes = new StaffRoutes();
const adminRoutes = new AdminRoutes();
const customerRoutes = new CustomerRoutes();
const managerRoutes = new ManagerRoutes();

async function api(req: IncomingMessage, res: ServerResponse, url: URL) {
  const route = req.method + ' ' + url.pathname.slice('/api/tv2'.length);
  if (await otpRoutes.handle(req, res, route)) return;
  if (route === 'POST /auth/register') return authRoutes.register(req, res);
  if (route === 'POST /auth/reset-password') return authRoutes.resetPassword(req, res);
  if (route === 'GET /public/catalog') return json(res, 200, await customerRoutes.publicCatalog());
  if (route === 'POST /login') return authRoutes.login(req, res);
  if (route === 'GET /session' && url.searchParams.get('optional') === '1') {
    try {
      const { user } = await authRoutes.requireSession(req);
      return authRoutes.getSession(res, user);
    } catch {
      return json(res, 200, { authenticated: false });
    }
  }

  const { token, actor, user } = await authRoutes.requireSession(req);
  if (route === 'GET /session') return authRoutes.getSession(res, user);
  if (route === 'POST /logout') return authRoutes.logout(req, res, token);
  if (url.pathname.startsWith('/api/tv2/staff/')) {
    return staffRoutes.handle(req, res, route, actor, user, url);
  }

  const isManager = url.pathname.startsWith('/api/tv2/manager/');
  if (user.role !== (isManager ? 'QUAN_LY_RAP' : 'KHACH_HANG')) {
    throw new ApiError(403, 'Tài khoản không có quyền.');
  }

  const data = ['POST', 'PATCH', 'DELETE'].includes(req.method || '') ? await input(req) : {};
  if (url.pathname.startsWith('/api/tv2/manager/admin/')) {
    const entity = url.pathname.slice('/api/tv2/manager/admin/'.length);
    return adminRoutes.handle(req, res, entity, actor, data, url.searchParams);
  }

  const handled = isManager
    ? await managerRoutes.handle(res, url, route, actor, data)
    : await customerRoutes.handle(res, url, route, actor, data);
  if (!handled) throw new ApiError(404, 'Không tìm thấy chức năng.');
}

createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    if (url.pathname.startsWith('/api/tv2/')) await api(req, res, url);
    else if (req.method === 'GET') await staticFile(res, url, req);
    else throw new ApiError(405, 'Phương thức không hỗ trợ.');
  } catch (error) {
    if (res.headersSent) return res.end();
    if (error instanceof ApiError) return json(res, error.status, { message: error.message });
    const err = error as DbErrorLike;
    if (err.code === 'P0001') {
      if (err.detail) {
        const dbError = await authRoutes.findErrorByCode(err.detail);
        if (dbError) {
          return json(res, dbError.http_status, {
            code: err.detail,
            message: err.message?.slice(err.detail.length + 2) || dbError.mo_ta
          });
        }
      }
      if (err.message) return json(res, 409, { message: err.message });
    }
    if (err.code === '42501') {
      return json(res, 403, { message: err.message || 'Tài khoản không có quyền thực hiện thao tác này.' });
    }
    if (err.code === 'P0002') {
      return json(res, 404, { message: err.message || 'Không tìm thấy dữ liệu yêu cầu.' });
    }
    if (err.code === '23514') {
      return json(res, 422, { message: 'Dữ liệu vi phạm ràng buộc hợp lệ của hệ thống. Vui lòng kiểm tra lại giá trị nhập.' });
    }
    if (err.code === '23505') return json(res, 409, { message: 'Yêu cầu đã được ghi nhận hoặc dữ liệu vừa thay đổi.' });
    if (err.code === '23503') return json(res, 409, { message: 'Dữ liệu liên kết không tồn tại hoặc đang được sử dụng.' });
    if (err.code === '23514') return json(res, 422, { message: 'Giá trị nhập vi phạm quy tắc nghiệp vụ của hệ thống.' });
    if (err.code === '23502') return json(res, 422, { message: 'Thiếu trường thông tin bắt buộc.' });
    if (err.code === '22P02' || err.code === '22007' || err.code === '22008') {
      return json(res, 422, { message: 'Định dạng dữ liệu hoặc ngày giờ không hợp lệ.' });
    }
    if (err.code === '23P01') {
      return json(res, 409, {
        code: 'PHONG_TRUNG_LICH',
        message: 'Phòng đã có suất chiếu trùng thời gian hoặc chưa đủ thời gian dọn phòng.'
      });
    }
    console.error('TV2 request failed', err.code || 'internal');
    json(res, 500, { message: 'Không xử lý được yêu cầu. Vui lòng thử lại.' });
  }
}).listen(port, '127.0.0.1', () => {
  const smtp = readSmtpConfigFromEnv();
  const emailMode = smtp ? `Gmail SMTP (${smtp.host}:${smtp.port}, user=${smtp.user})` : 'Dev Mock (console + devPreviewCode)';
  console.log('XiTrum TV2 http://127.0.0.1:' + port);
  console.log('OTP Email mode: ' + emailMode + ' | OTP SMS mode: Dev Mock');
});

setInterval(() => {
  const now = Date.now();
  for (const [key, session] of sessions) if (session.until <= now) sessions.delete(key);
  for (const [key, failure] of failures) if (failure.until <= now) failures.delete(key);
  void otpRoutes.cleanup().catch((err: DbErrorLike) => {
    console.error('OTP cleanup skipped:', err?.code || 'db_unavailable');
  });
}, 300000).unref();
