import { randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import nodemailer, { Transporter } from 'nodemailer';
import type { Pool } from 'pg';

export type OtpChannel = 'EMAIL' | 'SMS';
export type OtpPurpose = 'REGISTER' | 'RESET_PASSWORD';

export type OtpErrorCode =
  | 'OTP_VALIDATION_ERROR'
  | 'OTP_COOLDOWN'
  | 'OTP_NOT_FOUND'
  | 'OTP_INVALID'
  | 'OTP_EXPIRED'
  | 'OTP_MAX_ATTEMPTS'
  | 'OTP_ALREADY_USED'
  | 'OTP_DELIVERY_FAILED';

export class OtpError extends Error {
  constructor(
    readonly status: number,
    readonly code: OtpErrorCode,
    message: string,
    readonly meta?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'OtpError';
  }
}

export interface OtpRecord {
  id: string;
  target: string;
  channel: OtpChannel;
  purpose: OtpPurpose;
  codeHash: string;
  attempts: number;
  maxAttempts: number;
  expiresAt: number;
  createdAt: number;
  usedAt: number | null;
}

export interface OtpDeliveryPayload {
  target: string;
  channel: OtpChannel;
  purpose: OtpPurpose;
  code: string;
  expiresInSeconds: number;
}

export interface OtpDeliveryResult {
  delivered: boolean;
  provider: string;
  channel: OtpChannel;
  target: string;
  devPreviewCode?: string;
}

/**
 * Giao diện gửi OTP chuẩn để dễ thay thế bằng SMTP (Nodemailer/SES/SendGrid)
 * hoặc SMS Gateway (Twilio/eSMS/Brandname) ở môi trường production.
 */
export interface OtpDeliveryProvider {
  readonly name: string;
  send(payload: OtpDeliveryPayload): Promise<OtpDeliveryResult>;
}

/**
 * Giao diện lưu trữ OTP chuẩn để dễ chuyển từ InMemory (dev)
 * sang PostgreSQL (bảng public.otp_codes) hoặc Redis ở môi trường production.
 */
export interface OtpStore {
  save(record: OtpRecord): Promise<void>;
  findLatest(target: string, channel: OtpChannel, purpose: OtpPurpose): Promise<OtpRecord | null>;
  update(record: OtpRecord): Promise<void>;
  invalidateActive(target: string, channel: OtpChannel, purpose: OtpPurpose, usedAt: number): Promise<void>;
  remove?(target: string, channel: OtpChannel, purpose: OtpPurpose): Promise<void>;
  cleanup(now: number): Promise<void>;
}

export interface RequestOtpResponse {
  ok: true;
  channel: OtpChannel;
  purpose: OtpPurpose;
  target: string;
  expiresInSeconds: number;
  resendAfterSeconds: number;
  maxAttempts: number;
  provider: string;
  message: string;
  devPreviewCode?: string;
}

export interface VerifyOtpResponse {
  ok: true;
  verified: true;
  channel: OtpChannel;
  purpose: OtpPurpose;
  target: string;
  verifiedAt: string;
  message: string;
}

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
}

export interface OtpServiceOptions {
  ttlMs?: number;
  cooldownMs?: number;
  maxAttempts?: number;
  isDev?: boolean;
  provider?: OtpDeliveryProvider;
  store?: OtpStore;
  now?: () => number;
}

const DEFAULT_TTL_MS = 5 * 60 * 1000;
const DEFAULT_COOLDOWN_MS = 60 * 1000;
const DEFAULT_MAX_ATTEMPTS = 5;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const VN_PHONE_REGEX = /^0[35789][0-9]{8}$/;
const OTP_CODE_REGEX = /^[0-9]{6}$/;

