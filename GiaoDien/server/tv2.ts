import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, IncomingMessage, ServerResponse } from 'node:http';
import { extname, resolve } from 'node:path';
import { Pool, PoolClient } from 'pg';
import { toString as qrSvg } from 'qrcode';

if (!process.env.DATABASE_URL) throw new Error('Cần biến DATABASE_URL.');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const demoWallets = new Map([['MOMO', 1000000], ['ZALOPAY', 30000]]);
const demo = process.env.TV2_DEMO_GATEWAY === '1';
const secure = process.env.TV2_SECURE_COOKIE === '1' ? '; Secure' : '';
const port = Number(process.env.PORT || 3000);
const root = resolve(__dirname,'..');
const sessions = new Map<string,{ id: string; until: number }>();
const failures = new Map<string,{ count: number; until: number }>();

class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function json(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
  res.end(JSON.stringify(data));
}

function id(value: unknown): string {
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,17}$/.test(value)) throw new ApiError(422,'Mã dữ liệu không hợp lệ.');
  return value;
}

function field(value: unknown, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new ApiError(422,'Kiểm tra lại dữ liệu bắt buộc.');
  return value.trim();
}

async function input(req: IncomingMessage): Promise<Record<string,unknown>> {
  if (req.headers['sec-fetch-site'] === 'cross-site') throw new ApiError(403,'Yêu cầu khác trang bị từ chối.');
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw new ApiError(415,'Yêu cầu cần dữ liệu JSON.');
  const buffers: Buffer[] = [];
  let size = 0;
  for await (const data of req) {
    const chunk = Buffer.from(data);
    size += chunk.length;
    if (size > 16000) throw new ApiError(413,'Dữ liệu quá dài.');
    buffers.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(buffers).toString());
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch { /* Dùng thông báo JSON chung. */ }
  throw new ApiError(400,'JSON không hợp lệ.');
}

async function transaction<T>(actor: string, fn:(db:PoolClient)=>Promise<T>) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query("SELECT set_config('xitrum.actor_id',$1,true)",[actor]);
    const result = await fn(db);
    await db.query('COMMIT');
    return result;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally { db.release(); }
}

function cookie(req: IncomingMessage) {
  return req.headers.cookie?.match(/(?:^|;\s*)xitrum_session=([0-9a-f-]+)/)?.[1];
}

