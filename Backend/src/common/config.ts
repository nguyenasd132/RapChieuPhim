import { resolve } from 'node:path';
import { Pool } from 'pg';

if (!process.env.DATABASE_URL) throw new Error('Cần biến DATABASE_URL.');

export const pool = new Pool({ connectionString: process.env.DATABASE_URL });
export const demoWallets = new Map([['MOMO', 1000000], ['ZALOPAY', 30000]]);
export const demo = process.env.TV2_DEMO_GATEWAY === '1';
export const secure = process.env.TV2_SECURE_COOKIE === '1' ? '; Secure' : '';
export const port = Number(process.env.PORT || 3000);
export const root = resolve(__dirname, '..', '..', '..');
export const sessions = new Map<string, { id: string; until: number }>();
export const failures = new Map<string, { count: number; until: number }>();
export const screeningJoin = 'JOIN suat_chieu s USING(ma_suat) JOIN phong_chieu p USING(ma_phong)';