export function readSmtpConfigFromEnv(env: NodeJS.ProcessEnv = process.env): SmtpConfig | null {
  const user = env.SMTP_USER?.trim();
  const rawPass = env.SMTP_PASS?.trim();
  if (!user || !rawPass) return null;

  // Google App Password thường được copy kèm dấu cách dạng "xxxx xxxx xxxx xxxx".
  const pass = /^[a-z0-9]{4}(?:\s+[a-z0-9]{4}){3}$/i.test(rawPass)
    ? rawPass.replace(/\s+/g, '')
    : rawPass;

  const host = env.SMTP_HOST?.trim() || 'smtp.gmail.com';
  const parsedPort = Number(env.SMTP_PORT || 465);
  const port = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 465;
  const secure = port === 465;
  const from = env.SMTP_FROM?.trim() || `XiTrum Cinema <${user}>`;

  return { host, port, secure, user, pass, from };
}

function parseChannel(value: unknown): OtpChannel {
  if (value === 'EMAIL' || value === 'SMS') return value;
  throw new OtpError(422, 'OTP_VALIDATION_ERROR', 'Kênh nhận mã OTP không hợp lệ. Chỉ chấp nhận EMAIL hoặc SMS.');
}

function parsePurpose(value: unknown): OtpPurpose {
  if (value === 'REGISTER' || value === 'RESET_PASSWORD') return value;
  throw new OtpError(422, 'OTP_VALIDATION_ERROR', 'Mục đích xác thực OTP không hợp lệ.');
}

export function normalizeAndValidateTarget(rawTarget: unknown, channel: OtpChannel): string {
  if (typeof rawTarget !== 'string' || !rawTarget.trim()) {
    throw new OtpError(
      422,
      'OTP_VALIDATION_ERROR',
      channel === 'EMAIL' ? 'Vui lòng nhập địa chỉ email.' : 'Vui lòng nhập số điện thoại.'
    );
  }

  const trimmed = rawTarget.trim();
  if (channel === 'EMAIL') {
    const email = trimmed.toLowerCase();
    if (email.length > 150 || !EMAIL_REGEX.test(email)) {
      throw new OtpError(422, 'OTP_VALIDATION_ERROR', 'Email không đúng định dạng (ví dụ: ten@email.com).');
    }
    return email;
  }

  let phone = trimmed.replace(/[\s().-]/g, '');
  if (phone.startsWith('+84')) phone = '0' + phone.slice(3);
  else if (phone.startsWith('84') && phone.length === 11) phone = '0' + phone.slice(2);

  if (!VN_PHONE_REGEX.test(phone)) {
    throw new OtpError(
      422,
      'OTP_VALIDATION_ERROR',
      'Số điện thoại không hợp lệ. Vui lòng nhập SĐT di động Việt Nam 10 chữ số (ví dụ: 0901234567).'
    );
  }
  return phone;
}

export function maskTarget(target: string, channel: OtpChannel): string {
  if (channel === 'EMAIL') {
    const [local, domain] = target.split('@');
    if (!local || !domain) return target;
    const prefix = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
    return `${prefix}***@${domain}`;
  }
  if (target.length < 7) return target;
  return `${target.slice(0, 3)}****${target.slice(-3)}`;
}

function hashCode(code: string, salt?: string): string {
  const effectiveSalt = salt ?? randomBytes(16).toString('hex');
  const derived = scryptSync(code, effectiveSalt, 32).toString('hex');
  return `${effectiveSalt}:${derived}`;
}

function verifyCodeHash(code: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const actualBuf = scryptSync(code, salt, 32);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(actualBuf, expectedBuf);
}

