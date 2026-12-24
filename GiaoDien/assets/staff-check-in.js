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
        el('verify-code').textContent = '';
    }
    function showTicket(ticket) {
        details.hidden = false;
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
        if (error instanceof RequestError && (error.status === 401 || error.status === 403))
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
    confirm.addEventListener('click', async () => {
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
        }
    });
    async function start() {
        try {
            const session = await api('/session');
            if (session.role !== 'NHAN_VIEN_BAN_VE') {
                signedOut('Dùng tài khoản nhân viên bán vé để soát vé.');
                return;
            }
            notice.textContent = '';
            login.hidden = true;
            account.hidden = workspace.hidden = false;
            el('staff-name').textContent = session.name;
            report('Nhập mã hoặc quét QR để tra vé.');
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
