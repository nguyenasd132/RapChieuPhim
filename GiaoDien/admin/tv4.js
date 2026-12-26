(() => {
  let root = document.getElementById('app');
  if (!root) {
    root = document.createElement('main');
    root.id = 'app';
  }
  root.className = 'flex-1 min-w-0 w-full';
  const path = location.pathname.split('/').pop();
  if (path === 'dashboard.html') root.classList.add('admin-dashboard-content');

  const pageTitle = ({
    'dashboard.html': 'Bảng điều khiển vận hành rạp',
    'phim.html': 'Quản lý phim & định dạng',
    'phong-chieu.html': 'Quản lý phòng chiếu & ghế',
    'lich-chieu.html': 'Quản lý lịch chiếu',
    'khuyen-mai.html': 'Quản lý khuyến mãi',
    'doanh-thu.html': 'Báo cáo doanh thu',
    'nhan-vien.html': 'Nhân viên & phân quyền',
    'khieu-nai.html': 'Khiếu nại & Hoàn vé',
    'tv4.html': new URLSearchParams(location.search).get('tab') === 'staff' ? 'Nhân viên & phân quyền' : 'Bàn quản lý rạp'
  })[path] || 'Quản lý rạp';

  const menu = [
    ['dashboard.html', 'Tổng quan', 'dashboard'],
    ['lich-chieu.html', 'Lịch chiếu & Suất', 'calendar_month'],
    ['phim.html', 'Phim & Định dạng', 'movie'],
    ['phong-chieu.html', 'Phòng chiếu & Ghế', 'weekend'],
    ['doanh-thu.html', 'Doanh thu & Vé', 'payments'],
    ['khuyen-mai.html', 'Mã khuyến mãi', 'confirmation_number'],
    ['khieu-nai.html', 'Khiếu nại & Hoàn vé', 'support_agent'],
    ['nhan-vien.html', 'Nhân viên', 'badge']
  ];
  const isTv4Home = path === 'tv4.html' && new URLSearchParams(location.search).get('tab') !== 'staff';

  const shell = document.createElement('div');
  shell.className = 'admin-shell flex bg-light-surface text-light-on-surface font-body antialiased';
  shell.innerHTML = `<aside class="admin-sidebar hidden lg:flex fixed inset-y-0 left-0 z-40 shrink-0 bg-dark-surface-container-lowest text-dark-on-surface border-r border-dark-outline-variant flex-col">
    <div class="flex flex-col gap-gutter-lg p-gutter-lg">
      <div class="flex items-center gap-gutter-sm pb-gutter-md border-b border-dark-outline-variant">
        <span class="inline-flex items-center justify-center w-10 h-10 rounded-md bg-gradient-to-br from-light-primary to-light-secondary text-light-on-primary shrink-0">
          <span class="material-symbols-outlined" aria-hidden="true">admin_panel_settings</span>
        </span>
        <div class="min-w-0">
          <b class="font-headline text-title-lg text-light-on-primary block truncate">XiTrum Admin</b>
          <div class="font-label text-label-sm text-accent truncate">Cổng quản trị rạp</div>
        </div>
      </div>
      <nav aria-label="Điều hướng quản trị" class="flex flex-col gap-1">${menu.map(([href, label, icon]) => `<a href="${href}" title="${label}" aria-label="${label}" class="flex items-center justify-start gap-gutter-sm min-h-[42px] px-3 py-2 rounded ${(path === href || (href === 'dashboard.html' && isTv4Home) || (href === 'nhan-vien.html' && path === 'tv4.html' && new URLSearchParams(location.search).get('tab') === 'staff')) ? 'bg-light-primary text-light-on-primary' : 'text-dark-on-surface-variant hover:bg-dark-surface-container-high hover:text-light-on-primary'}"><span class="material-symbols-outlined text-title-md shrink-0" aria-hidden="true">${icon}</span><span class="font-label text-label-lg truncate">${label}</span></a>`).join('')}</nav>
    </div>
    <div class="mt-auto p-gutter-lg border-t border-dark-outline-variant flex flex-col gap-2">
      <a href="../web/trang-chu.html" class="inline-flex items-center gap-2 text-label-sm font-label text-dark-primary hover:underline"><span class="material-symbols-outlined text-body-lg" aria-hidden="true">home</span><span>Trang chủ khách hàng</span></a>
      <span class="font-label text-label-sm text-dark-on-surface-variant">XiTrum · Quản trị vận hành</span>
    </div>
  </aside>
  <div class="admin-workspace flex-1 flex flex-col min-w-0">
    <header class="sticky top-0 z-30 bg-light-surface-container-lowest border-b border-light-outline-variant px-gutter-md md:px-gutter-lg min-h-16 py-2 flex items-center justify-between gap-2 sm:gap-3">
      <div class="min-w-0 flex-1">
        <h1 id="page-title" class="font-headline text-sm sm:text-title-lg leading-tight text-light-on-surface">${pageTitle}</h1>
        <nav class="hidden sm:block font-label text-label-sm text-light-on-surface-variant truncate" aria-label="Đường dẫn"><a href="dashboard.html" class="hover:underline">XiTrum</a> / <span>${pageTitle}</span></nav>
      </div>
      <div id="topbar-actions" class="admin-topbar-actions"></div>
    </header>
  </div>`;
  const main = shell.querySelector('.admin-workspace');
  main.appendChild(root);
  document.body.replaceChildren(shell);
  window.XiTrumUI?.mountShell?.();

  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const runFeedback = (button, fn, opts) => {
    const helper = window.XiTrumUI?.withButtonFeedback;
    if (typeof helper === 'function' && button) return helper(button, fn, opts);
    return fn();
  };

  function setNotice(text, tone = 'info') {
    const el = root.querySelector('#notice');
    if (!el) return;
    el.className = 'admin-notice' + (tone === 'error' ? ' is-error' : tone === 'success' ? ' is-success' : '');
    if (!text) {
      el.textContent = '';
      return;
    }
    el.innerHTML = `<span>${esc(text)}</span><button type="button" aria-label="Đóng thông báo" class="admin-btn-xs" style="min-height:26px;padding:0 8px">✕</button>`;
    el.querySelector('button').onclick = () => { el.textContent = ''; el.className = 'admin-notice'; };
    if (tone === 'error') {
      window.XiTrumUI?.shake?.(el);
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else {
      window.XiTrumUI?.enter?.(el);
    }
  }

  const openConfirmModal = (title, message, opts = {}) => new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.className = 'admin-modal-backdrop';
    wrap.innerHTML = `<div class="admin-modal" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="admin-modal__head"><h3>${esc(title)}</h3><button type="button" class="admin-modal__close" data-cancel aria-label="Đóng"><span class="material-symbols-outlined" aria-hidden="true">close</span></button></div><div class="admin-modal__body"><p>${esc(message)}</p></div><div class="admin-modal__foot"><button type="button" class="admin-btn-ghost" data-cancel>Hủy</button><button type="button" class="${opts.danger ? 'admin-btn-danger' : 'admin-btn-primary'}" data-ok>${esc(opts.confirmLabel || 'Xác nhận')}</button></div></div>`;
    let closed = false;
    const finish = val => {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey);
      wrap.classList.remove('is-open');
      wrap.classList.add('is-closing');
      window.setTimeout(() => { wrap.remove(); resolve(val); }, 165);
    };
    const onKey = ev => { if (ev.key === 'Escape') finish(false); };
    document.addEventListener('keydown', onKey);
    wrap.addEventListener('click', ev => { if (ev.target === wrap) finish(false); });
    wrap.querySelectorAll('[data-cancel]').forEach(b => b.addEventListener('click', () => finish(false)));
    wrap.querySelector('[data-ok]').addEventListener('click', () => finish(true));
    document.body.appendChild(wrap);
    window.requestAnimationFrame(() => wrap.classList.add('is-open'));
    wrap.querySelector('[data-ok]').focus();
  });

  const openEditModal = (title, fields) => new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.className = 'admin-modal-backdrop';
    const fieldsHtml = fields.map(f => f.options
      ? `<label>${esc(f.label)}<select name="${esc(f.name)}" ${f.required === false ? '' : 'required'}>${f.options.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(f.value ?? '') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`
      : `<label>${esc(f.label)}<input name="${esc(f.name)}" type="${esc(f.type || 'text')}" value="${esc(f.value ?? '')}" ${f.min != null ? `min="${esc(f.min)}"` : ''} ${f.max != null ? `max="${esc(f.max)}"` : ''} ${f.required === false ? '' : 'required'}></label>`
    ).join('');
    wrap.innerHTML = `<form class="admin-modal" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="admin-modal__head"><h3>${esc(title)}</h3><button type="button" class="admin-modal__close" data-cancel aria-label="Đóng"><span class="material-symbols-outlined" aria-hidden="true">close</span></button></div><div class="admin-modal__body">${fieldsHtml}</div><div class="admin-modal__foot"><button type="button" class="admin-btn-ghost" data-cancel>Hủy</button><button type="submit" class="admin-btn-primary">Lưu thay đổi</button></div></form>`;
    const form = wrap.querySelector('form');
    let closed = false;
    const finish = val => {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey);
      wrap.classList.remove('is-open');
      wrap.classList.add('is-closing');
      window.setTimeout(() => { wrap.remove(); resolve(val); }, 165);
    };
    const onKey = ev => { if (ev.key === 'Escape') finish(null); };
    document.addEventListener('keydown', onKey);
    wrap.addEventListener('click', ev => { if (ev.target === wrap) finish(null); });
    wrap.querySelectorAll('[data-cancel]').forEach(b => b.addEventListener('click', () => finish(null)));
    form.addEventListener('submit', ev => { ev.preventDefault(); finish(Object.fromEntries(new FormData(form).entries())); });
    document.body.appendChild(wrap);
    window.requestAnimationFrame(() => wrap.classList.add('is-open'));
    form.querySelector('input,select')?.focus();
  });

  const api = async (pathUrl, options = {}) => {
    const r = await fetch('/api/tv2' + pathUrl, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
    });
    const ct = r.headers.get('content-type') || '';
    if (!ct.includes('application/json')) {
      const error = Error('Trang quản trị cần chạy qua máy chủ XiTrum (npm --prefix GiaoDien start cùng DATABASE_URL).');
      error.status = 503;
      throw error;
    }
    const d = await r.json();
    if (!r.ok) {
      const error = Error(d.message || 'Không xử lý được yêu cầu.');
      error.status = r.status;
      throw error;
    }
    return d;
  };

  const box = (title, body, rightHtml = '') =>
    `<section class="admin-card"><div class="admin-card__head"><h2>${title}</h2>${rightHtml}</div>${body}</section>`;

  const labels = {
    id: 'Mã', name: 'Tên', slug: 'Slug', minutes: 'Thời lượng', rating: 'Phân loại',
    description: 'Mô tả', release_date: 'Khởi chiếu', status: 'Trạng thái', cinema: 'Rạp',
    cinema_name: 'Rạp chiếu', type: 'Loại', capacity: 'Sức chứa', active: 'Trạng thái',
    seats: 'Ghế hoạt động', total_seats: 'Tổng ghế', maintenance_seats: 'Bảo trì',
    room: 'Phòng', room_name: 'Tên phòng', row: 'Hàng', number: 'Số ghế',
    movie: 'Phim', movie_id: 'Mã phim', format: 'Định dạng', format_id: 'Mã định dạng',
    starts: 'Bắt đầu', ends: 'Kết thúc', clean_until: 'Dọn phòng xong',
    regular_price: 'Giá thường', vip_price: 'Giá VIP', sweetbox_price: 'Giá Sweetbox',
    code: 'Mã ưu đãi', discount_type: 'Kiểu giảm', discount_value: 'Giá trị giảm',
    max_discount: 'Giảm tối đa', usage_limit: 'Lượt tối đa', used: 'Lượt dùng',
    email: 'Email', phone: 'Điện thoại', role: 'Vai trò', cinemas: 'Rạp phụ trách',
    cinema_names: 'Rạp phụ trách', contact: 'Liên hệ',
    room_format: 'Phòng & Định dạng', schedule_time: 'Thời gian chiếu', price_tier: 'Giá vé (Thường / VIP / Đôi)',
    promo_info: 'Chương trình ưu đãi', discount_summary: 'Mức giảm', valid_window: 'Hiệu lực',
    so_suat: 'Số suất', ve_ban: 'Vé bán', ty_le_lap_day: 'Lấp đầy',
    dt_ve: 'Doanh thu vé', dt_combo: 'Doanh thu combo', giam_gia: 'Giảm giá',
    hoan_tien: 'Hoàn tiền', dt_thuan: 'Doanh thu thuần', ma_phim: 'Mã phim', ten_phim: 'Tên phim'
  };

  const enumLabels = {
    MO_BAN: 'Mở bán', SAP_CHIEU: 'Sắp chiếu', DANG_CHIEU: 'Đang chiếu', NGUNG_CHIEU: 'Ngừng chiếu', DA_AN: 'Đã ẩn',
    HOAT_DONG: 'Đang hoạt động', BI_KHOA: 'Tạm khóa',
    NHAN_VIEN_BAN_VE: 'Nhân viên bán vé', QUAN_LY_CA: 'Quản lý ca (Trưởng ca)', QUAN_LY_RAP: 'Quản lý rạp',
    SO_TIEN: 'Giảm số tiền', PHAN_TRAM: 'Giảm phần trăm', DONG_GIA: 'Đồng giá',
    NHAP: 'Bản nháp', CLOSED: 'Đã đóng', DANG_CHAY: 'Đang chạy', TAM_DUNG: 'Tạm dừng', KET_THUC: 'Đã kết thúc',
    THUONG: 'Thường', VIP: 'VIP', SWEETBOX: 'Sweetbox',
    CHO_DUYET: 'Chờ duyệt', DA_DUYET: 'Đã duyệt', DA_HOAN_TIEN: 'Đã hoàn tiền',
    CHO_XU_LY: 'Chờ xử lý', DANG_XU_LY: 'Đang xử lý', DA_GIAI_QUYET: 'Đã giải quyết', TU_CHOI: 'Từ chối',
    REQUESTED: 'Đang yêu cầu hoàn', PROCESSING: 'Đang xử lý hoàn tiền', DONE: 'Đã hoàn tất',
    LATE_CALLBACK: 'Thanh toán phản hồi trễ', CUSTOMER_REQUEST: 'Khách yêu cầu hoàn'
  };

  const formatDateTime = v => window.AdminUI?.formatDateTime(v) ?? (!v ? '—' : (Number.isNaN(new Date(v).valueOf()) ? '—' : new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(v))));
  const vietnamParts = (v = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(v)).reduce((a, p) => (a[p.type] = p.value, a), {});
  const localInput = v => { if (!v) return ''; const p = vietnamParts(v); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; };
  const vietnamDateInput = (v = new Date()) => { const p = vietnamParts(v); return `${p.year}-${p.month}-${p.day}`; };
  const vietnamInputToISO = v => { if (!v) return null; const normalized = v.length === 10 ? `${v}T00:00` : `${v.slice(0, 16)}`; return new Date(`${normalized}:00+07:00`).toISOString(); };
  const money = v => window.AdminUI?.formatMoney(v) ?? new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(Number(v || 0));
  const number = v => window.AdminUI?.formatNumber(v) ?? new Intl.NumberFormat('vi-VN').format(Number(v || 0));

  const badge = value => {
    const text = typeof value === 'boolean' ? (value ? 'Đang hoạt động' : 'Tạm tắt') : (enumLabels[value] || value || '—');
    const cls = ['MO_BAN', 'DANG_CHAY', 'HOAT_DONG', 'DA_DUYET', 'DA_GIAI_QUYET', 'DONE'].includes(value) || value === true
      ? 'admin-badge admin-badge--success'
      : ['BI_KHOA', 'TAM_DUNG', 'CHO_DUYET', 'CHO_XU_LY', 'REQUESTED', 'PROCESSING'].includes(value) || value === false
        ? 'admin-badge admin-badge--warning'
        : value === 'DA_AN'
          ? 'admin-badge admin-badge--muted'
          : ['NGUNG_CHIEU', 'KET_THUC', 'CLOSED', 'TU_CHOI'].includes(value)
            ? 'admin-badge admin-badge--danger'
            : 'admin-badge admin-badge--info';
    return `<span class="${cls}">${esc(text)}</span>`;
  };

  const display = (key, value, row) => {
    if (value === null || value === undefined) return key === 'max_discount' ? 'Không giới hạn' : '—';
    if (key === 'status' || key === 'role' || key === 'type' || key === 'active') return badge(value);
    if (key === 'used') return `<span class="whitespace-nowrap font-mono">${number(value)} / ${row.usage_limit == null ? '∞' : number(row.usage_limit)}</span>`;
    if (['starts', 'ends', 'clean_until', 'release_date'].includes(key)) {
      return key === 'release_date'
        ? new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(value))
        : formatDateTime(value);
    }
    if (key.endsWith('_price') || ['max_discount', 'dt_ve', 'dt_combo', 'giam_gia', 'hoan_tien', 'dt_thuan'].includes(key)) return money(value);
    if (key === 'discount_value') return row.discount_type === 'PHAN_TRAM' ? `${number(value)}%` : money(value);
    if (key === 'ty_le_lap_day') return `${number(value)}%`;
    if (key === 'usage_limit') return '';
    if (key === 'cinemas' && Array.isArray(value)) return value.map(esc).join(', ');
    if (key === 'cinema_names' && Array.isArray(value)) return value.map(esc).join(', ');
    if (key === 'description') return esc(value || '—');
    return esc(typeof value === 'object' ? JSON.stringify(value) : enumLabels[value] || value);
  };

  const compactMoney = v => {
    const n = Number(v || 0);
    if (n >= 1000000) return `${(n / 1000000).toFixed(1).replace('.', ',')}tr`;
    if (n >= 1000 && n % 1000 === 0) return `${number(n / 1000)}k`;
    return money(n);
  };

  const statusSelect = (tab, row) => {
    const keys = {
      movies: ['SAP_CHIEU', 'DANG_CHIEU', 'NGUNG_CHIEU'],
      rooms: [],
      screenings: ['NHAP', 'MO_BAN', 'CLOSED'],
      promotions: ['DANG_CHAY', 'TAM_DUNG', 'KET_THUC'],
      staff: ['HOAT_DONG', 'BI_KHOA'],
      seats: []
    };
    const roleShortLabels = { NHAN_VIEN_BAN_VE: 'NV Bán vé', QUAN_LY_CA: 'Trưởng ca' };
    const roles = ['NHAN_VIEN_BAN_VE', 'QUAN_LY_CA'];
    if (tab === 'staff') {
      return `<select aria-label="Vai trò" data-role="staff" data-id="${esc(row.id)}" class="admin-select-xs">${roles.map(k => `<option value="${k}" ${row.role === k ? 'selected' : ''}>${roleShortLabels[k] || enumLabels[k]}</option>`).join('')}</select><select aria-label="Trạng thái" data-status="${tab}" data-id="${esc(row.id)}" class="admin-select-xs">${keys[tab].map(k => `<option value="${k}" ${row.status === k ? 'selected' : ''}>${enumLabels[k]}</option>`).join('')}</select>`;
    }
    return `${keys[tab]?.length ? `<select aria-label="Trạng thái" data-status="${tab}" data-id="${esc(row.id)}" class="admin-select-xs">${keys[tab].map(k => `<option value="${k}" ${row.status === k ? 'selected' : ''}>${enumLabels[k]}</option>`).join('')}</select>` : ''}`;
  };

  const rowActions = (tab, row) => {
    const id = esc(row.id);
    if (tab === 'movies') {
      if (row.hidden) {
        return `<select aria-label="Trạng thái khi hiện lại" data-restore-status="${id}" class="admin-select-xs"><option value="SAP_CHIEU" selected>Sắp chiếu</option><option value="DANG_CHIEU">Đang chiếu</option><option value="NGUNG_CHIEU">Ngừng chiếu</option></select><button data-restore-movie="${id}" class="admin-btn-xs admin-btn-xs--success">Hiện lại</button>`;
      }
      return `<button data-edit="movies" data-id="${id}" class="admin-btn-xs">Sửa</button>${statusSelect(tab, row)}<button data-save="movies" data-id="${id}" class="admin-btn-xs admin-btn-xs--primary">Lưu</button><button data-delete-movie="${id}" class="admin-btn-xs admin-btn-xs--danger">Ẩn</button>`;
    }
    if (tab === 'rooms') return `<button data-config-seats="${id}" class="admin-btn-xs admin-btn-xs--primary">Sơ đồ ghế</button><button data-edit="rooms" data-id="${id}" class="admin-btn-xs">Sửa</button><button data-active="rooms" data-id="${id}" data-value="${!row.active}" class="admin-btn-xs">${row.active ? 'Tắt' : 'Mở'}</button><button data-delete-room="${id}" class="admin-btn-xs admin-btn-xs--danger">Xóa</button>`;
    if (tab === 'screenings') {
      const canCancel = row.status !== 'DA_HUY' && Date.parse(row.starts) > Date.now();
      return `<button data-edit="screenings" data-id="${id}" class="admin-btn-xs">Sửa</button>${statusSelect(tab, row)}<button data-save="screenings" data-id="${id}" class="admin-btn-xs admin-btn-xs--primary">Lưu</button>${canCancel ? `<button data-cancel-screening="${id}" class="admin-btn-xs admin-btn-xs--danger">Hủy suất</button>` : ''}`;
    }
    if (tab === 'promotions') return `<button data-edit="promotions" data-id="${id}" class="admin-btn-xs">Sửa</button>${statusSelect(tab, row)}<button data-save="promotions" data-id="${id}" class="admin-btn-xs admin-btn-xs--primary">Lưu</button>`;
    if (tab === 'staff') return `${statusSelect(tab, row)}<button data-save="staff" data-id="${id}" class="admin-btn-xs admin-btn-xs--primary">Lưu</button>`;
    if (tab === 'seats') return `<select aria-label="Loại ghế" data-seat-type="${id}" class="admin-select-xs"><option value="THUONG" ${row.type === 'THUONG' ? 'selected' : ''}>Thường</option><option value="VIP" ${row.type === 'VIP' ? 'selected' : ''}>VIP</option><option value="SWEETBOX" ${row.type === 'SWEETBOX' ? 'selected' : ''}>Sweetbox</option></select><select aria-label="Trạng thái ghế" data-seat-active="${id}" class="admin-select-xs"><option value="true" ${row.active ? 'selected' : ''}>Hoạt động</option><option value="false" ${!row.active ? 'selected' : ''}>Bảo trì</option></select><button data-save-seat="${id}" class="admin-btn-xs admin-btn-xs--primary">Lưu</button><button data-delete-seat="${id}" class="admin-btn-xs admin-btn-xs--danger">Xóa</button>`;
    return '';
  };

  const renderCompactCell = (tab, key, row) => {
    if (tab === 'movies' && key === 'name') {
      return `<div class="admin-cell-stack"><strong>${esc(row.name)}</strong>${row.slug ? `<small class="font-mono">${esc(row.slug)}</small>` : ''}</div>`;
    }
    if (tab === 'movies' && key === 'minutes') {
      return `<span class="font-mono whitespace-nowrap">${number(row.minutes)} phút</span>`;
    }
    if (tab === 'screenings' && key === 'room_format') {
      return `<div class="admin-cell-stack"><strong>${esc(row.room_name || ('Phòng ' + row.room))}</strong><small>${esc(row.format || '—')}</small></div>`;
    }
    if (tab === 'screenings' && key === 'schedule_time') {
      const dayText = vnDayKey(row.starts) ? displayVietnamDate(vnDayKey(row.starts)) : '—';
      const cleanMins = Math.max(0, Math.round((Date.parse(row.clean_until || row.ends) - Date.parse(row.ends)) / 60000));
      return `<div class="admin-cell-stack whitespace-nowrap"><strong class="font-mono">${esc(vnTimeOnly(row.starts))} – ${esc(vnTimeOnly(row.ends))}</strong><small>${esc(dayText)} · dọn +${cleanMins}p</small></div>`;
    }
    if (tab === 'screenings' && key === 'price_tier') {
      return `<span class="font-mono whitespace-nowrap text-xs">${compactMoney(row.regular_price)} / ${compactMoney(row.vip_price)} / ${compactMoney(row.sweetbox_price)}</span>`;
    }
    if (tab === 'promotions' && key === 'promo_info') {
      return `<div class="admin-cell-stack"><strong class="font-mono text-light-primary">${esc(row.code)}</strong><small>${esc(row.name)}</small></div>`;
    }
    if (tab === 'promotions' && key === 'discount_summary') {
      const mainVal = row.discount_type === 'PHAN_TRAM' ? `${number(row.discount_value)}%` : money(row.discount_value);
      const maxTxt = row.max_discount != null ? `Tối đa ${compactMoney(row.max_discount)}` : enumLabels[row.discount_type] || '';
      return `<div class="admin-cell-stack whitespace-nowrap"><strong class="font-mono">${esc(mainVal)}</strong><small>${esc(maxTxt)}</small></div>`;
    }
    if (tab === 'promotions' && key === 'valid_window') {
      const s = row.starts ? displayVietnamDate(vnDayKey(row.starts)) : '—';
      const e = row.ends ? displayVietnamDate(vnDayKey(row.ends)) : '—';
      return `<span class="font-mono whitespace-nowrap text-xs">${esc(s)} → ${esc(e)}</span>`;
    }
    if (tab === 'staff' && key === 'contact') {
      return `<div class="admin-cell-stack"><span>${esc(row.email || '—')}</span>${row.phone ? `<small class="font-mono">${esc(row.phone)}</small>` : ''}</div>`;
    }
    if (tab === 'staff' && key === 'cinema_names') {
      const list = Array.isArray(row.cinema_names) && row.cinema_names.length ? row.cinema_names : (Array.isArray(row.cinemas) ? row.cinemas.map(c => 'Rạp #' + c) : []);
      return `<span class="whitespace-nowrap">${esc(list.join(', ') || '—')}</span>`;
    }
    return key === 'room' && row.room_name ? display('room_name', row.room_name, row) : (display(key, row[key], row) ?? '—');
  };

  const table = (rows, tab, withTotal = false) => {
    if (!rows.length) return window.AdminUI?.tableControls(rows) || '<div class="admin-empty"><strong>Chưa có dữ liệu</strong><span>Thêm dữ liệu mới hoặc đổi bộ lọc để xem.</span></div>';
    let keys = Object.keys(rows[0]).filter(k => !(k === 'usage_limit' && rows[0].used !== undefined));
    if (tab === 'screenings') {
      keys = ['id', 'movie', 'room_format', 'schedule_time', 'price_tier', 'status'];
    } else if (tab === 'promotions') {
      keys = ['id', 'promo_info', 'discount_summary', 'used', 'valid_window', 'status'];
    } else if (tab === 'movies') {
      keys = ['id', 'name', 'minutes', 'rating', 'release_date', 'status'];
    } else if (tab === 'staff') {
      keys = ['id', 'name', 'contact', 'role', 'status', 'cinema_names'];
    } else if (tab === 'rooms') {
      keys = keys.filter(k => !['cinema', 'total_seats', 'maintenance_seats'].includes(k));
    } else if (tab === 'seats') {
      keys = keys.filter(k => !['room', 'pair_id'].includes(k));
    }
    const totals = ['so_suat', 've_ban', 'dt_ve', 'dt_combo', 'giam_gia', 'hoan_tien', 'dt_thuan'];
    const screeningTitle = (key, row) => key === 'movie' && row.movie_id ? `Mã phim: ${row.movie_id}` : key === 'room_format' && row.room ? `Mã phòng: ${row.room}` : '';
    return `${window.AdminUI?.tableControls(rows) || ''}<div class="admin-table-wrap ${tab === 'screenings' ? 'admin-screenings-table-wrap' : ''}"><table data-admin-table class="${tab === 'screenings' ? 'admin-screenings-table' : ''}"><thead><tr>${keys.map((k, i) => `<th class="whitespace-nowrap ${tab === 'screenings' && k === 'schedule_time' ? 'screening-start-column' : ''}"><button type="button" data-sort-column="${i}" class="font-semibold">${esc(labels[k] || k)}</button></th>`).join('')}${tab ? '<th class="sticky-action whitespace-nowrap">Thao tác</th>' : ''}</tr></thead><tbody>${rows.map(row => `<tr data-record-row class="${row.hidden ? 'is-hidden-movie' : ''}" data-hidden-movie="${row.hidden ? '1' : '0'}" data-status="${esc(row.status || '')}" data-search="${esc(Object.values(row).map(v => String(v ?? '')).join(' ').toLocaleLowerCase('vi'))}">${keys.map(k => `<td class="${tab === 'screenings' && k === 'schedule_time' ? 'screening-start-column' : ''}" ${screeningTitle(k, row) ? `title="${esc(screeningTitle(k, row))}"` : ''}>${renderCompactCell(tab, k, row)}</td>`).join('')}${tab ? `<td class="sticky-action"><div class="admin-row-actions">${rowActions(tab, row)}</div></td>` : ''}</tr>`).join('')}</tbody>${withTotal ? `<tfoot><tr class="font-bold"><td colspan="2">Tổng cộng</td>${keys.slice(2).map(k => `<td>${totals.includes(k) ? display(k, rows.reduce((sum, r) => sum + Number(r[k] || 0), 0), {}) : k === 'ty_le_lap_day' ? '—' : ''}</td>`).join('')}</tr></tfoot>` : ''}</table></div>`;
  };

  function displayVietnamDate(iso) { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; }
  function parseVietnamDate(text) {
    const match = text.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!match) return null;
    const day = Number(match[1]), month = Number(match[2]), year = Number(match[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? `${match[3]}-${match[2]}-${match[1]}` : null;
  }

  async function loadDailyTrend(report, from, to) {
    if (Array.isArray(report.trend) && report.trend.length) return report.trend;
    const start = new Date(`${from}T00:00:00Z`), end = new Date(`${to}T00:00:00Z`);
    const days = Math.floor((end - start) / 86400000) + 1;
    if (days < 1 || days > 31) return [];
    const dates = [];
    for (let i = 0; i < days; i++) dates.push(new Date(start.valueOf() + i * 86400000).toISOString().slice(0, 10));
    const points = [];
    for (let i = 0; i < dates.length; i += 5) {
      const group = dates.slice(i, i + 5);
      const answers = await Promise.all(group.map(date => {
        const query = new URLSearchParams({ from: date, to: date });
        for (const k of ['movie', 'format']) {
          const input = root.querySelector(`#report [name="${k}"]`);
          if (input?.value) query.set(k, input.value);
        }
        return api('/manager/revenue?' + query);
      }));
      for (let j = 0; j < group.length; j++) {
        points.push({ date: group[j], revenue: (answers[j].rows || []).reduce((sum, row) => sum + Number(row.dt_thuan || 0), 0) });
      }
    }
    return points;
  }

  function chartDate(value) {
    const raw = String(value ?? '');
    const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : formatDateTime(value);
  }

  function revenueCharts(rows, points) {
    if (!rows.length && !points.length) return '<div class="admin-chart-empty">Chưa có dữ liệu trong khoảng ngày đã chọn.</div>';
    const colors = ['#004ac6', '#16a085', '#d08a18', '#cb4a4a'];
    const names = ['Doanh thu vé', 'Doanh thu combo', 'Giảm giá', 'Hoàn tiền'];
    const series = ['dt_ve', 'dt_combo', 'giam_gia', 'hoan_tien'];
    const barW = Math.max(520, rows.length * 130);
    let bars = `<div class="admin-chart-scroll"><svg class="admin-svg-chart" role="img" aria-label="Doanh thu theo phim" viewBox="0 0 ${barW} 255" preserveAspectRatio="xMidYMid meet">`;
    if (rows.length) {
      const max = Math.max(1, ...rows.flatMap(r => series.map(k => Number(r[k] || 0))));
      [0, 0.5, 1].forEach(frac => {
        const gy = 210 - frac * 165;
        bars += `<line x1="56" y1="${gy}" x2="${barW - 14}" y2="${gy}" stroke="${frac === 0 ? '#cbd5e4' : '#edf1f7'}"/>`;
        bars += `<text x="50" y="${gy + 4}" text-anchor="end" class="admin-svg-ylabel">${esc(compactMoney(Math.round(max * frac)))}</text>`;
      });
      rows.forEach((row, i) => {
        const gx = 68 + i * 124;
        series.forEach((key, j) => {
          const value = Number(row[key] || 0), height = Math.max(value ? 3 : 0, value / max * 165), x = gx + j * 22, y = 210 - height;
          bars += `<rect class="admin-chart-bar" rx="3" data-movie-filter="${esc(row.ma_phim ?? row.id ?? '')}" data-movie-title="${esc(row.ten_phim || row.movie || '')}" x="${x}" y="${y}" width="17" height="${height}" fill="${colors[j]}"><title>${esc(row.ten_phim || row.movie || 'Phim')}: ${names[j]} · ${esc(money(value))} (nhấn để lọc)</title></rect>`;
        });
        const fullTitle = String(row.ten_phim || row.movie || '');
        const shortTitle = fullTitle.length > 14 ? fullTitle.slice(0, 13).trimEnd() + '…' : fullTitle;
        bars += `<text x="${gx + 40}" y="232" text-anchor="middle" class="admin-svg-label">${esc(shortTitle)}</text>`;
      });
    }
    bars += '</svg></div>';

    const max = Math.max(1, ...points.map(p => Number(p.revenue || 0)));
    const w = 560, h = 255, padLeft = 58, padRight = 22;
    const plotW = w - padLeft - padRight;
    const coords = points.map((p, i) => [
      padLeft + (points.length < 2 ? plotW / 2 : i * plotW / (points.length - 1)),
      210 - Number(p.revenue || 0) / max * 165
    ]);
    let line = `<div class="admin-chart-scroll"><svg class="admin-svg-chart" role="img" aria-label="Xu hướng doanh thu thuần theo ngày" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet">`;
    [0, 0.5, 1].forEach(frac => {
      const gy = 210 - frac * 165;
      line += `<line x1="${padLeft}" y1="${gy}" x2="${w - padRight}" y2="${gy}" stroke="${frac === 0 ? '#cbd5e4' : '#edf1f7'}"/>`;
      line += `<text x="${padLeft - 8}" y="${gy + 4}" text-anchor="end" class="admin-svg-ylabel">${esc(compactMoney(Math.round(max * frac)))}</text>`;
    });
    if (points.length) {
      const polyStr = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
      const areaStr = `${coords[0][0].toFixed(1)},210 ${polyStr} ${coords[coords.length - 1][0].toFixed(1)},210`;
      line += `<polygon points="${areaStr}" fill="rgba(0,74,198,0.08)"/>`;
      line += `<polyline points="${polyStr}" fill="none" stroke="#004ac6" stroke-width="2.5" stroke-linejoin="round"/>`;
      const labelStep = Math.max(1, Math.ceil(points.length / 8));
      let lastTickIdx = -99;
      points.forEach((p, i) => {
        const [x, y] = coords[i];
        const isLast = i === points.length - 1;
        const nearLast = !isLast && (points.length - 1 - i) < Math.max(2, Math.floor(labelStep * 0.7));
        const showTick = i === 0 || (isLast && i - lastTickIdx >= 2) || (!nearLast && i % labelStep === 0);
        line += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.5" fill="#004ac6"><title>${esc(chartDate(p.date))}: ${esc(money(p.revenue))}</title></circle>`;
        if (showTick) {
          lastTickIdx = i;
          line += `<text x="${x.toFixed(1)}" y="232" text-anchor="middle" class="admin-svg-label">${esc(String(p.date).slice(8, 10))}/${esc(String(p.date).slice(5, 7))}</text>`;
        }
      });
    }
    line += '</svg></div>';
    const legend = names.map((name, i) => `<span><i style="background:${colors[i]}"></i>${name}</span>`).join('');
    return `<div class="admin-chart-grid"><section class="admin-chart-card"><h3>Doanh thu theo phim</h3><p>Nhấn cột để lọc bảng bên dưới</p><div class="admin-chart-legend">${legend}</div>${rows.length ? bars : '<div class="admin-chart-empty">Không có phim phù hợp với bộ lọc.</div>'}</section><section class="admin-chart-card"><h3>Xu hướng doanh thu thuần theo ngày</h3><p>Khoảng ngày đang chọn · ${points.length} ngày</p>${points.length ? line : '<div class="admin-chart-empty">Chưa có dữ liệu theo ngày.</div>'}</section></div>`;
  }

  function roomCountChart(rows, allRooms = []) {
    const counts = new Map();
    const toCode = source => {
      const s = String(source || '');
      const num = Number(s.match(/\d+/)?.[0] || 0);
      return num ? `P${String(num).padStart(2, '0')}` : s || 'Phòng';
    };
    for (const r of allRooms) {
      if (r.active !== false) counts.set(toCode(r.name || r.id), 0);
    }
    for (const row of rows) {
      const code = toCode(row.room_name || row.room);
      counts.set(code, (counts.get(code) || 0) + 1);
    }
    if (!counts.size) return '<div class="admin-chart-empty admin-chart-empty--compact">Chưa có suất chiếu sắp tới để phân bổ theo phòng.</div>';
    const values = [...counts].sort((a, b) => a[0].localeCompare(b[0], 'vi', { numeric: true }));
    const max = Math.max(...values.map(x => x[1]), 1), scale = Math.max(4, Math.ceil(max / 4) * 4);
    const width = 620, left = 46, right = 606, top = 34, bottom = 166, plotHeight = bottom - top, step = scale / 4, slot = (right - left) / values.length, barWidth = Math.min(54, slot * 0.44);
    return `<div class="admin-room-chart"><svg viewBox="0 0 ${width} 206" role="img" aria-label="Số suất chiếu sắp tới theo phòng"><text class="admin-room-axis-title" x="10" y="16">Suất</text>${[0, 1, 2, 3, 4].map(i => { const value = step * i, y = bottom - (value / scale) * plotHeight; return `<line class="admin-room-gridline" x1="${left}" y1="${y}" x2="${right}" y2="${y}"/><text class="admin-room-y-label" x="${left - 8}" y="${y + 4}" text-anchor="end">${number(value)}</text>`; }).join('')}${values.map(([room, count], i) => { const x = left + slot * i + (slot - barWidth) / 2, h = count / scale * plotHeight, y = bottom - h; return `<rect class="admin-room-bar" x="${x}" y="${y}" width="${barWidth}" height="${Math.max(h, 0)}" rx="4" opacity="${count === 0 ? '0.25' : '1'}"><title>${esc(room)}: ${number(count)} suất chiếu</title></rect><text class="admin-room-value" x="${x + barWidth / 2}" y="${y - 8}" text-anchor="middle">${number(count)}</text><text class="admin-room-x-label" x="${x + barWidth / 2}" y="188" text-anchor="middle">${esc(room)}</text>`; }).join('')}</svg></div>`;
  }

  let selectedScheduleDay = '';
  let selectedScheduleRoom = '';

  const vnDayKey = v => { const p = vietnamParts(v); return `${p.year}-${p.month}-${p.day}`; };
  const vnTimeOnly = v => { const p = vietnamParts(v); return `${p.hour}:${p.minute}`; };
  const vnShortDate = isoDay => {
    const today = vietnamDateInput();
    const [y, m, d] = isoDay.split('-');
    if (isoDay === today) return `Hôm nay (${d}/${m})`;
    const dt = new Date(`${isoDay}T12:00:00+07:00`);
    const wd = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][dt.getUTCDay()];
    return `${wd} · ${d}/${m}`;
  };
  const minutesOfVnDay = v => {
    const p = vietnamParts(v);
    return Number(p.hour) * 60 + Number(p.minute);
  };

  function timeline(rows) {
    if (!rows.length) return '<div class="admin-empty mb-4"><strong>Chưa có suất chiếu nào</strong><span>Tạo suất chiếu mới ở khung phía trên để bắt đầu xếp lịch.</span></div>';

    // Collect distinct dates sorted ascending
    const dayCounts = new Map();
    const roomNames = new Set();
    for (const r of rows) {
      const dk = vnDayKey(r.starts);
      dayCounts.set(dk, (dayCounts.get(dk) || 0) + 1);
      roomNames.add(r.room_name || String(r.room || 'Phòng'));
    }
    const sortedDays = [...dayCounts.keys()].sort();
    const todayKey = vietnamDateInput();
    if (!selectedScheduleDay || (selectedScheduleDay !== 'ALL' && !dayCounts.has(selectedScheduleDay))) {
      selectedScheduleDay = sortedDays.find(d => d >= todayKey) || sortedDays[sortedDays.length - 1];
    }

    const filtered = rows.filter(r => {
      const matchDay = selectedScheduleDay === 'ALL' || vnDayKey(r.starts) === selectedScheduleDay;
      const rName = r.room_name || String(r.room || 'Phòng');
      const matchRoom = !selectedScheduleRoom || rName === selectedScheduleRoom;
      return matchDay && matchRoom;
    });

    const roomsMap = new Map();
    for (const row of filtered) {
      const key = row.room_name || row.room || 'Phòng chưa rõ';
      if (!roomsMap.has(key)) roomsMap.set(key, []);
      roomsMap.get(key).push(row);
    }
    const sortedRooms = [...roomsMap.entries()].sort((a, b) => a[0].localeCompare(b[0], 'vi', { numeric: true }));

    const dayTabsHtml = `<div class="admin-sched-toolbar">
      <div class="admin-sched-days" role="tablist" aria-label="Chọn ngày chiếu">
        ${sortedDays.map(dk => `<button type="button" class="admin-sched-day-btn ${selectedScheduleDay === dk ? 'is-active' : ''}" data-sched-day="${esc(dk)}">${esc(vnShortDate(dk))} <span>${dayCounts.get(dk)}</span></button>`).join('')}
        <button type="button" class="admin-sched-day-btn ${selectedScheduleDay === 'ALL' ? 'is-active' : ''}" data-sched-day="ALL">Tất cả <span>${rows.length}</span></button>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <select class="admin-select-xs" data-sched-room aria-label="Lọc theo phòng">
          <option value="">Tất cả phòng (${roomNames.size})</option>
          ${[...roomNames].sort((a, b) => a.localeCompare(b, 'vi', { numeric: true })).map(rn => `<option value="${esc(rn)}" ${selectedScheduleRoom === rn ? 'selected' : ''}>${esc(rn)}</option>`).join('')}
        </select>
        <div class="inline-flex flex-nowrap items-center gap-1.5 shrink-0">
          <button type="button" data-sched-view="board" class="admin-btn-xs admin-btn-xs--primary">Dạng lịch</button>
          <button type="button" data-sched-view="table" class="admin-btn-xs">Dạng bảng</button>
        </div>
      </div>
    </div>`;

    const showRuler = selectedScheduleDay !== 'ALL';
    const boardHtml = sortedRooms.length
      ? `<div class="admin-sched-board">${sortedRooms.map(([room, items]) => {
          items.sort((a, b) => Date.parse(a.starts) - Date.parse(b.starts));
          const slotsWithConflict = items.map((x, i, arr) => ({
            ...x,
            _conflict: i > 0 && Date.parse(x.starts) < Date.parse(arr[i - 1].clean_until || arr[i - 1].ends)
          }));

          let rulerHtml = '';
          if (showRuler) {
            const earliestMin = Math.min(...slotsWithConflict.map(x => minutesOfVnDay(x.starts)));
            const winStart = earliestMin < 480 ? 0 : 480;
            const winLen = 1440 - winStart;
            const segs = slotsWithConflict.map(x => {
              const sMin = Math.max(winStart, minutesOfVnDay(x.starts));
              const eRaw = Math.max(sMin + 30, sMin + Math.round((Date.parse(x.clean_until || x.ends) - Date.parse(x.starts)) / 60000));
              const eMin = Math.min(1440, eRaw);
              const leftPct = ((sMin - winStart) / winLen * 100).toFixed(2);
              const widthPct = Math.max(2, (eMin - sMin) / winLen * 100).toFixed(2);
              return `<span class="admin-sched-ruler__seg ${x._conflict ? 'is-conflict' : ''}" style="left:${leftPct}%;width:${widthPct}%" title="${esc(x.movie)} (${vnTimeOnly(x.starts)} – ${vnTimeOnly(x.ends)})"></span>`;
            }).join('');
            const tickLabels = winStart === 0
              ? ['00:00', '04:00', '08:00', '12:00', '16:00', '20:00', '24:00']
              : ['08:00', '11:00', '14:00', '17:00', '20:00', '24:00'];
            rulerHtml = `<div class="admin-sched-ruler" aria-hidden="true">${segs}</div>
              <div class="admin-sched-ruler__ticks" aria-hidden="true">${tickLabels.map(t => `<span>${t}</span>`).join('')}</div>`;
          }

          return `<section class="admin-sched-room">
            <div class="admin-sched-room__head">
              <h3><span class="material-symbols-outlined text-title-md text-light-primary" aria-hidden="true">meeting_room</span>${esc(room)} <span class="admin-sched-room__count">${items.length} suất</span></h3>
            </div>
            ${rulerHtml}
            <div class="admin-sched-grid">
              ${slotsWithConflict.map(x => {
                const cleanMins = Math.max(0, Math.round((Date.parse(x.clean_until || x.ends) - Date.parse(x.ends)) / 60000));
                const dayLabel = selectedScheduleDay === 'ALL' ? ` · ${vnShortDate(vnDayKey(x.starts))}` : '';
                return `<article class="admin-sched-slot ${x._conflict ? 'is-conflict' : x.status === 'CLOSED' ? 'is-closed' : ''}">
                  <div class="admin-sched-slot__top">
                    <span class="admin-sched-slot__time">${esc(vnTimeOnly(x.starts))} – ${esc(vnTimeOnly(x.ends))}</span>
                    ${x._conflict ? '<span class="admin-badge admin-badge--danger">Xung đột</span>' : badge(x.status)}
                  </div>
                  <div class="admin-sched-slot__movie" title="${esc(x.movie)}">${esc(x.movie || `Phim #${x.movie_id}`)}</div>
                  <div class="admin-sched-slot__meta">
                    <span>${esc(x.format || '')}${esc(dayLabel)}</span>
                    <strong class="font-mono text-light-on-surface">${money(x.regular_price)}</strong>
                  </div>
                  <div class="admin-sched-slot__meta">
                    <span class="admin-sched-slot__clean">${x._conflict ? '⚠ Trùng giờ hoặc chưa xong dọn phòng' : `Dọn xong ${esc(vnTimeOnly(x.clean_until || x.ends))} (+${cleanMins}p)`}</span>
                    <div class="inline-flex items-center gap-1">
                      <button type="button" data-edit="screenings" data-id="${esc(x.id)}" class="admin-btn-xs">Sửa</button>
                      ${x.status !== 'DA_HUY' && Date.parse(x.starts) > Date.now() ? `<button type="button" data-cancel-screening="${esc(x.id)}" class="admin-btn-xs admin-btn-xs--danger">Hủy</button>` : ''}
                    </div>
                  </div>
                </article>`;
              }).join('')}
            </div>
          </section>`;
        }).join('')}</div>`
      : '<div class="admin-empty mb-4"><strong>Không có suất chiếu trong ngày đã chọn</strong><span>Chọn ngày khác hoặc tạo suất chiếu mới.</span></div>';

    return dayTabsHtml + boardHtml;
  }

  function exportCSV(rows) {
    if (!rows.length) return;
    const keys = Object.keys(rows[0]);
    const quote = v => '"' + String(v ?? '').replaceAll('"', '""') + '"';
    const csv = '\ufeff' + [keys.map(k => quote(labels[k] || k)).join(','), ...rows.map(r => keys.map(k => quote(r[k])).join(','))].join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'xitrum-doanh-thu.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function loadComplaints(target) {
    const q = await api('/manager/queue');
    const pending = new Set(['CHO_DUYET', 'CHO_XU_LY', 'DANG_XU_LY', 'REQUESTED', 'PROCESSING']);
    const all = [
      ...(q.requests || []).map(row => ({ ...row, _kind: 'request' })),
      ...(q.complaints || []).map(row => ({ ...row, _kind: 'complaint' })),
      ...(q.refunds || []).map(row => ({ ...row, _kind: 'refund' }))
    ];
    const refundBookings = new Set((q.refunds || []).map(r => r.booking).filter(Boolean));
    const card = row => {
      const kind = row._kind, id = esc(row.id), status = row.status;
      const active = (kind === 'request' && status === 'CHO_DUYET') || (kind === 'complaint' && ['CHO_XU_LY', 'DANG_XU_LY'].includes(status));
      const customerLine = [row.customer, row.phone].filter(Boolean).join(' · ');
      const showtimeMeta = [row.room, row.starts ? formatDateTime(row.starts) : null].filter(Boolean).join(' · ');
      const meta = [
        kind !== 'refund' && row.booking ? `Đơn ${row.booking}` : null,
        row.created_at || row.createdAt ? `Gửi lúc ${formatDateTime(row.created_at || row.createdAt)}` : null
      ].filter(Boolean).join(' · ');
      const searchText = [row.code, row.booking, row.customer, row.phone, row.movie, row.title, row.reason, row.id].filter(Boolean).join(' ').toLocaleLowerCase('vi');
      const isExchange = kind === 'request' && row.type === 'DOI_SUAT';
      const reqTypeBadge = kind === 'request'
        ? `<span class="admin-badge admin-badge--info">${isExchange ? 'Đổi suất' : 'Hủy vé'}</span>`
        : '';
      const amountHtml = isExchange
        ? '<span class="text-xs font-medium text-light-on-surface-variant whitespace-nowrap">Không hoàn tiền</span>'
        : (row.amount != null ? `<strong class="admin-queue-amount">${money(row.amount)}</strong>` : '');
      const cardAnchor = kind === 'refund' && row.booking ? `id="refund-${esc(row.booking)}"` : '';
      const linkedRefundHtml = kind === 'complaint' && row.booking && refundBookings.has(row.booking)
        ? `<a href="#refund-${esc(row.booking)}" class="text-xs font-semibold text-light-primary hover:underline">Xem khoản hoàn đơn ${esc(row.booking)} ↓</a>`
        : '';
      return `<article ${cardAnchor} class="admin-queue-card" data-queue-card data-status="${esc(status)}" data-search="${esc(searchText)}">
        <div class="admin-queue-card__top"><h3>${esc(row.code || row.booking || 'Yêu cầu')}</h3><div class="flex items-center gap-1.5">${reqTypeBadge}${badge(status)}</div></div>
        <div class="admin-queue-info">
          ${customerLine ? `<div class="admin-queue-info__row"><span class="material-symbols-outlined" aria-hidden="true">person</span><span><strong>${esc(row.customer || 'Khách hàng')}</strong>${row.phone ? ` · <span class="font-mono">${esc(row.phone)}</span>` : ''}</span></div>` : ''}
          ${row.movie ? `<div class="admin-queue-info__row"><span class="material-symbols-outlined" aria-hidden="true">movie</span><span><strong>${esc(row.movie)}</strong>${showtimeMeta ? ` <span class="text-light-on-surface-variant">(${esc(showtimeMeta)})</span>` : ''}</span></div>` : ''}
        </div>
        <div class="admin-queue-card__summary"><p>${esc(enumLabels[row.title] || enumLabels[row.reason] || row.title || row.reason || row.details || '—')}</p>${amountHtml}</div>
        ${kind === 'complaint' && row.details && row.details !== row.title ? `<p class="admin-queue-detail">${esc(row.details)}</p>` : ''}
        ${row.reply || row.note ? `<p class="admin-queue-reply"><strong>Phản hồi:</strong> ${esc(row.reply || row.note)}</p>` : ''}
        ${linkedRefundHtml}
        ${meta ? `<small class="admin-queue-meta">${esc(meta)}</small>` : ''}
        ${kind === 'refund' && ['REQUESTED', 'PROCESSING'].includes(status) ? `<div class="admin-queue-actions"><button type="button" class="admin-approve" data-demo-refund="${id}">Hoàn tiền ngay (Demo)</button></div>` : ''}
        ${active ? `<div class="admin-queue-actions">${kind === 'complaint' ? `<button class="admin-approve" data-open-compose="reply" data-id="${id}" data-kind="complaint">Phản hồi</button>` : `<button class="admin-approve" data-decision data-id="${id}" data-kind="request" data-approve="true">Duyệt</button>`}<button class="admin-reject" data-open-compose="reject" data-id="${id}" data-kind="${kind}">Từ chối</button></div><div class="admin-queue-compose" data-compose="${id}" hidden><label>${kind === 'complaint' ? 'Nội dung phản hồi' : 'Lý do từ chối'}<textarea rows="2" maxlength="500"></textarea></label><div><button class="admin-approve" data-submit-compose data-id="${id}" data-kind="${kind}" data-action="reply">Gửi phản hồi</button><button class="admin-reject" data-submit-compose data-id="${id}" data-kind="${kind}" data-action="reject">Xác nhận từ chối</button><button class="admin-queue-cancel" data-cancel-compose>Hủy</button></div></div>` : ''}
      </article>`;
    };
    const section = (title, rows, kind) => `<section id="${kind}" class="admin-queue-section" data-queue-section><h2>${title}<span>${rows.length}</span></h2>${rows.length ? `<div class="admin-queue-grid">${rows.map(row => card({ ...row, _kind: kind })).join('')}</div>` : '<p class="text-sm text-light-on-surface-variant">Không có dữ liệu.</p>'}</section>`;
    target.innerHTML = `<section class="admin-queue-toolbar" aria-label="Lọc khiếu nại"><div class="admin-queue-tabs" role="tablist" aria-label="Trạng thái"><button type="button" class="is-active" data-queue-tab="all">Tất cả <span>${all.length}</span></button><button type="button" data-queue-tab="pending">Chờ xử lý <span>${all.filter(r => pending.has(r.status)).length}</span></button><button type="button" data-queue-tab="done">Đã xử lý <span>${all.filter(r => !pending.has(r.status)).length}</span></button></div><label class="admin-queue-search"><span class="material-symbols-outlined" aria-hidden="true">search</span><input id="queue-search" type="search" placeholder="Tìm mã đơn, tên khách, tên phim…" autocomplete="off"></label></section><p class="admin-queue-result" id="queue-result" aria-live="polite"></p>${section('Yêu cầu hủy / đổi suất', q.requests || [], 'request')}${section('Khiếu nại', q.complaints || [], 'complaint')}${section('Khoản hoàn', q.refunds || [], 'refund')}`;
    const params = new URLSearchParams(location.search);
    let mode = ['pending', 'done'].includes(params.get('queue')) ? params.get('queue') : 'all';
    const apply = () => {
      const query = target.querySelector('#queue-search').value.trim().toLocaleLowerCase('vi');
      let shown = 0;
      target.querySelectorAll('[data-queue-card]').forEach(el => {
        const isPending = pending.has(el.dataset.status);
        const matchTab = mode === 'all' || (mode === 'pending' ? isPending : !isPending);
        const matchText = !query || el.dataset.search.includes(query);
        el.hidden = !(matchTab && matchText);
        if (!el.hidden) shown++;
      });
      target.querySelectorAll('[data-queue-section]').forEach(s => { s.hidden = !s.querySelector('[data-queue-card]:not([hidden])'); });
      target.querySelector('#queue-result').textContent = query || mode !== 'all' ? `${shown} kết quả` : '';
    };
    target.querySelectorAll('[data-queue-tab]').forEach(tab => {
      tab.classList.toggle('is-active', tab.dataset.queueTab === mode);
      tab.onclick = () => {
        mode = tab.dataset.queueTab;
        target.querySelectorAll('[data-queue-tab]').forEach(b => b.classList.toggle('is-active', b === tab));
        apply();
        target.querySelectorAll('[data-queue-section]:not([hidden])').forEach(s => window.XiTrumUI?.enter?.(s));
      };
    });
    target.querySelector('#queue-search').oninput = apply;
    apply();
    const sectionId = params.get('section');
    const sectionTarget = sectionId ? target.querySelector(`#${CSS.escape(sectionId)}`) : null;
    if (sectionTarget) requestAnimationFrame(() => sectionTarget.scrollIntoView({ block: 'start' }));
    target.querySelectorAll('[data-open-compose]').forEach(button => button.onclick = () => {
      const panel = target.querySelector(`[data-compose="${button.dataset.id}"]`);
      panel.hidden = false;
      window.XiTrumUI?.enter?.(panel);
      panel.querySelector('textarea').focus();
      panel.querySelectorAll('[data-submit-compose]').forEach(b => b.hidden = (button.dataset.openCompose === 'reply' ? b.dataset.action !== 'reply' : b.dataset.action !== 'reject'));
    });
    target.querySelectorAll('[data-cancel-compose]').forEach(b => b.onclick = () => { b.closest('[data-compose]').hidden = true; });
    target.querySelectorAll('[data-demo-refund]').forEach(button => button.onclick = async () => {
      const id = button.dataset.demoRefund;
      if (!(await openConfirmModal('Xác nhận hoàn tiền', 'Thực hiện hoàn tiền (mô phỏng cổng thanh toán) cho khoản hoàn này?', { confirmLabel: 'Hoàn tiền ngay' }))) return;
      try {
        await runFeedback(button, async () => {
          await api('/manager/demo-refund', { method: 'POST', body: JSON.stringify({ refund: id }) });
          await loadComplaints(target);
        }, { minDelay: 320, loadingText: 'Đang hoàn...' });
        setNotice('Đã hoàn tất khoản hoàn tiền.', 'success');
        window.XiTrumUI?.toast?.('Đã hoàn tất hoàn tiền.', 'success');
      } catch (e) {
        setNotice(e.message, 'error');
      }
    });
    target.querySelectorAll('[data-decision],[data-submit-compose]').forEach(button => button.onclick = async () => {
      const kind = button.dataset.kind, id = button.dataset.id, approve = button.hasAttribute('data-decision');
      const panel = button.closest('[data-compose]');
      const text = panel?.querySelector('textarea').value.trim() || '';
      if (!approve && !text) { panel?.querySelector('textarea').focus(); return; }
      const action = approve ? 'Duyệt yêu cầu này? Khoản hoàn có thể được xử lý theo quyết định này.' : kind === 'complaint' ? 'Từ chối khiếu nại này?' : 'Từ chối yêu cầu và khoản hoàn liên quan?';
      if (!(await openConfirmModal('Xác nhận xử lý', action, { danger: !approve, confirmLabel: approve ? 'Duyệt ngay' : 'Xác nhận từ chối' }))) return;
      try {
        await runFeedback(button, async () => {
          await api(kind === 'complaint' ? '/manager/complaints' : '/manager/requests', {
            method: 'POST',
            body: JSON.stringify(kind === 'complaint' ? { complaint: id, approve: button.dataset.action === 'reply', reply: text } : { request: id, approve, note: text })
          });
          await loadComplaints(target);
        }, { minDelay: 280 });
        setNotice('Đã ghi nhận quyết định xử lý.', 'success');
        window.XiTrumUI?.toast?.('Đã cập nhật trạng thái xử lý.', 'success');
      } catch (e) {
        setNotice(e.message, 'error');
      }
    });
  }

  // Interactive visual seat map state
  let seatPaintMode = 'inspect'; // 'inspect' | 'toggle' | 'THUONG' | 'VIP' | 'SWEETBOX'
  let seatViewMode = 'map';      // 'map' | 'table'
  let selectedSeatIds = new Set();

  async function renderSeatsView(target, selectedRoomId) {
    const availableRooms = await api('/manager/admin/rooms').catch(() => []);
    if (!availableRooms.length) {
      target.innerHTML = box('Sơ đồ ghế', '<div class="admin-empty"><strong>Chưa có phòng chiếu nào</strong><span>Hãy tạo phòng chiếu trước khi cấu hình ghế.</span></div>');
      return;
    }
    const activeRoom = availableRooms.find(r => String(r.id) === String(selectedRoomId)) || availableRooms[0];
    const roomId = String(activeRoom.id);
    const rawSeats = await api('/manager/admin/seats?room=' + encodeURIComponent(roomId));
    const seats = rawSeats.filter(s => String(s.room) === roomId);
    // Prune stale selections not in this room
    const validIds = new Set(seats.map(s => String(s.id)));
    selectedSeatIds = new Set([...selectedSeatIds].filter(id => validIds.has(id)));

    const totalCount = seats.length;
    const regularCount = seats.filter(s => s.active && s.type === 'THUONG').length;
    const vipCount = seats.filter(s => s.active && s.type === 'VIP').length;
    const sweetboxCount = seats.filter(s => s.active && s.type === 'SWEETBOX').length;
    const maintCount = seats.filter(s => !s.active).length;

    // Group seats by row
    const rowsMap = new Map();
    for (const s of seats) {
      const rKey = s.row || String(s.name || '').replace(/[0-9]+$/, '') || 'A';
      if (!rowsMap.has(rKey)) rowsMap.set(rKey, []);
      rowsMap.get(rKey).push(s);
    }
    const sortedRows = [...rowsMap.entries()].sort((a, b) => a[0].localeCompare(b[0], 'en'));
    const byId = new Map(seats.map(s => [String(s.id), s]));

    // Compute smart defaults for bulk generator based on room capacity
    const cap = Number(activeRoom.capacity || 70);
    const defaultCols = cap >= 100 ? 12 : cap >= 40 ? 10 : Math.max(4, Math.min(8, cap));
    const defaultRows = Math.max(1, Math.min(20, Math.ceil(cap / defaultCols)));
    const alphabet = 'ABCDEFGHIJKLMNOPQRST';
    const defaultVip = [];
    for (let i = Math.floor(defaultRows * 0.4); i < Math.max(1, defaultRows - 1); i++) defaultVip.push(alphabet[i]);

    const seatMapHtml = sortedRows.length
      ? `<div class="admin-seatmap-stage" data-seatmap-stage>
          <div class="admin-seatmap-screen">
            <div class="admin-seatmap-screen__arc"></div>
            <span>MÀN HÌNH — ${esc(activeRoom.name)} (${esc(activeRoom.type)})</span>
          </div>
          <p class="admin-seatmap-tip">Kéo chuột để bôi nhiều ghế một lúc · Bấm vào chữ cái hàng (A, B, C…) để chọn hoặc áp dụng nguyên hàng</p>
          <div class="admin-seatmap-scroll">
            <div class="admin-seatmap-rows">
              ${sortedRows.map(([rowLabel, rowSeats]) => {
                rowSeats.sort((a, b) => Number(a.number || 0) - Number(b.number || 0));
                return `<div class="admin-seatmap-row">
                  <button type="button" class="admin-seatmap-row__label" data-row-pick="${esc(rowLabel)}" title="Chọn / áp dụng nguyên hàng ${esc(rowLabel)}">${esc(rowLabel)}</button>
                  <div class="admin-seatmap-row__seats">
                    ${rowSeats.map((s, idx) => {
                      const prev = rowSeats[idx - 1];
                      const next = rowSeats[idx + 1];
                      const isPairLeft = s.type === 'SWEETBOX' && next && String(s.pair_id) === String(next.id);
                      const isPairRight = s.type === 'SWEETBOX' && prev && String(s.pair_id) === String(prev.id);
                      const cls = [
                        'admin-seat-btn',
                        !s.active ? 'is-maintenance' : s.type === 'VIP' ? 'is-vip' : s.type === 'SWEETBOX' ? 'is-sweetbox' : '',
                        isPairLeft ? 'is-sweetbox-left' : '',
                        isPairRight ? 'is-sweetbox-right' : '',
                        selectedSeatIds.has(String(s.id)) ? 'is-selected' : ''
                      ].filter(Boolean).join(' ');
                      const tip = `${s.name} · ${enumLabels[s.type] || s.type} · ${s.active ? 'Đang hoạt động' : 'Đang bảo trì'} (Mã #${s.id})`;
                      return `<button type="button" class="${cls}" data-seat-cell="${esc(s.id)}" data-seat-row="${esc(rowLabel)}" title="${esc(tip)}" aria-label="${esc(tip)}">${esc(s.name)}</button>`;
                    }).join('')}
                  </div>
                  <button type="button" class="admin-seatmap-row__label" data-row-pick="${esc(rowLabel)}" title="Chọn / áp dụng nguyên hàng ${esc(rowLabel)}">${esc(rowLabel)}</button>
                </div>`;
              }).join('')}
            </div>
          </div>
          <div class="admin-seat-legend">
            <span class="admin-seat-legend__item"><i class="admin-seat-swatch"></i>Thường (${number(regularCount)})</span>
            <span class="admin-seat-legend__item"><i class="admin-seat-swatch admin-seat-swatch--vip"></i>VIP (${number(vipCount)})</span>
            <span class="admin-seat-legend__item"><i class="admin-seat-swatch admin-seat-swatch--sweetbox"></i>Sweetbox (${number(sweetboxCount)})</span>
            <span class="admin-seat-legend__item"><i class="admin-seat-swatch admin-seat-swatch--maintenance"></i>Bảo trì (${number(maintCount)})</span>
          </div>
        </div>`
      : `<div class="admin-empty mb-4">
          <strong>Phòng "${esc(activeRoom.name)}" hiện chưa có ghế nào (0 / ${number(cap)} ghế)</strong>
          <span>Dùng khung "Tạo sơ đồ ghế tự động" ngay bên dưới để sinh đủ ${number(cap)} ghế chỉ với 1 bấm!</span>
        </div>`;

    const selSeats = [...selectedSeatIds].map(id => byId.get(id)).filter(Boolean);
    const selPreviewNames = selSeats.slice(0, 6).map(s => s.name).join(', ') + (selSeats.length > 6 ? ` (+${selSeats.length - 6})` : '');
    const inspectorHtml = selSeats.length
      ? `<div class="admin-seat-inspector" id="seat-inspector">
          <div class="admin-seat-inspector__info">
            <strong class="font-mono text-sm">Đang chọn ${number(selSeats.length)} ghế:</strong>
            <span class="font-mono text-xs text-light-primary">${esc(selPreviewNames)}</span>
            ${selSeats.length === 1 ? `${badge(selSeats[0].type)} ${badge(selSeats[0].active)}` : ''}
          </div>
          <div class="admin-seat-inspector__actions">
            <button type="button" class="admin-btn-xs" data-batch-type="THUONG">Đặt Thường</button>
            <button type="button" class="admin-btn-xs" data-batch-type="VIP">Đặt VIP</button>
            <button type="button" class="admin-btn-xs" data-batch-type="SWEETBOX">Đặt Sweetbox</button>
            <button type="button" class="admin-btn-xs" data-batch-active="false">Chuyển bảo trì</button>
            <button type="button" class="admin-btn-xs" data-batch-active="true">Mở hoạt động</button>
            <button type="button" class="admin-btn-xs admin-btn-xs--danger" data-batch-delete>Xóa ${number(selSeats.length)} ghế</button>
            <button type="button" class="admin-btn-xs" data-clear-selection>Bỏ chọn</button>
          </div>
        </div>`
      : '';

    const paintBarHtml = sortedRows.length
      ? `<div class="admin-paint-bar" role="group" aria-label="Chế độ tương tác sơ đồ ghế">
          <span class="admin-paint-bar__label">Khi bấm / kéo bôi ghế:</span>
          ${[
            ['inspect', 'Bôi chọn nhiều ghế'],
            ['toggle', 'Bật / Tắt bảo trì'],
            ['THUONG', 'Tô Thường'],
            ['VIP', 'Tô VIP'],
            ['SWEETBOX', 'Tô Sweetbox']
          ].map(([mode, lbl]) => `<button type="button" class="admin-paint-chip ${seatPaintMode === mode ? 'is-active' : ''}" data-paint-mode="${mode}">${lbl}</button>`).join('')}
          <span style="margin-left:auto;display:inline-flex;gap:0.35rem;flex-wrap:wrap">
            <button type="button" class="admin-btn-xs" data-select-all-seats>Chọn tất cả (${number(totalCount)})</button>
            <button type="button" class="admin-btn-xs" data-clear-selection data-clear-selection-top ${selSeats.length ? '' : 'hidden'}>Bỏ chọn (${number(selSeats.length)})</button>
          </span>
        </div>`
      : '';

    const bulkFormHtml = `<details class="admin-create" ${!sortedRows.length ? 'open' : ''}>
      <summary><span class="material-symbols-outlined text-title-md" aria-hidden="true">grid_view</span> Tạo sơ đồ ghế tự động (Hàng × Cột)</summary>
      <form id="bulk-seats-form">
        <div class="admin-form-grid">
          <label>Số hàng (A → ${alphabet[defaultRows - 1] || 'G'})
            <input name="rows" type="number" min="1" max="20" value="${defaultRows}" required>
          </label>
          <label>Số ghế mỗi hàng
            <input name="cols" type="number" min="2" max="24" value="${defaultCols}" required>
          </label>
          <label>Các hàng VIP (ngăn cách dấu phẩy)
            <input name="vip_rows" type="text" value="${esc(defaultVip.join(','))}" placeholder="VD: D,E,F">
          </label>
          <label class="admin-form-check">
            <input name="sweetbox_last_row" type="checkbox" ${defaultRows >= 4 && defaultCols % 2 === 0 ? 'checked' : ''}>
            <span>Hàng cuối là ghế đôi Sweetbox</span>
          </label>
        </div>
        <div class="admin-form-footer">
          <span id="bulk-preview" class="admin-form-hint">Sẽ tạo tối đa ${defaultRows * defaultCols} ghế (Hàng A–${alphabet[defaultRows - 1] || 'G'}, ${defaultCols} ghế/hàng). Ghế đã tồn tại sẽ được giữ nguyên.</span>
          <button type="submit" class="admin-btn-primary">Tạo sơ đồ ghế ngay</button>
        </div>
      </form>
    </details>`;

    const addSingleHtml = `<details class="admin-create">
      <summary><span class="material-symbols-outlined text-title-md" aria-hidden="true">add_circle</span> Thêm lẻ 1 ghế</summary>
      <form id="create-seat">
        <input type="hidden" name="room" value="${esc(roomId)}">
        <div class="admin-form-grid">
          <label>Hàng ghế (chữ cái A–T)
            <select name="row" required>${alphabet.split('').map(ch => `<option value="${ch}">${ch}</option>`).join('')}</select>
          </label>
          <label>Số ghế (1–99)
            <input name="number" type="number" min="1" max="99" value="1" required>
          </label>
          <label>Loại ghế
            <select name="type">
              <option value="THUONG">Thường</option>
              <option value="VIP">VIP</option>
              <option value="SWEETBOX">Ghế đôi (Sweetbox)</option>
            </select>
          </label>
        </div>
        <div class="admin-form-footer">
          <span class="admin-form-hint">Nếu sức chứa phòng đã đầy, hãy tăng sức chứa trong mục Phòng chiếu hoặc dùng "Tạo sơ đồ tự động".</span>
          <button type="submit" class="admin-btn-primary">Thêm ghế</button>
        </div>
      </form>
    </details>`;

    const toolbarHtml = `<div class="admin-seat-toolbar">
      <div class="admin-seat-toolbar__left">
        <button id="back-rooms" type="button" class="admin-btn-ghost">← Danh sách phòng</button>
        <select id="room-picker" aria-label="Chọn phòng chiếu" class="admin-select-xs" style="min-height:40px;padding:0 0.75rem;font-size:0.86rem;font-weight:600">
          ${availableRooms.map(r => `<option value="${esc(r.id)}" ${String(r.id) === roomId ? 'selected' : ''}>${esc(r.name)} · ${esc(r.type)} (${number(r.total_seats ?? r.seats)}/${number(r.capacity)} ghế)</option>`).join('')}
        </select>
      </div>
      <div class="admin-seat-toolbar__right">
        <button type="button" class="admin-btn-xs ${seatViewMode === 'map' ? 'admin-btn-xs--primary' : ''}" data-seat-view="map">Sơ đồ trực quan</button>
        <button type="button" class="admin-btn-xs ${seatViewMode === 'table' ? 'admin-btn-xs--primary' : ''}" data-seat-view="table">Danh sách bảng</button>
      </div>
    </div>`;

    const statsHtml = `<div class="admin-seat-stats">
      <div class="admin-seat-stat"><span>Ghế đã tạo / Sức chứa</span><strong>${number(totalCount)} / ${number(cap)}</strong></div>
      <div class="admin-seat-stat"><span>Ghế Thường</span><strong>${number(regularCount)}</strong></div>
      <div class="admin-seat-stat"><span>Ghế VIP</span><strong>${number(vipCount)}</strong></div>
      <div class="admin-seat-stat"><span>Ghế Sweetbox</span><strong>${number(sweetboxCount)}</strong></div>
      <div class="admin-seat-stat"><span>Đang bảo trì</span><strong style="color:${maintCount ? 'var(--admin-danger)' : 'inherit'}">${number(maintCount)}</strong></div>
    </div>`;

    const syncSelectionUI = () => {
      const selSeatsNow = [...selectedSeatIds].map(id => byId.get(id)).filter(Boolean);
      const preview = selSeatsNow.slice(0, 6).map(s => s.name).join(', ') + (selSeatsNow.length > 6 ? ` (+${selSeatsNow.length - 6})` : '');
      target.querySelectorAll('[data-seat-cell]').forEach(b => {
        b.classList.toggle('is-selected', selectedSeatIds.has(b.dataset.seatCell));
      });
      const host = target.querySelector('#seat-inspector-host');
      if (host) {
        host.innerHTML = selSeatsNow.length
          ? `<div class="admin-seat-inspector" id="seat-inspector">
              <div class="admin-seat-inspector__info">
                <strong class="font-mono text-sm">Đang chọn ${number(selSeatsNow.length)} ghế:</strong>
                <span class="font-mono text-xs text-light-primary">${esc(preview)}</span>
                ${selSeatsNow.length === 1 ? `${badge(selSeatsNow[0].type)} ${badge(selSeatsNow[0].active)}` : ''}
              </div>
              <div class="admin-seat-inspector__actions">
                <button type="button" class="admin-btn-xs" data-batch-type="THUONG">Đặt Thường</button>
                <button type="button" class="admin-btn-xs" data-batch-type="VIP">Đặt VIP</button>
                <button type="button" class="admin-btn-xs" data-batch-type="SWEETBOX">Đặt Sweetbox</button>
                <button type="button" class="admin-btn-xs" data-batch-active="false">Chuyển bảo trì</button>
                <button type="button" class="admin-btn-xs" data-batch-active="true">Mở hoạt động</button>
                <button type="button" class="admin-btn-xs admin-btn-xs--danger" data-batch-delete>Xóa ${number(selSeatsNow.length)} ghế</button>
                <button type="button" class="admin-btn-xs" data-clear-selection>Bỏ chọn</button>
              </div>
            </div>`
          : '';
        if (selSeatsNow.length) {
          const ids = selSeatsNow.map(s => String(s.id));
          host.querySelectorAll('[data-batch-type]').forEach(b => b.onclick = () =>
            applyBatchUpdate(ids, { type: b.dataset.batchType }, `đổi sang loại ${enumLabels[b.dataset.batchType]}`)
          );
          host.querySelectorAll('[data-batch-active]').forEach(b => b.onclick = () => {
            const nextActive = b.dataset.batchActive === 'true';
            return applyBatchUpdate(ids, { active: nextActive }, nextActive ? 'mở hoạt động' : 'chuyển bảo trì');
          });
          host.querySelector('[data-batch-delete]')?.addEventListener('click', async () => {
            if (!(await openConfirmModal('Xóa nhiều ghế', `Xóa ${ids.length} ghế đã chọn (${preview}) khỏi ${activeRoom.name}?`, { danger: true, confirmLabel: `Xóa ${ids.length} ghế` }))) return;
            try {
              const res = await api('/manager/admin/seats-batch', { method: 'DELETE', body: JSON.stringify({ ids }) });
              selectedSeatIds.clear();
              const extra = res.skipped ? ` (${res.skipped} ghế đã có lịch sử vé/suất được giữ lại)` : '';
              setNotice(`Đã xóa ${res.deleted} ghế${extra}.`, 'success');
              await renderSeatsView(target, roomId);
            } catch (e) { setNotice(e.message, 'error'); }
          });
          host.querySelector('[data-clear-selection]')?.addEventListener('click', () => {
            selectedSeatIds.clear();
            syncSelectionUI();
          });
        }
      }
      const clearTopBtn = target.querySelector('[data-clear-selection-top]');
      if (clearTopBtn) {
        clearTopBtn.hidden = selSeatsNow.length === 0;
        clearTopBtn.textContent = `Bỏ chọn (${number(selSeatsNow.length)})`;
      }
    };

    target.innerHTML = box(
      `Sơ đồ ghế — ${esc(activeRoom.name)}`,
      toolbarHtml +
      statsHtml +
      (seatViewMode === 'map' ? paintBarHtml + `<div id="seat-inspector-host"></div>` + seatMapHtml : table(seats, 'seats')) +
      bulkFormHtml +
      addSingleHtml,
      badge(activeRoom.active)
    );

    if (seatViewMode === 'table') window.AdminUI?.attachDataTable(target);

    const applyBatchUpdate = async (ids, payload, labelDesc) => {
      if (!ids.length) return;
      try {
        const res = await api('/manager/admin/seats-batch', {
          method: 'PATCH',
          body: JSON.stringify({ ids, ...payload })
        });
        const extra = res.skipped ? ` (${res.skipped} ghế đang có vé được giữ nguyên)` : '';
        setNotice(`Đã ${labelDesc} cho ${res.updated} ghế${extra}.`, 'success');
        window.XiTrumUI?.toast?.(`Đã cập nhật ${res.updated} ghế.`, 'success');
        await renderSeatsView(target, roomId);
      } catch (e) {
        setNotice(e.message, 'error');
      }
    };

    const applyPaintToIds = async (ids, additive = false) => {
      if (!ids.length) return;
      if (seatPaintMode === 'inspect') {
        if (!additive) selectedSeatIds = new Set(ids);
        else ids.forEach(id => selectedSeatIds.add(id));
        syncSelectionUI();
        return;
      }
      if (seatPaintMode === 'toggle') {
        const first = byId.get(String(ids[0]));
        const nextActive = first ? !first.active : false;
        await applyBatchUpdate(ids, { active: nextActive }, nextActive ? 'mở hoạt động' : 'chuyển bảo trì');
        return;
      }
      await applyBatchUpdate(ids, { type: seatPaintMode }, `đổi sang loại ${enumLabels[seatPaintMode]}`);
    };

    target.querySelector('#back-rooms').onclick = () => { selectedSeatIds.clear(); load('rooms'); };
    target.querySelector('#room-picker').onchange = ev => { selectedSeatIds.clear(); renderSeatsView(target, ev.target.value); };
    target.querySelectorAll('[data-seat-view]').forEach(b => b.onclick = () => {
      seatViewMode = b.dataset.seatView;
      renderSeatsView(target, roomId);
    });
    target.querySelectorAll('[data-paint-mode]').forEach(b => b.onclick = () => {
      seatPaintMode = b.dataset.paintMode;
      target.querySelectorAll('[data-paint-mode]').forEach(x => x.classList.toggle('is-active', x.dataset.paintMode === seatPaintMode));
    });
    target.querySelector('[data-select-all-seats]')?.addEventListener('click', () => {
      seatPaintMode = 'inspect';
      target.querySelectorAll('[data-paint-mode]').forEach(x => x.classList.toggle('is-active', x.dataset.paintMode === 'inspect'));
      selectedSeatIds = new Set(seats.map(s => String(s.id)));
      syncSelectionUI();
    });
    target.querySelectorAll('[data-clear-selection]').forEach(b => b.onclick = () => {
      selectedSeatIds.clear();
      syncSelectionUI();
    });

    // Click row label (A, B, C...) -> select or paint entire row
    target.querySelectorAll('[data-row-pick]').forEach(btn => btn.onclick = async () => {
      const rLabel = btn.dataset.rowPick;
      const rowIds = seats.filter(s => (s.row || String(s.name || '').replace(/[0-9]+$/, '')) === rLabel).map(s => String(s.id));
      if (!rowIds.length) return;
      if (seatPaintMode === 'inspect') {
        const allSelected = rowIds.every(id => selectedSeatIds.has(id));
        if (allSelected) rowIds.forEach(id => selectedSeatIds.delete(id));
        else rowIds.forEach(id => selectedSeatIds.add(id));
        syncSelectionUI();
      } else {
        await applyPaintToIds(rowIds);
      }
    });

    // Marquee rubber-band drag-to-select / drag-to-paint on the seatmap stage
    const stage = target.querySelector('[data-seatmap-stage]');
    if (stage) {
      let dragStart = null;
      let marquee = null;
      let previewIds = [];
      let dragged = false;
      const seatBtns = [...stage.querySelectorAll('[data-seat-cell]')];

      const clearPreview = () => {
        seatBtns.forEach(b => b.classList.remove('is-drag-preview'));
        marquee?.remove();
        marquee = null;
        stage.classList.remove('is-dragging');
      };

      const onMove = ev => {
        if (!dragStart) return;
        const dx = ev.clientX - dragStart.x;
        const dy = ev.clientY - dragStart.y;
        if (!dragged && Math.hypot(dx, dy) < 6) return;
        dragged = true;
        stage.classList.add('is-dragging');
        if (!marquee) {
          marquee = document.createElement('div');
          marquee.className = 'admin-seatmap-marquee';
          document.body.appendChild(marquee);
        }
        const left = Math.min(dragStart.x, ev.clientX);
        const top = Math.min(dragStart.y, ev.clientY);
        const width = Math.abs(dx);
        const height = Math.abs(dy);
        marquee.style.left = left + 'px';
        marquee.style.top = top + 'px';
        marquee.style.width = width + 'px';
        marquee.style.height = height + 'px';
        const right = left + width;
        const bottom = top + height;
        previewIds = [];
        for (const b of seatBtns) {
          const r = b.getBoundingClientRect();
          const hit = !(r.right < left || r.left > right || r.bottom < top || r.top > bottom);
          b.classList.toggle('is-drag-preview', hit);
          if (hit) previewIds.push(b.dataset.seatCell);
        }
      };

      const onUp = async ev => {
        if (!dragStart) return;
        const wasDragged = dragged;
        const hitIds = previewIds.slice();
        const startTarget = dragStart.target;
        const additive = ev.shiftKey || ev.ctrlKey || ev.metaKey;
        dragStart = null;
        dragged = false;
        previewIds = [];
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
        document.removeEventListener('pointercancel', onUp);
        clearPreview();

        if (wasDragged) {
          if (hitIds.length) await applyPaintToIds(hitIds, additive);
          return;
        }
        const seatBtn = startTarget?.closest?.('[data-seat-cell]');
        if (!seatBtn) return;
        const sid = seatBtn.dataset.seatCell;
        if (seatPaintMode === 'inspect') {
          if (selectedSeatIds.has(sid)) selectedSeatIds.delete(sid);
          else selectedSeatIds.add(sid);
          syncSelectionUI();
        } else {
          await applyPaintToIds([sid]);
        }
      };

      stage.addEventListener('pointerdown', ev => {
        if (ev.button !== 0) return;
        if (ev.target.closest('[data-row-pick]')) return;
        dragStart = { x: ev.clientX, y: ev.clientY, target: ev.target };
        dragged = false;
        previewIds = [];
        document.addEventListener('pointermove', onMove);
        document.addEventListener('pointerup', onUp);
        document.addEventListener('pointercancel', onUp);
      });
    }

    if (seatViewMode === 'map') syncSelectionUI();

    // Table view row actions
    target.querySelectorAll('[data-save-seat]').forEach(b => b.onclick = async () => {
      const sid = b.dataset.saveSeat;
      const activeSel = target.querySelector(`[data-seat-active="${sid}"]`);
      const typeSel = target.querySelector(`[data-seat-type="${sid}"]`);
      try {
        await api('/manager/admin/seats', { method: 'PATCH', body: JSON.stringify({ id: sid, active: activeSel.value === 'true', type: typeSel.value }) });
        setNotice('Đã cập nhật ghế.', 'success');
        await renderSeatsView(target, roomId);
      } catch (e) { setNotice(e.message, 'error'); }
    });
    target.querySelectorAll('[data-delete-seat]').forEach(b => b.onclick = async () => {
      const sid = b.dataset.deleteSeat;
      if (!(await openConfirmModal('Xóa ghế', 'Bạn có chắc muốn xóa ghế này khỏi sơ đồ?', { danger: true, confirmLabel: 'Xóa ghế' }))) return;
      try {
        await api('/manager/admin/seats', { method: 'DELETE', body: JSON.stringify({ id: sid }) });
        setNotice('Đã xóa ghế.', 'success');
        await renderSeatsView(target, roomId);
      } catch (e) { setNotice(e.message, 'error'); }
    });

    // Bulk generate form
    const bulkForm = target.querySelector('#bulk-seats-form');
    if (bulkForm) {
      const updatePreview = () => {
        const r = Math.max(1, Math.min(20, Number(bulkForm.elements.namedItem('rows').value) || 1));
        const c = Math.max(2, Math.min(24, Number(bulkForm.elements.namedItem('cols').value) || 2));
        const el = bulkForm.querySelector('#bulk-preview');
        if (el) el.textContent = `Sẽ tạo tối đa ${r * c} ghế (Hàng A–${alphabet[r - 1] || 'T'}, ${c} ghế/hàng). Ghế đã tồn tại sẽ được giữ nguyên.`;
      };
      bulkForm.addEventListener('input', updatePreview);
      bulkForm.onsubmit = async ev => {
        ev.preventDefault();
        const fd = new FormData(bulkForm);
        const vipRows = String(fd.get('vip_rows') || '').split(/[,\s]+/).map(x => x.trim().toUpperCase()).filter(Boolean);
        try {
          const res = await api('/manager/admin/seats-bulk', {
            method: 'POST',
            body: JSON.stringify({
              room: roomId,
              rows: Number(fd.get('rows')),
              cols: Number(fd.get('cols')),
              vip_rows: vipRows,
              sweetbox_last_row: bulkForm.elements.namedItem('sweetbox_last_row').checked
            })
          });
          setNotice(`Đã tạo thêm ${res.created} ghế (tổng ${res.total} ghế, sức chứa ${res.capacity}).`, 'success');
          window.XiTrumUI?.toast?.(`Đã tạo sơ đồ ${res.total} ghế.`, 'success');
          await renderSeatsView(target, roomId);
        } catch (e) {
          setNotice(e.message, 'error');
        }
      };
    }

    // Add single seat form
    const singleForm = target.querySelector('#create-seat');
    if (singleForm) {
      singleForm.onsubmit = async ev => {
        ev.preventDefault();
        const fd = new FormData(singleForm);
        try {
          const created = await api('/manager/admin/seats', {
            method: 'POST',
            body: JSON.stringify({
              room: roomId,
              row: String(fd.get('row') || '').toUpperCase(),
              number: Number(fd.get('number')),
              type: String(fd.get('type') || 'THUONG')
            })
          });
          setNotice(`Đã thêm ghế ${created.name || '#' + created.id}.`, 'success');
          await renderSeatsView(target, roomId);
        } catch (e) {
          setNotice(e.message, 'error');
        }
      };
    }
  }

  async function load(tab, selectedRoom) {
    const target = root.querySelector('#content');
    target.innerHTML = '<div class="admin-loading" role="status"><span></span><span></span><span></span><span></span><b>Đang tải dữ liệu…</b></div>';
    try {
      if (tab === 'home') {
        const [movies, rooms, screenings, promotions, queue] = await Promise.all([
          api('/manager/admin/movies'),
          api('/manager/admin/rooms'),
          api('/manager/admin/screenings'),
          api('/manager/admin/promotions'),
          api('/manager/queue')
        ]);
        const pending = (queue.requests || []).filter(x => x.status === 'CHO_DUYET').length;
        const openComplaints = (queue.complaints || []).filter(x => ['CHO_XU_LY', 'DANG_XU_LY'].includes(x.status)).length;
        const openRefunds = (queue.refunds || []).filter(x => ['REQUESTED', 'PROCESSING', 'FAILED'].includes(x.status)).length;
        const future = screenings.filter(x => Date.parse(x.starts) > Date.now() && x.status !== 'DA_HUY');
        const upcoming = future.sort((a, b) => Date.parse(a.starts) - Date.parse(b.starts)).slice(0, 6);
        const kpiCards = [
          ['Phim trong danh mục', movies.length, 'phim.html', 'movie', 'Quản lý danh mục'],
          ['Phòng đang hoạt động', rooms.filter(x => x.active).length, 'phong-chieu.html', 'weekend', `${rooms.length} tổng phòng`],
          ['Suất chiếu sắp tới', future.length, 'lich-chieu.html', 'calendar_month', 'Xem lịch chiếu'],
          ['Khuyến mãi đang chạy', promotions.filter(x => x.status === 'DANG_CHAY').length, 'khuyen-mai.html', 'confirmation_number', `${promotions.length} mã ưu đãi`]
        ];
        target.innerHTML = `<section class="grid sm:grid-cols-2 xl:grid-cols-4 gap-3 mb-4">${kpiCards.map(([label, value, href, icon, hint]) => `<a class="admin-kpi-link" href="${href}"><div><div class="text-xs font-semibold text-light-on-surface-variant">${label}</div><div class="font-headline text-2xl font-bold mt-1 tabular-nums">${number(value)}</div><div class="text-xs text-light-primary mt-1 font-medium">${hint} →</div></div><span class="admin-kpi-link__icon"><span class="material-symbols-outlined" aria-hidden="true">${icon}</span></span></a>`).join('')}</section>` +
          box('Việc cần xử lý', `<div class="admin-action-grid"><a class="admin-action-card admin-action-card--amber" href="khieu-nai.html?queue=pending&amp;section=request#request"><span>Yêu cầu hủy / đổi suất</span><strong>${number(pending)}</strong><small>Chờ quản lý duyệt</small></a><a class="admin-action-card admin-action-card--blue" href="khieu-nai.html?queue=pending&amp;section=refund#refund"><span>Khoản hoàn</span><strong>${number(openRefunds)}</strong><small>Cần theo dõi</small></a><a class="admin-action-card admin-action-card--rose" href="khieu-nai.html?queue=pending&amp;section=complaint#complaint"><span>Khiếu nại</span><strong>${number(openComplaints)}</strong><small>Đang mở</small></a></div>`) +
          box('Suất chiếu theo phòng', roomCountChart(future, rooms)) +
          box('Suất chiếu sắp tới', upcoming.length ? `<div class="admin-table-wrap"><table><thead><tr><th>Phim</th><th>Phòng</th><th>Định dạng</th><th>Bắt đầu</th><th>Trạng thái</th></tr></thead><tbody>${upcoming.map(x => `<tr><td>${esc(x.movie)}</td><td>${esc(x.room_name || x.room)}</td><td>${esc(x.format)}</td><td class="whitespace-nowrap font-mono">${esc(formatDateTime(x.starts))}</td><td>${badge(x.status)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="text-sm text-light-on-surface-variant">Chưa có suất chiếu sắp tới.</p>');
        return;
      }

      if (tab === 'complaints') { await loadComplaints(target); return; }
      if (tab === 'seats') { await renderSeatsView(target, selectedRoom); return; }

      if (tab === 'revenue') {
        const today = vietnamDateInput(), month = `${today.slice(0, 8)}01`;
        const [revMovies, revFormats] = await Promise.all([
          api('/manager/admin/movies').catch(() => []),
          api('/manager/admin/formats').catch(() => [])
        ]);
        const movieOpts = `<option value="">Tất cả phim</option>${revMovies.map(m => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('')}`;
        const formatOpts = `<option value="">Tất cả định dạng</option>${revFormats.map(f => `<option value="${esc(f.id)}">${esc(f.name || f.code || ('Định dạng #' + f.id))}</option>`).join('')}`;
        target.innerHTML = box('Báo cáo doanh thu', `<form id="report" class="admin-revenue-form"><label>Từ ngày<input type="text" name="from" inputmode="numeric" autocomplete="off" placeholder="DD/MM/YYYY" pattern="[0-9]{2}/[0-9]{2}/[0-9]{4}" value="${displayVietnamDate(month)}" required></label><label>Đến ngày<input type="text" name="to" inputmode="numeric" autocomplete="off" placeholder="DD/MM/YYYY" pattern="[0-9]{2}/[0-9]{2}/[0-9]{4}" value="${displayVietnamDate(today)}" required></label><label>Lọc theo phim<select name="movie">${movieOpts}</select></label><label>Định dạng chiếu<select name="format">${formatOpts}</select></label><button class="admin-btn-primary">Xem báo cáo</button><span id="date-format-hint" class="admin-date-hint">Nhập ngày theo định dạng DD/MM/YYYY, có thể lọc nhanh theo phim hoặc định dạng.</span></form><div id="report-result" class="mt-4"></div>`);
        target.querySelector('#report').onsubmit = async ev => {
          ev.preventDefault();
          const submitBtn = ev.currentTarget.querySelector('button[type="submit"], button:not([type])');
          const f = new FormData(ev.currentTarget), q = new URLSearchParams();
          const from = parseVietnamDate(String(f.get('from') || '')), to = parseVietnamDate(String(f.get('to') || ''));
          if (!from || !to) { setNotice('Ngày cần theo định dạng DD/MM/YYYY.', 'error'); return; }
          if (from > to) { setNotice('Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.', 'error'); return; }
          q.set('from', from); q.set('to', to);
          for (const k of ['movie', 'format']) if (f.get(k)) q.set(k, f.get(k));
          try {
            const { r, daily } = await runFeedback(submitBtn, async () => {
              const res = await api('/manager/revenue?' + q);
              const d = await loadDailyTrend(res, from, to);
              return { r: res, daily: d };
            }, { minDelay: 240, loadingText: 'Đang tải...' });
            const rows = r.rows || [];
            const totals = rows.reduce((a, x) => ({ tickets: a.tickets + Number(x.ve_ban || 0), refund: a.refund + Number(x.hoan_tien || 0), net: a.net + Number(x.dt_thuan || 0) }), { tickets: 0, refund: 0, net: 0 });
            const resultEl = target.querySelector('#report-result');
            resultEl.innerHTML = `<div class="admin-kpi-grid admin-kpi-grid--revenue"><article><span>Tổng vé</span><b>${number(totals.tickets)}</b></article><article><span>Tỷ lệ lấp đầy TB</span><b>${rows.length ? number(Math.round(rows.reduce((a, x) => a + Number(x.ty_le_lap_day || 0), 0) / rows.length * 10) / 10) : '0'}%</b></article><article><span>Tổng hoàn tiền</span><b>${money(totals.refund)}</b></article><article><span>Doanh thu thuần</span><b>${money(totals.net)}</b></article></div>${revenueCharts(rows, daily)}<div class="admin-revenue-result">${table(rows, null, true)}</div>`;
            window.XiTrumUI?.enter?.(resultEl);
            const toolbar = target.querySelector('.admin-table-controls');
            if (toolbar) {
              const exp = document.createElement('button'); exp.type = 'button'; exp.id = 'export-csv'; exp.textContent = 'Xuất CSV'; exp.onclick = () => exportCSV(rows); toolbar.append(exp);
              const clear = document.createElement('button'); clear.type = 'button'; clear.id = 'clear-chart-filter'; clear.textContent = 'Xóa lọc biểu đồ'; clear.hidden = true;
              clear.onclick = () => { const search = toolbar.querySelector('[data-table-search]'); search.value = ''; search.dispatchEvent(new Event('input', { bubbles: true })); clear.hidden = true; };
              toolbar.append(clear);
            }
            target.querySelector('.admin-chart-grid')?.addEventListener('click', event => {
              const mark = event.target.closest('[data-movie-filter]');
              if (!mark) return;
              const search = target.querySelector('.admin-table-controls [data-table-search]'), clear = target.querySelector('#clear-chart-filter');
              search.value = mark.dataset.movieTitle || ''; search.dispatchEvent(new Event('input', { bubbles: true }));
              clear.hidden = false;
            });
            window.AdminUI?.attachDataTable(target);
          } catch (e) { setNotice(e.message, 'error'); }
        };
        target.querySelector('#report').requestSubmit();
        return;
      }

      const [rawRows, cinemas] = await Promise.all([
        api('/manager/admin/' + tab + (tab === 'movies' ? '?include_hidden=1' : '')),
        ['rooms', 'staff'].includes(tab) ? api('/manager/admin/cinemas').catch(() => []) : Promise.resolve([])
      ]);
      const rows = tab === 'movies'
        ? rawRows.map(r => (r.hidden || r.deleted_at) ? { ...r, hidden: true, _origStatus: r.status, status: 'DA_AN' } : { ...r, hidden: false })
        : rawRows;
      const schedules = tab === 'staff' ? await api('/manager/admin/schedules').catch(() => []) : [];
      const availableRooms = tab === 'screenings' ? await api('/manager/admin/rooms').catch(() => []) : [];
      const availableMovies = tab === 'screenings' ? await api('/manager/admin/movies').catch(() => []) : [];
      const availableFormats = tab === 'screenings' ? await api('/manager/admin/formats').catch(() => []) : [];
      const knownFormats = tab === 'screenings'
        ? (availableFormats.length ? availableFormats.map(f => [String(f.id), String(f.name || f.code || ('Định dạng #' + f.id))]) : [['1', 'IMAX 2D'], ['2', '2D Phụ đề'], ['3', '2D Lồng tiếng'], ['4', '2D'], ['5', '3D'], ['6', 'IMAX'], ['7', '4DX']])
        : [];

      const cinemaSelectHtml = (name = 'cinema') => cinemas.length
        ? `<select name="${name}" required>${cinemas.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select>`
        : `<input name="${name}" value="1" required inputmode="numeric">`;
      const movieSelectHtml = availableMovies.length
        ? `<select name="movie" required>${availableMovies.map(m => `<option value="${esc(m.id)}" data-minutes="${esc(m.minutes)}">${esc(m.name)} (${esc(m.minutes)}p)</option>`).join('')}</select>`
        : '<input name="movie" required inputmode="numeric" placeholder="VD: 1">';
      const roomSelectHtml = availableRooms.length
        ? `<select name="room" required>${availableRooms.filter(r => r.active).map(r => `<option value="${esc(r.id)}" data-room-type="${esc(r.type)}">${esc(r.name)} · ${esc(r.type)} (${esc(r.total_seats ?? r.seats)}/${esc(r.capacity)} ghế)</option>`).join('')}</select>`
        : '<input name="room" required inputmode="numeric" placeholder="VD: 1">';
      const formatSelectHtml = `<select name="format" required>${knownFormats.map(([id, name]) => `<option value="${esc(id)}">${esc(name)}</option>`).join('')}</select>`;

      // Default screening start time: next whole hour in VN time
      const nextHour = new Date(Math.ceil((Date.now() + 3600000) / 3600000) * 3600000);
      const firstMovieMin = Number(availableMovies[0]?.minutes || 120);
      const defaultStart = localInput(nextHour);
      const defaultEnd = localInput(new Date(nextHour.getTime() + firstMovieMin * 60000));
      const defaultClean = localInput(new Date(nextHour.getTime() + (firstMovieMin + 15) * 60000));

      let extra = '';
      let roomsViewMode = 'cards';
      if (tab === 'rooms') {
        const roomCardsHtml = rows.length
          ? `<div id="rooms-cards-view"><div class="admin-rooms-toolbar"><div class="admin-rooms-toolbar__left"><input type="search" id="rooms-card-search" placeholder="Tìm phòng chiếu…" aria-label="Tìm phòng chiếu"><select id="rooms-card-status" aria-label="Lọc trạng thái phòng"><option value="all">Tất cả (${rows.length})</option><option value="active">Đang hoạt động (${rows.filter(r => r.active).length})</option><option value="inactive">Tạm tắt (${rows.filter(r => !r.active).length})</option></select></div><div class="admin-rooms-toolbar__right"><button type="button" data-rooms-view="cards" class="admin-btn-xs admin-btn-xs--primary">Dạng thẻ</button><button type="button" data-rooms-view="table" class="admin-btn-xs">Dạng bảng</button></div></div><div class="admin-room-cards">${rows.map(r => {
            const totalS = Number(r.total_seats ?? r.seats ?? 0);
            const activeS = Number(r.seats ?? 0);
            const maintS = Number(r.maintenance_seats ?? 0);
            const cap = Math.max(1, Number(r.capacity || 1));
            const pct = Math.min(100, Math.round(totalS / cap * 100));
            const searchKey = [r.name, r.type, r.cinema_name].filter(Boolean).join(' ').toLocaleLowerCase('vi');
            return `<article class="admin-room-card ${totalS === 0 ? 'is-empty' : ''}" data-room-card data-room-active="${r.active ? 'active' : 'inactive'}" data-room-search="${esc(searchKey)}">
              <div class="admin-room-card__top">
                <div>
                  <h3 class="admin-room-card__title">${esc(r.name)}</h3>
                  <div class="admin-room-card__sub">${esc(r.cinema_name || 'Rạp #' + r.cinema)}</div>
                </div>
                <div class="flex items-center gap-1.5">${badge(r.type)}${badge(r.active)}</div>
              </div>
              <div class="admin-room-card__bar"><span style="width:${pct}%"></span></div>
              <div class="admin-room-card__stats">
                <span>Ghế: <strong>${number(activeS)}</strong> hoạt động / ${number(cap)} sức chứa</span>
                ${maintS > 0 ? `<span style="color:var(--admin-danger)">${number(maintS)} bảo trì</span>` : ''}
              </div>
              ${totalS === 0 ? `<div class="admin-room-card__warn">Chưa có sơ đồ ghế — bấm "Tạo sơ đồ ghế" để khởi tạo nhanh!</div>` : ''}
              <div class="admin-room-card__actions">
                <button type="button" data-config-seats="${esc(r.id)}" class="admin-btn-xs admin-btn-xs--primary">${totalS === 0 ? 'Tạo sơ đồ ghế' : 'Mở sơ đồ ghế'}</button>
                <button type="button" data-edit="rooms" data-id="${esc(r.id)}" class="admin-btn-xs">Sửa</button>
                <button type="button" data-active="rooms" data-id="${esc(r.id)}" data-value="${!r.active}" class="admin-btn-xs">${r.active ? 'Tắt' : 'Mở'}</button>
                <button type="button" data-delete-room="${esc(r.id)}" class="admin-btn-xs admin-btn-xs--danger">Xóa</button>
              </div>
            </article>`;
          }).join('')}</div></div>`
          : '';
        extra = `<details class="admin-create">
          <summary><span class="material-symbols-outlined text-title-md" aria-hidden="true">add_business</span> Thêm phòng chiếu mới</summary>
          <form id="create-room">
            <div class="admin-form-grid">
              <label>Rạp chiếu${cinemaSelectHtml('cinema')}</label>
              <label>Tên phòng<input name="name" required maxlength="30" placeholder="VD: Phòng 07"></label>
              <label>Loại phòng<select name="type"><option>2D</option><option>3D</option><option>IMAX</option><option>4DX</option><option>GOLD_CLASS</option></select></label>
              <label>Sức chứa (ghế)<input name="capacity" required type="number" min="10" max="400" value="70"></label>
            </div>
            <div class="admin-form-footer">
              <label class="admin-form-check"><input type="checkbox" name="auto_seats" checked><span>Tự động tạo sơ đồ ghế theo sức chứa (Thường + VIP + Sweetbox)</span></label>
              <button type="submit" class="admin-btn-primary">Thêm phòng chiếu</button>
            </div>
          </form>
        </details>${roomCardsHtml}`;
      } else if (tab === 'movies') {
        const totalM = rows.length;
        const hiddenM = rows.filter(r => r.hidden).length;
        const visibleM = totalM - hiddenM;
        extra = `<details class="admin-create">
          <summary><span class="material-symbols-outlined text-title-md" aria-hidden="true">movie_edit</span> Thêm phim mới</summary>
          <form id="create-movie">
            <div class="admin-form-grid">
              <label>Tên phim<input name="name" required maxlength="200" placeholder="VD: Người Nhện: Hành Trình Mới"></label>
              <label>Slug URL<input name="slug" required maxlength="200" placeholder="Tự động tạo từ tên phim"></label>
              <label>Thời lượng (phút)<input name="minutes" type="number" min="30" max="300" value="120" required></label>
              <label>Phân loại tuổi<select name="rating"><option>P</option><option>K</option><option value="T13" selected>T13</option><option>T16</option><option>T18</option></select></label>
              <label>Ngày khởi chiếu<input name="release_date" type="date" value="${vietnamDateInput()}" required></label>
              <label>Mô tả ngắn<input name="description" maxlength="5000" placeholder="Tóm tắt nội dung phim..."></label>
            </div>
            <div class="admin-form-footer">
              <span class="admin-form-hint">Phim mới tự động được liên kết đủ định dạng chiếu để tạo suất ngay.</span>
              <button type="submit" class="admin-btn-primary">Thêm phim</button>
            </div>
          </form>
        </details>
        <div class="admin-movie-visibility-bar" role="group" aria-label="Lọc phim hiển thị hoặc đã ẩn">
          <button type="button" class="admin-movie-vis-pill is-active" data-movie-vis="all" aria-pressed="true">Tất cả (${totalM})</button>
          <button type="button" class="admin-movie-vis-pill" data-movie-vis="visible" aria-pressed="false">Đang hiển thị (${visibleM})</button>
          <button type="button" class="admin-movie-vis-pill" data-movie-vis="hidden" aria-pressed="false">Đã ẩn (${hiddenM})</button>
        </div>`;
      } else if (tab === 'screenings') {
        extra = `<details class="admin-create">
          <summary><span class="material-symbols-outlined text-title-md" aria-hidden="true">calendar_add_on</span> Tạo suất chiếu mới</summary>
          <form id="create-screening">
            <div class="admin-form-grid">
              <label>Phim${movieSelectHtml}</label>
              <label>Phòng chiếu${roomSelectHtml}</label>
              <label>Định dạng${formatSelectHtml}</label>
              <label>Ngôn ngữ<select name="language"><option value="SUBTITLED">Phụ đề</option><option value="DUBBED">Lồng tiếng</option><option value="ORIGINAL">Nguyên bản</option></select></label>
              <label>Bắt đầu (giờ VN)<input name="starts" type="datetime-local" value="${defaultStart}" required></label>
              <label>Kết thúc phim<input name="ends" type="datetime-local" value="${defaultEnd}" required></label>
              <label>Dọn phòng xong<input name="clean_until" type="datetime-local" value="${defaultClean}" required></label>
              <label>Giá thường (đ)<input name="regular_price" type="number" min="1000" step="1000" value="85000" required></label>
              <label>Giá VIP (đ)<input name="vip_price" type="number" min="1000" step="1000" value="110000" required></label>
              <label>Giá Sweetbox (đ)<input name="sweetbox_price" type="number" min="1000" step="1000" value="220000" required></label>
            </div>
            <div class="admin-form-footer">
              <span class="admin-form-hint">Giờ kết thúc & dọn phòng (+15p) tự tính theo thời lượng phim.</span>
              <button type="submit" class="admin-btn-primary">Tạo suất chiếu</button>
            </div>
          </form>
        </details>`;
      } else if (tab === 'promotions') {
        const promoStart = localInput(new Date());
        const promoEnd = localInput(new Date(Date.now() + 30 * 86400000));
        extra = `<details class="admin-create">
          <summary><span class="material-symbols-outlined text-title-md" aria-hidden="true">local_activity</span> Tạo mã khuyến mãi mới</summary>
          <form id="create-promotion">
            <div class="admin-form-grid">
              <label>Mã ưu đãi<input name="code" required maxlength="30" placeholder="VD: XITRUM2026"></label>
              <label>Tên chương trình<input name="name" required maxlength="150" placeholder="VD: Ưu đãi cuối tuần"></label>
              <label>Loại giảm<select name="discount_type"><option value="SO_TIEN">Giảm số tiền (đ)</option><option value="PHAN_TRAM">Giảm phần trăm (%)</option><option value="DONG_GIA">Đồng giá (đ)</option></select></label>
              <label>Giá trị giảm<input name="discount_value" type="number" min="1" value="20000" required></label>
              <label>Giới hạn lượt<input name="usage_limit" type="number" min="1" value="100" required></label>
              <label>Bắt đầu<input name="starts" type="datetime-local" value="${promoStart}" required></label>
              <label>Kết thúc<input name="ends" type="datetime-local" value="${promoEnd}" required></label>
            </div>
            <div class="admin-form-footer">
              <span class="admin-form-hint">Nếu chọn Giảm phần trăm, giá trị từ 1–100%.</span>
              <button type="submit" class="admin-btn-primary">Tạo khuyến mãi</button>
            </div>
          </form>
        </details>`;
      } else if (tab === 'staff') {
        extra = `<details class="admin-create">
          <summary><span class="material-symbols-outlined text-title-md" aria-hidden="true">person_add</span> Tạo tài khoản nhân viên</summary>
          <form id="create-staff" autocomplete="off">
            <div class="admin-form-grid">
              <label>Họ tên<input name="name" required maxlength="100" autocomplete="off" placeholder="Nguyễn Văn A"></label>
              <label>Email<input name="email" type="email" autocomplete="off" placeholder="ten@xitrum.vn" required></label>
              <label>Số điện thoại<input name="phone" type="tel" autocomplete="off" placeholder="0901234567"></label>
              <label>Mật khẩu tạm (≥10 ký tự)<input name="password" type="password" minlength="10" autocomplete="new-password" required placeholder="Tối thiểu 10 ký tự"></label>
              <label>Vai trò<select name="role"><option value="NHAN_VIEN_BAN_VE">Nhân viên bán vé</option><option value="QUAN_LY_CA">Quản lý ca (Trưởng ca)</option></select></label>
              <label>Rạp được phân công${cinemaSelectHtml('cinema')}</label>
            </div>
            <div class="admin-form-footer">
              <span class="admin-form-hint">Có thể chọn vai trò Nhân viên bán vé hoặc Quản lý ca ngay khi tạo tài khoản.</span>
              <button type="submit" class="admin-btn-primary">Tạo tài khoản nhân viên</button>
            </div>
          </form>
        </details>`;
      }

      const screeningCinema = tab === 'screenings' && rows.length && new Set(rows.map(r => r.cinema).filter(v => v != null && v !== '')).size === 1
        ? rows.find(r => r.cinema != null && r.cinema !== '').cinema : null;
      const shiftLbl = { SANG: 'Ca Sáng', CHIEU: 'Ca Chiều', TOI: 'Ca Tối' };
      const posLbl = { QUAY_VE: 'Quầy vé', BAP_NUOC: 'Bắp nước', SOAT_VE: 'Soát vé', TRUONG_CA: 'Trưởng ca' };

      const scheduleSection = tab === 'staff'
        ? box('Xếp lịch trực nhân viên', `<details class="admin-create">
            <summary><span class="material-symbols-outlined text-title-md" aria-hidden="true">event_available</span> Xếp ca trực mới</summary>
            <form id="create-schedule">
              <div class="admin-form-grid">
                <label>Nhân viên<select name="staff_id" required>${rows.map(s => `<option value="${esc(s.id)}">${esc(s.name)} (${esc(s.role === 'QUAN_LY_CA' ? 'Trưởng ca' : 'NV Bán vé')})</option>`).join('')}</select></label>
                <label>Rạp trực${cinemaSelectHtml('cinema')}</label>
                <label>Ngày trực<input name="work_date" type="date" value="${vietnamDateInput()}" required></label>
                <label>Ca trực<select name="shift"><option value="SANG">Ca Sáng</option><option value="CHIEU">Ca Chiều</option><option value="TOI">Ca Tối</option></select></label>
                <label>Vị trí trực<select name="position"><option value="QUAY_VE">Quầy vé</option><option value="BAP_NUOC">Bắp nước</option><option value="SOAT_VE">Soát vé</option><option value="TRUONG_CA">Trưởng ca</option></select></label>
                <label>Ghi chú<input name="note" maxlength="300" placeholder="Tùy chọn"></label>
              </div>
              <div class="admin-form-footer">
                <span class="admin-form-hint">Nhân viên sẽ thấy lịch trực ngay trên trang Ca trực (Staff).</span>
                <button type="submit" class="admin-btn-primary">Xếp lịch trực</button>
              </div>
            </form>
          </details>${schedules.length ? `<div class="admin-table-wrap"><table><thead><tr><th>Ngày trực</th><th>Ca</th><th>Nhân viên</th><th>Vị trí</th><th>Ghi chú</th><th>Thao tác</th></tr></thead><tbody>${schedules.map(sc => `<tr><td class="whitespace-nowrap font-mono">${esc(displayVietnamDate(String(sc.work_date).slice(0, 10)))}</td><td>${esc(shiftLbl[sc.shift] || sc.shift)}</td><td>${esc(sc.staff_name)} <small class="text-light-on-surface-variant">· ${esc(sc.staff_role === 'QUAN_LY_CA' ? 'Trưởng ca' : 'NV Bán vé')}</small></td><td>${esc(posLbl[sc.position] || sc.position)}</td><td>${esc(sc.note || '—')}</td><td><button type="button" data-del-schedule="${esc(sc.id)}" class="admin-btn-xs admin-btn-xs--danger">Xóa</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="admin-empty"><strong>Chưa có lịch trực nào</strong><span>Xếp ca cho nhân viên bằng biểu mẫu phía trên.</span></div>'}`)
        : '';

      const titles = { movies: 'Danh mục phim', rooms: 'Phòng chiếu & Sơ đồ ghế', screenings: 'Lịch chiếu theo phòng', promotions: 'Khuyến mãi', staff: 'Nhân viên & phân quyền' };
      const tableBlock = tab === 'rooms'
        ? `<div id="rooms-table-view" hidden><div class="admin-rooms-toolbar"><div class="admin-rooms-toolbar__left"><span class="text-sm font-semibold text-light-on-surface">Chế độ xem dạng bảng</span></div><div class="admin-rooms-toolbar__right"><button type="button" data-rooms-view="cards" class="admin-btn-xs">Dạng thẻ</button><button type="button" data-rooms-view="table" class="admin-btn-xs admin-btn-xs--primary">Dạng bảng</button></div></div>${table(rows, tab)}</div>`
        : tab === 'screenings'
          ? `<div id="sched-table-view" hidden><div class="admin-rooms-toolbar"><div class="admin-rooms-toolbar__left"><span class="text-sm font-semibold text-light-on-surface">Danh sách tất cả suất chiếu (${rows.length} suất)</span></div><div class="admin-rooms-toolbar__right"><button type="button" data-sched-view="board" class="admin-btn-xs">Dạng lịch</button><button type="button" data-sched-view="table" class="admin-btn-xs admin-btn-xs--primary">Dạng bảng</button></div></div>${table(rows, tab)}</div>`
          : table(rows, tab);
      target.innerHTML = box(
        titles[tab],
        extra +
        (tab === 'screenings' ? `<div id="sched-board-host">${timeline(rows)}</div>` : '') +
        tableBlock
      ) + scheduleSection;
      window.AdminUI?.attachDataTable(target);

      // Rooms Cards <-> Table view toggle & card filtering (no duplicate view)
      if (tab === 'rooms') {
        const cardsWrap = target.querySelector('#rooms-cards-view');
        const tableWrap = target.querySelector('#rooms-table-view');
        const syncRoomsView = mode => {
          roomsViewMode = mode;
          if (cardsWrap) {
            cardsWrap.hidden = mode !== 'cards';
            if (mode === 'cards') window.XiTrumUI?.enter?.(cardsWrap);
          }
          if (tableWrap) {
            tableWrap.hidden = mode !== 'table';
            if (mode === 'table') window.XiTrumUI?.enter?.(tableWrap);
          }
        };
        target.querySelectorAll('[data-rooms-view]').forEach(btn => btn.onclick = () => syncRoomsView(btn.dataset.roomsView));
        const filterRoomCards = () => {
          const q = (target.querySelector('#rooms-card-search')?.value || '').trim().toLocaleLowerCase('vi');
          const st = target.querySelector('#rooms-card-status')?.value || 'all';
          target.querySelectorAll('[data-room-card]').forEach(el => {
            const okQ = !q || el.dataset.roomSearch.includes(q);
            const okS = st === 'all' || el.dataset.roomActive === st;
            el.hidden = !(okQ && okS);
          });
        };
        target.querySelector('#rooms-card-search')?.addEventListener('input', filterRoomCards);
        target.querySelector('#rooms-card-status')?.addEventListener('change', filterRoomCards);
      }

      const bindScheduleBoard = () => {
        const host = target.querySelector('#sched-board-host');
        const tblWrap = target.querySelector('#sched-table-view');
        if (!host) return;
        const setSchedView = mode => {
          host.hidden = mode !== 'board';
          if (tblWrap) tblWrap.hidden = mode !== 'table';
          if (mode === 'board') window.XiTrumUI?.enter?.(host);
          else if (tblWrap) window.XiTrumUI?.enter?.(tblWrap);
        };
        target.querySelectorAll('[data-sched-view]').forEach(btn => btn.onclick = () => setSchedView(btn.dataset.schedView));
        host.querySelectorAll('[data-sched-day]').forEach(btn => btn.onclick = () => {
          selectedScheduleDay = btn.dataset.schedDay;
          host.innerHTML = timeline(rows);
          window.XiTrumUI?.enter?.(host);
          bindScheduleBoard();
          bindEditButtons();
          bindCancelScreeningButtons();
        });
        host.querySelector('[data-sched-room]')?.addEventListener('change', ev => {
          selectedScheduleRoom = ev.target.value;
          host.innerHTML = timeline(rows);
          window.XiTrumUI?.enter?.(host);
          bindScheduleBoard();
          bindEditButtons();
          bindCancelScreeningButtons();
        });
      };
      bindScheduleBoard();

      // Auto-calculate screening ends & clean_until from movie duration + filter compatible formats by room type
      const screeningForm = target.querySelector('#create-screening');
      if (screeningForm) {
        const movieSel = screeningForm.elements.namedItem('movie');
        const roomSel = screeningForm.elements.namedItem('room');
        const fmtSel = screeningForm.elements.namedItem('format');
        const startsIn = screeningForm.elements.namedItem('starts');
        const endsIn = screeningForm.elements.namedItem('ends');
        const cleanIn = screeningForm.elements.namedItem('clean_until');
        const syncRoomFormats = () => {
          if (!roomSel || roomSel.tagName !== 'SELECT' || !fmtSel || fmtSel.tagName !== 'SELECT') return;
          const rType = String(roomSel.selectedOptions[0]?.dataset.roomType || '').toUpperCase();
          let firstValid = '';
          [...fmtSel.options].forEach(opt => {
            const txt = opt.textContent.toUpperCase();
            const incompat = (txt.includes('IMAX') && rType !== 'IMAX') || (txt.includes('4DX') && rType !== '4DX');
            opt.disabled = incompat;
            opt.hidden = incompat;
            if (!incompat && !firstValid) firstValid = opt.value;
          });
          if (fmtSel.selectedOptions[0]?.disabled && firstValid) fmtSel.value = firstValid;
        };
        const recalc = () => {
          const isoStart = vietnamInputToISO(startsIn.value);
          if (!isoStart) return;
          const opt = movieSel.tagName === 'SELECT' ? movieSel.selectedOptions[0] : null;
          const mins = Number(opt?.dataset.minutes || 120);
          const startMs = Date.parse(isoStart);
          if (!Number.isFinite(startMs)) return;
          endsIn.value = localInput(new Date(startMs + mins * 60000));
          cleanIn.value = localInput(new Date(startMs + (mins + 15) * 60000));
        };
        roomSel?.addEventListener('change', syncRoomFormats);
        movieSel?.addEventListener('change', recalc);
        startsIn?.addEventListener('change', recalc);
        syncRoomFormats();
      }

      // Schedule handlers
      const schedForm = target.querySelector('#create-schedule');
      if (schedForm) {
        schedForm.onsubmit = async ev => {
          ev.preventDefault();
          const d = Object.fromEntries(new FormData(schedForm).entries());
          try {
            await api('/manager/admin/schedules', { method: 'POST', body: JSON.stringify(d) });
            setNotice('Đã xếp lịch trực nhân viên.', 'success');
            await load('staff');
          } catch (e) { setNotice(e.message, 'error'); }
        };
      }
      target.querySelectorAll('[data-del-schedule]').forEach(b => b.onclick = async () => {
        if (!(await openConfirmModal('Xóa lịch trực', 'Bạn có chắc muốn xóa ca trực này khỏi lịch phân công?', { danger: true, confirmLabel: 'Xóa lịch trực' }))) return;
        try {
          await api('/manager/admin/schedules', { method: 'DELETE', body: JSON.stringify({ id: b.dataset.delSchedule }) });
          setNotice('Đã xóa lịch trực.', 'success');
          await load('staff');
        } catch (e) { setNotice(e.message, 'error'); }
      });

      // Open interactive seat map
      target.querySelectorAll('[data-config-seats]').forEach(b => b.onclick = () => {
        selectedSeatIds.clear();
        load('seats', b.dataset.configSeats);
      });

      // Auto-generate slug from movie title
      const movieForm = target.querySelector('#create-movie');
      if (movieForm) {
        const nameField = movieForm.elements.namedItem('name');
        const slugField = movieForm.elements.namedItem('slug');
        let slugTouched = false;
        slugField.addEventListener('input', () => { slugTouched = true; });
        nameField.addEventListener('input', () => {
          if (!slugTouched) {
            slugField.value = nameField.value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
          }
        });
      }

      // Generic create submit
      const create = target.querySelector('#create-movie, #create-room, #create-promotion, #create-screening, #create-staff');
      if (create) {
        create.onsubmit = async ev => {
          ev.preventDefault();
          const f = new FormData(create), data = Object.fromEntries(f.entries());
          if (tab === 'rooms') data.auto_seats = Boolean(create.elements.namedItem('auto_seats')?.checked);
          for (const key of ['minutes', 'capacity', 'discount_value', 'usage_limit', 'regular_price', 'vip_price', 'sweetbox_price']) {
            if (data[key] !== undefined) data[key] = Number(data[key]);
          }
          for (const key of ['starts', 'ends', 'clean_until']) {
            if (data[key]) data[key] = vietnamInputToISO(data[key]);
          }
          if (tab === 'promotions') {
            if (data.discount_type === 'PHAN_TRAM' && data.discount_value > 100) {
              setNotice('Giảm phần trăm không được vượt quá 100%.', 'error'); return;
            }
            if (Date.parse(data.ends) <= Date.parse(data.starts)) {
              setNotice('Thời gian kết thúc khuyến mãi phải sau thời gian bắt đầu.', 'error'); return;
            }
          }
          const submitBtn = create.querySelector('button[type="submit"], button:not([type])');
          try {
            await runFeedback(submitBtn, async () => {
              await api('/manager/admin/' + tab, { method: 'POST', body: JSON.stringify(data) });
              await load(tab);
            }, { minDelay: 280, loadingText: 'Đang lưu...' });
            setNotice(tab === 'rooms' && data.auto_seats ? 'Đã thêm phòng chiếu và khởi tạo sẵn sơ đồ ghế.' : 'Đã thêm dữ liệu mới thành công.', 'success');
            window.XiTrumUI?.toast?.('Đã lưu dữ liệu mới.', 'success');
          } catch (e) { setNotice(e.message, 'error'); }
        };
      }

      // Row save / status / role
      target.querySelectorAll('[data-save]').forEach(b => b.onclick = async () => {
        const select = target.querySelector(`[data-status="${b.dataset.save}"][data-id="${b.dataset.id}"]`);
        const role = target.querySelector(`[data-role="${b.dataset.save}"][data-id="${b.dataset.id}"]`);
        const row = rows.find(x => String(x.id) === b.dataset.id);
        if (['BI_KHOA', 'CLOSED', 'NGUNG_CHIEU', 'KET_THUC'].includes(select?.value) && !(await openConfirmModal('Xác nhận đổi trạng thái', `Chuyển trạng thái sang “${enumLabels[select.value]}”?`, { danger: true, confirmLabel: 'Xác nhận' }))) return;
        if (role && role.value !== row?.role && !(await openConfirmModal('Xác nhận đổi phân quyền', `Đổi quyền tài khoản này thành “${enumLabels[role.value]}”?`, { confirmLabel: 'Đổi quyền' }))) return;
        try {
          await runFeedback(b, async () => {
            await api('/manager/admin/' + b.dataset.save, {
              method: 'PATCH',
              body: JSON.stringify({ id: b.dataset.id, status: select?.value || row?.status, ...(role ? { role: role.value } : {}) })
            });
            await load(tab);
          }, { minDelay: 260 });
          setNotice('Đã lưu thay đổi.', 'success');
          window.XiTrumUI?.toast?.('Đã lưu thay đổi.', 'success');
        } catch (e) { setNotice(e.message, 'error'); }
      });

      // Row edit modal
      const bindEditButtons = () => {
      target.querySelectorAll('[data-edit]').forEach(b => b.onclick = async () => {
        const row = rows.find(x => String(x.id) === b.dataset.id);
        if (!row) return;
        let values = null;
        const data = { id: b.dataset.id };
        if (tab === 'movies') {
          values = await openEditModal('Chỉnh sửa phim', [
            { name: 'name', label: 'Tên phim', value: row.name },
            { name: 'slug', label: 'Slug', value: row.slug },
            { name: 'minutes', label: 'Thời lượng (phút)', type: 'number', min: 30, max: 300, value: row.minutes },
            { name: 'rating', label: 'Phân loại độ tuổi', value: row.rating, options: [['P', 'P — Mọi lứa tuổi'], ['K', 'K — Dưới 13 có phụ huynh'], ['T13', 'T13'], ['T16', 'T16'], ['T18', 'T18']] },
            { name: 'release_date', label: 'Ngày khởi chiếu', type: 'date', value: String(row.release_date || '').slice(0, 10) }
          ]);
          if (!values) return;
          Object.assign(data, { name: values.name, slug: values.slug, minutes: Number(values.minutes), rating: values.rating, release_date: values.release_date, status: row.status });
        } else if (tab === 'rooms') {
          values = await openEditModal('Chỉnh sửa phòng chiếu', [
            { name: 'name', label: 'Tên phòng', value: row.name },
            { name: 'type', label: 'Loại phòng', value: row.type, options: [['2D', '2D'], ['3D', '3D'], ['IMAX', 'IMAX'], ['4DX', '4DX'], ['GOLD_CLASS', 'Gold Class']] },
            { name: 'capacity', label: 'Sức chứa (ghế)', type: 'number', min: 1, max: 500, value: row.capacity }
          ]);
          if (!values) return;
          Object.assign(data, { name: values.name, type: values.type, capacity: Number(values.capacity), active: row.active });
        } else if (tab === 'promotions') {
          values = await openEditModal('Chỉnh sửa mã khuyến mãi', [
            { name: 'name', label: 'Tên chương trình', value: row.name },
            { name: 'discount_value', label: 'Giá trị giảm', type: 'number', min: 1, value: row.discount_value },
            { name: 'usage_limit', label: 'Giới hạn lượt sử dụng', type: 'number', min: 1, value: row.usage_limit }
          ]);
          if (!values) return;
          Object.assign(data, { name: values.name, discount_value: Number(values.discount_value), usage_limit: Number(values.usage_limit), status: row.status });
        } else if (tab === 'screenings') {
          values = await openEditModal('Chỉnh sửa suất chiếu', [
            { name: 'starts', label: 'Bắt đầu (giờ VN)', type: 'datetime-local', value: localInput(row.starts) },
            { name: 'ends', label: 'Kết thúc phim (giờ VN)', type: 'datetime-local', value: localInput(row.ends) },
            { name: 'clean_until', label: 'Dọn phòng xong (giờ VN)', type: 'datetime-local', value: localInput(row.clean_until) },
            { name: 'regular_price', label: 'Giá thường (đ)', type: 'number', min: 1, value: row.regular_price },
            { name: 'vip_price', label: 'Giá VIP (đ)', type: 'number', min: 1, value: row.vip_price },
            { name: 'sweetbox_price', label: 'Giá Sweetbox (đ)', type: 'number', min: 1, value: row.sweetbox_price }
          ]);
          if (!values) return;
          Object.assign(data, {
            starts: vietnamInputToISO(values.starts),
            ends: vietnamInputToISO(values.ends),
            clean_until: vietnamInputToISO(values.clean_until),
            regular_price: Number(values.regular_price),
            vip_price: Number(values.vip_price),
            sweetbox_price: Number(values.sweetbox_price),
            status: row.status
          });
        }
        try {
          await api('/manager/admin/' + tab, { method: 'PATCH', body: JSON.stringify(data) });
          setNotice('Đã cập nhật dữ liệu.', 'success');
          window.XiTrumUI?.toast?.('Đã cập nhật dữ liệu.', 'success');
          await load(tab);
        } catch (e) { setNotice(e.message, 'error'); }
      });
      };
      bindEditButtons();

      // Toggle room active
      target.querySelectorAll('[data-active]').forEach(b => b.onclick = async () => {
        const turnOff = b.dataset.value === 'false';
        if (!(await openConfirmModal(turnOff ? 'Tắt phòng chiếu' : 'Mở lại phòng chiếu', turnOff ? 'Phòng sẽ tạm ngưng nhận suất chiếu mới. Tiếp tục?' : 'Kích hoạt lại phòng chiếu này?', { danger: turnOff, confirmLabel: turnOff ? 'Tắt phòng' : 'Mở phòng' }))) return;
        try {
          await api('/manager/admin/rooms', { method: 'PATCH', body: JSON.stringify({ id: b.dataset.id, active: !turnOff }) });
          setNotice(turnOff ? 'Đã tắt phòng chiếu.' : 'Đã mở lại phòng chiếu.', 'success');
          await load(tab);
        } catch (e) { setNotice(e.message, 'error'); }
      });

      // Delete unused room
      target.querySelectorAll('[data-delete-room]').forEach(b => b.onclick = async () => {
        const row = rows.find(x => String(x.id) === b.dataset.deleteRoom);
        if (!(await openConfirmModal('Xóa phòng chiếu', `Xóa "${row?.name || 'phòng này'}" và toàn bộ ghế của phòng? (Chỉ xóa được khi phòng chưa có suất chiếu nào.)`, { danger: true, confirmLabel: 'Xóa phòng' }))) return;
        try {
          await api('/manager/admin/rooms', { method: 'DELETE', body: JSON.stringify({ id: b.dataset.deleteRoom }) });
          setNotice('Đã xóa phòng chiếu.', 'success');
          await load(tab);
        } catch (e) { setNotice(e.message, 'error'); }
      });

      // Cancel upcoming screening (fn_huy_suat + auto refund cascade)
      const bindCancelScreeningButtons = () => {
        target.querySelectorAll('[data-cancel-screening]').forEach(b => b.onclick = async () => {
          const sid = b.dataset.cancelScreening;
          const row = rows.find(x => String(x.id) === sid);
          const vals = await openEditModal('Hủy suất chiếu & hoàn vé tự động', [
            { name: 'reason', label: `Lý do hủy suất #${sid}${row?.movie ? ' (' + row.movie + ')' : ''}`, value: 'Điều chỉnh lịch chiếu tại rạp' }
          ]);
          if (!vals) return;
          try {
            await runFeedback(b, async () => {
              await api('/manager/admin/screenings', { method: 'DELETE', body: JSON.stringify({ id: sid, reason: vals.reason }) });
              await load(tab);
            }, { minDelay: 280 });
            setNotice(`Đã hủy suất chiếu #${sid} và tạo yêu cầu hoàn tiền cho các vé đã thanh toán (nếu có).`, 'success');
            window.XiTrumUI?.toast?.(`Đã hủy suất chiếu #${sid}.`, 'success');
          } catch (e) { setNotice(e.message, 'error'); }
        });
      };
      bindCancelScreeningButtons();

      // Hide movie
      target.querySelectorAll('[data-delete-movie]').forEach(b => b.onclick = async () => {
        if (!(await openConfirmModal('Ẩn phim khỏi danh mục', 'Ẩn phim này khỏi danh mục công khai? Bạn luôn có thể bấm "Hiện lại" để khôi phục. (Suất chiếu tương lai sẽ chặn thao tác ẩn.)', { danger: true, confirmLabel: 'Ẩn phim' }))) return;
        try {
          await runFeedback(b, async () => {
            await api('/manager/admin/movies', { method: 'DELETE', body: JSON.stringify({ id: b.dataset.deleteMovie }) });
            await load(tab);
          }, { minDelay: 260 });
          setNotice('Đã ẩn phim khỏi danh mục. Có thể bấm "Hiện lại" bất cứ lúc nào.', 'success');
          window.XiTrumUI?.toast?.('Đã ẩn phim — bấm "Hiện lại" để khôi phục.', 'success');
        } catch (e) { setNotice(e.message, 'error'); }
      });

      // Restore hidden movie
      target.querySelectorAll('[data-restore-movie]').forEach(b => b.onclick = async () => {
        const mid = b.dataset.restoreMovie;
        const row = rows.find(x => String(x.id) === mid);
        const statusSel = target.querySelector(`[data-restore-status="${mid}"]`);
        const nextStatus = statusSel?.value || 'SAP_CHIEU';
        if (!(await openConfirmModal('Hiện lại phim', `Khôi phục phim "${row?.name || ('#' + mid)}" với trạng thái “${enumLabels[nextStatus] || nextStatus}”?`, { confirmLabel: 'Hiện lại phim' }))) return;
        try {
          await runFeedback(b, async () => {
            await api('/manager/admin/movies', { method: 'PATCH', body: JSON.stringify({ id: mid, restore: true, status: nextStatus }) });
            await load(tab);
          }, { minDelay: 260 });
          setNotice(`Đã hiện lại phim "${row?.name || ('#' + mid)}" (${enumLabels[nextStatus] || nextStatus}).`, 'success');
          window.XiTrumUI?.toast?.('Đã hiện lại phim thành công.', 'success');
        } catch (e) { setNotice(e.message, 'error'); }
      });

      // Visibility filter pills for Movies (Tất cả / Đang hiển thị / Đã ẩn)
      if (tab === 'movies') {
        const visBtns = target.querySelectorAll('[data-movie-vis]');
        const statusDropdown = target.querySelector('[data-table-status]');
        const tableRows = Array.from(target.querySelectorAll('tr[data-record-row]'));
        visBtns.forEach(btn => {
          btn.onclick = () => {
            const mode = btn.dataset.movieVis || 'all';
            visBtns.forEach(x => {
              const active = x === btn;
              x.classList.toggle('is-active', active);
              x.setAttribute('aria-pressed', active ? 'true' : 'false');
            });
            if (mode === 'hidden' && statusDropdown) {
              statusDropdown.value = 'DA_AN';
              statusDropdown.dispatchEvent(new Event('change', { bubbles: true }));
              return;
            }
            if (statusDropdown) {
              statusDropdown.value = '';
              statusDropdown.dispatchEvent(new Event('change', { bubbles: true }));
            }
            if (mode === 'visible') {
              tableRows.forEach(tr => {
                if (tr.dataset.hiddenMovie === '1') tr.hidden = true;
              });
              const countEl = target.querySelector('[data-table-count]');
              const visibleNow = tableRows.filter(tr => !tr.hidden).length;
              if (countEl) countEl.textContent = visibleNow ? `1–${visibleNow} / ${visibleNow}` : 'Không có kết quả';
            }
          };
        });
      }
    } catch (e) {
      target.innerHTML = box('Không tải được dữ liệu', `<p role="alert" class="mb-3 text-sm">${esc(e.message)}</p><button id="retry-data" class="admin-btn-primary">Thử lại</button>`);
      target.querySelector('#retry-data').onclick = () => load(tab, selectedRoom);
    }
  }

  function showLogin(message) {
    root = document.createElement('main');
    root.className = 'min-h-screen bg-light-surface text-light-on-surface font-body antialiased flex items-center justify-center p-4';
    root.innerHTML = `<section class="w-full max-w-md rounded-lg border border-light-outline-variant bg-light-surface-container-lowest p-6 md:p-8 shadow-sm"><a href="../web/trang-chu.html" class="text-light-primary underline text-sm">← Trang khách</a><h1 class="font-headline text-headline-sm md:text-headline-md font-bold mt-5 mb-2">XiTrum · Đăng nhập quản lý</h1><p id="notice" role="alert" class="admin-notice ${message ? 'is-error' : ''}">${esc(message || '')}</p><form id="login" class="grid gap-4"><label class="grid gap-1 text-sm font-semibold">Email<input required type="email" name="email" autocomplete="username" class="block w-full border rounded p-3"></label><label class="grid gap-1 text-sm font-semibold">Mật khẩu<input required type="password" name="password" autocomplete="current-password" class="block w-full border rounded p-3"></label><button class="admin-btn-primary w-full">Đăng nhập</button></form></section>`;
    document.body.replaceChildren(root);
    window.XiTrumUI?.mountShell?.();
    root.querySelector('#login').onsubmit = async ev => {
      ev.preventDefault();
      const form = ev.currentTarget, button = form.querySelector('button'), f = new FormData(form);
      try {
        await runFeedback(button, () => api('/login', { method: 'POST', body: JSON.stringify({ email: f.get('email'), password: f.get('password') }) }), { minDelay: 320, loadingText: 'Đang đăng nhập...' });
        window.XiTrumUI?.toast?.('Đăng nhập quản trị thành công!', 'success');
        window.XiTrumUI?.startProgress?.();
        window.setTimeout(() => location.reload(), 180);
      } catch (err) {
        const n = root.querySelector('#notice');
        n.className = 'admin-notice is-error';
        n.textContent = err.message;
        window.XiTrumUI?.shake?.(n);
      }
    };
  }

  async function start() {
    try {
      const s = await api('/session?optional=1');
      if (!s || s.authenticated === false) { showLogin(''); return; }
      if (s.role !== 'QUAN_LY_RAP') throw Error('Đăng nhập bằng tài khoản quản lý rạp để dùng cổng quản trị.');
      shell.querySelector('#topbar-actions').innerHTML = `<span class="admin-user">${esc(s.name)}</span><a class="admin-btn-xs admin-hide-xs" href="../web/trang-chu.html">Trang khách</a><button id="logout" class="admin-btn-xs">Đăng xuất</button>`;
      window.XiTrumUI?.mountThemeButton?.(shell.querySelector('#topbar-actions'), { light: true, prepend: true });
      root.innerHTML = `<div id="notice" role="status" class="admin-notice"></div><div id="content"></div>`;
      const logoutBtn = shell.querySelector('#logout');
      logoutBtn?.addEventListener('click', async () => {
        await runFeedback(logoutBtn, () => api('/logout', { method: 'POST', body: '{}' }), { minDelay: 220, loadingText: 'Đang thoát...' });
        location.reload();
      });
      root.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => load(b.dataset.tab));
      const initialTab = new URLSearchParams(location.search).get('tab') || ({
        'phim.html': 'movies',
        'phong-chieu.html': 'rooms',
        'lich-chieu.html': 'screenings',
        'khuyen-mai.html': 'promotions',
        'doanh-thu.html': 'revenue',
        'khieu-nai.html': 'complaints',
        'nhan-vien.html': 'staff'
      })[path] || 'home';
      await load(initialTab);
    } catch (e) {
      if (e.status === 401) { showLogin(e.message); return; }
      root.innerHTML = `<section class="admin-card max-w-2xl"><h2 class="text-xl font-bold mb-3">Không tải được trang quản trị</h2><p id="notice" role="alert" class="admin-notice is-error">${esc(e.message)}</p><button id="retry" class="admin-btn-primary">Thử lại</button></section>`;
      root.querySelector('#retry').onclick = () => start();
    }
  }

  void start();
})();