function buildOtpEmailContent(purpose: OtpPurpose, code: string, expiresInSeconds: number) {
  const purposeLabel = purpose === 'REGISTER' ? 'Đăng ký tài khoản' : 'Đặt lại mật khẩu';
  const ttlMinutes = Math.max(1, Math.ceil(expiresInSeconds / 60));
  const ttlLabel = expiresInSeconds < 60 ? `${expiresInSeconds} giây` : `${ttlMinutes} phút`;
  const subject = `[XiTrum Cinema] Mã OTP ${purposeLabel}`;

  const text = [
    `XiTrum Cinema - ${purposeLabel}`,
    '',
    `Mã xác minh OTP của bạn là: ${code}`,
    `Mã có hiệu lực trong ${ttlLabel} và chỉ sử dụng được một lần.`,
    '',
    'Vui lòng không chia sẻ mã này cho bất kỳ ai.',
    'Nếu bạn không thực hiện yêu cầu này, hãy bỏ qua email.'
  ].join('\n');

  const html = `
<!DOCTYPE html>
<html lang="vi">
<body style="margin:0;padding:24px;background:#F8F9FF;font-family:'Be Vietnam Pro',Arial,sans-serif;color:#181C21;">
  <div style="max-width:480px;margin:0 auto;background:#FFFFFF;border:1px solid #C3C6D7;border-radius:12px;overflow:hidden;">
    <div style="background:linear-gradient(135deg,#004AC6,#712AE2);padding:20px 24px;color:#FFFFFF;">
      <div style="font-size:18px;font-weight:800;letter-spacing:-0.2px;">XiTrum Cinema</div>
      <div style="font-size:13px;opacity:0.9;margin-top:4px;">Xác minh OTP — ${purposeLabel}</div>
    </div>
    <div style="padding:24px;">
      <p style="margin:0 0 12px;font-size:14px;line-height:22px;">Xin chào,</p>
      <p style="margin:0 0 20px;font-size:14px;line-height:22px;">
        Đây là mã xác minh OTP dùng cho yêu cầu <strong>${purposeLabel}</strong> tại hệ thống rạp XiTrum Cinema:
      </p>
      <div style="text-align:center;background:#F1F3FB;border:1px dashed #004AC6;border-radius:10px;padding:18px 16px;margin-bottom:20px;">
        <span style="font-family:'JetBrains Mono',Consolas,monospace;font-size:34px;font-weight:700;letter-spacing:10px;color:#004AC6;display:inline-block;padding-left:10px;">${code}</span>
      </div>
      <p style="margin:0 0 8px;font-size:13px;line-height:20px;color:#434655;">
        • Mã OTP có hiệu lực trong <strong>${ttlLabel}</strong> và chỉ dùng <strong>1 lần</strong>.
      </p>
      <p style="margin:0 0 8px;font-size:13px;line-height:20px;color:#434655;">
        • Không chia sẻ mã này cho bất kỳ ai, kể cả nhân viên hỗ trợ.
      </p>
      <p style="margin:16px 0 0;font-size:12px;line-height:18px;color:#737686;">
        Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email.
      </p>
    </div>
  </div>
</body>
</html>`.trim();

  return { subject, text, html };
}

/**
 * Provider gửi email OTP thật qua SMTP (mặc định Gmail SMTP + Google App Password).
 */
export class SmtpEmailOtpProvider implements OtpDeliveryProvider {
  readonly name = 'smtp-email';
  private readonly transporter: Transporter;

  constructor(private readonly config: SmtpConfig, transporter?: Transporter) {
    this.transporter =
      transporter ??
      nodemailer.createTransport({
        host: config.host,
        port: config.port,
        secure: config.secure,
        auth: {
          user: config.user,
          pass: config.pass
        }
      });
  }

  async send(payload: OtpDeliveryPayload): Promise<OtpDeliveryResult> {
    if (payload.channel !== 'EMAIL') {
      throw new OtpError(500, 'OTP_DELIVERY_FAILED', 'Kênh gửi không được hỗ trợ bởi SMTP provider.');
    }

    const { subject, text, html } = buildOtpEmailContent(payload.purpose, payload.code, payload.expiresInSeconds);

    try {
      const info = await this.transporter.sendMail({
        from: this.config.from,
        to: payload.target,
        subject,
        text,
        html
      });
      console.info(
        `[OTP][SMTP] Đã gửi email OTP tới ${payload.target} | messageId: ${info?.messageId || 'n/a'}`
      );
      return {
        delivered: true,
        provider: this.name,
        channel: payload.channel,
        target: payload.target
        // Tuyệt đối không trả devPreviewCode khi đã gửi email thật thành công.
      };
    } catch (error) {
      const err = error as { code?: string; responseCode?: number; response?: string; message?: string };
      console.error('[OTP][SMTP] Gửi email thất bại:', {
        host: this.config.host,
        port: this.config.port,
        secure: this.config.secure,
        user: this.config.user,
        to: payload.target,
        code: err?.code,
        responseCode: err?.responseCode,
        response: err?.response,
        message: err?.message
      });
      throw new OtpError(
        502,
        'OTP_DELIVERY_FAILED',
        'Không thể gửi email xác thực OTP lúc này. Vui lòng kiểm tra lại cấu hình SMTP hoặc thử lại sau.'
      );
    }
  }
}

