"use strict";
var TV2Client;
(function (TV2Client) {
    TV2Client.draftKey = 'xitrum.booking.selection';
    TV2Client.labels = {
        CHO_THANH_TOAN: 'Chờ thanh toán',
        DA_THANH_TOAN: 'Đã thanh toán',
        DA_HOAN_TIEN: 'Đã hoàn tiền',
        HET_HAN: 'Hết hạn giữ ghế',
        DA_HUY: 'Đã hủy',
        CHO_DUYET: 'Chờ quản lý duyệt',
        DA_DUYET: 'Đã duyệt',
        TU_CHOI: 'Từ chối',
        REQUESTED: 'Chờ xử lý hoàn',
        PROCESSING: 'Đang hoàn',
        DONE: 'Đã hoàn tiền',
        FAILED: 'Thất bại',
        CHO_XU_LY: 'Chờ xử lý',
        DANG_XU_LY: 'Đang xử lý',
        DA_GIAI_QUYET: 'Đã giải quyết',
        DA_SOAT: 'Đã soát',
        CHUA_SU_DUNG: 'Chưa sử dụng',
        SHOWTIME_CANCELLED: 'Rạp hủy suất',
        CUSTOMER_REQUEST: 'Khách yêu cầu',
        LATE_CALLBACK: 'Thu tiền sau hạn',
        SYSTEM_ERROR: 'Lỗi xác nhận thanh toán',
        HUY_VE: 'Hủy vé',
        DOI_SUAT: 'Đổi suất'
    };
})(TV2Client || (TV2Client = {}));
var TV2Client;
(function (TV2Client) {
    TV2Client.safe = (value) => String(value !== null && value !== void 0 ? value : '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
    TV2Client.label = (state) => TV2Client.safe(TV2Client.labels[state] || state);
    TV2Client.money = (v) => new Intl.NumberFormat('vi-VN').format(Number(v)) + 'đ';
    TV2Client.date = (v) => new Intl.DateTimeFormat('vi-VN', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Ho_Chi_Minh'
    }).format(new Date(v));
    TV2Client.option = (v, text) => `<option value="${TV2Client.safe(v)}">${TV2Client.safe(text)}</option>`;
    TV2Client.choices = (rows) => rows.map(s => TV2Client.option(s.id, [s.film, s.cinema, s.room, TV2Client.date(s.starts)].join(' · '))).join('');
    TV2Client.icon = (name) => `<span class="material-symbols-outlined tv2-icon" aria-hidden="true">${name}</span>`;
    TV2Client.poster = (key) => {
        var _a;
        const basename = (_a = /^phim\/(poster-[a-z0-9-]+\.(?:webp|png|jpg))$/.exec(key || '')) === null || _a === void 0 ? void 0 : _a[1];
        return `<div class="tv2-poster">${basename ? `<img src="../assets/images/${basename}" alt="" loading="lazy">` : TV2Client.icon('movie')}</div>`;
    };
    function chip(state) {
        const tone = ['DA_THANH_TOAN', 'DA_HOAN_TIEN', 'DA_DUYET', 'DONE', 'DA_GIAI_QUYET'].includes(state)
            ? 'success'
            : ['FAILED', 'DA_HUY', 'TU_CHOI', 'HET_HAN'].includes(state)
                ? 'error'
                : ['REQUESTED', 'CHO_DUYET', 'CHO_THANH_TOAN', 'CHO_XU_LY'].includes(state)
                    ? 'warning'
                    : 'neutral';
        return `<span class="tv2-chip" data-tone="${tone}">${TV2Client.label(state)}</span>`;
    }
    TV2Client.chip = chip;
    TV2Client.tabs = (items, active, attribute) => `<div class="tv2-tabs" role="group" aria-label="Lọc danh sách">${items.map(([value, name]) => `<button type="button" data-${attribute}="${value}" aria-pressed="${value === active}">${name}</button>`).join('')}</div>`;
    class HttpError extends Error {
        constructor(status, message) {
            super(message);
            this.status = status;
        }
    }
    TV2Client.HttpError = HttpError;
    async function api(path, payload) {
        var _a;
        const response = await fetch('/api/tv2' + path, payload === undefined ? {} : {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        if (!((_a = response.headers.get('content-type')) === null || _a === void 0 ? void 0 : _a.includes('application/json'))) {
            throw new Error('Mở trang qua máy chủ TypeScript của XiTrum.');
        }
        const result = await response.json();
        if (!response.ok)
            throw new HttpError(response.status, result.message);
        return result;
    }
    TV2Client.api = api;
    function message(ctx, text, error = false) {
        var _a, _b;
        const box = ctx.root.querySelector('[data-notice]');
        if (!box)
            return;
        box.textContent = text;
        box.hidden = !text;
        box.dataset.error = String(error);
        const ui = window.XiTrumUI;
        if (text) {
            if (error)
                (_a = ui === null || ui === void 0 ? void 0 : ui.shake) === null || _a === void 0 ? void 0 : _a.call(ui, box);
            else
                (_b = ui === null || ui === void 0 ? void 0 : ui.enter) === null || _b === void 0 ? void 0 : _b.call(ui, box);
        }
    }
    TV2Client.message = message;
    function action(ctx, form, handle) {
        form.addEventListener('submit', async (event) => {
            event.preventDefault();
            const button = event.submitter;
            const data = new FormData(form);
            if (button === null || button === void 0 ? void 0 : button.name)
                data.set(button.name, button.value);
            const ui = window.XiTrumUI;
            try {
                if ((ui === null || ui === void 0 ? void 0 : ui.withButtonFeedback) && button) {
                    await ui.withButtonFeedback(button, () => handle(data), { minDelay: 240 });
                }
                else {
                    if (button)
                        button.disabled = true;
                    try {
                        await handle(data);
                    }
                    finally {
                        if (button)
                            button.disabled = false;
                    }
                }
            }
            catch (err) {
                message(ctx, err.message, true);
            }
        });
    }
    TV2Client.action = action;
    function shell(ctx, title, html) {
        window.clearInterval(ctx.clock);
        const nav = ctx.page === 'manager'
            ? '<a href="../web/trang-chu.html">Trang khách</a>'
            : '';
        ctx.root.classList.add('tv2-shell');
        ctx.root.innerHTML = `<header class="tv2-header"><h1>${title}</h1>${nav ? `<nav aria-label="Tác vụ đặt vé">${nav}</nav>` : ''}</header>
      <div class="tv2-notice" data-notice role="status" aria-live="polite" hidden></div>${html}`;
    }
    TV2Client.shell = shell;
    TV2Client.profile = (ctx) => `<div class="tv2-account"><span>${TV2Client.icon('person')} ${TV2Client.safe(ctx.session.name)}</span>
      <form data-logout><button class="secondary">Đăng xuất</button></form></div>`;
    TV2Client.policy = (ctx) => `<div class="tv2-policy">${TV2Client.icon('info')}<p>Gửi yêu cầu hủy trước giờ chiếu ít nhất
      ${ctx.session.policy.minutes % 60 === 0 ? ctx.session.policy.minutes / 60 + ' giờ' : ctx.session.policy.minutes + ' phút'}.
      Quản lý rạp duyệt và hoàn ${ctx.session.policy.percent}% số tiền thực trả.</p></div>`;
    TV2Client.refundLines = (rows) => (rows || []).map(r => `<div class="tv2-refund">${chip(r.status)}
      <strong class="tv2-mono">${TV2Client.money(r.amount)}</strong><span>${TV2Client.label(r.reason)}</span></div>`).join('');
    function login(ctx) {
        const pathname = window.location.pathname.replace(/\\/g, '/');
        const isAdmin = pathname.toLowerCase().includes('/admin/');
        const loginBase = isAdmin ? '../web/dang-nhap.html' : 'dang-nhap.html';
        const nextPath = (isAdmin ? '../admin/' : '') + (pathname.split('/').pop() || 've-cua-toi.html') + window.location.search;
        const target = `${loginBase}?next=${encodeURIComponent(nextPath)}`;
        shell(ctx, 'Yêu cầu đăng nhập', `<div class="tv2-card"><p>Đang chuyển sang trang đăng nhập XiTrum...</p><p><a href="${TV2Client.safe(target)}">Bấm vào đây nếu trình duyệt không tự chuyển</a></p></div>`);
        window.location.replace(target);
    }
    TV2Client.login = login;
    function native(ctx) {
        document.body.classList.remove('tv2-login');
        ctx.root.innerHTML = ctx.original;
        ctx.root.classList.remove('tv2-shell');
        const top = document.createElement('div');
        top.className = 'tv2-native-tools';
        top.innerHTML = TV2Client.profile(ctx) + '<div class="tv2-notice" data-notice role="status" aria-live="polite" hidden></div>';
        ctx.root.prepend(top);
    }
    TV2Client.native = native;
    function value(selector, text) {
        document.querySelectorAll(selector).forEach(el => { el.textContent = text; });
    }
    TV2Client.value = value;
    function filmDetails(item, seats = []) {
        var _a;
        const fields = {
            film: item.film,
            context: [item.film, item.cinema, TV2Client.date(item.starts)].join(' · '),
            starts: TV2Client.date(item.starts),
            cinema: item.cinema,
            room: item.room,
            location: item.cinema + ' · ' + item.room,
            showSeats: TV2Client.date(item.starts) + (seats.length ? ' · Ghế ' + seats.join(', ') : '')
        };
        for (const [key, text] of Object.entries(fields))
            value('[data-tv2-field="' + key + '"]', text);
        const basename = (_a = /^phim\/(poster-[a-z0-9-]+\.(?:webp|png|jpg))$/.exec(item.poster || '')) === null || _a === void 0 ? void 0 : _a[1];
        document.querySelectorAll('img[data-tv2-poster]').forEach(img => {
            img.hidden = !basename;
            if (basename)
                img.src = '../assets/images/' + basename;
        });
    }
    TV2Client.filmDetails = filmDetails;
    function readDraft() {
        try {
            return JSON.parse(sessionStorage.getItem(TV2Client.draftKey) || 'null');
        }
        catch (_a) {
            return null;
        }
    }
    TV2Client.readDraft = readDraft;
    function setAvailable(el, available) {
        el.setAttribute('aria-disabled', String(!available));
    }
    TV2Client.setAvailable = setAvailable;
})(TV2Client || (TV2Client = {}));
var TV2Client;
(function (TV2Client) {
    async function tickets(ctx) {
        var _a, _b, _c;
        const orders = await TV2Client.api('/orders');
        const now = Date.now();
        const group = (o) => {
            var _a;
            if (o.screening_status === 'DA_HUY' || ['DA_HUY', 'DA_HOAN_TIEN', 'HET_HAN'].includes(o.status)
                || ((_a = o.refunds) === null || _a === void 0 ? void 0 : _a.length) || (o.status === 'CHO_THANH_TOAN' && Date.parse(o.deadline) <= now))
                return 'closed';
            if ((o.tickets.length > 0 && o.tickets.every(t => t.status === 'DA_SOAT')) ||
                (Date.parse(o.starts) <= now && !o.tickets.some(t => t.canScan)))
                return 'history';
            return 'current';
        };
        TV2Client.native(ctx);
        const counts = {
            current: orders.filter(o => group(o) === 'current').length,
            history: orders.filter(o => group(o) === 'history').length,
            closed: orders.filter(o => group(o) === 'closed').length
        };
        const upcomingCountEl = ctx.root.querySelector('[data-upcoming-count]');
        if (upcomingCountEl) {
            upcomingCountEl.textContent = (counts.current < 10 ? '0' : '') + counts.current + ' vé';
        }
        const mobileSubEl = ctx.root.querySelector('[data-mobile-ticket-sub]');
        if (mobileSubEl) {
            mobileSubEl.textContent = `${ctx.session.name} • ${counts.current} vé sắp chiếu`;
        }
        const filtered = orders.filter(o => group(o) === ctx.ticketFilter);
        const tabsByGroup = { current: 'upcoming', history: 'watched', closed: 'cancelled' };
        const tabLabels = {
            current: `Sắp chiếu (${counts.current})`,
            history: `Đã xem (${counts.history})`,
            closed: `Đã huỷ (${counts.closed})`
        };
        const pref = ctx.mobile ? 'm-' : '';
        for (const [grp, key] of Object.entries(tabsByGroup)) {
            const btn = ctx.root.querySelector('#' + pref + 'tab-' + key);
            const panel = ctx.root.querySelector('#' + pref + 'panel-' + key);
            if (!btn || !panel)
                continue;
            btn.dataset.tickets = grp;
            const visible = ctx.ticketFilter === grp;
            btn.setAttribute('aria-pressed', String(visible));
            btn.setAttribute('aria-selected', String(visible));
            btn.classList.toggle('border-light-primary', visible);
            btn.classList.toggle('text-light-primary', visible);
            btn.classList.toggle('border-transparent', !visible);
            btn.classList.toggle('text-light-on-surface-variant', !visible);
            const labelSpan = btn.querySelector('span');
            if (labelSpan)
                labelSpan.textContent = tabLabels[grp];
            else
                btn.textContent = tabLabels[grp];
            panel.hidden = !visible;
            panel.classList.toggle('hidden', !visible);
            if (visible)
                (_b = (_a = window.XiTrumUI) === null || _a === void 0 ? void 0 : _a.enter) === null || _b === void 0 ? void 0 : _b.call(_a, panel);
        }
        const target = ctx.root.querySelector('#' + pref + 'panel-' + tabsByGroup[ctx.ticketFilter]);
        target.insertAdjacentHTML('beforebegin', TV2Client.policy(ctx) + '<dialog class="tv2-dialog" aria-labelledby="tv2-request-title" data-request-form></dialog>');
        const canRequestOrder = (o) => o.status === 'DA_THANH_TOAN' && o.screening_status !== 'DA_HUY' && !o.request &&
            o.tickets.every(t => t.status !== 'DA_SOAT') && Date.parse(o.starts) - Date.now() >= ctx.session.policy.minutes * 60000;
        const orderState = (o) => o.status === 'CHO_THANH_TOAN' && Date.parse(o.deadline) <= now ? 'HET_HAN' : o.status;
        const renderOrderMeta = (o) => {
            const seatList = o.tickets.length ? o.tickets.map(t => t.seat) : (o.seats || []);
            const state = orderState(o);
            const reqBlock = o.request
                ? `<div class="tv2-request-note"><strong>Yêu cầu ${TV2Client.label(o.request.type).toLowerCase()}</strong> · ${TV2Client.chip(o.request.status)}${o.request.note ? `<span>${TV2Client.safe(o.request.note)}</span>` : ''}${o.request.type === 'DOI_SUAT' && o.request.status === 'DA_DUYET' ? '<span>Đã duyệt yêu cầu. Vé mới chưa được phát hành.</span>' : ''}</div>`
                : '';
            return { seatList, state, reqBlock };
        };
        if (ctx.mobile) {
            target.innerHTML = `<div class="tv2-ticket-list">${filtered.map(o => {
                const canRequest = canRequestOrder(o);
                const { seatList, state, reqBlock } = renderOrderMeta(o);
                const canScanOrder = o.tickets.some(t => t.canScan);
                const items = o.tickets.map(t => `<li><div class="tv2-ticket-seat">${TV2Client.icon('event_seat')} <strong>${TV2Client.safe(t.seat)}</strong>
          <span class="tv2-mono">${TV2Client.safe(t.code)}</span> ${TV2Client.chip(t.status)}</div></li>`).join('');
                const orderQr = canScanOrder
                    ? `<details class="tv2-qr"><summary>${TV2Client.icon('qr_code_2')} Xem mã QR vào rạp${seatList.length > 1 ? ` (dùng chung ${seatList.length} ghế)` : ''}</summary><img loading="lazy" width="220" height="220"
              src="/api/tv2/qr?order=${encodeURIComponent(o.id)}" alt="Mã QR hóa đơn ${TV2Client.safe(o.code)}"></details>`
                    : '';
                return `<article class="tv2-card tv2-ticket"><div class="tv2-film">${TV2Client.poster(o.poster)}<div>
          <span class="tv2-mono tv2-code">${TV2Client.safe(o.code)}</span><h2>${TV2Client.safe(o.film)}</h2>
          <p class="tv2-meta">${TV2Client.icon('location_on')} ${TV2Client.safe(o.cinema)} · ${TV2Client.safe(o.room)}</p><p class="tv2-meta tv2-mono">${TV2Client.icon('schedule')} ${TV2Client.date(o.starts)}</p>
          </div><div class="tv2-ticket-total">${TV2Client.chip(state)}<strong class="tv2-mono">${TV2Client.money(o.amount)}</strong></div></div>
          ${items ? `<ul class="tv2-ticket-items">${items}</ul>` : ''}
          ${orderQr}
          ${TV2Client.refundLines(o.refunds)}${reqBlock}
          <div class="tv2-actions">
          ${o.status === 'CHO_THANH_TOAN' && Date.parse(o.deadline) > Date.now() ? `<a class="tv2-button" href="thanh-toan.html?order=${o.id}">Thanh toán</a>` : ''}
          ${canRequest ? `<button type="button" class="tv2-button secondary" data-request="${o.id}" data-kind="DOI_SUAT">Đổi suất</button>
            <button type="button" class="tv2-button danger" data-request="${o.id}" data-kind="HUY_VE">Yêu cầu hủy vé</button>` : ''}
          <a class="tv2-link-muted" href="khieu-nai.html?order=${o.id}">Gửi khiếu nại</a></div></article>`;
            }).join('') || '<div class="tv2-card tv2-empty"><p>Chưa có vé trong mục này.</p><a class="tv2-button" href="trang-chu.html#phim">Chọn phim ngay</a></div>'}</div>`;
        }
        else {
            let activeId = ((_c = filtered[0]) === null || _c === void 0 ? void 0 : _c.id) || '';
            const renderDesktop = () => {
                if (!filtered.length) {
                    target.innerHTML = `<div class="lg:col-span-12 md:col-span-2 tv2-card tv2-empty"><p>Chưa có vé trong mục này.</p><a class="tv2-button" href="trang-chu.html#phim">Chọn phim ngay</a></div>`;
                    return;
                }
                const activeOrder = filtered.find(o => o.id === activeId) || filtered[0];
                activeId = activeOrder.id;
                const cardsHtml = filtered.map(o => {
                    const isSelected = o.id === activeId;
                    const canRequest = canRequestOrder(o);
                    const { seatList, state, reqBlock } = renderOrderMeta(o);
                    const seatText = seatList.length ? seatList.join(', ') : '—';
                    const stubSeats = seatList.length ? seatList.slice(0, 3).join(' • ') + (seatList.length > 3 ? '…' : '') : o.room;
                    const scanTicket = o.tickets.find(t => t.canScan);
                    return `<article class="tv2-stitch-ticket${isSelected ? ' is-active' : ''}" data-select-order="${TV2Client.safe(o.id)}">
            <div class="tv2-stitch-ticket__body">
              <div class="tv2-stitch-ticket__top">
                ${TV2Client.poster(o.poster)}
                <div class="tv2-stitch-ticket__info">
                  <div class="tv2-stitch-ticket__badges">
                    <span class="tv2-badge-room">${TV2Client.safe(o.room)}</span>
                    ${TV2Client.chip(state)}
                  </div>
                  <h2>${TV2Client.safe(o.film)}</h2>
                  <div class="tv2-stitch-ticket__meta">
                    <span>${TV2Client.icon('schedule')} <span class="tv2-mono">${TV2Client.date(o.starts)}</span></span>
                    <span>${TV2Client.icon('location_on')} ${TV2Client.safe(o.cinema)} · ${TV2Client.safe(o.room)}</span>
                    <span>${TV2Client.icon('event_seat')} <strong class="tv2-mono">Ghế: ${TV2Client.safe(seatText)}</strong></span>
                    <span>${TV2Client.icon('payments')} <strong class="tv2-mono tv2-price-accent">${TV2Client.money(o.amount)}</strong></span>
                  </div>
                </div>
              </div>
              ${TV2Client.refundLines(o.refunds)}${reqBlock}
              <div class="tv2-stitch-ticket__foot">
                <span class="tv2-mono tv2-code">Mã đặt vé: ${TV2Client.safe(o.code)}</span>
                <div class="tv2-actions">
                  ${o.status === 'CHO_THANH_TOAN' && Date.parse(o.deadline) > Date.now() ? `<a class="tv2-button" href="thanh-toan.html?order=${o.id}">Thanh toán</a>` : ''}
                  ${canRequest ? `<button type="button" class="tv2-button secondary" data-request="${o.id}" data-kind="DOI_SUAT">Đổi suất</button>
                    <button type="button" class="tv2-button danger" data-request="${o.id}" data-kind="HUY_VE">Hủy vé</button>` : ''}
                  <a class="tv2-link-muted" href="khieu-nai.html?order=${o.id}">Khiếu nại</a>
                  <button type="button" class="tv2-button ${isSelected ? '' : 'secondary'}" data-pick-qr="${TV2Client.safe(o.id)}">
                    ${TV2Client.icon('qr_code_2')} ${isSelected ? 'Đang xem QR' : (scanTicket ? 'Xem mã QR' : 'Xem chi tiết')}
                  </button>
                </div>
              </div>
            </div>
            <div class="tv2-stitch-ticket__perf" aria-hidden="true"><span></span><i></i><span></span></div>
            <div class="tv2-stitch-ticket__stub">
              <div class="tv2-stitch-ticket__stub-qr">
                ${scanTicket
                        ? `<img loading="lazy" src="/api/tv2/qr?order=${encodeURIComponent(o.id)}" alt="QR hóa đơn ${TV2Client.safe(o.code)}">`
                        : `<span class="material-symbols-outlined" aria-hidden="true">qr_code_2</span>`}
              </div>
              <span class="tv2-mono">${TV2Client.safe(stubSeats)}</span>
            </div>
          </article>`;
                }).join('');
                const activeSeats = activeOrder.tickets.length ? activeOrder.tickets.map(t => t.seat) : (activeOrder.seats || []);
                const canScanActive = activeOrder.tickets.some(t => t.canScan);
                const canReqActive = canRequestOrder(activeOrder);
                const passHtml = `<aside class="tv2-pass-card">
          <div class="tv2-pass-card__head">
            <div>
              <span class="tv2-pass-card__kicker">Thẻ vào rạp điện tử</span>
              <strong class="tv2-mono">${TV2Client.safe(activeOrder.code)}</strong>
            </div>
            <span class="tv2-pass-card__badge">${canScanActive ? 'Sẵn sàng' : TV2Client.label(orderState(activeOrder))}</span>
          </div>
          <div class="tv2-pass-card__qr">
            ${canScanActive
                    ? `<img src="/api/tv2/qr?order=${encodeURIComponent(activeOrder.id)}" alt="Mã QR hóa đơn ${TV2Client.safe(activeOrder.code)}">
                 <p>Đưa mã QR này tại cổng soát vé trước giờ chiếu 15 phút để vào phòng chiếu${activeSeats.length > 1 ? ` (dùng chung cho cả ${activeSeats.length} vé)` : ''}.</p>`
                    : `<div class="tv2-pass-card__qr-empty">${TV2Client.icon('confirmation_number')}<p>Đơn hiện chưa có mã QR vào rạp (${TV2Client.label(orderState(activeOrder))}).</p></div>`}
          </div>
          <dl class="tv2-pass-card__details">
            <div><dt>Phim</dt><dd><strong>${TV2Client.safe(activeOrder.film)}</strong></dd></div>
            <div><dt>Cụm rạp</dt><dd>${TV2Client.safe(activeOrder.cinema)}</dd></div>
            <div><dt>Phòng chiếu</dt><dd>${TV2Client.safe(activeOrder.room)}</dd></div>
            <div><dt>Suất chiếu</dt><dd class="tv2-mono">${TV2Client.date(activeOrder.starts)}</dd></div>
            <div><dt>Ghế đã đặt</dt><dd class="tv2-mono">${TV2Client.safe(activeSeats.join(', ') || '—')} (${activeSeats.length} vé)</dd></div>
            <div><dt>Mã hóa đơn</dt><dd class="tv2-mono" data-pass-code-label>${TV2Client.safe(activeOrder.code)}</dd></div>
            <div class="tv2-pass-card__total"><dt>Tổng thanh toán</dt><dd class="tv2-mono">${TV2Client.money(activeOrder.amount)}</dd></div>
          </dl>
          <div class="tv2-pass-card__actions">
            ${activeOrder.status === 'CHO_THANH_TOAN' && Date.parse(activeOrder.deadline) > Date.now()
                    ? `<a class="tv2-button tv2-button--full" href="thanh-toan.html?order=${activeOrder.id}">Thanh toán ngay</a>`
                    : ''}
            ${canReqActive ? `<button type="button" class="tv2-button danger tv2-button--full" data-request="${activeOrder.id}" data-kind="HUY_VE">Yêu cầu hủy vé</button>` : ''}
            <a class="tv2-button secondary tv2-button--full" href="khieu-nai.html?order=${activeOrder.id}">Hỗ trợ &amp; Khiếu nại đơn này</a>
          </div>
        </aside>`;
                target.innerHTML = `<div class="tv2-tickets-workspace">
          <div class="tv2-ticket-list">${cardsHtml}</div>
          ${passHtml}
        </div>`;
                for (const btn of target.querySelectorAll('[data-pick-qr]')) {
                    btn.addEventListener('click', () => {
                        activeId = btn.dataset.pickQr;
                        renderDesktop();
                    });
                }
                bindRequestButtons();
            };
            const bindRequestButtons = () => {
                for (const button of target.querySelectorAll('[data-request]')) {
                    button.addEventListener('click', () => { void openRequestDialog(button); });
                }
            };
            renderDesktop();
        }
        async function openRequestDialog(button) {
            try {
                const order = button.dataset.request;
                const type = button.dataset.kind;
                const exchange = type === 'DOI_SUAT';
                const screenings = exchange ? await TV2Client.api('/screenings?exchange=' + encodeURIComponent(order)) : [];
                if (exchange && !screenings.length)
                    return TV2Client.message(ctx, 'Chưa có suất phù hợp.', true);
                const panel = ctx.root.querySelector('[data-request-form]');
                panel.innerHTML = `<form class="tv2-form"><h2 id="tv2-request-title">${exchange ? 'Yêu cầu đổi suất' : 'Yêu cầu hủy vé'}</h2>
          ${exchange ? `<label>Suất muốn đổi <select name="target">${TV2Client.choices(screenings)}</select></label>` : TV2Client.policy(ctx)}
          <label>Lý do <textarea name="reason" maxlength="255" required></textarea></label>
          <p class="tv2-dialog-error" hidden role="alert"></p>
          <div class="tv2-actions"><button class="tv2-button ${exchange ? '' : 'danger'}">Gửi yêu cầu</button><button type="button" class="tv2-button secondary" data-close>Đóng</button></div></form>`;
                panel.querySelector('[data-close]').addEventListener('click', () => panel.close());
                panel.addEventListener('close', () => button.focus(), { once: true });
                TV2Client.action(ctx, panel.querySelector('form'), async (f) => {
                    try {
                        await TV2Client.api('/requests', { order, type, target: f.get('target'), reason: f.get('reason') });
                    }
                    catch (error) {
                        const feedback = panel.querySelector('.tv2-dialog-error');
                        feedback.textContent = error.message;
                        feedback.hidden = false;
                        return;
                    }
                    panel.close();
                    await ctx.render();
                    TV2Client.message(ctx, 'Đã gửi yêu cầu cho quản lý rạp.');
                });
                panel.showModal();
                panel.querySelector('textarea').focus();
            }
            catch (err) {
                TV2Client.message(ctx, err.message, true);
            }
        }
        if (ctx.mobile) {
            for (const button of ctx.root.querySelectorAll('[data-request]')) {
                button.addEventListener('click', () => { void openRequestDialog(button); });
            }
        }
        for (const button of ctx.root.querySelectorAll('[data-tickets]')) {
            button.addEventListener('click', () => {
                ctx.ticketFilter = button.dataset.tickets;
                void ctx.render()
                    .then(() => { var _a; return (_a = ctx.root.querySelector('[data-tickets][aria-pressed=true]')) === null || _a === void 0 ? void 0 : _a.focus(); })
                    .catch(error => TV2Client.message(ctx, error.message, true));
            });
        }
    }
    TV2Client.tickets = tickets;
})(TV2Client || (TV2Client = {}));
var TV2Client;
(function (TV2Client) {
    async function seatSelection(ctx) {
        TV2Client.native(ctx);
        const screenings = await TV2Client.api('/screenings');
        const select = ctx.root.querySelector('[data-screening]');
        const seatPanel = ctx.root.querySelector('[data-seat-map]');
        const reserve = document.querySelector('[data-reserve]');
        TV2Client.setAvailable(reserve, false);
        if (!screenings.length) {
            TV2Client.message(ctx, 'Hiện không có suất mở bán.', true);
            return;
        }
        const normSlug = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        const CANON_TITLE = {
            'bien-nien-su-hanh-tinh-cat': 'Dune: Hành Tinh Cát – Phần Hai',
            'dune-hanh-tinh-cat-phan-mot': 'Dune: Hành Tinh Cát (Phần Một)',
            'mua-dong-ha-noi-1946': 'Đào, Phở và Piano',
            'khu-vuon-den-long': 'Vùng Đất Linh Hồn',
            'lau-dai-di-dong-cua-howl': 'Lâu Đài Di Động Của Howl',
            'hang-xom-cua-toi-la-totoro': 'Hàng Xóm Của Tôi Là Totoro',
            'cong-chua-mononoke': 'Công Chúa Mononoke',
            'mat-ma-dem-mua': 'Người Dơi: Vạch Trần Sự Thật'
        };
        for (const item of screenings) {
            const k = normSlug(item.slug || item.film);
            if (CANON_TITLE[k])
                item.film = CANON_TITLE[k];
        }
        const wantedScreening = ctx.params.get('screening');
        const wantedMovie = normSlug(ctx.params.get('movie') || '');
        const wantedDate = (ctx.params.get('date') || '').trim();
        const prior = TV2Client.readDraft();
        const todayKey = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Ho_Chi_Minh',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).format(new Date());
        const dayInfo = (iso) => {
            const d = new Date(iso);
            const key = new Intl.DateTimeFormat('en-CA', {
                timeZone: 'Asia/Ho_Chi_Minh',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit'
            }).format(d);
            const weekday = key === todayKey
                ? 'Hôm nay'
                : new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', weekday: 'short' }).format(d);
            const ddmm = new Intl.DateTimeFormat('vi-VN', {
                timeZone: 'Asia/Ho_Chi_Minh',
                day: '2-digit',
                month: '2-digit'
            }).format(d);
            const time = new Intl.DateTimeFormat('vi-VN', {
                timeZone: 'Asia/Ho_Chi_Minh',
                hour: '2-digit',
                minute: '2-digit',
                hour12: false
            }).format(d);
            return { key, weekday, ddmm, time, label: `${weekday} · ${ddmm}` };
        };
        // Build distinct movie list so user selects 1. Movie -> 2. Date -> 3. Showtime
        const moviesBySlug = new Map();
        for (const item of screenings) {
            const s = normSlug(item.slug || item.film);
            if (!moviesBySlug.has(s))
                moviesBySlug.set(s, item.film);
        }
        let initialMovie = '';
        let initialDate = '';
        if (wantedScreening) {
            const matched = screenings.find(item => String(item.id) === String(wantedScreening));
            if (matched) {
                initialMovie = normSlug(matched.slug || matched.film);
                initialDate = dayInfo(matched.starts).key;
            }
        }
        if (!initialMovie && wantedMovie && moviesBySlug.has(wantedMovie)) {
            initialMovie = wantedMovie;
        }
        if (!initialMovie && (prior === null || prior === void 0 ? void 0 : prior.screening.id)) {
            const matchedPrior = screenings.find(item => String(item.id) === String(prior.screening.id));
            if (matchedPrior) {
                initialMovie = normSlug(matchedPrior.slug || matchedPrior.film);
                if (!initialDate)
                    initialDate = dayInfo(matchedPrior.starts).key;
            }
        }
        if (!initialMovie) {
            initialMovie = Array.from(moviesBySlug.keys())[0] || '';
        }
        if (!initialDate && wantedDate) {
            initialDate = wantedDate;
        }
        const filterForMovie = (movieSlug) => {
            const list = movieSlug ? screenings.filter(item => normSlug(item.slug || item.film) === movieSlug) : screenings;
            return list.length ? list : screenings;
        };
        const datesForMovie = (movieSlug) => {
            const list = filterForMovie(movieSlug);
            const map = new Map();
            for (const item of list) {
                const info = dayInfo(item.starts);
                const existing = map.get(info.key);
                if (existing)
                    existing.count += 1;
                else
                    map.set(info.key, { key: info.key, weekday: info.weekday, ddmm: info.ddmm, label: info.label, count: 1 });
            }
            return Array.from(map.values()).sort((a, b) => a.key.localeCompare(b.key));
        };
        const filterForMovieAndDate = (movieSlug, dateKey) => {
            const byMovie = filterForMovie(movieSlug);
            if (!dateKey)
                return byMovie;
            const byDate = byMovie.filter(item => dayInfo(item.starts).key === dateKey);
            return byDate.length ? byDate : byMovie;
        };
        const screeningChoices = (rows) => rows.map(s => {
            const info = dayInfo(s.starts);
            return TV2Client.option(s.id, [info.time, s.cinema, s.room, info.ddmm].join(' · '));
        }).join('');
        const pickerHost = ctx.root.querySelector('[data-booking-picker]')
            || select.closest('.tv2-screening-picker')
            || select.parentElement;
        let movieSelect = ctx.root.querySelector('[data-movie-filter]');
        let datePillsHost = ctx.root.querySelector('[data-date-pills]');
        let timeChipsHost = ctx.root.querySelector('[data-showtime-chips]');
        if (pickerHost && !movieSelect) {
            pickerHost.classList.add('tv2-booking-steps');
            const movieWrap = document.createElement('label');
            movieWrap.className = 'tv2-native-input tv2-step-select';
            movieWrap.innerHTML = '<span class="tv2-step-label"><span class="tv2-step-badge" aria-hidden="true">1</span> Chọn phim</span>';
            movieSelect = document.createElement('select');
            movieSelect.dataset.movieFilter = 'true';
            movieSelect.className = select.className;
            movieWrap.appendChild(movieSelect);
            const dateGroup = document.createElement('div');
            dateGroup.className = 'tv2-step-group';
            dateGroup.innerHTML = '<span class="tv2-step-label"><span class="tv2-step-badge" aria-hidden="true">2</span> Chọn ngày chiếu</span>';
            datePillsHost = document.createElement('div');
            datePillsHost.className = 'tv2-date-pills';
            datePillsHost.dataset.datePills = 'true';
            datePillsHost.setAttribute('role', 'group');
            datePillsHost.setAttribute('aria-label', 'Chọn ngày chiếu');
            dateGroup.appendChild(datePillsHost);
            const timeChipsWrap = document.createElement('div');
            timeChipsWrap.className = 'tv2-time-chips';
            timeChipsWrap.dataset.showtimeChips = 'true';
            timeChipsWrap.setAttribute('role', 'group');
            timeChipsWrap.setAttribute('aria-label', 'Chọn khung giờ chiếu');
            timeChipsHost = timeChipsWrap;
            pickerHost.insertBefore(dateGroup, pickerHost.firstChild);
            pickerHost.insertBefore(movieWrap, pickerHost.firstChild);
            pickerHost.appendChild(timeChipsWrap);
        }
        if (movieSelect) {
            movieSelect.innerHTML = Array.from(moviesBySlug.entries())
                .map(([slug, title]) => `<option value="${TV2Client.safe(slug)}">${TV2Client.safe(title)}</option>`)
                .join('');
            if (initialMovie)
                movieSelect.value = initialMovie;
        }
        let selectedDateKey = initialDate;
        let currentSeats = [];
        let version = 0;
        function renderTimeChips(list) {
            if (!timeChipsHost)
                return;
            timeChipsHost.innerHTML = list.map(s => {
                const info = dayInfo(s.starts);
                const active = String(s.id) === String(select.value);
                return `<button type="button" class="tv2-time-chip${active ? ' is-active' : ''}" data-time-pick="${TV2Client.safe(s.id)}" aria-pressed="${active}">
          <span class="tv2-time-chip__hour">${TV2Client.safe(info.time)}</span>
          <span class="tv2-time-chip__meta">${TV2Client.safe(s.cinema)} · ${TV2Client.safe(s.room)}</span>
        </button>`;
            }).join('');
            timeChipsHost.querySelectorAll('[data-time-pick]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const sid = btn.dataset.timePick || '';
                    if (!sid || select.value === sid)
                        return;
                    select.value = sid;
                    renderTimeChips(list);
                    void loadSeats();
                });
            });
        }
        function renderDatePills(movieSlug, preferredScreeningId) {
            var _a;
            const days = datesForMovie(movieSlug);
            if (!days.some(d => d.key === selectedDateKey)) {
                selectedDateKey = ((_a = days[0]) === null || _a === void 0 ? void 0 : _a.key) || '';
            }
            if (datePillsHost) {
                datePillsHost.innerHTML = days.map(d => {
                    const active = d.key === selectedDateKey;
                    return `<button type="button" class="tv2-date-pill${active ? ' is-active' : ''}" data-date-pick="${TV2Client.safe(d.key)}" aria-pressed="${active}">
            <span class="tv2-date-pill__day">${TV2Client.safe(d.weekday)}</span>
            <strong class="tv2-date-pill__date">${TV2Client.safe(d.ddmm)}</strong>
            <span class="tv2-date-pill__count">${d.count} suất</span>
          </button>`;
                }).join('');
                datePillsHost.querySelectorAll('[data-date-pick]').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const nextDate = btn.dataset.datePick || '';
                        if (!nextDate || nextDate === selectedDateKey)
                            return;
                        selectedDateKey = nextDate;
                        renderDatePills(movieSlug);
                        void loadSeats();
                    });
                });
            }
            const list = filterForMovieAndDate(movieSlug, selectedDateKey);
            select.innerHTML = screeningChoices(list);
            if (preferredScreeningId && list.some(item => String(item.id) === String(preferredScreeningId))) {
                select.value = String(preferredScreeningId);
            }
            else if (list.length) {
                select.value = String(list[0].id);
            }
            renderTimeChips(list);
        }
        const preferredInitialScreening = wantedScreening || (!wantedMovie && !wantedDate ? prior === null || prior === void 0 ? void 0 : prior.screening.id : undefined);
        renderDatePills(initialMovie, preferredInitialScreening);
        function selectedIds() {
            const ids = [];
            for (const input of seatPanel.querySelectorAll('input:checked')) {
                ids.push(Number(input.value));
                if (input.dataset.pair)
                    ids.push(Number(input.dataset.pair));
            }
            return ids;
        }
        function updateSelection() {
            const checked = new Set(selectedIds());
            const selected = currentSeats.filter(seat => checked.has(seat.id));
            TV2Client.value('#total-price,#m-total-price', TV2Client.money(selected.reduce((sum, seat) => sum + Number(seat.price), 0)));
            TV2Client.value('#seat-count', (selected.length > 0 && selected.length < 10 ? '0' : '') + selected.length + ' ghế');
            const ui = window.XiTrumUI;
            document.querySelectorAll('#total-price,#m-total-price,#seat-count').forEach(el => { var _a; return (_a = ui === null || ui === void 0 ? void 0 : ui.pulse) === null || _a === void 0 ? void 0 : _a.call(ui, el); });
            TV2Client.value('#m-seat-summary', selected.length > 8
                ? 'Mỗi đơn chọn tối đa 8 ghế.'
                : selected.length
                    ? selected.map(seat => seat.label).join(', ')
                    : 'Chưa chọn ghế');
            const desktopList = document.getElementById('selected-seats-list');
            if (desktopList) {
                if (selected.length > 8) {
                    desktopList.innerHTML = '<span class="tv2-seat-pill tv2-seat-pill--error">Mỗi đơn chọn tối đa 8 ghế.</span>';
                }
                else if (!selected.length) {
                    desktopList.innerHTML = '<span class="tv2-seat-empty">Chưa chọn ghế nào</span>';
                }
                else {
                    desktopList.innerHTML = selected.map(seat => {
                        const tag = seat.type === 'VIP' ? ' (VIP)' : seat.type === 'SWEETBOX' ? ' (Đôi)' : '';
                        return `<span class="tv2-seat-pill">${TV2Client.safe(seat.label + tag)}</span>`;
                    }).join('');
                }
            }
            TV2Client.setAvailable(reserve, selected.length > 0 && selected.length <= 8);
        }
        async function loadSeats() {
            var _a, _b, _c, _d;
            const requested = ++version;
            const screening = screenings.find(item => item.id === select.value);
            if (!screening)
                return;
            TV2Client.filmDetails(screening);
            currentSeats = [];
            updateSelection();
            seatPanel.disabled = true;
            seatPanel.innerHTML = '<legend>Chọn ghế</legend><p role="status">Đang tải sơ đồ ghế…</p>';
            try {
                const seats = await TV2Client.api('/seats?map=1&screening=' + encodeURIComponent(select.value));
                if (requested !== version)
                    return;
                currentSeats = seats;
                const seatsById = new Map(seats.map(seat => [seat.id, seat]));
                const rows = new Map();
                for (const seat of seats) {
                    if (!rows.has(seat.row))
                        rows.set(seat.row, []);
                    rows.get(seat.row).push(seat);
                }
                const columns = Math.max(1, ...seats.map(seat => seat.number));
                const fmtK = (price) => Number(price) > 0 ? Math.round(Number(price) / 1000) + 'k' : '';
                const stdSample = seats.find(seat => seat.type !== 'VIP' && seat.type !== 'SWEETBOX' && Number(seat.price) > 0);
                const vipSample = seats.find(seat => seat.type === 'VIP' && Number(seat.price) > 0);
                const sbSample = seats.find(seat => seat.type === 'SWEETBOX' && Number(seat.price) > 0);
                const sbPrice = sbSample
                    ? Number(sbSample.price) + Number((_b = (sbSample.pairId ? (_a = seatsById.get(sbSample.pairId)) === null || _a === void 0 ? void 0 : _a.price : 0)) !== null && _b !== void 0 ? _b : 0)
                    : 0;
                const stdLabel = stdSample && fmtK(stdSample.price) ? `Ghế thường (${fmtK(stdSample.price)})` : 'Ghế thường';
                const vipLabel = vipSample && fmtK(vipSample.price) ? `Ghế VIP (${fmtK(vipSample.price)})` : 'Ghế VIP';
                const sbLabel = sbPrice > 0 ? `Sweetbox (${fmtK(sbPrice)})` : 'Sweetbox';
                const screenTitle = `MÀN HÌNH • ${screening.cinema.toUpperCase()} • ${screening.room.toUpperCase()}`;
                seatPanel.innerHTML = `<legend class="sr-only">Chọn ghế người lớn</legend>
          <div class="tv2-screen-wrap">
            <div class="tv2-screen-bar" aria-hidden="true"></div>
            <span class="tv2-screen-label">${TV2Client.safe(screenTitle)}</span>
          </div>
          <div class="tv2-seat-scroll"><div class="tv2-seats" style="--seat-columns:${columns}">
            ${Array.from(rows.entries()).map(([rowName, items]) => {
                    const rowType = items.every(s => s.type === 'SWEETBOX')
                        ? 'SWEETBOX'
                        : items.some(s => s.type === 'VIP')
                            ? 'VIP'
                            : 'STANDARD';
                    return `<div class="tv2-seat-row-wrap" data-row-type="${rowType}">
                <span class="tv2-row-label" aria-hidden="true">${TV2Client.safe(rowName)}</span>
                <div class="tv2-seat-row">
                  ${items.map(seat => {
                        var _a;
                        const pair = seat.type === 'SWEETBOX' && seat.pairId ? seatsById.get(seat.pairId) : undefined;
                        const joined = (pair === null || pair === void 0 ? void 0 : pair.type) === 'SWEETBOX' && pair.pairId === seat.id && pair.row === seat.row && Math.abs(pair.number - seat.number) === 1 ? pair : undefined;
                        if (joined && seat.number > joined.number)
                            return '';
                        const available = seat.available && (seat.type !== 'SWEETBOX' || (joined === null || joined === void 0 ? void 0 : joined.available) === true);
                        const code = joined ? seat.label + '–' + joined.label : seat.label;
                        const category = seat.type === 'VIP' ? 'VIP' : seat.type === 'SWEETBOX' ? 'Sweetbox' : 'Ghế thường';
                        const description = [code, category, available ? TV2Client.money(Number(seat.price) + Number((_a = joined === null || joined === void 0 ? void 0 : joined.price) !== null && _a !== void 0 ? _a : 0)) : 'Đã đặt'].join(' · ');
                        return `<label class="tv2-seat" data-seat-type="${TV2Client.safe(seat.type)}" title="${TV2Client.safe(description)}"
                      style="grid-column:${seat.number}${joined ? ' / span 2' : ''}">
                      <input name="seats" type="checkbox" value="${seat.id}" ${joined ? `data-pair="${joined.id}"` : ''}
                        aria-label="${TV2Client.safe(description)}" ${available ? '' : 'disabled'}>
                      <span aria-hidden="true">${TV2Client.safe(code)}</span></label>`;
                    }).join('')}
                </div>
              </div>`;
                }).join('')}
          </div></div>
          <div class="tv2-seat-key">
            <span class="std">${stdLabel}</span>
            ${seats.some(seat => seat.type === 'VIP') ? `<span class="vip">${vipLabel}</span>` : ''}
            ${seats.some(seat => seat.type === 'SWEETBOX') ? `<span class="pair">${sbLabel}</span>` : ''}
            <span class="selected">Đang chọn</span>
            <span class="booked">Đã đặt</span>
          </div>`;
                if (requested === 1 && (prior === null || prior === void 0 ? void 0 : prior.screening.id) === screening.id) {
                    const saved = new Set(prior.seats.map(seat => seat.id));
                    for (const input of seatPanel.querySelectorAll('input:not(:disabled)')) {
                        input.checked = saved.has(Number(input.value));
                    }
                }
                seatPanel.disabled = false;
                (_d = (_c = window.XiTrumUI) === null || _c === void 0 ? void 0 : _c.enter) === null || _d === void 0 ? void 0 : _d.call(_c, seatPanel);
                updateSelection();
                if (!seats.some(seat => seat.available))
                    TV2Client.message(ctx, 'Suất này đã hết ghế trống.', true);
            }
            catch (err) {
                if (requested === version)
                    TV2Client.message(ctx, err.message, true);
            }
        }
        seatPanel.addEventListener('change', updateSelection);
        if (movieSelect) {
            movieSelect.addEventListener('change', () => {
                renderDatePills(movieSelect.value);
                void loadSeats();
            });
        }
        select.addEventListener('change', () => {
            const movieSlug = movieSelect ? movieSelect.value : initialMovie;
            renderTimeChips(filterForMovieAndDate(movieSlug, selectedDateKey));
            void loadSeats();
        });
        reserve.addEventListener('click', event => {
            event.preventDefault();
            const screening = screenings.find(item => item.id === select.value);
            if (!screening || reserve.getAttribute('aria-disabled') === 'true')
                return;
            const checked = new Set(selectedIds());
            sessionStorage.setItem(TV2Client.draftKey, JSON.stringify({ screening, seats: currentSeats.filter(seat => checked.has(seat.id)) }));
            const ui = window.XiTrumUI;
            if (ui === null || ui === void 0 ? void 0 : ui.navigate)
                ui.navigate('combo.html');
            else
                location.assign('combo.html');
        });
        await loadSeats();
    }
    TV2Client.seatSelection = seatSelection;
    async function combo(ctx) {
        var _a, _b;
        TV2Client.native(ctx);
        const draft = TV2Client.readDraft();
        if (!(draft === null || draft === void 0 ? void 0 : draft.seats.length)) {
            location.replace('chon-ghe.html');
            return;
        }
        const { screening, seats } = draft;
        TV2Client.filmDetails(screening, seats.map(seat => seat.label));
        const fare = seats.reduce((sum, seat) => sum + Number(seat.price), 0);
        TV2Client.value('[data-tv2-field="fare"]', TV2Client.money(fare));
        TV2Client.value('[data-tv2-field="fareLabel"]', 'Vé xem phim (' + seats.length + ' ghế)');
        const catalog = await TV2Client.api('/products?screening=' + encodeURIComponent(screening.id));
        const container = ctx.root.querySelector('[data-products]');
        container.innerHTML = catalog.map(p => {
            var _a, _b;
            const image = (_b = (_a = p.image) === null || _a === void 0 ? void 0 : _a.match(/^combo\/([a-z0-9-]+\.(?:png|webp|jpg))$/)) === null || _b === void 0 ? void 0 : _b[1];
            return `<article class="tv2-card tv2-product">
        ${image ? `<img src="../assets/images/${image}" alt="" loading="lazy">` : TV2Client.icon('fastfood')}
        <div><h2>${TV2Client.safe(p.name)}</h2><p>${TV2Client.safe(p.description)}</p><strong>${TV2Client.money(p.price)}</strong>
        <label class="tv2-native-input">Số lượng <input data-product="${p.id}" type="number" min="0" max="10" step="1" value="0"></label>
        </div></article>`;
        }).join('') || '<p>Rạp chưa có bắp nước đang bán. Bạn có thể tiếp tục.</p>';
        const quantities = [...container.querySelectorAll('[data-product]')];
        const selected = () => quantities.filter(input => Number(input.value) > 0).map(input => ({ id: Number(input.dataset.product), quantity: Number(input.value) }));
        const refresh = () => {
            const lines = selected().map(line => (Object.assign(Object.assign({}, line), { product: catalog.find(p => p.id === line.id) })));
            const total = lines.reduce((sum, line) => sum + line.quantity * line.product.price, 0);
            TV2Client.value('#grand-total,#m-grand-total', TV2Client.money(fare + total));
            const ui = window.XiTrumUI;
            document.querySelectorAll('#grand-total,#m-grand-total').forEach(el => { var _a; return (_a = ui === null || ui === void 0 ? void 0 : ui.pulse) === null || _a === void 0 ? void 0 : _a.call(ui, el); });
            TV2Client.value('#m-snack-summary', 'Tạm tính · ' + seats.length + ' ghế' + (lines.length ? ' · ' + lines.reduce((n, line) => n + line.quantity, 0) + ' món' : ''));
            const summary = ctx.root.querySelector('#snack-summary-list');
            if (summary) {
                summary.innerHTML = lines.map(line => `<p>${line.quantity} × ${TV2Client.safe(line.product.name)} · ${TV2Client.money(line.quantity * line.product.price)}</p>`).join('') || '<p>Chưa chọn bắp nước.</p>';
            }
        };
        container.addEventListener('input', refresh);
        (_a = ctx.root.querySelector('#clear-snacks-btn')) === null || _a === void 0 ? void 0 : _a.addEventListener('click', () => {
            quantities.forEach(input => { input.value = '0'; });
            refresh();
        });
        const promo = ctx.root.querySelector('#d-promo-input,#m-promo-input');
        promo.maxLength = 50;
        (_b = ctx.root.querySelector('#d-apply-promo,#m-apply-promo')) === null || _b === void 0 ? void 0 : _b.addEventListener('click', () => {
            promo.value = promo.value.trim().toUpperCase();
            TV2Client.message(ctx, promo.value ? 'Mã ' + promo.value + ' sẽ được kiểm tra khi giữ ghế.' : 'Nhập mã khuyến mãi để sử dụng.', !promo.value);
        });
        const button = document.querySelector('#pay-btn');
        button.addEventListener('click', async (event) => {
            event.preventDefault();
            if (button.getAttribute('aria-disabled') === 'true')
                return;
            if (quantities.some(input => !input.checkValidity())) {
                TV2Client.message(ctx, 'Số lượng mỗi món phải từ 0 đến 10.', true);
                return;
            }
            TV2Client.setAvailable(button, false);
            const ui = window.XiTrumUI;
            try {
                const runCreate = () => TV2Client.api('/orders', {
                    screening: screening.id,
                    seats: seats.map(seat => seat.id),
                    products: selected(),
                    promo: promo.value.trim().toUpperCase(),
                    mobile: ctx.mobile
                });
                const order = (ui === null || ui === void 0 ? void 0 : ui.withButtonFeedback)
                    ? await ui.withButtonFeedback(button, runCreate, { minDelay: 320, loadingText: 'Đang giữ ghế...' })
                    : await runCreate();
                sessionStorage.removeItem(TV2Client.draftKey);
                if (ui === null || ui === void 0 ? void 0 : ui.navigate)
                    ui.navigate('thanh-toan.html?order=' + encodeURIComponent(order.id));
                else
                    location.assign('thanh-toan.html?order=' + encodeURIComponent(order.id));
            }
            catch (error) {
                TV2Client.message(ctx, error.message, true);
                TV2Client.setAvailable(button, true);
            }
        });
        refresh();
    }
    TV2Client.combo = combo;
})(TV2Client || (TV2Client = {}));
var TV2Client;
(function (TV2Client) {
    async function checkout(ctx) {
        var _a, _b, _c;
        TV2Client.native(ctx);
        window.clearInterval(ctx.clock);
        const orders = await TV2Client.api('/orders');
        const order = orders.find(o => o.id === ctx.params.get('order'));
        if (!order) {
            const tools = ctx.root.querySelector('.tv2-native-tools');
            while (tools.nextSibling)
                tools.nextSibling.remove();
            tools.insertAdjacentHTML('afterend', '<p>Chọn đơn đang giữ ghế hoặc bắt đầu đặt vé.</p><a href="trang-chu.html#phim">Chọn phim ngay</a>' +
                orders.filter(o => o.status === 'CHO_THANH_TOAN' && Date.parse(o.deadline) > Date.now())
                    .map(o => `<a class="tv2-resume" href="?order=${o.id}">${TV2Client.safe(o.code)} · ${TV2Client.safe(o.film)} · ${TV2Client.money(o.amount)}</a>`).join(''));
            (_a = document.querySelector('footer:has([data-payment-confirm])')) === null || _a === void 0 ? void 0 : _a.setAttribute('hidden', '');
            return;
        }
        const seatLabels = order.tickets.length ? order.tickets.map(t => t.seat) : order.seats;
        TV2Client.filmDetails(order, seatLabels);
        const fields = {
            code: order.code,
            seats: seatLabels.join(', '),
            ticketCodes: order.tickets.map(t => t.code).join(', '),
            amount: TV2Client.money(order.amount),
            fare: TV2Client.money(order.fare),
            fareLabel: 'Vé xem phim (' + order.seats.length + ' ghế)'
        };
        for (const [key, text] of Object.entries(fields))
            TV2Client.value('[data-tv2-field="' + key + '"]', text);
        TV2Client.value('#sum-snack', TV2Client.money(order.snacks));
        TV2Client.value('#sum-disc', '−' + TV2Client.money(order.discount));
        const discount = ctx.root.querySelector('#sum-disc-row');
        if (discount)
            discount.classList.toggle('hidden', !order.discount);
        const qr = order.tickets.some(t => t.canScan);
        const qrImg = ctx.root.querySelector('#ticket-qr');
        if (qrImg && qr) {
            qrImg.src = '/api/tv2/qr?order=' + encodeURIComponent(order.id);
            qrImg.hidden = false;
        }
        if (qrImg && !qr)
            qrImg.parentElement.hidden = true;
        const method = ctx.root.querySelector('[data-method]');
        method.innerHTML = TV2Client.option('MOMO', 'Ví MoMo · 1.000.000đ') + TV2Client.option('ZALOPAY', 'Ví ZaloPay · 30.000đ');
        if (order.payment_method === 'ZALOPAY')
            method.value = 'ZALOPAY';
        const methodLabel = () => method.value === 'ZALOPAY' ? 'Ví ZaloPay' : 'Ví MoMo';
        // UX-04: 1-tap Wallet Cards replace the redundant native <select data-method> visually while keeping it synced
        const methodHost = method.closest('label') || method;
        methodHost.hidden = true;
        let walletGrid = ctx.root.querySelector('.xt-wallet-grid');
        if (!walletGrid && methodHost.parentElement) {
            walletGrid = document.createElement('div');
            walletGrid.className = 'xt-wallet-grid';
            walletGrid.setAttribute('role', 'group');
            walletGrid.setAttribute('aria-label', 'Chọn phương thức thanh toán');
            walletGrid.innerHTML = `<span class="font-label text-label-sm text-light-on-surface-variant" style="grid-column:1/-1">Chọn phương thức thanh toán</span>` + [
                { id: 'MOMO', name: 'Ví MoMo', sub: 'Số dư mô phỏng: 1.000.000đ', icon: 'account_balance_wallet' },
                { id: 'ZALOPAY', name: 'Ví ZaloPay', sub: 'Số dư mô phỏng: 30.000đ', icon: 'qr_code_2' }
            ].map(w => `<button type="button" class="xt-wallet-card" data-wallet-pick="${w.id}">
        <span class="material-symbols-outlined" aria-hidden="true">${w.icon}</span>
        <span><strong>${w.name}</strong><small>${w.sub}</small></span>
      </button>`).join('');
            methodHost.insertAdjacentElement('afterend', walletGrid);
        }
        const syncWalletCards = () => {
            walletGrid === null || walletGrid === void 0 ? void 0 : walletGrid.querySelectorAll('[data-wallet-pick]').forEach(btn => {
                const active = btn.dataset.walletPick === method.value;
                btn.classList.toggle('is-selected', active);
                btn.setAttribute('aria-pressed', active ? 'true' : 'false');
            });
        };
        walletGrid === null || walletGrid === void 0 ? void 0 : walletGrid.querySelectorAll('[data-wallet-pick]').forEach(btn => {
            btn.onclick = () => {
                if (method.disabled)
                    return;
                method.value = btn.dataset.walletPick || 'MOMO';
                method.dispatchEvent(new Event('change'));
                syncWalletCards();
            };
        });
        syncWalletCards();
        const buttons = [...document.querySelectorAll('[data-payment-confirm]')];
        const waiting = ctx.root.querySelector('[data-payment-waiting]');
        const hold = document.getElementById('hold-chip');
        const timer = document.getElementById('hold-timer');
        const deadline = Date.parse(order.deadline);
        let state = order.status === 'DA_THANH_TOAN' && !((_b = order.refunds) === null || _b === void 0 ? void 0 : _b.length)
            ? 'success'
            : order.status === 'CHO_THANH_TOAN' && deadline > Date.now()
                ? 'pending'
                : 'expired';
        let busy = false;
        let attempt;
        const update = (next) => {
            state = next;
            const ui = window.XiTrumUI;
            document.querySelectorAll('[data-state-panel],[data-action]').forEach(el => {
                var _a;
                const show = (el.dataset.statePanel || el.dataset.action) === state;
                el.hidden = !show;
                el.classList.toggle('hidden', !show);
                if (show)
                    (_a = ui === null || ui === void 0 ? void 0 : ui.enter) === null || _a === void 0 ? void 0 : _a.call(ui, el);
            });
            hold.hidden = !['pending', 'failed'].includes(state);
            TV2Client.value('[data-tv2-field="method"]', methodLabel());
            TV2Client.value('#sum-status', state === 'success'
                ? 'Đã thanh toán'
                : state === 'expired'
                    ? TV2Client.label(order.status === 'CHO_THANH_TOAN' ? 'HET_HAN' : order.status)
                    : state === 'failed'
                        ? 'Thanh toán thất bại'
                        : 'Chờ thanh toán');
        };
        const expired = ctx.root.querySelector('[data-state-panel="expired"]');
        if (((_c = order.refunds) === null || _c === void 0 ? void 0 : _c.length) || !['CHO_THANH_TOAN', 'HET_HAN', 'DA_THANH_TOAN'].includes(order.status)) {
            expired.innerHTML = `<h2>${TV2Client.label(order.status)}</h2>${TV2Client.refundLines(order.refunds)}<a href="ve-cua-toi.html">Xem Vé của tôi</a>`;
        }
        update(state);
        method.addEventListener('change', () => {
            attempt = undefined;
            TV2Client.value('[data-tv2-field="method"]', methodLabel());
        });
        TV2Client.value('[data-tv2-field="gatewayError"]', 'Số dư ví không đủ để thanh toán đơn.');
        for (const btn of document.querySelectorAll('[data-goto="pending"]')) {
            btn.addEventListener('click', event => {
                event.preventDefault();
                if (Date.now() < deadline)
                    update('pending');
            });
        }
        if (!ctx.session.demo) {
            buttons.forEach(button => { button.disabled = true; });
            if (state === 'pending')
                TV2Client.message(ctx, 'Cổng thanh toán chưa được cấu hình.', true);
        }
        const tick = () => {
            const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
            timer.textContent = String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
            if (!seconds && !busy) {
                window.clearInterval(ctx.clock);
                if (state === 'pending' || state === 'failed')
                    update('expired');
            }
        };
        if (state === 'pending') {
            ctx.clock = window.setInterval(tick, 1000);
            tick();
        }
        for (const button of buttons) {
            button.addEventListener('click', async () => {
                var _a, _b, _c;
                if (busy || !ctx.session.demo || state !== 'pending')
                    return;
                if (Date.now() >= deadline) {
                    update('expired');
                    return;
                }
                busy = true;
                method.disabled = true;
                TV2Client.message(ctx, '');
                waiting === null || waiting === void 0 ? void 0 : waiting.classList.remove('hidden');
                attempt || (attempt = crypto.randomUUID());
                const ui = window.XiTrumUI;
                try {
                    const runPay = () => TV2Client.api('/payment/pay', {
                        order: order.id,
                        method: method.value,
                        attempt
                    });
                    const { result } = (ui === null || ui === void 0 ? void 0 : ui.withButtonFeedback)
                        ? await ui.withButtonFeedback(button, runPay, { minDelay: 420, loadingText: 'Đang thanh toán...' })
                        : await runPay();
                    attempt = undefined;
                    if (result === 'FAILED') {
                        update('failed');
                        (_a = ui === null || ui === void 0 ? void 0 : ui.toast) === null || _a === void 0 ? void 0 : _a.call(ui, 'Thanh toán thất bại. Kiểm tra lại số dư ví.', 'error');
                    }
                    else if (result === 'HET_GIO_GIU_GHE') {
                        update('expired');
                        (_b = ui === null || ui === void 0 ? void 0 : ui.toast) === null || _b === void 0 ? void 0 : _b.call(ui, 'Đơn đã hết thời gian giữ ghế.', 'warning');
                    }
                    else if (result === 'CONFIRMED' || result === 'LATE_REFUND') {
                        (_c = ui === null || ui === void 0 ? void 0 : ui.toast) === null || _c === void 0 ? void 0 : _c.call(ui, 'Thanh toán thành công! Vé QR đã được phát hành.', 'success');
                        await checkout(ctx);
                    }
                    else {
                        TV2Client.message(ctx, 'Giao dịch đã được ghi nhận để kiểm tra. Kết quả: ' + result, true);
                    }
                }
                catch (error) {
                    TV2Client.message(ctx, error.message, true);
                }
                finally {
                    busy = false;
                    method.disabled = false;
                    waiting === null || waiting === void 0 ? void 0 : waiting.classList.add('hidden');
                }
            });
        }
    }
    TV2Client.checkout = checkout;
})(TV2Client || (TV2Client = {}));
var TV2Client;
(function (TV2Client) {
    async function complaints(ctx) {
        TV2Client.native(ctx);
        const [orders, history] = await Promise.all([TV2Client.api('/orders'), TV2Client.api('/complaints')]);
        const pref = ctx.mobile ? 'm-' : '';
        const form = ctx.root.querySelector('#' + pref + 'support-form');
        const order = form.querySelector('#' + pref + 'ticket-select');
        const cinema = form.querySelector('#' + pref + 'cinema-select');
        const type = form.querySelector('[data-complaint-type]');
        const phone = form.querySelector('#' + pref + 'contact-phone');
        const title = form.querySelector('#' + pref + 'issue-subject');
        const details = form.querySelector('#' + pref + 'issue-desc');
        const countBadge = ctx.root.querySelector('[data-complaints-count]');
        if (countBadge)
            countBadge.textContent = (history.length < 10 ? '0' : '') + history.length + ' yêu cầu';
        ctx.root.querySelector('#m-requests-list,#my-requests-list').innerHTML = history.map(c => `<article class="tv2-card"><h3>${TV2Client.safe(c.title)}</h3>
        <p class="tv2-history-status"><span class="tv2-mono">${TV2Client.safe(c.code)}</span>${TV2Client.chip(c.status)}</p>
        ${c.reply ? `<p>${TV2Client.safe(c.reply)}</p>` : ''}</article>`).join('') || '<p>Chưa có khiếu nại.</p>';
        if (!orders.length) {
            form.hidden = true;
            TV2Client.message(ctx, 'Bạn chưa có đơn để gửi khiếu nại.');
            return;
        }
        order.innerHTML = orders.map(o => TV2Client.option(o.id, o.code + ' · ' + o.film)).join('');
        if (orders.some(o => o.id === ctx.params.get('order')))
            order.value = ctx.params.get('order');
        const updateCinema = () => { var _a; cinema.innerHTML = TV2Client.option('', ((_a = orders.find(o => o.id === order.value)) === null || _a === void 0 ? void 0 : _a.cinema) || ''); };
        cinema.disabled = true;
        order.addEventListener('change', updateCinema);
        updateCinema();
        type.innerHTML = TV2Client.option('THANH_TOAN', 'Thanh toán') + TV2Client.option('HOAN_DOI_VE', 'Hoàn hoặc đổi vé') +
            TV2Client.option('PHONG_CHIEU', 'Phòng chiếu') + TV2Client.option('BAP_NUOC', 'Bắp nước') + TV2Client.option('KHAC', 'Khác');
        title.maxLength = 150;
        details.maxLength = 2000;
        phone.maxLength = 15;
        title.required = details.required = phone.required = true;
        TV2Client.action(ctx, form, async () => {
            const item = await TV2Client.api('/complaints', {
                order: order.value,
                type: type.value,
                title: title.value,
                details: details.value,
                phone: phone.value
            });
            await ctx.render();
            TV2Client.message(ctx, 'Đã gửi khiếu nại ' + item.code + '.');
        });
    }
    TV2Client.complaints = complaints;
    async function management(ctx) {
        TV2Client.native(ctx);
        const q = await TV2Client.api('/manager/queue');
        const filters = ctx.root.querySelector('#queue-filters');
        const search = ctx.root.querySelector('#queue-search');
        const queue = ctx.root.querySelector('#queue-list');
        const detail = ctx.root.querySelector('[data-case-detail]');
        let selected = '';
        const items = [
            ...q.requests.map(r => ({ id: r.id, group: 'requests', title: TV2Client.labels[r.type] || r.type, code: r.code, status: r.status, note: r.reason, booking: r.booking, amount: r.amount, type: r.type })),
            ...q.refunds.map(r => ({ id: r.id, group: 'refunds', title: 'Hoàn tiền', code: 'Hoàn #' + r.id, status: r.status, note: TV2Client.labels[r.reason] || r.reason, booking: r.booking, amount: r.amount, type: r.reason })),
            ...q.complaints.map(r => ({ id: r.id, group: 'complaints', title: r.title, code: r.code, status: r.status, note: r.details, booking: '', amount: 0, type: r.reply || '' }))
        ];
        function draw() {
            const term = search.value.trim().toLocaleLowerCase('vi');
            const filtered = items.filter(i => i.group === ctx.queueFilter && [i.title, i.code, i.booking].some(v => v.toLocaleLowerCase('vi').includes(term)));
            const item = filtered.find(i => i.id === selected) || filtered[0];
            selected = (item === null || item === void 0 ? void 0 : item.id) || '';
            queue.innerHTML = filtered.map(i => `<article class="tv2-card">
        <button type="button" class="tv2-queue-item" aria-pressed="${i.id === selected}" data-case="${i.id}">
        <span>${TV2Client.safe(i.code)} · ${TV2Client.safe(i.title)}</span>${TV2Client.chip(i.status)}</button></article>`).join('') || '<p>Chưa có yêu cầu phù hợp.</p>';
            if (!item) {
                detail.innerHTML = '';
                return;
            }
            let form = '';
            if (item.group === 'requests' && item.status === 'CHO_DUYET') {
                form = `<form class="tv2-form">
          ${item.type === 'DOI_SUAT' ? '<p>Ghi nhận kết quả duyệt yêu cầu đổi suất.</p>' : ''}
          <label>Ghi chú <input name="note" maxlength="255"></label><div class="tv2-actions">
          <button class="tv2-button" name="approve" value="yes">Duyệt</button><button class="tv2-button" name="approve" value="no">Từ chối</button></div></form>`;
            }
            if (item.group === 'refunds' && ctx.session.demo && item.status !== 'DONE') {
                form = '<form><button class="tv2-button">Hoàn tiền</button></form>';
            }
            if (item.group === 'complaints' && ['CHO_XU_LY', 'DANG_XU_LY'].includes(item.status)) {
                form = `<form class="tv2-form">
          <label>Phản hồi <textarea name="reply" required maxlength="2000"></textarea></label>
          <button class="tv2-button">Gửi phản hồi</button></form>`;
            }
            detail.innerHTML = `<article class="tv2-card"><p>${TV2Client.safe(item.code)} · ${TV2Client.chip(item.status)}</p><h2>${TV2Client.safe(item.title)}</h2>
        ${item.booking ? `<p>Mã đặt chỗ ${TV2Client.safe(item.booking)} · ${TV2Client.money(item.amount)}</p>` : ''}<p>${TV2Client.safe(item.note)}</p>
        ${item.group === 'complaints' && item.type ? `<p>Phản hồi: ${TV2Client.safe(item.type)}</p>` : ''}${form}</article>`;
            const active = item;
            const editor = detail.querySelector('form');
            if (editor) {
                TV2Client.action(ctx, editor, async (data) => {
                    if (active.group === 'requests')
                        await TV2Client.api('/manager/requests', { request: active.id, approve: data.get('approve') === 'yes', note: data.get('note') });
                    if (active.group === 'refunds')
                        await TV2Client.api('/manager/demo-refund', { refund: active.id });
                    if (active.group === 'complaints')
                        await TV2Client.api('/manager/complaints', { complaint: active.id, reply: data.get('reply') });
                    await ctx.render();
                    TV2Client.message(ctx, 'Đã cập nhật kết quả.');
                });
            }
        }
        function updateFilters() {
            filters.innerHTML = TV2Client.tabs([['requests', 'Yêu cầu hủy và đổi suất'], ['refunds', 'Khoản hoàn'], ['complaints', 'Khiếu nại']], ctx.queueFilter, 'queue');
        }
        filters.addEventListener('click', event => {
            const button = event.target.closest('[data-queue]');
            if (button) {
                ctx.queueFilter = button.dataset.queue;
                selected = '';
                updateFilters();
                draw();
            }
        });
        queue.addEventListener('click', event => {
            var _a;
            const button = event.target.closest('[data-case]');
            if (button) {
                selected = button.dataset.case;
                draw();
                (_a = queue.querySelector('[aria-pressed="true"]')) === null || _a === void 0 ? void 0 : _a.focus();
            }
        });
        search.addEventListener('input', draw);
        updateFilters();
        draw();
    }
    TV2Client.management = management;
})(TV2Client || (TV2Client = {}));
(() => {
    const page = document.body.dataset.tv2Page;
    const mount = document.getElementById('tv2');
    if (!page || !mount)
        return;
    const ctx = {
        page,
        root: mount,
        original: mount.innerHTML,
        mobile: location.pathname.startsWith('/mobile/'),
        params: new URLSearchParams(location.search),
        session: { name: '', role: '', demo: false, policy: { minutes: 0, percent: 0 } },
        ticketFilter: 'current',
        queueFilter: 'requests',
        clock: undefined,
        render: async () => {
            if (ctx.session.role !== (ctx.page === 'manager' ? 'QUAN_LY_RAP' : 'KHACH_HANG')) {
                TV2Client.shell(ctx, 'Chọn đúng vai trò', TV2Client.profile(ctx) + '<p>Đăng xuất và dùng tài khoản phù hợp với trang.</p>');
            }
            else if (ctx.page === 'seats')
                await TV2Client.seatSelection(ctx);
            else if (ctx.page === 'combo')
                await TV2Client.combo(ctx);
            else if (ctx.page === 'orders')
                await TV2Client.tickets(ctx);
            else if (ctx.page === 'payment')
                await TV2Client.checkout(ctx);
            else if (ctx.page === 'complaints')
                await TV2Client.complaints(ctx);
            else
                await TV2Client.management(ctx);
            const logout = ctx.root.querySelector('[data-logout]');
            if (logout)
                TV2Client.action(ctx, logout, async () => { await TV2Client.api('/logout', {}); TV2Client.login(ctx); });
        },
        start: async () => {
            try {
                ctx.session = await TV2Client.api('/session');
                await ctx.render();
            }
            catch (err) {
                if (err instanceof TV2Client.HttpError && err.status === 401)
                    TV2Client.login(ctx);
                else {
                    TV2Client.shell(ctx, 'XiTrum', '<button data-retry>Thử lại</button>');
                    TV2Client.message(ctx, err.message, true);
                    ctx.root.querySelector('[data-retry]').addEventListener('click', () => { void ctx.start(); });
                }
            }
        }
    };
    void ctx.start().then(() => document.body.classList.add('tv2-ready'));
})();
