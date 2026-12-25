(() => {
  if (!document.getElementById('staff-login')) return;
  const { RequestError, api, date, issueText } = StaffCheckIn;
  const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
  const login = el<HTMLFormElement>('staff-login');
  const workspace = el('staff-workspace');
  const account = el('staff-account');
  const notice = el('staff-notice');
  const input = el<HTMLInputElement>('scan-input');
  const scan = el<HTMLButtonElement>('scan-btn');
  const confirm = el<HTMLButtonElement>('confirm-checkin-btn');
  const details = el('verify-details');
  const status = el('verify-status');
  const camera = el<HTMLButtonElement>('scan-camera');
  const video = el<HTMLVideoElement>('scan-video');
  const file = el<HTMLInputElement>('scan-file');
  const verifyPanel = el('verify-ticket-panel');
  const verifyButton = el<HTMLButtonElement>('verify-ticket-btn');
  const verifyDocType = el<HTMLSelectElement>('verify-doc-type');

  let candidate: StaffCheckIn.Ticket | null = null;
  let generation = 0;
  let confirming = false;
  let stats = { total: 0, ok: 0, reject: 0 };

  function syncStats() {
    const t = document.getElementById('checkin-stat-total');
    const o = document.getElementById('checkin-stat-ok');
    const r = document.getElementById('checkin-stat-reject');
    if (t) t.textContent = String(stats.total);
    if (o) o.textContent = String(stats.ok);
    if (r) r.textContent = String(stats.reject);
  }

  function report(text: string, tone: 'success' | 'error' | 'neutral' = 'neutral') {
    status.textContent = text;
    status.className = 'font-label text-label-lg ' + ({
      success: 'text-success',
      error: 'text-light-error',
      neutral: 'text-light-on-surface'
    })[tone];
    el('verify-icon').textContent = { success: 'check_circle', error: 'error', neutral: 'qr_code_2' }[tone];
  }

  function invalidate() {
    generation++;
    candidate = null;
    scan.disabled = false;
    confirm.disabled = true;
    details.hidden = true;
    verifyPanel.hidden = true;
    el('verify-code').textContent = '';
  }

  function showTicket(ticket: StaffCheckIn.Ticket) {
    details.hidden = false;
    (window as any).XiTrumUI?.enter?.(details);
    verifyPanel.hidden = ticket.issue !== 'CAN_XAC_THUC';
    el('verify-code').textContent = ticket.code;
    el('verify-movie').textContent = ticket.film;
    el('verify-showtime').textContent = date.format(new Date(ticket.starts)) + ' · ' + ticket.cinema + ' · ' + ticket.room;
    el('verify-seats').textContent = ticket.seat;
    el('verify-combo').textContent = ticket.combos
      .map(combo => combo.quantity + ' × ' + combo.name + (combo.claimed ? ' (đã giao)' : ''))
      .join(', ') || 'Không có';
    candidate = ticket.issue ? null : ticket;
    confirm.disabled = !candidate;
    report(issueText(ticket, ticket.issue), ticket.issue ? 'error' : 'success');
  }

  const scanner = StaffCheckIn.createQrScanner({
    camera,
    video,
    onDecoded: code => { void lookup(code); },
    onReport: report,
    onError: requestFailed,
    onBeforeStart: invalidate
  });

  function signedOut(message = '') {
    scanner.stopCamera();
    invalidate();
    workspace.hidden = true;
    account.hidden = true;
    login.hidden = false;
    input.value = '';
    login.reset();
    el('staff-history').replaceChildren();
    el('staff-history-empty').hidden = false;
    notice.textContent = message;
  }

  function requestFailed(error: unknown) {
    const message = (error as Error).message;
    if (error instanceof RequestError && error.status === 401) signedOut(message);
    else report(message, 'error');
  }

  async function lookup(code: string) {
    if (confirming) return;
    invalidate();
    const current = generation;
    if (!code) {
      report('Nhập mã vé hoặc quét QR để tra vé.');
      return;
    }
    input.value = code;
    report('Đang tra vé…');
    const ui = (window as any).XiTrumUI;
    try {
      const runLookup = () => api<{ ticket: StaffCheckIn.Ticket }>('/staff/lookup', { code });
      const { ticket } = ui?.withButtonFeedback
        ? await ui.withButtonFeedback(scan, runLookup, { minDelay: 240, loadingText: 'Đang tra...' })
        : await runLookup();
      if (current === generation) {
        stats.total += 1;
        if (ticket.issue) stats.reject += 1;
        syncStats();
        showTicket(ticket);
      }
    } catch (error) {
      if (current === generation) {
        stats.total += 1;
        stats.reject += 1;
        syncStats();
        requestFailed(error);
      }
    }
  }

  camera.addEventListener('click', () => { void scanner.toggleCamera(); });

  verifyButton.addEventListener('click', async () => {
    if (!el('verify-code').textContent) return;
    const code = input.value.trim();
    if (!code || confirming) return;
    verifyButton.disabled = true;
    try {
      const result = await api<{ticket: StaffCheckIn.Ticket}>('/staff/verify-ticket', {
        code,
        docType: verifyDocType.value
      });
      showTicket(result.ticket);
      report('Đã xác thực giấy tờ. Có thể xác nhận vé vào rạp.', 'success');
    } catch (error) {
      requestFailed(error);
    } finally {
      verifyButton.disabled = false;
    }
  });

  file.addEventListener('change', async () => {
    const image = file.files?.item(0);
    file.value = '';
    if (!image || confirming) return;
    scanner.stopCamera();
    invalidate();
    const current = generation;
    try {
      if (image.size > 10 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(image.type)) {
        throw new Error('Chọn ảnh PNG, JPEG hoặc WebP tối đa 10 MB.');
      }
      const bitmap = await createImageBitmap(image);
      try {
        if (current !== generation) return;
        const code = scanner.readQr(bitmap, bitmap.width, bitmap.height);
        if (code) await lookup(code);
        else report('Không đọc được QR. Hãy chọn ảnh rõ hơn hoặc nhập mã vé.', 'error');
      } finally {
        bitmap.close();
      }
    } catch (error) {
      if (current === generation) requestFailed(error);
    }
  });

  el<HTMLFormElement>('scan-form').addEventListener('submit', event => {
    event.preventDefault();
    scanner.stopCamera();
    void lookup(input.value.trim());
  });
  input.addEventListener('input', () => {
    invalidate();
    report('Bấm Kiểm tra để tra mã vừa nhập.');
  });
  // UX-10: Esc clears ticket input quickly for high-speed check-in counter
  input.addEventListener('keydown', event => {
    if (event.key === 'Escape' && input.value) {
      event.preventDefault();
      input.value = '';
      invalidate();
      report('Nhập mã hoặc quét QR để tra vé.');
    }
  });

  confirm.addEventListener('click', async () => {
    if (!candidate || confirming) return;
    const code = input.value.trim();
    scanner.stopCamera();
    confirming = true;
    input.disabled = scan.disabled = camera.disabled = file.disabled = true;
    report('Đang ghi nhận lượt soát…');
    const ui = (window as any).XiTrumUI;
    try {
      const runCheckIn = () => api<{ ticket?: StaffCheckIn.Ticket; outcome: StaffCheckIn.Outcome }>('/staff/check-in', { code });
      const { ticket, outcome } = ui?.withButtonFeedback
        ? await ui.withButtonFeedback(confirm, runCheckIn, { minDelay: 280, loadingText: 'Đang xác nhận...' })
        : await runCheckIn();
      if (ticket) showTicket(ticket);
      else invalidate();
      if (!outcome.hop_le || !ticket) {
        stats.reject += 1;
        syncStats();
        report(outcome.thong_bao || (ticket ? issueText(ticket, outcome.ma_loi || ticket.issue) : 'Không thể soát vé này.'), 'error');
        ui?.shake?.(details);
        return;
      }
      stats.ok += 1;
      syncStats();
      report(outcome.thong_bao || 'Đã xác nhận vào rạp · Vé đã sử dụng', 'success');
      ui?.toast?.('Đã xác nhận vé ' + ticket.code + ' vào rạp.', 'success');
      const item = document.createElement('li');
      item.className = 'rounded border border-light-outline-variant bg-light-surface-container-low px-3 py-2.5 text-body-sm text-light-on-surface flex flex-wrap items-center justify-between gap-2';
      const left = document.createElement('span');
      left.className = 'font-medium';
      left.textContent = ticket.code + ' · ' + ticket.film + ' · Ghế ' + ticket.seat;
      const right = document.createElement('span');
      right.className = 'font-mono text-label-sm text-success tabular-nums';
      right.textContent = ticket.checkedAt ? date.format(new Date(ticket.checkedAt)) : 'Đã soát';
      item.append(left, right);
      el('staff-history').prepend(item);
      ui?.enter?.(item);
      el('staff-history-empty').hidden = true;
    } catch (error) {
      requestFailed(error);
    } finally {
      confirming = false;
      input.disabled = scan.disabled = camera.disabled = file.disabled = false;
      confirm.disabled = !candidate;
      input.focus();
      input.select();
    }
  });

  async function start() {
    try {
      const session = await api<any>('/session?optional=1');
      if (!session || session.authenticated === false) {
        signedOut('');
        return;
      }
      if (!['NHAN_VIEN_BAN_VE', 'QUAN_LY_CA'].includes(session.role)) {
        signedOut('Dùng tài khoản nhân viên bán vé để soát vé.');
        return;
      }
      notice.textContent = '';
      login.hidden = true;
      account.hidden = workspace.hidden = false;
      el('staff-name').textContent = session.name;
      const initials = session.name.split(/\s+/).slice(-2).map((x: string) => x[0]).join('').toUpperCase();
      const sbName = document.getElementById('staff-sidebar-name');
      const sbRole = document.getElementById('staff-sidebar-role');
      const sbInit = document.getElementById('staff-sidebar-initials');
      if (sbName) sbName.textContent = session.name;
      if (sbInit) sbInit.textContent = initials || 'NV';
      if (sbRole) sbRole.textContent = session.role === 'QUAN_LY_CA' ? 'Trưởng ca · Soát vé QR' : 'NV Bán vé · Soát vé QR';
      try {
        const cur = await api<{ staff?: { cinemaName?: string }; shift?: { counter?: string } | null }>('/staff/shift/current');
        const sub = document.getElementById('staff-header-sub');
        if (sub && cur?.staff?.cinemaName) {
          sub.textContent = cur.staff.cinemaName + (cur.shift?.counter ? ' · ' + cur.shift.counter : ' · Cổng soát vé QR');
        }
      } catch {
        /* giữ nhãn mặc định nếu không lấy được rạp */
      }
      syncStats();
      report('Nhập mã hoặc quét QR để tra vé.');
      input.focus();
    } catch (error) {
      signedOut(error instanceof RequestError && error.status === 401 ? '' : (error as Error).message);
    }
  }

  login.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = login.querySelector('button')!;
    const data = new FormData(login);
    const ui = (window as any).XiTrumUI;
    try {
      const runLogin = async () => {
        await api('/login', { email: data.get('email'), password: data.get('password') });
        login.reset();
        await start();
      };
      if (ui?.withButtonFeedback) await ui.withButtonFeedback(submit, runLogin, { minDelay: 300, loadingText: 'Đang đăng nhập...' });
      else await runLogin();
      ui?.toast?.('Đăng nhập cổng soát vé thành công!', 'success');
    } catch (error) {
      notice.textContent = (error as Error).message;
      ui?.shake?.(notice);
    }
  });

  el('staff-logout').addEventListener('click', async () => {
    if (confirming) return;
    try {
      await api('/logout', {});
      signedOut();
    } catch (error) {
      requestFailed(error);
    }
  });

  window.addEventListener('pagehide', scanner.stopCamera);
  void start();
})();
