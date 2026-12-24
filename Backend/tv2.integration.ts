import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';

// Bộ tích hợp tạo giao dịch thật trong CSDL kiểm thử đã nạp seed.
const db = process.env.DATABASE_URL;
if (!db || !new URL(db).pathname.startsWith('/xitrum_tv2_test_')) {
  throw new Error('Dùng CSDL dùng một lần có tiền tố xitrum_tv2_test_ để chạy test.');
}
const origin = 'http://127.0.0.1:3199';
const pool = new Pool({connectionString:db});
const server = spawn(process.execPath,['dist/tv2.js'],{
  env:{...process.env,PORT:'3199',TV2_DEMO_GATEWAY:'1',TV2_SECURE_COOKIE:'0'}, stdio:['ignore','pipe','inherit']
});

class Client {
  private cookie = '';
  async call(path:string,data?:object,expected=200) {
    const response=await fetch(origin+'/api/tv2'+path,{
      method:data===undefined?'GET':'POST',
      headers:{Cookie:this.cookie,...(data===undefined?{}:{'Content-Type':'application/json'})},
      body:data===undefined?undefined:JSON.stringify(data)
    });
    const newCookie=response.headers.get('set-cookie');
    if (newCookie) this.cookie=newCookie.split(';')[0];
    if (path.startsWith('/qr')&&response.ok) {
      assert.equal(response.status,expected,path);
      assert.match(await response.text(),/<svg/);
      return;
    }
    const details=await response.json();
    assert.equal(response.status,expected,path+' '+JSON.stringify(details));
    return details;
  }
}

async function scanFixture() {
  const db=await pool.connect();
  try {
    await db.query(await readFile('../CoSoDuLieu/db/tests/support/fixtures.sql','utf-8'));
    const {rows:[{screening}]}=await db.query(`SELECT pg_temp.suat_mau($1,now()+interval '15 minutes') AS screening`,
      ['Test TV2 soát '+randomUUID().slice(0,8)]);
    return screening as string;
  } finally { db.release(); }
}

async function verifyStaffScan(customer:Client,staff:Client,otherStaff:Client,manager:Client,earlyQr:string) {
  const screening=await scanFixture();
  const seats=await customer.call('/seats?screening='+screening);
  const order=await customer.call('/orders',{screening,seats:[seats[0].id]},201);
  assert.equal((await customer.call('/payment/pay',{order:order.id,method:'MOMO',attempt:randomUUID()})).result,'CONFIRMED');
  const {rows:[saved]}=await pool.query('SELECT ma_ve,ma_qr,so_ve FROM ve_dien_tu WHERE ma_don=$1',[order.id]);
  await customer.call('/qr?ticket='+saved.ma_ve);
  const code=saved.ma_qr;
  await new Client().call('/staff/lookup',{code},401);
  await customer.call('/staff/lookup',{code},403);
  await manager.call('/staff/check-in',{code},403);
  await otherStaff.call('/staff/lookup',{code},404);
  const wrongCinema=await otherStaff.call('/staff/check-in',{code});
  assert.equal(wrongCinema.outcome.ma_loi,'SAI_RAP');
  assert.equal(wrongCinema.ticket,undefined);
  const tooEarly=await staff.call('/staff/check-in',{code:earlyQr});
  assert.equal(tooEarly.outcome.ma_loi,'NGOAI_GIO_SOAT');
  const {ticket:preview}=await staff.call('/staff/lookup',{code});
  assert.equal(preview.code,saved.so_ve);
  assert.equal(preview.seat,seats[0].label);
  assert.equal(preview.cinema,'XiTrum Quận 1');
  assert.ok(preview.film && preview.room && preview.starts);
  assert.equal(preview.status,'CHUA_SU_DUNG');
  assert.equal(preview.issue,null);
  const results=await Promise.all([
    staff.call('/staff/check-in',{code}),
    staff.call('/staff/check-in',{code:saved.so_ve})
  ]);
  assert.equal(results.filter(item=>item.outcome.hop_le).length,1);
  assert.equal(results.find(item=>!item.outcome.hop_le).outcome.ma_loi,'VE_DA_SU_DUNG');
  const {ticket:checked}=await staff.call('/staff/lookup',{code});
  assert.equal(checked.status,'DA_SOAT');
  assert.ok(checked.checkedAt);
  assert.equal(checked.issue,'VE_DA_SU_DUNG');
  await customer.call('/qr?ticket='+saved.ma_ve,undefined,404);
}

