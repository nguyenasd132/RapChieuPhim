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
  const data = ['POST','PATCH','DELETE'].includes(req.method || '') ? await input(req) : {};
  const rows = async (sql: string, args: unknown[] = [actor]) => (await pool.query(sql,args)).rows;
  if (url.pathname.startsWith('/api/tv2/manager/admin/')) {
    const entity=url.pathname.slice('/api/tv2/manager/admin/'.length);
    const policies:Record<string,{permission:string;sql:string}>={
      movies:{permission:'phim:quan_ly',sql:`SELECT ma_phim AS id,ten_phim AS name,slug,thoi_luong AS minutes,phan_loai_tuoi AS rating,mo_ta AS description,ngay_khoi_chieu AS release_date,trang_thai AS status FROM phim WHERE deleted_at IS NULL AND fn_co_quyen($1,'phim:quan_ly') ORDER BY ma_phim DESC LIMIT 200`},
      rooms:{permission:'phong:quan_ly',sql:`SELECT p.ma_phong AS id,p.ma_rap AS cinema,p.ten_phong AS name,p.loai_phong AS type,p.suc_chua AS capacity,p.dang_hoat_dong AS active,count(g.ma_ghe) FILTER(WHERE g.dang_hoat_dong) AS seats FROM phong_chieu p LEFT JOIN ghe g USING(ma_phong) WHERE fn_thuoc_rap($1,p.ma_rap) GROUP BY p.ma_phong ORDER BY p.ma_phong`},
      seats:{permission:'phong:quan_ly',sql:`SELECT g.ma_ghe AS id,g.ma_phong AS room,g.ten_ghe AS name,g.loai_ghe AS type,g.dang_hoat_dong AS active FROM ghe g JOIN phong_chieu p USING(ma_phong) WHERE fn_thuoc_rap($1,p.ma_rap) ORDER BY g.ma_phong,g.hang_ghe,g.so_ghe LIMIT 1000`},
      screenings:{permission:'lich_chieu:quan_ly',sql:`SELECT s.ma_suat AS id,s.ma_phim AS movie_id,f.ten_phim AS movie,s.ma_phong AS room,p.ten_phong AS room_name,p.ma_rap AS cinema,s.ma_dinh_dang AS format_id,d.ten_dinh_dang AS format,s.gio_bat_dau AS starts,s.gio_ket_thuc AS ends,s.gio_don_xong AS clean_until,s.gia_thuong AS regular_price,s.gia_vip AS vip_price,s.gia_sweetbox AS sweetbox_price,s.trang_thai AS status FROM suat_chieu s JOIN phong_chieu p USING(ma_phong) JOIN phim f USING(ma_phim) JOIN dinh_dang_chieu d USING(ma_dinh_dang) WHERE fn_thuoc_rap($1,p.ma_rap) ORDER BY s.gio_bat_dau DESC LIMIT 250`},
      promotions:{permission:'khuyen_mai:quan_ly',sql:`SELECT ma_km AS id,ma_code AS code,ten_chuong_trinh AS name,loai_giam AS discount_type,gia_tri_giam AS discount_value,giam_toi_da AS max_discount,gioi_han_luot AS usage_limit,so_luot_da_dung AS used,ngay_bat_dau AS starts,han_su_dung AS ends,trang_thai AS status FROM khuyen_mai WHERE ma_rap_ap_dung IS NULL OR fn_thuoc_rap($1,ma_rap_ap_dung) ORDER BY ma_km DESC LIMIT 200`},
      staff:{permission:'nhan_vien:quan_ly',sql:`SELECT DISTINCT u.ma_nguoi_dung AS id,u.ho_ten AS name,u.email,u.so_dien_thoai AS phone,u.ma_vai_tro AS role,u.trang_thai AS status,array_agg(a.ma_rap ORDER BY a.ma_rap) AS cinemas FROM nguoi_dung u JOIN phan_cong_nv a USING(ma_nguoi_dung) WHERE fn_thuoc_rap($1,a.ma_rap) AND u.ma_vai_tro='NHAN_VIEN_BAN_VE' GROUP BY u.ma_nguoi_dung ORDER BY u.ho_ten`}
    };
    const config=policies[entity];
    if (!config) throw new ApiError(404,'Không tìm thấy mục quản trị.');
    if (!(await pool.query('SELECT fn_co_quyen($1,$2) AS allowed',[actor,config.permission])).rows[0].allowed) throw new ApiError(403,'Tài khoản không có quyền quản lý mục này.');
    if (req.method==='GET') return json(res,200,await rows(config.sql));
    if(entity==='staff'&&req.method==='POST'){
      const name=field(data.name,100),email=field(data.email,150).toLowerCase(),password=field(data.password,72),cinema=id(data.cinema),phone=typeof data.phone==='string'?data.phone.trim():null;
      if(password.length<10||!/^\S+@\S+\.\S+$/.test(email)||phone&&!/^\+?[0-9]{8,15}$/.test(phone))throw new ApiError(422,'Kiểm tra email, mật khẩu (ít nhất 10 ký tự) và số điện thoại.');
      const r=await transaction(actor,db=>db.query(`INSERT INTO nguoi_dung(ma_vai_tro,ho_ten,email,so_dien_thoai,mat_khau_hash)
       SELECT 'NHAN_VIEN_BAN_VE',$2,$3,$4,crypt($5,gen_salt('bf')) WHERE fn_thuoc_rap($1,$6)
       RETURNING ma_nguoi_dung AS id`,[actor,name,email,phone||null,password,cinema]));
      if(!r.rowCount)throw new ApiError(403,'Rạp nằm ngoài phạm vi phân công.');
      await transaction(actor,db=>db.query('INSERT INTO phan_cong_nv(ma_nguoi_dung,ma_rap) VALUES($1,$2)',[r.rows[0].id,cinema]));return json(res,201,r.rows[0]);
    }
    if(entity==='staff'&&req.method==='PATCH'){
      const status=field(data.status,10),role=field(data.role,20);if(!['HOAT_DONG','BI_KHOA'].includes(status)||!['NHAN_VIEN_BAN_VE','QUAN_LY_RAP'].includes(role))throw new ApiError(422,'Trạng thái hoặc vai trò nhân viên không hợp lệ.');
      const r=await transaction(actor,db=>db.query(`UPDATE nguoi_dung u SET trang_thai=$3,ma_vai_tro=$4 FROM phan_cong_nv a WHERE u.ma_nguoi_dung=$1 AND u.ma_nguoi_dung<>$2 AND a.ma_nguoi_dung=u.ma_nguoi_dung AND fn_thuoc_rap($2,a.ma_rap) AND u.ma_vai_tro='NHAN_VIEN_BAN_VE' RETURNING u.ma_nguoi_dung AS id`,[id(data.id),actor,status,role]));
      if(!r.rowCount)throw new ApiError(404,'Không tìm thấy nhân viên thuộc rạp.');return json(res,200,r.rows[0]);
    }
    if (req.method==='PATCH' && entity==='seats') {
      if (typeof data.active!=='boolean') throw new ApiError(422,'Trạng thái ghế không hợp lệ.');
      const result=await transaction(actor,db=>db.query(`UPDATE ghe g SET dang_hoat_dong=$3 FROM phong_chieu p WHERE g.ma_ghe=$1 AND p.ma_phong=g.ma_phong AND fn_thuoc_rap($2,p.ma_rap) AND NOT EXISTS(SELECT FROM ghe_theo_suat x WHERE x.ma_ghe=g.ma_ghe AND x.trang_thai IN ('DANG_GIU','DA_BAN')) RETURNING g.ma_ghe AS id,g.dang_hoat_dong AS active`,[id(data.id),actor,data.active]));
      if (!result.rowCount) throw new ApiError(409,'Không tìm thấy ghế thuộc rạp hoặc ghế đang có vé/giữ chỗ.');
      return json(res,200,result.rows[0]);
    }
    if(entity==='seats'&&req.method==='POST'){
      const room=id(data.room),row=field(data.row,2).toUpperCase(),number=Number(data.number),type=field(data.type,10);
      if(!/^[A-Z]{1,2}$/.test(row)||!Number.isInteger(number)||number<1||number>99||!['THUONG','VIP','SWEETBOX'].includes(type))throw new ApiError(422,'Hàng, số ghế hoặc loại ghế không hợp lệ.');
      const r=await transaction(actor,db=>db.query(`INSERT INTO ghe(ma_phong,hang_ghe,so_ghe,loai_ghe)
        SELECT $2,$3,$4,$5 FROM phong_chieu p WHERE p.ma_phong=$2 AND fn_thuoc_rap($1,p.ma_rap)
        AND (SELECT count(*) FROM ghe WHERE ma_phong=$2)<p.suc_chua RETURNING ma_ghe AS id`,[actor,room,row,number,type]));
      if(!r.rowCount)throw new ApiError(409,'Phòng không thuộc rạp hoặc đã đạt sức chứa.');return json(res,201,r.rows[0]);
    }
    if (entity==='movies' && req.method==='POST') {
      const name=field(data.name,200),slug=field(data.slug,200),minutes=Number(data.minutes),rating=field(data.rating,3),release=field(data.release_date,10);
      if (!Number.isInteger(minutes)||minutes<30||minutes>300||!['P','K','T13','T16','T18'].includes(rating)) throw new ApiError(422,'Thời lượng hoặc phân loại tuổi không hợp lệ.');
      const result=await transaction(actor,db=>db.query(`INSERT INTO phim(ten_phim,slug,thoi_luong,phan_loai_tuoi,mo_ta,ngay_khoi_chieu,trang_thai)
        VALUES($1,$2,$3,$4,$5,$6::date,'SAP_CHIEU') RETURNING ma_phim AS id`,[name,slug,minutes,rating,typeof data.description==='string'?data.description.slice(0,5000):null,release]));
      return json(res,201,result.rows[0]);
    }
    if (entity==='movies' && req.method==='PATCH') {
      const movie=id(data.id),status=typeof data.status==='string'?data.status:'SAP_CHIEU',name=typeof data.name==='string'?data.name.trim():null,slug=typeof data.slug==='string'?data.slug.trim():null,minutes=data.minutes===undefined?null:Number(data.minutes),rating=typeof data.rating==='string'?data.rating:null,release=typeof data.release_date==='string'?data.release_date:null,description=typeof data.description==='string'?data.description:null;
      if (!['SAP_CHIEU','DANG_CHIEU','NGUNG_CHIEU'].includes(status)||minutes!==null&&(!Number.isInteger(minutes)||minutes<30||minutes>300)||rating!==null&&!['P','K','T13','T16','T18'].includes(rating)) throw new ApiError(422,'Dữ liệu cập nhật phim không hợp lệ.');
      const r=await transaction(actor,db=>db.query(`UPDATE phim SET trang_thai=$2,ten_phim=coalesce($3,ten_phim),slug=coalesce($4,slug),thoi_luong=coalesce($5,thoi_luong),phan_loai_tuoi=coalesce($6,phan_loai_tuoi),ngay_khoi_chieu=coalesce($7::date,ngay_khoi_chieu),mo_ta=coalesce($8,mo_ta) WHERE ma_phim=$1 AND deleted_at IS NULL RETURNING ma_phim AS id`,[movie,status,name,slug,minutes,rating,release,description]));
      if (!r.rowCount) throw new ApiError(404,'Không tìm thấy phim.'); return json(res,200,r.rows[0]);
    }
    if (entity==='movies' && req.method==='DELETE') {
      const r=await transaction(actor,db=>db.query('UPDATE phim SET deleted_at=now(),trang_thai=\'NGUNG_CHIEU\' WHERE ma_phim=$1 AND NOT EXISTS(SELECT FROM suat_chieu WHERE ma_phim=$1 AND gio_bat_dau>now() AND trang_thai<>\'DA_HUY\') RETURNING ma_phim AS id',[id(data.id)]));
      if (!r.rowCount) throw new ApiError(409,'Phim còn suất tương lai hoặc không tồn tại.'); return json(res,200,r.rows[0]);
    }
    if (entity==='rooms' && req.method==='POST') {
      const cinema=id(data.cinema),name=field(data.name,30),type=field(data.type,20),capacity=Number(data.capacity);
      if (!['IMAX','2D','3D','4DX','GOLD_CLASS'].includes(type)||!Number.isInteger(capacity)||capacity<1||capacity>500) throw new ApiError(422,'Loại phòng hoặc sức chứa không hợp lệ.');
      const r=await transaction(actor,db=>db.query(`INSERT INTO phong_chieu(ma_rap,ten_phong,loai_phong,suc_chua)
        SELECT $2,$3,$4,$5 WHERE fn_thuoc_rap($1,$2) RETURNING ma_phong AS id`,[actor,cinema,name,type,capacity]));
      if (!r.rowCount) throw new ApiError(403,'Rạp nằm ngoài phạm vi phân công.'); return json(res,201,r.rows[0]);
    }
    if (entity==='rooms' && req.method==='PATCH') {
      const room=id(data.id),active=typeof data.active==='boolean'?data.active:null,name=typeof data.name==='string'?data.name.trim():null,type=typeof data.type==='string'?data.type:null,capacity=data.capacity===undefined?null:Number(data.capacity);
      if(type!==null&&!['IMAX','2D','3D','4DX','GOLD_CLASS'].includes(type)||capacity!==null&&(!Number.isInteger(capacity)||capacity<1||capacity>500))throw new ApiError(422,'Thông tin phòng không hợp lệ.');
      const r=await transaction(actor,db=>db.query(`UPDATE phong_chieu SET dang_hoat_dong=coalesce($3,dang_hoat_dong),ten_phong=coalesce($4,ten_phong),loai_phong=coalesce($5,loai_phong),suc_chua=coalesce($6,suc_chua) WHERE ma_phong=$1 AND fn_thuoc_rap($2,ma_rap) AND coalesce($6,suc_chua)>=(SELECT count(*) FROM ghe WHERE ma_phong=$1) RETURNING ma_phong AS id`,[room,actor,active,name,type,capacity]));
      if(!r.rowCount)throw new ApiError(404,'Không tìm thấy phòng thuộc rạp.');return json(res,200,r.rows[0]);
    }
    if (entity==='promotions' && req.method==='PATCH') {
      const status=typeof data.status==='string'?data.status:'DANG_CHAY',value=data.discount_value===undefined?null:Number(data.discount_value),limit=data.usage_limit===undefined?null:Number(data.usage_limit),name=typeof data.name==='string'?data.name.trim():null;
      if(!['DANG_CHAY','TAM_DUNG','KET_THUC'].includes(status)||value!==null&&(!Number.isInteger(value)||value<1)||limit!==null&&(!Number.isInteger(limit)||limit<1))throw new ApiError(422,'Dữ liệu khuyến mãi không hợp lệ.');
      const r=await transaction(actor,db=>db.query('UPDATE khuyen_mai SET trang_thai=$3,ten_chuong_trinh=coalesce($4,ten_chuong_trinh),gia_tri_giam=coalesce($5,gia_tri_giam),gioi_han_luot=greatest(coalesce($6,gioi_han_luot),so_luot_da_dung) WHERE ma_km=$1 AND (ma_rap_ap_dung IS NULL OR fn_thuoc_rap($2,ma_rap_ap_dung)) RETURNING ma_km AS id',[id(data.id),actor,status,name,value,limit]));
      if(!r.rowCount)throw new ApiError(404,'Không tìm thấy khuyến mãi.');return json(res,200,r.rows[0]);
    }
    if (entity==='promotions' && req.method==='POST') {
      const code=field(data.code,30).toUpperCase(),name=field(data.name,150),kind=field(data.discount_type,10),value=Number(data.discount_value),limit=Number(data.usage_limit),starts=field(data.starts,40),ends=field(data.ends,40);
      if(!['PHAN_TRAM','SO_TIEN','DONG_GIA'].includes(kind)||!Number.isInteger(value)||value<1||value>10000000||!Number.isInteger(limit)||limit<1)throw new ApiError(422,'Kiểm tra loại giảm, giá trị và giới hạn lượt.');
      const r=await transaction(actor,db=>db.query(`INSERT INTO khuyen_mai(ma_code,ten_chuong_trinh,loai_giam,gia_tri_giam,gioi_han_luot,ngay_bat_dau,han_su_dung,ma_rap_ap_dung)
        SELECT $2,$3,$4,$5,$6,$7::timestamptz,$8::timestamptz,a.ma_rap FROM phan_cong_nv a WHERE a.ma_nguoi_dung=$1 ORDER BY a.ma_rap LIMIT 1 RETURNING ma_km AS id`,[actor,code,name,kind,value,limit,starts,ends]));return json(res,201,r.rows[0]);
    }
    if (entity==='screenings' && req.method==='POST') {
      const movie=id(data.movie),room=id(data.room),format=id(data.format),starts=field(data.starts,40),ends=field(data.ends,40),clean=field(data.clean_until,40);
      const prices=[data.regular_price,data.vip_price,data.sweetbox_price].map(Number);
      if(prices.some(v=>!Number.isInteger(v)||v<1||v>10000000))throw new ApiError(422,'Giá vé phải là số nguyên dương.');
      const language=typeof data.language==='string'?data.language:'ORIGINAL';if(!['ORIGINAL','SUBTITLED','DUBBED'].includes(language))throw new ApiError(422,'Ngôn ngữ suất chiếu không hợp lệ.');
      const r=await transaction(actor,db=>db.query(`INSERT INTO suat_chieu(ma_phim,ma_phong,ma_dinh_dang,gio_bat_dau,gio_ket_thuc,gio_don_xong,gia_thuong,gia_vip,gia_sweetbox,ma_nguoi_tao,language_mode)
        SELECT $3,$2,$4,$5::timestamptz,$6::timestamptz,$7::timestamptz,$8,$9,$10,$1,$11 FROM phong_chieu p
        WHERE p.ma_phong=$2 AND fn_thuoc_rap($1,p.ma_rap) AND p.dang_hoat_dong AND EXISTS(SELECT FROM phim WHERE ma_phim=$3 AND deleted_at IS NULL)
        RETURNING ma_suat AS id`,[actor,room,movie,format,starts,ends,clean,...prices,language]));
      if(!r.rowCount)throw new ApiError(403,'Phòng hoặc phim không tồn tại hay nằm ngoài rạp được phân công.');return json(res,201,r.rows[0]);
    }
    if (entity==='screenings' && req.method==='PATCH') {
      const status=typeof data.status==='string'?data.status:'MO_BAN';if(!['NHAP','MO_BAN','CLOSED'].includes(status))throw new ApiError(422,'Trạng thái suất không hợp lệ; dùng chức năng hủy suất để hủy và hoàn vé.');
      const start=typeof data.starts==='string'?data.starts:null,end=typeof data.ends==='string'?data.ends:null,clean=typeof data.clean_until==='string'?data.clean_until:null;
      const price=[data.regular_price,data.vip_price,data.sweetbox_price].map(v=>v===undefined?null:Number(v));
      if(price.some(v=>v!==null&&(!Number.isInteger(v)||v<1)))throw new ApiError(422,'Giá vé không hợp lệ.');
      const r=await transaction(actor,db=>db.query(`UPDATE suat_chieu s SET trang_thai=$3,gio_bat_dau=coalesce($4::timestamptz,gio_bat_dau),gio_ket_thuc=coalesce($5::timestamptz,gio_ket_thuc),gio_don_xong=coalesce($6::timestamptz,gio_don_xong),gia_thuong=coalesce($7,gia_thuong),gia_vip=coalesce($8,gia_vip),gia_sweetbox=coalesce($9,gia_sweetbox) FROM phong_chieu p WHERE s.ma_suat=$1 AND p.ma_phong=s.ma_phong AND fn_thuoc_rap($2,p.ma_rap) RETURNING s.ma_suat AS id`,[id(data.id),actor,status,start,end,clean,...price]));
      if(!r.rowCount)throw new ApiError(404,'Không tìm thấy suất thuộc rạp.');return json(res,200,r.rows[0]);
    }
    throw new ApiError(405,'Mục này hiện chỉ hỗ trợ xem dữ liệu'+(entity==='seats'?' và cập nhật trạng thái ghế.':'.'));
  }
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
    case 'GET /manager/revenue': {
      const date = (value: string | null, fallback: string) => {
        const v=value || fallback;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v+'T00:00:00Z')) || new Date(v+'T00:00:00Z').toISOString().slice(0,10)!==v) throw new ApiError(422,'Ngày báo cáo không hợp lệ.');
        return v;
      };
      const from=date(url.searchParams.get('from'),new Date().toISOString().slice(0,8)+'01');
      const to=date(url.searchParams.get('to'),new Date().toISOString().slice(0,10));
      if (from>to) throw new ApiError(422,'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.');
      const movie=url.searchParams.get('movie');
      const format=url.searchParams.get('format');
      const cinema=url.searchParams.get('cinema');
      if (movie && !/^[1-9][0-9]{0,8}$/.test(movie)) throw new ApiError(422,'Mã phim không hợp lệ.');
      if (format && !/^[1-9][0-9]{0,4}$/.test(format)) throw new ApiError(422,'Mã định dạng không hợp lệ.');
      if (cinema && !/^[1-9][0-9]{0,3}$/.test(cinema)) throw new ApiError(422,'Mã rạp không hợp lệ.');
      const access=await pool.query(`SELECT fn_co_quyen($1,'doanh_thu:xem') AS allowed,
        coalesce($2::smallint,(SELECT ma_rap FROM phan_cong_nv WHERE ma_nguoi_dung=$1 ORDER BY ma_rap LIMIT 1)) AS cinema`,[actor,cinema || null]);
      if (!access.rows[0].allowed) throw new ApiError(403,'Tài khoản không có quyền xem báo cáo.');
      if (!access.rows[0].cinema || !(await pool.query('SELECT fn_thuoc_rap($1,$2)',[actor,access.rows[0].cinema])).rows[0].fn_thuoc_rap)
        throw new ApiError(403,'Rạp nằm ngoài phạm vi được phân công.');
      const params=[from,to,access.rows[0].cinema,movie || null,format || null];
      const [result,trend]=await Promise.all([
        pool.query(`SELECT * FROM fn_bao_cao_doanh_thu($1::date,$2::date,$3::smallint,$4::integer,$5::smallint)`,params),
        pool.query(`SELECT d.ngay::date AS date,coalesce(sum(r.dt_thuan),0)::bigint AS revenue
          FROM generate_series($1::date,$2::date,interval '1 day') AS d(ngay)
          LEFT JOIN LATERAL fn_bao_cao_doanh_thu(d.ngay::date,d.ngay::date,$3::smallint,$4::integer,$5::smallint) r ON true
          GROUP BY d.ngay ORDER BY d.ngay`,params)
      ]);
      return json(res,200,{from,to,rows:result.rows,trend:trend.rows});
    }
    case 'POST /manager/requests': {
      if (typeof data.approve!=='boolean') throw new ApiError(422,'Chọn quyết định duyệt.');
      const note=typeof data.note==='string'?data.note.trim().slice(0,255):'';
      if (!data.approve && !note) throw new ApiError(422,'Cần nhập lý do khi từ chối yêu cầu.');
      const result=await transaction(actor,db=>db.query('SELECT * FROM fn_duyet_yeu_cau_huy($1,$2,$3,$4)',
        [id(data.request),actor,data.approve,note||null]));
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
      const decision=data.approve===undefined?true:data.approve;
      if(typeof decision!=='boolean')throw new ApiError(422,'Chọn giải quyết hoặc từ chối khiếu nại.');
      const reply=typeof data.reply==='string'?data.reply.trim():'';
      if (!decision && !reply) throw new ApiError(422,'Cần nhập lý do khi từ chối khiếu nại.');
      if (reply.length>2000) throw new ApiError(422,'Phản hồi không được vượt quá 2.000 ký tự.');
      const result=await transaction(actor,async db=>{
        const complaint=await db.query(`SELECT ma_khieu_nai,so_khieu_nai,trang_thai,phan_hoi_khach FROM khieu_nai
          WHERE ma_khieu_nai=$1 AND fn_thuoc_rap($2,ma_rap) AND fn_co_quyen($2,'khieu_nai:duyet')
          AND trang_thai IN ('CHO_XU_LY','DANG_XU_LY') FOR UPDATE`,[id(data.complaint),actor]);
        if (!complaint.rowCount) throw new ApiError(404,'Khiếu nại đã xử lý hoặc nằm ngoài rạp.');
        const before=complaint.rows[0];
        const updated=await db.query(`UPDATE khieu_nai SET phan_hoi_khach=$3,trang_thai=CASE WHEN $4 THEN 'DA_GIAI_QUYET' ELSE 'TU_CHOI' END,
          ma_nguoi_xu_ly=$2,ngay_xu_ly=now(),ngay_cap_nhat=now() WHERE ma_khieu_nai=$1 RETURNING so_khieu_nai AS code,trang_thai`,
          [before.ma_khieu_nai,actor,reply||null,decision]);
        await db.query(`INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,old_value,new_value)
          VALUES($1,$2,'khieu_nai',$3,$4::jsonb,$5::jsonb)`,[actor,decision?'COMPLAINT_APPROVED':'COMPLAINT_REJECTED',before.ma_khieu_nai,
          JSON.stringify({status:before.trang_thai,reply:before.phan_hoi_khach}),JSON.stringify({status:updated.rows[0].trang_thai,reply})]);
        return updated;
      });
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
    if (err.code==='23P01') return json(res,409,{code:'PHONG_TRUNG_LICH',message:'Phòng đã có suất chiếu trùng thời gian hoặc chưa đủ thời gian dọn phòng.'});
    console.error('TV2 request failed',err.code || 'internal');
    json(res,500,{message:'Không xử lý được yêu cầu. Vui lòng thử lại.'});
  }
}).listen(port,'127.0.0.1',()=>console.log('XiTrum TV2 http://127.0.0.1:'+port));

setInterval(()=>{
  const now=Date.now();
  for (const [key,session] of sessions) if (session.until<=now) sessions.delete(key);
  for (const [key,failure] of failures) if (failure.until<=now) failures.delete(key);
},300000).unref();
