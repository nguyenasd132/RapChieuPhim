import { IncomingMessage, ServerResponse } from 'node:http';
import { defaultOtpService, OtpError, OtpService } from '../services/otp.service.js';

function sendJson(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (req.headers['sec-fetch-site'] === 'cross-site') {
    throw new OtpError(403, 'OTP_VALIDATION_ERROR', 'Yêu cầu khác trang bị từ chối.');
  }
  if (req.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    throw new OtpError(415, 'OTP_VALIDATION_ERROR', 'Yêu cầu cần dữ liệu JSON.');
  }
  const buffers: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.from(chunk);
    size += buf.length;
    if (size > 16000) {
      throw new OtpError(413, 'OTP_VALIDATION_ERROR', 'Dữ liệu quá dài.');
    }
    buffers.push(buf);
  }
  try {
    const parsed = JSON.parse(Buffer.concat(buffers).toString('utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    /* Trả thông báo JSON chung. */
  }
  throw new OtpError(400, 'OTP_VALIDATION_ERROR', 'Dữ liệu JSON không hợp lệ.');
}

export class OtpRoutes {
  constructor(private readonly service: OtpService = defaultOtpService) {}

  async handle(req: IncomingMessage, res: ServerResponse, route: string): Promise<boolean> {
    if (route === 'POST /otp/request') {
      await this.request(req, res);
      return true;
    }
    if (route === 'POST /otp/verify') {
      await this.verify(req, res);
      return true;
    }
    return false;
  }

  async request(req: IncomingMessage, res: ServerResponse) {
    try {
      const data = await readJsonBody(req);
      const result = await this.service.requestOtp(data.target, data.channel, data.purpose);
      return sendJson(res, 200, result);
    } catch (error) {
      if (error instanceof OtpError) {
        return sendJson(res, error.status, {
          ok: false,
          code: error.code,
          message: error.message,
          ...(error.meta ?? {})
        });
      }
      throw error;
    }
  }

  async verify(req: IncomingMessage, res: ServerResponse) {
    try {
      const data = await readJsonBody(req);
      const result = await this.service.verifyOtp(data.target, data.channel, data.purpose, data.code);
      return sendJson(res, 200, result);
    } catch (error) {
      if (error instanceof OtpError) {
        return sendJson(res, error.status, {
          ok: false,
          code: error.code,
          message: error.message,
          ...(error.meta ?? {})
        });
      }
      throw error;
    }
  }

  cleanup() {
    return this.service.cleanup();
  }
}