async function login(req: IncomingMessage,res: ServerResponse) {
  const data = await input(req);
  const email = field(data.email,150).toLowerCase();
  if (typeof data.password !== 'string' || !data.password || Buffer.byteLength(data.password)>72) throw new ApiError(422,'Mật khẩu không hợp lệ.');
  const key = req.socket.remoteAddress || 'local';
  const prior = failures.get(key);
  if (prior && prior.until>Date.now() && prior.count>=12) throw new ApiError(429,'Thử lại sau vài phút.');
  const result = await pool.query(`SELECT ma_nguoi_dung AS id FROM nguoi_dung WHERE lower(email)=$1
    AND trang_thai='HOAT_DONG' AND NOT must_change_password AND (locked_until IS NULL OR locked_until<=now())
    AND mat_khau_hash=crypt($2,mat_khau_hash)`,[email,data.password]);
  if (!result.rowCount) {
    failures.set(key,prior && prior.until>Date.now() ? {...prior,count:prior.count+1} : {count:1,until:Date.now()+300000});
    throw new ApiError(401,'Email hoặc mật khẩu không đúng.');
  }
  failures.delete(key);
  sessions.delete(cookie(req) || '');
  const token = randomUUID();
  sessions.set(token,{id:result.rows[0].id,until:Date.now()+28800000});
  res.setHeader('Set-Cookie','xitrum_session='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800'+secure);
  json(res,200,{ok:true});
}

async function owned(db: PoolClient, order: string, actor: string) {
  const result = await db.query('SELECT *,han_thanh_toan<=clock_timestamp() AS hold_expired FROM don_dat_ve WHERE ma_don=$1 AND ma_nguoi_dung=$2 FOR UPDATE',[order,actor]);
  if (!result.rowCount) throw new ApiError(404,'Không tìm thấy đơn của bạn.');
  return result.rows[0];
}

const screeningJoin = 'JOIN suat_chieu s USING(ma_suat) JOIN phong_chieu p USING(ma_phong)';

async function staffTicket(db: PoolClient | Pool, actor:string, code:string) {
  const {rows:[ticket]}=await db.query(`SELECT v.so_ve AS code,v.trang_thai AS status,v.thoi_gian_soat AS "checkedAt",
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
      AND fn_thuoc_rap($2,r.ma_rap)`,[code,actor,'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$']);
  return ticket;
}

async function api(req:IncomingMessage,res:ServerResponse,url:URL) {
  const route = req.method+' '+url.pathname.slice('/api/tv2'.length);
  if (route==='POST /login') return login(req,res);
  const token = cookie(req) || '';
  const session = sessions.get(token);
  if (!session || session.until<=Date.now()) throw new ApiError(401,'Vui lòng đăng nhập.');
  const account = await pool.query("SELECT ho_ten AS name,ma_vai_tro AS role FROM nguoi_dung WHERE ma_nguoi_dung=$1 AND trang_thai='HOAT_DONG'",[session.id]);
  if (!account.rowCount) throw new ApiError(401,'Tài khoản không hoạt động.');
  const user = account.rows[0];
  const actor = session.id;
  if (route==='GET /session') {
    const policy = await pool.query(`SELECT coalesce(fn_cau_hinh('hoan_ve','truoc_gio_chieu_phut')::int,1440) AS minutes,
      coalesce(fn_cau_hinh('hoan_ve','ty_le_hoan_phan_tram')::int,100) AS percent`);
    return json(res,200,{...user,demo,policy:policy.rows[0]});
  }
  if (route==='POST /logout') {
    await input(req);
    sessions.delete(token);
    res.setHeader('Set-Cookie','xitrum_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0'+secure);
    return json(res,200,{ok:true});
  }
  if (route==='POST /staff/lookup' || route==='POST /staff/check-in') {
    if (user.role!=='NHAN_VIEN_BAN_VE' ||
        !(await pool.query("SELECT fn_co_quyen($1,'ve:kiem_tra') AS allowed",[actor])).rows[0]?.allowed)
      throw new ApiError(403,'Chức năng này cần quyền soát vé.');
    const code=field((await input(req)).code,36);
    if (route==='POST /staff/lookup') {
      const ticket=await staffTicket(pool,actor,code);
      if (!ticket) throw new ApiError(404,'Không tìm thấy vé tại rạp bạn phụ trách.');
      return json(res,200,{ticket});
    }
    const result=await transaction(actor,async db=>{
      const {rows:[{outcome}]}=await db.query('SELECT fn_soat_ve($1,$2) AS outcome',[code,actor]);
      const ticket=await staffTicket(db,actor,code);
      return {outcome,ticket};
    });
    return json(res,200,result);
  }
  const manager = url.pathname.startsWith('/api/tv2/manager/');
  if (user.role !== (manager ? 'QUAN_LY_RAP' : 'KHACH_HANG')) throw new ApiError(403,'Tài khoản không có quyền.');
  const data = req.method==='POST' ? await input(req) : {};
  const rows = async (sql: string, args: unknown[] = [actor]) => (await pool.query(sql,args)).rows;
  switch (route) {
    case 'GET /orders':
      return json(res,200,await rows(`SELECT d.ma_don AS id,d.ma_dat_cho AS code,d.trang_thai AS status,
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
        FROM don_dat_ve d @JOIN@ JOIN phim f USING(ma_phim) JOIN rap_chieu_phim r USING(ma_rap)
        LEFT JOIN tep_tin t ON t.ma_tep=f.ma_tep_poster AND t.cong_khai
        WHERE d.ma_nguoi_dung=$1 ORDER BY d.ngay_dat DESC,d.ma_don DESC`.replace('@JOIN@',screeningJoin)));
    case 'GET /screenings': {
      const exchange = url.searchParams.get('exchange');
      return json(res,200,await rows(`SELECT l.ma_suat AS id,l.ten_phim AS film,l.ten_rap AS cinema,
        l.ten_phong AS room,l.gio_bat_dau AS starts,t.object_key AS poster FROM fn_lich_chieu(
        (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date+14) l
        JOIN phim f ON f.ma_phim=l.ma_phim LEFT JOIN tep_tin t ON t.ma_tep=f.ma_tep_poster AND t.cong_khai
        WHERE l.trang_thai='MO_BAN' AND l.gio_bat_dau>now() AND l.ghe_trong>0
        AND ($2::bigint IS NULL OR EXISTS(SELECT FROM don_dat_ve d @JOIN@ WHERE d.ma_nguoi_dung=$1
          AND d.ma_don=$2 AND d.ma_suat<>l.ma_suat AND s.ma_phim=l.ma_phim AND p.ma_rap=l.ma_rap))
        ORDER BY l.gio_bat_dau,l.ma_suat LIMIT 180`.replace('@JOIN@',screeningJoin),[actor,exchange===null?null:id(exchange)]));
    }
    case 'GET /seats':
      return json(res,200,await rows(`SELECT gs.ma_ghe AS id,g.ten_ghe AS label,g.loai_ghe AS type,
        g.hang_ghe AS row,g.so_ghe AS number,g.pair_seat_id AS "pairId",a.available,
        CASE WHEN a.available THEN fn_gia_ve(gs.ma_suat,gs.ma_ghe,(SELECT id FROM ticket_types WHERE code='ADULT')) END AS price
        FROM ghe_theo_suat gs JOIN ghe g USING(ma_ghe) JOIN suat_chieu s USING(ma_suat)
        CROSS JOIN LATERAL (SELECT (gs.trang_thai='TRONG' OR
          gs.trang_thai='DANG_GIU' AND gs.han_giu_ghe<now()) AS available) a
        WHERE gs.ma_suat=$1 AND s.trang_thai='MO_BAN' AND s.gio_bat_dau>now()
          AND ($2::boolean OR a.available)
        ORDER BY g.hang_ghe,g.so_ghe`,[id(url.searchParams.get('screening')),url.searchParams.get('map')==='1']));
    case 'GET /products':
      return json(res,200,await rows(`SELECT sp.ma_san_pham AS id,sp.ten_san_pham AS name,
        sp.mo_ta AS description,sp.don_gia AS price,t.object_key AS image
        FROM san_pham_ban_kem sp LEFT JOIN tep_tin t ON t.ma_tep=sp.ma_tep_anh AND t.cong_khai
        WHERE sp.dang_ban AND sp.deleted_at IS NULL AND (sp.cinema_id IS NULL OR sp.cinema_id=(
          SELECT p.ma_rap FROM suat_chieu s JOIN phong_chieu p USING(ma_phong) WHERE s.ma_suat=$1))
        ORDER BY sp.la_combo DESC,sp.ma_san_pham`,[id(url.searchParams.get('screening'))]));
    case 'POST /orders': {
      const seats = data.seats;
      if (!Array.isArray(seats) || seats.length<1 || seats.length>8 || new Set(seats).size!==seats.length ||
          !seats.every(s=>Number.isInteger(s) && s>0 && s<=2147483647)) throw new ApiError(422,'Chọn từ 1 đến 8 ghế khác nhau.');
      const screening=id(data.screening), promo=data.promo?field(data.promo,50):null;
      const products=data.products ?? [];
      if (!Array.isArray(products) || products.length>20 || products.some(p=>!p || !Number.isInteger(p.id) ||
          p.id<1 || p.id>2147483647 || !Number.isInteger(p.quantity) || p.quantity<1 || p.quantity>10) ||
          new Set(products.map(p=>p.id)).size!==products.length) throw new ApiError(422,'Kiểm tra lại số lượng bắp nước.');
      const combo=JSON.stringify(products.map(p=>({ma_san_pham:p.id,so_luong:p.quantity})));
      const result = await transaction(actor,async db=>{
        const available=await db.query(`SELECT sp.ma_san_pham FROM san_pham_ban_kem sp
          JOIN suat_chieu s ON s.ma_suat=$2 JOIN phong_chieu p USING(ma_phong)
          WHERE sp.ma_san_pham=ANY($1::int[]) AND sp.dang_ban AND sp.deleted_at IS NULL
          AND (sp.cinema_id IS NULL OR sp.cinema_id=p.ma_rap) FOR SHARE OF sp`,[products.map(p=>p.id),screening]);
        if (available.rowCount!==products.length) throw new ApiError(409,'Có sản phẩm đã ngừng bán tại rạp này.');
        return db.query(`SELECT ma_don AS id,ma_dat_cho AS code,tong_tien AS amount,han_thanh_toan AS deadline
          FROM fn_tao_don('ONLINE',$1,$2::int[],$3,p_combo=>$4::jsonb,p_ma_code=>$5,p_nen_tang=>$6)`,
          [screening,seats,actor,combo,promo,data.mobile===true?'MOBILE':'WEB']);
      });
      return json(res,201,result.rows[0]);
    }
    case 'POST /payment/pay': {
      if (!demo) throw new ApiError(503,'Cổng thanh toán chưa được cấu hình.');
      const method=field(data.method,20), token=field(data.attempt,36);
      const balance=demoWallets.get(method);
      if (balance===undefined || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(token))
        throw new ApiError(422,'Phương thức hoặc mã thanh toán không hợp lệ.');
      const ref='TV2-'+token;
      const result=await transaction(actor,async db=>{
        const d=await owned(db,id(data.order),actor);
        const prior=await db.query(`SELECT g.ma_don,g.phuong_thuc,w.process_result AS result
          FROM giao_dich_thanh_toan g LEFT JOIN LATERAL (
            SELECT process_result FROM payment_webhooks WHERE merchant_txn_ref=g.ma_tham_chieu
            AND processed ORDER BY id DESC LIMIT 1
          ) w ON true WHERE g.ma_tham_chieu=$1`,[ref]);
        if (prior.rowCount) {
          const previous=prior.rows[0];
          if (previous.ma_don!==d.ma_don || previous.phuong_thuc!==method)
            throw new ApiError(409,'Mã thanh toán đã được sử dụng.');
          return previous.result || 'ERROR';
        }
        if (d.trang_thai==='DA_THANH_TOAN') return 'CONFIRMED';
        if (d.trang_thai==='HET_HAN') return 'HET_GIO_GIU_GHE';
        if (d.trang_thai!=='CHO_THANH_TOAN') throw new ApiError(409,'Đơn không còn chờ thanh toán.');
        if (d.hold_expired) return 'HET_GIO_GIU_GHE';
        const started=await db.query("SELECT fn_xac_nhan_thanh_toan($1,$2,$3,'CHO_XU_LY')->>'ket_qua' AS state",[d.ma_don,ref,method]);
        if (started.rows[0].state==='HET_GIO_GIU_GHE') return 'HET_GIO_GIU_GHE';
        // Cổng thử quyết định theo số dư mẫu và tổng đơn lấy từ PostgreSQL.
        const success=Number(d.tong_tien)<=balance;
        const callback=await db.query(`SELECT fn_callback($1,$2,$3,$4,$5,true,$6::jsonb) AS result`,
          [ref,method,'DEMO-'+ref,d.tong_tien,success,JSON.stringify({source:'tv2-demo',reason:success?null:'INSUFFICIENT_FUNDS'})]);
        return callback.rows[0].result;
      });
      return json(res,200,{result});
    }
    case 'POST /requests': {
      const order=id(data.order), type=data.type, reason=field(data.reason,255);
      if (type!=='HUY_VE' && type!=='DOI_SUAT') throw new ApiError(422,'Yêu cầu không hợp lệ.');
      const target=type==='DOI_SUAT'?id(data.target):null;
      const result=await transaction(actor,async db=>{
        await owned(db,order,actor);
        if ((await db.query('SELECT FROM yeu_cau_huy_ve WHERE ma_don=$1',[order])).rowCount) throw new ApiError(409,'Đơn đã có yêu cầu.');
        if (target) {
          const valid=await db.query(`SELECT FROM don_dat_ve d @JOIN@ JOIN suat_chieu t ON t.ma_suat=$2 AND t.ma_phim=s.ma_phim
            JOIN phong_chieu pt ON pt.ma_phong=t.ma_phong AND pt.ma_rap=p.ma_rap WHERE d.ma_don=$1
            AND t.ma_suat<>s.ma_suat AND t.trang_thai='MO_BAN' AND t.gio_bat_dau>now()`.replace('@JOIN@',screeningJoin),[order,target]);
          if (!valid.rowCount) throw new ApiError(422,'Chọn suất khác đang mở bán của cùng phim và cùng rạp.');
        }
        return db.query('SELECT * FROM fn_gui_yeu_cau_huy($1,$2,$3,$4,$5)',[order,actor,type,reason,target]);
      });
      return json(res,201,result.rows[0]);
    }
    case 'GET /qr': {
      const [ticket]=await rows(`SELECT v.ma_qr FROM ve_dien_tu v JOIN don_dat_ve d USING(ma_don)
        JOIN suat_chieu s ON s.ma_suat=v.ma_suat WHERE v.ma_ve=$1 AND d.ma_nguoi_dung=$2
        AND v.trang_thai='CHUA_SU_DUNG' AND d.trang_thai='DA_THANH_TOAN' AND s.trang_thai<>'DA_HUY' AND s.gio_ket_thuc>=now()`,
        [id(url.searchParams.get('ticket')),actor]);
      if (!ticket) throw new ApiError(404,'Vé không còn hiệu lực hoặc không thuộc tài khoản.');
      const svg=await qrSvg(ticket.ma_qr,{type:'svg',width:220,margin:3});
      res.writeHead(200,{'Content-Type':'image/svg+xml','Cache-Control':'no-store'});
      return res.end(svg);
    }
    case 'GET /complaints':
      return json(res,200,await rows(`SELECT so_khieu_nai AS code,tieu_de AS title,trang_thai AS status,
        phan_hoi_khach AS reply FROM khieu_nai WHERE ma_nguoi_dung=$1 ORDER BY ngay_gui DESC`));
    case 'POST /complaints': {
      const type=field(data.type,15), phone=field(data.phone,15);
      if (!['THANH_TOAN','PHONG_CHIEU','BAP_NUOC','HOAN_DOI_VE','KHAC'].includes(type) || !/^\+?[0-9]{8,15}$/.test(phone)) throw new ApiError(422,'Kiểm tra loại khiếu nại và số điện thoại.');
      const result=await transaction(actor,db=>db.query(`INSERT INTO khieu_nai
        (ma_nguoi_dung,ma_don,ma_rap,loai_khieu_nai,tieu_de,noi_dung,so_dien_thoai_lien_he)
        SELECT $1,d.ma_don,p.ma_rap,$3,$4,$5,$6 FROM don_dat_ve d @JOIN@
        WHERE d.ma_nguoi_dung=$1 AND d.ma_don=$2 AND fn_co_quyen($1,'khieu_nai:gui')
        RETURNING so_khieu_nai AS code`.replace('@JOIN@',screeningJoin),
        [actor,id(data.order),type,field(data.title,150),field(data.details,2000),phone]));
      if (!result.rowCount) throw new ApiError(404,'Không tìm thấy đơn của bạn.');
      return json(res,201,result.rows[0]);
    }
    case 'GET /manager/queue': {
      const [requests,refunds,complaints]=await Promise.all([
        rows(`SELECT y.ma_yeu_cau AS id,y.so_yeu_cau AS code,y.loai_yeu_cau AS type,y.trang_thai AS status,
          y.ly_do AS reason,y.tien_hoan AS amount,d.ma_dat_cho AS booking FROM yeu_cau_huy_ve y JOIN don_dat_ve d USING(ma_don)
          @JOIN@ WHERE fn_thuoc_rap($1,p.ma_rap) ORDER BY (y.trang_thai='CHO_DUYET') DESC,y.ma_yeu_cau DESC LIMIT 80`.replace('@JOIN@',screeningJoin)),
        rows(`SELECT r.id,r.status,r.amount,r.reason_code AS reason,d.ma_dat_cho AS booking
          FROM refunds r JOIN don_dat_ve d ON d.ma_don=r.booking_id @JOIN@
          WHERE fn_thuoc_rap($1,p.ma_rap) ORDER BY (r.status<>'DONE') DESC,r.id DESC LIMIT 80`.replace('@JOIN@',screeningJoin)),
        rows(`SELECT ma_khieu_nai AS id,so_khieu_nai AS code,trang_thai AS status,tieu_de AS title,
          noi_dung AS details,phan_hoi_khach AS reply FROM khieu_nai WHERE fn_thuoc_rap($1,ma_rap) ORDER BY ngay_gui DESC LIMIT 80`)
      ]);
      return json(res,200,{requests,refunds,complaints});
    }
    case 'POST /manager/requests': {
      if (typeof data.approve!=='boolean') throw new ApiError(422,'Chọn quyết định duyệt.');
      const result=await transaction(actor,db=>db.query('SELECT * FROM fn_duyet_yeu_cau_huy($1,$2,$3,$4)',
        [id(data.request),actor,data.approve,typeof data.note==='string'?data.note.trim().slice(0,255):null]));
      return json(res,200,result.rows[0]);
    }
    case 'POST /manager/demo-refund': {
      if (!demo) throw new ApiError(503,'Cổng mô phỏng chưa bật.');
      const refund=id(data.refund);
      const result=await transaction(actor,async db=>{
        const allowed=await db.query(`SELECT FROM refunds r JOIN don_dat_ve d ON d.ma_don=r.booking_id @JOIN@
          WHERE r.id=$1 AND fn_thuoc_rap($2,p.ma_rap) AND fn_co_quyen($2,'hoan_ve:duyet')`.replace('@JOIN@',screeningJoin),[refund,actor]);
        if (!allowed.rowCount) throw new ApiError(404,'Không tìm thấy khoản hoàn của rạp.');
        return db.query("SELECT * FROM fn_cap_nhat_hoan($1,'DONE',$2)",[refund,'TV2-DEMO-REFUND-'+refund]);
      });
      return json(res,200,result.rows[0]);
    }
    case 'POST /manager/complaints': {
      const result=await transaction(actor,db=>db.query(`UPDATE khieu_nai SET phan_hoi_khach=$3,trang_thai='DA_GIAI_QUYET',
        ma_nguoi_xu_ly=$2,ngay_xu_ly=now(),ngay_cap_nhat=now() WHERE ma_khieu_nai=$1
        AND fn_thuoc_rap($2,ma_rap) AND fn_co_quyen($2,'khieu_nai:duyet')
        AND trang_thai IN ('CHO_XU_LY','DANG_XU_LY') RETURNING so_khieu_nai AS code`,
        [id(data.complaint),actor,field(data.reply,2000)]));
      if (!result.rowCount) throw new ApiError(404,'Khiếu nại đã xử lý hoặc nằm ngoài rạp.');
      return json(res,200,result.rows[0]);
    }
    default: throw new ApiError(404,'Không tìm thấy chức năng.');
  }
}

const mime: Record<string,string> = {
  '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
  '.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.avif':'image/avif',
  '.svg':'image/svg+xml','.woff2':'font/woff2','.ico':'image/x-icon'
};
async function staticFile(res:ServerResponse,url:URL) {
  const path=url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname);
  const type=mime[extname(path)];
  if (!type || /[\\:]/.test(path) || path.split('/').some(p=>p.startsWith('.')) ||
      (path!=='/index.html' && !/^\/(web|mobile|admin|staff|assets)\//.test(path))) throw new ApiError(404,'Không tìm thấy trang.');
  const localPath=path==='/assets/jsqr.js' ? require.resolve('jsqr') : resolve(root,'.'+path);
  const bytes=await readFile(localPath).catch(error=>{
    if (error.code==='ENOENT') throw new ApiError(404,'Không tìm thấy trang.');
    throw error;
  });
  res.writeHead(200,{'Content-Type':type});
  res.end(bytes);
}

createServer(async (req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','same-origin');
  try {
    const url=new URL(req.url || '/','http://localhost');
    if (url.pathname.startsWith('/api/tv2/')) await api(req,res,url);
    else if (req.method==='GET') await staticFile(res,url);
    else throw new ApiError(405,'Phương thức không hỗ trợ.');
  } catch (error) {
    if (res.headersSent) return res.end();
    if (error instanceof ApiError) return json(res,error.status,{message:error.message});
    const err=error as {code?:string;detail?:string;message?:string};
    if (err.code==='P0001' && err.detail) {
      const result=await pool.query('SELECT http_status,mo_ta FROM ma_loi WHERE ma_loi=$1',[err.detail]).catch(()=>undefined);
      if (result?.rowCount) return json(res,result.rows[0].http_status,{code:err.detail,
        message:err.message?.slice(err.detail.length+2) || result.rows[0].mo_ta});
    }
    if (err.code==='23505') return json(res,409,{message:'Yêu cầu đã được ghi nhận hoặc dữ liệu vừa thay đổi.'});
    console.error('TV2 request failed',err.code || 'internal');
    json(res,500,{message:'Không xử lý được yêu cầu. Vui lòng thử lại.'});
  }
}).listen(port,'127.0.0.1',()=>console.log('XiTrum TV2 http://127.0.0.1:'+port));

setInterval(()=>{
  const now=Date.now();
  for (const [key,session] of sessions) if (session.until<=now) sessions.delete(key);
  for (const [key,failure] of failures) if (failure.until<=now) failures.delete(key);
},300000).unref();
