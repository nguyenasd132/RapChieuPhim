(() => {
  type Issue='VE_DA_SU_DUNG'|'VE_DA_HUY'|'SUAT_DA_HUY'|'NGOAI_GIO_SOAT'|'CAN_XAC_THUC';
  type Ticket={code:string;film:string;cinema:string;room:string;starts:string;seat:string;checkedAt:string|null;
    issue:Issue|null;minutes:number;combos:{name:string;quantity:number;claimed:boolean}[]};
  type Session={role:string;name:string};
  type Outcome={hop_le:boolean;ma_loi?:Issue;thong_bao?:string};
  type Decode=(pixels:Uint8ClampedArray,width:number,height:number)=>{data:string}|null;
  const decoder=(window as Window & {jsQR?:Decode}).jsQR;
  const el=<T extends HTMLElement = HTMLElement>(id:string)=>document.getElementById(id) as T;
  const login=el<HTMLFormElement>('staff-login');
  const workspace=el('staff-workspace');
  const account=el('staff-account');
  const notice=el('staff-notice');
  const input=el<HTMLInputElement>('scan-input');
  const scan=el<HTMLButtonElement>('scan-btn');
  const confirm=el<HTMLButtonElement>('confirm-checkin-btn');
  const details=el('verify-details');
  const status=el('verify-status');
  const camera=el<HTMLButtonElement>('scan-camera');
  const video=el<HTMLVideoElement>('scan-video');
  const file=el<HTMLInputElement>('scan-file');
  const canvas=document.createElement('canvas');
  const context=canvas.getContext('2d',{willReadFrequently:true});
  const date=new Intl.DateTimeFormat('vi-VN',{
    timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'
  });
  let candidate:Ticket|null=null;
  let generation=0;
  let stream:MediaStream|null=null;
  let cameraRequest=0;
  let nextFrame:number|undefined;
  let confirming=false;

  class RequestError extends Error {
    constructor(readonly status:number,message:string) { super(message); }
  }

  async function api<T>(path:string,data?:object):Promise<T> {
    const res=await fetch('/api/tv2'+path,data===undefined?{}:{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)
    });
    if (!res.headers.get('content-type')?.includes('application/json'))
      throw new Error('Mở trang Soát vé qua máy chủ XiTrum.');
    const payload=await res.json();
    if (!res.ok) throw new RequestError(res.status,payload.message);
    return payload as T;
  }

  function report(text:string,tone:'success'|'error'|'neutral'='neutral') {
    status.textContent=text;
    status.className='font-label text-label-lg '+({success:'text-success',error:'text-light-error',neutral:'text-light-on-surface'})[tone];
    el('verify-icon').textContent={success:'check_circle',error:'error',neutral:'qr_code_2'}[tone];
  }

  function invalidate() {
    generation++;
    candidate=null;
    scan.disabled=false;
    confirm.disabled=true;
    details.hidden=true;
    el('verify-code').textContent='';
  }

  function issueText(ticket:Ticket,issue:Issue|null):string {
    switch(issue) {
      case 'VE_DA_SU_DUNG': return ticket.checkedAt?'Vé đã sử dụng lúc '+date.format(new Date(ticket.checkedAt)):'Vé đã được sử dụng.';
      case 'VE_DA_HUY': return 'Vé đã hủy hoặc hoàn tiền.';
      case 'SUAT_DA_HUY': return 'Suất chiếu đã hủy.';
      case 'NGOAI_GIO_SOAT': return 'Chỉ soát từ '+ticket.minutes+' phút trước giờ chiếu đến hết suất.';
      case 'CAN_XAC_THUC': return 'Vé cần xác thực giấy tờ trước khi vào rạp.';
      default: return 'Vé hợp lệ · Chờ xác nhận vào rạp';
    }
  }

  function showTicket(ticket:Ticket) {
    details.hidden=false;
    el('verify-code').textContent=ticket.code;
    el('verify-movie').textContent=ticket.film;
    el('verify-showtime').textContent=date.format(new Date(ticket.starts))+' · '+ticket.cinema+' · '+ticket.room;
    el('verify-seats').textContent=ticket.seat;
    el('verify-combo').textContent=ticket.combos.map(combo=>combo.quantity+' × '+combo.name+(combo.claimed?' (đã giao)':'')).join(', ')||'Không có';
    candidate=ticket.issue?null:ticket;
    confirm.disabled=!candidate;
    report(issueText(ticket,ticket.issue),ticket.issue?'error':'success');
  }

  function stopCamera() {
    cameraRequest++;
    window.clearTimeout(nextFrame);
    stream?.getTracks().forEach(track=>track.stop());
    stream=null;
    video.srcObject=null;
    video.hidden=true;
    camera.disabled=false;
    camera.textContent='Mở camera';
  }

  function signedOut(message='') {
    stopCamera();
    invalidate();
    workspace.hidden=true;
    account.hidden=true;
    login.hidden=false;
    input.value='';
    login.reset();
    el('staff-history').replaceChildren();
    el('staff-history-empty').hidden=false;
    notice.textContent=message;
  }

  function requestFailed(error:unknown) {
    const message=(error as Error).message;
    if (error instanceof RequestError && (error.status===401 || error.status===403)) signedOut(message);
    else report(message,'error');
  }

  async function lookup(code:string) {
    if (confirming) return;
    invalidate();
    const current=generation;
    if (!code) { report('Nhập mã vé hoặc quét QR để tra vé.');return; }
    input.value=code;
    scan.disabled=true;
    report('Đang tra vé…');
    try {
      const {ticket}=await api<{ticket:Ticket}>('/staff/lookup',{code});
      if (current===generation) showTicket(ticket);
    } catch(error) { if (current===generation) requestFailed(error); }
    finally { if (current===generation) scan.disabled=false; }
  }

  function readQr(source:CanvasImageSource,width:number,height:number) {
    if (!decoder || !context) throw new Error('Trình đọc QR chưa sẵn sàng. Bạn có thể nhập mã vé.');
    const scale=Math.min(1,1280/Math.max(width,height));
    canvas.width=Math.max(1,Math.round(width*scale));
    canvas.height=Math.max(1,Math.round(height*scale));
    context.drawImage(source,0,0,canvas.width,canvas.height);
    const pixels=context.getImageData(0,0,canvas.width,canvas.height);
    return decoder(pixels.data,canvas.width,canvas.height)?.data.trim();
  }

  function scanFrame() {
    if (!stream) return;
    try {
      const code=video.readyState>=HTMLMediaElement.HAVE_CURRENT_DATA && readQr(video,video.videoWidth,video.videoHeight);
      if (code) {
        stopCamera();
        void lookup(code);
        return;
      }
      nextFrame=window.setTimeout(scanFrame,150);
    } catch(error) { stopCamera();requestFailed(error); }
  }

  camera.addEventListener('click',async()=>{
    if (stream) { stopCamera();return; }
    if (!navigator.mediaDevices?.getUserMedia || !decoder || !context) {
      report('Camera chưa sẵn sàng. Dùng ảnh QR hoặc nhập mã vé.','error');
      return;
    }
    invalidate();
    const request=++cameraRequest;
    camera.disabled=true;
    try {
      const media=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
      if (request!==cameraRequest) { media.getTracks().forEach(track=>track.stop());return; }
      stream=media;
      video.srcObject=media;
      video.hidden=false;
      camera.disabled=false;
      camera.textContent='Tắt camera';
      report('Đưa mã QR vào khung hình.');
      scanFrame();
    } catch {
      if (request!==cameraRequest) return;
      stopCamera();
      report('Không mở được camera. Kiểm tra quyền camera hoặc dùng ảnh QR.','error');
    }
  });

  file.addEventListener('change',async()=>{
    const image=file.files?.item(0);
    file.value='';
    if (!image || confirming) return;
    stopCamera();
    invalidate();
    const current=generation;
    try {
      if (image.size>10*1024*1024 || !['image/png','image/jpeg','image/webp'].includes(image.type))
        throw new Error('Chọn ảnh PNG, JPEG hoặc WebP tối đa 10 MB.');
      const bitmap=await createImageBitmap(image);
      try {
        if (current!==generation) return;
        const code=readQr(bitmap,bitmap.width,bitmap.height);
        if (code) await lookup(code);
        else report('Không đọc được QR. Hãy chọn ảnh rõ hơn hoặc nhập mã vé.','error');
      } finally { bitmap.close(); }
    } catch(error) { if (current===generation) requestFailed(error); }
  });

  el<HTMLFormElement>('scan-form').addEventListener('submit',event=>{
    event.preventDefault();
    stopCamera();
    void lookup(input.value.trim());
  });
  input.addEventListener('input',()=>{ invalidate();report('Bấm Kiểm tra để tra mã vừa nhập.'); });

  confirm.addEventListener('click',async()=>{
    if (!candidate || confirming) return;
    const code=input.value.trim();
    stopCamera();
    confirming=true;
    input.disabled=scan.disabled=confirm.disabled=camera.disabled=file.disabled=true;
    report('Đang ghi nhận lượt soát…');
    try {
      const {ticket,outcome}=await api<{ticket?:Ticket;outcome:Outcome}>('/staff/check-in',{code});
      if (ticket) showTicket(ticket);
      else invalidate();
      if (!outcome.hop_le || !ticket) {
        report(outcome.thong_bao||(ticket?issueText(ticket,outcome.ma_loi||ticket.issue):'Không thể soát vé này.'),'error');
        return;
      }
      report('Đã xác nhận vào rạp · Vé đã sử dụng','success');
      const item=document.createElement('li');
      item.textContent=ticket.code+' · '+ticket.film+' · Ghế '+ticket.seat+' · '+(ticket.checkedAt?date.format(new Date(ticket.checkedAt)):'Đã soát');
      el('staff-history').prepend(item);
      el('staff-history-empty').hidden=true;
    } catch(error) { requestFailed(error); }
    finally {
      confirming=false;
      input.disabled=scan.disabled=camera.disabled=file.disabled=false;
      confirm.disabled=!candidate;
    }
  });

  async function start() {
    try {
      const session=await api<Session>('/session');
      if (session.role!=='NHAN_VIEN_BAN_VE') {
        signedOut('Dùng tài khoản nhân viên bán vé để soát vé.');
        return;
      }
      notice.textContent='';
      login.hidden=true;
      account.hidden=workspace.hidden=false;
      el('staff-name').textContent=session.name;
      report('Nhập mã hoặc quét QR để tra vé.');
    } catch(error) {
      signedOut(error instanceof RequestError && error.status===401?'':(error as Error).message);
    }
  }

  login.addEventListener('submit',async event=>{
    event.preventDefault();
    const submit=login.querySelector('button')!;
    const data=new FormData(login);
    submit.disabled=true;
    try {
      await api('/login',{email:data.get('email'),password:data.get('password')});
      login.reset();
      await start();
    } catch(error) { notice.textContent=(error as Error).message; }
    finally { submit.disabled=false; }
  });
  el('staff-logout').addEventListener('click',async()=>{
    if (confirming) return;
    try { await api('/logout',{});signedOut(); }
    catch(error) { requestFailed(error); }
  });
  window.addEventListener('pagehide',stopCamera);
  void start();
})();
