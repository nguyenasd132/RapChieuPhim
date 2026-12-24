import { pool } from '../common/config.js';
import { AuthUser } from '../models/index.js';

export class AuthRepository {
  async findLoginUser(email: string, password: string): Promise<string | null> {
    const result = await pool.query(`SELECT ma_nguoi_dung AS id FROM nguoi_dung WHERE lower(email)=$1
      AND trang_thai='HOAT_DONG' AND NOT must_change_password AND (locked_until IS NULL OR locked_until<=now())
      AND mat_khau_hash=crypt($2,mat_khau_hash)`, [email, password]);
    return result.rowCount ? result.rows[0].id : null;
  }

  async findActiveUser(userId: string): Promise<AuthUser | null> {
    const account = await pool.query(
      "SELECT ho_ten AS name,ma_vai_tro AS role FROM nguoi_dung WHERE ma_nguoi_dung=$1 AND trang_thai='HOAT_DONG'",
      [userId]
    );
    return account.rowCount ? (account.rows[0] as AuthUser) : null;
  }

  async getRefundPolicy() {
    const policy = await pool.query(`SELECT coalesce(fn_cau_hinh('hoan_ve','truoc_gio_chieu_phut')::int,1440) AS minutes,
      coalesce(fn_cau_hinh('hoan_ve','ty_le_hoan_phan_tram')::int,100) AS percent`);
    return policy.rows[0];
  }

  async findErrorByCode(code: string) {
    const result = await pool.query('SELECT http_status,mo_ta FROM ma_loi WHERE ma_loi=$1', [code]).catch(() => undefined);
    return result?.rowCount ? result.rows[0] : null;
  }
}
