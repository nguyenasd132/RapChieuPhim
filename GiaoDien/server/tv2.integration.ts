import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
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
  await customer.call('/orders',undefined,401);
  for (const [client,email] of [[customer,'khach.demo@example.com'],[other,'lanphuong@example.com'],
    [manager,'quanly.q1@xitrum.vn'],[otherManager,'quanly.q7@xitrum.vn']] as const) {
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
  const first=await customer.call('/orders',{screening,seats:[standard[0].id],mobile:true},201);
  await other.call('/payment/start',{order:first.id},404);
  const failed=await customer.call('/payment/start',{order:first.id},201);
  assert.equal((await customer.call('/payment/demo-result',{ref:failed.ref,success:false})).result,'FAILED');
  const paid=await customer.call('/payment/start',{order:first.id},201);
  assert.notEqual(paid.ref,failed.ref);
  assert.equal((await customer.call('/payment/demo-result',{ref:paid.ref,success:true})).result,'CONFIRMED');
  assert.equal((await customer.call('/payment/demo-result',{ref:paid.ref,success:true})).result,'DUPLICATE');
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
  const pending=await customer.call('/payment/start',{order:late.id},201);
  await pool.query("UPDATE don_dat_ve SET han_thanh_toan=now()-interval '1 minute' WHERE ma_don=$1",[late.id]);
  await pool.query("UPDATE ghe_theo_suat SET han_giu_ghe=now()-interval '1 minute' WHERE ma_don_giu=$1",[late.id]);
  assert.equal((await customer.call('/payment/demo-result',{ref:pending.ref,success:true})).result,'LATE_REFUND');
  const expired=(await customer.call('/orders')).find((o:{id:string})=>o.id===late.id);
  assert.equal(expired.status,'HET_HAN');
  assert.equal(expired.tickets.length,0);
  assert.equal(expired.refunds[0].reason,'LATE_CALLBACK');

  const exchangeOrder=await customer.call('/orders',{screening,seats:[standard[2].id]},201);
  const exchangePayment=await customer.call('/payment/start',{order:exchangeOrder.id},201);
  await customer.call('/payment/demo-result',{ref:exchangePayment.ref,success:true});
  const options=await customer.call('/screenings?exchange='+exchangeOrder.id);
  assert.ok(options.length);
  const exchange=await customer.call('/requests',{order:exchangeOrder.id,type:'DOI_SUAT',target:options[0].id,reason:'Đổi lịch'},201);
  await manager.call('/manager/requests',{request:exchange.ma_yeu_cau,approve:true});
  const approved=(await customer.call('/orders')).find((o:{id:string})=>o.id===exchangeOrder.id);
  assert.equal(approved.request.status,'DA_DUYET');
  assert.equal(approved.starts,exchangeOrder.starts || current.starts);
  for (const page of ['/web/ve-cua-toi.html','/mobile/ve-cua-toi.html','/web/thanh-toan.html','/mobile/thanh-toan.html',
    '/web/khieu-nai.html','/mobile/khieu-nai.html','/admin/khieu-nai.html']) {
    const response=await fetch(origin+page);
    assert.equal(response.status,200,page);
    assert.match(await response.text(),/assets\/tv2\.js/);
  }
  console.log('PASS TV2: thanh toán, vé QR, phân quyền, hủy và hoàn, callback muộn, đổi suất và khiếu nại.');
}

void run().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{
  server.kill();
  await pool.end();
});