/**
 * Provider giả lập môi trường dev: không gửi email/SMS thật ra ngoài,
 * chỉ log ra console server và trả về cờ devPreviewCode để kiểm thử.
 */
export class DevMockOtpProvider implements OtpDeliveryProvider {
  readonly name = 'dev-mock';

  async send(payload: OtpDeliveryPayload): Promise<OtpDeliveryResult> {
    const purposeLabel = payload.purpose === 'REGISTER' ? 'Đăng ký tài khoản' : 'Đặt lại mật khẩu';
    const channelLabel = payload.channel === 'EMAIL' ? 'Email' : 'SMS';
    console.info(
      `[OTP][DEV][${channelLabel}] Mục đích: ${purposeLabel} | Đích: ${payload.target} | Mã OTP: ${payload.code} (hết hạn sau ${payload.expiresInSeconds}s)`
    );
    return {
      delivered: true,
      provider: this.name,
      channel: payload.channel,
      target: payload.target,
      devPreviewCode: payload.code
    };
  }
}

/**
 * Điều phối kênh gửi:
 * - EMAIL + đã có SMTP_USER/SMTP_PASS -> gửi email thật qua Gmail SMTP (Nodemailer)
 * - Chưa có SMTP hoặc kênh SMS -> fallback sang DevMockOtpProvider
 */
export class RoutingOtpProvider implements OtpDeliveryProvider {
  readonly name = 'routing';
  private cachedConfigKey = '';
  private cachedSmtpProvider: SmtpEmailOtpProvider | null = null;

  constructor(
    private readonly fallbackProvider: OtpDeliveryProvider = new DevMockOtpProvider(),
    private readonly resolveSmtpConfig: () => SmtpConfig | null = () => readSmtpConfigFromEnv(),
    private readonly smtpFactory: (config: SmtpConfig) => OtpDeliveryProvider = (cfg) => new SmtpEmailOtpProvider(cfg)
  ) {}

  private getSmtpProvider(config: SmtpConfig): OtpDeliveryProvider {
    const key = `${config.host}|${config.port}|${config.secure}|${config.user}|${config.from}|${config.pass}`;
    if (this.cachedSmtpProvider && this.cachedConfigKey === key) {
      return this.cachedSmtpProvider;
    }
    this.cachedConfigKey = key;
    this.cachedSmtpProvider = this.smtpFactory(config) as SmtpEmailOtpProvider;
    return this.cachedSmtpProvider;
  }

  async send(payload: OtpDeliveryPayload): Promise<OtpDeliveryResult> {
    if (payload.channel === 'EMAIL') {
      const smtpConfig = this.resolveSmtpConfig();
      if (smtpConfig) {
        return this.getSmtpProvider(smtpConfig).send(payload);
      }
    }
    return this.fallbackProvider.send(payload);
  }
}

/**
 * Kho lưu trữ OTP trong bộ nhớ (phù hợp cho dev/mock khi chưa gắn DB/Redis).
 */
export class InMemoryOtpStore implements OtpStore {
  private readonly records = new Map<string, OtpRecord>();

  private key(target: string, channel: OtpChannel, purpose: OtpPurpose): string {
    return `${purpose}:${channel}:${target}`;
  }

  async save(record: OtpRecord): Promise<void> {
    this.records.set(this.key(record.target, record.channel, record.purpose), { ...record });
  }

  async findLatest(target: string, channel: OtpChannel, purpose: OtpPurpose): Promise<OtpRecord | null> {
    const existing = this.records.get(this.key(target, channel, purpose));
    return existing ? { ...existing } : null;
  }

  async update(record: OtpRecord): Promise<void> {
    this.records.set(this.key(record.target, record.channel, record.purpose), { ...record });
  }

