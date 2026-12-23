"use strict";
(() => {
    const page = document.body.dataset.tv2Page;
    const mount = document.getElementById('tv2');
    if (!page || !mount)
        return;
    const root = mount;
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
    const safe = (value) => String(value !== null && value !== void 0 ? value : '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
    const label = (state) => safe(labels[state] || state);
    const money = (v) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(Number(v));
    const date = (v) => new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
        timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(v));
    const option = (v, text) => `<option value="${safe(v)}">${safe(text)}</option>`;
    const choices = (rows) => rows.map(s => option(s.id, [s.film, s.cinema, s.room, date(s.starts)].join(' · '))).join('');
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
        const nav = page === 'manager' ? '' :
            '<a href="ve-cua-toi.html">Vé của tôi</a><a href="thanh-toan.html">Thanh toán</a><a href="khieu-nai.html">Khiếu nại</a><a href="../admin/khieu-nai.html">Quản lý rạp</a>';
        root.innerHTML = `<div class="tv2-header"><h1>${title}</h1><nav>${nav}</nav></div>
      <div class="tv2-notice" data-notice role="status" aria-live="polite" hidden></div>${html}`;
    }
    const profile = () => `<div class="tv2-account"><span>${safe(session.name)}</span>
    <form data-logout><button class="secondary">Đăng xuất</button></form></div>`;
    const policy = () => `<p class="tv2-policy">Gửi yêu cầu hủy trước giờ chiếu ít nhất
    ${session.policy.minutes % 60 === 0 ? session.policy.minutes / 60 + ' giờ' : session.policy.minutes + ' phút'}.
    Quản lý rạp duyệt, hoàn ${session.policy.percent}% số tiền thực trả.</p>`;
    const statusBadge = (state) => `<span class="tv2-badge" data-state="${safe(state)}">${label(state)}</span>`;
    const refundLines = (rows) => (rows || []).map(r => `<p class="tv2-status">${statusBadge(r.status)} · ${money(r.amount)} · ${label(r.reason)}</p>`).join('');
    function login() {
        shell('Đăng nhập', `<form class="tv2-card tv2-form"><label>Email <input name="email" type="email" autocomplete="username" required></label>
      <label>Mật khẩu <input name="password" type="password" autocomplete="current-password" required></label><button>Đăng nhập</button></form>`);
        action(root.querySelector('form'), async (data) => {
            await api('/login', { email: data.get('email'), password: data.get('password') });
            await start();
        });
    }
    async function tickets() {
        const orders = await api('/orders');
        shell('Vé của tôi', profile() + policy() + `<section data-request-form></section><div class="tv2-grid">${orders.map(o => {
            const canRequest = o.status === 'DA_THANH_TOAN' && o.screening_status !== 'DA_HUY' && !o.request &&
                o.tickets.every(t => t.status !== 'DA_SOAT') && Date.parse(o.starts) - Date.now() >= session.policy.minutes * 60000;
            const items = o.tickets.map(t => `<li>${safe(t.seat)} · ${safe(t.code)} · ${label(t.status)}
        ${t.canScan ? `<details><summary>Xem mã QR</summary><img loading="lazy" width="220" height="220"
          src="/api/tv2/qr?ticket=${encodeURIComponent(t.id)}" alt="Mã QR vé ${safe(t.code)}"></details>` : ''}</li>`).join('');
            return `<article class="tv2-card"><h2>${safe(o.film)}</h2><p>${safe(o.cinema)} · ${safe(o.room)} · ${date(o.starts)}</p>
        <p class="tv2-status">${safe(o.code)} · ${label(o.status)} · ${money(o.amount)}</p><ul>${items}</ul>
        ${refundLines(o.refunds)}${o.request ? `<p>Yêu cầu ${label(o.request.type).toLowerCase()} · ${label(o.request.status)}</p>
          ${o.request.note ? `<p>${safe(o.request.note)}</p>` : ''}
          ${o.request.type === 'DOI_SUAT' && o.request.status === 'DA_DUYET' ? '<p>Đã duyệt yêu cầu. Vé mới chưa được phát hành.</p>' : ''}` : ''}
        <div class="tv2-actions">
        ${o.status === 'CHO_THANH_TOAN' && Date.parse(o.deadline) > Date.now() ? `<a class="tv2-button" href="thanh-toan.html?order=${o.id}">Thanh toán</a>` : ''}
        ${canRequest ? `<button data-request="${o.id}" data-kind="HUY_VE">Yêu cầu hủy vé</button>
          <button class="secondary" data-request="${o.id}" data-kind="DOI_SUAT">Yêu cầu đổi suất</button>` : ''}
        <a href="khieu-nai.html?order=${o.id}">Gửi khiếu nại</a></div></article>`;
        }).join('') || '<p>Bạn chưa có đơn vé. <a href="thanh-toan.html">Chọn suất chiếu</a>.</p>'}</div>`);
        for (const button of root.querySelectorAll('[data-request]'))
            button.addEventListener('click', async () => {
                try {
                    const order = button.dataset.request, type = button.dataset.kind;
                    const exchange = type === 'DOI_SUAT';
                    const screenings = exchange ? await api('/screenings?exchange=' + encodeURIComponent(order)) : [];
                    if (exchange && !screenings.length)
                        return message('Chưa có suất phù hợp.', true);
                    const panel = root.querySelector('[data-request-form]');
                    panel.innerHTML = `<form class="tv2-card tv2-form"><h2>${exchange ? 'Yêu cầu đổi suất' : 'Yêu cầu hủy vé'}</h2>
          ${exchange ? `<label>Suất muốn đổi <select name="target">${choices(screenings)}</select></label>` : policy()}
          <label>Lý do <textarea name="reason" maxlength="255" required></textarea></label>
          <div class="tv2-actions"><button>Gửi yêu cầu</button><button type="button" class="secondary" data-close>Đóng</button></div></form>`;
                    panel.querySelector('[data-close]').addEventListener('click', () => { panel.innerHTML = ''; });
                    action(panel.querySelector('form'), async (f) => {
                        await api('/requests', { order, type, target: f.get('target'), reason: f.get('reason') });
                        await render();
                        message('Đã gửi yêu cầu cho quản lý rạp.');
                    });
                    panel.querySelector('textarea').focus();
                }
                catch (err) {
                    message(err.message, true);
                }
            });
    }
    async function checkout() {
        const orders = await api('/orders');
        const order = orders.find(o => o.id === params.get('order'));
        if (!order) {
            const screenings = await api('/screenings');
            shell('Đặt vé và thanh toán', profile() + orders.filter(o => o.status === 'CHO_THANH_TOAN' && Date.parse(o.deadline) > Date.now())
                .map(o => `<p><a href="?order=${o.id}">Tiếp tục đơn ${safe(o.code)} · ${money(o.amount)}</a></p>`).join('') +
                (screenings.length ? `<form class="tv2-card tv2-form" data-reserve><label>Chọn suất
          <select name="screening">${choices(screenings)}</select></label><fieldset disabled></fieldset>
          <button disabled>Giữ ghế và tiếp tục</button></form>` : '<p>Hiện không có suất mở bán.</p>'));
            const form = root.querySelector('[data-reserve]');
            if (!form)
                return;
            const select = form.querySelector('select'), seatPanel = form.querySelector('fieldset'), reserve = form.querySelector('button');
            let version = 0;
            async function loadSeats() {
                const requested = ++version;
                seatPanel.disabled = true;
                reserve.disabled = true;
                seatPanel.innerHTML = '<legend>Chọn ghế</legend><p>Đang tải…</p>';
                try {
                    const seats = await api('/seats?screening=' + encodeURIComponent(select.value));
                    if (requested !== version)
                        return;
                    seatPanel.innerHTML = '<legend>Ghế người lớn</legend><div class="tv2-seats">' + seats.map(s => `<label><input name="seats" type="checkbox" value="${s.id}"> ${safe(s.label)} · ${money(s.price)}</label>`).join('') + '</div>';
                    seatPanel.disabled = false;
                    if (!seats.length)
                        message('Suất này đã hết ghế trống.', true);
                }
                catch (err) {
                    if (requested === version)
                        message(err.message, true);
                }
            }
            seatPanel.addEventListener('change', () => { reserve.disabled = !seatPanel.querySelector('input:checked'); });
            select.addEventListener('change', () => { void loadSeats(); });
            action(form, async (f) => {
                const placed = await api('/orders', { screening: f.get('screening'), seats: f.getAll('seats').map(Number),
                    mobile: location.pathname.startsWith('/mobile/') });
                location.assign('?order=' + encodeURIComponent(placed.id));
            });
            await loadSeats();
            return;
        }
        const waiting = order.status === 'CHO_THANH_TOAN' && Date.parse(order.deadline) > Date.now();
        shell('Thanh toán', profile() + `<article class="tv2-card"><h2>${safe(order.film)}</h2>
      <p>${safe(order.code)} · ${date(order.starts)} · ${money(order.amount)}</p>
      <p class="tv2-status">${waiting || order.status !== 'CHO_THANH_TOAN' ? label(order.status) : 'Đã hết hạn giữ ghế'}</p>${refundLines(order.refunds)}
      ${waiting ? `<p>Hạn giữ ghế ${date(order.deadline)}</p>${session.demo ? '<form data-pay><button>Mở cổng mô phỏng</button></form>' :
            '<p>Cổng thanh toán chưa được cấu hình.</p>'}` : ''}
      <div data-gateway></div><div class="tv2-actions"><a href="ve-cua-toi.html">Xem vé của tôi</a>
      <a href="khieu-nai.html?order=${order.id}">Gửi khiếu nại</a><a href="thanh-toan.html">Chọn suất khác</a></div></article>`);
        const pay = root.querySelector('[data-pay]');
        if (!pay)
            return;
        action(pay, async () => {
            const attempt = await api('/payment/start', { order: order.id });
            if (attempt.state === 'HET_GIO_GIU_GHE') {
                await render();
                return message('Đơn đã hết hạn giữ ghế.', true);
            }
            const gateway = root.querySelector('[data-gateway]');
            gateway.innerHTML = `<form><p>Chờ kết quả từ cổng mô phỏng. Không thu tiền thật.</p>
        <div class="tv2-actions"><button name="success" value="true">Mô phỏng thành công</button>
        <button name="success" value="false" class="secondary">Mô phỏng thất bại</button></div></form>`;
            pay.hidden = true;
            action(gateway.querySelector('form'), async (f) => {
                const { result } = await api('/payment/demo-result', { ref: attempt.ref, success: f.get('success') === 'true' });
                await render();
                const messages = { CONFIRMED: 'Thanh toán thành công. Vé đã xuất hiện trong Vé của tôi.',
                    FAILED: 'Thanh toán thất bại. Bạn có thể thử lại trong hạn giữ ghế.', LATE_REFUND: 'Đã ghi nhận tiền thu. Khoản hoàn đang chờ xử lý.',
                    DUPLICATE: 'Kết quả đã được ghi nhận.', ERROR: 'Đã lưu nhật ký. Giao dịch cần được đối soát.' };
                message(messages[result] || 'Kết quả: ' + result, ['FAILED', 'ERROR', 'IGNORED', 'AMOUNT_MISMATCH'].includes(result));
            });
            gateway.querySelector('button').focus();
        });
    }
    async function complaints() {
        const [orders, history] = await Promise.all([api('/orders'), api('/complaints')]);
        shell('Khiếu nại', profile() + (orders.length ? `<form class="tv2-card tv2-form" data-complaint>
      <label>Đơn vé <select name="order">${orders.map(o => option(o.id, o.code + ' · ' + o.film)).join('')}</select></label>
      <label>Loại khiếu nại <select name="type">${option('THANH_TOAN', 'Thanh toán') + option('HOAN_DOI_VE', 'Hoàn hoặc đổi vé')
            + option('PHONG_CHIEU', 'Phòng chiếu') + option('BAP_NUOC', 'Bắp nước') + option('KHAC', 'Khác')}</select></label>
      <label>Số điện thoại <input type="tel" name="phone" required maxlength="15"></label>
      <label>Tiêu đề <input name="title" required maxlength="150"></label>
      <label>Nội dung <textarea name="details" required maxlength="2000"></textarea></label><button>Gửi khiếu nại</button>
      </form>` : '<p>Bạn chưa có đơn để gửi khiếu nại.</p>') +
            `<h2>Khiếu nại đã gửi</h2><div class="tv2-grid">${history.map(c => `<article class="tv2-card"><h3>${safe(c.title)}</h3>
        <p>${safe(c.code)} · ${label(c.status)}</p><p>${safe(c.reply)}</p></article>`).join('') || '<p>Chưa có khiếu nại.</p>'}</div>`);
        const form = root.querySelector('[data-complaint]');
        if (!form)
            return;
        const order = params.get('order');
        if (orders.some(o => o.id === order))
            form.querySelector('select').value = order;
        action(form, async (data) => {
            const item = await api('/complaints', { order: data.get('order'), type: data.get('type'),
                title: data.get('title'), details: data.get('details'), phone: data.get('phone') });
            await render();
            message('Đã gửi khiếu nại ' + item.code + '.');
        });
    }
    async function management() {
        const q = await api('/manager/queue');
        shell('Duyệt hủy vé, hoàn tiền và khiếu nại', `<h2>Yêu cầu hủy hoặc đổi suất</h2><div class="tv2-grid">
      ${q.requests.map(r => `<article class="tv2-card"><h3>${safe(r.code)} · ${label(r.type)}</h3>
        <p>${safe(r.booking)} · ${statusBadge(r.status)} · ${money(r.amount)}</p><p>${safe(r.reason)}</p>
        ${r.status === 'CHO_DUYET' ? `<form class="tv2-form" data-review="${r.id}">
        ${r.type === 'DOI_SUAT' ? '<p>Hiện chỉ ghi nhận kết quả duyệt yêu cầu đổi suất.</p>' : ''}
        <label>Ghi chú <input name="note" maxlength="255"></label><div class="tv2-actions">
        <button name="approve" value="yes">Duyệt</button><button name="approve" value="no" class="secondary">Từ chối</button>
        </div></form>` : ''}</article>`).join('') || '<p>Chưa có yêu cầu.</p>'}
      </div><h2>Khoản hoàn</h2><div class="tv2-grid">${q.refunds.map(r => `<article class="tv2-card"><h3>${safe(r.booking)}</h3>
        ${refundLines([r])}${session.demo && r.status !== 'DONE' ? `<form data-refund="${r.id}"><button>Mô phỏng xác nhận đã hoàn</button></form>` : ''}
        </article>`).join('') || '<p>Chưa có khoản hoàn.</p>'}
      </div><h2>Khiếu nại của rạp</h2><div class="tv2-grid">${q.complaints.map(c => `<article class="tv2-card"><h3>${safe(c.title)}</h3>
        <p>${safe(c.code)} · ${statusBadge(c.status)}</p><p>${safe(c.details)}</p><p>${safe(c.reply)}</p>
        ${['CHO_XU_LY', 'DANG_XU_LY'].includes(c.status) ? `<form class="tv2-form" data-reply="${c.id}">
          <label>Phản hồi <textarea name="reply" required maxlength="2000"></textarea></label><div class="tv2-actions">
          <button name="approve" value="yes">Giải quyết khiếu nại</button><button name="approve" value="no" class="secondary">Từ chối</button></div>
          </form>` : ''}</article>`).join('') || '<p>Chưa có khiếu nại.</p>'}</div>`);
        const auth = document.querySelector('#manager-auth');
        if (auth)
            auth.innerHTML = profile();
        for (const form of root.querySelectorAll('form[data-review], form[data-refund], form[data-reply]')) {
            action(form, async (f) => {
                if (form.dataset.review)
                    await api('/manager/requests', { request: form.dataset.review, approve: f.get('approve') === 'yes', note: f.get('note') });
                if (form.dataset.refund)
                    await api('/manager/demo-refund', { refund: form.dataset.refund });
                if (form.dataset.reply)
                    await api('/manager/complaints', { complaint: form.dataset.reply, reply: f.get('reply'), approve: f.get('approve') !== 'no' });
                await render();
                message('Đã cập nhật kết quả.');
            });
        }
    }
    async function render() {
        if (session.role !== (page === 'manager' ? 'QUAN_LY_RAP' : 'KHACH_HANG')) {
            shell('Chọn đúng vai trò', profile() + '<p>Đăng xuất và dùng tài khoản phù hợp với trang.</p>');
        }
        else if (page === 'orders')
            await tickets();
        else if (page === 'payment')
            await checkout();
        else if (page === 'complaints')
            await complaints();
        else
            await management();
        const logout = page === 'manager' ? document.querySelector('#manager-auth [data-logout]') : root.querySelector('[data-logout]');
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
    void start();
})();
