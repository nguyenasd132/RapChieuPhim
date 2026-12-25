(() => {
  type Json = Record<string, any>;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector(selector) as T;
  const page = location.pathname.split('/').pop() || '';
  const main = document.querySelector('main');
  if (!main || !['ca-truc.html','ban-ve-pos.html','bap-nuoc.html'].includes(page)) return;
  const api = async <T=any>(path:string, body?:Json):Promise<T> => {
    const r=await fetch('/api/tv2'+path,{method:body?'POST':'GET',credentials:'same-origin',
      headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});
    const ct=r.headers.get('content-type')||'';
    if(!ct.includes('application/json')) throw new Error('Mở trang nhân viên qua máy chủ XiTrum (npm --prefix GiaoDien start) để đồng bộ dữ liệu trực tiếp.');
    const data=await r.json().catch(()=>({message:'Phản hồi máy chủ không hợp lệ.'}));
    if(!r.ok) throw new Error(data.message || 'Yêu cầu thất bại.');
    return data as T;
  };
  const node=(tag:string,cls:string,txt?:string) => {
    const e=document.createElement(tag); e.className=cls; if(txt!==undefined)e.textContent=txt; return e;
  };
  const money=(n:number)=>new Intl.NumberFormat('vi-VN',{style:'currency',currency:'VND',maximumFractionDigits:0}).format(n||0);
  const date=(s:string)=>new Date(s).toLocaleString('vi-VN');
  const shell=node('section','lg:col-span-12 w-full min-w-0 min-h-[calc(100vh-10rem)] flex flex-col items-center justify-center gap-gutter-lg');
  const notice=node('p','text-body-md text-light-on-surface-variant'); notice.setAttribute('role','status');
  const login=node('form','w-full max-w-md rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-6 md:p-8 shadow-lg space-y-4') as HTMLFormElement;
  login.hidden=true;
  login.append(node('h2','font-headline text-title-md','Đăng nhập nhân viên'));
  const email=node('input','block w-full rounded border-light-outline-variant') as HTMLInputElement; email.type='email'; email.name='email'; email.placeholder='Email'; email.required=true;
  const password=node('input','block w-full rounded border-light-outline-variant') as HTMLInputElement; password.type='password'; password.name='password'; password.placeholder='Mật khẩu'; password.required=true;
  login.append(node('label','block','Email'),email,node('label','block','Mật khẩu'),password);
  const loginBtn=node('button','rounded bg-light-primary px-4 py-2 text-light-on-primary','Đăng nhập') as HTMLButtonElement; loginBtn.type='submit'; login.append(loginBtn);
  const work=node('div','w-full flex flex-col gap-gutter-lg'); work.hidden=true;
  const heading=node('div','flex flex-wrap items-center justify-between gap-gutter-md');
  const headingText=node('div','flex flex-col gap-1');
  headingText.append(node('h2','font-headline text-title-md text-light-on-surface','Không gian nghiệp vụ nhân viên'));
  const identity=node('span','font-label text-label-sm text-light-on-surface-variant');
  const logout=node('button','text-light-primary underline','Đăng xuất') as HTMLButtonElement; logout.type='button';
  heading.append(headingText,identity,logout); work.append(heading);
  const content=node('div','flex flex-col gap-gutter-lg');
  work.append(content); shell.append(notice,login,work);
  const original=Array.from(main.children); original.forEach(e=>(e as HTMLElement).hidden=true);
  main.prepend(shell);
  let staff:any=null, shift:any=null, screenings:any[]=[];
  const panel=(title:string)=>{const p=node('section','rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-gutter-lg shadow-sm flex flex-col gap-gutter-md');p.append(node('h3','font-headline text-title-md text-light-on-surface',title));return p;};
  const field=(label:string,type='text',value=''): {wrap:HTMLLabelElement,input:HTMLInputElement}=>{const wrap=node('label','flex flex-col gap-1 text-label-sm text-light-on-surface-variant',label) as HTMLLabelElement;const i=node('input','rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-light-on-surface') as HTMLInputElement;i.type=type;i.value=value;wrap.append(i);return {wrap,input:i};};
  const btn=(label:string)=>{const b=node('button','rounded bg-light-primary px-4 py-2 text-light-on-primary hover:opacity-90 disabled:opacity-50',label) as HTMLButtonElement;b.type='button';return b;};
  const msg=(p:HTMLElement,s:string)=>{p.textContent=s;};
  async function start(){
    try{
      const session=await api<any>('/session');
      if(!['NHAN_VIEN_BAN_VE','QUAN_LY_CA'].includes(session.role))throw new Error('Vui lòng đăng nhập bằng tài khoản nhân viên bán vé hoặc quản lý ca.');
      staff=session; const current=await api<any>('/staff/shift/current'); staff=current.staff; shift=current.shift;
      identity.textContent=(staff?.name||session.name)+' · '+(staff?.cinemaName||'Rạp được phân công');
      const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
      let textNode:Node|null;
      while((textNode=walker.nextNode())){
        const value=textNode.nodeValue||'';
        if(value.includes('Lê Thu Hà')||value.includes('Phạm Gia Huy')) textNode.nodeValue=value.replace(/Lê Thu Hà|Phạm Gia Huy/g,staff?.name||session.name);
        else if(value.includes('XiTrum Quận 1')) textNode.nodeValue=value.replace(/XiTrum Quận 1[^\\n]*/g,(staff?.cinemaName||'Rạp được phân công')+(shift?' · '+shift.counter:''));
        else if(value.trim()==='GH') textNode.nodeValue=(staff?.name||session.name).split(/\\s+/).slice(-2).map((x:string)=>x[0]).join('').toUpperCase();
      }
      login.hidden=true;work.hidden=false;notice.textContent='';
      if(page==='ca-truc.html') await renderShift();
      if(page==='ban-ve-pos.html') await renderPos();
      if(page==='bap-nuoc.html') await renderCombos();
    }catch(e){work.hidden=true;login.hidden=false;notice.textContent=(e as Error).message==='Failed to fetch'?'Không kết nối được máy chủ.':(e as Error).message;}
  }
  login.addEventListener('submit',async ev=>{ev.preventDefault();loginBtn.disabled=true;try{await api('/login',{email:email.value,password:password.value});login.reset();await start();}catch(e){notice.textContent=(e as Error).message;}finally{loginBtn.disabled=false;}});
  logout.addEventListener('click',async()=>{try{await api('/logout',{});location.reload();}catch(e){notice.textContent=(e as Error).message;}});
  function resetContent(){content.replaceChildren();}
  async function renderShift(){
    resetContent();
    const current=await api<any>('/staff/shift/current');shift=current.shift;staff=current.staff;
    if(!shift){
      const p=panel('Mở ca làm việc');const cinema=node('p','text-body-md text-light-on-surface-variant',staff.cinemaName+' ('+staff.cinemaCode+')');
      const counter=field('Quầy','text','Quầy 02'),name=field('Ca','text','CHIEU'),start=field('Bắt đầu','datetime-local'),end=field('Kết thúc','datetime-local'),cash=field('Tiền đầu ca','number','0');
      const now=new Date(); const plus=(d:number)=>{const x=new Date(now.getTime()+d*3600000);return new Date(x.getTime()-x.getTimezoneOffset()*60000).toISOString().slice(0,16);};
      start.input.value=plus(0);end.input.value=plus(8);
      const open=btn('Mở ca');open.addEventListener('click',async()=>{open.disabled=true;try{await api('/staff/shift/open',{cinemaId:staff.cinemaId,counter:counter.input.value,name:name.input.value.toUpperCase(),startedAt:new Date(start.input.value).toISOString(),endsAt:new Date(end.input.value).toISOString(),openingCash:Number(cash.input.value)});await renderShift();}catch(e){msg(notice,(e as Error).message);}finally{open.disabled=false;}});
      p.append(cinema,counter.wrap,name.wrap,start.wrap,end.wrap,cash.wrap,open);content.append(p);return;
    }
    const data=await api<any>('/staff/shift/reconcile');const t=data.totals||{};
    const summary=panel('Ca đang mở · '+shift.reportCode);
    const grid=node('div','grid grid-cols-2 md:grid-cols-4 gap-gutter-md');
    [['Vé',t.so_ve],['Combo',t.so_combo],['Tổng thu',money(Number(t.tong_thu||0))],['Tiền mặt hệ thống',money(Number(t.tien_mat_trong_ket||0))]].forEach(([k,v])=>{const c=node('div','rounded bg-light-surface-container-low p-gutter-md');c.append(node('span','text-label-sm text-light-on-surface-variant',String(k)),node('p','font-mono text-title-md',String(v??0)));grid.append(c);});
    summary.append(grid);
    const methods=node('div','flex flex-wrap gap-gutter-md');(data.methods||[]).forEach((m:any)=>methods.append(node('p','text-body-sm',m.method+': '+money(Number(m.amount))+' ('+m.orders+' đơn)')));summary.append(methods);
    const denominations=[500000,200000,100000,50000,20000,10000,5000,2000,1000];
    const countFields=denominations.map(d=>({denomination:d,...field(d.toLocaleString('vi-VN')+' đồng','number','0')}));
    countFields.forEach(x=>{x.input.min='0';x.input.step='1';x.input.className+=' w-24';});
    const counted=node('p','font-mono text-title-md','Tiền mặt kiểm đếm: 0 ₫');
    const actualOther=field('Chuyển khoản / phương thức khác thực tế','number',String(t.nonCash||0));
    actualOther.input.min='0';
    const note=field('Ghi chú chênh lệch','text');note.input.maxLength=350;
    const totalCash=()=>countFields.reduce((sum,x)=>sum+x.denomination*Math.max(0,Number(x.input.value)||0),0);
    const updateCount=()=>{counted.textContent='Tiền mặt kiểm đếm: '+money(totalCash());};
    countFields.forEach(x=>x.input.addEventListener('input',updateCount));
    const close=btn('Chốt ca');close.addEventListener('click',async()=>{close.disabled=true;try{
      const actual=totalCash(),expected=Number(t.tien_mat_trong_ket||0);
      const other=Number(actualOther.input.value),expectedOther=Number(t.nonCash||0);
      if((actual!==expected||other!==expectedOther)&&!note.input.value.trim())throw new Error('Bắt buộc ghi chú khi số tiền kiểm đếm lệch hệ thống.');
      const cashCount:Record<string,number>={};countFields.forEach(x=>cashCount[String(x.denomination)]=Math.max(0,Number(x.input.value)||0));
      const fullNote=[note.input.value.trim(),other!==expectedOther?`Chuyển khoản/phương thức khác thực tế ${other}; hệ thống ${expectedOther}.`: ''].filter(Boolean).join(' | ');
      await api('/staff/shift/close',{cashCount,note:fullNote||null});msg(notice,'Đã chốt ca thành công.');await renderShift();
    }catch(e){msg(notice,(e as Error).message);}finally{close.disabled=false;}});
    const countsGrid=node('div','grid grid-cols-2 sm:grid-cols-3 gap-gutter-sm');countFields.forEach(x=>countsGrid.append(x.wrap));
    summary.append(node('h4','font-headline text-title-sm','Bảng kê tiền mặt'),countsGrid,counted,actualOther.wrap,note.wrap,close);content.append(summary);
  }
  async function renderPos(){
    resetContent();if(!shift){const p=panel('Chưa mở ca');p.append(node('p','text-body-md','Bạn cần mở ca trước khi bán vé.'),Object.assign(node('a','text-light-primary underline','Đi đến Ca trực'),{href:'ca-truc.html'}));content.append(p);return;}
    screenings=await api<any[]>('/staff/pos/screenings');
    const p=panel('Bán vé tại quầy');const show=node('select','rounded border border-light-outline-variant px-3 py-2') as HTMLSelectElement;show.append(new Option('Chọn suất chiếu',''));screenings.forEach(s=>show.append(new Option(`${s.movie} · ${date(s.starts)} · ${s.room}`,String(s.id))));
    const seatsBox=node('div','grid grid-cols-5 sm:grid-cols-8 gap-2');const typeBox=node('div','grid grid-cols-2 sm:grid-cols-4 gap-2');
    const seatTypeList=node('div','flex flex-col gap-2');
    const productBox=node('div','grid grid-cols-1 sm:grid-cols-2 gap-2');const selected=new Map<number,string>();const quantities=new Map<number,number>();let prices:any[]=[];let products:any[]=[];let ticketTypes:any[]=[];let pendingOrder:any=null;
    const promo=field('Mã khuyến mãi','text');promo.input.placeholder='HSSV30';
    const orderInfo=node('p','text-body-sm text-light-on-surface-variant','Chưa tạo đơn giữ ghế.');
    const total=node('p','font-mono text-title-lg','Tổng tạm tính: 0 ₫');total.id='pos-grand-total';
    const cash=field('Tiền khách đưa','number','0');cash.input.id='pos-cash-given';
    const change=node('p','font-mono text-body-md','Tiền thối: 0 ₫');change.id='pos-cash-change';
    const paymentMethod=node('select','rounded border border-light-outline-variant px-3 py-2') as HTMLSelectElement;
    [['TIEN_MAT','Tiền mặt'],['QR_NGAN_HANG','QR ngân hàng'],['THE_POS','Thẻ POS'],['VI_XITRUM','Ví XiTrum']].forEach(([v,l])=>paymentMethod.append(new Option(l,v)));
    const calcOrder=btn('Tạo đơn & tính tổng (áp mã KM)');
    const pay=btn('Xác nhận thanh toán');const legacyReset=document.getElementById('pos-reset-btn');legacyReset?.removeAttribute('id');
    const reset=btn('Đặt lại');reset.id='pos-reset-btn';
    const invalidateOrder=()=>{if(pendingOrder){pendingOrder=null;orderInfo.textContent='Thông tin đã đổi — cần tạo lại đơn để tính tổng chính xác.';}};
    const renderSeatTypes=()=>{seatTypeList.replaceChildren();if(!selected.size){seatTypeList.append(node('p','text-body-sm text-light-on-surface-variant','Chọn ghế để chỉnh loại vé cho từng ghế.'));return;}selected.forEach((code,id)=>{const seat=(window as any).__posSeats?.find((x:any)=>x.id===id);const row=node('div','flex items-center justify-between gap-2 rounded border border-light-outline-variant px-3 py-1.5');const price=prices.find((x:any)=>x.seatId===id&&x.type===code);row.append(node('span','font-mono text-body-sm',(seat?.label||('#'+id))+' · '+money(Number(price?.price||seat?.price||0))));const sel=node('select','rounded border border-light-outline-variant px-2 py-1 text-body-sm') as HTMLSelectElement;ticketTypes.forEach((t:any)=>sel.append(new Option(t.name,t.code)));sel.value=code;sel.addEventListener('change',()=>{selected.set(id,sel.value);invalidateOrder();renderSeatTypes();update();});row.append(sel);seatTypeList.append(row);});};
    const update=()=>{let est=0;selected.forEach((type,id)=>{const seat=(window as any).__posSeats?.find((x:any)=>x.id===id);const price=prices.find((x:any)=>x.seatId===id&&x.type===type);est+=Number(price?.price||seat?.price||0);});quantities.forEach((q,id)=>{const prod=products.find(x=>x.id===id);est+=q*Number(prod?.price||0);});const payable=pendingOrder?Number(pendingOrder.tong_tien):est;const discount=pendingOrder?Number(pendingOrder.tien_giam||0):0;total.textContent=pendingOrder?('Phải thu: '+money(payable)+(discount>0?' (đã giảm '+money(discount)+')':'')):('Tổng tạm tính: '+money(est)+(promo.input.value.trim()?' (bấm "Tạo đơn & tính tổng" để áp mã KM)':''));cash.input.dataset.total=String(payable);
      const changeAmount=paymentMethod.value==='TIEN_MAT'?Math.max(0,Number(cash.input.value||0)-payable):0;
      change.textContent='Tiền thối: '+money(changeAmount);};
    cash.input.addEventListener('input',update);paymentMethod.addEventListener('change',update);promo.input.addEventListener('input',()=>{invalidateOrder();update();});
    show.addEventListener('change',async()=>{seatsBox.replaceChildren();typeBox.replaceChildren();seatTypeList.replaceChildren();selected.clear();invalidateOrder();const id=show.value;if(!id)return;try{const result=await api<any>('/staff/pos/seats?screening='+encodeURIComponent(id));(window as any).__posSeats=result.seats;prices=result.prices;ticketTypes=result.types;result.seats.forEach((s:any)=>{const b=btn(s.label);b.className='rounded border px-2 py-2 text-label-sm';b.disabled=!['TRONG'].includes(s.status);b.addEventListener('click',()=>{if(selected.has(s.id)){selected.delete(s.id);b.classList.remove('bg-light-primary','text-light-on-primary');}else{selected.set(s.id,'ADULT');b.classList.add('bg-light-primary','text-light-on-primary');}invalidateOrder();renderSeatTypes();update();});seatsBox.append(b);});ticketTypes.forEach((t:any)=>{const b=btn('Tất cả: '+t.name);b.addEventListener('click',()=>{selected.forEach((_,id)=>selected.set(id,t.code));typeBox.querySelectorAll('button').forEach(x=>x.classList.remove('ring-2','ring-light-primary'));b.classList.add('ring-2','ring-light-primary');invalidateOrder();renderSeatTypes();update();});typeBox.append(b);});renderSeatTypes();update();}catch(e){msg(notice,(e as Error).message);}});
    const loadProducts=async()=>{products=await api<any[]>('/staff/pos/products');productBox.replaceChildren();products.forEach(prod=>{const row=node('div','flex items-center justify-between gap-2 border rounded p-2');row.append(node('span','text-body-sm',prod.name+' · '+money(prod.price)));const q=field('SL','number','0');q.input.min='0';q.input.max='30';q.input.className='w-20 rounded border px-2 py-1';q.input.addEventListener('change',()=>{const n=Math.max(0,Math.min(30,Number(q.input.value)||0));if(n)quantities.set(prod.id,n);else quantities.delete(prod.id);invalidateOrder();update();});row.append(q.wrap);productBox.append(row);});};
    await loadProducts();
    renderSeatTypes();
    reset.addEventListener('click',()=>{selected.clear();quantities.clear();pendingOrder=null;orderInfo.textContent='Chưa tạo đơn giữ ghế.';promo.input.value='';cash.input.value='0';paymentMethod.value='TIEN_MAT';seatsBox.querySelectorAll('button').forEach(b=>b.classList.remove('bg-light-primary','text-light-on-primary'));productBox.querySelectorAll('input').forEach(i=>(i as HTMLInputElement).value='0');renderSeatTypes();update();});
    const ensureOrder=async()=>{if(!show.value||!selected.size)throw new Error('Chọn suất chiếu và ít nhất một ghế.');const order=await api<any>('/staff/pos/orders',{screening:Number(show.value),seats:[...selected.keys()],ticketTypes:[...selected.values()],products:[...quantities].map(([id,quantity])=>({id,quantity})),promotion:promo.input.value.trim()||null});pendingOrder=order.order;orderInfo.textContent='Đơn giữ ghế: '+(pendingOrder.so_don||pendingOrder.ma_don)+' · Phải thu: '+money(Number(pendingOrder.tong_tien));update();return pendingOrder;};
    calcOrder.addEventListener('click',async()=>{calcOrder.disabled=true;try{await ensureOrder();notice.textContent='Đã tính tổng & giữ ghế. Vui lòng kiểm tra số tiền thực thu trước khi xác nhận thanh toán.';}catch(e){msg(notice,(e as Error).message);}finally{calcOrder.disabled=false;}});
    pay.addEventListener('click',async()=>{pay.disabled=true;try{if(promo.input.value.trim()&&!pendingOrder)throw new Error('Có mã khuyến mãi — hãy bấm "Tạo đơn & tính tổng" để xem số tiền sau giảm trước khi thu tiền.');const ord=pendingOrder||await ensureOrder();const result=await api<any>('/staff/pos/pay',{order:ord.ma_don,method:paymentMethod.value,cashGiven:Number(cash.input.value)});const receipt=panel('Thanh toán thành công');receipt.append(node('p','text-body-md','Mã đơn: '+(result.payment?.so_don||result.orderId)),node('p','text-body-md','Thực thu: '+money(Number(result.amount||0))),node('p','text-body-md','Tiền thối: '+money(result.change)),node('p','text-body-md','Mã vé: '+result.tickets.map((t:any)=>t.ticketCode).join(', ')));content.append(receipt);pendingOrder=null;orderInfo.textContent='Đơn đã hoàn tất thanh toán.';notice.textContent='Đã phát hành vé thành công.';}catch(e){msg(notice,(e as Error).message);}finally{pay.disabled=false;}});
    p.append(node('label','text-label-sm','Suất chiếu'),show,node('h4','font-headline text-title-sm','Chọn ghế'),seatsBox,node('h4','font-headline text-title-sm','Chọn nhanh loại vé'),typeBox,node('h4','font-headline text-title-sm','Loại vé theo từng ghế'),seatTypeList,node('h4','font-headline text-title-sm','Bắp nước / Combo'),productBox,promo.wrap,calcOrder,orderInfo,total,cash.wrap,paymentMethod,change,reset,pay);content.append(p);
  }
  async function renderCombos(){
    resetContent();const p=panel('Hàng đợi đơn bắp nước Express');
    const search=field('Tìm mã đặt chỗ / số vé','search');const filter=node('select','rounded border border-light-outline-variant px-3 py-2') as HTMLSelectElement;
    [['pending','Chờ giao'],['claimed','Đã giao'],['all','Tất cả']].forEach(([v,l])=>filter.append(new Option(l,v)));
    const list=node('div','flex flex-col gap-gutter-sm');
    const load=async()=>{list.replaceChildren();try{const rows=await api<any[]>('/staff/combos?status='+filter.value+'&q='+encodeURIComponent(search.input.value.trim()));if(!rows.length)list.append(node('p','text-body-sm text-light-on-surface-variant','Không có đơn phù hợp.'));rows.forEach(row=>{const card=node('article','rounded border border-light-outline-variant p-gutter-md flex flex-col gap-2');card.append(node('p','font-mono text-title-md text-light-primary',row.bookingCode||row.orderCode),node('p','text-body-sm',row.movie+' · '+date(row.starts)+' · '+row.room),node('p','text-body-sm','Ghế: '+(row.seats||'—')));(row.items||[]).forEach((it:any)=>{const line=node('div','flex items-center justify-between gap-2');line.append(node('span','text-body-sm',it.quantity+' × '+it.name));if(it.claimedAt)line.append(node('span','text-label-sm text-success','Đã giao'));else{const claim=btn('Xác nhận đã giao');claim.addEventListener('click',async()=>{claim.disabled=true;try{await api('/staff/combos/claim',{orderId:row.orderId,productId:it.productId});await load();}catch(e){msg(notice,(e as Error).message);claim.disabled=false;}});line.append(claim);}card.append(line);});list.append(card);});}catch(e){msg(notice,(e as Error).message);}};
    const searchBtn=btn('Tìm kiếm');searchBtn.addEventListener('click',()=>void load());filter.addEventListener('change',()=>void load());search.input.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();void load();}});
    p.append(search.wrap,filter,searchBtn,list);content.append(p);await load();
  }
  void start();
})();