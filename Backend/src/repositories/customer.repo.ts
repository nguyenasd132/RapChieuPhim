import { PoolClient } from 'pg';
import { screeningJoin } from '../common/config.js';
import { ApiError, queryRows, transaction } from '../common/http.js';
import { ComboProductInput } from '../models/index.js';

export class CustomerRepository {
  private async owned(db: PoolClient, order: string, actor: string) {
    const result = await db.query(
      'SELECT *,han_thanh_toan<=clock_timestamp() AS hold_expired FROM don_dat_ve WHERE ma_don=$1 AND ma_nguoi_dung=$2 FOR UPDATE',
      [order, actor]
    );
    if (!result.rowCount) throw new ApiError(404, 'Không tìm thấy đơn của bạn.');
    return result.rows[0];
  }

  listOrders(actor: string) {
    return queryRows(`SELECT d.ma_don AS id,d.ma_dat_cho AS code,d.trang_thai AS status,
      d.han_thanh_toan AS deadline,d.tong_tien AS amount,d.tien_ve AS fare,d.tien_combo AS snacks,
      d.so_tien_giam AS discount,
      ARRAY(SELECT g.ten_ghe FROM ghe_theo_suat gs JOIN ghe g USING(ma_ghe)
        WHERE gs.ma_suat=d.ma_suat AND gs.ma_don_giu=d.ma_don ORDER BY g.hang_ghe,g.so_ghe) AS seats,s.gio_bat_dau AS starts,s.trang_thai AS screening_status,
      f.ten_phim AS film,r.ten_rap AS cinema,p.ten_phong AS room,t.object_key AS poster,
      coalesce((SELECT jsonb_agg(jsonb_build_object('id',v.ma_ve::text,'code',v.so_ve,'seat',g.ten_ghe,
        'status',v.trang_thai,'canScan',v.trang_thai='CHUA_SU_DUNG' AND d.trang_thai='DA_THANH_TOAN'
        AND s.trang_thai<>'DA_HUY' AND s.gio_ket_thuc>=now()) ORDER BY v.ma_ve)
        FROM ve_dien_tu v JOIN ghe g USING(ma_ghe) WHERE v.ma_don=d.ma_don),'[]') AS tickets,
      (SELECT jsonb_agg(jsonb_build_object('status',h.status,'reason',h.reason_code,'amount',h.amount)
        ORDER BY h.id DESC) FROM refunds h WHERE h.booking_id=d.ma_don) AS refunds,
      (SELECT g.phuong_thuc FROM giao_dich_thanh_toan g WHERE g.ma_don=d.ma_don
        AND g.loai_giao_dich='THANH_TOAN' ORDER BY ma_giao_dich DESC LIMIT 1) AS payment_method,
      (SELECT jsonb_build_object('status',y.trang_thai,'type',y.loai_yeu_cau,'note',y.ghi_chu_duyet)
        FROM yeu_cau_huy_ve y WHERE y.ma_don=d.ma_don ORDER BY y.ma_yeu_cau DESC LIMIT 1) AS request
      FROM don_dat_ve d ${screeningJoin} JOIN phim f USING(ma_phim) JOIN rap_chieu_phim r USING(ma_rap)
      LEFT JOIN tep_tin t ON t.ma_tep=f.ma_tep_poster AND t.cong_khai
      WHERE d.ma_nguoi_dung=$1 ORDER BY d.ngay_dat DESC,d.ma_don DESC`, [actor]);
  }

  listScreenings(actor: string, exchange: string | null) {
    return queryRows(`SELECT l.ma_suat AS id,l.ma_phim AS "movieId",f.slug,l.ten_phim AS film,l.ten_rap AS cinema,
      l.ten_phong AS room,l.dinh_dang AS format,l.gio_bat_dau AS starts,t.object_key AS poster FROM fn_lich_chieu(
      (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date+21) l
      JOIN phim f ON f.ma_phim=l.ma_phim LEFT JOIN tep_tin t ON t.ma_tep=f.ma_tep_poster AND t.cong_khai
      WHERE l.trang_thai='MO_BAN' AND l.gio_bat_dau>now() AND l.ghe_trong>0
        AND f.deleted_at IS NULL AND f.trang_thai IN ('DANG_CHIEU','SAP_CHIEU')
      AND ($2::bigint IS NULL OR EXISTS(SELECT FROM don_dat_ve d ${screeningJoin} WHERE d.ma_nguoi_dung=$1
        AND d.ma_don=$2 AND d.ma_suat<>l.ma_suat AND s.ma_phim=l.ma_phim AND p.ma_rap=l.ma_rap))
      ORDER BY l.gio_bat_dau,l.ma_suat LIMIT 600`, [actor, exchange]);
  }

