import { pool } from '../common/config.js';
import { ApiError } from '../common/http.js';
import { AuthUser } from '../models/index.js';

export class AuthRepository {
  async findLoginUser(identifier: string, password: string): Promise<string | null> {
    const result = await pool.query(`SELECT ma_nguoi_dung AS id FROM nguoi_dung WHERE (lower(email)=$1 OR so_dien_thoai=$1)
      AND trang_thai='HOAT_DONG' AND NOT must_change_password AND (locked_until IS NULL OR locked_until<=now())
      AND mat_khau_hash=crypt($2,mat_khau_hash)`, [identifier, password]);
    return result.rowCount ? result.rows[0].id : null;
  }

  async registerCustomer(name: string, target: string, channel: 'EMAIL' | 'SMS', password: string) {
    const email = channel === 'EMAIL' ? target : null;
    const phone = channel === 'SMS' ? target : null;
    const dup = await pool.query(
      'SELECT ma_nguoi_dung FROM nguoi_dung WHERE ($1::text IS NOT NULL AND lower(email)=$1) OR ($2::text IS NOT NULL AND so_dien_thoai=$2) LIMIT 1',
      [email, phone]
    );
    if (dup.rowCount) {
      throw new ApiError(409, channel === 'EMAIL' ? 'Email này đã được đăng ký tài khoản.' : 'Số điện thoại này đã được đăng ký tài khoản.');
    }
    const inserted = await pool.query(
      `INSERT INTO nguoi_dung(
         ma_vai_tro,ho_ten,email,so_dien_thoai,mat_khau_hash,ma_the_tv,membership_tier_id,email_verified_at,phone_verified_at
       )
       VALUES(
         'KHACH_HANG',$1,$2,$3,crypt($4,gen_salt('bf')),
         'XT'||to_char(clock_timestamp(),'YYMMDDHH24MISS')||lpad((floor(random()*900)+100)::int::text,3,'0'),
         (SELECT id FROM membership_tiers ORDER BY sort_order ASC,id ASC LIMIT 1),
         CASE WHEN $5::boolean THEN now() END,
         CASE WHEN NOT $5::boolean THEN now() END
       )
       RETURNING ma_nguoi_dung AS id,ho_ten AS name,email,so_dien_thoai AS phone,ma_the_tv AS "memberCard"`,
      [name, email, phone, password, channel === 'EMAIL']
    );
    return inserted.rows[0];
  }

  async resetCustomerPassword(target: string, channel: 'EMAIL' | 'SMS', newPassword: string) {
    const updated = await pool.query(
      `UPDATE nguoi_dung
       SET mat_khau_hash=crypt($2,gen_salt('bf')),
           must_change_password=false,
           failed_login_count=0,
           locked_until=NULL
       WHERE ${channel === 'EMAIL' ? 'lower(email)=$1' : 'so_dien_thoai=$1'}
         AND trang_thai='HOAT_DONG'
       RETURNING ma_nguoi_dung AS id,ho_ten AS name`,
      [target, newPassword]
    );
    if (!updated.rowCount) {
      throw new ApiError(404, 'Không tìm thấy tài khoản hoạt động khớp với thông tin đã xác minh.');
    }
    return updated.rows[0];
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