async function run() {
  const startup=await Promise.race([
    once(server.stdout!,'data').then(([chunk])=>chunk.toString()),
    once(server,'exit').then(()=>{throw new Error('Máy chủ không khởi động được.');}),
    new Promise<string>((_,reject)=>{
      setTimeout(()=>reject(new Error('Chờ máy chủ quá hạn.')),10000).unref();
    })
  ]);
  assert.match(startup,/XiTrum TV2/);
  const customer=new Client(), other=new Client(), manager=new Client(), otherManager=new Client();
  const staff=new Client(),otherStaff=new Client();
  await customer.call('/orders',undefined,401);
  for (const [client,email] of [[customer,'khach.demo@example.com'],[other,'lanphuong@example.com'],
    [manager,'quanly.q1@xitrum.vn'],[otherManager,'quanly.q7@xitrum.vn'],
    [staff,'thuha.nv@xitrum.vn'],[otherStaff,'ngocanh.nv@xitrum.vn']] as const) {
    await client.call('/login',{email,password:'XiTrum@12345'});
  }
  assert.deepEqual((await customer.call('/session')).policy,{minutes:1440,percent:100});

  const screenings = await customer.call('/screenings');
  const future = await pool.query(`SELECT s.ma_suat FROM suat_chieu s JOIN phong_chieu p USING(ma_phong)
    JOIN rap_chieu_phim r USING(ma_rap) WHERE r.ma_code='Q1' AND s.gio_bat_dau>now()+interval '49 hours'
    ORDER BY s.gio_bat_dau LIMIT 1`);
  const screening=String(future.rows[0].ma_suat);
  assert.ok(screenings.some((row:{id:string})=>row.id===screening));
  const seats=await customer.call('/seats?screening='+screening);
  const standard=seats.filter((s:{type:string})=>s.type==='THUONG');
  assert.ok(standard.length>=3);
  const catalog=await customer.call('/products?screening='+screening);
  assert.ok(catalog.length);
  const first=await customer.call('/orders',{screening,seats:[standard[0].id],mobile:true,
    products:[{id:catalog[0].id,quantity:1}]},201);
  const rejected={order:first.id,method:'ZALOPAY',attempt:randomUUID()};
  await other.call('/payment/pay',rejected,404);
  assert.equal((await customer.call('/payment/pay',rejected)).result,'FAILED');
  const beforeRetry=(await customer.call('/orders')).find((o:{id:string})=>o.id===first.id);
  assert.equal(beforeRetry.status,'CHO_THANH_TOAN');
  assert.equal(beforeRetry.tickets.length,0);
  assert.equal(beforeRetry.snacks,catalog[0].price);
  assert.equal(beforeRetry.seats[0],standard[0].label);
  const paid={order:first.id,method:'MOMO',attempt:randomUUID()};
  assert.equal((await customer.call('/payment/pay',paid)).result,'CONFIRMED');
  assert.equal((await customer.call('/payment/pay',paid)).result,'CONFIRMED');
  const callbacks=await pool.query(`SELECT process_result FROM payment_webhooks
    WHERE merchant_txn_ref=ANY($1::text[]) ORDER BY id`,[['TV2-'+rejected.attempt,'TV2-'+paid.attempt]]);
  assert.deepEqual(callbacks.rows.map(row=>row.process_result),['FAILED','CONFIRMED']);
  const current=(await customer.call('/orders')).find((o:{id:string})=>o.id===first.id);
  assert.equal(current.tickets.length,1);
  assert.equal(current.status,'DA_THANH_TOAN');
  await customer.call('/qr?ticket='+current.tickets[0].id);
  await other.call('/qr?ticket='+current.tickets[0].id,undefined,404);

  const complaint=await customer.call('/complaints',{order:first.id,type:'THANH_TOAN',title:'Kiểm tra TV2',
    details:'Khách gửi khiếu nại từ màn hình thanh toán.',phone:'0900000000'},201);
  const request=await customer.call('/requests',{order:first.id,type:'HUY_VE',reason:'Thay đổi lịch'},201);
  assert.equal(request.tien_hoan,first.amount);
  await customer.call('/requests',{order:first.id,type:'HUY_VE',reason:'Gửi trùng'},409);
  await otherManager.call('/manager/requests',{request:request.ma_yeu_cau,approve:true},403);
  await manager.call('/manager/requests',{request:request.ma_yeu_cau,approve:true});
  let queue=await manager.call('/manager/queue');
  const entry=queue.refunds.find((r:{booking:string})=>r.booking===first.code);
  assert.equal(entry.status,'REQUESTED');
  await manager.call('/manager/demo-refund',{refund:entry.id});
  await manager.call('/manager/demo-refund',{refund:entry.id});
  const refund=(await customer.call('/orders')).find((o:{id:string})=>o.id===first.id);
  assert.equal(refund.status,'DA_HOAN_TIEN');
  assert.equal(Number(refund.refunds[0].amount),first.amount);
  await customer.call('/qr?ticket='+current.tickets[0].id,undefined,404);
  const complaintId=queue.complaints.find((c:{code:string})=>c.code===complaint.code).id;
  await manager.call('/manager/complaints',{complaint:complaintId,reply:'Rạp đã đối soát.'});
  assert.equal((await customer.call('/complaints')).find((c:{code:string})=>c.code===complaint.code).reply,'Rạp đã đối soát.');

  const late=await customer.call('/orders',{screening,seats:[standard[1].id]},201);
  const ref='TV2-'+randomUUID();
  await pool.query("SELECT fn_xac_nhan_thanh_toan($1,$2,'MOMO','CHO_XU_LY')",[late.id,ref]);
  await pool.query("UPDATE don_dat_ve SET han_thanh_toan=now()-interval '1 minute' WHERE ma_don=$1",[late.id]);
  await pool.query("UPDATE ghe_theo_suat SET han_giu_ghe=now()-interval '1 minute' WHERE ma_don_giu=$1",[late.id]);
  assert.equal((await customer.call('/payment/pay',{order:late.id,method:'MOMO',attempt:randomUUID()})).result,'HET_GIO_GIU_GHE');
  const lateCallback=await pool.query("SELECT fn_callback($1,'MOMO',$2,$3,true,true,'{}') AS result",[ref,'TEST-'+ref,late.amount]);
  assert.equal(lateCallback.rows[0].result,'LATE_REFUND');
  const expired=(await customer.call('/orders')).find((o:{id:string})=>o.id===late.id);
  assert.equal(expired.status,'HET_HAN');
  assert.equal(expired.tickets.length,0);
  assert.equal(expired.refunds[0].reason,'LATE_CALLBACK');

  const exchangeOrder=await customer.call('/orders',{screening,seats:[standard[2].id]},201);
  assert.equal((await customer.call('/payment/pay',{order:exchangeOrder.id,method:'MOMO',attempt:randomUUID()})).result,'CONFIRMED');
  const options=await customer.call('/screenings?exchange='+exchangeOrder.id);
  assert.ok(options.length);
  const exchange=await customer.call('/requests',{order:exchangeOrder.id,type:'DOI_SUAT',target:options[0].id,reason:'Đổi lịch'},201);
  await manager.call('/manager/requests',{request:exchange.ma_yeu_cau,approve:true});
  const approved=(await customer.call('/orders')).find((o:{id:string})=>o.id===exchangeOrder.id);
  assert.equal(approved.request.status,'DA_DUYET');
  assert.equal(approved.starts,exchangeOrder.starts || current.starts);
  const {rows:[early]}=await pool.query('SELECT ma_qr FROM ve_dien_tu WHERE ma_don=$1',[exchangeOrder.id]);
  await verifyStaffScan(customer,staff,otherStaff,manager,early.ma_qr);
  for (const page of ['/web/chon-ghe.html','/mobile/chon-ghe.html','/web/combo.html','/mobile/combo.html','/web/ve-cua-toi.html','/mobile/ve-cua-toi.html','/web/thanh-toan.html','/mobile/thanh-toan.html',
    '/web/khieu-nai.html','/mobile/khieu-nai.html']) {
    const response=await fetch(origin+page);
    assert.equal(response.status,200,page);
    const html=await response.text();
    assert.match(html,/assets\/tv2\.js/);
    assert.doesNotMatch(html,/data-state-btn|payment-demo\.js/);
  }
  const adminComplaintPage=await fetch(origin+'/admin/khieu-nai.html');
  assert.equal(adminComplaintPage.status,200,'/admin/khieu-nai.html');
  const adminComplaintHtml=await adminComplaintPage.text();
  assert.match(adminComplaintHtml,/admin-core\.js/);
  assert.match(adminComplaintHtml,/tv4\.js/);
  assert.doesNotMatch(adminComplaintHtml,/data-state-btn|payment-demo\.js/);
  const staffPage=await fetch(origin+'/staff/soat-ve.html');
  assert.equal(staffPage.status,200);
  assert.match(await staffPage.text(),/assets\/staff-check-in\.js/);
  for (const path of ['/assets/staff-check-in.js','/assets/jsqr.js']) {
    assert.equal((await fetch(origin+path)).status,200,path);
  }
  console.log('PASS TV2: thanh toán, vé QR, phân quyền, hủy và hoàn, callback muộn, đổi suất, khiếu nại và soát vé.');
}

void run().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{
  server.kill();
  await pool.end();
});
