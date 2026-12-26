import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { IncomingMessage, ServerResponse } from 'node:http';
import { extname, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { PoolClient } from 'pg';
import { pool, root } from './config.js';

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export function json(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

export function id(value: unknown): string {
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,17}$/.test(value)) {
    throw new ApiError(422, 'Mã dữ liệu không hợp lệ.');
  }
  return value;
}

export function field(value: unknown, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new ApiError(422, 'Kiểm tra lại dữ liệu bắt buộc.');
  }
  return value.trim();
}

export async function input(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (req.headers['sec-fetch-site'] === 'cross-site') throw new ApiError(403, 'Yêu cầu khác trang bị từ chối.');
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw new ApiError(415, 'Yêu cầu cần dữ liệu JSON.');
  const buffers: Buffer[] = [];
  let size = 0;
  for await (const data of req) {
    const chunk = Buffer.from(data);
    size += chunk.length;
    if (size > 16000) throw new ApiError(413, 'Dữ liệu quá dài.');
    buffers.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(buffers).toString());
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch { /* Dùng thông báo JSON chung. */ }
  throw new ApiError(400, 'JSON không hợp lệ.');
}

export async function transaction<T>(actor: string, fn: (db: PoolClient) => Promise<T>) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query("SELECT set_config('xitrum.actor_id',$1,true)", [actor]);
    const result = await fn(db);
    await db.query('COMMIT');
    return result;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally {
    db.release();
  }
}

export function cookie(req: IncomingMessage) {
  return req.headers.cookie?.match(/(?:^|;\s*)xitrum_session=([0-9a-f-]+)/)?.[1];
}

export async function queryRows(sql: string, args: unknown[] = []) {
  return (await pool.query(sql, args)).rows;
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
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.md': 'text/markdown; charset=utf-8'
};

const compressible = new Set(['.html', '.js', '.css', '.svg', '.md']);
const longCache = new Set(['.png', '.jpg', '.jpeg', '.webp', '.avif', '.gif', '.svg', '.woff2', '.ico', '.mp4', '.webm']);
const streamMedia = new Set(['.mp4', '.webm']);
const staticCache = new Map<string, { etag: string; mtimeMs: number; size: number; raw: Buffer; gz: Buffer | null }>();

export async function staticFile(res: ServerResponse, url: URL, req?: IncomingMessage) {
  if (url.pathname === '/') {
    res.writeHead(302, { Location: '/web/trang-chu.html', 'Cache-Control': 'no-store' });
    res.end();
    return;
  }
  const path = decodeURIComponent(url.pathname);
  const ext = extname(path).toLowerCase();
  const type = mime[ext];
  if (!type || /[\\:]/.test(path) || path.split('/').some(p => p.startsWith('.')) ||
      (path !== '/index.html' && path !== '/danh-muc.html' && path !== '/xitrum_cinemas_design_system.md' && !/^\/(web|mobile|admin|staff|assets)\//.test(path))) {
    throw new ApiError(404, 'Không tìm thấy trang.');
  }
  const localPath = path === '/assets/jsqr.js' ? require.resolve('jsqr') : resolve(root, '.' + path);
  const info = await stat(localPath).catch(error => {
    if (error.code === 'ENOENT') throw new ApiError(404, 'Không tìm thấy trang.');
    throw error;
  });
  const etag = `W/"${info.size.toString(16)}-${Math.trunc(info.mtimeMs).toString(16)}"`;
  const cacheControl = longCache.has(ext)
    ? 'public, max-age=86400'
    : ext === '.html'
      ? 'no-cache'
      : 'public, max-age=0, must-revalidate';

  if (req?.headers['if-none-match'] === etag) {
    res.writeHead(304, { ETag: etag, 'Cache-Control': cacheControl });
    res.end();
    return;
  }

  if (streamMedia.has(ext)) {
    const range = req?.headers.range;
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (m) {
        const start = m[1] ? Number(m[1]) : 0;
        const end = m[2] ? Math.min(Number(m[2]), info.size - 1) : info.size - 1;
        if (start >= info.size || start > end) {
          res.writeHead(416, { 'Content-Range': `bytes */${info.size}` });
          res.end();
          return;
        }
        res.writeHead(206, {
          'Content-Type': type,
          'Content-Range': `bytes ${start}-${end}/${info.size}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(end - start + 1),
          'Cache-Control': cacheControl,
          ETag: etag
        });
        createReadStream(localPath, { start, end }).pipe(res);
        return;
      }
    }
    res.writeHead(200, {
      'Content-Type': type,
      'Accept-Ranges': 'bytes',
      'Content-Length': String(info.size),
      'Cache-Control': cacheControl,
      ETag: etag
    });
    createReadStream(localPath).pipe(res);
    return;
  }

  let entry = staticCache.get(localPath);
  if (!entry || entry.mtimeMs !== info.mtimeMs || entry.size !== info.size) {
    const raw = await readFile(localPath);
    const gz = compressible.has(ext) && raw.length >= 1024 ? gzipSync(raw, { level: 6 }) : null;
    entry = { etag, mtimeMs: info.mtimeMs, size: info.size, raw, gz };
    if (staticCache.size > 200) staticCache.clear();
    staticCache.set(localPath, entry);
  }

  const acceptsGzip = Boolean(entry.gz && /\bgzip\b/i.test(String(req?.headers['accept-encoding'] || '')));
  const headers: Record<string, string> = {
    'Content-Type': type,
    'Cache-Control': cacheControl,
    ETag: entry.etag,
    Vary: 'Accept-Encoding'
  };
  if (acceptsGzip && entry.gz) {
    headers['Content-Encoding'] = 'gzip';
    res.writeHead(200, headers);
    res.end(entry.gz);
  } else {
    res.writeHead(200, headers);
    res.end(entry.raw);
  }
}
