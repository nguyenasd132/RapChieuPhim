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
        details.hidden = false;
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
        scan.disabled = true;
        report('Đang tra vé…');
        try {
            const { ticket } = await api('/staff/lookup', { code });
            if (current === generation)
                showTicket(ticket);
        }
        catch (error) {
            if (current === generation)
                requestFailed(error);
        }
        finally {
            if (current === generation)
                scan.disabled = false;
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
        var _a, _b;
        if (!candidate || confirming)
            return;
        const code = input.value.trim();
        scanner.stopCamera();
        confirming = true;
        input.disabled = scan.disabled = confirm.disabled = camera.disabled = file.disabled = true;
        report('Đang ghi nhận lượt soát…');
        try {
            const { ticket, outcome } = await api('/staff/check-in', { code });
            if (ticket)
                showTicket(ticket);
            else
                invalidate();
            if (!outcome.hop_le || !ticket) {
                report(outcome.thong_bao || (ticket ? issueText(ticket, outcome.ma_loi || ticket.issue) : 'Không thể soát vé này.'), 'error');
                return;
            }
            report('Đã xác nhận vào rạp · Vé đã sử dụng', 'success');
            (_b = (_a = window.XiTrumUI) === null || _a === void 0 ? void 0 : _a.toast) === null || _b === void 0 ? void 0 : _b.call(_a, 'Đã xác nhận vé ' + ticket.code + ' vào rạp.', 'success');
            const item = document.createElement('li');
            item.textContent = ticket.code + ' · ' + ticket.film + ' · Ghế ' + ticket.seat + ' · ' + (ticket.checkedAt ? date.format(new Date(ticket.checkedAt)) : 'Đã soát');
            el('staff-history').prepend(item);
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
        try {
            const session = await api('/session');
            if (!['NHAN_VIEN_BAN_VE', 'QUAN_LY_CA'].includes(session.role)) {
                signedOut('Dùng tài khoản nhân viên bán vé để soát vé.');
                return;
            }
            notice.textContent = '';
            login.hidden = true;
            account.hidden = workspace.hidden = false;
            el('staff-name').textContent = session.name;
            report('Nhập mã hoặc quét QR để tra vé.');
            input.focus();
        }
        catch (error) {
            signedOut(error instanceof RequestError && error.status === 401 ? '' : error.message);
        }
    }
    login.addEventListener('submit', async (event) => {
        event.preventDefault();
        const submit = login.querySelector('button');
        const data = new FormData(login);
        submit.disabled = true;
        try {
            await api('/login', { email: data.get('email'), password: data.get('password') });
            login.reset();
            await start();
        }
        catch (error) {
            notice.textContent = error.message;
        }
        finally {
            submit.disabled = false;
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
    const toast = (message, variant = 'info') => {
        var _a, _b;
        (_b = (_a = window.XiTrumUI) === null || _a === void 0 ? void 0 : _a.toast) === null || _b === void 0 ? void 0 : _b.call(_a, message, variant);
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
    const heading = node('div', 'flex flex-wrap items-center justify-between gap-gutter-md rounded-lg border border-light-outline-variant bg-light-surface-container-lowest px-gutter-lg py-gutter-md shadow-sm');
    const headingText = node('div', 'flex flex-col gap-0.5');
    headingText.append(node('h2', 'font-headline text-title-md text-light-on-surface', 'Không gian nghiệp vụ nhân viên'));
    const identity = node('span', 'font-label text-label-sm text-light-on-surface-variant');
    headingText.append(identity);
    const logout = node('button', 'min-h-[44px] px-4 py-2 rounded border border-light-outline-variant bg-light-surface-container-low text-light-primary hover:border-light-primary font-label text-label-sm', 'Đăng xuất');
    logout.type = 'button';
    heading.append(headingText, logout);
    work.append(heading);
    const content = node('div', 'flex flex-col gap-gutter-lg');
    work.append(content);
    shell.append(notice, login, work);
    const original = Array.from(main.children);
    original.forEach(e => (e.hidden = true));
    main.prepend(shell);
    let staff = null;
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
            const session = await api('/session');
            if (!['NHAN_VIEN_BAN_VE', 'QUAN_LY_CA'].includes(session.role)) {
                throw new Error('Vui lòng đăng nhập bằng tài khoản nhân viên bán vé hoặc quản lý ca.');
            }
            staff = session;
            const current = await api('/staff/shift/current');
            staff = current.staff;
            shift = current.shift;
            identity.textContent = ((staff === null || staff === void 0 ? void 0 : staff.name) || session.name) + ' · ' + ((staff === null || staff === void 0 ? void 0 : staff.cinemaName) || 'Rạp được phân công');
            const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            let textNode;
            while ((textNode = walker.nextNode())) {
                const value = textNode.nodeValue || '';
                if (value.includes('Lê Thu Hà') || value.includes('Phạm Gia Huy')) {
                    textNode.nodeValue = value.replace(/Lê Thu Hà|Phạm Gia Huy/g, (staff === null || staff === void 0 ? void 0 : staff.name) || session.name);
                }
                else if (value.includes('XiTrum Quận 1')) {
                    textNode.nodeValue = value.replace(/XiTrum Quận 1[^\n]*/g, ((staff === null || staff === void 0 ? void 0 : staff.cinemaName) || 'Rạp được phân công') + (shift ? ' · ' + shift.counter : ''));
                }
                else if (value.trim() === 'GH') {
                    textNode.nodeValue = ((staff === null || staff === void 0 ? void 0 : staff.name) || session.name)
                        .split(/\s+/)
                        .slice(-2)
                        .map((x) => x[0])
                        .join('')
                        .toUpperCase();
                }
            }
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
            login.hidden = false;
            notice.classList.add('max-w-md');
            notice.textContent = e.message === 'Failed to fetch' ? 'Không kết nối được máy chủ.' : e.message;
        }
    }
    login.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        loginBtn.disabled = true;
        try {
            await api('/login', { email: email.value, password: password.value });
            login.reset();
            await start();
        }
        catch (e) {
            notice.textContent = e.message;
        }
        finally {
            loginBtn.disabled = false;
        }
    });
    logout.addEventListener('click', async () => {
        try {
            await api('/logout', {});
            location.reload();
        }
        catch (e) {
            notice.textContent = e.message;
        }
    });
    function resetContent() {
        content.replaceChildren();
    }
    // UX-05: Shift Reconcile with +/- 44px steppers & Live System vs Counted Diff
    async function renderShift() {
        resetContent();
        const current = await api('/staff/shift/current');
        shift = current.shift;
        staff = current.staff;
        if (!shift) {
            const p = panel('Mở ca làm việc');
            const cinema = node('p', 'text-body-md text-light-on-surface-variant', staff.cinemaName + ' (' + staff.cinemaCode + ')');
            const counter = field('Quầy', 'text', 'Quầy 02');
            const name = field('Ca', 'text', 'CHIEU');
            const startF = field('Bắt đầu', 'datetime-local');
            const endF = field('Kết thúc', 'datetime-local');
            const cash = field('Tiền đầu ca (đ)', 'number', '0');
            const now = new Date();
            const plus = (d) => {
                const x = new Date(now.getTime() + d * 3600000);
                return new Date(x.getTime() - x.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
            };
            startF.input.value = plus(0);
            endF.input.value = plus(8);
            const grid = node('div', 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-gutter-md');
            grid.append(counter.wrap, name.wrap, cash.wrap, startF.wrap, endF.wrap);
            const open = btn('Mở ca làm việc');
            open.addEventListener('click', async () => {
                open.disabled = true;
                try {
                    await api('/staff/shift/open', {
                        cinemaId: staff.cinemaId,
                        counter: counter.input.value,
                        name: name.input.value.toUpperCase(),
                        startedAt: new Date(startF.input.value).toISOString(),
                        endsAt: new Date(endF.input.value).toISOString(),
                        openingCash: Number(cash.input.value),
                    });
                    toast('Đã mở ca làm việc mới.', 'success');
                    await renderShift();
                }
                catch (e) {
                    msg(notice, e.message);
                }
                finally {
                    open.disabled = false;
                }
            });
            p.append(cinema, grid, open);
            content.append(p);
            return;
        }
        const data = await api('/staff/shift/reconcile');
        const t = data.totals || {};
        const expectedCash = Number(t.tien_mat_trong_ket || 0);
        const summary = panel('Ca đang mở · ' + shift.reportCode);
        const kpiGrid = node('div', 'grid grid-cols-2 md:grid-cols-4 gap-gutter-md');
        [
            ['Vé đã bán', t.so_ve],
            ['Combo đã bán', t.so_combo],
            ['Tổng thu trong ca', money(Number(t.tong_thu || 0))],
            ['Tiền mặt hệ thống', money(expectedCash)],
        ].forEach(([k, v]) => {
            const c = node('div', 'rounded-md border border-light-outline-variant bg-light-surface-container-low p-gutter-md');
            c.append(node('span', 'text-label-sm text-light-on-surface-variant', String(k)), node('p', 'font-mono text-title-md tabular-nums mt-1', String(v !== null && v !== void 0 ? v : 0)));
            kpiGrid.append(c);
        });
        summary.append(kpiGrid);
        const methods = node('div', 'flex flex-wrap gap-gutter-sm');
        (data.methods || []).forEach((m) => methods.append(node('span', 'px-3 py-1.5 rounded-full border border-light-outline-variant bg-light-surface-container-low font-label text-label-sm tabular-nums', m.method + ': ' + money(Number(m.amount)) + ' (' + m.orders + ' đơn)')));
        summary.append(methods);
        const denominations = [500000, 200000, 100000, 50000, 20000, 10000, 5000, 2000, 1000];
        const countsGrid = node('div', 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-gutter-sm');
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
        const totalCash = () => countFields.reduce((sum, x) => sum + x.denomination * Math.max(0, Number(x.input.value) || 0), 0);
        const updateCount = () => {
            countFields.forEach(x => {
                const qty = Math.max(0, Number(x.input.value) || 0);
                x.subtotal.textContent = money(qty * x.denomination);
            });
            const actual = totalCash();
            const diff = actual - expectedCash;
            countedVal.textContent = money(actual);
            diffVal.textContent = (diff > 0 ? '+' : '') + money(diff);
            if (diff === 0) {
                diffVal.className = 'font-mono text-title-md tabular-nums text-success';
                diffBadge.className = 'inline-block mt-1 px-2.5 py-0.5 rounded-full text-label-sm font-label bg-emerald-100 text-emerald-800';
                diffBadge.textContent = 'Khớp két hệ thống';
            }
            else {
                diffVal.className = 'font-mono text-title-md tabular-nums text-light-error';
                diffBadge.className = 'inline-block mt-1 px-2.5 py-0.5 rounded-full text-label-sm font-label bg-red-100 text-red-800';
                diffBadge.textContent = diff > 0 ? 'Dư két — cần ghi chú' : 'Thiếu két — cần ghi chú';
            }
        };
        countFields.forEach(x => {
            x.input.addEventListener('input', updateCount);
            x.dec.addEventListener('click', () => {
                x.input.value = String(Math.max(0, (Number(x.input.value) || 0) - 1));
                updateCount();
            });
            x.inc.addEventListener('click', () => {
                x.input.value = String((Number(x.input.value) || 0) + 1);
                updateCount();
            });
        });
        updateCount();
        const close = btn('Xác nhận chốt ca & bàn giao');
        close.addEventListener('click', async () => {
            close.disabled = true;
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
                await api('/staff/shift/close', { cashCount, note: fullNote || null });
                msg(notice, 'Đã chốt ca thành công.');
                toast('Đã chốt ca & lưu biên bản bàn giao.', 'success');
                await renderShift();
            }
            catch (e) {
                msg(notice, e.message);
            }
            finally {
                close.disabled = false;
            }
        });
        const footerFields = node('div', 'grid grid-cols-1 md:grid-cols-2 gap-gutter-md');
        footerFields.append(actualOther.wrap, note.wrap);
        summary.append(node('h4', 'font-headline text-title-sm', 'Bảng kê tiền mặt (bấm −/+ hoặc nhập số tờ)'), countsGrid, diffBanner, footerFields, close);
        content.append(summary);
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
        const show = node('select', 'w-full min-h-[44px] rounded border border-light-outline-variant bg-light-surface-container-low px-3 py-2 text-body-md');
        show.append(new Option('— Chọn suất chiếu —', ''));
        screenings.forEach(s => show.append(new Option(`${s.movie} · ${date(s.starts)} · ${s.room}`, String(s.id))));
        const screenBar = node('div', 'flex flex-col items-center gap-1 py-1');
        screenBar.innerHTML =
            '<div class="w-3/4 h-2 rounded-full bg-gradient-to-r from-light-primary via-light-secondary to-light-primary"></div>' +
                '<span class="font-label text-label-sm text-light-on-surface-variant uppercase tracking-wider">Màn hình chiếu</span>';
        const seatsBox = node('div', 'grid grid-cols-5 sm:grid-cols-8 gap-2');
        const typeBox = node('div', 'flex flex-wrap gap-2');
        const seatTypeList = node('div', 'flex flex-col gap-2');
        step1.append(show, screenBar, seatsBox, node('h4', 'font-headline text-title-sm pt-2', 'Chọn nhanh loại vé'), typeBox, seatTypeList);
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
        const exactBtn = btn('Đủ tiền', 'min-h-[40px] rounded border border-light-primary bg-light-surface-variant text-light-primary font-label text-label-sm');
        exactBtn.addEventListener('click', () => {
            cash.input.value = String(Number(cash.input.dataset.total || 0));
            update();
        });
        quickCashRow.append(exactBtn);
        [100000, 200000, 500000].forEach(amt => {
            const qb = btn((amt / 1000) + 'k', 'min-h-[40px] rounded border border-light-outline-variant bg-light-surface-container-low text-light-on-surface hover:border-light-primary font-mono text-label-sm tabular-nums');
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
        const legacyReset = document.getElementById('pos-reset-btn');
        legacyReset === null || legacyReset === void 0 ? void 0 : legacyReset.removeAttribute('id');
        const reset = btn('Đặt lại đơn', 'w-full min-h-[44px] rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:border-light-primary font-label text-label-sm');
        reset.id = 'pos-reset-btn';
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
        const update = () => {
            let est = 0;
            selected.forEach((type, id) => {
                var _a;
                const seat = (_a = window.__posSeats) === null || _a === void 0 ? void 0 : _a.find((x) => x.id === id);
                const price = prices.find((x) => x.seatId === id && x.type === type);
                est += Number((price === null || price === void 0 ? void 0 : price.price) || (seat === null || seat === void 0 ? void 0 : seat.price) || 0);
            });
            quantities.forEach((q, id) => {
                const prod = products.find(x => x.id === id);
                est += q * Number((prod === null || prod === void 0 ? void 0 : prod.price) || 0);
            });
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
            const changeAmount = isCash ? Math.max(0, Number(cash.input.value || 0) - payable) : 0;
            change.textContent = 'Tiền thối: ' + money(changeAmount);
        };
        cash.input.addEventListener('input', update);
        paymentMethod.addEventListener('change', update);
        promo.input.addEventListener('input', () => {
            invalidateOrder();
            update();
        });
        show.addEventListener('change', async () => {
            seatsBox.replaceChildren();
            typeBox.replaceChildren();
            seatTypeList.replaceChildren();
            selected.clear();
            invalidateOrder();
            const id = show.value;
            if (!id)
                return;
            try {
                const result = await api('/staff/pos/seats?screening=' + encodeURIComponent(id));
                window.__posSeats = result.seats;
                prices = result.prices;
                ticketTypes = result.types;
                result.seats.forEach((s) => {
                    const b = btn(s.label, 'min-h-[44px] rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:border-light-primary font-mono text-label-sm tabular-nums disabled:bg-light-surface-dim disabled:text-light-on-surface-variant disabled:cursor-not-allowed');
                    b.disabled = !['TRONG'].includes(s.status);
                    b.addEventListener('click', () => {
                        if (selected.has(s.id)) {
                            selected.delete(s.id);
                            b.classList.remove('bg-light-primary', 'text-light-on-primary', 'border-light-primary');
                        }
                        else {
                            selected.set(s.id, 'ADULT');
                            b.classList.add('bg-light-primary', 'text-light-on-primary', 'border-light-primary');
                        }
                        invalidateOrder();
                        renderSeatTypes();
                        update();
                    });
                    seatsBox.append(b);
                });
                ticketTypes.forEach((t) => {
                    const b = btn('Tất cả: ' + t.name, 'min-h-[40px] px-3 py-1.5 rounded-full border border-light-outline-variant bg-light-surface-container-low text-light-on-surface hover:border-light-primary font-label text-label-sm');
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
        });
        const loadProducts = async () => {
            products = await api('/staff/pos/products');
            productBox.replaceChildren();
            products.forEach(prod => {
                const row = node('div', 'flex items-center justify-between gap-2 border border-light-outline-variant rounded-md p-3 bg-light-surface-container-low');
                const info = node('div', 'min-w-0');
                info.append(node('p', 'font-label text-label-lg text-light-on-surface truncate', prod.name), node('span', 'font-mono text-label-sm text-light-primary tabular-nums', money(prod.price)));
                const ctrl = node('div', 'flex items-center gap-1.5 shrink-0');
                const dec = btn('−', 'w-10 h-10 rounded border border-light-outline-variant bg-light-surface-container-lowest font-bold');
                const val = node('span', 'w-7 text-center font-mono text-body-md tabular-nums', '0');
                const inc = btn('+', 'w-10 h-10 rounded border border-light-primary bg-light-surface-variant text-light-primary font-bold');
                const setQty = (next) => {
                    const clamped = Math.max(0, Math.min(30, next));
                    val.textContent = String(clamped);
                    if (clamped)
                        quantities.set(prod.id, clamped);
                    else
                        quantities.delete(prod.id);
                    invalidateOrder();
                    update();
                };
                dec.addEventListener('click', () => setQty((quantities.get(prod.id) || 0) - 1));
                inc.addEventListener('click', () => setQty((quantities.get(prod.id) || 0) + 1));
                ctrl.append(dec, val, inc);
                row.append(info, ctrl);
                productBox.append(row);
            });
        };
        await loadProducts();
        renderSeatTypes();
        update();
        reset.addEventListener('click', () => {
            selected.clear();
            quantities.clear();
            pendingOrder = null;
            orderInfo.textContent = 'Chưa tạo đơn giữ ghế.';
            promo.input.value = '';
            cash.input.value = '0';
            paymentMethod.value = 'TIEN_MAT';
            syncMethodBtns();
            seatsBox.querySelectorAll('button').forEach(b => b.classList.remove('bg-light-primary', 'text-light-on-primary', 'border-light-primary'));
            productBox.querySelectorAll('span.w-7').forEach(s => (s.textContent = '0'));
            renderSeatTypes();
            update();
        });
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
            calcOrder.disabled = true;
            try {
                await ensureOrder();
                notice.textContent = 'Đã tính tổng & giữ ghế. Kiểm tra số tiền trước khi xác nhận thanh toán.';
                toast('Đã áp mã & tính tổng đơn.', 'info');
            }
            catch (e) {
                msg(notice, e.message);
            }
            finally {
                calcOrder.disabled = false;
            }
        });
        pay.addEventListener('click', async () => {
            var _a;
            pay.disabled = true;
            try {
                if (promo.input.value.trim() && !pendingOrder) {
                    throw new Error('Có mã khuyến mãi — hãy bấm "Tạo đơn & tính tổng" để xem số tiền sau giảm trước khi thu tiền.');
                }
                const ord = pendingOrder || (await ensureOrder());
                const result = await api('/staff/pos/pay', {
                    order: ord.ma_don,
                    method: paymentMethod.value,
                    cashGiven: Number(cash.input.value),
                });
                const receipt = panel('Thanh toán thành công');
                receipt.append(node('p', 'text-body-md font-mono', 'Mã đơn: ' + (((_a = result.payment) === null || _a === void 0 ? void 0 : _a.so_don) || result.orderId)), node('p', 'text-body-md font-mono', 'Thực thu: ' + money(Number(result.amount || 0))), node('p', 'text-body-md font-mono', 'Tiền thối: ' + money(result.change)), node('p', 'text-body-md font-mono text-light-primary', 'Mã vé: ' + result.tickets.map((t) => t.ticketCode).join(', ')));
                rightCol.append(receipt);
                pendingOrder = null;
                orderInfo.textContent = 'Đơn đã hoàn tất thanh toán.';
                notice.textContent = 'Đã phát hành vé thành công.';
                toast('Phát hành vé thành công!', 'success');
            }
            catch (e) {
                msg(notice, e.message);
            }
            finally {
                pay.disabled = false;
            }
        });
        receiptCard.append(promo.wrap, calcOrder, orderInfo, total, node('span', 'text-label-sm font-label text-light-on-surface-variant', 'Phương thức thanh toán'), paymentMethod, methodGrid, cash.wrap, quickCashRow, change, pay, reset);
        rightCol.append(receiptCard);
        layout.append(leftCol, rightCol);
        content.append(layout);
    }
    // UX-06: Combo Express with 1-Tap Status Tabs & Toast Feedback
    async function renderCombos() {
        resetContent();
        const p = panel('Hàng đợi đơn bắp nước Express');
        const toolbar = node('div', 'flex flex-col md:flex-row md:items-end justify-between gap-gutter-md');
        let currentStatus = 'pending';
        const tabsWrap = node('div', 'flex flex-wrap gap-2');
        tabsWrap.setAttribute('role', 'tablist');
        const tabDefs = [
            ['pending', 'Chờ giao'],
            ['claimed', 'Đã giao'],
            ['all', 'Tất cả'],
        ];
        const tabBtns = [];
        const syncTabs = () => {
            tabBtns.forEach(tb => {
                const active = tb.dataset.status === currentStatus;
                tb.setAttribute('aria-selected', active ? 'true' : 'false');
                tb.className = active
                    ? 'min-h-[44px] px-4 py-2 rounded-full bg-light-primary text-light-on-primary font-label text-label-sm'
                    : 'min-h-[44px] px-4 py-2 rounded-full border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface-variant hover:border-light-primary font-label text-label-sm';
            });
        };
        const searchWrap = node('div', 'flex items-end gap-2 flex-1 max-w-md');
        const search = field('Tìm mã đặt chỗ / số vé', 'search');
        search.wrap.classList.add('flex-1');
        search.input.placeholder = 'Nhập mã đặt chỗ rồi nhấn Enter...';
        const searchBtn = btn('Tìm');
        searchWrap.append(search.wrap, searchBtn);
        const list = node('div', 'grid grid-cols-1 md:grid-cols-2 gap-gutter-md');
        const load = async () => {
            list.replaceChildren();
            try {
                const rows = await api('/staff/combos?status=' + currentStatus + '&q=' + encodeURIComponent(search.input.value.trim()));
                if (!rows.length) {
                    list.append(node('p', 'text-body-md text-light-on-surface-variant col-span-full py-6 text-center', 'Không có đơn phù hợp.'));
                }
                rows.forEach(row => {
                    const card = node('article', 'rounded-lg border border-light-outline-variant bg-light-surface-container-low p-gutter-md flex flex-col gap-2');
                    card.append(node('p', 'font-mono text-title-md text-light-primary', row.bookingCode || row.orderCode), node('p', 'text-body-sm text-light-on-surface', row.movie + ' · ' + date(row.starts) + ' · ' + row.room), node('p', 'text-label-sm text-light-on-surface-variant', 'Ghế: ' + (row.seats || '—')));
                    (row.items || []).forEach((it) => {
                        const line = node('div', 'flex items-center justify-between gap-2 pt-2 border-t border-light-outline-variant/60');
                        line.append(node('span', 'text-body-sm font-medium', it.quantity + ' × ' + it.name));
                        if (it.claimedAt) {
                            line.append(node('span', 'px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-label-sm font-label', 'Đã giao'));
                        }
                        else {
                            const claim = btn('Xác nhận đã giao', 'min-h-[40px] px-3 py-1.5 rounded bg-light-primary text-light-on-primary text-label-sm font-label hover:bg-light-primary-container disabled:opacity-50');
                            claim.addEventListener('click', async () => {
                                claim.disabled = true;
                                try {
                                    await api('/staff/combos/claim', { orderId: row.orderId, productId: it.productId });
                                    toast('Đã xác nhận giao ' + it.name + '.', 'success');
                                    await load();
                                }
                                catch (e) {
                                    msg(notice, e.message);
                                    claim.disabled = false;
                                }
                            });
                            line.append(claim);
                        }
                        card.append(line);
                    });
                    list.append(card);
                });
            }
            catch (e) {
                msg(notice, e.message);
            }
        };
        tabDefs.forEach(([v, l]) => {
            const tb = node('button', '', l);
            tb.type = 'button';
            tb.dataset.status = v;
            tb.setAttribute('role', 'tab');
            tb.addEventListener('click', () => {
                currentStatus = v;
                syncTabs();
                void load();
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
        toolbar.append(tabsWrap, searchWrap);
        p.append(toolbar, list);
        content.append(p);
        await load();
    }
    void start();
})();
