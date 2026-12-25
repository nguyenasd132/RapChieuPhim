"use strict";
var StaffCheckIn;
(function (StaffCheckIn) {
    StaffCheckIn.date = new Intl.DateTimeFormat('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
    class RequestError extends Error {
        constructor(status, message) {
            super(message);
            this.status = status;
        }
    }
    StaffCheckIn.RequestError = RequestError;
    async function api(path, data) {
        var _a;
        const res = await fetch('/api/tv2' + path, data === undefined ? {} : {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        if (!((_a = res.headers.get('content-type')) === null || _a === void 0 ? void 0 : _a.includes('application/json'))) {
            throw new Error('Mở trang Soát vé qua máy chủ XiTrum.');
        }
        const payload = await res.json();
        if (!res.ok)
            throw new RequestError(res.status, payload.message);
        return payload;
    }
    StaffCheckIn.api = api;
    function issueText(ticket, issue) {
        switch (issue) {
            case 'VE_DA_SU_DUNG':
                return ticket.checkedAt
                    ? 'Vé đã sử dụng lúc ' + StaffCheckIn.date.format(new Date(ticket.checkedAt))
                    : 'Vé đã được sử dụng.';
            case 'VE_DA_HUY':
                return 'Vé đã hủy hoặc hoàn tiền.';
            case 'SUAT_DA_HUY':
                return 'Suất chiếu đã hủy.';
            case 'NGOAI_GIO_SOAT':
                return 'Chỉ soát từ ' + ticket.minutes + ' phút trước giờ chiếu đến hết suất.';
            case 'CAN_XAC_THUC':
                return 'Vé cần xác thực giấy tờ trước khi vào rạp.';
            default:
                return 'Vé hợp lệ · Chờ xác nhận vào rạp';
        }
    }
    StaffCheckIn.issueText = issueText;
})(StaffCheckIn || (StaffCheckIn = {}));
var StaffCheckIn;
(function (StaffCheckIn) {
    function createQrScanner(options) {
        const decoder = window.jsQR;
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d', { willReadFrequently: true });
        let stream = null;
        let cameraRequest = 0;
        let nextFrame;
        function readQr(source, width, height) {
            var _a;
            if (!decoder || !context)
                throw new Error('Trình đọc QR chưa sẵn sàng. Bạn có thể nhập mã vé.');
            const scale = Math.min(1, 1280 / Math.max(width, height));
            canvas.width = Math.max(1, Math.round(width * scale));
            canvas.height = Math.max(1, Math.round(height * scale));
            context.drawImage(source, 0, 0, canvas.width, canvas.height);
            const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
            return (_a = decoder(pixels.data, canvas.width, canvas.height)) === null || _a === void 0 ? void 0 : _a.data.trim();
        }
        function stopCamera() {
            cameraRequest++;
            window.clearTimeout(nextFrame);
            stream === null || stream === void 0 ? void 0 : stream.getTracks().forEach(track => track.stop());
            stream = null;
            options.video.srcObject = null;
            options.video.hidden = true;
            options.camera.disabled = false;
            options.camera.textContent = 'Mở camera';
        }
        function scanFrame() {
            if (!stream)
                return;
            try {
                const code = options.video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
                    readQr(options.video, options.video.videoWidth, options.video.videoHeight);
                if (code) {
                    stopCamera();
                    options.onDecoded(code);
                    return;
                }
                nextFrame = window.setTimeout(scanFrame, 150);
            }
            catch (error) {
                stopCamera();
                options.onError(error);
            }
        }
        async function toggleCamera() {
            var _a;
            if (stream) {
                stopCamera();
                return;
            }
            if (!((_a = navigator.mediaDevices) === null || _a === void 0 ? void 0 : _a.getUserMedia) || !decoder || !context) {
                options.onReport('Camera chưa sẵn sàng. Dùng ảnh QR hoặc nhập mã vé.', 'error');
                return;
            }
            options.onBeforeStart();
            const request = ++cameraRequest;
            options.camera.disabled = true;
            try {
                const media = await navigator.mediaDevices.getUserMedia({
                    video: { facingMode: { ideal: 'environment' } },
                    audio: false
                });
                if (request !== cameraRequest) {
                    media.getTracks().forEach(track => track.stop());
                    return;
                }
                stream = media;
                options.video.srcObject = media;
                options.video.hidden = false;
                options.camera.disabled = false;
                options.camera.textContent = 'Tắt camera';
                options.onReport('Đưa mã QR vào khung hình.');
                scanFrame();
            }
            catch (_b) {
                if (request !== cameraRequest)
                    return;
                stopCamera();
                options.onReport('Không mở được camera. Kiểm tra quyền camera hoặc dùng ảnh QR.', 'error');
            }
        }
        return { readQr, stopCamera, toggleCamera };
    }
    StaffCheckIn.createQrScanner = createQrScanner;
})(StaffCheckIn || (StaffCheckIn = {}));
(() => {
    if (!document.getElementById('staff-login'))
        return;
    const { RequestError, api, date, issueText } = StaffCheckIn;
    const el = (id) => document.getElementById(id);
    const login = el('staff-login');
    const workspace = el('staff-workspace');
    const account = el('staff-account');
    const notice = el('staff-notice');
    const input = el('scan-input');
    const scan = el('scan-btn');
    const confirm = el('confirm-checkin-btn');
    const details = el('verify-details');
    const status = el('verify-status');
    const camera = el('scan-camera');
    const video = el('scan-video');
    const file = el('scan-file');
    const verifyPanel = el('verify-ticket-panel');
    const verifyButton = el('verify-ticket-btn');
    const verifyDocType = el('verify-doc-type');
    let candidate = null;
    let generation = 0;
    let confirming = false;
    let stats = { total: 0, ok: 0, reject: 0 };
    function syncStats() {
        const t = document.getElementById('checkin-stat-total');
        const o = document.getElementById('checkin-stat-ok');
        const r = document.getElementById('checkin-stat-reject');
        if (t)
            t.textContent = String(stats.total);
        if (o)
            o.textContent = String(stats.ok);
        if (r)
            r.textContent = String(stats.reject);
    }
    function report(text, tone = 'neutral') {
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
    function showTicket(ticket) {
        var _a, _b;
        details.hidden = false;
        (_b = (_a = window.XiTrumUI) === null || _a === void 0 ? void 0 : _a.enter) === null || _b === void 0 ? void 0 : _b.call(_a, details);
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
    function requestFailed(error) {
        const message = error.message;
        if (error instanceof RequestError && error.status === 401)
            signedOut(message);
        else
            report(message, 'error');
    }
    async function lookup(code) {
        if (confirming)
            return;
        invalidate();
        const current = generation;
        if (!code) {
            report('Nhập mã vé hoặc quét QR để tra vé.');
            return;
        }
        input.value = code;
        report('Đang tra vé…');
        const ui = window.XiTrumUI;
        try {
            const runLookup = () => api('/staff/lookup', { code });
            const { ticket } = (ui === null || ui === void 0 ? void 0 : ui.withButtonFeedback)
                ? await ui.withButtonFeedback(scan, runLookup, { minDelay: 240, loadingText: 'Đang tra...' })
                : await runLookup();
            if (current === generation) {
                stats.total += 1;
                if (ticket.issue)
                    stats.reject += 1;
                syncStats();
                showTicket(ticket);
            }
        }
        catch (error) {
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
        if (!el('verify-code').textContent)
            return;
        const code = input.value.trim();
        if (!code || confirming)
            return;
        verifyButton.disabled = true;
        try {
            const result = await api('/staff/verify-ticket', {
                code,
                docType: verifyDocType.value
            });
            showTicket(result.ticket);
            report('Đã xác thực giấy tờ. Có thể xác nhận vé vào rạp.', 'success');
        }
        catch (error) {
            requestFailed(error);
        }
        finally {
            verifyButton.disabled = false;
        }
    });
    file.addEventListener('change', async () => {
        var _a;
        const image = (_a = file.files) === null || _a === void 0 ? void 0 : _a.item(0);
        file.value = '';
        if (!image || confirming)
            return;
        scanner.stopCamera();
        invalidate();
        const current = generation;
        try {
            if (image.size > 10 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(image.type)) {
                throw new Error('Chọn ảnh PNG, JPEG hoặc WebP tối đa 10 MB.');
            }
            const bitmap = await createImageBitmap(image);
            try {
                if (current !== generation)
                    return;
                const code = scanner.readQr(bitmap, bitmap.width, bitmap.height);
                if (code)
                    await lookup(code);
                else
                    report('Không đọc được QR. Hãy chọn ảnh rõ hơn hoặc nhập mã vé.', 'error');
            }
            finally {
                bitmap.close();
            }
        }
        catch (error) {
            if (current === generation)
                requestFailed(error);
        }
    });
    el('scan-form').addEventListener('submit', event => {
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
        var _a, _b, _c;
        if (!candidate || confirming)
            return;
        const code = input.value.trim();
        scanner.stopCamera();
        confirming = true;
        input.disabled = scan.disabled = camera.disabled = file.disabled = true;
        report('Đang ghi nhận lượt soát…');
        const ui = window.XiTrumUI;
        try {
            const runCheckIn = () => api('/staff/check-in', { code });
            const { ticket, outcome } = (ui === null || ui === void 0 ? void 0 : ui.withButtonFeedback)
                ? await ui.withButtonFeedback(confirm, runCheckIn, { minDelay: 280, loadingText: 'Đang xác nhận...' })
                : await runCheckIn();
            if (ticket)
                showTicket(ticket);
            else
                invalidate();
            if (!outcome.hop_le || !ticket) {
                stats.reject += 1;
                syncStats();
                report(outcome.thong_bao || (ticket ? issueText(ticket, outcome.ma_loi || ticket.issue) : 'Không thể soát vé này.'), 'error');
                (_a = ui === null || ui === void 0 ? void 0 : ui.shake) === null || _a === void 0 ? void 0 : _a.call(ui, details);
                return;
            }
            stats.ok += 1;
            syncStats();
            report(outcome.thong_bao || 'Đã xác nhận vào rạp · Vé đã sử dụng', 'success');
            (_b = ui === null || ui === void 0 ? void 0 : ui.toast) === null || _b === void 0 ? void 0 : _b.call(ui, 'Đã xác nhận vé ' + ticket.code + ' vào rạp.', 'success');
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
            (_c = ui === null || ui === void 0 ? void 0 : ui.enter) === null || _c === void 0 ? void 0 : _c.call(ui, item);
            el('staff-history-empty').hidden = true;
        }
        catch (error) {
            requestFailed(error);
        }
        finally {
            confirming = false;
            input.disabled = scan.disabled = camera.disabled = file.disabled = false;
            confirm.disabled = !candidate;
            input.focus();
            input.select();
        }
    });
    async function start() {
        var _a, _b;
        try {
            const session = await api('/session?optional=1');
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
            const initials = session.name.split(/\s+/).slice(-2).map((x) => x[0]).join('').toUpperCase();
            const sbName = document.getElementById('staff-sidebar-name');
            const sbRole = document.getElementById('staff-sidebar-role');
            const sbInit = document.getElementById('staff-sidebar-initials');
            if (sbName)
                sbName.textContent = session.name;
            if (sbInit)
                sbInit.textContent = initials || 'NV';
            if (sbRole)
                sbRole.textContent = session.role === 'QUAN_LY_CA' ? 'Trưởng ca · Soát vé QR' : 'NV Bán vé · Soát vé QR';
            try {
                const cur = await api('/staff/shift/current');
                const sub = document.getElementById('staff-header-sub');
                if (sub && ((_a = cur === null || cur === void 0 ? void 0 : cur.staff) === null || _a === void 0 ? void 0 : _a.cinemaName)) {
                    sub.textContent = cur.staff.cinemaName + (((_b = cur.shift) === null || _b === void 0 ? void 0 : _b.counter) ? ' · ' + cur.shift.counter : ' · Cổng soát vé QR');
                }
            }
            catch (_c) {
                /* giữ nhãn mặc định nếu không lấy được rạp */
            }
            syncStats();
            report('Nhập mã hoặc quét QR để tra vé.');
            input.focus();
        }
        catch (error) {
            signedOut(error instanceof RequestError && error.status === 401 ? '' : error.message);
        }
    }
    login.addEventListener('submit', async (event) => {
        var _a, _b;
        event.preventDefault();
        const submit = login.querySelector('button');
        const data = new FormData(login);
        const ui = window.XiTrumUI;
        try {
            const runLogin = async () => {
                await api('/login', { email: data.get('email'), password: data.get('password') });
                login.reset();
                await start();
            };
            if (ui === null || ui === void 0 ? void 0 : ui.withButtonFeedback)
                await ui.withButtonFeedback(submit, runLogin, { minDelay: 300, loadingText: 'Đang đăng nhập...' });
            else
                await runLogin();
            (_a = ui === null || ui === void 0 ? void 0 : ui.toast) === null || _a === void 0 ? void 0 : _a.call(ui, 'Đăng nhập cổng soát vé thành công!', 'success');
        }
        catch (error) {
            notice.textContent = error.message;
            (_b = ui === null || ui === void 0 ? void 0 : ui.shake) === null || _b === void 0 ? void 0 : _b.call(ui, notice);
        }
    });
    el('staff-logout').addEventListener('click', async () => {
        if (confirming)
            return;
        try {
            await api('/logout', {});
            signedOut();
        }
        catch (error) {
            requestFailed(error);
        }
    });
    window.addEventListener('pagehide', scanner.stopCamera);
    void start();
})();
(() => {
    const page = location.pathname.split('/').pop() || '';
    const main = document.querySelector('main');
    if (!main || !['ca-truc.html', 'ban-ve-pos.html', 'bap-nuoc.html'].includes(page))
        return;
    const ui = () => window.XiTrumUI || {};
    const toast = (message, variant = 'info') => {
        var _a, _b;
        (_b = (_a = ui()).toast) === null || _b === void 0 ? void 0 : _b.call(_a, message, variant);
    };
    const runFeedback = (button, fn, opts) => {
        const helper = ui().withButtonFeedback;
        if (typeof helper === 'function' && button)
            return helper(button, fn, opts);
        return fn();
    };
    const api = async (path, body) => {
        const r = await fetch('/api/tv2' + path, {
            method: body ? 'POST' : 'GET',
            credentials: 'same-origin',
            headers: body ? { 'Content-Type': 'application/json' } : {},
            body: body ? JSON.stringify(body) : undefined,
        });
        const ct = r.headers.get('content-type') || '';
        if (!ct.includes('application/json')) {
            throw new Error('Mở trang nhân viên qua máy chủ XiTrum (npm --prefix GiaoDien start) để đồng bộ dữ liệu trực tiếp.');
        }
        const data = await r.json().catch(() => ({ message: 'Phản hồi máy chủ không hợp lệ.' }));
        if (!r.ok)
            throw new Error(data.message || 'Yêu cầu thất bại.');
        return data;
    };
    const node = (tag, cls, txt) => {
        const e = document.createElement(tag);
        e.className = cls;
        if (txt !== undefined)
            e.textContent = txt;
        return e;
    };
    const money = (n) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(n || 0);
    const date = (s) => new Date(s).toLocaleString('vi-VN');
    const opsCore = window.XiTrumOpsCore || {};
    const formatPayMethod = (code) => typeof opsCore.formatPaymentMethod === 'function' ? opsCore.formatPaymentMethod(code) : code;
    const formatVnDate = (iso) => typeof opsCore.formatVnDate === 'function' ? opsCore.formatVnDate(iso) : String(iso || '').slice(0, 10);
    const syncHeaderStatus = (text, tone = 'neutral') => {
        const label = document.getElementById('hdr-status');
        const pill = document.getElementById('hdr-status-pill');
        const icon = document.getElementById('hdr-status-icon');
        if (label)
            label.textContent = text;
        if (icon) {
            icon.textContent = tone === 'success' ? 'verified_user' : tone === 'error' ? 'error' : tone === 'warning' ? 'warning' : 'schedule';
        }
        if (pill) {
            const toneCls = tone === 'success'
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : tone === 'error'
                    ? 'bg-red-50 text-red-800 border border-red-200'
                    : tone === 'warning'
                        ? 'bg-amber-50 text-amber-800 border border-amber-200'
                        : 'bg-light-surface-variant text-light-primary border border-light-outline-variant';
            pill.className = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full font-label text-label-sm whitespace-nowrap shrink-0 ' + toneCls;
        }
    };
    const shell = node('section', 'lg:col-span-12 w-full min-w-0 flex flex-col items-center justify-start gap-gutter-lg');
    const notice = node('p', 'w-full max-w-md rounded-lg border border-light-outline-variant bg-light-surface-container-low px-4 py-3 text-body-md text-light-on-surface font-medium empty:hidden');
    notice.setAttribute('role', 'status');
    // UX-08: Polished Modern Blue Cinema Staff Login Card with Password Toggle
    const login = node('form', 'w-full max-w-md rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-gutter-xl shadow-sm flex flex-col gap-gutter-md');
    login.hidden = true;
    const loginHead = node('div', 'flex items-center gap-gutter-sm pb-gutter-sm border-b border-light-outline-variant/60');
    const loginIcon = node('span', 'inline-flex items-center justify-center w-10 h-10 rounded-md bg-gradient-to-br from-light-primary to-light-secondary text-light-on-primary shadow-sm shrink-0');
    loginIcon.innerHTML = '<span class="material-symbols-outlined text-title-lg icon-filled" aria-hidden="true">badge</span>';
    const loginTitleWrap = node('div', '');
    loginTitleWrap.append(node('h2', 'font-headline text-title-lg text-light-on-surface', 'Đăng nhập nhân viên'), node('p', 'font-body text-label-sm text-light-on-surface-variant', 'Xác thực tài khoản để mở quầy nghiệp vụ'));
    loginHead.append(loginIcon, loginTitleWrap);
    const emailWrap = node('label', 'flex flex-col gap-1.5 font-label text-label-sm text-light-on-surface', 'Email nhân viên');
    const email = node('input', 'block w-full min-h-[44px] rounded border-light-outline-variant bg-light-surface-container-low px-3 py-2.5 text-body-md text-light-on-surface focus:border-light-primary focus:ring-light-primary');
    email.type = 'email';
    email.name = 'email';
    email.autocomplete = 'username';
    email.placeholder = 'nhanvien@xitrum.vn';
    email.required = true;
    emailWrap.append(email);
    const passWrap = node('label', 'flex flex-col gap-1.5 font-label text-label-sm text-light-on-surface', 'Mật khẩu');
    const passBox = node('div', 'relative flex items-center');
    const password = node('input', 'block w-full min-h-[44px] rounded border-light-outline-variant bg-light-surface-container-low pl-3 pr-12 py-2.5 text-body-md text-light-on-surface focus:border-light-primary focus:ring-light-primary');
    password.type = 'password';
    password.name = 'password';
    password.autocomplete = 'current-password';
    password.placeholder = '••••••••';
    password.required = true;
    const passToggle = node('button', 'absolute right-1 inline-flex items-center justify-center w-10 h-10 rounded text-light-on-surface-variant hover:text-light-primary');
    passToggle.type = 'button';
    passToggle.setAttribute('aria-label', 'Hiện hoặc ẩn mật khẩu');
    passToggle.innerHTML = '<span class="material-symbols-outlined text-title-md" aria-hidden="true">visibility</span>';
    passToggle.addEventListener('click', () => {
        const isPw = password.type === 'password';
        password.type = isPw ? 'text' : 'password';
        const ic = passToggle.querySelector('.material-symbols-outlined');
        if (ic)
            ic.textContent = isPw ? 'visibility_off' : 'visibility';
    });
    passBox.append(password, passToggle);
    passWrap.append(passBox);
    const loginBtn = node('button', 'w-full min-h-[44px] rounded bg-light-primary hover:bg-light-primary-container px-4 py-2.5 font-label text-label-lg text-light-on-primary transition-colors', 'Đăng nhập vào ca trực');
    loginBtn.type = 'submit';
    login.append(loginHead, emailWrap, passWrap, loginBtn);
    const work = node('div', 'w-full flex flex-col gap-gutter-lg');
    work.hidden = true;
    const headerAccountSlot = document.getElementById('staff-header-account');
    const headerAccountPill = node('div', 'flex items-center gap-2 px-2.5 sm:px-3 py-1 rounded-full bg-light-surface-container border border-light-outline-variant text-label-sm');
    headerAccountPill.hidden = true;
    const headerRoleIcon = node('span', 'material-symbols-outlined text-body-lg text-light-primary hidden sm:inline', 'badge');
    headerRoleIcon.setAttribute('aria-hidden', 'true');
    const identity = node('span', 'font-label font-semibold text-light-on-surface max-w-[230px] truncate hidden md:inline');
    const logout = node('button', 'min-h-[44px] lg:min-h-[36px] px-3 py-1.5 rounded-full bg-light-surface-container-lowest border border-light-outline-variant text-light-primary hover:border-light-primary font-label text-label-sm transition-colors whitespace-nowrap', 'Đăng xuất');
    logout.type = 'button';
    headerAccountPill.append(headerRoleIcon, identity, logout);
    if (headerAccountSlot) {
        headerAccountSlot.replaceChildren(headerAccountPill);
    }
    else {
        const fallbackHeading = node('div', 'flex flex-wrap items-center justify-between gap-gutter-md rounded-lg border border-light-outline-variant bg-light-surface-container-lowest px-gutter-lg py-gutter-md shadow-sm');
        fallbackHeading.append(headerAccountPill);
        work.append(fallbackHeading);
    }
    const content = node('div', 'flex flex-col gap-gutter-lg');
    work.append(content);
    shell.append(notice, login, work);
    const original = Array.from(main.children);
    original.forEach(e => (e.hidden = true));
    main.prepend(shell);
    let staff = null;
    let sessionUserId = '';
    let userRole = '';
    let shift = null;
    let screenings = [];
    const panel = (title) => {
        const p = node('section', 'rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-gutter-lg shadow-sm flex flex-col gap-gutter-md');
        p.append(node('h3', 'font-headline text-title-md text-light-on-surface', title));
        return p;
    };
    const field = (labelText, type = 'text', value = '') => {
        const wrap = node('label', 'flex flex-col gap-1 text-label-sm font-label text-light-on-surface-variant', labelText);
        const i = node('input', 'min-h-[44px] rounded border border-light-outline-variant bg-light-surface-container-low px-3 py-2 text-body-md text-light-on-surface focus:border-light-primary focus:ring-light-primary');
        i.type = type;
        i.value = value;
        wrap.append(i);
        return { wrap, input: i };
    };
    const btn = (labelText, cls) => {
        const b = node('button', cls ||
            'min-h-[44px] rounded bg-light-primary px-4 py-2 font-label text-label-lg text-light-on-primary hover:bg-light-primary-container disabled:opacity-50 transition-colors', labelText);
        b.type = 'button';
        return b;
    };
    const msg = (p, s) => {
        p.textContent = s;
    };
    async function start() {
        try {
            const session = await api('/session?optional=1');
            if (!session || session.authenticated === false) {
                work.hidden = true;
                headerAccountPill.hidden = true;
                login.hidden = false;
                notice.classList.add('max-w-md');
                notice.textContent = '';
                return;
            }
            if (!['NHAN_VIEN_BAN_VE', 'QUAN_LY_CA'].includes(session.role)) {
                throw new Error('Vui lòng đăng nhập bằng tài khoản nhân viên bán vé hoặc quản lý ca.');
            }
            userRole = session.role;
            sessionUserId = String(session.id || session.ma_nguoi_dung || '');
            staff = session;
            const current = await api('/staff/shift/current');
            staff = current.staff;
            shift = current.shift;
            const displayName = (staff === null || staff === void 0 ? void 0 : staff.name) || session.name;
            const initials = displayName
                .split(/\s+/)
                .slice(-2)
                .map((x) => x[0])
                .join('')
                .toUpperCase();
            const stationLabel = page === 'bap-nuoc.html'
                ? 'Quầy F&B'
                : ((shift === null || shift === void 0 ? void 0 : shift.counter) || 'Chưa mở ca');
            const roleShort = userRole === 'QUAN_LY_CA' ? 'Trưởng ca' : 'NV Bán vé';
            identity.textContent = displayName + (userRole === 'QUAN_LY_CA' ? ' · Trưởng ca' : '');
            headerAccountPill.hidden = false;
            const headerSub = document.getElementById('staff-header-sub');
            if (headerSub) {
                headerSub.textContent = `${(staff === null || staff === void 0 ? void 0 : staff.cinemaName) || 'Rạp được phân công'} · ${stationLabel} · ${roleShort}`;
            }
            document.querySelectorAll('[data-staff-name]').forEach(el => { el.textContent = displayName; });
            document.querySelectorAll('[data-staff-initials]').forEach(el => { el.textContent = initials || 'NV'; });
            document.querySelectorAll('[data-staff-role]').forEach(el => {
                el.textContent = `${roleShort} · ${stationLabel}`;
            });
            login.hidden = true;
            work.hidden = false;
            notice.textContent = '';
            notice.classList.remove('max-w-md');
            if (page === 'ca-truc.html')
                await renderShift();
            if (page === 'ban-ve-pos.html')
                await renderPos();
            if (page === 'bap-nuoc.html')
                await renderCombos();
        }
        catch (e) {
            work.hidden = true;
            headerAccountPill.hidden = true;
            login.hidden = false;
            notice.classList.add('max-w-md');
            notice.textContent = e.message === 'Failed to fetch' ? 'Không kết nối được máy chủ.' : e.message;
        }
    }
    login.addEventListener('submit', async (ev) => {
        var _a, _b;
        ev.preventDefault();
        try {
            await runFeedback(loginBtn, async () => {
                await api('/login', { email: email.value, password: password.value });
                login.reset();
                await start();
            }, { minDelay: 300, loadingText: 'Đang đăng nhập...' });
            toast('Đăng nhập ca trực thành công!', 'success');
        }
        catch (e) {
            notice.textContent = e.message;
            (_b = (_a = ui()).shake) === null || _b === void 0 ? void 0 : _b.call(_a, notice);
        }
    });
    logout.addEventListener('click', async () => {
        var _a, _b;
        try {
            await runFeedback(logout, () => api('/logout', {}), { minDelay: 220, loadingText: 'Đang thoát...' });
            toast('Đã đăng xuất tài khoản nhân viên.', 'info');
            location.reload();
        }
        catch (e) {
            notice.textContent = e.message;
            (_b = (_a = ui()).shake) === null || _b === void 0 ? void 0 : _b.call(_a, notice);
        }
    });
    function resetContent() {
        var _a, _b;
        content.replaceChildren();
        (_b = (_a = ui()).enter) === null || _b === void 0 ? void 0 : _b.call(_a, content);
    }
    // UX-05: Shift Reconcile with +/- 44px steppers & Live System vs Counted Diff
    async function renderShift() {
        var _a, _b;
        resetContent();
        const current = await api('/staff/shift/current');
        shift = current.shift;
        staff = current.staff;
        if (!shift) {
            syncHeaderStatus('Chưa mở ca', 'neutral');
            const p = panel('Mở ca làm việc');
            const cinema = node('p', 'text-body-md text-light-on-surface-variant', staff.cinemaName + ' (' + staff.cinemaCode + ')');
            const counter = field('Quầy phục vụ', 'text', 'Quầy 02');
            const shiftWrap = node('label', 'flex flex-col gap-1 text-label-sm font-label text-light-on-surface-variant', 'Ca làm việc');
            const shiftSelect = node('select', 'min-h-[44px] rounded border border-light-outline-variant bg-light-surface-container-low px-3 py-2 text-body-md text-light-on-surface focus:border-light-primary focus:ring-light-primary');
            [['SANG', 'Ca Sáng'], ['CHIEU', 'Ca Chiều'], ['TOI', 'Ca Tối']].forEach(([v, l]) => shiftSelect.append(new Option(l, v)));
            shiftSelect.value = 'CHIEU';
            shiftWrap.append(shiftSelect);
            const startF = field('Bắt đầu', 'datetime-local');
            const endF = field('Kết thúc', 'datetime-local');
            const cash = field('Tiền đầu ca (đ)', 'number', '500000');
            const now = new Date();
            const plus = (d) => {
                const x = new Date(now.getTime() + d * 3600000);
                return new Date(x.getTime() - x.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
            };
            startF.input.value = plus(0);
            endF.input.value = plus(8);
            const grid = node('div', 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-gutter-md');
            grid.append(counter.wrap, shiftWrap, cash.wrap, startF.wrap, endF.wrap);
            const open = btn('Mở ca làm việc');
            open.addEventListener('click', async () => {
                var _a, _b;
                try {
                    await runFeedback(open, async () => {
                        await api('/staff/shift/open', {
                            cinemaId: staff.cinemaId,
                            counter: counter.input.value,
                            name: shiftSelect.value,
                            startedAt: new Date(startF.input.value).toISOString(),
                            endsAt: new Date(endF.input.value).toISOString(),
                            openingCash: Number(cash.input.value),
                        });
                        await renderShift();
                    }, { minDelay: 300, loadingText: 'Đang mở ca...' });
                    toast('Đã mở ca làm việc mới.', 'success');
                }
                catch (e) {
                    msg(notice, e.message);
                    (_b = (_a = ui()).shake) === null || _b === void 0 ? void 0 : _b.call(_a, notice);
                }
            });
            p.append(cinema, grid, open);
            content.append(p);
            await appendShiftExtras();
            return;
        }
        const data = await api('/staff/shift/reconcile');
        const t = data.totals || {};
        const expectedCash = Number((_b = (_a = t.systemCash) !== null && _a !== void 0 ? _a : t.tien_mat_trong_ket) !== null && _b !== void 0 ? _b : 0);
        const summary = panel('Ca đang mở · ' + shift.reportCode);
        const kpiGrid = node('div', 'grid grid-cols-1 min-[420px]:grid-cols-2 md:grid-cols-4 gap-gutter-md');
        [
            ['Vé đã bán', t.so_ve],
            ['Combo đã bán', t.so_combo],
            ['Tổng thu trong ca', money(Number(t.tong_thu || 0))],
            ['Tiền mặt hệ thống', money(expectedCash)],
        ].forEach(([k, v]) => {
            const c = node('div', 'rounded-md border border-light-outline-variant bg-light-surface-container-low p-gutter-md min-w-0');
            c.append(node('span', 'text-label-sm text-light-on-surface-variant block', String(k)), node('p', 'font-mono text-title-sm sm:text-title-md tabular-nums mt-1 break-words', String(v !== null && v !== void 0 ? v : 0)));
            kpiGrid.append(c);
        });
        summary.append(kpiGrid);
        const methods = node('div', 'flex flex-wrap gap-gutter-sm');
        (data.methods || []).forEach((m) => methods.append(node('span', 'px-3 py-1.5 rounded-full border border-light-outline-variant bg-light-surface-container-low font-label text-label-sm tabular-nums', formatPayMethod(m.method) + ': ' + money(Number(m.amount)) + ' (' + m.orders + ' đơn)')));
        summary.append(methods);
        const denominations = [500000, 200000, 100000, 50000, 20000, 10000, 5000, 2000, 1000, 500];
        const countsGrid = node('div', 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-gutter-sm');
        const diffBanner = node('div', 'rounded-lg border p-gutter-md grid grid-cols-1 sm:grid-cols-3 gap-gutter-sm items-center bg-light-surface-container-low border-light-outline-variant');
        const sysStat = node('div', '');
        sysStat.append(node('span', 'block text-label-sm text-light-on-surface-variant', 'Tiền mặt hệ thống'), node('strong', 'font-mono text-title-md tabular-nums', money(expectedCash)));
        const countedStat = node('div', '');
        const countedVal = node('strong', 'font-mono text-title-md tabular-nums text-light-primary', '0 ₫');
        countedStat.append(node('span', 'block text-label-sm text-light-on-surface-variant', 'Tiền mặt kiểm đếm'), countedVal);
        const diffStat = node('div', '');
        const diffVal = node('strong', 'font-mono text-title-md tabular-nums', '0 ₫');
        const diffBadge = node('span', 'inline-block mt-1 px-2.5 py-0.5 rounded-full text-label-sm font-label', '');
        diffStat.append(node('span', 'block text-label-sm text-light-on-surface-variant', 'Chênh lệch két'), diffVal, diffBadge);
        diffBanner.append(sysStat, countedStat, diffStat);
        const countFields = denominations.map(d => {
            const card = node('div', 'rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-3 flex flex-col gap-2');
            const top = node('div', 'flex items-center justify-between gap-2');
            const subtotal = node('span', 'font-mono text-label-sm text-light-primary tabular-nums', '0 ₫');
            top.append(node('span', 'font-mono text-label-lg font-semibold tabular-nums', d.toLocaleString('vi-VN') + 'đ'), subtotal);
            const ctrl = node('div', 'flex items-center gap-2');
            const dec = btn('−', 'w-11 h-11 rounded border border-light-outline-variant bg-light-surface-container-low text-title-md font-bold hover:border-light-primary');
            dec.setAttribute('aria-label', 'Giảm tờ ' + d.toLocaleString('vi-VN'));
            const input = node('input', 'flex-1 min-w-0 h-11 text-center font-mono text-body-md tabular-nums rounded border border-light-outline-variant bg-light-surface-container-lowest');
            input.type = 'number';
            input.min = '0';
            input.step = '1';
            input.value = '0';
            const inc = btn('+', 'w-11 h-11 rounded border border-light-outline-variant bg-light-surface-container-low text-title-md font-bold hover:border-light-primary');
            inc.setAttribute('aria-label', 'Tăng tờ ' + d.toLocaleString('vi-VN'));
            ctrl.append(dec, input, inc);
            card.append(top, ctrl);
            countsGrid.append(card);
            return { denomination: d, input, dec, inc, subtotal };
        });
        const actualOther = field('Chuyển khoản / phương thức khác thực tế (đ)', 'number', String(t.nonCash || 0));
        actualOther.input.min = '0';
        const note = field('Ghi chú chênh lệch (bắt buộc nếu lệch két)', 'text');
        note.input.maxLength = 350;
        note.input.placeholder = 'Nhập lý do chênh lệch nếu có...';
        const getCountsObject = () => {
            const obj = {};
            countFields.forEach(x => {
                obj[String(x.denomination)] = Math.max(0, Math.floor(Number(x.input.value) || 0));
            });
            return obj;
        };
        const totalCash = () => countFields.reduce((sum, x) => sum + x.denomination * Math.max(0, Math.floor(Number(x.input.value) || 0)), 0);
        const updateCount = () => {
            countFields.forEach(x => {
                const qty = Math.max(0, Math.floor(Number(x.input.value) || 0));
                x.subtotal.textContent = money(qty * x.denomination);
            });
            const evalRes = typeof opsCore.evaluateShiftReconciliation === 'function'
                ? opsCore.evaluateShiftReconciliation(expectedCash, getCountsObject())
                : (() => {
                    const actual = totalCash();
                    const diff = actual - expectedCash;
                    return {
                        countedCash: actual,
                        variance: diff,
                        status: diff === 0 ? 'MATCHED' : actual === 0 && expectedCash > 0 ? 'UNCOUNTED' : diff > 0 ? 'OVER' : 'SHORT',
                        badgeText: diff === 0 ? 'Khớp két hệ thống' : actual === 0 && expectedCash > 0 ? 'Chưa kiểm đếm két' : diff > 0 ? 'Dư két — cần ghi chú' : 'Thiếu két — cần ghi chú',
                        tone: diff === 0 ? 'success' : diff > 0 ? 'warning' : 'error',
                    };
                })();
            const actual = evalRes.countedCash;
            const diff = evalRes.variance;
            countedVal.textContent = money(actual);
            diffVal.textContent = (diff > 0 ? '+' : '') + money(diff);
            if (diff === 0) {
                diffVal.className = 'font-mono text-title-md tabular-nums text-success';
                diffBadge.className = 'inline-block mt-1 px-2.5 py-0.5 rounded-full text-label-sm font-label bg-emerald-100 text-emerald-800';
                diffBadge.textContent = evalRes.badgeText;
                syncHeaderStatus('Khớp két hệ thống', 'success');
            }
            else if (evalRes.status === 'UNCOUNTED') {
                diffVal.className = 'font-mono text-title-md tabular-nums text-warning';
                diffBadge.className = 'inline-block mt-1 px-2.5 py-0.5 rounded-full text-label-sm font-label bg-amber-100 text-amber-800';
                diffBadge.textContent = evalRes.badgeText;
                syncHeaderStatus('Chưa kiểm đếm két', 'warning');
            }
            else {
                diffVal.className = 'font-mono text-title-md tabular-nums text-light-error';
                diffBadge.className = 'inline-block mt-1 px-2.5 py-0.5 rounded-full text-label-sm font-label bg-red-100 text-red-800';
                diffBadge.textContent = evalRes.badgeText;
                syncHeaderStatus((diff > 0 ? 'Dư két +' : 'Thiếu két ') + money(diff), diff > 0 ? 'warning' : 'error');
            }
        };
        countFields.forEach(x => {
            x.input.addEventListener('input', updateCount);
            x.dec.addEventListener('click', () => {
                var _a, _b;
                x.input.value = String(Math.max(0, (Number(x.input.value) || 0) - 1));
                updateCount();
                (_b = (_a = ui()).pulse) === null || _b === void 0 ? void 0 : _b.call(_a, diffVal);
            });
            x.inc.addEventListener('click', () => {
                var _a, _b;
                x.input.value = String((Number(x.input.value) || 0) + 1);
                updateCount();
                (_b = (_a = ui()).pulse) === null || _b === void 0 ? void 0 : _b.call(_a, diffVal);
            });
        });
        const countHeader = node('div', 'flex flex-wrap items-center justify-between gap-2');
        countHeader.append(node('h4', 'font-headline text-title-sm', 'Bảng kê tiền mặt (bấm −/+ hoặc nhập số tờ)'));
        const quickCountActions = node('div', 'flex flex-wrap items-center gap-2');
        const autoFillBtn = btn('Điền khớp két nhanh', 'min-h-[44px] lg:min-h-[38px] px-3.5 py-2 rounded border border-light-primary bg-light-surface-variant text-light-primary hover:bg-light-primary hover:text-light-on-primary font-label text-label-sm transition-colors');
        autoFillBtn.addEventListener('click', () => {
            var _a, _b, _c, _d;
            const target = Math.max(0, Math.floor(expectedCash));
            const dec = typeof opsCore.decomposeVndDenominations === 'function'
                ? opsCore.decomposeVndDenominations(target)
                : { counts: {}, remainder: 0 };
            countFields.forEach(x => {
                x.input.value = String(dec.counts[String(x.denomination)] || 0);
            });
            updateCount();
            (_b = (_a = ui()).pulse) === null || _b === void 0 ? void 0 : _b.call(_a, diffVal);
            (_d = (_c = ui()).pulse) === null || _d === void 0 ? void 0 : _d.call(_c, diffBadge);
            toast(dec.remainder ? `Đã điền gần khớp (lẻ ${money(dec.remainder)}).` : 'Đã điền mệnh giá khớp tiền mặt hệ thống.', 'info');
        });
        const clearCountBtn = btn('Đặt về 0', 'min-h-[44px] lg:min-h-[38px] px-3.5 py-2 rounded border border-light-outline-variant bg-light-surface-container-low text-light-on-surface-variant hover:border-light-primary font-label text-label-sm transition-colors');
        clearCountBtn.addEventListener('click', () => {
            var _a, _b;
            countFields.forEach(x => { x.input.value = '0'; });
            updateCount();
            (_b = (_a = ui()).pulse) === null || _b === void 0 ? void 0 : _b.call(_a, diffVal);
        });
        quickCountActions.append(autoFillBtn, clearCountBtn);
        countHeader.append(quickCountActions);
        updateCount();
        const close = btn('Xác nhận chốt ca & bàn giao');
        close.addEventListener('click', async () => {
            var _a, _b;
            try {
                const actual = totalCash();
                const other = Number(actualOther.input.value);
                const expectedOther = Number(t.nonCash || 0);
                if ((actual !== expectedCash || other !== expectedOther) && !note.input.value.trim()) {
                    note.input.focus();
                    throw new Error('Bắt buộc ghi chú khi số tiền kiểm đếm lệch hệ thống.');
                }
                const cashCount = {};
                countFields.forEach(x => (cashCount[String(x.denomination)] = Math.max(0, Number(x.input.value) || 0)));
                const fullNote = [
                    note.input.value.trim(),
                    other !== expectedOther ? `Chuyển khoản/phương thức khác thực tế ${other}; hệ thống ${expectedOther}.` : '',
                ]
                    .filter(Boolean)
                    .join(' | ');
                await runFeedback(close, async () => {
                    await api('/staff/shift/close', { cashCount, note: fullNote || null });
                    await renderShift();
                }, { minDelay: 320, loadingText: 'Đang chốt ca...' });
                msg(notice, 'Đã chốt ca thành công.');
                toast('Đã chốt ca & lưu biên bản bàn giao.', 'success');
            }
            catch (e) {
                msg(notice, e.message);
                (_b = (_a = ui()).shake) === null || _b === void 0 ? void 0 : _b.call(_a, notice);
            }
        });
        const footerFields = node('div', 'grid grid-cols-1 md:grid-cols-2 gap-gutter-md');
        footerFields.append(actualOther.wrap, note.wrap);
        summary.append(countHeader, countsGrid, diffBanner, footerFields, close);
        content.append(summary);
        await appendShiftExtras();
    }
    async function appendShiftExtras() {
        const shiftLabels = { SANG: 'Ca Sáng', CHIEU: 'Ca Chiều', TOI: 'Ca Tối' };
        const posLabels = { QUAY_VE: 'Quầy vé', BAP_NUOC: 'Bắp nước', SOAT_VE: 'Soát vé', TRUONG_CA: 'Trưởng ca' };
        try {
            const schedRes = await api('/staff/schedules');
            const schedules = schedRes.schedules || [];
            const sp = panel('Lịch trực được phân công');
            if (!schedules.length) {
                sp.append(node('p', 'text-body-md text-light-on-surface-variant', 'Chưa có lịch trực sắp tới được phân công.'));
            }
            else {
                const list = node('div', 'grid grid-cols-1 md:grid-cols-2 gap-gutter-sm');
                schedules.forEach((sc) => {
                    const item = node('div', 'rounded-md border border-light-outline-variant bg-light-surface-container-low p-gutter-md flex flex-col gap-1');
                    const d = formatVnDate(String(sc.date || '').slice(0, 10));
                    item.append(node('strong', 'font-headline text-title-sm text-light-on-surface', `${d} · ${shiftLabels[sc.shift] || sc.shift}`), node('span', 'font-label text-label-sm text-light-primary', `${posLabels[sc.position] || sc.position} — ${sc.cinemaName || ''}`), node('span', 'text-body-sm text-light-on-surface-variant', `Người xếp lịch: ${sc.scheduledBy || 'Quản lý rạp'}${sc.note ? ' · ' + sc.note : ''}`));
                    list.append(item);
                });
                sp.append(list);
            }
            content.append(sp);
        }
        catch (_a) {
            /* Bỏ qua nếu không tải được lịch trực */
        }
        if (userRole === 'QUAN_LY_CA') {
            try {
                const allRes = await api('/staff/shift/all');
                const shifts = allRes.shifts || [];
                const mp = panel('Đối soát & ký xác nhận kết ca toàn rạp (Trưởng ca)');
                if (!shifts.length) {
                    mp.append(node('p', 'text-body-md text-light-on-surface-variant', 'Chưa có ca làm việc nào tại rạp.'));
                }
                else {
                    const list = node('div', 'flex flex-col gap-gutter-sm');
                    shifts.forEach((s) => {
                        const card = node('div', 'rounded-md border border-light-outline-variant bg-light-surface-container-low p-gutter-md flex flex-col gap-2');
                        const top = node('div', 'flex flex-wrap items-center justify-between gap-2');
                        top.append(node('strong', 'font-headline text-title-sm', `${s.reportCode} · ${s.staffName} (${s.counter})`), node('span', 'px-2.5 py-0.5 rounded-full text-label-sm font-label ' +
                            (s.confirmedAt ? 'bg-emerald-100 text-emerald-800' : s.status === 'DA_CHOT' ? 'bg-amber-100 text-amber-800' : 'bg-blue-100 text-blue-800'), s.confirmedAt ? 'Trưởng ca đã ký' : s.status === 'DA_CHOT' ? 'Chờ trưởng ca xác nhận' : 'Đang mở ca'));
                        const isOpen = s.status === 'DANG_MO';
                        const meta = node('p', 'font-mono text-label-sm text-light-on-surface-variant tabular-nums', isOpen
                            ? `Đầu ca: ${money(Number(s.openingCash || 0))} · Hệ thống (tạm tính): ${money(Number(s.systemCash || 0))}`
                            : `Đầu ca: ${money(Number(s.openingCash || 0))} · Hệ thống: ${money(Number(s.systemCash || 0))} · Kiểm đếm: ${money(Number(s.countedCash || 0))} · Chênh lệch: ${money(Number(s.variance || 0))}`);
                        card.append(top, meta);
                        if (s.cashierNote) {
                            card.append(node('p', 'text-body-sm text-light-on-surface bg-amber-50/80 border border-amber-200 rounded px-2.5 py-1.5', 'Giải trình thu ngân: ' + s.cashierNote));
                        }
                        if (s.supervisorNote) {
                            card.append(node('p', 'text-body-sm text-light-on-surface-variant', 'Ghi chú trưởng ca: ' + s.supervisorNote));
                        }
                        const isSelfShift = sessionUserId && String(s.staffId) === sessionUserId;
                        if (s.status === 'DA_CHOT' && !s.confirmedAt && isSelfShift) {
                            card.append(node('p', 'text-label-sm text-warning font-label', 'Ca của chính bạn — cần một Trưởng ca khác ký xác nhận đối chiếu.'));
                        }
                        else if (s.status === 'DA_CHOT' && !s.confirmedAt) {
                            const row = node('div', 'flex flex-wrap items-end gap-2 pt-1');
                            const supNote = field('Ghi chú xác nhận (tùy chọn)', 'text');
                            supNote.wrap.classList.add('flex-1', 'min-w-[200px]');
                            const confirmBtn = btn('Ký xác nhận kết ca');
                            confirmBtn.addEventListener('click', async () => {
                                var _a, _b;
                                try {
                                    await runFeedback(confirmBtn, async () => {
                                        await api('/staff/shift/confirm', { shiftId: s.id, note: supNote.input.value.trim() || null });
                                        await renderShift();
                                    }, { minDelay: 280, loadingText: 'Đang xác nhận...' });
                                    toast('Đã ký xác nhận kết ca ' + s.reportCode + '.', 'success');
                                }
                                catch (e) {
                                    msg(notice, e.message);
                                    (_b = (_a = ui()).shake) === null || _b === void 0 ? void 0 : _b.call(_a, notice);
                                }
                            });
                            row.append(supNote.wrap, confirmBtn);
                            card.append(row);
                        }
                        list.append(card);
                    });
                    mp.append(list);
                }
                content.append(mp);
            }
            catch (e) {
                msg(notice, e.message);
            }
        }
    }
    // UX-03: 2-Column POS Layout + 1-Tap Payment Chips + Quick Cash Buttons + Combo Steppers
    async function renderPos() {
        resetContent();
        if (!shift) {
            const p = panel('Chưa mở ca');
            p.append(node('p', 'text-body-md', 'Bạn cần mở ca trước khi bán vé.'), Object.assign(node('a', 'inline-flex items-center min-h-[44px] px-4 py-2 rounded bg-light-primary text-light-on-primary font-label text-label-lg self-start', 'Đi đến Ca trực'), { href: 'ca-truc.html' }));
            content.append(p);
            return;
        }
        screenings = await api('/staff/pos/screenings');
        const layout = node('div', 'grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-start');
        const leftCol = node('div', 'lg:col-span-7 xl:col-span-8 flex flex-col gap-gutter-lg');
        const rightCol = node('aside', 'lg:col-span-5 xl:col-span-4 lg:sticky lg:top-20 flex flex-col gap-gutter-md');
        const step1 = panel('1. Chọn suất chiếu & sơ đồ ghế');
        const show = node('select', 'w-full min-h-[44px] rounded border border-light-outline-variant bg-light-surface-container-low pl-3 pr-9 py-2 text-body-md text-ellipsis');
        show.append(new Option('— Chọn suất chiếu —', ''));
        screenings.forEach(s => { var _a; return show.append(new Option(`${s.movie} · ${date(s.starts)} · ${s.room} (${(_a = s.availableSeats) !== null && _a !== void 0 ? _a : '?'} trống)`, String(s.id))); });
        const legendRow = node('div', 'flex flex-wrap items-center justify-between gap-2 pt-1');
        const legendItems = node('div', 'flex flex-wrap items-center gap-3 text-label-sm font-label text-light-on-surface-variant');
        legendItems.innerHTML =
            '<span class="inline-flex items-center gap-1.5"><span class="w-3.5 h-3.5 rounded border border-light-outline-variant bg-light-surface-container-lowest"></span>Thường</span>' +
                '<span class="inline-flex items-center gap-1.5"><span class="w-3.5 h-3.5 rounded border border-purple-500 bg-purple-50"></span>VIP</span>' +
                '<span class="inline-flex items-center gap-1.5"><span class="w-3.5 h-3.5 rounded border border-blue-500 bg-blue-50"></span>Sweetbox</span>' +
                '<span class="inline-flex items-center gap-1.5"><span class="w-3.5 h-3.5 rounded bg-light-primary"></span>Đang chọn</span>' +
                '<span class="inline-flex items-center gap-1.5"><span class="w-3.5 h-3.5 rounded bg-light-surface-dim"></span>Đã bán / Giữ</span>';
        const selectedBadge = node('span', 'px-2.5 py-1 rounded-full bg-light-surface-variant text-light-primary font-label text-label-sm tabular-nums', 'Đã chọn: 0 ghế');
        legendRow.append(legendItems, selectedBadge);
        const screenBar = node('div', 'flex flex-col items-center gap-1 py-1');
        screenBar.innerHTML =
            '<div class="w-3/4 h-2 rounded-full bg-gradient-to-r from-light-primary via-light-secondary to-light-primary"></div>' +
                '<span class="font-label text-label-sm text-light-on-surface-variant uppercase tracking-wider">Màn hình chiếu</span>';
        const seatsScroll = node('div', 'overflow-x-auto pb-1');
        const seatsBox = node('div', 'flex flex-col gap-1.5 min-w-max mx-auto');
        seatsScroll.append(seatsBox);
        const typeBox = node('div', 'flex flex-wrap gap-2');
        const seatTypeList = node('div', 'flex flex-col gap-2');
        step1.append(show, legendRow, screenBar, seatsScroll, node('h4', 'font-headline text-title-sm pt-2', 'Chọn nhanh loại vé'), typeBox, seatTypeList);
        const step2 = panel('2. Thêm bắp nước / Combo');
        const productBox = node('div', 'grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm');
        step2.append(productBox);
        leftCol.append(step1, step2);
        const receiptCard = panel('3. Hóa đơn & Thu tiền');
        const selected = new Map();
        const quantities = new Map();
        let prices = [];
        let products = [];
        let ticketTypes = [];
        let pendingOrder = null;
        const promo = field('Mã khuyến mãi', 'text');
        promo.input.placeholder = 'VD: HSSV30';
        const orderInfo = node('p', 'text-label-sm text-light-on-surface-variant', 'Chưa tạo đơn giữ ghế.');
        const total = node('p', 'font-mono text-headline-md text-light-primary tabular-nums', 'Tổng tạm tính: 0 ₫');
        total.id = 'pos-grand-total';
        const paymentMethod = node('select', 'hidden');
        const payMethods = [
            ['TIEN_MAT', 'Tiền mặt', 'payments'],
            ['QR_NGAN_HANG', 'QR Ngân hàng', 'qr_code_2'],
            ['THE_POS', 'Thẻ POS', 'credit_card'],
            ['VI_XITRUM', 'Ví XiTrum', 'account_balance_wallet'],
        ];
        payMethods.forEach(([v, l]) => paymentMethod.append(new Option(l, v)));
        const methodGrid = node('div', 'grid grid-cols-2 gap-2');
        const methodBtns = [];
        const syncMethodBtns = () => {
            methodBtns.forEach(b => {
                const active = b.dataset.method === paymentMethod.value;
                b.setAttribute('aria-pressed', active ? 'true' : 'false');
                b.className = active
                    ? 'min-h-[44px] px-3 py-2 rounded border-2 border-light-primary bg-light-surface-variant text-light-primary font-label text-label-sm inline-flex items-center justify-center gap-1.5'
                    : 'min-h-[44px] px-3 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:border-light-primary font-label text-label-sm inline-flex items-center justify-center gap-1.5';
            });
        };
        payMethods.forEach(([v, l, ic]) => {
            const mb = node('button', '');
            mb.type = 'button';
            mb.dataset.method = v;
            mb.innerHTML = `<span class="material-symbols-outlined text-body-lg" aria-hidden="true">${ic}</span><span>${l}</span>`;
            mb.addEventListener('click', () => {
                paymentMethod.value = v;
                paymentMethod.dispatchEvent(new Event('change'));
                syncMethodBtns();
            });
            methodBtns.push(mb);
            methodGrid.append(mb);
        });
        syncMethodBtns();
        const cash = field('Tiền khách đưa (đ)', 'number', '0');
        cash.input.id = 'pos-cash-given';
        const quickCashRow = node('div', 'grid grid-cols-4 gap-1.5');
        const exactBtn = btn('Đủ tiền', 'min-h-[44px] rounded border border-light-primary bg-light-surface-variant text-light-primary font-label text-label-sm');
        exactBtn.addEventListener('click', () => {
            cash.input.value = String(Number(cash.input.dataset.total || 0));
            update();
        });
        quickCashRow.append(exactBtn);
        [100000, 200000, 500000].forEach(amt => {
            const qb = btn((amt / 1000) + 'k', 'min-h-[44px] rounded border border-light-outline-variant bg-light-surface-container-low text-light-on-surface hover:border-light-primary font-mono text-label-sm tabular-nums');
            qb.addEventListener('click', () => {
                cash.input.value = String(amt);
                update();
            });
            quickCashRow.append(qb);
        });
        const change = node('p', 'font-mono text-title-md text-success tabular-nums', 'Tiền thối: 0 ₫');
        change.id = 'pos-cash-change';
        const calcOrder = btn('Tạo đơn & tính tổng (áp mã KM)', 'w-full min-h-[44px] rounded border border-light-primary bg-light-surface-variant text-light-primary hover:bg-light-primary hover:text-light-on-primary font-label text-label-lg transition-colors');
        const pay = btn('Xác nhận thanh toán & In vé', 'w-full min-h-[44px] rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-lg transition-colors');
        const headerResetBtn = document.getElementById('pos-reset-btn');
        const receiptSummary = node('div', 'rounded-md border border-light-outline-variant bg-light-surface-container-low px-3 py-2.5 flex flex-col gap-1 text-body-sm text-light-on-surface-variant');
        receiptSummary.textContent = 'Chưa chọn ghế hoặc bắp nước.';
        const invalidateOrder = () => {
            if (pendingOrder) {
                pendingOrder = null;
                orderInfo.textContent = 'Thông tin đã đổi — cần tạo lại đơn để tính tổng chính xác.';
            }
        };
        const renderSeatTypes = () => {
            seatTypeList.replaceChildren();
            if (!selected.size) {
                seatTypeList.append(node('p', 'text-body-sm text-light-on-surface-variant', 'Chọn ghế trên sơ đồ để chỉnh loại vé cho từng ghế.'));
                return;
            }
            selected.forEach((code, id) => {
                var _a;
                const seat = (_a = window.__posSeats) === null || _a === void 0 ? void 0 : _a.find((x) => x.id === id);
                const row = node('div', 'flex items-center justify-between gap-2 rounded border border-light-outline-variant px-3 py-2 bg-light-surface-container-low');
                const price = prices.find((x) => x.seatId === id && x.type === code);
                row.append(node('span', 'font-mono text-body-sm tabular-nums', ((seat === null || seat === void 0 ? void 0 : seat.label) || '#' + id) + ' · ' + money(Number((price === null || price === void 0 ? void 0 : price.price) || (seat === null || seat === void 0 ? void 0 : seat.price) || 0))));
                const sel = node('select', 'min-h-[38px] rounded border border-light-outline-variant px-2 py-1 text-body-sm bg-light-surface-container-lowest');
                ticketTypes.forEach((t) => sel.append(new Option(t.name, t.code)));
                sel.value = code;
                sel.addEventListener('change', () => {
                    selected.set(id, sel.value);
                    invalidateOrder();
                    renderSeatTypes();
                    update();
                });
                row.append(sel);
                seatTypeList.append(row);
            });
        };
        const seatBaseClass = (seatType, isSelected, isDisabled) => {
            if (isDisabled) {
                return 'w-11 h-11 rounded border border-transparent bg-light-surface-dim text-light-on-surface-variant/70 font-mono text-label-sm tabular-nums cursor-not-allowed';
            }
            if (isSelected) {
                return 'w-11 h-11 rounded border-2 border-light-primary bg-light-primary text-light-on-primary font-mono text-label-sm font-semibold tabular-nums shadow-sm transition-colors';
            }
            if (seatType === 'VIP') {
                return 'w-11 h-11 rounded border border-purple-500 bg-purple-50 text-purple-900 hover:bg-purple-100 font-mono text-label-sm tabular-nums transition-colors';
            }
            if (seatType === 'SWEETBOX') {
                return 'w-11 h-11 rounded border border-blue-500 bg-blue-50 text-blue-900 hover:bg-blue-100 font-mono text-label-sm tabular-nums transition-colors';
            }
            return 'w-11 h-11 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:border-light-primary font-mono text-label-sm tabular-nums transition-colors';
        };
        const update = () => {
            let est = 0;
            const seatLabels = [];
            selected.forEach((type, id) => {
                var _a;
                const seat = (_a = window.__posSeats) === null || _a === void 0 ? void 0 : _a.find((x) => x.id === id);
                const price = prices.find((x) => x.seatId === id && x.type === type);
                est += Number((price === null || price === void 0 ? void 0 : price.price) || (seat === null || seat === void 0 ? void 0 : seat.price) || 0);
                if (seat === null || seat === void 0 ? void 0 : seat.label)
                    seatLabels.push(seat.label);
            });
            const comboLabels = [];
            quantities.forEach((q, id) => {
                const prod = products.find(x => x.id === id);
                est += q * Number((prod === null || prod === void 0 ? void 0 : prod.price) || 0);
                if (prod === null || prod === void 0 ? void 0 : prod.name)
                    comboLabels.push(`${q}× ${prod.name}`);
            });
            selectedBadge.textContent = `Đã chọn: ${selected.size} ghế`;
            if (!seatLabels.length && !comboLabels.length) {
                receiptSummary.textContent = 'Chưa chọn ghế hoặc bắp nước.';
            }
            else {
                const parts = [];
                if (seatLabels.length)
                    parts.push('Ghế: ' + seatLabels.join(', '));
                if (comboLabels.length)
                    parts.push('Combo: ' + comboLabels.join(', '));
                receiptSummary.textContent = parts.join(' · ');
            }
            const payable = pendingOrder ? Number(pendingOrder.tong_tien) : est;
            const discount = pendingOrder ? Number(pendingOrder.tien_giam || 0) : 0;
            total.textContent = pendingOrder
                ? 'Phải thu: ' + money(payable) + (discount > 0 ? ' (giảm ' + money(discount) + ')' : '')
                : 'Tạm tính: ' + money(est);
            cash.input.dataset.total = String(payable);
            const isCash = paymentMethod.value === 'TIEN_MAT';
            cash.wrap.hidden = !isCash;
            quickCashRow.hidden = !isCash;
            change.hidden = !isCash;
            if (isCash) {
                const given = Math.max(0, Number(cash.input.value || 0));
                const calc = typeof opsCore.computePosChange === 'function'
                    ? opsCore.computePosChange('TIEN_MAT', payable, given)
                    : { sufficient: given >= payable, change: Math.max(0, given - payable), shortfall: Math.max(0, payable - given) };
                if (payable > 0 && !calc.sufficient) {
                    change.className = 'font-mono text-title-sm text-warning tabular-nums';
                    change.textContent = 'Còn thiếu: ' + money(calc.shortfall);
                }
                else {
                    change.className = 'font-mono text-title-md text-success tabular-nums';
                    change.textContent = 'Tiền thối: ' + money(calc.change);
                }
            }
        };
        cash.input.addEventListener('input', update);
        paymentMethod.addEventListener('change', update);
        promo.input.addEventListener('input', () => {
            invalidateOrder();
            update();
        });
        const loadScreeningSeats = async () => {
            seatsBox.replaceChildren();
            typeBox.replaceChildren();
            seatTypeList.replaceChildren();
            selected.clear();
            invalidateOrder();
            const id = show.value;
            if (!id) {
                update();
                return;
            }
            try {
                const result = await api('/staff/pos/seats?screening=' + encodeURIComponent(id));
                window.__posSeats = result.seats;
                prices = result.prices;
                ticketTypes = result.types;
                const rowsMap = new Map();
                result.seats.forEach((s) => {
                    const rowKey = String(s.row || String(s.label || '').replace(/[0-9]+/g, '') || '?');
                    if (!rowsMap.has(rowKey))
                        rowsMap.set(rowKey, []);
                    rowsMap.get(rowKey).push(s);
                });
                rowsMap.forEach((rowSeats, rowKey) => {
                    const rowWrap = node('div', 'flex items-center gap-1.5');
                    rowWrap.append(node('span', 'w-5 text-center font-mono text-label-sm font-semibold text-light-on-surface-variant shrink-0', rowKey));
                    const rowBtns = node('div', 'flex items-center gap-1.5');
                    rowSeats.forEach((s, sIdx) => {
                        const isDisabled = !['TRONG'].includes(s.status);
                        const pairCls = s.type === 'SWEETBOX'
                            ? (sIdx % 2 === 0 ? ' rounded-r-none -mr-1.5 border-r-dashed' : ' rounded-l-none')
                            : '';
                        const b = btn(s.label, seatBaseClass(s.type, false, isDisabled) + pairCls);
                        b.disabled = isDisabled;
                        b.dataset.seatType = s.type || 'THUONG';
                        b.dataset.pairCls = pairCls;
                        b.title = `${s.label} (${s.type === 'VIP' ? 'VIP' : s.type === 'SWEETBOX' ? 'Sweetbox đôi' : 'Thường'}) · ${money(Number(s.price || 0))}`;
                        b.addEventListener('click', () => {
                            var _a, _b, _c, _d;
                            if (selected.has(s.id)) {
                                selected.delete(s.id);
                                b.className = seatBaseClass(s.type, false, false) + (b.dataset.pairCls || '');
                            }
                            else {
                                selected.set(s.id, 'ADULT');
                                b.className = seatBaseClass(s.type, true, false) + (b.dataset.pairCls || '');
                                (_b = (_a = ui()).pulse) === null || _b === void 0 ? void 0 : _b.call(_a, b);
                            }
                            invalidateOrder();
                            renderSeatTypes();
                            update();
                            (_d = (_c = ui()).pulse) === null || _d === void 0 ? void 0 : _d.call(_c, total);
                        });
                        rowBtns.append(b);
                    });
                    rowWrap.append(rowBtns);
                    seatsBox.append(rowWrap);
                });
                ticketTypes.forEach((t) => {
                    const b = btn('Tất cả: ' + t.name, 'min-h-[44px] px-3.5 py-2 rounded-full border border-light-outline-variant bg-light-surface-container-low text-light-on-surface hover:border-light-primary font-label text-label-sm');
                    b.addEventListener('click', () => {
                        selected.forEach((_, sid) => selected.set(sid, t.code));
                        typeBox.querySelectorAll('button').forEach(x => x.classList.remove('ring-2', 'ring-light-primary'));
                        b.classList.add('ring-2', 'ring-light-primary');
                        invalidateOrder();
                        renderSeatTypes();
                        update();
                    });
                    typeBox.append(b);
                });
                renderSeatTypes();
                update();
            }
            catch (e) {
                msg(notice, e.message);
            }
        };
        show.addEventListener('change', () => { void loadScreeningSeats(); });
        const loadProducts = async () => {
            products = await api('/staff/pos/products');
            productBox.replaceChildren();
            products.forEach(prod => {
                const row = node('div', 'flex items-center justify-between gap-2 border border-light-outline-variant rounded-md p-3 bg-light-surface-container-low');
                const info = node('div', 'min-w-0 flex-1');
                info.append(node('p', 'font-label text-label-lg text-light-on-surface leading-snug', prod.name), node('span', 'font-mono text-label-sm text-light-primary tabular-nums', money(prod.price)));
                const ctrl = node('div', 'flex items-center gap-1.5 shrink-0');
                const dec = btn('−', 'w-11 h-11 rounded border border-light-outline-variant bg-light-surface-container-lowest font-bold');
                const val = node('span', 'w-7 text-center font-mono text-body-md tabular-nums', '0');
                const inc = btn('+', 'w-11 h-11 rounded border border-light-primary bg-light-surface-variant text-light-primary font-bold');
                const setQty = (next) => {
                    var _a, _b, _c, _d;
                    const clamped = Math.max(0, Math.min(30, next));
                    val.textContent = String(clamped);
                    (_b = (_a = ui()).pulse) === null || _b === void 0 ? void 0 : _b.call(_a, val);
                    if (clamped)
                        quantities.set(prod.id, clamped);
                    else
                        quantities.delete(prod.id);
                    invalidateOrder();
                    update();
                    (_d = (_c = ui()).pulse) === null || _d === void 0 ? void 0 : _d.call(_c, total);
                };
                dec.addEventListener('click', () => setQty((quantities.get(prod.id) || 0) - 1));
                inc.addEventListener('click', () => setQty((quantities.get(prod.id) || 0) + 1));
                ctrl.append(dec, val, inc);
                row.append(info, ctrl);
                productBox.append(row);
            });
        };
        await loadProducts();
        if (screenings.length > 0) {
            show.value = String(screenings[0].id);
            await loadScreeningSeats();
        }
        else {
            renderSeatTypes();
            update();
        }
        const performReset = () => {
            selected.clear();
            quantities.clear();
            pendingOrder = null;
            orderInfo.textContent = 'Chưa tạo đơn giữ ghế.';
            promo.input.value = '';
            cash.input.value = '0';
            paymentMethod.value = 'TIEN_MAT';
            syncMethodBtns();
            seatsBox.querySelectorAll('button').forEach(b => {
                const el = b;
                if (!el.disabled)
                    el.className = seatBaseClass(el.dataset.seatType || 'THUONG', false, false) + (el.dataset.pairCls || '');
            });
            productBox.querySelectorAll('span.w-7').forEach(s => (s.textContent = '0'));
            renderSeatTypes();
            update();
            toast('Đã làm mới đơn hàng tại quầy.', 'info');
        };
        if (headerResetBtn) {
            headerResetBtn.onclick = performReset;
        }
        const ensureOrder = async () => {
            if (!show.value || !selected.size)
                throw new Error('Chọn suất chiếu và ít nhất một ghế.');
            const order = await api('/staff/pos/orders', {
                screening: Number(show.value),
                seats: [...selected.keys()],
                ticketTypes: [...selected.values()],
                products: [...quantities].map(([id, quantity]) => ({ id, quantity })),
                promotion: promo.input.value.trim() || null,
            });
            pendingOrder = order.order;
            orderInfo.textContent = 'Đơn giữ ghế: ' + (pendingOrder.so_don || pendingOrder.ma_don) + ' · Phải thu: ' + money(Number(pendingOrder.tong_tien));
            update();
            return pendingOrder;
        };
        calcOrder.addEventListener('click', async () => {
            var _a, _b, _c, _d;
            try {
                await runFeedback(calcOrder, () => ensureOrder(), { minDelay: 280, loadingText: 'Đang tính tổng...' });
                (_b = (_a = ui()).pulse) === null || _b === void 0 ? void 0 : _b.call(_a, total);
                notice.textContent = 'Đã tính tổng & giữ ghế. Kiểm tra số tiền trước khi xác nhận thanh toán.';
                toast('Đã áp mã & tính tổng đơn.', 'info');
            }
            catch (e) {
                msg(notice, e.message);
                (_d = (_c = ui()).shake) === null || _d === void 0 ? void 0 : _d.call(_c, notice);
            }
        });
        pay.addEventListener('click', async () => {
            var _a, _b, _c, _d, _e;
            try {
                if (promo.input.value.trim() && !pendingOrder) {
                    throw new Error('Có mã khuyến mãi — hãy bấm "Tạo đơn & tính tổng" để xem số tiền sau giảm trước khi thu tiền.');
                }
                const result = await runFeedback(pay, async () => {
                    const ord = pendingOrder || (await ensureOrder());
                    return await api('/staff/pos/pay', {
                        order: ord.ma_don,
                        method: paymentMethod.value,
                        cashGiven: Number(cash.input.value),
                    });
                }, { minDelay: 380, loadingText: 'Đang xuất vé...' });
                const receipt = panel('Thanh toán thành công');
                receipt.append(node('p', 'text-body-md font-mono', 'Mã đơn: ' + (((_a = result.payment) === null || _a === void 0 ? void 0 : _a.so_don) || result.orderId)), node('p', 'text-body-md font-mono', 'Thực thu: ' + money(Number(result.amount || 0))), node('p', 'text-body-md font-mono', 'Tiền thối: ' + money(result.change)), node('p', 'text-body-md font-mono text-light-primary', 'Mã vé: ' + result.tickets.map((t) => t.ticketCode).join(', ')));
                rightCol.append(receipt);
                (_c = (_b = ui()).enter) === null || _c === void 0 ? void 0 : _c.call(_b, receipt);
                pendingOrder = null;
                orderInfo.textContent = 'Đơn đã hoàn tất thanh toán.';
                notice.textContent = 'Đã phát hành vé thành công.';
                toast('Phát hành vé thành công!', 'success');
            }
            catch (e) {
                msg(notice, e.message);
                (_e = (_d = ui()).shake) === null || _e === void 0 ? void 0 : _e.call(_d, notice);
            }
        });
        receiptCard.append(receiptSummary, promo.wrap, calcOrder, orderInfo, total, node('span', 'text-label-sm font-label text-light-on-surface-variant', 'Phương thức thanh toán'), paymentMethod, methodGrid, cash.wrap, quickCashRow, change, pay);
        rightCol.append(receiptCard);
        layout.append(leftCol, rightCol);
        content.append(layout);
    }
    // UX-06: Full F&B Express Workspace backed 100% by PostgreSQL (san_pham_ban_kem.ton_kho & chi_tiet_combo.ready_at)
    async function renderCombos() {
        resetContent();
        const productImageFor = (name, id) => {
            const lower = String(name || '').toLowerCase();
            if (lower.includes('couple'))
                return '../assets/images/combo-couple.png';
            if (lower.includes('solo'))
                return '../assets/images/combo-solo.png';
            if (lower.includes('caramel') || lower.includes('bắp'))
                return '../assets/images/snack-bap-caramel.png';
            if (lower.includes('trà') || lower.includes('nước'))
                return '../assets/images/drink-tra-dao-cam-sa.png';
            return id % 2 === 0 ? '../assets/images/combo-solo.png' : '../assets/images/combo-couple.png';
        };
        let stockItems = [];
        // 1. Top 4 KPI Cards (matching bap-nuoc.html Stitch layout)
        const kpiGrid = node('section', 'grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-gutter-md');
        const makeKpi = (title, iconName, subText, accentCls) => {
            const card = node('article', 'rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-gutter-lg shadow-sm flex flex-col gap-gutter-sm');
            const top = node('div', 'flex items-center justify-between');
            top.append(node('span', 'font-label text-label-sm text-light-on-surface-variant', title));
            const ic = node('span', 'w-8 h-8 rounded bg-light-surface-variant flex items-center justify-center ' + accentCls);
            ic.innerHTML = `<span class="material-symbols-outlined text-title-md" aria-hidden="true">${iconName}</span>`;
            top.append(ic);
            const val = node('span', 'font-mono text-headline-md tabular-nums ' + (accentCls.includes('warning') ? 'text-warning' : 'text-light-on-surface'), '00');
            const sub = node('span', 'font-label text-label-sm truncate ' + accentCls, subText);
            card.append(top, val, sub);
            kpiGrid.append(card);
            return { val, sub };
        };
        const kpiPrep = makeKpi('Đơn đang chuẩn bị', 'skillet', 'Đơn mới chờ ra món', 'text-warning');
        const kpiReady = makeKpi('Chờ khách nhận', 'takeout_dining', 'Đã báo xong món (DB)', 'text-light-primary');
        const kpiDone = makeKpi('Đã giao trong ca', 'task_alt', 'Đồng bộ trực tiếp DB', 'text-success');
        const kpiStock = makeKpi('Cảnh báo tồn kho', 'inventory_2', 'Đồng bộ bảng sản phẩm', 'text-warning');
        // 2. 12-Col Split: Left 7 Cols Express Queue + Right 5 Cols Counter Stock
        const split = node('section', 'grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl items-start');
        // Left 7 Cols: Express Order Queue
        const queueCard = node('div', 'lg:col-span-7 rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-gutter-lg shadow-sm flex flex-col gap-gutter-md');
        const queueHead = node('div', 'flex flex-wrap items-center justify-between gap-gutter-sm');
        queueHead.append(node('h3', 'font-headline text-title-md text-light-on-surface', 'Hàng đợi đơn bắp nước Express'));
        let currentScope = 'active';
        const scopeWrap = node('div', 'inline-flex rounded-full border border-light-outline-variant bg-light-surface-container-low p-0.5');
        const scopeActiveBtn = btn('Hôm nay & sắp chiếu', '');
        const scopeAllBtn = btn('Toàn bộ lịch sử', '');
        const syncScopeBtns = () => {
            scopeActiveBtn.className = currentScope === 'active'
                ? 'min-h-[44px] lg:min-h-[36px] px-3 py-1.5 rounded-full bg-light-primary text-light-on-primary font-label text-label-sm whitespace-nowrap transition-colors'
                : 'min-h-[44px] lg:min-h-[36px] px-3 py-1.5 rounded-full text-light-on-surface-variant hover:text-light-primary font-label text-label-sm whitespace-nowrap transition-colors';
            scopeAllBtn.className = currentScope === 'all'
                ? 'min-h-[44px] lg:min-h-[36px] px-3 py-1.5 rounded-full bg-light-primary text-light-on-primary font-label text-label-sm whitespace-nowrap transition-colors'
                : 'min-h-[44px] lg:min-h-[36px] px-3 py-1.5 rounded-full text-light-on-surface-variant hover:text-light-primary font-label text-label-sm whitespace-nowrap transition-colors';
        };
        scopeWrap.append(scopeActiveBtn, scopeAllBtn);
        queueHead.append(scopeWrap);
        syncScopeBtns();
        const searchWrap = node('div', 'flex items-end gap-2 w-full');
        const search = field('Tìm mã đặt chỗ / số vé', 'search');
        search.wrap.classList.add('flex-1');
        search.input.placeholder = 'VD: XT-2512-... rồi nhấn Enter';
        const searchBtn = btn('Tìm');
        searchWrap.append(search.wrap, searchBtn);
        let currentFilter = 'prep';
        const tabsWrap = node('div', 'flex gap-2 overflow-x-auto pb-1');
        tabsWrap.setAttribute('role', 'tablist');
        const tabDefs = [
            ['prep', 'Đang chuẩn bị'],
            ['ready', 'Chờ nhận'],
            ['done', 'Đã giao'],
            ['all', 'Tất cả'],
        ];
        const tabBtns = [];
        const syncTabs = () => {
            tabBtns.forEach(tb => {
                const active = tb.dataset.status === currentFilter;
                tb.setAttribute('aria-selected', active ? 'true' : 'false');
                tb.className = active
                    ? 'min-h-[44px] px-3.5 py-2 rounded-full bg-light-primary text-light-on-primary font-label text-label-sm whitespace-nowrap shrink-0'
                    : 'min-h-[44px] px-3.5 py-2 rounded-full border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface-variant hover:border-light-primary font-label text-label-sm whitespace-nowrap shrink-0';
            });
        };
        const summaryBar = node('div', 'flex items-center justify-between gap-2 text-label-sm text-light-on-surface-variant');
        const list = node('div', 'flex flex-col gap-gutter-sm');
        const pagerWrap = node('div', 'flex justify-center pt-1');
        let allRows = [];
        let visibleLimit = 10;
        const getOrderStage = (row) => {
            const allClaimed = row.claimed === true || (Array.isArray(row.items) && row.items.length > 0 && row.items.every((it) => Boolean(it.claimedAt)));
            if (allClaimed)
                return 'done';
            const anyReady = row.ready === true || (Array.isArray(row.items) && row.items.some((it) => Boolean(it.readyAt) && !it.claimedAt));
            return anyReady ? 'ready' : 'prep';
        };
        const updateKpis = () => {
            let prepCount = 0;
            let readyCount = 0;
            let doneCount = 0;
            allRows.forEach(r => {
                const st = getOrderStage(r);
                if (st === 'prep')
                    prepCount++;
                else if (st === 'ready')
                    readyCount++;
                else
                    doneCount++;
            });
            const pad2 = (n) => (n < 10 ? '0' + n : String(n));
            kpiPrep.val.textContent = pad2(prepCount);
            kpiReady.val.textContent = pad2(readyCount);
            kpiDone.val.textContent = pad2(doneCount);
            const countsMap = {
                prep: prepCount,
                ready: readyCount,
                done: doneCount,
                all: allRows.length,
            };
            tabDefs.forEach(([v, l], idx) => {
                if (tabBtns[idx])
                    tabBtns[idx].textContent = `${l} (${countsMap[v]})`;
            });
            const lowItems = stockItems.filter(s => s.qty <= 10);
            kpiStock.val.textContent = pad2(lowItems.length) + ' món';
            kpiStock.sub.textContent = lowItems.length
                ? `${lowItems.length} món sắp hết (còn ${lowItems[0].qty})`
                : 'Tất cả sản phẩm đủ phục vụ';
        };
        const renderList = () => {
            list.replaceChildren();
            pagerWrap.replaceChildren();
            updateKpis();
            const filtered = allRows.filter(r => currentFilter === 'all' || getOrderStage(r) === currentFilter);
            if (!filtered.length) {
                summaryBar.textContent = '0 đơn hàng trong mục này';
                list.append(node('p', 'text-body-md text-light-on-surface-variant py-6 text-center', 'Không có đơn phù hợp.'));
                return;
            }
            const slice = filtered.slice(0, visibleLimit);
            summaryBar.textContent = `Đang hiển thị ${slice.length} / ${filtered.length} đơn`;
            slice.forEach(row => {
                const stage = getOrderStage(row);
                const cardCls = stage === 'ready'
                    ? 'rounded-md border border-light-primary/50 bg-light-surface-container-lowest p-gutter-md flex flex-col gap-2 shadow-sm'
                    : 'rounded-md border border-light-outline-variant bg-light-surface-container-low p-gutter-md flex flex-col gap-2';
                const card = node('article', cardCls);
                const topRow = node('div', 'flex flex-wrap items-center justify-between gap-2');
                const leftMeta = node('div', 'flex flex-wrap items-center gap-2');
                leftMeta.append(node('span', 'font-mono text-title-md text-light-primary tabular-nums', row.bookingCode || row.orderCode));
                const stageBadge = stage === 'done'
                    ? node('span', 'px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-label text-label-sm', 'Đã giao')
                    : stage === 'ready'
                        ? node('span', 'px-2.5 py-0.5 rounded-full bg-light-surface-variant text-light-primary font-label text-label-sm', 'Chờ khách nhận')
                        : node('span', 'px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 font-label text-label-sm', 'Đang chuẩn bị');
                leftMeta.append(stageBadge);
                topRow.append(leftMeta);
                if (stage === 'prep') {
                    const readyBtn = btn('Xong món', 'min-h-[44px] px-3.5 py-2 rounded border border-light-primary bg-light-surface-container-lowest text-light-primary hover:bg-light-surface-variant font-label text-label-sm whitespace-nowrap');
                    readyBtn.addEventListener('click', async () => {
                        var _a, _b;
                        try {
                            await runFeedback(readyBtn, async () => {
                                await api('/staff/combos/ready', { orderId: row.orderId });
                                await load();
                            }, { minDelay: 260, loadingText: 'Đang cập nhật...' });
                            toast('Đã báo xong món đơn ' + (row.bookingCode || row.orderCode) + ' (đã lưu DB).', 'info');
                        }
                        catch (e) {
                            msg(notice, e.message);
                            (_b = (_a = ui()).shake) === null || _b === void 0 ? void 0 : _b.call(_a, notice);
                        }
                    });
                    topRow.append(readyBtn);
                }
                card.append(topRow, node('p', 'text-body-sm text-light-on-surface', row.movie + ' · ' + date(row.starts) + ' · ' + row.room), node('p', 'text-label-sm text-light-on-surface-variant', (row.customer ? 'Khách: ' + row.customer + ' · ' : '') + 'Ghế: ' + (row.seats || '—')));
                (row.items || []).forEach((it) => {
                    const line = node('div', 'flex items-center justify-between gap-2 pt-2 border-t border-light-outline-variant/60');
                    line.append(node('span', 'text-body-sm font-medium text-light-on-surface', it.quantity + ' × ' + it.name));
                    if (it.claimedAt) {
                        line.append(node('span', 'font-mono text-label-sm text-success', 'Hoàn tất'));
                    }
                    else {
                        const claim = btn('Xác nhận đã giao', 'min-h-[44px] px-3.5 py-2 rounded bg-light-primary text-light-on-primary text-label-sm font-label hover:bg-light-primary-container disabled:opacity-50 whitespace-nowrap');
                        claim.addEventListener('click', async () => {
                            var _a, _b;
                            try {
                                await runFeedback(claim, async () => {
                                    await api('/staff/combos/claim', { orderId: row.orderId, productId: it.productId });
                                    await load();
                                }, { minDelay: 260, loadingText: 'Đang giao...' });
                                toast('Đã xác nhận giao ' + it.name + '.', 'success');
                            }
                            catch (e) {
                                msg(notice, e.message);
                                (_b = (_a = ui()).shake) === null || _b === void 0 ? void 0 : _b.call(_a, notice);
                            }
                        });
                        line.append(claim);
                    }
                    card.append(line);
                });
                list.append(card);
            });
            if (filtered.length > visibleLimit) {
                const moreBtn = btn(`Xem thêm (${filtered.length - visibleLimit} đơn còn lại)`, 'min-h-[44px] px-5 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-primary font-label text-label-sm hover:border-light-primary');
                moreBtn.addEventListener('click', () => {
                    visibleLimit += 10;
                    renderList();
                });
                pagerWrap.append(moreBtn);
            }
        };
        // Right 5 Cols: Live PostgreSQL Counter Stock (san_pham_ban_kem.ton_kho)
        const stockCard = node('div', 'lg:col-span-5 rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-gutter-lg shadow-sm flex flex-col gap-gutter-md');
        const stockHead = node('div', 'flex items-center justify-between gap-gutter-sm');
        stockHead.append(node('h3', 'font-headline text-title-md text-light-on-surface', 'Tồn kho nhanh tại quầy'), node('span', 'font-label text-label-sm text-light-on-surface-variant', 'Đồng bộ PostgreSQL'));
        const stockList = node('div', 'flex flex-col gap-gutter-sm');
        const renderStock = () => {
            stockList.replaceChildren();
            if (!stockItems.length) {
                stockList.append(node('p', 'text-body-sm text-light-on-surface-variant py-4 text-center', 'Chưa có sản phẩm bắp nước đang bán.'));
                return;
            }
            stockItems.forEach(item => {
                const row = node('div', 'rounded-md border border-light-outline-variant bg-light-surface-container-low p-3 flex flex-col gap-2.5');
                const top = node('div', 'flex items-center gap-3 min-w-0');
                const img = document.createElement('img');
                img.src = item.image;
                img.alt = item.name;
                img.className = 'w-11 h-11 rounded object-cover shrink-0';
                const info = node('div', 'flex flex-col min-w-0 flex-1');
                const isEmpty = item.qty <= 0;
                const isLow = item.qty > 0 && item.qty <= 10;
                info.append(node('span', 'font-label text-label-lg text-light-on-surface leading-snug', item.name), node('span', 'font-mono text-label-sm tabular-nums ' + (isEmpty ? 'text-light-error' : isLow ? 'text-warning' : 'text-light-on-surface-variant'), (isEmpty ? 'Hết hàng (0 phần)' : 'Còn ' + (item.qty < 10 ? '0' + item.qty : item.qty) + ' phần') + ' · ' + money(item.price)));
                top.append(img, info);
                const bottom = node('div', 'flex items-center justify-between gap-2 pt-2 border-t border-light-outline-variant/60');
                const badge = node('span', 'px-2.5 py-0.5 rounded-full border text-label-sm font-label whitespace-nowrap ' +
                    (isEmpty ? 'bg-red-50 border-red-200 text-light-error' : isLow ? 'bg-amber-50 border-amber-200 text-warning' : 'bg-light-surface-container-lowest border-light-outline-variant text-success'), isEmpty ? 'Hết hàng' : isLow ? 'Sắp hết' : 'Còn hàng');
                const ctrl = node('div', 'inline-flex items-center gap-1.5 shrink-0');
                const minus = btn('−', 'w-11 h-11 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:border-light-primary font-mono text-body-md');
                minus.setAttribute('aria-label', 'Giảm tồn kho ' + item.name);
                const plus = btn('+', 'w-11 h-11 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:border-light-primary font-mono text-body-md');
                plus.setAttribute('aria-label', 'Tăng tồn kho ' + item.name);
                const adjust = async (delta, triggerBtn) => {
                    var _a, _b, _c, _d;
                    minus.disabled = plus.disabled = true;
                    try {
                        const res = await runFeedback(triggerBtn, () => api('/staff/pos/products/stock', { productId: item.id, delta }), { minDelay: 200 });
                        item.qty = Number((_b = (_a = res.product) === null || _a === void 0 ? void 0 : _a.stock) !== null && _b !== void 0 ? _b : Math.max(0, item.qty + delta));
                        renderStock();
                        updateKpis();
                    }
                    catch (e) {
                        msg(notice, e.message);
                        (_d = (_c = ui()).shake) === null || _d === void 0 ? void 0 : _d.call(_c, notice);
                        minus.disabled = plus.disabled = false;
                    }
                };
                minus.addEventListener('click', () => { void adjust(-1, minus); });
                plus.addEventListener('click', () => { void adjust(1, plus); });
                ctrl.append(minus, plus);
                bottom.append(badge, ctrl);
                row.append(top, bottom);
                stockList.append(row);
            });
        };
        const loadStock = async () => {
            try {
                const prods = await api('/staff/pos/products');
                stockItems = (prods || []).map(p => {
                    var _a;
                    return ({
                        id: Number(p.id),
                        name: String(p.name),
                        price: Number(p.price || 0),
                        combo: Boolean(p.combo),
                        qty: Number((_a = p.stock) !== null && _a !== void 0 ? _a : 0),
                        image: productImageFor(p.name, Number(p.id)),
                    });
                });
                renderStock();
                updateKpis();
            }
            catch (e) {
                msg(notice, e.message);
            }
        };
        const load = async () => {
            visibleLimit = 10;
            try {
                allRows = await api('/staff/combos?status=all&scope=' + encodeURIComponent(currentScope) + '&q=' + encodeURIComponent(search.input.value.trim()));
                renderList();
            }
            catch (e) {
                msg(notice, e.message);
            }
        };
        scopeActiveBtn.addEventListener('click', () => {
            if (currentScope === 'active')
                return;
            currentScope = 'active';
            syncScopeBtns();
            void load();
        });
        scopeAllBtn.addEventListener('click', () => {
            if (currentScope === 'all')
                return;
            currentScope = 'all';
            syncScopeBtns();
            void load();
        });
        tabDefs.forEach(([v, l]) => {
            const tb = node('button', '', l);
            tb.type = 'button';
            tb.dataset.status = v;
            tb.setAttribute('role', 'tab');
            tb.addEventListener('click', () => {
                var _a, _b;
                currentFilter = v;
                visibleLimit = 10;
                syncTabs();
                renderList();
                (_b = (_a = ui()).enter) === null || _b === void 0 ? void 0 : _b.call(_a, list);
            });
            tabBtns.push(tb);
            tabsWrap.append(tb);
        });
        syncTabs();
        searchBtn.addEventListener('click', () => void load());
        search.input.addEventListener('keydown', e => {
            if (e.key === 'Enter') {
                e.preventDefault();
                void load();
            }
            else if (e.key === 'Escape') {
                search.input.value = '';
                void load();
            }
        });
        queueCard.append(queueHead, tabsWrap, searchWrap, summaryBar, list, pagerWrap);
        stockCard.append(stockHead, stockList);
        split.append(queueCard, stockCard);
        content.append(kpiGrid, split);
        await Promise.all([load(), loadStock()]);
    }
    void start();
})();