  async publicCatalog() {
    const [movies, cinemas, screenings] = await Promise.all([
      queryRows(`SELECT p.ma_phim AS id,p.ten_phim AS title,p.slug,p.the_loai AS genres,p.thoi_luong AS duration,
        p.phan_loai_tuoi AS "ratingAge",p.mo_ta AS description,p.dao_dien AS director,p.dien_vien AS "cast",
        p.diem_danh_gia AS score,p.rating_count AS "ratingCount",p.ngay_khoi_chieu AS "releaseDate",
        p.trang_thai AS status,p.original_title AS "originalTitle",p.trailer_url AS "trailerUrl",
        tp.object_key AS poster,tb.object_key AS banner
        FROM phim p
        LEFT JOIN tep_tin tp ON tp.ma_tep=p.ma_tep_poster AND tp.cong_khai
        LEFT JOIN tep_tin tb ON tb.ma_tep=p.ma_tep_banner AND tb.cong_khai
        WHERE p.deleted_at IS NULL AND p.trang_thai IN ('DANG_CHIEU','SAP_CHIEU')
        ORDER BY CASE p.trang_thai WHEN 'DANG_CHIEU' THEN 0 ELSE 1 END,p.ma_phim`),
      queryRows(`SELECT ma_rap AS id,ma_code AS code,ten_rap AS name,dia_chi AS address
        FROM rap_chieu_phim WHERE dang_hoat_dong ORDER BY ma_rap`),
      queryRows(`SELECT l.ma_suat AS id,l.ma_phim AS "movieId",f.slug,l.ten_phim AS film,
        l.ma_rap AS "cinemaId",l.ten_rap AS cinema,l.ten_phong AS room,l.dinh_dang AS format,
        l.ten_dinh_dang AS "formatName",l.gio_bat_dau AS starts,l.gia_thuong AS "priceStd",
        l.gia_vip AS "priceVip",l.gia_sweetbox AS "priceSweetbox",l.ghe_trong AS "availableSeats",
        t.object_key AS poster
        FROM fn_lich_chieu((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date+21) l
        JOIN phim f ON f.ma_phim=l.ma_phim
        LEFT JOIN tep_tin t ON t.ma_tep=f.ma_tep_poster AND t.cong_khai
        WHERE l.trang_thai='MO_BAN' AND l.gio_bat_dau>now() AND l.ghe_trong>0
          AND f.deleted_at IS NULL AND f.trang_thai IN ('DANG_CHIEU','SAP_CHIEU')
        ORDER BY l.gio_bat_dau,l.ma_suat LIMIT 600`)
    ]);
    return { movies, cinemas, screenings };
  }

  listSeats(screeningId: string, fullMap: boolean) {
    return queryRows(`SELECT gs.ma_ghe AS id,g.ten_ghe AS label,g.loai_ghe AS type,
      g.hang_ghe AS row,g.so_ghe AS number,g.pair_seat_id AS "pairId",a.available,
      CASE WHEN a.available THEN fn_gia_ve(gs.ma_suat,gs.ma_ghe,(SELECT id FROM ticket_types WHERE code='ADULT')) END AS price
      FROM ghe_theo_suat gs JOIN ghe g USING(ma_ghe) JOIN suat_chieu s USING(ma_suat)
      CROSS JOIN LATERAL (SELECT (gs.trang_thai='TRONG' OR
        gs.trang_thai='DANG_GIU' AND gs.han_giu_ghe<now()) AS available) a
      WHERE gs.ma_suat=$1 AND s.trang_thai='MO_BAN' AND s.gio_bat_dau>now()
        AND ($2::boolean OR a.available)
      ORDER BY g.hang_ghe,g.so_ghe`, [screeningId, fullMap]);
  }

