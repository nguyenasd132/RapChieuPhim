import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, IncomingMessage, ServerResponse } from 'node:http';
import { extname, resolve } from 'node:path';
import { OtpRoutes } from './src/routes/otp.routes.js';
import { readSmtpConfigFromEnv } from './src/services/otp.service.js';

const port = Number(process.env.PORT || 3000);
const root = resolve(__dirname, '..');
const otpRoutes = new OtpRoutes();
const devSessions = new Map<string, { id: string; name: string; email: string; role: string; until: number }>();

function readCookie(req: IncomingMessage): string | undefined {
  return req.headers.cookie?.match(/(?:^|;\s*)xitrum_session=([0-9a-f-]+)/)?.[1];
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(Buffer.from(c));
  if (!chunks.length) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function displayNameFromEmail(email: string): string {
  const local = email.split('@')[0] || 'Thành viên';
  return local
    .replace(/[._-]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ') || 'Thành viên XiTrum';
}

const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8'
};

function json(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function serveStatic(res: ServerResponse, url: URL) {
  if (url.pathname === '/') {
    res.writeHead(302, { Location: '/web/trang-chu.html', 'Cache-Control': 'no-store' });
    res.end();
    return;
  }
  const path = decodeURIComponent(url.pathname);
  const type = mime[extname(path)];
  if (
    !type ||
    /[\\:]/.test(path) ||
    path.split('/').some(p => p.startsWith('.')) ||
    (path !== '/index.html' && path !== '/danh-muc.html' && path !== '/xitrum_cinemas_design_system.md' && !/^\/(web|mobile|admin|staff|assets)\//.test(path))
  ) {
    return json(res, 404, { ok: false, message: 'Không tìm thấy trang.' });
  }
  const filePath = path === '/assets/jsqr.js' ? require.resolve('jsqr') : resolve(root, '.' + path);
  try {
    const bytes = await readFile(filePath);
    res.writeHead(200, { 'Content-Type': type });
    res.end(bytes);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return json(res, 404, { ok: false, message: 'Không tìm thấy trang.' });
    }
    throw error;
  }
}

createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    if (url.pathname.startsWith('/api/tv2/')) {
      const route = (req.method || 'GET') + ' ' + url.pathname.slice('/api/tv2'.length);
      if (await otpRoutes.handle(req, res, route)) return;
      if (route === 'POST /auth/register') {
        const body = await readJsonBody(req);
        return json(res, 201, { ok: true, devMode: true, user: { name: String(body.name || 'Thành viên') } });
      }
      if (route === 'POST /auth/reset-password') {
        return json(res, 200, { ok: true, devMode: true });
      }
      if (route === 'POST /login') {
        const body = await readJsonBody(req);
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '');
        if (!email || !password) {
          return json(res, 422, { ok: false, message: 'Vui lòng nhập đầy đủ email và mật khẩu.' });
        }
        const token = randomUUID();
        const role = email.startsWith('admin') || email.startsWith('quanly')
          ? 'QUAN_LY_RAP'
          : email.startsWith('staff') || email.startsWith('nhanvien')
            ? 'NHAN_VIEN_BAN_VE'
            : 'KHACH_HANG';
        devSessions.set(token, {
          id: 'dev-' + token.slice(0, 8),
          name: displayNameFromEmail(email),
          email,
          role,
          until: Date.now() + 28800000
        });
        res.setHeader('Set-Cookie', `xitrum_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800`);
        return json(res, 200, { ok: true, devMode: true });
      }
      if (route === 'GET /session') {
        const token = readCookie(req);
        const sess = token ? devSessions.get(token) : undefined;
        if (!sess || sess.until <= Date.now()) {
          return json(res, 401, { ok: false, message: 'Vui lòng đăng nhập.' });
        }
        return json(res, 200, {
          id: sess.id,
          name: sess.name,
          email: sess.email,
          role: sess.role,
          demo: true,
          policy: { minutes: 120, percent: 80 }
        });
      }
      if (route === 'POST /logout') {
        const token = readCookie(req);
        if (token) devSessions.delete(token);
        res.setHeader('Set-Cookie', 'xitrum_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
        return json(res, 200, { ok: true });
      }
      return json(res, 404, {
        ok: false,
        message: 'Dev OTP server chỉ hỗ trợ OTP và phiên đăng nhập mô phỏng. Chạy `npm --prefix GiaoDien start` (cùng DATABASE_URL) cho toàn bộ API rạp.'
      });
    }
    if (req.method === 'GET') return await serveStatic(res, url);
    return json(res, 405, { ok: false, message: 'Phương thức không hỗ trợ.' });
  } catch (error) {
    console.error('OTP dev server error:', error);
    if (!res.headersSent) json(res, 500, { ok: false, message: 'Không xử lý được yêu cầu.' });
  }
}).listen(port, '127.0.0.1', () => {
  const ttlSec = process.env.OTP_TTL_SECONDS || '300';
  const cooldownSec = process.env.OTP_COOLDOWN_SECONDS || '60';
  const smtp = readSmtpConfigFromEnv();
  const emailMode = smtp ? `Gmail SMTP (${smtp.host}:${smtp.port}, user=${smtp.user})` : 'Dev Mock (console + devPreviewCode)';
  console.log(`XiTrum OTP Dev Server http://127.0.0.1:${port}`);
  console.log(`  - Web Đăng ký:        http://127.0.0.1:${port}/web/dang-ky.html`);
  console.log(`  - Web Quên mật khẩu:  http://127.0.0.1:${port}/web/quen-mat-khau.html`);
  console.log(`  - Mobile Đăng ký:     http://127.0.0.1:${port}/mobile/dang-ky.html`);
  console.log(`  - Mobile Quên MK:     http://127.0.0.1:${port}/mobile/quen-mat-khau.html`);
  console.log(`  - Kênh Email: ${emailMode}`);
  console.log(`  - Kênh SMS:   Dev Mock (console + devPreviewCode)`);
  console.log(`  - OTP TTL: ${ttlSec}s | Cooldown: ${cooldownSec}s | Max attempts: 5`);
});

setInterval(() => {
  void otpRoutes.cleanup();
}, 300000).unref();