  async invalidateActive(target: string, channel: OtpChannel, purpose: OtpPurpose, usedAt: number): Promise<void> {
    const k = this.key(target, channel, purpose);
    const existing = this.records.get(k);
    if (existing && existing.usedAt === null) {
      this.records.set(k, { ...existing, usedAt });
    }
  }

  async remove(target: string, channel: OtpChannel, purpose: OtpPurpose): Promise<void> {
    this.records.delete(this.key(target, channel, purpose));
  }

  async cleanup(now: number): Promise<void> {
    const graceMs = 10 * 60 * 1000;
    for (const [key, record] of this.records.entries()) {
      if (record.expiresAt + graceMs < now) this.records.delete(key);
    }
  }
}

/**
 * Kho lưu trữ OTP trên PostgreSQL (bảng public.otp_codes).
 */
export class PostgresOtpStore implements OtpStore {
  constructor(private readonly db: Pool, private readonly maxAttempts: number = DEFAULT_MAX_ATTEMPTS) {}

  async save(record: OtpRecord): Promise<void> {
    await this.db.query(
      `INSERT INTO public.otp_codes (target, purpose, code_hash, attempts, expires_at, used_at, created_at)
       VALUES ($1, $2, $3, $4, to_timestamp($5 / 1000.0), $6, to_timestamp($7 / 1000.0))`,
      [
        record.target,
        record.purpose,
        record.codeHash,
        record.attempts,
        record.expiresAt,
        record.usedAt !== null ? new Date(record.usedAt) : null,
        record.createdAt
      ]
    );
  }

  async findLatest(target: string, channel: OtpChannel, purpose: OtpPurpose): Promise<OtpRecord | null> {
    const { rows } = await this.db.query(
      `SELECT id::text AS id, target, purpose, code_hash AS "codeHash", attempts,
              (extract(epoch FROM expires_at) * 1000)::bigint AS "expiresAt",
              (extract(epoch FROM created_at) * 1000)::bigint AS "createdAt",
              CASE WHEN used_at IS NULL THEN NULL ELSE (extract(epoch FROM used_at) * 1000)::bigint END AS "usedAt"
       FROM public.otp_codes
       WHERE target = $1 AND purpose = $2
       ORDER BY id DESC
       LIMIT 1`,
      [target, purpose]
    );
    if (!rows.length) return null;
    const row = rows[0];
    return {
      id: String(row.id),
      target: String(row.target),
      channel,
      purpose: row.purpose as OtpPurpose,
      codeHash: String(row.codeHash),
      attempts: Number(row.attempts),
      maxAttempts: this.maxAttempts,
      expiresAt: Number(row.expiresAt),
      createdAt: Number(row.createdAt),
      usedAt: row.usedAt === null ? null : Number(row.usedAt)
    };
  }

  async update(record: OtpRecord): Promise<void> {
    await this.db.query(
      `UPDATE public.otp_codes
       SET attempts = $2,
           code_hash = $3,
           used_at = CASE WHEN $4::bigint IS NULL THEN NULL ELSE to_timestamp($4::bigint / 1000.0) END
       WHERE id = $1::bigint`,
      [record.id, record.attempts, record.codeHash, record.usedAt]
    );
  }

  async invalidateActive(target: string, _channel: OtpChannel, purpose: OtpPurpose, usedAt: number): Promise<void> {
    await this.db.query(
      `UPDATE public.otp_codes
       SET used_at = to_timestamp($3 / 1000.0),
           code_hash = CASE WHEN code_hash LIKE 'CONSUMED:%' THEN code_hash ELSE 'CONSUMED:' || code_hash END
       WHERE target = $1 AND purpose = $2 AND used_at IS NULL`,
      [target, purpose, usedAt]
    );
  }

  async remove(target: string, _channel: OtpChannel, purpose: OtpPurpose): Promise<void> {
    await this.db.query(
      `DELETE FROM public.otp_codes
       WHERE id = (
         SELECT id FROM public.otp_codes WHERE target = $1 AND purpose = $2 ORDER BY id DESC LIMIT 1
       )`,
      [target, purpose]
    );
  }