  listProducts(screeningId: string) {
    return queryRows(`SELECT sp.ma_san_pham AS id,sp.ten_san_pham AS name,
      sp.mo_ta AS description,sp.don_gia AS price,t.object_key AS image
      FROM san_pham_ban_kem sp LEFT JOIN tep_tin t ON t.ma_tep=sp.ma_tep_anh AND t.cong_khai
      WHERE sp.dang_ban AND sp.deleted_at IS NULL AND (sp.cinema_id IS NULL OR sp.cinema_id=(
        SELECT p.ma_rap FROM suat_chieu s JOIN phong_chieu p USING(ma_phong) WHERE s.ma_suat=$1))
      ORDER BY sp.la_combo DESC,sp.ma_san_pham`, [screeningId]);
  }

  createOrder(actor: string, screening: string, seats: number[], products: ComboProductInput[], promo: string | null, mobile: boolean) {
    const combo = JSON.stringify(products.map(p => ({ ma_san_pham: p.id, so_luong: p.quantity })));
    return transaction(actor, async db => {
      const available = await db.query(`SELECT sp.ma_san_pham FROM san_pham_ban_kem sp
        JOIN suat_chieu s ON s.ma_suat=$2 JOIN phong_chieu p USING(ma_phong)
        WHERE sp.ma_san_pham=ANY($1::int[]) AND sp.dang_ban AND sp.deleted_at IS NULL
        AND (sp.cinema_id IS NULL OR sp.cinema_id=p.ma_rap) FOR SHARE OF sp`, [products.map(p => p.id), screening]);
      if (available.rowCount !== products.length) throw new ApiError(409, 'Có sản phẩm đã ngừng bán tại rạp này.');
      const result = await db.query(`SELECT ma_don AS id,ma_dat_cho AS code,tong_tien AS amount,han_thanh_toan AS deadline
        FROM fn_tao_don('ONLINE',$1,$2::int[],$3,p_combo=>$4::jsonb,p_ma_code=>$5,p_nen_tang=>$6)`,
        [screening, seats, actor, combo, promo, mobile ? 'MOBILE' : 'WEB']);
      return result.rows[0];
    });
  }

  payDemoOrder(actor: string, orderId: string, method: string, ref: string, balance: number) {
    return transaction(actor, async db => {
      const d = await this.owned(db, orderId, actor);
      const prior = await db.query(`SELECT g.ma_don,g.phuong_thuc,w.process_result AS result
        FROM giao_dich_thanh_toan g LEFT JOIN LATERAL (
          SELECT process_result FROM payment_webhooks WHERE merchant_txn_ref=g.ma_tham_chieu
          AND processed ORDER BY id DESC LIMIT 1
        ) w ON true WHERE g.ma_tham_chieu=$1`, [ref]);
      if (prior.rowCount) {
        const previous = prior.rows[0];
        if (previous.ma_don !== d.ma_don || previous.phuong_thuc !== method) {
          throw new ApiError(409, 'Mã thanh toán đã được sử dụng.');
        }
        return previous.result || 'ERROR';
      }
      if (d.trang_thai === 'DA_THANH_TOAN') return 'CONFIRMED';
      if (d.trang_thai === 'HET_HAN') return 'HET_GIO_GIU_GHE';
      if (d.trang_thai !== 'CHO_THANH_TOAN') throw new ApiError(409, 'Đơn không còn chờ thanh toán.');
      if (d.hold_expired) return 'HET_GIO_GIU_GHE';
      const started = await db.query("SELECT fn_xac_nhan_thanh_toan($1,$2,$3,'CHO_XU_LY')->>'ket_qua' AS state", [d.ma_don, ref, method]);
      if (started.rows[0].state === 'HET_GIO_GIU_GHE') return 'HET_GIO_GIU_GHE';
      const success = Number(d.tong_tien) <= balance;
      const callback = await db.query(
        'SELECT fn_callback($1,$2,$3,$4,$5,true,$6::jsonb) AS result',
        [ref, method, 'DEMO-' + ref, d.tong_tien, success, JSON.stringify({ source: 'tv2-demo', reason: success ? null : 'INSUFFICIENT_FUNDS' })]
      );
      return callback.rows[0].result;
    });
  }

