import { randomUUID } from 'node:crypto';
import { pool } from '../common/config.js';
import { ApiError, transaction } from '../common/http.js';

type Actor = string;
const numericId = (v: unknown, name = 'Mã dữ liệu'): number => {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isSafeInteger(n) || n <= 0) throw new ApiError(422, `${name} không hợp lệ.`);
  return n;
};
const text = (v: unknown, name: string, max = 200, optional = false): string | null => {
  if (optional && (v === undefined || v === null || v === '')) return null;
  if (typeof v !== 'string' || !v.trim() || v.trim().length > max) throw new ApiError(422, `${name} không hợp lệ.`);
  return v.trim();
};
const money = (v: unknown, name: string): number => {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < 0 || n > 1000000000) throw new ApiError(422, `${name} không hợp lệ.`);
  return n;
};

export class StaffOperations {
  async assertStaff(actor: Actor, permission: string) {
    const { rows:[u] } = await pool.query(`SELECT n.ma_nguoi_dung, n.ho_ten, n.ma_vai_tro,
      fn_co_quyen(n.ma_nguoi_dung,$2) AS allowed
      FROM nguoi_dung n WHERE n.ma_nguoi_dung=$1 AND n.trang_thai='HOAT_DONG'`, [actor, permission]);
    if (!u || !['NHAN_VIEN_BAN_VE', 'QUAN_LY_CA'].includes(u.ma_vai_tro) || !u.allowed) {
      throw new ApiError(403,'Tài khoản nhân viên không có quyền thực hiện thao tác này.');
    }
    return u;
  }
  async listAllShifts(actor: Actor) {
    await this.assertStaff(actor, 'ca:doi_soat_tat_ca');
    const { rows } = await pool.query(`SELECT c.ma_ca AS id, c.so_bien_ban AS "reportCode",
      c.ma_nhan_vien AS "staffId", n.ho_ten AS "staffName", r.ten_rap AS "cinemaName",
      c.quay AS counter, c.ten_ca AS name, c.gio_bat_dau_ca AS "startedAt",
      c.gio_ket_thuc_ca AS "endsAt", c.tien_dau_ca AS "openingCash",
      coalesce(c.tien_mat_he_thong, v.tien_mat_trong_ket, c.tien_dau_ca)::int AS "systemCash",
      c.tien_mat_kiem_dem AS "countedCash",
      c.chenh_lech AS variance, c.ghi_chu_chenh_lech AS "cashierNote", c.trang_thai AS status,
      c.ma_truong_ca_xac_nhan AS "confirmedBy", c.xac_nhan_luc AS "confirmedAt",
      c.ghi_chu_truong_ca AS "supervisorNote"
      FROM ca_lam c
      LEFT JOIN v_doi_soat_ca v ON v.ma_ca = c.ma_ca
      JOIN nguoi_dung n ON n.ma_nguoi_dung = c.ma_nhan_vien
      JOIN rap_chieu_phim r ON r.ma_rap = c.ma_rap
      WHERE fn_thuoc_rap($1, c.ma_rap)
      ORDER BY c.ma_ca DESC LIMIT 50`, [actor]);
    return { shifts: rows };
  }
  async confirmShift(actor: Actor, data: Record<string, unknown>) {
    await this.assertStaff(actor, 'ca:duyet_chot');
    const shiftId = numericId(data.shiftId, 'Mã ca');
    const note = text(data.note, 'Ghi chú trưởng ca', 500, true);
    return transaction(actor, async db => {
      const { rows: [row] } = await db.query(
        `SELECT to_jsonb(fn_xac_nhan_chot_ca($1, $2::bigint, $3)) AS shift`,
        [shiftId, actor, note]
      );
      return { shift: row.shift };
    });
  }
  async mySchedules(actor: Actor) {
    await this.assertStaff(actor, 'ca:mo');
    const { rows } = await pool.query(`SELECT l.ma_lich_truc AS id, to_char(l.ngay_truc, 'YYYY-MM-DD') AS date,
      l.ten_ca AS shift, l.vi_tri AS position, l.ghi_chu AS note,
      r.ten_rap AS "cinemaName", ql.ho_ten AS "scheduledBy"
      FROM lich_truc_nv l
      JOIN rap_chieu_phim r USING(ma_rap)
      JOIN nguoi_dung ql ON ql.ma_nguoi_dung = l.nguoi_xep_lich
      WHERE l.ma_nhan_vien = $1 AND l.ngay_truc >= current_date - 1
      ORDER BY l.ngay_truc, l.ten_ca LIMIT 30`, [actor]);
    return { schedules: rows };
  }
  async currentShift(actor: Actor) {
    await this.assertStaff(actor,'ca:mo');
    const { rows:[shift] } = await pool.query(`SELECT c.ma_ca AS id,c.so_bien_ban AS "reportCode",c.ma_rap AS "cinemaId",
      r.ten_rap AS "cinemaName",c.quay AS counter,c.ten_ca AS name,c.gio_bat_dau_ca AS "startedAt",
      c.gio_ket_thuc_ca AS "endsAt",c.tien_dau_ca AS "openingCash",c.trang_thai AS status
      FROM ca_lam c JOIN rap_chieu_phim r USING(ma_rap)
      WHERE c.ma_nhan_vien=$1 AND c.trang_thai='DANG_MO' AND fn_thuoc_rap($1,c.ma_rap) ORDER BY c.ma_ca DESC LIMIT 1`,[actor]);
    const { rows:[staff] } = await pool.query(`SELECT n.ho_ten AS name,r.ma_rap AS "cinemaId",r.ten_rap AS "cinemaName",
      r.ma_code AS "cinemaCode" FROM nguoi_dung n JOIN phan_cong_nv a USING(ma_nguoi_dung)
      JOIN rap_chieu_phim r USING(ma_rap) WHERE n.ma_nguoi_dung=$1 ORDER BY a.ngay_phan_cong DESC LIMIT 1`,[actor]);
    if (!staff) throw new ApiError(403,'Nhân viên chưa được phân công rạp.');
    return {staff,shift:shift||null};
  }
  async openShift(actor: Actor, data: Record<string,unknown>) {
    await this.assertStaff(actor,'ca:mo');
    const cinemaId = numericId(data.cinemaId,'Rạp');
    const counter = text(data.counter,'Quầy',20)!;
    const name = text(data.name,'Tên ca',10)!;
    if (!['SANG','CHIEU','TOI'].includes(name)) throw new ApiError(422,'Tên ca không hợp lệ.');
    const openingCash=money(data.openingCash ?? 0,'Tiền đầu ca');
    const start = text(data.startedAt,'Giờ bắt đầu',40)!;
    const end = text(data.endsAt,'Giờ kết thúc',40)!;
    if (!Number.isFinite(Date.parse(start)) || !Number.isFinite(Date.parse(end)) || Date.parse(end) <= Date.parse(start)) {
      throw new ApiError(422,'Thời gian ca không hợp lệ.');
    }
    return transaction(actor, async db => {
      await db.query('SELECT ma_nguoi_dung FROM nguoi_dung WHERE ma_nguoi_dung=$1 FOR UPDATE',[actor]);
      const {rows:[assignment]}=await db.query(`SELECT 1 FROM phan_cong_nv WHERE ma_nguoi_dung=$1 AND ma_rap=$2 AND fn_thuoc_rap($1,$2)`,[actor,cinemaId]);
      if(!assignment) throw new ApiError(403,'Rạp không thuộc phân công của nhân viên.');
      const {rows:[existing]}=await db.query(`SELECT ma_ca FROM ca_lam WHERE ma_nhan_vien=$1 AND trang_thai='DANG_MO' FOR UPDATE`,[actor]);
      if(existing) throw new ApiError(409,'Bạn đang có ca chưa chốt.');
      const {rows:[shift]}=await db.query(`INSERT INTO ca_lam
        (so_bien_ban,ma_nhan_vien,ma_rap,quay,ten_ca,gio_bat_dau_ca,gio_ket_thuc_ca,tien_dau_ca)
        VALUES ('CA-'||to_char(clock_timestamp(),'YYMMDDHH24MISS')||'-'||$1::text,$1::bigint,$2::smallint,$3,$4,$5::timestamptz,$6::timestamptz,$7::int)
        RETURNING ma_ca AS id,so_bien_ban AS "reportCode",ma_rap AS "cinemaId",quay,ten_ca AS name,
        gio_bat_dau_ca AS "startedAt",gio_ket_thuc_ca AS "endsAt",tien_dau_ca AS "openingCash",trang_thai AS status`,
        [actor,cinemaId,counter,name,start,end,openingCash]);
      return {shift};
    });
  }
  async reconcile(actor: Actor) {
    await this.assertStaff(actor,'ca:mo');
    const {rows:[shift]}=await pool.query(`SELECT ma_ca AS id FROM ca_lam WHERE ma_nhan_vien=$1 AND trang_thai='DANG_MO' AND fn_thuoc_rap($1,ma_rap) ORDER BY ma_ca DESC LIMIT 1`,[actor]);
    if(!shift) return {shift:null,totals:null,methods:[]};
    const {rows:[totals]}=await pool.query(`SELECT v.*,c.tien_dau_ca AS "openingCash",
      coalesce(c.tien_mat_he_thong, v.tien_mat_trong_ket) AS "systemCash",
      (SELECT coalesce(sum(g.so_tien),0) FROM giao_dich_thanh_toan g
        JOIN don_dat_ve d2 USING(ma_don) WHERE d2.ma_ca=c.ma_ca
        AND g.loai_giao_dich='THANH_TOAN' AND g.trang_thai='THANH_CONG' AND g.phuong_thuc<>'TIEN_MAT') AS "nonCash"
      FROM v_doi_soat_ca v JOIN ca_lam c USING(ma_ca) WHERE v.ma_ca=$1`,[shift.id]);
    const {rows:methods}=await pool.query(`SELECT g.phuong_thuc AS method,count(*)::int AS orders,
      coalesce(sum(g.so_tien),0)::int AS amount FROM giao_dich_thanh_toan g
      JOIN don_dat_ve d USING(ma_don) WHERE d.ma_ca=$1 AND g.loai_giao_dich='THANH_TOAN'
      AND g.trang_thai='THANH_CONG' GROUP BY g.phuong_thuc ORDER BY g.phuong_thuc`,[shift.id]);
    return {shift:shift.id,totals,methods};
  }
  async closeShift(actor: Actor, data: Record<string,unknown>) {
    await this.assertStaff(actor,'ca:chot');
    const note=text(data.note,'Ghi chú',500,true);
    if(!data.cashCount || typeof data.cashCount!=='object' || Array.isArray(data.cashCount)) throw new ApiError(422,'Bảng kê tiền mặt không hợp lệ.');
    const counts:Record<string,number>={};
    for(const [denom,count] of Object.entries(data.cashCount as Record<string,unknown>)) {
      if(!/^(500|1000|2000|5000|10000|20000|50000|100000|200000|500000)$/.test(denom)) throw new ApiError(422,'Mệnh giá tiền không hợp lệ.');
      counts[denom]=money(count,'Số tờ tiền');
    }
    return transaction(actor,async db=>{
      const {rows:[shift]}=await db.query(`SELECT ma_ca FROM ca_lam WHERE ma_nhan_vien=$1 AND trang_thai='DANG_MO'
        AND fn_thuoc_rap($1,ma_rap) FOR UPDATE`,[actor]);
      if(!shift) throw new ApiError(409,'Không có ca đang mở.');
      const {rows:[closed]}=await db.query(`SELECT to_jsonb(fn_chot_ca($1,$2::jsonb,$3)) AS shift`,
        [shift.ma_ca,JSON.stringify(counts),note]);
      return {shift:closed.shift};
    });
  }
  async screenings(actor: Actor) {
    await this.assertStaff(actor,'ve:ban_tai_quay');
    const {rows:[shift]}=await pool.query(`SELECT ma_rap FROM ca_lam WHERE ma_nhan_vien=$1 AND trang_thai='DANG_MO' AND fn_thuoc_rap($1,ma_rap) ORDER BY ma_ca DESC LIMIT 1`,[actor]);
    if (!shift) return [];
    const {rows}=await pool.query(`SELECT l.ma_suat AS id,l.ten_phim AS movie,l.gio_bat_dau AS starts,
      l.ten_phong AS room,l.dinh_dang AS format,l.ma_rap AS "cinemaId",l.ten_rap AS cinema,
      l.tong_ghe AS "seatCount",l.ghe_trong AS "availableSeats"
      FROM fn_lich_chieu((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,
        ((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date+7),$1::smallint) l
      WHERE l.trang_thai='MO_BAN' AND l.gio_bat_dau>now() ORDER BY l.gio_bat_dau`,[shift?.ma_rap||null]);
    return rows;
  }
  async seats(actor: Actor, screeningRaw: unknown) {
    await this.assertStaff(actor,'ve:ban_tai_quay');
    const screening=numericId(screeningRaw,'Suất chiếu');
    const {rows:[scope]}=await pool.query(`SELECT r.ma_rap FROM suat_chieu s JOIN phong_chieu p USING(ma_phong)
      JOIN rap_chieu_phim r USING(ma_rap) WHERE s.ma_suat=$1 AND fn_thuoc_rap($2,r.ma_rap)`,[screening,actor]);
    if(!scope) throw new ApiError(404,'Không tìm thấy suất chiếu tại rạp được phân công.');
    const {rows:seats}=await pool.query(`SELECT v.ma_ghe AS id,v.ten_ghe AS label,v.hang_ghe AS row,
      v.loai_ghe AS type,v.trang_thai AS status,v.gia_ban AS price
      FROM v_so_do_ghe_suat v WHERE v.ma_suat=$1 ORDER BY v.hang_ghe,v.so_ghe`,[screening]);
    const {rows:types}=await pool.query(`SELECT code,name FROM ticket_types WHERE is_active ORDER BY sort_order`);
    const {rows:prices}=await pool.query(`SELECT v.ma_ghe AS "seatId",t.code AS type,
      fn_gia_ve($1,v.ma_ghe,t.id) AS price
      FROM v_so_do_ghe_suat v CROSS JOIN ticket_types t
      WHERE v.ma_suat=$1 AND t.is_active AND v.trang_thai NOT IN ('BAO_TRI')`,[screening]);
    return {seats,types,prices};
  }
  async products(actor: Actor) {
    await this.assertStaff(actor,'ve:ban_tai_quay');
    const {rows:[shift]}=await pool.query(`SELECT ma_rap FROM ca_lam WHERE ma_nhan_vien=$1 AND trang_thai='DANG_MO' AND fn_thuoc_rap($1,ma_rap) ORDER BY ma_ca DESC LIMIT 1`,[actor]);
    let cinemaId = shift?.ma_rap;
    if (!cinemaId) {
      const {rows:[assigned]}=await pool.query(`SELECT ma_rap FROM phan_cong_nv WHERE ma_nguoi_dung=$1 ORDER BY ngay_phan_cong DESC LIMIT 1`,[actor]);
      cinemaId = assigned?.ma_rap;
    }
    if(!cinemaId) return [];
    const {rows}=await pool.query(`SELECT ma_san_pham AS id,ten_san_pham AS name,mo_ta AS description,
      don_gia AS price,la_combo AS combo,thanh_phan AS components,ton_kho AS stock
      FROM san_pham_ban_kem WHERE dang_ban AND deleted_at IS NULL AND (cinema_id IS NULL OR cinema_id=$1)
      ORDER BY la_combo DESC,ma_san_pham`,[cinemaId]);
    return rows;
  }
  async updateProductStock(actor: Actor, data: Record<string, unknown>) {
    await this.assertStaff(actor, 've:ban_tai_quay');
    const productId = numericId(data.productId, 'Sản phẩm');
    const hasDelta = data.delta !== undefined && data.delta !== null;
    const hasStock = data.stock !== undefined && data.stock !== null;
    if (!hasDelta && !hasStock) throw new ApiError(422, 'Cần truyền delta hoặc stock để cập nhật tồn kho.');
    const delta = hasDelta ? Number(data.delta) : null;
    const stock = hasStock ? Number(data.stock) : null;
    if (delta !== null && (!Number.isSafeInteger(delta) || Math.abs(delta) > 500)) {
      throw new ApiError(422, 'Mức thay đổi tồn kho không hợp lệ.');
    }
    if (stock !== null && (!Number.isSafeInteger(stock) || stock < 0 || stock > 9999)) {
      throw new ApiError(422, 'Số lượng tồn kho không hợp lệ.');
    }
    return transaction(actor, async db => {
      const { rows: [updated] } = await db.query(
        `UPDATE san_pham_ban_kem
         SET ton_kho = CASE
           WHEN $2::int IS NOT NULL THEN GREATEST(0, LEAST(9999, ton_kho + $2::int))
           ELSE $3::int
         END
         WHERE ma_san_pham = $1 AND deleted_at IS NULL
           AND (cinema_id IS NULL OR fn_thuoc_rap($4, cinema_id))
         RETURNING ma_san_pham AS id, ten_san_pham AS name, ton_kho AS stock`,
        [productId, delta, stock, actor]
      );
      if (!updated) throw new ApiError(404, 'Không tìm thấy sản phẩm tại rạp của bạn.');
      return { product: updated };
    });
  }
  async createOrder(actor: Actor,data:Record<string,unknown>) {
    await this.assertStaff(actor,'ve:ban_tai_quay');
    const screening=numericId(data.screening,'Suất chiếu');
    if(!Array.isArray(data.seats)||!data.seats.length||data.seats.length>8) throw new ApiError(422,'Chọn từ 1 đến 8 ghế.');
    const seats=data.seats.map(v=>numericId(v,'Ghế'));
    if(new Set(seats).size!==seats.length) throw new ApiError(422,'Danh sách ghế bị trùng.');
    const types=Array.isArray(data.ticketTypes)?data.ticketTypes.map(v=>text(v,'Loại vé',20)!):seats.map(()=> 'ADULT');
    if(types.length!==seats.length||types.some(v=>!['ADULT','CHILD','SENIOR','U22','STUDENT'].includes(v))) throw new ApiError(422,'Loại vé không hợp lệ.');
    const combos=Array.isArray(data.products)?data.products.map((p:any)=>({ma_san_pham:numericId(p.id,'Sản phẩm'),so_luong:numericId(p.quantity,'Số lượng')})):[];
    if(combos.some(p=>p.so_luong>30)) throw new ApiError(422,'Số lượng combo vượt giới hạn.');
    if(new Set(combos.map(p=>p.ma_san_pham)).size!==combos.length) throw new ApiError(422,'Sản phẩm bị trùng trong đơn.');
    const promo=text(data.promotion,'Mã khuyến mãi',40,true);
    return transaction(actor,async db=>{
      const {rows:[shift]}=await db.query(`SELECT * FROM ca_lam WHERE ma_nhan_vien=$1 AND trang_thai='DANG_MO' ORDER BY ma_ca DESC LIMIT 1 FOR UPDATE`,[actor]);
      if(!shift) throw new ApiError(409,'Bạn chưa mở ca. Hãy mở ca trước khi bán vé.');
      const {rows:[allowed]}=await db.query(`SELECT fn_thuoc_rap($1,$2) AS ok`,[actor,shift.ma_rap]);
      if(!allowed?.ok) throw new ApiError(403,'Rạp không thuộc phân công của bạn.');
      const {rows:[show]}=await db.query(`SELECT r.ma_rap FROM suat_chieu s JOIN phong_chieu p USING(ma_phong)
        JOIN rap_chieu_phim r USING(ma_rap) WHERE s.ma_suat=$1 AND r.ma_rap=$2 AND s.trang_thai='MO_BAN'`,[screening,shift.ma_rap]);
      if(!show) throw new ApiError(422,'Suất chiếu không thuộc rạp hoặc đã ngừng bán.');
      const normalized=types;
      const {rows:[order]}=await db.query(`SELECT to_jsonb(fn_tao_don('TAI_QUAY',$1,$2::int[],NULL,$3::jsonb,$4,$5,NULL,NULL,$6::text[])) AS data`,
        [screening,seats,JSON.stringify(combos),promo,shift.ma_ca,normalized]);
      return {order:order.data};
    });
  }
  async pay(actor: Actor,data:Record<string,unknown>) {
    await this.assertStaff(actor,'ve:ban_tai_quay');
    const orderId=numericId(data.order,'Đơn hàng');
    const method=text(data.method,'Phương thức',20)!;
    if(!['TIEN_MAT','QR_NGAN_HANG','THE_POS','MOMO','ZALOPAY','VI_XITRUM'].includes(method)) throw new ApiError(422,'Phương thức thanh toán không hợp lệ.');
    const given=money(data.cashGiven??0,'Tiền khách đưa');
    return transaction(actor,async db=>{
      const {rows:[activeShift]}=await db.query(`SELECT ma_ca FROM ca_lam WHERE ma_nhan_vien=$1
        AND trang_thai='DANG_MO' AND fn_thuoc_rap($1,ma_rap) ORDER BY ma_ca DESC LIMIT 1 FOR UPDATE`,[actor]);
      if(!activeShift) throw new ApiError(409,'Ca đã đóng hoặc không còn hoạt động.');
      const {rows:[order]}=await db.query(`SELECT d.ma_don,d.tong_tien,d.ma_ca,r.ma_rap FROM don_dat_ve d
        JOIN suat_chieu s USING(ma_suat) JOIN phong_chieu p USING(ma_phong) JOIN rap_chieu_phim r USING(ma_rap)
        WHERE d.ma_don=$1 AND d.ma_nhan_vien=$2 AND d.ma_ca=$3 FOR UPDATE`,[orderId,actor,activeShift.ma_ca]);
      if(!order) throw new ApiError(404,'Không tìm thấy đơn của nhân viên.');
      const {rows:[scope]}=await db.query(`SELECT fn_thuoc_rap($1,$2) AS ok`,[actor,order.ma_rap]);
      if(!scope?.ok) throw new ApiError(403,'Đơn không thuộc rạp được phân công.');
      if(method==='TIEN_MAT'&&given<Number(order.tong_tien)) throw new ApiError(422,'Tiền khách đưa chưa đủ.');
      const ref='POS-'+randomUUID();
      const {rows:[payment]}=await db.query(`SELECT fn_xac_nhan_thanh_toan($1,$2,$3,'THANH_CONG','{}'::jsonb,NULL,NULL,$4) AS result`,
        [orderId,ref,method,method==='TIEN_MAT'?given:null]);
      if(payment?.result?.ket_qua!=='THANH_CONG'){
        throw new ApiError(409, payment?.result?.ket_qua==='HET_GIO_GIU_GHE' ? 'Đơn đã hết hạn giữ ghế, vui lòng tạo đơn mới.' : 'Thanh toán chưa hoàn tất, vui lòng kiểm tra lại.');
      }
      const {rows:tickets}=await db.query(`SELECT so_ve AS "ticketCode",g.ten_ghe AS seat,v.gia_ve AS price
        FROM ve_dien_tu v JOIN ghe g USING(ma_ghe) WHERE v.ma_don=$1 ORDER BY g.hang_ghe,g.so_ghe`,[orderId]);
      return {payment:payment.result,orderId,amount:Number(order.tong_tien),change:method==='TIEN_MAT'?given-Number(order.tong_tien):0,tickets};
    });
  }
  async combos(actor: Actor, query: URLSearchParams) {
    await this.assertStaff(actor,'ve:ban_tai_quay');
    const filter=query.get('status')||'pending';
    if(!['pending','claimed','all'].includes(filter)) throw new ApiError(422,'Bộ lọc trạng thái không hợp lệ.');
    const scope=query.get('scope')||'all';
    if(!['active','all'].includes(scope)) throw new ApiError(422,'Phạm vi lọc đơn bắp nước không hợp lệ.');
    const rawSearch=(query.get('q')||'').trim().slice(0,60);
    const search = rawSearch.replace(/[\\%_]/g, '\\$&');
    const hasRealSearch = rawSearch.replace(/[%_\\]/g, '').trim().length > 0;
    const {rows}=await pool.query(`SELECT d.ma_don AS "orderId",d.ma_dat_cho AS "bookingCode",d.so_don AS "orderCode",
      d.ngay_dat AS "createdAt",p.ten_phim AS movie,s.gio_bat_dau AS starts,pc.ten_phong AS room,
      string_agg(DISTINCT g.ten_ghe,', ' ORDER BY g.ten_ghe) AS seats,
      n.ho_ten AS customer, jsonb_agg(DISTINCT jsonb_build_object('productId',ct.ma_san_pham,'name',sp.ten_san_pham,
        'quantity',ct.so_luong,'readyAt',ct.ready_at,'claimedAt',ct.claimed_at)) AS items,
      bool_and(ct.claimed_at IS NOT NULL) AS claimed,
      bool_or(ct.ready_at IS NOT NULL) AND bool_or(ct.claimed_at IS NULL) AS ready
      FROM don_dat_ve d JOIN chi_tiet_combo ct USING(ma_don) JOIN san_pham_ban_kem sp USING(ma_san_pham)
      JOIN suat_chieu s USING(ma_suat) JOIN phim p USING(ma_phim) JOIN phong_chieu pc USING(ma_phong)
      JOIN rap_chieu_phim r USING(ma_rap) LEFT JOIN nguoi_dung n USING(ma_nguoi_dung)
      LEFT JOIN ve_dien_tu v USING(ma_don) LEFT JOIN ghe g USING(ma_ghe)
      WHERE d.trang_thai='DA_THANH_TOAN' AND fn_thuoc_rap($1,r.ma_rap)
        AND ($4='all' OR $5::boolean OR s.gio_bat_dau >= (date_trunc('day', now() AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'Asia/Ho_Chi_Minh'))
        AND ($2='' OR d.ma_dat_cho ILIKE '%'||$2||'%' ESCAPE '\\' OR EXISTS(
          SELECT 1 FROM ve_dien_tu vx WHERE vx.ma_don=d.ma_don AND vx.so_ve ILIKE '%'||$2||'%' ESCAPE '\\'))
      GROUP BY d.ma_don,p.ten_phim,s.gio_bat_dau,pc.ten_phong,n.ho_ten
      HAVING ($3='all' OR ($3='pending' AND bool_or(ct.claimed_at IS NULL)) OR ($3='claimed' AND bool_and(ct.claimed_at IS NOT NULL)))
      ORDER BY CASE WHEN $4='active' THEN s.gio_bat_dau END ASC NULLS LAST, d.ngay_dat DESC LIMIT 200`,[actor,search,filter,scope,hasRealSearch]);
    return rows;
  }
  async markComboReady(actor: Actor, data: Record<string, unknown>) {
    await this.assertStaff(actor, 've:ban_tai_quay');
    const order = numericId(data.orderId, 'Đơn hàng');
    return transaction(actor, async db => {
      const { rows } = await db.query(
        `UPDATE chi_tiet_combo ct SET ready_at = COALESCE(ct.ready_at, now())
         FROM don_dat_ve d JOIN suat_chieu s USING(ma_suat) JOIN phong_chieu p USING(ma_phong)
         WHERE ct.ma_don = $1 AND d.ma_don = ct.ma_don
           AND d.trang_thai = 'DA_THANH_TOAN' AND fn_thuoc_rap($2, p.ma_rap)
           AND ct.claimed_at IS NULL
         RETURNING ct.ma_don AS "orderId", ct.ma_san_pham AS "productId", ct.ready_at AS "readyAt"`,
        [order, actor]
      );
      if (!rows.length) throw new ApiError(409, 'Đơn không tồn tại, đã giao hết hoặc không thuộc rạp của bạn.');
      return { items: rows };
    });
  }
  async verifyTicket(actor: Actor, rawCode: unknown, rawDocType: unknown) {
    await this.assertStaff(actor,'ve:xac_thuc');
    const code=text(rawCode,'Mã vé',36)!;
    const docType=text(rawDocType,'Loại giấy tờ',20)!;
    if(!['CCCD','VNEID','BIRTH_CERT','STUDENT_CARD'].includes(docType)) throw new ApiError(422,'Loại giấy tờ không hợp lệ.');
    return transaction(actor,async db=>{
      const {rows:orderTickets}=await db.query(
        `SELECT v.so_ve FROM ve_dien_tu v JOIN don_dat_ve d USING(ma_don)
         JOIN suat_chieu s ON s.ma_suat=v.ma_suat JOIN phong_chieu p USING(ma_phong)
         WHERE d.ma_dat_cho=upper($1) AND fn_thuoc_rap($2,p.ma_rap)
           AND v.requires_verification AND (v.verified_at IS NULL OR v.verified_by IS NULL)
         ORDER BY v.ma_ve`, [code, actor]
      );
      if (orderTickets.length) {
        let last: unknown = null;
        for (const t of orderTickets) {
          const {rows:[row]}=await db.query(`SELECT to_jsonb(fn_xac_thuc_ve($1,$2,$3)) AS ticket`,[t.so_ve,actor,docType]);
          last = row.ticket;
        }
        return {ticket:last};
      }
      const {rows:[ticket]}=await db.query(`SELECT to_jsonb(fn_xac_thuc_ve($1,$2,$3)) AS ticket`,[code,actor,docType]);
      return {ticket:ticket.ticket};
    });
  }
  async claimCombo(actor: Actor,data:Record<string,unknown>) {
    await this.assertStaff(actor,'ve:ban_tai_quay');
    const order=numericId(data.orderId,'Đơn hàng');
    const product=numericId(data.productId,'Sản phẩm');
    return transaction(actor,async db=>{
      const {rows:[item]}=await db.query(`UPDATE chi_tiet_combo ct SET claimed_at=now(),claimed_by=$3
        FROM don_dat_ve d JOIN suat_chieu s USING(ma_suat) JOIN phong_chieu p USING(ma_phong)
        WHERE ct.ma_don=$1 AND ct.ma_san_pham=$2 AND d.ma_don=ct.ma_don
          AND d.trang_thai='DA_THANH_TOAN' AND fn_thuoc_rap($3,p.ma_rap) AND ct.claimed_at IS NULL
        RETURNING ct.ma_don AS "orderId",ct.ma_san_pham AS "productId",ct.claimed_at AS "claimedAt"`,[order,product,actor]);
      if(!item) throw new ApiError(409,'Món không tồn tại, chưa thanh toán, đã giao hoặc không thuộc rạp của bạn.');
      return {item};
    });
  }
}
