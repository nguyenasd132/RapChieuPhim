import { pool, screeningJoin } from '../common/config.js';
import { queryRows, transaction } from '../common/http.js';

export class ManagerRepository {
  async getQueue(actor: string) {
    const [requests, refunds, complaints] = await Promise.all([
      queryRows(`SELECT y.ma_yeu_cau AS id,y.so_yeu_cau AS code,y.loai_yeu_cau AS type,y.trang_thai AS status,
        y.ly_do AS reason,y.tien_hoan AS amount,d.ma_dat_cho AS booking FROM yeu_cau_huy_ve y JOIN don_dat_ve d USING(ma_don)
        ${screeningJoin} WHERE fn_thuoc_rap($1,p.ma_rap) ORDER BY (y.trang_thai='CHO_DUYET') DESC,y.ma_yeu_cau DESC LIMIT 80`, [actor]),
      queryRows(`SELECT r.id,r.status,r.amount,r.reason_code AS reason,d.ma_dat_cho AS booking
        FROM refunds r JOIN don_dat_ve d ON d.ma_don=r.booking_id ${screeningJoin}
        WHERE fn_thuoc_rap($1,p.ma_rap) ORDER BY (r.status<>'DONE') DESC,r.id DESC LIMIT 80`, [actor]),
      queryRows(`SELECT ma_khieu_nai AS id,so_khieu_nai AS code,trang_thai AS status,tieu_de AS title,
        noi_dung AS details,phan_hoi_khach AS reply FROM khieu_nai WHERE fn_thuoc_rap($1,ma_rap) ORDER BY ngay_gui DESC LIMIT 80`, [actor])
    ]);
    return { requests, refunds, complaints };
  }

  async resolveRevenueCinema(actor: string, cinema: string | null) {
    const access = await pool.query(`SELECT fn_co_quyen($1,'doanh_thu:xem') AS allowed,
      coalesce($2::smallint,(SELECT ma_rap FROM phan_cong_nv WHERE ma_nguoi_dung=$1 ORDER BY ma_rap LIMIT 1)) AS cinema`,
      [actor, cinema]);
    const row = access.rows[0];
    if (!row.allowed) return { allowed: false, inScope: false, cinema: null };
    if (!row.cinema) return { allowed: true, inScope: false, cinema: null };
    const scope = await pool.query('SELECT fn_thuoc_rap($1,$2)', [actor, row.cinema]);
    return { allowed: true, inScope: Boolean(scope.rows[0].fn_thuoc_rap), cinema: row.cinema };
  }

  async getRevenueReport(from: string, to: string, cinema: unknown, movie: string | null, format: string | null) {
    const params = [from, to, cinema, movie, format];
    const [result, trend] = await Promise.all([
      pool.query('SELECT * FROM fn_bao_cao_doanh_thu($1::date,$2::date,$3::smallint,$4::integer,$5::smallint)', params),
      pool.query(`SELECT d.ngay::date AS date,coalesce(sum(r.dt_thuan),0)::bigint AS revenue
        FROM generate_series($1::date,$2::date,interval '1 day') AS d(ngay)
        LEFT JOIN LATERAL fn_bao_cao_doanh_thu(d.ngay::date,d.ngay::date,$3::smallint,$4::integer,$5::smallint) r ON true
        GROUP BY d.ngay ORDER BY d.ngay`, params)
    ]);
    return { from, to, rows: result.rows, trend: trend.rows };
  }

  async reviewRequest(actor: string, requestId: string, approve: boolean, note: string | null) {
    const result = await transaction(actor, db => db.query(
      'SELECT * FROM fn_duyet_yeu_cau_huy($1,$2,$3,$4)',
      [requestId, actor, approve, note]
    ));
    return result.rows[0];
  }

  async completeDemoRefund(actor: string, refundId: string) {
    const result = await transaction(actor, async db => {
      const allowed = await db.query(`SELECT FROM refunds r JOIN don_dat_ve d ON d.ma_don=r.booking_id ${screeningJoin}
        WHERE r.id=$1 AND fn_thuoc_rap($2,p.ma_rap) AND fn_co_quyen($2,'hoan_ve:duyet')`, [refundId, actor]);
      if (!allowed.rowCount) return null;
      const done = await db.query("SELECT * FROM fn_cap_nhat_hoan($1,'DONE',$2)", [refundId, 'TV2-DEMO-REFUND-' + refundId]);
      return done.rows[0];
    });
    return result;
  }

  async resolveComplaint(actor: string, complaintId: string, approve: boolean, reply: string) {
    return transaction(actor, async db => {
      const complaint = await db.query(`SELECT ma_khieu_nai,so_khieu_nai,trang_thai,phan_hoi_khach FROM khieu_nai
        WHERE ma_khieu_nai=$1 AND fn_thuoc_rap($2,ma_rap) AND fn_co_quyen($2,'khieu_nai:duyet')
        AND trang_thai IN ('CHO_XU_LY','DANG_XU_LY') FOR UPDATE`, [complaintId, actor]);
      if (!complaint.rowCount) return null;
      const before = complaint.rows[0];
      const updated = await db.query(`UPDATE khieu_nai SET phan_hoi_khach=$3,trang_thai=CASE WHEN $4 THEN 'DA_GIAI_QUYET' ELSE 'TU_CHOI' END,
        ma_nguoi_xu_ly=$2,ngay_xu_ly=now(),ngay_cap_nhat=now() WHERE ma_khieu_nai=$1 RETURNING so_khieu_nai AS code,trang_thai`,
        [before.ma_khieu_nai, actor, reply || null, approve]);
      await db.query(`INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,old_value,new_value)
        VALUES($1,$2,'khieu_nai',$3,$4::jsonb,$5::jsonb)`,
        [actor, approve ? 'COMPLAINT_APPROVED' : 'COMPLAINT_REJECTED', before.ma_khieu_nai,
          JSON.stringify({ status: before.trang_thai, reply: before.phan_hoi_khach }),
          JSON.stringify({ status: updated.rows[0].trang_thai, reply })]);
      return updated.rows[0];
    });
  }
}
