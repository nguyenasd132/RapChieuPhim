namespace TV2Client {
  export const safe = (value: unknown) =>
    String(value ?? '').replace(/[&<>"']/g, c => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c
    ));

  export const label = (state: string) => safe(labels[state] || state);

  export const money = (v: number | string) =>
    new Intl.NumberFormat('vi-VN').format(Number(v)) + 'đ';

  export const date = (v: string) =>
    new Intl.DateTimeFormat('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Ho_Chi_Minh'
    }).format(new Date(v));

  export const option = (v: string, text: string) =>
    `<option value="${safe(v)}">${safe(text)}</option>`;

  export const choices = (rows: Screening[]) =>
    rows.map(s => option(s.id, [s.film, s.cinema, s.room, date(s.starts)].join(' · '))).join('');

  export const icon = (name: string) =>
    `<span class="material-symbols-outlined tv2-icon" aria-hidden="true">${name}</span>`;

  export const poster = (key: string | null) => {
    const basename = /^phim\/(poster-[a-z0-9-]+\.(?:webp|png|jpg))$/.exec(key || '')?.[1];
    return `<div class="tv2-poster">${basename ? `<img src="../assets/images/${basename}" alt="" loading="lazy">` : icon('movie')}</div>`;
  };

  export function chip(state: string) {
    const tone = ['DA_THANH_TOAN', 'DA_HOAN_TIEN', 'DA_DUYET', 'DONE', 'DA_GIAI_QUYET'].includes(state)
      ? 'success'
      : ['FAILED', 'DA_HUY', 'TU_CHOI', 'HET_HAN'].includes(state)
        ? 'error'
        : ['REQUESTED', 'CHO_DUYET', 'CHO_THANH_TOAN', 'CHO_XU_LY'].includes(state)
          ? 'warning'
          : 'neutral';
    return `<span class="tv2-chip" data-tone="${tone}">${label(state)}</span>`;
  }

  export const tabs = (items: [string, string][], active: string, attribute: string) =>
    `<div class="tv2-tabs" role="group" aria-label="Lọc danh sách">${
      items.map(([value, name]) =>
        `<button type="button" data-${attribute}="${value}" aria-pressed="${value === active}">${name}</button>`
      ).join('')
    }</div>`;

  export class HttpError extends Error {
    constructor(readonly status: number, message: string) { super(message); }
  }

  export async function api<T>(path: string, payload?: object): Promise<T> {
    const response = await fetch('/api/tv2' + path, payload === undefined ? {} : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!response.headers.get('content-type')?.includes('application/json')) {
      throw new Error('Mở trang qua máy chủ TypeScript của XiTrum.');
    }
    const result = await response.json();
    if (!response.ok) throw new HttpError(response.status, result.message);
    return result as T;
  }

  export function message(ctx: Context, text: string, error = false) {
    const box = ctx.root.querySelector<HTMLElement>('[data-notice]');
    if (!box) return;
    box.textContent = text;
    box.hidden = !text;
    box.dataset.error = String(error);
    const ui = (window as any).XiTrumUI;
    if (text) {
      if (error) ui?.shake?.(box);
      else ui?.enter?.(box);
    }
  }

  export function action(ctx: Context, form: HTMLFormElement, handle: (data: FormData) => Promise<void>) {
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const button = (event as SubmitEvent).submitter as HTMLButtonElement | null;
      const data = new FormData(form);
      if (button?.name) data.set(button.name, button.value);
      const ui = (window as any).XiTrumUI;
      try {
        if (ui?.withButtonFeedback && button) {
          await ui.withButtonFeedback(button, () => handle(data), { minDelay: 240 });
        } else {
          if (button) button.disabled = true;
          try {
            await handle(data);
          } finally {
            if (button) button.disabled = false;
          }
        }
      } catch (err) {
        message(ctx, (err as Error).message, true);
      }
    });
  }

  export function shell(ctx: Context, title: string, html: string) {
    window.clearInterval(ctx.clock);
    const nav = ctx.page === 'manager'
      ? '<a href="../web/trang-chu.html">Trang khách</a>'
      : '';
    ctx.root.classList.add('tv2-shell');
    ctx.root.innerHTML = `<header class="tv2-header"><h1>${title}</h1>${nav ? `<nav aria-label="Tác vụ đặt vé">${nav}</nav>` : ''}</header>
      <div class="tv2-notice" data-notice role="status" aria-live="polite" hidden></div>${html}`;
  }

  export const profile = (ctx: Context) =>
    `<div class="tv2-account"><span>${icon('person')} ${safe(ctx.session.name)}</span>
      <form data-logout><button class="secondary">Đăng xuất</button></form></div>`;

  export const policy = (ctx: Context) =>
    `<div class="tv2-policy">${icon('info')}<p>Gửi yêu cầu hủy trước giờ chiếu ít nhất
      ${ctx.session.policy.minutes % 60 === 0 ? ctx.session.policy.minutes / 60 + ' giờ' : ctx.session.policy.minutes + ' phút'}.
      Quản lý rạp duyệt và hoàn ${ctx.session.policy.percent}% số tiền thực trả.</p></div>`;

  export const refundLines = (rows: Refund[] | null) =>
    (rows || []).map(r => `<div class="tv2-refund">${chip(r.status)}
      <strong class="tv2-mono">${money(r.amount)}</strong><span>${label(r.reason)}</span></div>`).join('');

  export function login(ctx: Context) {
    const pathname = window.location.pathname.replace(/\\/g, '/');
    const isAdmin = pathname.toLowerCase().includes('/admin/');
    const loginBase = isAdmin ? '../web/dang-nhap.html' : 'dang-nhap.html';
    const nextPath = (isAdmin ? '../admin/' : '') + (pathname.split('/').pop() || 've-cua-toi.html') + window.location.search;
    const target = `${loginBase}?next=${encodeURIComponent(nextPath)}`;
    shell(ctx, 'Yêu cầu đăng nhập', `<div class="tv2-card"><p>Đang chuyển sang trang đăng nhập XiTrum...</p><p><a href="${safe(target)}">Bấm vào đây nếu trình duyệt không tự chuyển</a></p></div>`);
    window.location.replace(target);
  }

  export function native(ctx: Context) {
    document.body.classList.remove('tv2-login');
    ctx.root.innerHTML = ctx.original;
    ctx.root.classList.remove('tv2-shell');
    const top = document.createElement('div');
    top.className = 'tv2-native-tools';
    top.innerHTML = profile(ctx) + '<div class="tv2-notice" data-notice role="status" aria-live="polite" hidden></div>';
    ctx.root.prepend(top);
  }

  export function value(selector: string, text: string) {
    document.querySelectorAll<HTMLElement>(selector).forEach(el => { el.textContent = text; });
  }

  export function filmDetails(item: Screening | Order, seats: string[] = []) {
    const fields = {
      film: item.film,
      context: [item.film, item.cinema, date(item.starts)].join(' · '),
      starts: date(item.starts),
      cinema: item.cinema,
      room: item.room,
      location: item.cinema + ' · ' + item.room,
      showSeats: date(item.starts) + (seats.length ? ' · Ghế ' + seats.join(', ') : '')
    };
    for (const [key, text] of Object.entries(fields)) value('[data-tv2-field="' + key + '"]', text);
    const basename = /^phim\/(poster-[a-z0-9-]+\.(?:webp|png|jpg))$/.exec(item.poster || '')?.[1];
    document.querySelectorAll<HTMLImageElement>('img[data-tv2-poster]').forEach(img => {
      img.hidden = !basename;
      if (basename) img.src = '../assets/images/' + basename;
    });
  }

  export function readDraft(): Draft | null {
    try { return JSON.parse(sessionStorage.getItem(draftKey) || 'null') as Draft | null; }
    catch { return null; }
  }

  export function setAvailable(el: HTMLElement, available: boolean) {
    el.setAttribute('aria-disabled', String(!available));
  }
}
