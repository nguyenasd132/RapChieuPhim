"use strict";
(() => {
    const page = document.body.dataset.tv2Page;
    const mount = document.getElementById('tv2');
    if (!page || !mount)
        return;
    const root = mount;
    const original = root.innerHTML;
    const mobile = location.pathname.startsWith('/mobile/');
    const draftKey = 'xitrum.booking.selection';
    const params = new URLSearchParams(location.search);
    const labels = {
        CHO_THANH_TOAN: 'Chờ thanh toán', DA_THANH_TOAN: 'Đã thanh toán', DA_HOAN_TIEN: 'Đã hoàn tiền',
        HET_HAN: 'Hết hạn giữ ghế', DA_HUY: 'Đã hủy', CHO_DUYET: 'Chờ quản lý duyệt', DA_DUYET: 'Đã duyệt',
        TU_CHOI: 'Từ chối', REQUESTED: 'Chờ xử lý hoàn', PROCESSING: 'Đang hoàn', DONE: 'Đã hoàn tiền',
        FAILED: 'Thất bại', CHO_XU_LY: 'Chờ xử lý', DANG_XU_LY: 'Đang xử lý', DA_GIAI_QUYET: 'Đã giải quyết',
        DA_SOAT: 'Đã soát', CHUA_SU_DUNG: 'Chưa sử dụng', SHOWTIME_CANCELLED: 'Rạp hủy suất', CUSTOMER_REQUEST: 'Khách yêu cầu',
        LATE_CALLBACK: 'Thu tiền sau hạn', SYSTEM_ERROR: 'Lỗi xác nhận thanh toán', HUY_VE: 'Hủy vé', DOI_SUAT: 'Đổi suất'
    };
    let session;
    let ticketFilter = 'current';
    let queueFilter = 'requests';
    let clock;
    const safe = (value) => String(value !== null && value !== void 0 ? value : '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
    const label = (state) => safe(labels[state] || state);
    const money = (v) => new Intl.NumberFormat('vi-VN').format(Number(v)) + 'đ';
    const date = (v) => new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
        timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(v));
    const option = (v, text) => `<option value="${safe(v)}">${safe(text)}</option>`;
    const choices = (rows) => rows.map(s => option(s.id, [s.film, s.cinema, s.room, date(s.starts)].join(' · '))).join('');
    const icon = (name) => `<span class="material-symbols-outlined tv2-icon" aria-hidden="true">${name}</span>`;
    const poster = (key) => {
        var _a;
        const basename = (_a = /^phim\/(poster-[a-z0-9-]+\.(?:webp|png|jpg))$/.exec(key || '')) === null || _a === void 0 ? void 0 : _a[1];
        return `<div class="tv2-poster">${basename ? `<img src="../assets/images/${basename}" alt="" loading="lazy">` : icon('movie')}</div>`;
    };
    function chip(state) {
        const tone = ['DA_THANH_TOAN', 'DA_HOAN_TIEN', 'DA_DUYET', 'DONE', 'DA_GIAI_QUYET'].includes(state) ? 'success' :
            ['FAILED', 'DA_HUY', 'TU_CHOI', 'HET_HAN'].includes(state) ? 'error' :
                ['REQUESTED', 'CHO_DUYET', 'CHO_THANH_TOAN', 'CHO_XU_LY'].includes(state) ? 'warning' : 'neutral';
        return `<span class="tv2-chip" data-tone="${tone}">${label(state)}</span>`;
    }
    const tabs = (items, active, attribute) => `<div class="tv2-tabs" role="group" aria-label="Lọc danh sách">${items.map(([value, name]) => `<button type="button" data-${attribute}="${value}" aria-pressed="${value === active}">${name}</button>`).join('')}</div>`;
    class HttpError extends Error {
        constructor(status, message) {
            super(message);
            this.status = status;
        }
    }
    async function api(path, payload) {
        var _a;
        const response = await fetch('/api/tv2' + path, payload === undefined ? {} : {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
        });
        if (!((_a = response.headers.get('content-type')) === null || _a === void 0 ? void 0 : _a.includes('application/json')))
            throw new Error('Mở trang qua máy chủ TypeScript của XiTrum.');
        const result = await response.json();
        if (!response.ok)
            throw new HttpError(response.status, result.message);
        return result;
    }
    function message(text, error = false) {
        const box = root.querySelector('[data-notice]');
        if (!box)
            return;
        box.textContent = text;
        box.hidden = !text;
        box.dataset.error = String(error);
    }
    function action(form, handle) {
        form.addEventListener('submit', async (event) => {
            event.preventDefault();
            const button = event.submitter;
            const data = new FormData(form);
            if (button === null || button === void 0 ? void 0 : button.name)
                data.set(button.name, button.value);
            if (button)
                button.disabled = true;
            try {
                await handle(data);
            }
            catch (err) {
                message(err.message, true);
            }
            finally {
                if (button)
                    button.disabled = false;
            }
        });
    }
    function shell(title, html) {
        window.clearInterval(clock);
        const nav = page === 'manager' ? '<a href="../web/ve-cua-toi.html">Trang khách</a>' :
            ([['orders', 've-cua-toi.html', 'Vé của tôi'], ['seats', 'chon-ghe.html', 'Mua vé'], ['complaints', 'khieu-nai.html', 'Hỗ trợ']]
                .map(([key, url, name]) => `<a href="${url}"${page === key ? ' aria-current="page"' : ''}>${name}</a>`).join(''));
        root.classList.add('tv2-shell');
        root.innerHTML = `<header class="tv2-header"><h1>${title}</h1><nav aria-label="Tác vụ đặt vé">${nav}</nav></header>
      <div class="tv2-notice" data-notice role="status" aria-live="polite" hidden></div>${html}`;
    }
    const profile = () => `<div class="tv2-account"><span>${icon('person')} ${safe(session.name)}</span>
    <form data-logout><button class="secondary">Đăng xuất</button></form></div>`;
    const policy = () => `<div class="tv2-policy">${icon('info')}<p>Gửi yêu cầu hủy trước giờ chiếu ít nhất
    ${session.policy.minutes % 60 === 0 ? session.policy.minutes / 60 + ' giờ' : session.policy.minutes + ' phút'}.
    Quản lý rạp duyệt và hoàn ${session.policy.percent}% số tiền thực trả.</p></div>`;
    const refundLines = (rows) => (rows || []).map(r => `<div class="tv2-refund">${chip(r.status)}
    <strong class="tv2-mono">${money(r.amount)}</strong><span>${label(r.reason)}</span></div>`).join('');
    function login() {
        document.body.classList.add('tv2-login');
        shell('Đăng nhập', `<div class="tv2-signin">
      <form class="tv2-card tv2-form"><h2>Đăng nhập XiTrum</h2><label>Email <input name="email" type="email" autocomplete="username" required></label>
      <label>Mật khẩu <input name="password" type="password" autocomplete="current-password" required></label><button>Đăng nhập</button></form>
      <div class="tv2-signin-art" aria-hidden="true"></div></div>`);
        action(root.querySelector('form'), async (data) => {
            await api('/login', { email: data.get('email'), password: data.get('password') });
            await start();
        });
    }
    async function tickets() {
        const orders = await api('/orders');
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
        native();
        const filtered = orders.filter(o => group(o) === ticketFilter);
        const tabsByGroup = { current: 'upcoming', history: 'watched', closed: 'cancelled' };
        const pref = mobile ? 'm-' : '';
        for (const [group, key] of Object.entries(tabsByGroup)) {
            const btn = root.querySelector('#' + pref + 'tab-' + key);
            const panel = root.querySelector('#' + pref + 'panel-' + key);
            btn.dataset.tickets = group;
            btn.setAttribute('aria-pressed', String(ticketFilter === group));
            const visible = ticketFilter === group;
            panel.hidden = !visible;
            panel.classList.toggle('hidden', !visible);
        }
        const target = root.querySelector('#' + pref + 'panel-' + tabsByGroup[ticketFilter]);
        target.insertAdjacentHTML('beforebegin', policy() + '<dialog class="tv2-dialog" aria-labelledby="tv2-request-title" data-request-form></dialog>');
        target.innerHTML = `<div class="tv2-ticket-list">${filtered.map(o => {
            const canRequest = o.status === 'DA_THANH_TOAN' && o.screening_status !== 'DA_HUY' && !o.request &&
                o.tickets.every(t => t.status !== 'DA_SOAT') && Date.parse(o.starts) - Date.now() >= session.policy.minutes * 60000;
            const items = o.tickets.map(t => `<li><div class="tv2-ticket-seat">${icon('event_seat')} <strong>${safe(t.seat)}</strong>
        <span class="tv2-mono">${safe(t.code)}</span> ${chip(t.status)}</div>
        ${t.canScan ? `<details class="tv2-qr"><summary>${icon('qr_code_2')} Xem mã QR</summary><img loading="lazy" width="220" height="220"
          src="/api/tv2/qr?ticket=${encodeURIComponent(t.id)}" alt="Mã QR vé ${safe(t.code)}"></details>` : ''}</li>`).join('');
            const state = o.status === 'CHO_THANH_TOAN' && Date.parse(o.deadline) <= now ? 'HET_HAN' : o.status;
            return `<article class="tv2-card tv2-ticket"><div class="tv2-film">${poster(o.poster)}<div>
        <span class="tv2-mono tv2-code">${safe(o.code)}</span><h2>${safe(o.film)}</h2>
        <p class="tv2-meta">${icon('location_on')} ${safe(o.cinema)} · ${safe(o.room)}</p><p class="tv2-meta tv2-mono">${icon('schedule')} ${date(o.starts)}</p>
        </div><div class="tv2-ticket-total">${chip(state)}<strong class="tv2-mono">${money(o.amount)}</strong></div></div>
        ${items ? `<ul class="tv2-ticket-items">${items}</ul>` : ''}
        ${refundLines(o.refunds)}${o.request ? `<p>Yêu cầu ${label(o.request.type).toLowerCase()} · ${label(o.request.status)}</p>
          ${o.request.note ? `<p>${safe(o.request.note)}</p>` : ''}
          ${o.request.type === 'DOI_SUAT' && o.request.status === 'DA_DUYET' ? '<p>Đã duyệt yêu cầu. Vé mới chưa được phát hành.</p>' : ''}` : ''}
        <div class="tv2-actions">
        ${o.status === 'CHO_THANH_TOAN' && Date.parse(o.deadline) > Date.now() ? `<a class="tv2-button" href="thanh-toan.html?order=${o.id}">Thanh toán</a>` : ''}
        ${canRequest ? `<button class="tv2-button danger" data-request="${o.id}" data-kind="HUY_VE">Yêu cầu hủy vé</button>
          <button class="tv2-button secondary" data-request="${o.id}" data-kind="DOI_SUAT">Yêu cầu đổi suất</button>` : ''}
        <a href="khieu-nai.html?order=${o.id}">Gửi khiếu nại</a></div></article>`;
        }).join('') || '<div class="tv2-card tv2-empty"><p>Chưa có vé trong mục này.</p><a href="chon-ghe.html">Chọn suất chiếu</a></div>'}</div>`;
        for (const button of root.querySelectorAll('[data-tickets]'))
            button.addEventListener('click', () => {
                ticketFilter = button.dataset.tickets;
                void render().then(() => { var _a; return (_a = root.querySelector('[data-tickets][aria-pressed=true]')) === null || _a === void 0 ? void 0 : _a.focus(); })
                    .catch(error => message(error.message, true));
            });
        for (const button of root.querySelectorAll('[data-request]'))
            button.addEventListener('click', async () => {
                try {
                    const order = button.dataset.request, type = button.dataset.kind;
                    const exchange = type === 'DOI_SUAT';
                    const screenings = exchange ? await api('/screenings?exchange=' + encodeURIComponent(order)) : [];
                    if (exchange && !screenings.length)
                        return message('Chưa có suất phù hợp.', true);
                    const panel = root.querySelector('[data-request-form]');
                    panel.innerHTML = `<form class="tv2-form"><h2 id="tv2-request-title">${exchange ? 'Yêu cầu đổi suất' : 'Yêu cầu hủy vé'}</h2>
          ${exchange ? `<label>Suất muốn đổi <select name="target">${choices(screenings)}</select></label>` : policy()}
          <label>Lý do <textarea name="reason" maxlength="255" required></textarea></label>
          <p class="tv2-dialog-error" hidden role="alert"></p>
          <div class="tv2-actions"><button class="${exchange ? '' : 'danger'}">Gửi yêu cầu</button><button type="button" class="secondary" data-close>Đóng</button></div></form>`;
                    panel.querySelector('[data-close]').addEventListener('click', () => panel.close());
                    panel.addEventListener('close', () => button.focus(), { once: true });
                    action(panel.querySelector('form'), async (f) => {
                        try {
                            await api('/requests', { order, type, target: f.get('target'), reason: f.get('reason') });
                        }
                        catch (error) {
                            const feedback = panel.querySelector('.tv2-dialog-error');
                            feedback.textContent = error.message;
                            feedback.hidden = false;
                            return;
                        }
                        panel.close();
                        await render();
                        message('Đã gửi yêu cầu cho quản lý rạp.');
                    });
                    panel.showModal();
                    panel.querySelector('textarea').focus();
                }
                catch (err) {
                    message(err.message, true);
                }
            });
    }
    function native() {
        document.body.classList.remove('tv2-login');
        root.innerHTML = original;
        root.classList.remove('tv2-shell');
        const top = document.createElement('div');
        top.className = 'tv2-native-tools';
        top.innerHTML = profile() + '<div class="tv2-notice" data-notice role="status" aria-live="polite" hidden></div>';
        root.prepend(top);
    }
    function value(selector, text) {
        document.querySelectorAll(selector).forEach(el => { el.textContent = text; });
    }
    function filmDetails(item, seats = []) {
        var _a;
        const fields = { film: item.film, context: [item.film, item.cinema, date(item.starts)].join(' · '), starts: date(item.starts),
            cinema: item.cinema, room: item.room, location: item.cinema + ' · ' + item.room,
            showSeats: date(item.starts) + (seats.length ? ' · Ghế ' + seats.join(', ') : '') };
        for (const [key, text] of Object.entries(fields))
            value('[data-tv2-field="' + key + '"]', text);
        const basename = (_a = /^phim\/(poster-[a-z0-9-]+\.(?:webp|png|jpg))$/.exec(item.poster || '')) === null || _a === void 0 ? void 0 : _a[1];
        document.querySelectorAll('img[data-tv2-poster]').forEach(img => {
            img.hidden = !basename;
            if (basename)
                img.src = '../assets/images/' + basename;
        });
    }
    function readDraft() {
        try {
            return JSON.parse(sessionStorage.getItem(draftKey) || 'null');
        }
        catch (_a) {
            return null;
        }
    }
    function setAvailable(el, available) {
        el.setAttribute('aria-disabled', String(!available));
    }
    async function seatSelection() {
        native();
        const screenings = await api('/screenings');
        const select = root.querySelector('[data-screening]');
        const seatPanel = root.querySelector('[data-seat-map]');
        const reserve = document.querySelector('[data-reserve]');
        setAvailable(reserve, false);
        if (!screenings.length) {
            message('Hiện không có suất mở bán.', true);
            return;
        }
        select.innerHTML = choices(screenings);
        const prior = readDraft();
        const wanted = params.get('screening') || (prior === null || prior === void 0 ? void 0 : prior.screening.id);
        if (screenings.some(item => item.id === wanted))
            select.value = wanted;
        let currentSeats = [];
        let version = 0;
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
            value('#total-price,#m-total-price', money(selected.reduce((sum, seat) => sum + Number(seat.price), 0)));
            value('#seat-count', selected.length + ' ghế');
            value('#selected-seats-list,#m-seat-summary', selected.length > 8 ? 'Mỗi đơn chọn tối đa 8 ghế.' :
                selected.length ? selected.map(seat => seat.label).join(', ') : 'Chưa chọn ghế');
            setAvailable(reserve, selected.length > 0 && selected.length <= 8);
        }
        async function loadSeats() {
            const requested = ++version;
            const screening = screenings.find(item => item.id === select.value);
            if (!screening)
                return;
            filmDetails(screening);
            currentSeats = [];
            updateSelection();
            seatPanel.disabled = true;
            seatPanel.innerHTML = '<legend>Chọn ghế</legend><p role="status">Đang tải sơ đồ ghế…</p>';
            try {
                const seats = await api('/seats?map=1&screening=' + encodeURIComponent(select.value));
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
                seatPanel.innerHTML = `<legend>Chọn ghế người lớn</legend>
          <div class="tv2-seat-scroll"><div class="tv2-seats" style="--seat-columns:${columns}">
            <div class="tv2-screen">Màn hình</div>
            ${Array.from(rows.values()).map(items => `<div class="tv2-seat-row">
              ${items.map(seat => {
                    var _a;
                    const pair = seat.type === 'SWEETBOX' && seat.pairId ? seatsById.get(seat.pairId) : undefined;
                    const joined = (pair === null || pair === void 0 ? void 0 : pair.type) === 'SWEETBOX' && pair.pairId === seat.id && pair.row === seat.row && Math.abs(pair.number - seat.number) === 1 ? pair : undefined;
                    if (joined && seat.number > joined.number)
                        return '';
                    const available = seat.available && (seat.type !== 'SWEETBOX' || (joined === null || joined === void 0 ? void 0 : joined.available) === true);
                    const code = joined ? seat.label + '–' + joined.label : seat.label;
                    const category = seat.type === 'VIP' ? 'VIP' : seat.type === 'SWEETBOX' ? 'Ghế đôi' : 'Ghế thường';
                    const description = [code, category, available ? money(Number(seat.price) + Number((_a = joined === null || joined === void 0 ? void 0 : joined.price) !== null && _a !== void 0 ? _a : 0)) : 'Không khả dụng'].join(' · ');
                    return `<label class="tv2-seat" data-seat-type="${safe(seat.type)}" title="${safe(description)}"
                  style="grid-column:${seat.number}${joined ? ' / span 2' : ''}">
                  <input name="seats" type="checkbox" value="${seat.id}" ${joined ? `data-pair="${joined.id}"` : ''}
                    aria-label="${safe(description)}" ${available ? '' : 'disabled'}>
                  <span aria-hidden="true">${safe(code)}</span></label>`;
                }).join('')}</div>`).join('')}
          </div></div><div class="tv2-seat-key"><span>Ghế thường</span><span>Đang chọn</span><span>Không khả dụng</span>
            ${seats.some(seat => seat.type === 'VIP') ? '<span class="vip">VIP</span>' : ''}
            ${seats.some(seat => seat.type === 'SWEETBOX') ? '<span class="pair">Ghế đôi</span>' : ''}</div>`;
                if (requested === 1 && (prior === null || prior === void 0 ? void 0 : prior.screening.id) === screening.id) {
                    const saved = new Set(prior.seats.map(seat => seat.id));
                    for (const input of seatPanel.querySelectorAll('input:not(:disabled)')) {
                        input.checked = saved.has(Number(input.value));
                    }
                }
                seatPanel.disabled = false;
                updateSelection();
                if (!seats.some(seat => seat.available))
                    message('Suất này đã hết ghế trống.', true);
            }
            catch (err) {
                if (requested === version)
                    message(err.message, true);
            }
        }
        seatPanel.addEventListener('change', updateSelection);
        select.addEventListener('change', () => { void loadSeats(); });
        reserve.addEventListener('click', event => {
            event.preventDefault();
            const screening = screenings.find(item => item.id === select.value);
            if (!screening || reserve.getAttribute('aria-disabled') === 'true')
                return;
            const checked = new Set(selectedIds());
            sessionStorage.setItem(draftKey, JSON.stringify({ screening, seats: currentSeats.filter(seat => checked.has(seat.id)) }));
            location.assign('combo.html');
        });
        await loadSeats();
    }
    async function combo() {
        var _a, _b;
        native();
        const draft = readDraft();
        if (!(draft === null || draft === void 0 ? void 0 : draft.seats.length)) {
            location.replace('chon-ghe.html');
            return;
        }
        const { screening, seats } = draft;
        filmDetails(screening, seats.map(seat => seat.label));
        const fare = seats.reduce((sum, seat) => sum + Number(seat.price), 0);
        value('[data-tv2-field="fare"]', money(fare));
        value('[data-tv2-field="fareLabel"]', 'Vé xem phim (' + seats.length + ' ghế)');
        const catalog = await api('/products?screening=' + encodeURIComponent(screening.id));
        const container = root.querySelector('[data-products]');
        container.innerHTML = catalog.map(p => {
            var _a, _b;
            const image = (_b = (_a = p.image) === null || _a === void 0 ? void 0 : _a.match(/^combo\/([a-z0-9-]+\.(?:png|webp|jpg))$/)) === null || _b === void 0 ? void 0 : _b[1];
            return `<article class="tv2-card tv2-product">
        ${image ? `<img src="../assets/images/${image}" alt="" loading="lazy">` : icon('fastfood')}
        <div><h2>${safe(p.name)}</h2><p>${safe(p.description)}</p><strong>${money(p.price)}</strong>
        <label class="tv2-native-input">Số lượng <input data-product="${p.id}" type="number" min="0" max="10" step="1" value="0"></label>
        </div></article>`;
        }).join('') || '<p>Rạp chưa có bắp nước đang bán. Bạn có thể tiếp tục.</p>';
        const quantities = [...container.querySelectorAll('[data-product]')];
        const selected = () => quantities.filter(input => Number(input.value) > 0).map(input => ({ id: Number(input.dataset.product), quantity: Number(input.value) }));
        const refresh = () => {
            const lines = selected().map(line => (Object.assign(Object.assign({}, line), { product: catalog.find(p => p.id === line.id) })));
            const total = lines.reduce((sum, line) => sum + line.quantity * line.product.price, 0);
            value('#grand-total,#m-grand-total', money(fare + total));
            value('#m-snack-summary', 'Tạm tính · ' + seats.length + ' ghế' + (lines.length ? ' · ' + lines.reduce((n, line) => n + line.quantity, 0) + ' món' : ''));
            const summary = root.querySelector('#snack-summary-list');
            if (summary)
                summary.innerHTML = lines.map(line => `<p>${line.quantity} × ${safe(line.product.name)} · ${money(line.quantity * line.product.price)}</p>`).join('') || '<p>Chưa chọn bắp nước.</p>';
        };
        container.addEventListener('input', refresh);
        (_a = root.querySelector('#clear-snacks-btn')) === null || _a === void 0 ? void 0 : _a.addEventListener('click', () => { quantities.forEach(input => { input.value = '0'; }); refresh(); });
        const promo = root.querySelector('#d-promo-input,#m-promo-input');
        promo.maxLength = 50;
        (_b = root.querySelector('#d-apply-promo,#m-apply-promo')) === null || _b === void 0 ? void 0 : _b.addEventListener('click', () => {
            promo.value = promo.value.trim().toUpperCase();
            message(promo.value ? 'Mã ' + promo.value + ' sẽ được kiểm tra khi giữ ghế.' : 'Nhập mã khuyến mãi để sử dụng.', !promo.value);
        });
        const button = document.querySelector('#pay-btn');
        button.addEventListener('click', async (event) => {
            event.preventDefault();
            if (button.getAttribute('aria-disabled') === 'true')
                return;
            if (quantities.some(input => !input.checkValidity())) {
                message('Số lượng mỗi món phải từ 0 đến 10.', true);
                return;
            }
            setAvailable(button, false);
            try {
                const order = await api('/orders', { screening: screening.id, seats: seats.map(seat => seat.id), products: selected(),
                    promo: promo.value.trim().toUpperCase(), mobile });
                sessionStorage.removeItem(draftKey);
                location.assign('thanh-toan.html?order=' + encodeURIComponent(order.id));
            }
            catch (error) {
                message(error.message, true);
                setAvailable(button, true);
            }
        });
        refresh();
    }
    async function checkout() {
        var _a, _b, _c;
        native();
        window.clearInterval(clock);
        const orders = await api('/orders');
        const order = orders.find(o => o.id === params.get('order'));
        if (!order) {
            const tools = root.querySelector('.tv2-native-tools');
            while (tools.nextSibling)
                tools.nextSibling.remove();
            tools.insertAdjacentHTML('afterend', '<p>Chọn đơn đang giữ ghế hoặc bắt đầu đặt vé.</p><a href="chon-ghe.html">Chọn suất chiếu</a>' +
                orders.filter(o => o.status === 'CHO_THANH_TOAN' && Date.parse(o.deadline) > Date.now())
                    .map(o => `<a class="tv2-resume" href="?order=${o.id}">${safe(o.code)} · ${safe(o.film)} · ${money(o.amount)}</a>`).join(''));
            (_a = document.querySelector('footer:has([data-payment-confirm])')) === null || _a === void 0 ? void 0 : _a.setAttribute('hidden', '');
            return;
        }
        const seatLabels = order.tickets.length ? order.tickets.map(t => t.seat) : order.seats;
        filmDetails(order, seatLabels);
        const fields = { code: order.code, seats: seatLabels.join(', '), ticketCodes: order.tickets.map(t => t.code).join(', '),
            amount: money(order.amount), fare: money(order.fare), fareLabel: 'Vé xem phim (' + order.seats.length + ' ghế)' };
        for (const [key, text] of Object.entries(fields))
            value('[data-tv2-field="' + key + '"]', text);
        value('#sum-snack', money(order.snacks));
        value('#sum-disc', '−' + money(order.discount));
        const discount = root.querySelector('#sum-disc-row');
        if (discount)
            discount.classList.toggle('hidden', !order.discount);
        const qr = order.tickets.find(t => t.canScan);
        const qrImg = root.querySelector('#ticket-qr');
        if (qrImg && qr) {
            qrImg.src = '/api/tv2/qr?ticket=' + encodeURIComponent(qr.id);
            qrImg.hidden = false;
        }
        if (qrImg && !qr)
            qrImg.parentElement.hidden = true;
        const method = root.querySelector('[data-method]');
        method.innerHTML = option('MOMO', 'Ví MoMo · 1.000.000đ') + option('ZALOPAY', 'Ví ZaloPay · 30.000đ');
        if (order.payment_method === 'ZALOPAY')
            method.value = 'ZALOPAY';
        const methodLabel = () => method.value === 'ZALOPAY' ? 'Ví ZaloPay' : 'Ví MoMo';
        const buttons = [...document.querySelectorAll('[data-payment-confirm]')];
        const waiting = root.querySelector('[data-payment-waiting]');
        const hold = document.getElementById('hold-chip');
        const timer = document.getElementById('hold-timer');
        const deadline = Date.parse(order.deadline);
        let state = order.status === 'DA_THANH_TOAN' && !((_b = order.refunds) === null || _b === void 0 ? void 0 : _b.length) ? 'success' :
            order.status === 'CHO_THANH_TOAN' && deadline > Date.now() ? 'pending' : 'expired';
        let busy = false;
        let attempt;
        const update = (next) => {
            state = next;
            document.querySelectorAll('[data-state-panel],[data-action]').forEach(el => {
                const show = (el.dataset.statePanel || el.dataset.action) === state;
                el.hidden = !show;
                el.classList.toggle('hidden', !show);
            });
            hold.hidden = !['pending', 'failed'].includes(state);
            value('[data-tv2-field="method"]', methodLabel());
            value('#sum-status', state === 'success' ? 'Đã thanh toán' : state === 'expired' ? label(order.status === 'CHO_THANH_TOAN' ? 'HET_HAN' : order.status) :
                state === 'failed' ? 'Thanh toán thất bại' : 'Chờ thanh toán');
        };
        const expired = root.querySelector('[data-state-panel="expired"]');
        if (((_c = order.refunds) === null || _c === void 0 ? void 0 : _c.length) || !['CHO_THANH_TOAN', 'HET_HAN', 'DA_THANH_TOAN'].includes(order.status)) {
            expired.innerHTML = `<h2>${label(order.status)}</h2>${refundLines(order.refunds)}<a href="ve-cua-toi.html">Xem Vé của tôi</a>`;
        }
        update(state);
        method.addEventListener('change', () => { attempt = undefined; value('[data-tv2-field="method"]', methodLabel()); });
        value('[data-tv2-field="gatewayError"]', 'Số dư ví không đủ để thanh toán đơn.');
        for (const btn of document.querySelectorAll('[data-goto="pending"]')) {
            btn.addEventListener('click', event => { event.preventDefault(); if (Date.now() < deadline)
                update('pending'); });
        }
        if (!session.demo) {
            buttons.forEach(button => { button.disabled = true; });
            if (state === 'pending')
                message('Cổng thanh toán chưa được cấu hình.', true);
        }
        const tick = () => {
            const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
            timer.textContent = String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
            if (!seconds && !busy) {
                window.clearInterval(clock);
                if (state === 'pending' || state === 'failed')
                    update('expired');
            }
        };
        if (state === 'pending') {
            clock = window.setInterval(tick, 1000);
            tick();
        }
        for (const button of buttons)
            button.addEventListener('click', async () => {
                if (busy || !session.demo || state !== 'pending')
                    return;
                if (Date.now() >= deadline) {
                    update('expired');
                    return;
                }
                busy = true;
                button.disabled = true;
                method.disabled = true;
                message('');
                waiting === null || waiting === void 0 ? void 0 : waiting.classList.remove('hidden');
                attempt || (attempt = crypto.randomUUID());
                try {
                    const { result } = await api('/payment/pay', { order: order.id, method: method.value, attempt });
                    attempt = undefined;
                    if (result === 'FAILED')
                        update('failed');
                    else if (result === 'HET_GIO_GIU_GHE')
                        update('expired');
                    else if (result === 'CONFIRMED' || result === 'LATE_REFUND')
                        await checkout();
                    else
                        message('Giao dịch đã được ghi nhận để kiểm tra. Kết quả: ' + result, true);
                }
                catch (error) {
                    message(error.message, true);
                }
                finally {
                    busy = false;
                    button.disabled = false;
                    method.disabled = false;
                    waiting === null || waiting === void 0 ? void 0 : waiting.classList.add('hidden');
                }
            });
    }
    async function complaints() {
        native();
        const [orders, history] = await Promise.all([api('/orders'), api('/complaints')]);
        const pref = mobile ? 'm-' : '';
        const form = root.querySelector('#' + pref + 'support-form');
        const order = form.querySelector('#' + pref + 'ticket-select');
        const cinema = form.querySelector('#' + pref + 'cinema-select');
        const type = form.querySelector('[data-complaint-type]');
        const phone = form.querySelector('#' + pref + 'contact-phone');
        const title = form.querySelector('#' + pref + 'issue-subject');
        const details = form.querySelector('#' + pref + 'issue-desc');
        root.querySelector('#m-requests-list,#my-requests-list').innerHTML = history.map(c => `<article class="tv2-card"><h3>${safe(c.title)}</h3>
      <p class="tv2-history-status"><span class="tv2-mono">${safe(c.code)}</span>${chip(c.status)}</p>
      ${c.reply ? `<p>${safe(c.reply)}</p>` : ''}</article>`).join('') || '<p>Chưa có khiếu nại.</p>';
        if (!orders.length) {
            form.hidden = true;
            message('Bạn chưa có đơn để gửi khiếu nại.');
            return;
        }
        order.innerHTML = orders.map(o => option(o.id, o.code + ' · ' + o.film)).join('');
        if (orders.some(o => o.id === params.get('order')))
            order.value = params.get('order');
        const updateCinema = () => { var _a; cinema.innerHTML = option('', ((_a = orders.find(o => o.id === order.value)) === null || _a === void 0 ? void 0 : _a.cinema) || ''); };
        cinema.disabled = true;
        order.addEventListener('change', updateCinema);
        updateCinema();
        type.innerHTML = option('THANH_TOAN', 'Thanh toán') + option('HOAN_DOI_VE', 'Hoàn hoặc đổi vé') +
            option('PHONG_CHIEU', 'Phòng chiếu') + option('BAP_NUOC', 'Bắp nước') + option('KHAC', 'Khác');
        title.maxLength = 150;
        details.maxLength = 2000;
        phone.maxLength = 15;
        title.required = details.required = phone.required = true;
        action(form, async () => {
            const item = await api('/complaints', { order: order.value, type: type.value,
                title: title.value, details: details.value, phone: phone.value });
            await render();
            message('Đã gửi khiếu nại ' + item.code + '.');
        });
    }
    async function management() {
        native();
        const q = await api('/manager/queue');
        const filters = root.querySelector('#queue-filters');
        const search = root.querySelector('#queue-search');
        const queue = root.querySelector('#queue-list');
        const detail = root.querySelector('[data-case-detail]');
        let selected = '';
        const items = [
            ...q.requests.map(r => ({ id: r.id, group: 'requests', title: labels[r.type] || r.type, code: r.code,
                status: r.status, note: r.reason, booking: r.booking, amount: r.amount, type: r.type })),
            ...q.refunds.map(r => ({ id: r.id, group: 'refunds', title: 'Hoàn tiền', code: 'Hoàn #' + r.id,
                status: r.status, note: labels[r.reason] || r.reason, booking: r.booking, amount: r.amount, type: r.reason })),
            ...q.complaints.map(r => ({ id: r.id, group: 'complaints', title: r.title, code: r.code,
                status: r.status, note: r.details, booking: '', amount: 0, type: r.reply || '' }))
        ];
        function draw() {
            const term = search.value.trim().toLocaleLowerCase('vi');
            const filtered = items.filter(i => i.group === queueFilter && [i.title, i.code, i.booking].some(v => v.toLocaleLowerCase('vi').includes(term)));
            const item = filtered.find(i => i.id === selected) || filtered[0];
            selected = (item === null || item === void 0 ? void 0 : item.id) || '';
            queue.innerHTML = filtered.map(i => `<article class="tv2-card">
        <button type="button" class="tv2-queue-item" aria-pressed="${i.id === selected}" data-case="${i.id}">
        <span>${safe(i.code)} · ${safe(i.title)}</span>${chip(i.status)}</button></article>`).join('') || '<p>Chưa có yêu cầu phù hợp.</p>';
            if (!item) {
                detail.innerHTML = '';
                return;
            }
            let form = '';
            if (item.group === 'requests' && item.status === 'CHO_DUYET')
                form = `<form class="tv2-form">
        ${item.type === 'DOI_SUAT' ? '<p>Ghi nhận kết quả duyệt yêu cầu đổi suất.</p>' : ''}
        <label>Ghi chú <input name="note" maxlength="255"></label><div class="tv2-actions">
        <button class="tv2-button" name="approve" value="yes">Duyệt</button><button class="tv2-button" name="approve" value="no">Từ chối</button></div></form>`;
            if (item.group === 'refunds' && session.demo && item.status !== 'DONE')
                form = '<form><button class="tv2-button">Hoàn tiền</button></form>';
            if (item.group === 'complaints' && ['CHO_XU_LY', 'DANG_XU_LY'].includes(item.status))
                form = `<form class="tv2-form">
        <label>Phản hồi <textarea name="reply" required maxlength="2000"></textarea></label>
        <button class="tv2-button">Gửi phản hồi</button></form>`;
            detail.innerHTML = `<article class="tv2-card"><p>${safe(item.code)} · ${chip(item.status)}</p><h2>${safe(item.title)}</h2>
        ${item.booking ? `<p>Mã đặt chỗ ${safe(item.booking)} · ${money(item.amount)}</p>` : ''}<p>${safe(item.note)}</p>
        ${item.group === 'complaints' && item.type ? `<p>Phản hồi: ${safe(item.type)}</p>` : ''}${form}</article>`;
            const active = item, editor = detail.querySelector('form');
            if (editor)
                action(editor, async (data) => {
                    if (active.group === 'requests')
                        await api('/manager/requests', { request: active.id, approve: data.get('approve') === 'yes', note: data.get('note') });
                    if (active.group === 'refunds')
                        await api('/manager/demo-refund', { refund: active.id });
                    if (active.group === 'complaints')
                        await api('/manager/complaints', { complaint: active.id, reply: data.get('reply') });
                    await render();
                    message('Đã cập nhật kết quả.');
                });
        }
        function updateFilters() {
            filters.innerHTML = tabs([['requests', 'Yêu cầu hủy và đổi suất'], ['refunds', 'Khoản hoàn'], ['complaints', 'Khiếu nại']], queueFilter, 'queue');
        }
        filters.addEventListener('click', event => {
            const button = event.target.closest('[data-queue]');
            if (button) {
                queueFilter = button.dataset.queue;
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
    async function render() {
        if (session.role !== (page === 'manager' ? 'QUAN_LY_RAP' : 'KHACH_HANG')) {
            shell('Chọn đúng vai trò', profile() + '<p>Đăng xuất và dùng tài khoản phù hợp với trang.</p>');
        }
        else if (page === 'seats')
            await seatSelection();
        else if (page === 'combo')
            await combo();
        else if (page === 'orders')
            await tickets();
        else if (page === 'payment')
            await checkout();
        else if (page === 'complaints')
            await complaints();
        else
            await management();
        const logout = root.querySelector('[data-logout]');
        if (logout)
            action(logout, async () => { await api('/logout', {}); login(); });
    }
    async function start() {
        try {
            session = await api('/session');
            await render();
        }
        catch (err) {
            if (err instanceof HttpError && err.status === 401)
                login();
            else {
                shell('XiTrum', '<button data-retry>Thử lại</button>');
                message(err.message, true);
                root.querySelector('[data-retry]').addEventListener('click', () => { void start(); });
            }
        }
    }
    void start().then(() => document.body.classList.add('tv2-ready'));
})();
