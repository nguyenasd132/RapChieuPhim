import { readFile } from 'node:fs/promises';
import { createServer, ServerResponse } from 'node:http';
import { extname, resolve } from 'node:path';
import { OtpRoutes } from './src/routes/otp.routes.js';
import { readSmtpConfigFromEnv } from './src/services/otp.service.js';

const port = Number(process.env.PORT || 3000);
const root = resolve(__dirname, '..');
const otpRoutes = new OtpRoutes();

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
  '.ico': 'image/x-icon'
};

function json(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function serveStatic(res: ServerResponse, url: URL) {
  const path = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
  const type = mime[extname(path)];
  if (
    !type ||
    /[\\:]/.test(path) ||
    path.split('/').some(p => p.startsWith('.')) ||
    (path !== '/index.html' && !/^\/(web|mobile|admin|staff|assets)\//.test(path))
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
      return json(res, 404, { ok: false, message: 'Dev OTP server chỉ hỗ trợ /api/tv2/otp/request và /api/tv2/otp/verify.' });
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
