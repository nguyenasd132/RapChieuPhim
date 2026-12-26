namespace AdminUI {
  export type AdminStatus = 'MO_BAN' | 'SAP_CHIEU' | 'DANG_CHIEU' | 'NGUNG_CHIEU' | 'DA_AN' | 'HOAT_DONG' | 'BI_KHOA' | 'DANG_CHAY' | 'TAM_DUNG' | 'KET_THUC' | 'CLOSED' | 'NHAP' | 'DA_GIAI_QUYET' | 'TU_CHOI' | 'CHO_XU_LY' | 'DANG_XU_LY' | 'REQUESTED' | 'PROCESSING' | 'FAILED' | 'DONE';
  export type StaffRole = 'NHAN_VIEN_BAN_VE' | 'QUAN_LY_CA' | 'QUAN_LY_RAP';
  export type DiscountType = 'SO_TIEN' | 'PHAN_TRAM' | 'DONG_GIA';
  export type AdminRow = Record<string, unknown> & { id?: number | string; status?: string; active?: boolean };
  export interface ManagerSession { name: string; role: StaffRole; cinema?: string; demo: boolean; policy: { minutes: number; percent: number } }
  export interface MovieRow extends AdminRow { name: string; slug: string; status: AdminStatus; minutes: number; rating: string }
  export interface RoomRow extends AdminRow { name: string; cinema: number; capacity: number; active: boolean }
  export interface ScreeningRow extends AdminRow { movie_id: number; movie: string; room_name: string; format_id: number; format: string; starts: string; ends: string; clean_until: string }
  export interface PromotionRow extends AdminRow { code: string; discount_type: DiscountType; discount_value: number; max_discount: number | null; used: number; usage_limit: number | null }
  export interface RevenueRow extends AdminRow { ten_phim: string; so_suat: number; ve_ban: number; ty_le_lap_day: number; dt_ve: number; dt_combo: number; giam_gia: number; hoan_tien: number; dt_thuan: number }

  export const tokens = { primary: '#244db5', success: '#087443', warning: '#9a5700', danger: '#b42318', radius: '0.75rem', space: '0.75rem' } as const;
  export const labels: Record<string, string> = {
    MO_BAN: 'Mở bán', SAP_CHIEU: 'Sắp chiếu', DANG_CHIEU: 'Đang chiếu', NGUNG_CHIEU: 'Ngừng chiếu', DA_AN: 'Đã ẩn', HOAT_DONG: 'Đang hoạt động', BI_KHOA: 'Tạm khóa',
    NHAN_VIEN_BAN_VE: 'Nhân viên bán vé', QUAN_LY_CA: 'Quản lý ca (Trưởng ca)', QUAN_LY_RAP: 'Quản lý rạp', SO_TIEN: 'Giảm số tiền', PHAN_TRAM: 'Giảm phần trăm', DONG_GIA: 'Đồng giá',
    NHAP: 'Bản nháp', CLOSED: 'Đã đóng', DANG_CHAY: 'Đang chạy', TAM_DUNG: 'Tạm dừng', KET_THUC: 'Đã kết thúc', THUONG: 'Thường', VIP: 'VIP', SWEETBOX: 'Sweetbox',
    CHO_DUYET: 'Chờ quản lý duyệt', DA_DUYET: 'Đã duyệt', CHO_XU_LY: 'Chờ xử lý', DANG_XU_LY: 'Đang xử lý', DA_GIAI_QUYET: 'Đã giải quyết', TU_CHOI: 'Từ chối',
    REQUESTED: 'Đang yêu cầu', PROCESSING: 'Đang xử lý', FAILED: 'Thất bại', DONE: 'Đã hoàn tiền'
  };
  const safe = (value: unknown): string => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
  export const escapeHtml = safe;
  export const formatNumber = (value: unknown): string => new Intl.NumberFormat('vi-VN').format(Number(value || 0));
  export const formatMoney = (value: unknown): string => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(Number(value || 0));
  export const formatDateTime = (value: unknown): string => {
    if (!value) return '—';
    const date = new Date(String(value));
    return Number.isNaN(date.valueOf()) ? '—' : new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date);
  };
  export const formatDateInput = (value = new Date()): string => {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(value);
    const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}`;
  };
  export const localInput = (value: unknown): string => {
    if (!value) return '';
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(String(value)));
    const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
  };
  export const vietnamInputToISO = (value: string): string | null => {
    if (!value) return null;
    const normalized = value.length === 10 ? `${value}T00:00` : value.slice(0, 16);
    return new Date(`${normalized}:00+07:00`).toISOString();
  };
  export const label = (value: unknown): string => typeof value === 'boolean' ? (value ? 'Đang hoạt động' : 'Tạm tắt') : labels[String(value)] || String(value ?? '—');
  export const statusClass = (value: unknown): string => {
    const v = String(value);
    if (['MO_BAN', 'DANG_CHAY', 'HOAT_DONG', 'DA_DUYET', 'DA_GIAI_QUYET', 'DONE'].includes(v) || value === true) return 'admin-badge admin-badge--success';
    if (['BI_KHOA', 'TAM_DUNG', 'CHO_DUYET', 'CHO_XU_LY', 'DANG_XU_LY', 'REQUESTED', 'PROCESSING'].includes(v)) return 'admin-badge admin-badge--warning';
    if (v === 'DA_AN') return 'admin-badge admin-badge--muted';
    if (['NGUNG_CHIEU', 'CLOSED', 'KET_THUC', 'FAILED', 'TU_CHOI'].includes(v) || value === false) return 'admin-badge admin-badge--danger';
    return 'admin-badge admin-badge--info';
  };
  export const badge = (value: unknown): string => `<span class="${statusClass(value)}">${safe(label(value))}</span>`;

  export function display(key: string, value: unknown, row: AdminRow = {}): string {
    if (value === null || value === undefined) return key === 'max_discount' ? 'Không giới hạn' : '—';
    if (['status', 'role', 'type', 'active'].includes(key)) return badge(value);
    if (key === 'used') return `${formatNumber(value)} / ${row.usage_limit == null ? 'Không giới hạn' : formatNumber(row.usage_limit)}`;
    if (['starts', 'ends', 'clean_until'].includes(key)) return safe(formatDateTime(value));
    if (key === 'release_date') return safe(new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(String(value))));
    if (String(key).endsWith('_price') || ['max_discount', 'dt_ve', 'dt_combo', 'giam_gia', 'hoan_tien', 'dt_thuan'].includes(key)) return formatMoney(value);
    if (key === 'discount_value') return row.discount_type === 'PHAN_TRAM' ? `${formatNumber(value)}%` : formatMoney(value);
    if (key === 'ty_le_lap_day') return `${formatNumber(value)}%`;
    if (key === 'usage_limit') return '';
    if (key === 'cinemas' && Array.isArray(value)) return value.map(safe).join(', ');
    return safe(typeof value === 'object' ? JSON.stringify(value) : labels[String(value)] || value);
  }

  export function attachDataTable(scope: ParentNode): void {
    scope.querySelectorAll<HTMLElement>('[data-admin-table]').forEach(table => {
      if (table.dataset.enhanced) return;
      table.dataset.enhanced = 'true';
      const body = table.querySelector<HTMLTableSectionElement>('tbody');
      const wrap = table.closest('.admin-table-wrap');
      const siblingControls = wrap?.previousElementSibling?.matches('[data-table-controls]')
        ? (wrap.previousElementSibling as HTMLElement)
        : null;
      const controls =
        table.querySelector<HTMLElement>('[data-table-controls]') ||
        siblingControls ||
        scope.querySelector<HTMLElement>('[data-table-controls]');
      const query = controls?.querySelector<HTMLInputElement>('[data-table-search]');
      const filter = controls?.querySelector<HTMLSelectElement>('[data-table-filter]');
      const status = controls?.querySelector<HTMLSelectElement>('[data-table-status]');
      const pageSize = controls?.querySelector<HTMLSelectElement>('[data-table-size]');
      const prev = controls?.querySelector<HTMLButtonElement>('[data-table-prev]');
      const next = controls?.querySelector<HTMLButtonElement>('[data-table-next]');
      const count = controls?.querySelector<HTMLElement>('[data-table-count]');
      if (!body || !controls) return;
      const records = Array.from(body.querySelectorAll<HTMLTableRowElement>('tr[data-record-row]'));
      let page = 0, size = Number(filter?.value || 10), sortColumn = -1, descending = false;
      const render = (): void => {
        size = Number(pageSize?.value || filter?.value || 10);
        const term = query?.value.trim().toLocaleLowerCase('vi') || '';
        const selected = status?.value || '';
        let visible = records.filter(row => row.dataset.search?.includes(term) && (!selected || row.dataset.status === selected));
        if (sortColumn >= 0) {
          visible.sort((a, b) => {
            const left = a.cells[sortColumn]?.textContent?.trim() || '', right = b.cells[sortColumn]?.textContent?.trim() || '';
            return left.localeCompare(right, 'vi', { numeric: true }) * (descending ? -1 : 1);
          });
          visible.forEach(row => body.appendChild(row));
        }
        const pages = Math.max(1, Math.ceil(visible.length / size));
        page = Math.min(page, pages - 1);
        records.forEach(row => { row.hidden = true; });
        visible.slice(page * size, (page + 1) * size).forEach(row => { row.hidden = false; });
        if (count) count.textContent = visible.length ? `${formatNumber(page * size + 1)}–${formatNumber(Math.min((page + 1) * size, visible.length))} / ${formatNumber(visible.length)}` : 'Không có kết quả';
        if (prev) prev.disabled = page <= 0;
        if (next) next.disabled = page >= pages - 1;
      };
      query?.addEventListener('input', () => { page = 0; render(); });
      status?.addEventListener('change', () => { page = 0; render(); });
      pageSize?.addEventListener('change', () => { page = 0; render(); });
      filter?.addEventListener('change', () => { page = 0; render(); });
      prev?.addEventListener('click', () => { page--; render(); });
      next?.addEventListener('click', () => { page++; render(); });
      table.querySelectorAll<HTMLButtonElement>('[data-sort-column]').forEach(button => button.addEventListener('click', () => {
        const column = Number(button.dataset.sortColumn);
        descending = sortColumn === column ? !descending : false; sortColumn = column; page = 0; render();
      }));
      render();
    });
  }

  /** Add accessible client-side controls to rendered admin tables. */
  export function tableControls(rows: AdminRow[]): string {
    if (!rows.length) return '<div class="admin-empty"><strong>Chưa có dữ liệu</strong><span>Thử đổi bộ lọc hoặc tải lại sau.</span></div>';
    const statuses = [...new Set(rows.map(row => String(row.status ?? '')).filter(Boolean))];
    return `<div class="admin-table-controls" data-table-controls><label>Tìm kiếm <input type="search" data-table-search placeholder="Tìm trong bảng…"></label>${statuses.length > 1 ? `<label>Trạng thái <select data-table-status><option value="">Tất cả trạng thái</option>${statuses.map(value => `<option value="${safe(value)}">${safe(label(value))}</option>`).join('')}</select></label>` : ''}<label>Số dòng <select data-table-size><option>10</option><option>25</option><option>50</option><option value="9999">Tất cả</option></select></label><span data-table-count aria-live="polite"></span><span class="admin-table-pager"><button type="button" data-table-prev aria-label="Trang trước">‹</button><button type="button" data-table-next aria-label="Trang sau">›</button></span></div>`;
  }
}