  async cleanup(now: number): Promise<void> {
    const cutoff = now - 24 * 60 * 60 * 1000;
    await this.db.query(`DELETE FROM public.otp_codes WHERE expires_at < to_timestamp($1 / 1000.0)`, [cutoff]);
  }
}

function readPositiveSecondsEnv(name: string, fallbackMs: number): number {
  const raw = process.env[name];
  if (!raw) return fallbackMs;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallbackMs;
  return Math.round(parsed * 1000);
}

export class OtpService {
  private readonly ttlMs: number;
  private readonly cooldownMs: number;
  private readonly maxAttempts: number;
  private readonly isDev: boolean;
  private readonly provider: OtpDeliveryProvider;
  private readonly store: OtpStore;
  private readonly now: () => number;

  constructor(options: OtpServiceOptions = {}) {
    this.ttlMs = options.ttlMs ?? readPositiveSecondsEnv('OTP_TTL_SECONDS', DEFAULT_TTL_MS);
    this.cooldownMs = options.cooldownMs ?? readPositiveSecondsEnv('OTP_COOLDOWN_SECONDS', DEFAULT_COOLDOWN_MS);
    this.maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
    this.isDev = options.isDev ?? process.env.NODE_ENV !== 'production';
    this.provider = options.provider ?? new RoutingOtpProvider();
    this.store = options.store ?? new InMemoryOtpStore();
    this.now = options.now ?? (() => Date.now());
  }

  async requestOtp(targetInput: unknown, channelInput: unknown, purposeInput: unknown): Promise<RequestOtpResponse> {
    const channel = parseChannel(channelInput);
    const purpose = parsePurpose(purposeInput);
    const target = normalizeAndValidateTarget(targetInput, channel);
    const now = this.now();

    const latest = await this.store.findLatest(target, channel, purpose);
    if (latest) {
      const elapsed = now - latest.createdAt;
      if (elapsed < this.cooldownMs) {
        const retryAfterSeconds = Math.max(1, Math.ceil((this.cooldownMs - elapsed) / 1000));
        throw new OtpError(
          429,
          'OTP_COOLDOWN',
          `Vui lòng chờ ${retryAfterSeconds} giây trước khi gửi lại mã OTP.`,
          { retryAfterSeconds }
        );
      }
      await this.store.invalidateActive(target, channel, purpose, now);
    }

    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    const codeHash = hashCode(code);
    const record: OtpRecord = {
      id: randomBytes(12).toString('hex'),
      target,
      channel,
      purpose,
      codeHash,
      attempts: 0,
      maxAttempts: this.maxAttempts,
      createdAt: now,
      expiresAt: now + this.ttlMs,
      usedAt: null
    };

    await this.store.save(record);

    const expiresInSeconds = Math.max(1, Math.round(this.ttlMs / 1000));
    const resendAfterSeconds = Math.max(1, Math.round(this.cooldownMs / 1000));

    let delivery: OtpDeliveryResult;
    try {
      delivery = await this.provider.send({
        target,
        channel,
        purpose,
        code,
        expiresInSeconds
      });
    } catch (error) {
      // Nếu gửi thất bại (ví dụ lỗi SMTP), xóa bản ghi mới lưu để người dùng thử lại ngay.
      if (this.store.remove) {
        await this.store.remove(target, channel, purpose);
      } else {
        await this.store.invalidateActive(target, channel, purpose, now);
      }
      throw error;
    }

    const masked = maskTarget(target, channel);
    const isRealEmail = delivery.provider === 'smtp-email';
    const message = isRealEmail
      ? `Mã OTP 6 chữ số đã được gửi tới email ${masked}. Vui lòng kiểm tra hộp thư (kể cả mục Spam/Quảng cáo).`
      : `Mã OTP 6 chữ số đã được gửi qua ${channel === 'EMAIL' ? 'email' : 'SMS'} tới ${masked}.`;

    return {
      ok: true,
      channel,
      purpose,
      target: masked,
      expiresInSeconds,
      resendAfterSeconds,
      maxAttempts: this.maxAttempts,
      provider: delivery.provider,
      message,
      ...(!isRealEmail && this.isDev && delivery.devPreviewCode ? { devPreviewCode: delivery.devPreviewCode } : {})
    };
  }

