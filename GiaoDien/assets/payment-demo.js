"use strict";
// Source for the payment pages. Run npm run build in GiaoDien to update payment-demo.js.
(() => {
    var _a, _b, _c, _d;
    const states = ['pending', 'success', 'failed', 'expired'];
    const holdMs = 5 * 60 * 1000;
    const statuses = {
        pending: {
            icon: 'pending', summary: 'Chờ phản hồi cổng thanh toán', note: 'Tổng thanh toán',
            colors: 'bg-light-surface-variant text-light-primary',
        },
        success: {
            icon: 'check_circle', summary: 'Đã thanh toán • Vé đã phát hành', note: 'Đã thanh toán',
            colors: 'bg-light-surface-container-low text-success border border-light-outline-variant',
        },
        failed: {
            icon: 'error', summary: 'Giao dịch bị từ chối', note: 'Chưa thanh toán',
            colors: 'bg-light-error-container text-light-on-error-container',
        },
        expired: {
            icon: 'hourglass_disabled', summary: 'Đơn đã huỷ do hết giờ giữ ghế', note: 'Đơn đã huỷ',
            colors: 'bg-light-surface-container-high text-warning',
        },
    };
    function required(selector, tag) {
        const element = document.querySelector(selector);
        if (!element || (tag && element.localName !== tag)) {
            throw new Error(`Missing payment element: ${selector}`);
        }
        return element;
    }
    function drawQr(selector, seed) {
        const svg = required(selector);
        const namespace = 'http://www.w3.org/2000/svg';
        function cell(x, y) {
            const rect = document.createElementNS(namespace, 'rect');
            rect.setAttribute('x', String(x));
            rect.setAttribute('y', String(y));
            rect.setAttribute('width', '1');
            rect.setAttribute('height', '1');
            rect.setAttribute('fill', '#181C21');
            svg.appendChild(rect);
        }
        for (const [x, y] of [[0, 0], [16, 0], [0, 16]]) {
            for (let i = 0; i < 7; i++) {
                for (let j = 0; j < 7; j++) {
                    const edge = i === 0 || i === 6 || j === 0 || j === 6;
                    const core = i >= 2 && i <= 4 && j >= 2 && j <= 4;
                    if (edge || core)
                        cell(x + i, y + j);
                }
            }
        }
        for (let x = 0; x < 23; x++) {
            for (let y = 0; y < 23; y++) {
                const inFinder = (x < 8 && y < 8) || (x > 14 && y < 8) || (x < 8 && y > 14);
                if (inFinder)
                    continue;
                seed = (seed * 9301 + 49297) % 233280;
                if (seed / 233280 > 0.52)
                    cell(x, y);
            }
        }
    }
    const url = new URL(window.location.href);
    const params = url.searchParams;
    const mobile = document.body.dataset.paymentLayout === 'mobile';
    const methods = {
        momo: { name: 'Ví MoMo', icon: 'account_balance_wallet' },
        zalopay: { name: 'ZaloPay QR', icon: 'qr_code_2' },
        card: { name: mobile ? 'Thẻ / ATM' : 'Thẻ ATM / Visa', icon: 'credit_card' },
    };
    const method = params.get('pm');
    const paymentMethod = method === 'card' || method === 'zalopay' ? methods[method] : methods.momo;
    const parsedTotal = Number.parseInt((_a = params.get('total')) !== null && _a !== void 0 ? _a : '', 10);
    const total = parsedTotal > 0 ? parsedTotal : 445000;
    const discount = Math.max(0, Number.parseInt((_b = params.get('disc')) !== null && _b !== void 0 ? _b : '', 10) || 0);
    const vnd = (amount) => amount.toLocaleString('vi-VN') + 'đ';
    required('#pm-name').textContent = paymentMethod.name;
    required('#pm-icon').textContent = paymentMethod.icon;
    document.querySelectorAll('.js-pm-name').forEach(element => { element.textContent = paymentMethod.name; });
    document.querySelectorAll('.js-total').forEach(element => { element.textContent = vnd(total); });
    if (method === 'card') {
        required('#qr-area').classList.add('hidden');
        (_c = document.getElementById('qr-expiry')) === null || _c === void 0 ? void 0 : _c.classList.add('hidden');
        required('#card-area').classList.remove('hidden');
    }
    if (!mobile) {
        const snack = Math.max(0, total - 330000 + discount);
        required('#sum-snack').textContent = snack > 0 ? vnd(snack) : 'Không chọn';
        if (discount > 0) {
            const row = required('#sum-disc-row');
            row.classList.remove('hidden');
            row.classList.add('flex');
            required('#sum-disc').textContent = '-' + vnd(discount);
        }
    }
    drawQr('#qr-box', 8841);
    drawQr('#ticket-qr', 2612);
    const panels = document.querySelectorAll('[data-state-panel]');
    const stateButtons = document.querySelectorAll('[data-state-btn]');
    const footerActions = document.querySelectorAll('[data-action]');
    const holdChip = required('#hold-chip');
    const step3 = required('#step3-dot');
    const step4 = required('#step4-dot');
    const step4Line = required('#step4-line');
    const step4Label = required('#step4-label');
    function render(state) {
        for (const panel of Array.from(panels)) {
            panel.classList.toggle('hidden', panel.dataset.statePanel !== state);
        }
        stateButtons.forEach(button => {
            const selected = button.dataset.stateBtn === state;
            button.setAttribute('aria-pressed', String(selected));
            button.classList.toggle('bg-light-primary', selected);
            button.classList.toggle('text-light-on-primary', selected);
            button.classList.toggle('text-light-on-surface-variant', !selected);
            if (!mobile)
                button.classList.toggle('hover:text-light-primary', !selected);
        });
        const status = statuses[state];
        if (mobile) {
            footerActions.forEach(action => action.classList.toggle('hidden', action.dataset.action !== state));
            required('#foot-note').textContent = status.note;
        }
        else {
            required('#sum-status').className =
                'rounded px-gutter-md py-gutter-sm font-label text-label-lg inline-flex items-center gap-gutter-xs ' + status.colors;
            required('#sum-status .material-symbols-outlined').textContent = status.icon;
            required('#sum-status span:last-child').textContent = status.summary;
        }
        const done = state === 'success';
        holdChip.classList.toggle('hidden', done || state === 'expired');
        step3.classList.toggle('bg-light-surface-variant', done);
        step3.classList.toggle('text-light-primary', done);
        step3.classList.toggle('bg-light-primary', !done);
        step3.classList.toggle('text-light-on-primary', !done);
        step3.innerHTML = done
            ? `<span class="material-symbols-outlined ${mobile ? 'text-label-sm' : 'text-body-lg'}" aria-hidden="true">check</span>`
            : '3';
        step4Line.classList.toggle('bg-light-primary', done);
        step4Line.classList.toggle('bg-light-outline-variant', !done);
        step4.classList.toggle('bg-light-primary', done);
        step4.classList.toggle('text-light-on-primary', done);
        step4.classList.toggle('bg-light-surface-container-low', !done);
        step4.classList.toggle('text-light-on-surface-variant', !done);
        step4.classList.toggle('border', !done);
        step4Label.classList.toggle('text-light-primary', done);
        step4Label.classList.toggle('text-light-on-surface-variant', !done);
    }
    const saved = new URLSearchParams(url.hash.slice(1));
    const session = saved.has('holdUntil') ? saved : params;
    const start = Date.now();
    const suppliedDeadline = Number(session.get('holdUntil'));
    const deadline = Number.isSafeInteger(suppliedDeadline) && suppliedDeadline > 0
        ? Math.min(suppliedDeadline, start + holdMs)
        : start + holdMs;
    const remain = () => deadline > Date.now();
    const initial = session.get('state');
    const holdTimer = required('#hold-timer');
    const qrTimer = required('#qr-timer');
    const confirm = required('[data-payment-confirm]', 'button');
    const waiting = required('[data-payment-waiting]');
    let current;
    let responseTimer;
    function show(state) {
        window.clearTimeout(responseTimer);
        confirm.disabled = false;
        waiting.classList.add('hidden');
        current = state;
        render(state);
        saved.set('holdUntil', String(deadline));
        saved.set('state', state);
        url.hash = saved.toString();
        window.history.replaceState(null, '', url);
    }
    function tick() {
        const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
        const text = [Math.floor(seconds / 60), seconds % 60]
            .map(value => String(value).padStart(2, '0')).join(':');
        holdTimer.textContent = text;
        qrTimer.textContent = text;
        if (seconds === 0 && (current === 'pending' || current === 'failed'))
            show('expired');
    }
    stateButtons.forEach(button => {
        const state = states.find(value => value === button.dataset.stateBtn);
        if (state)
            button.addEventListener('click', () => show(remain() ? state : 'expired'));
    });
    document.querySelectorAll('[data-goto="pending"]').forEach(button => {
        button.addEventListener('click', () => show(remain() ? 'pending' : 'expired'));
    });
    confirm.addEventListener('click', () => {
        if (current !== 'pending' || confirm.disabled)
            return;
        if (!remain()) {
            show('expired');
            return;
        }
        confirm.disabled = true;
        waiting.classList.remove('hidden');
        responseTimer = window.setTimeout(() => show(remain() ? 'success' : 'expired'), 1200);
    });
    const state = (_d = states.find(value => value === initial)) !== null && _d !== void 0 ? _d : 'pending';
    show(state !== 'success' && !remain() ? 'expired' : state);
    tick();
    window.setInterval(tick, 250);
})();