  createRequest(actor: string, order: string, type: string, reason: string, target: string | null) {
    return transaction(actor, async db => {
      await this.owned(db, order, actor);
      if ((await db.query("SELECT FROM yeu_cau_huy_ve WHERE ma_don=$1 AND trang_thai IN ('CHO_DUYET','DA_DUYET','DA_HOAN_TIEN')", [order])).rowCount) {
        throw new ApiError(409, 'Đơn đã có yêu cầu đang chờ duyệt hoặc đã được xử lý.');
      }
      if (target) {
        const valid = await db.query(`SELECT FROM don_dat_ve d ${screeningJoin} JOIN suat_chieu t ON t.ma_suat=$2 AND t.ma_phim=s.ma_phim
          JOIN phong_chieu pt ON pt.ma_phong=t.ma_phong AND pt.ma_rap=p.ma_rap WHERE d.ma_don=$1
          AND t.ma_suat<>s.ma_suat AND t.trang_thai='MO_BAN' AND t.gio_bat_dau>now()`, [order, target]);
        if (!valid.rowCount) throw new ApiError(422, 'Chọn suất khác đang mở bán của cùng phim và cùng rạp.');
      }
      const result = await db.query('SELECT * FROM fn_gui_yeu_cau_huy($1,$2,$3,$4,$5)', [order, actor, type, reason, target]);
      return result.rows[0];
    });
  }

  async findQrOrder(orderId: string, actor: string) {
    const [order] = await queryRows(`SELECT d.ma_dat_cho AS code FROM don_dat_ve d
      JOIN suat_chieu s ON s.ma_suat=d.ma_suat
      WHERE d.ma_don=$1 AND d.ma_nguoi_dung=$2 AND d.trang_thai='DA_THANH_TOAN'
        AND s.trang_thai<>'DA_HUY' AND s.gio_ket_thuc>=now()
        AND EXISTS(SELECT 1 FROM ve_dien_tu v WHERE v.ma_don=d.ma_don AND v.trang_thai='CHUA_SU_DUNG')`,
      [orderId, actor]);
    return order || null;
  }

  async findQrTicket(ticketId: string, actor: string) {
    const [ticket] = await queryRows(`SELECT d.ma_dat_cho AS code, v.ma_qr FROM ve_dien_tu v JOIN don_dat_ve d USING(ma_don)
      JOIN suat_chieu s ON s.ma_suat=v.ma_suat WHERE v.ma_ve=$1 AND d.ma_nguoi_dung=$2
      AND v.trang_thai='CHUA_SU_DUNG' AND d.trang_thai='DA_THANH_TOAN' AND s.trang_thai<>'DA_HUY' AND s.gio_ket_thuc>=now()`,
      [ticketId, actor]);
    return ticket || null;
  }

  listComplaints(actor: string) {
    return queryRows(`SELECT so_khieu_nai AS code,tieu_de AS title,trang_thai AS status,
      phan_hoi_khach AS reply FROM khieu_nai WHERE ma_nguoi_dung=$1 ORDER BY ngay_gui DESC`, [actor]);
  }

  async createComplaint(actor: string, orderId: string, type: string, title: string, details: string, phone: string) {
    const result = await transaction(actor, db => db.query(`INSERT INTO khieu_nai
      (ma_nguoi_dung,ma_don,ma_rap,loai_khieu_nai,tieu_de,noi_dung,so_dien_thoai_lien_he)
      SELECT $1,d.ma_don,p.ma_rap,$3,$4,$5,$6 FROM don_dat_ve d ${screeningJoin}
      WHERE d.ma_nguoi_dung=$1 AND d.ma_don=$2 AND fn_co_quyen($1,'khieu_nai:gui')
      RETURNING so_khieu_nai AS code`,
      [actor, orderId, type, title, details, phone]));
    return result.rowCount ? result.rows[0] : null;
  }
}
