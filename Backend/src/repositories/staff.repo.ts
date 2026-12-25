import { Pool, PoolClient } from 'pg';
import { pool, screeningJoin } from '../common/config.js';
import { transaction } from '../common/http.js';

export class StaffRepository {
  async hasCheckInPermission(actor: string): Promise<boolean> {
    const result = await pool.query("SELECT fn_co_quyen($1,'ve:kiem_tra') AS allowed", [actor]);
    return Boolean(result.rows[0]?.allowed);
  }

  async findTicket(db: PoolClient | Pool, actor: string, code: string) {
    const { rows: [ticket] } = await db.query(`SELECT v.so_ve AS code,v.trang_thai AS status,v.thoi_gian_soat AS "checkedAt",
      f.ten_phim AS film,r.ten_rap AS cinema,p.ten_phong AS room,s.gio_bat_dau AS starts,g.ten_ghe AS seat,
      coalesce((SELECT jsonb_agg(jsonb_build_object('name',sp.ten_san_pham,'quantity',ct.so_luong,
        'claimed',ct.claimed_at IS NOT NULL) ORDER BY sp.ma_san_pham)
        FROM chi_tiet_combo ct JOIN san_pham_ban_kem sp USING (ma_san_pham) WHERE ct.ma_don=v.ma_don),'[]') AS combos,
      CASE WHEN v.trang_thai='DA_SOAT' THEN 'VE_DA_SU_DUNG'
           WHEN v.trang_thai='DA_HUY' THEN 'VE_DA_HUY'
           WHEN s.trang_thai='DA_HUY' THEN 'SUAT_DA_HUY'
           WHEN now()<s.gio_bat_dau-make_interval(mins=>cfg.minutes) OR now()>s.gio_ket_thuc THEN 'NGOAI_GIO_SOAT'
           WHEN v.requires_verification AND (v.verified_at IS NULL OR v.verified_by IS NULL) THEN 'CAN_XAC_THUC'
      END AS issue,cfg.minutes
      FROM ve_dien_tu v ${screeningJoin} JOIN phim f USING(ma_phim)
      JOIN rap_chieu_phim r USING(ma_rap) JOIN ghe g ON g.ma_ghe=v.ma_ghe
      CROSS JOIN (SELECT coalesce(fn_cau_hinh('soat_ve','mo_truoc_phut')::int,30) AS minutes) cfg
      WHERE (v.so_ve=upper($1) OR v.ma_qr=CASE WHEN $1 ~* $3 THEN $1::uuid END)
        AND fn_thuoc_rap($2,r.ma_rap)`, [code, actor, '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$']);
    if (ticket) return ticket;

    // Hỗ trợ tra cứu 1 mã QR chung cho cả hóa đơn (theo ma_dat_cho)
    const { rows: [orderPass] } = await db.query(`SELECT d.ma_dat_cho AS code,
      CASE WHEN bool_and(v.trang_thai='DA_SOAT') THEN 'DA_SOAT'
           WHEN bool_and(v.trang_thai='DA_HUY') THEN 'DA_HUY'
           ELSE 'CHUA_SU_DUNG'
      END AS status,
      max(v.thoi_gian_soat) AS "checkedAt",
      f.ten_phim AS film,r.ten_rap AS cinema,p.ten_phong AS room,s.gio_bat_dau AS starts,
      string_agg(g.ten_ghe, ', ' ORDER BY g.hang_ghe, g.so_ghe) || ' (' || count(v.ma_ve) || ' vé)' AS seat,
      coalesce((SELECT jsonb_agg(jsonb_build_object('name',sp.ten_san_pham,'quantity',ct.so_luong,
        'claimed',ct.claimed_at IS NOT NULL) ORDER BY sp.ma_san_pham)
        FROM chi_tiet_combo ct JOIN san_pham_ban_kem sp USING (ma_san_pham) WHERE ct.ma_don=d.ma_don),'[]') AS combos,
      CASE WHEN bool_and(v.trang_thai='DA_SOAT') THEN 'VE_DA_SU_DUNG'
           WHEN bool_and(v.trang_thai='DA_HUY') THEN 'VE_DA_HUY'
           WHEN s.trang_thai='DA_HUY' THEN 'SUAT_DA_HUY'
           WHEN now()<s.gio_bat_dau-make_interval(mins=>cfg.minutes) OR now()>s.gio_ket_thuc THEN 'NGOAI_GIO_SOAT'
           WHEN bool_or(v.trang_thai='CHUA_SU_DUNG' AND v.requires_verification AND (v.verified_at IS NULL OR v.verified_by IS NULL)) THEN 'CAN_XAC_THUC'
      END AS issue,cfg.minutes
      FROM don_dat_ve d
      JOIN ve_dien_tu v ON v.ma_don=d.ma_don
      JOIN suat_chieu s ON s.ma_suat=d.ma_suat JOIN phong_chieu p USING(ma_phong)
      JOIN phim f USING(ma_phim)
      JOIN rap_chieu_phim r USING(ma_rap) JOIN ghe g ON g.ma_ghe=v.ma_ghe
      CROSS JOIN (SELECT coalesce(fn_cau_hinh('soat_ve','mo_truoc_phut')::int,30) AS minutes) cfg
      WHERE d.ma_dat_cho=upper($1) AND fn_thuoc_rap($2,r.ma_rap)
      GROUP BY d.ma_don,f.ten_phim,r.ten_rap,p.ten_phong,s.gio_bat_dau,s.gio_ket_thuc,s.trang_thai,cfg.minutes`, [code, actor]);
    return orderPass || null;
  }

  async checkIn(actor: string, code: string) {
    return transaction(actor, async db => {
      // Kiểm tra xem code có phải mã đặt chỗ của cả hóa đơn (1 QR chung cho nhiều vé) không
      const { rows: orderTickets } = await db.query(
        `SELECT v.so_ve, v.trang_thai FROM ve_dien_tu v
         JOIN don_dat_ve d USING(ma_don)
         JOIN suat_chieu s ON s.ma_suat=d.ma_suat JOIN phong_chieu p USING(ma_phong)
         WHERE d.ma_dat_cho=upper($1) AND fn_thuoc_rap($2,p.ma_rap)
         ORDER BY v.ma_ve`,
        [code, actor]
      );
      if (orderTickets.length) {
        const pending = orderTickets.filter(t => t.trang_thai === 'CHUA_SU_DUNG');
        const targets = pending.length ? pending : [orderTickets[0]];
        let lastOutcome: Record<string, unknown> = { hop_le: false, ma_loi: 'VE_DA_SU_DUNG' };
        let checkedCount = 0;
        for (const t of targets) {
          const { rows: [{ outcome }] } = await db.query('SELECT fn_soat_ve($1,$2) AS outcome', [t.so_ve, actor]);
          lastOutcome = outcome;
          if (!outcome?.hop_le) {
            const ticket = await this.findTicket(db, actor, code);
            return { outcome, ticket };
          }
          checkedCount++;
        }
        const ticket = await this.findTicket(db, actor, code);
        return {
          outcome: {
            ...lastOutcome,
            hop_le: true,
            thong_bao: checkedCount > 1 ? `Đã soát ${checkedCount} vé của hóa đơn ${code.toUpperCase()} vào rạp.` : lastOutcome.thong_bao
          },
          ticket
        };
      }

      const { rows: [{ outcome }] } = await db.query('SELECT fn_soat_ve($1,$2) AS outcome', [code, actor]);
      const ticket = await this.findTicket(db, actor, code);
      return { outcome, ticket };
    });
  }
}