  async verifyOtp(
    targetInput: unknown,
    channelInput: unknown,
    purposeInput: unknown,
    codeInput: unknown
  ): Promise<VerifyOtpResponse> {
    const channel = parseChannel(channelInput);
    const purpose = parsePurpose(purposeInput);
    const target = normalizeAndValidateTarget(targetInput, channel);

    const code = typeof codeInput === 'string' ? codeInput.trim() : '';
    if (!OTP_CODE_REGEX.test(code)) {
      throw new OtpError(422, 'OTP_VALIDATION_ERROR', 'Mã OTP phải gồm đúng 6 chữ số.');
    }

    const record = await this.store.findLatest(target, channel, purpose);
    if (!record) {
      throw new OtpError(
        404,
        'OTP_NOT_FOUND',
        'Không tìm thấy mã OTP cho thông tin này. Vui lòng bấm "Gửi mã OTP".'
      );
    }

    if (record.usedAt !== null) {
      throw new OtpError(
        409,
        'OTP_ALREADY_USED',
        'Mã OTP này đã được sử dụng hoặc đã bị thay thế. Vui lòng gửi lại mã mới.'
      );
    }

    const now = this.now();
    if (now >= record.expiresAt) {
      throw new OtpError(
        410,
        'OTP_EXPIRED',
        'Mã OTP đã hết hạn. Vui lòng bấm "Gửi lại mã" để nhận mã mới.'
      );
    }

    if (record.attempts >= record.maxAttempts) {
      throw new OtpError(
        429,
        'OTP_MAX_ATTEMPTS',
        `Bạn đã nhập sai quá ${record.maxAttempts} lần. Vui lòng bấm "Gửi lại mã" để nhận mã mới.`,
        { remainingAttempts: 0, maxAttempts: record.maxAttempts }
      );
    }

    const matched = verifyCodeHash(code, record.codeHash);
    if (!matched) {
      record.attempts += 1;
      await this.store.update(record);
      const remainingAttempts = Math.max(0, record.maxAttempts - record.attempts);
      if (remainingAttempts === 0) {
        throw new OtpError(
          429,
          'OTP_MAX_ATTEMPTS',
          `Bạn đã nhập sai ${record.maxAttempts}/${record.maxAttempts} lần. Mã OTP đã bị khóa, vui lòng gửi lại mã mới.`,
          { remainingAttempts: 0, maxAttempts: record.maxAttempts }
        );
      }
      throw new OtpError(
        400,
        'OTP_INVALID',
        `Mã OTP không đúng. Bạn còn ${remainingAttempts} lần thử.`,
        { remainingAttempts, maxAttempts: record.maxAttempts }
      );
    }

    record.usedAt = now;
    await this.store.update(record);

    return {
      ok: true,
      verified: true,
      channel,
      purpose,
      target: maskTarget(target, channel),
      verifiedAt: new Date(now).toISOString(),
      message: 'Xác minh mã OTP thành công.'
    };
  }

  async requireAndConsumeVerified(
    targetInput: unknown,
    channelInput: unknown,
    purposeInput: unknown,
    withinMs = 15 * 60 * 1000
  ): Promise<{ target: string; channel: OtpChannel }> {
    const channel = parseChannel(channelInput);
    const purpose = parsePurpose(purposeInput);
    const target = normalizeAndValidateTarget(targetInput, channel);
    const record = await this.store.findLatest(target, channel, purpose);
    const now = this.now();
    if (
      !record ||
      record.usedAt === null ||
      record.codeHash.startsWith('CONSUMED:') ||
      now - record.usedAt > withinMs
    ) {
      throw new OtpError(
        403,
        'OTP_NOT_FOUND',
        'Phiên xác minh OTP chưa hoàn tất hoặc đã hết hiệu lực. Vui lòng xác minh lại mã OTP.'
      );
    }
    record.codeHash = 'CONSUMED:' + record.codeHash;
    await this.store.update(record);
    return { target, channel };
  }

  async cleanup(): Promise<void> {
    await this.store.cleanup(this.now());
  }
}

export const defaultOtpService = new OtpService();
