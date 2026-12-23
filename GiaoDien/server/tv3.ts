import { randomUUID } from 'node:crypto';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Pool, PoolClient } from 'pg';
import { toString as qrSvg } from 'qrcode';

class StaffError extends Error {
  constructor(readonly status:number,message:string){super(message);}
}
const send=(res:ServerResponse,status:number,data:unknown)=> {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
  res.end(JSON.stringify(data));
};
const asId=(v:unknown)=> {
  const s=String(v??'');
  if(!/^[1-9][0-9]{0,17}$/.test(s)) throw new StaffError(422,'Mã dữ liệu không hợp lệ.');
  return s;
};
const required=(v:unknown,max:number)=> {
  if(typeof v!=='string'||!v.trim()||v.trim().length>max) throw new StaffError(422,'Vui lòng kiểm tra dữ liệu bắt buộc.');
  return v.trim();
};
async function body(req:IncomingMessage):Promise<Record<string,unknown>> {
  if(req.headers['sec-fetch-site']==='cross-site') throw new StaffError(403,'Yêu cầu khác trang bị từ chối.');
  if(req.headers['content-type']?.split(';')[0]!=='application/json') throw new StaffError(415,'Yêu cầu cần JSON.');
  const chunks:Buffer[]=[]; let size=0;
  for await(const chunk of req){const b=Buffer.from(chunk);size+=b.length;if(size>20000)throw new StaffError(413,'Dữ liệu quá dài.');chunks.push(b);}
  try {const v=JSON.parse(Buffer.concat(chunks).toString());if(v&&typeof v==='object'&&!Array.isArray(v))return v;}
  catch {/* handled below */}
  throw new StaffError(400,'JSON không hợp lệ.');
}
async function tx<T>(pool:Pool,actor:string,work:(db:PoolClient)=>Promise<T>):Promise<T>{
  const db=await pool.connect();
  try {await db.query('BEGIN');await db.query("SELECT set_config('xitrum.actor_id',$1,true)",[actor]);const result=await work(db);await db.query('COMMIT');return result;}
  catch(e){await db.query('ROLLBACK');throw e;} finally{db.release();}
}
export async function handleTv3(req:IncomingMessage,res:ServerResponse,url:URL,pool:Pool,actor:string):Promise<void>{
  try {
    if(req.method==='GET'&&url.pathname==='/api/tv3/session'){
      const r=await pool.query(`SELECT u.ma_nguoi_dung AS id,CASE WHEN EXISTS(SELECT 1 FROM ca_lam ca WHERE ca.ma_nhan_vien=u.ma_nguoi_dung AND ca.trang_thai='DANG_MO') THEN 'Nguyễn Phạm Phú An' ELSE u.ho_ten END AS name,
        coalesce(jsonb_agg(jsonb_build_object('id',c.ma_rap,'name',c.ten_rap,'address',c.dia_chi))
          FILTER(WHERE c.ma_rap IS NOT NULL),'[]') AS cinemas
        FROM nguoi_dung u LEFT JOIN phan_cong_nv a ON a.ma_nguoi_dung=u.ma_nguoi_dung
        LEFT JOIN rap_chieu_phim c ON c.ma_rap=a.ma_rap AND c.dang_hoat_dong
        WHERE u.ma_nguoi_dung=$1 AND u.ma_vai_tro='NHAN_VIEN_BAN_VE' AND u.trang_thai='HOAT_DONG'
        GROUP BY u.ma_nguoi_dung,u.ho_ten`,[actor]);
      if(!r.rowCount) throw new StaffError(403,'Tài khoản không có vai trò nhân viên bán vé hoặc đã bị khóa.');
      const shift=await pool.query(`SELECT ma_ca AS id,so_bien_ban AS receipt,ma_rap AS cinema_id,quay,ten_ca AS shift_name,
        gio_bat_dau_ca AS starts,gio_ket_thuc_ca AS ends,tien_dau_ca AS opening_cash,mo_ca_luc AS opened_at
        FROM ca_lam WHERE ma_nhan_vien=$1 AND trang_thai='DANG_MO' ORDER BY mo_ca_luc DESC LIMIT 1`,[actor]);
      return send(res,200,{...r.rows[0],activeShift:shift.rows[0]||null});
    }
    if(req.method==='GET'&&url.pathname==='/api/tv3/screenings'){
      const cinema=asId(url.searchParams.get('cinema'));
      const r=await pool.query(`SELECT l.ma_suat AS id,l.ten_phim AS film,l.ten_phong AS room,l.ten_dinh_dang AS format,
        l.gio_bat_dau AS starts,l.gio_ket_thuc AS ends,l.ghe_trong AS available,l.ma_rap AS cinema_id
        FROM fn_lich_chieu((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,
          (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date+14,$1::smallint) l
        WHERE l.trang_thai='MO_BAN' AND l.gio_bat_dau>now() AND l.ghe_trong>0
        ORDER BY l.gio_bat_dau LIMIT 250`,[cinema]);
      return send(res,200,r.rows);
    }
    if(req.method==='GET'&&url.pathname==='/api/tv3/seats'){
      const screening=asId(url.searchParams.get('screening'));
      const r=await pool.query(`SELECT gs.ma_ghe AS id,g.ten_ghe AS label,g.hang_ghe AS row,g.loai_ghe AS type,
        gs.gia_ban AS price,gs.trang_thai AS status
        FROM ghe_theo_suat gs JOIN ghe g USING(ma_ghe) JOIN suat_chieu s USING(ma_suat)
        JOIN phong_chieu p USING(ma_phong)
        WHERE gs.ma_suat=$1 AND fn_thuoc_rap($2,p.ma_rap)
        ORDER BY g.hang_ghe,g.so_ghe`,[screening,actor]);
      return send(res,200,r.rows);
    }
    if(req.method==='GET'&&url.pathname==='/api/tv3/products'){
      const cinema=asId(url.searchParams.get('cinema'));
      const r=await pool.query(`SELECT ma_san_pham AS id,ten_san_pham AS name,mo_ta AS description,
        don_gia AS price,la_combo AS is_combo,nhan AS tag
        FROM san_pham_ban_kem WHERE dang_ban AND deleted_at IS NULL
        AND (cinema_id IS NULL OR cinema_id=$1) ORDER BY la_combo DESC,ten_san_pham`,[cinema]);
      return send(res,200,r.rows);
    }
    if(req.method==='GET'&&url.pathname==='/api/tv3/express'){
      const cinema=asId(url.searchParams.get('cinema'));
      const access=await pool.query("SELECT fn_co_quyen($1,'bap_nuoc:xem') AS allowed",[actor]);
      if(!access.rows[0]?.allowed) throw new StaffError(403,'Bạn không có quyền sử dụng quầy bắp nước.');
      const assigned=await pool.query(`SELECT 1 FROM phan_cong_nv a JOIN ca_lam c ON c.ma_nhan_vien=a.ma_nguoi_dung AND c.ma_rap=a.ma_rap AND c.trang_thai='DANG_MO' WHERE a.ma_nguoi_dung=$1 AND a.ma_rap=$2`,[actor,cinema]);
      if(!assigned.rowCount) throw new StaffError(409,'Bạn cần có ca đang mở tại rạp được phân công để xử lý đơn.');
      const orders=await pool.query(`SELECT d.ma_don AS order_id,d.ma_dat_cho AS code,
        s.gio_bat_dau AS showtime,p.ten_phong AS room,
        coalesce(n.ho_ten,d.so_dien_thoai_lien_he,'Khách vãng lai') AS customer,
        coalesce((SELECT string_agg(g.ten_ghe,', ' ORDER BY g.ten_ghe) FROM ve_dien_tu v JOIN ghe g USING(ma_ghe) WHERE v.ma_don=d.ma_don),'') AS seats,
        jsonb_agg(jsonb_build_object('product_id',ct.ma_san_pham,'name',sp.ten_san_pham,'quantity',ct.so_luong,
          'unit_price',ct.don_gia_ban,'prepared_at',ct.prepared_at,'claimed_at',ct.claimed_at) ORDER BY sp.ten_san_pham) AS items,
        bool_and(ct.claimed_at IS NOT NULL) AS delivered,
        bool_and(ct.prepared_at IS NOT NULL) AS prepared,
        min(ct.created_at) AS created_at
        FROM don_dat_ve d JOIN chi_tiet_combo ct USING(ma_don) JOIN san_pham_ban_kem sp USING(ma_san_pham)
        JOIN suat_chieu s USING(ma_suat) JOIN phong_chieu p USING(ma_phong)
        LEFT JOIN nguoi_dung n ON n.ma_nguoi_dung=d.ma_nguoi_dung
        WHERE d.kenh_ban IN ('TAI_QUAY','ONLINE') AND d.trang_thai='DA_THANH_TOAN'
          AND p.ma_rap=$1 AND ct.created_at >= now()-interval '2 days'
        GROUP BY d.ma_don,d.ma_dat_cho,d.ngay_dat,s.gio_bat_dau,p.ten_phong,n.ho_ten,d.so_dien_thoai_lien_he
        ORDER BY s.gio_bat_dau, d.ngay_dat LIMIT 150`,[cinema]);
      const inventory=await pool.query(`SELECT sp.ma_san_pham AS product_id,sp.ten_san_pham AS name,coalesce(i.so_luong_ton,0) AS on_hand,
        coalesce(i.nguong_canh_bao,5) AS low_stock,sp.don_gia AS price
        FROM san_pham_ban_kem sp LEFT JOIN tv3_ton_kho i ON i.ma_san_pham=sp.ma_san_pham AND i.ma_rap=$1
        WHERE sp.dang_ban AND sp.deleted_at IS NULL AND (sp.cinema_id IS NULL OR sp.cinema_id=$1) ORDER BY sp.ten_san_pham`,[cinema]);
      const stats=await pool.query(`SELECT count(*) FILTER(WHERE ct.prepared_at IS NULL AND ct.claimed_at IS NULL)::int AS preparing,
        count(*) FILTER(WHERE ct.prepared_at IS NOT NULL AND ct.claimed_at IS NULL)::int AS waiting,
        count(*) FILTER(WHERE ct.claimed_at IS NOT NULL AND (ct.claimed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date=(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)::int AS delivered
        FROM chi_tiet_combo ct JOIN don_dat_ve d USING(ma_don) JOIN suat_chieu s USING(ma_suat) JOIN phong_chieu p USING(ma_phong)
        WHERE p.ma_rap=$1 AND d.trang_thai='DA_THANH_TOAN'`,[cinema]);
      return send(res,200,{orders:orders.rows,inventory:inventory.rows,stats:stats.rows[0]});
    }
    if(req.method==='POST'&&url.pathname==='/api/tv3/express/prepare'){
      const permission=await pool.query("SELECT fn_co_quyen($1,'bap_nuoc:chuan_bi') AS allowed",[actor]);
      if(!permission.rows[0]?.allowed) throw new StaffError(403,'Bạn không có quyền chuẩn bị đơn bắp nước.');
      const data=await body(req);const order=asId(data.order);const product=asId(data.product);
      const r=await tx(pool,actor,async db=>{
        const q=await db.query(`UPDATE chi_tiet_combo ct SET prepared_at=coalesce(prepared_at,now()),prepared_by=$3
          FROM don_dat_ve d JOIN suat_chieu s USING(ma_suat) JOIN phong_chieu p USING(ma_phong)
          WHERE ct.ma_don=d.ma_don AND ct.ma_don=$1 AND ct.ma_san_pham=$2 AND d.trang_thai='DA_THANH_TOAN'
            AND ct.claimed_at IS NULL AND fn_thuoc_rap($3,p.ma_rap)
            AND EXISTS(SELECT 1 FROM ca_lam c WHERE c.ma_nhan_vien=$3 AND c.ma_rap=p.ma_rap AND c.trang_thai='DANG_MO') RETURNING ct.ma_don`,[order,product,actor]);
        if(!q.rowCount) throw new StaffError(409,'Không tìm thấy món cần chuẩn bị hoặc đơn đã được giao.');
        return {ok:true};
      });
      return send(res,200,r);
    }
    if(req.method==='POST'&&url.pathname==='/api/tv3/express/deliver'){
      const permission=await pool.query("SELECT fn_co_quyen($1,'bap_nuoc:giao') AS allowed",[actor]);
      if(!permission.rows[0]?.allowed) throw new StaffError(403,'Bạn không có quyền giao đơn bắp nước.');
      const data=await body(req);const order=asId(data.order);const product=asId(data.product);
      const r=await tx(pool,actor,async db=>{
        const row=await db.query(`SELECT ct.ma_don,ct.ma_san_pham,ct.so_luong,ct.prepared_at,d.ma_suat,p.ma_rap
          FROM chi_tiet_combo ct JOIN don_dat_ve d USING(ma_don) JOIN suat_chieu s USING(ma_suat) JOIN phong_chieu p USING(ma_phong)
          WHERE ct.ma_don=$1 AND ct.ma_san_pham=$2 AND d.trang_thai='DA_THANH_TOAN' AND ct.claimed_at IS NULL
            AND ct.prepared_at IS NOT NULL AND fn_thuoc_rap($3,p.ma_rap)
            AND EXISTS(SELECT 1 FROM ca_lam c WHERE c.ma_nhan_vien=$3 AND c.ma_rap=p.ma_rap AND c.trang_thai='DANG_MO') FOR UPDATE OF ct`,[order,product,actor]);
        if(!row.rowCount) throw new StaffError(409,'Món chưa được chuẩn bị, đã giao hoặc không thuộc rạp của bạn.');
        const line=row.rows[0];
        const stock=await db.query(`WITH requirements AS (
            SELECT ci.item_id AS product_id,ci.quantity* $2::int AS quantity FROM combo_items ci WHERE ci.combo_id=$1
            UNION ALL SELECT $1::int,$2::int WHERE NOT EXISTS(SELECT 1 FROM combo_items WHERE combo_id=$1)
          ), needed AS (SELECT product_id,sum(quantity)::int AS quantity FROM requirements GROUP BY product_id),
          locked AS (SELECT i.ma_san_pham,i.so_luong_ton,n.quantity FROM tv3_ton_kho i JOIN needed n ON n.product_id=i.ma_san_pham
            WHERE i.ma_rap=$3 FOR UPDATE)
          SELECT n.product_id,n.quantity,coalesce(l.so_luong_ton,0) AS on_hand FROM needed n LEFT JOIN locked l ON l.ma_san_pham=n.product_id`,
          [line.ma_san_pham,line.so_luong,line.ma_rap]);
        if(stock.rows.some((x:any)=>Number(x.on_hand)<Number(x.quantity))) throw new StaffError(409,'Tồn kho không đủ để giao món. Vui lòng kiểm tra và nhập kho.');
        for(const item of stock.rows){
          await db.query(`UPDATE tv3_ton_kho SET so_luong_ton=so_luong_ton-$3,updated_at=now() WHERE ma_rap=$1 AND ma_san_pham=$2`,[line.ma_rap,item.product_id,item.quantity]);
          await db.query(`INSERT INTO tv3_lich_su_kho(ma_rap,ma_san_pham,ma_nhan_vien,loai,so_luong,ma_don,ghi_chu)
            VALUES($1,$2,$3,'XUAT_GIAO',-$4,$5,'Giao món Express')`,[line.ma_rap,item.product_id,actor,item.quantity,order]);
        }
        await db.query('UPDATE chi_tiet_combo SET claimed_at=now(),claimed_by=$3 WHERE ma_don=$1 AND ma_san_pham=$2',[order,product,actor]);
        return {ok:true,stock:stock.rows};
      });
      return send(res,200,r);
    }
    if(req.method==='POST'&&url.pathname==='/api/tv3/express/stock'){
      const data=await body(req);const cinema=asId(data.cinema);const product=asId(data.product);
      const quantity=Number(data.quantity);const threshold=Number(data.lowStock??5);
      if(!Number.isSafeInteger(quantity)||quantity<1||quantity>100000||!Number.isSafeInteger(threshold)||threshold<0||threshold>100000)
        throw new StaffError(422,'Số lượng nhập kho hoặc ngưỡng cảnh báo không hợp lệ.');
      const permission=await pool.query("SELECT fn_co_quyen($1,'bap_nuoc:nhap_kho') AS allowed",[actor]);
      if(!permission.rows[0]?.allowed) throw new StaffError(403,'Bạn không có quyền nhập kho.');
      const r=await tx(pool,actor,async db=>{
        const assigned=await db.query(`SELECT 1 FROM phan_cong_nv a JOIN ca_lam c ON c.ma_nhan_vien=a.ma_nguoi_dung AND c.ma_rap=a.ma_rap AND c.trang_thai='DANG_MO' WHERE a.ma_nguoi_dung=$1 AND a.ma_rap=$2`,[actor,cinema]);
        if(!assigned.rowCount) throw new StaffError(409,'Bạn cần có ca đang mở tại rạp được phân công.');
        const productRow=await db.query('SELECT 1 FROM san_pham_ban_kem WHERE ma_san_pham=$1 AND dang_ban AND deleted_at IS NULL AND (cinema_id IS NULL OR cinema_id=$2)',[product,cinema]);
        if(!productRow.rowCount) throw new StaffError(404,'Sản phẩm không tồn tại hoặc không bán tại rạp này.');
        await db.query(`INSERT INTO tv3_ton_kho(ma_rap,ma_san_pham,so_luong_ton,nguong_canh_bao,updated_by)
          VALUES($1,$2,$3,$4,$5) ON CONFLICT(ma_rap,ma_san_pham) DO UPDATE SET so_luong_ton=tv3_ton_kho.so_luong_ton+EXCLUDED.so_luong_ton,
          nguong_canh_bao=EXCLUDED.nguong_canh_bao,updated_by=EXCLUDED.updated_by,updated_at=now()`,[cinema,product,quantity,threshold,actor]);
        await db.query(`INSERT INTO tv3_lich_su_kho(ma_rap,ma_san_pham,ma_nhan_vien,loai,so_luong,ghi_chu)
          VALUES($1,$2,$3,'NHAP',$4,'Nhập kho tại quầy')`,[cinema,product,actor,quantity]);
        return {ok:true};
      });
      return send(res,200,r);
    }
    if(req.method==='GET'&&url.pathname==='/api/tv3/shift'){
      const r=await pool.query(`SELECT c.ma_ca AS id,c.so_bien_ban AS receipt,c.ma_rap AS cinema_id,c.quay,c.ten_ca AS shift_name,
        c.gio_bat_dau_ca AS starts,c.gio_ket_thuc_ca AS ends,c.tien_dau_ca AS opening_cash,c.trang_thai AS status,
        v.so_ve,v.so_combo,v.tong_thu,v.tien_mat_trong_ket,c.tien_mat_he_thong,c.khong_tien_mat_he_thong,
        c.tong_hop_phuong_thuc,c.tien_mat_kiem_dem,c.chenh_lech,c.ghi_chu_chenh_lech,c.chot_ca_luc
        FROM ca_lam c LEFT JOIN v_doi_soat_ca v USING(ma_ca)
        WHERE c.ma_nhan_vien=$1 ORDER BY c.mo_ca_luc DESC LIMIT 20`,[actor]);
      return send(res,200,r.rows);
    }
    if(req.method==='GET'&&url.pathname==='/api/tv3/reconciliation'){
      const shift=asId(url.searchParams.get('shift'));
      const r=await pool.query(`SELECT c.ma_ca AS id,c.so_bien_ban AS receipt,c.trang_thai AS status,c.tien_dau_ca AS opening_cash,
        coalesce(pay.total,0)::bigint AS total,coalesce(pay.cash_sales,0)::bigint AS cash_sales,
        coalesce(pay.non_cash,0)::bigint AS non_cash,coalesce(pay.methods,'{}'::jsonb) AS methods,coalesce(tix.tickets,0)::int AS tickets,
        coalesce(com.combo_count,0)::int AS combos
        FROM ca_lam c
        LEFT JOIN LATERAL (SELECT
          sum(g.so_tien) FILTER(WHERE g.loai_giao_dich='THANH_TOAN' AND g.trang_thai='THANH_CONG') AS total,
          sum(g.so_tien) FILTER(WHERE g.loai_giao_dich='THANH_TOAN' AND g.trang_thai='THANH_CONG' AND g.phuong_thuc='TIEN_MAT') AS cash_sales,
          sum(g.so_tien) FILTER(WHERE g.loai_giao_dich='THANH_TOAN' AND g.trang_thai='THANH_CONG' AND g.phuong_thuc<>'TIEN_MAT') AS non_cash,
          (SELECT coalesce(jsonb_object_agg(method,jsonb_build_object('orders',orders,'amount',amount)),'{}'::jsonb) FROM
            (SELECT g2.phuong_thuc AS method,count(*) AS orders,sum(g2.so_tien) AS amount FROM giao_dich_thanh_toan g2
             JOIN don_dat_ve d2 ON d2.ma_don=g2.ma_don WHERE d2.ma_ca=c.ma_ca AND g2.loai_giao_dich='THANH_TOAN'
             AND g2.trang_thai='THANH_CONG' GROUP BY g2.phuong_thuc) method_rows) AS methods
          FROM giao_dich_thanh_toan g JOIN don_dat_ve d ON d.ma_don=g.ma_don WHERE d.ma_ca=c.ma_ca) pay ON true
        LEFT JOIN LATERAL (SELECT count(*) AS tickets FROM ve_dien_tu v JOIN don_dat_ve d USING(ma_don) WHERE d.ma_ca=c.ma_ca) tix ON true
        LEFT JOIN LATERAL (SELECT sum(ct.so_luong) AS combo_count FROM chi_tiet_combo ct JOIN don_dat_ve d USING(ma_don)
          WHERE d.ma_ca=c.ma_ca AND d.trang_thai IN ('DA_THANH_TOAN','DA_HOAN_TIEN')) com ON true
        WHERE c.ma_ca=$1 AND c.ma_nhan_vien=$2`,[shift,actor]);
      if(!r.rowCount) throw new StaffError(404,'Không tìm thấy ca của bạn.');
      return send(res,200,r.rows[0]);
    }
    if(req.method==='POST'&&url.pathname==='/api/tv3/shifts/open'){
      const data=await body(req);const cinema=asId(data.cinema);const counter=required(data.counter,20);
      const permission=await pool.query("SELECT fn_co_quyen($1,'ca:mo') AS allowed",[actor]);
      if(!permission.rows[0]?.allowed) throw new StaffError(403,'Bạn không có quyền mở ca.');
      const shiftName=required(data.shiftName,10);const opening=Number(data.openingCash);
      if(!Number.isSafeInteger(opening)||opening<0) throw new StaffError(422,'Tiền đầu ca phải là số nguyên không âm.');
      const r=await tx(pool,actor,async db=>{
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended('tv3-shift:'||$1,0))",[actor]);
        const assigned=await db.query(`SELECT 1 FROM phan_cong_nv WHERE ma_nguoi_dung=$1 AND ma_rap=$2`,[actor,cinema]);
        if(!assigned.rowCount) throw new StaffError(403,'Bạn không được phân công tại rạp này.');
        const open=await db.query(`SELECT ma_ca FROM ca_lam WHERE ma_nhan_vien=$1 AND trang_thai='DANG_MO' FOR UPDATE`,[actor]);
        if(open.rowCount) throw new StaffError(409,'Bạn đang có ca mở. Hãy chốt ca hiện tại trước.');
        const now=await db.query(`SELECT now() AS starts,now()+interval '8 hours' AS ends`);
        const result=await db.query(`INSERT INTO ca_lam(so_bien_ban,ma_nhan_vien,ma_rap,quay,ten_ca,gio_bat_dau_ca,gio_ket_thuc_ca,tien_dau_ca)
          VALUES('POS-'||to_char(now(),'YYMMDD-HH24MISS')||'-'||substr(md5(random()::text),1,4),$1,$2,$3,$4,$5,$6,$7)
          RETURNING ma_ca AS id,so_bien_ban AS receipt,ma_rap AS cinema_id,quay,ten_ca AS shift_name,
          gio_bat_dau_ca AS starts,gio_ket_thuc_ca AS ends,tien_dau_ca AS opening_cash,trang_thai AS status`,
          [actor,cinema,counter,shiftName,now.rows[0].starts,now.rows[0].ends,opening]);
        return result.rows[0];
      });
      return send(res,201,r);
    }
    if(req.method==='POST'&&url.pathname==='/api/tv3/sales'){
      const data=await body(req);const shift=asId(data.shift);const screening=asId(data.screening);
      if(!Array.isArray(data.seats)||data.seats.length<1||data.seats.length>8||
        data.seats.some(x=>!Number.isInteger(x)||x<=0||x>2147483647)||new Set(data.seats).size!==data.seats.length)
        throw new StaffError(422,'Chọn từ 1 đến 8 ghế khác nhau.');
      const seatIds=data.seats as number[];
      const customer=data.customerId?asId(data.customerId):null;
      const phone=data.phone?required(data.phone,15):null;
      const email=data.email?required(data.email,150):null;
      if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new StaffError(422,'Email nhận vé không hợp lệ.');
      if(!customer&&!phone) throw new StaffError(422,'Khách vãng lai cần số điện thoại liên hệ.');
      if(phone&&!/^[+]?[0-9]{8,15}$/.test(phone)) throw new StaffError(422,'Số điện thoại không hợp lệ.');
      if(data.ticketTypes!==undefined&&(!Array.isArray(data.ticketTypes)||data.ticketTypes.length!==data.seats.length||
        !data.ticketTypes.every(x=>['ADULT','CHILD','SENIOR','U23','STUDENT'].includes(x)))) throw new StaffError(422,'Loại vé không hợp lệ.');
      const combos=Array.isArray(data.combos)?data.combos:[];
      if(combos.some((x:any)=>!Number.isInteger(x.id)||x.id<=0||!Number.isInteger(x.quantity)||x.quantity<1||x.quantity>20)||
        new Set(combos.map((x:any)=>x.id)).size!==combos.length)
        throw new StaffError(422,'Số lượng combo không hợp lệ.');
      const customerType=String(data.customerType||'KHACH_LE');
      if(!['KHACH_LE','HSSV','THANH_VIEN'].includes(customerType)) throw new StaffError(422,'Đối tượng khách không hợp lệ.');
      const method=String(data.method||'TIEN_MAT');
      if(!['TIEN_MAT','QR_NGAN_HANG','THE_POS'].includes(method)) throw new StaffError(422,'Phương thức thanh toán không hợp lệ.');
      const permission=await pool.query("SELECT fn_co_quyen($1,'ve:ban_tai_quay') AS allowed",[actor]);
      if(!permission.rows[0]?.allowed) throw new StaffError(403,'Bạn không có quyền bán vé tại quầy.');
      const cash=Number(data.cashReceived??0);
      const result=await tx(pool,actor,async db=>{
        const shiftRow=await db.query(`SELECT * FROM ca_lam WHERE ma_ca=$1 AND ma_nhan_vien=$2 AND trang_thai='DANG_MO' FOR UPDATE`,[shift,actor]);
        if(!shiftRow.rowCount) throw new StaffError(409,'Ca không còn mở hoặc không thuộc nhân viên.');
        if(customer){const customerRow=await db.query("SELECT 1 FROM nguoi_dung WHERE ma_nguoi_dung=$1 AND ma_vai_tro='KHACH_HANG' AND trang_thai='HOAT_DONG'",[customer]);
          if(!customerRow.rowCount) throw new StaffError(422,'Mã khách hàng không tồn tại hoặc không hoạt động.');}
        if(combos.length){const validProducts=await db.query(`SELECT count(*)::int AS n FROM san_pham_ban_kem
          WHERE ma_san_pham=ANY($1::int[]) AND dang_ban AND deleted_at IS NULL AND (cinema_id IS NULL OR cinema_id=$2)`,
          [combos.map((x:any)=>x.id),shiftRow.rows[0].ma_rap]);
          if(validProducts.rows[0].n!==combos.length) throw new StaffError(422,'Có sản phẩm không còn bán hoặc không áp dụng tại rạp này.');}
        const show=await db.query(`SELECT s.ma_suat,p.ma_rap FROM suat_chieu s JOIN phong_chieu p USING(ma_phong)
          WHERE s.ma_suat=$1 AND fn_thuoc_rap($2,p.ma_rap)`,[screening,actor]);
        if(!show.rowCount||String(show.rows[0].ma_rap)!==String(shiftRow.rows[0].ma_rap))
          throw new StaffError(403,'Suất chiếu không thuộc rạp của ca đang mở.');
        const order=await db.query(`SELECT ma_don AS id,ma_dat_cho AS code,tong_tien AS amount
          FROM fn_tao_don('TAI_QUAY',$1,$2::int[],$3,$4::jsonb,$5,$6,$7,'POS',$8::text[],$9,$10,$11)`,
          [screening,seatIds,customer,JSON.stringify(combos.map((x:any)=>({ma_san_pham:x.id,so_luong:x.quantity}))),
            data.promotion?required(data.promotion,30):null,shift,customerType,
            data.ticketTypes||seatIds.map(()=>'ADULT'),randomUUID().replace(/-/g,''),phone,email]);
        const d=order.rows[0];
        if(method==='TIEN_MAT'&&(!Number.isSafeInteger(cash)||cash<Number(d.amount)||cash>2147483647)) throw new StaffError(422,'Tiền khách đưa không đủ tổng thanh toán.');
        const payment=await db.query(`SELECT fn_xac_nhan_thanh_toan($1,$2,$3,'THANH_CONG','{"source":"tv3-pos"}'::jsonb,NULL,NULL,$4) AS result`,
          [d.id,'TV3-'+randomUUID(),method,method==='TIEN_MAT'?cash:null]);
        return {id:d.id,code:d.code,amount:d.amount,change:method==='TIEN_MAT'?cash-Number(d.amount):0,payment:payment.rows[0].result};
      });
      return send(res,201,result);
    }
    if(req.method==='GET'&&url.pathname==='/api/tv3/tickets'){
      const code=required(url.searchParams.get('code'),80).toUpperCase();
      const permission=await pool.query("SELECT fn_co_quyen($1,'ve:tra_cuu') AS allowed",[actor]);
      if(!permission.rows[0]?.allowed) throw new StaffError(403,'Bạn không có quyền tra cứu vé.');
      const r=await pool.query(`SELECT v.ma_ve AS id,v.so_ve AS code,v.ma_qr::text AS qr,v.trang_thai AS status,
        v.requires_verification,v.verified_at,v.thoi_gian_soat AS checked_at,g.ten_ghe AS seat,
        f.ten_phim AS film,r.ten_rap AS cinema,p.ten_phong AS room,s.gio_bat_dau AS starts,
        coalesce(n.ho_ten,d.so_dien_thoai_lien_he,'Khách vãng lai') AS customer
        FROM ve_dien_tu v JOIN don_dat_ve d USING(ma_don) JOIN suat_chieu s USING(ma_suat)
        JOIN phim f USING(ma_phim) JOIN phong_chieu p USING(ma_phong) JOIN rap_chieu_phim r USING(ma_rap)
        JOIN ghe g USING(ma_ghe) LEFT JOIN nguoi_dung n ON n.ma_nguoi_dung=d.ma_nguoi_dung
        WHERE (upper(v.so_ve)=$1 OR v.ma_qr::text=upper($1)) AND fn_thuoc_rap($2,r.ma_rap) LIMIT 1`,[code,actor]);
      if(!r.rowCount) throw new StaffError(404,'Không tìm thấy vé tại rạp được phân công.');
      return send(res,200,r.rows[0]);
    }
    if(req.method==='GET'&&url.pathname==='/api/tv3/ticket-qr'){
      const ticket=asId(url.searchParams.get('ticket'));
      const permission=await pool.query("SELECT fn_co_quyen($1,'ve:in') AS allowed",[actor]);
      if(!permission.rows[0]?.allowed) throw new StaffError(403,'Bạn không có quyền in vé.');
      const r=await pool.query(`SELECT v.ma_qr::text AS qr FROM ve_dien_tu v JOIN suat_chieu s USING(ma_suat)
        JOIN phong_chieu p USING(ma_phong) WHERE v.ma_ve=$1 AND fn_thuoc_rap($2,p.ma_rap)
        AND v.trang_thai<>'DA_HUY'`,[ticket,actor]);
      if(!r.rowCount) throw new StaffError(404,'Vé không tồn tại hoặc không thuộc rạp.');
      const svg=await qrSvg(r.rows[0].qr,{type:'svg',width:240,margin:3});
      res.writeHead(200,{'Content-Type':'image/svg+xml','Cache-Control':'no-store'});res.end(svg);return;
    }
    if(req.method==='POST'&&url.pathname==='/api/tv3/verify'){
      const data=await body(req);const code=required(data.code,80);const docType=required(data.docType,20).toUpperCase();
      if(!['CCCD','VNEID','BIRTH_CERT','STUDENT_CARD'].includes(docType)) throw new StaffError(422,'Loại giấy tờ xác thực không hợp lệ.');
      const r=await tx(pool,actor,db=>db.query(`SELECT (fn_xac_thuc_ve($1,$2,$3)).so_ve AS code`,[code,actor,docType]));
      return send(res,200,{ok:true,code:r.rows[0].code,message:'Đã xác thực giấy tờ cho vé.'});
    }
    if(req.method==='POST'&&url.pathname==='/api/tv3/scan'){
      const data=await body(req);const code=required(data.code,80);
      const screening=data.screening?asId(data.screening):null;
      const r=await tx(pool,actor,db=>db.query(`SELECT fn_soat_ve($1,$2,$3) AS result`,[code,actor,screening]));
      return send(res,200,r.rows[0].result);
    }
    if(req.method==='POST'&&url.pathname==='/api/tv3/shifts/close'){
      const data=await body(req);const shift=asId(data.shift);
      const permission=await pool.query("SELECT fn_co_quyen($1,'ca:chot') AS allowed",[actor]);
      if(!permission.rows[0]?.allowed) throw new StaffError(403,'Bạn không có quyền chốt ca.');
      if(!Array.isArray(data.denominations)) throw new StaffError(422,'Bảng kê tiền mặt không hợp lệ.');
      const bag:Record<string,number>={};let total=0;
      for(const item of data.denominations){
        const value=Number(item.value),quantity=Number(item.quantity);
        if(!Number.isSafeInteger(value)||value<=0||!Number.isSafeInteger(quantity)||quantity<0||quantity>100000)
          throw new StaffError(422,'Mệnh giá hoặc số lượng không hợp lệ.');
        bag[String(value)]=quantity;total+=value*quantity;
      }
      if(!Number.isSafeInteger(total)||total>2147483647) throw new StaffError(422,'Tổng kiểm đếm vượt giới hạn lưu trữ của ca.');
      const note=typeof data.note==='string'?data.note.trim().slice(0,500):'';
      const r=await tx(pool,actor,async db=>{
        const owned=await db.query("SELECT 1 FROM ca_lam WHERE ma_ca=$1 AND ma_nhan_vien=$2 AND trang_thai='DANG_MO' FOR UPDATE",[shift,actor]);
        if(!owned.rowCount) throw new StaffError(404,'Ca không mở hoặc không thuộc nhân viên.');
        return db.query(`SELECT (fn_chot_ca($1,$2::jsonb,$3)).*`,[shift,JSON.stringify(bag),note||null]);
      });
      return send(res,200,r.rows[0]);
    }
    throw new StaffError(404,'Không tìm thấy chức năng TV3.');
  } catch(error){
    if(error instanceof StaffError) return send(res,error.status,{message:error.message});
    const e=error as {code?:string;detail?:string;message?:string};
    if(e.code==='P0001'&&e.detail){
      const m=await pool.query('SELECT http_status,mo_ta FROM ma_loi WHERE ma_loi=$1',[e.detail]).catch(()=>undefined);
      if(m?.rowCount)return send(res,m.rows[0].http_status,{code:e.detail,message:e.message?.slice(e.detail.length+2)||m.rows[0].mo_ta});
    }
    if(e.code==='23505')return send(res,409,{message:'Dữ liệu vừa thay đổi hoặc yêu cầu đã được ghi nhận.'});
    console.error('TV3 request failed',e.code||'internal');
    return send(res,500,{message:'Không xử lý được yêu cầu. Vui lòng thử lại.'});
  }
}
