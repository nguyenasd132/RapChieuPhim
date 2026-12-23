"use strict";
(() => {
    const path = location.pathname;
    if (!path.startsWith('/staff/'))
        return;
    const root = document.createElement('div');
    root.id = 'tv3-root';
    const host = document.querySelector('main') || document.body;
    host.replaceChildren(root);
    const state = { session: null, cinema: '', shift: null, screenings: [], seats: [], products: [], selected: [] };
    const esc = (v) => String(v !== null && v !== void 0 ? v : '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const money = (v) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(Number(v || 0));
    const date = (v) => new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(v));
    async function api(url, data) {
        const r = await fetch('/api/tv3' + url, data === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
        const v = await r.json().catch(() => ({ message: 'Phản hồi máy chủ không hợp lệ.' }));
        if (!r.ok)
            throw new Error(v.message || 'Không thể thực hiện thao tác.');
        return v;
    }
    function notice(msg, error = false) { const n = root.querySelector('[data-notice]'); if (n) {
        n.textContent = msg;
        n.className = 'tv3-notice ' + (error ? 'bad' : 'good');
    } }
    function shell(title, body) {
        var _a, _b;
        root.innerHTML = `<style>
      #tv3-root *{box-sizing:border-box}#tv3-root .wrap{max-width:1180px;margin:auto}
      #tv3-root header{display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap;margin-bottom:18px}
      #tv3-root h1{font-size:22px;margin:0}#tv3-root h2{font-size:18px;margin:0 0 12px}
      #tv3-root a,#tv3-root button{cursor:pointer}#tv3-root .card{background:white;border:1px solid #dfe5ee;border-radius:12px;padding:18px;margin:14px 0;box-shadow:0 2px 8px #1720330a}
      #tv3-root .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px}
      #tv3-root label{display:flex;flex-direction:column;gap:5px;font-weight:600;margin:8px 0}
      #tv3-root input,#tv3-root select,#tv3-root textarea{width:100%;border:1px solid #cbd5e1;border-radius:7px;padding:9px;background:#fff;color:#172033}
      #tv3-root button{border:0;border-radius:8px;background:#244a83;color:white;padding:10px 15px;font-weight:650}
      #tv3-root button.secondary{background:#e7ebf2;color:#24344e}#tv3-root button:disabled{opacity:.5;cursor:not-allowed}
      #tv3-root .notice{padding:10px 12px;border-radius:8px;margin:10px 0}#tv3-root .good{background:#e7f7ed;color:#17643a}#tv3-root .bad{background:#fff0ef;color:#a52c25}
      #tv3-root .tv3-notice:empty{display:none}#tv3-root .muted{color:#64748b}#tv3-root .price{font-weight:750;font-variant-numeric:tabular-nums}
      #tv3-root .seat-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(95px,1fr));gap:7px}
      #tv3-root .seat{border:1px solid #cbd5e1;border-radius:7px;padding:8px;text-align:center;background:#f8fafc}
      #tv3-root .seat input{width:auto}#tv3-root .seat.busy{opacity:.45;background:#eee}#tv3-root .row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
      #tv3-root table{border-collapse:collapse;width:100%}#tv3-root td,#tv3-root th{border-bottom:1px solid #e2e8f0;text-align:left;padding:9px}
      @media(max-width:650px){#tv3-root{padding:12px}#tv3-root .card{padding:13px}}
      @media print{body *{visibility:hidden!important}#tv3-root #ticket-result,#tv3-root #ticket-result *{visibility:visible!important}#tv3-root #ticket-result{position:absolute;left:0;top:0;width:100%}}
    </style><div class="wrap"><header><div><h1>${esc(title)}</h1><div class="muted">${esc(((_a = state.session) === null || _a === void 0 ? void 0 : _a.name) || '')} · ${state.shift ? `Ca ${esc(state.shift.receipt)} · ${esc(state.shift.quay)}` : 'Chưa mở ca'}</div></div>${state.session ? '<button type="button" class="secondary" id="tv3-logout">Đăng xuất</button>' : ''}</header>
      <div class="tv3-notice" data-notice role="status" aria-live="polite"></div>${body}</div>`;
        (_b = root.querySelector('#tv3-logout')) === null || _b === void 0 ? void 0 : _b.addEventListener('click', async () => { try {
            await fetch('/api/tv2/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
            state.session = null;
            state.shift = null;
            loginScreen('Đã đăng xuất khỏi hệ thống.');
        }
        catch (e) {
            notice(e.message, true);
        } });
    }
    function bind(form, fn) {
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const b = e.submitter || form.querySelector('button[type=submit],button:not([type])');
            if (b)
                b.disabled = true;
            try {
                await fn(new FormData(form));
            }
            catch (err) {
                notice(err.message, true);
            }
            finally {
                if (b)
                    b.disabled = false;
            }
        });
    }
    const cinemaSelect = () => `<label>Rạp được phân công<select name="cinema" id="tv3-cinema">${state.session.cinemas.map((c) => `<option value="${esc(c.id)}" ${String(c.id) === state.cinema ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>`;
    async function refreshSession() {
        var _a, _b;
        state.session = await api('/session');
        state.shift = state.session.activeShift;
        state.cinema = String(((_a = state.shift) === null || _a === void 0 ? void 0 : _a.cinema_id) || ((_b = state.session.cinemas[0]) === null || _b === void 0 ? void 0 : _b.id) || '');
        const staffName = document.querySelector('aside > div:last-child .font-label.text-label-lg');
        if (staffName)
            staffName.textContent = state.session.name;
        const staffMeta = document.querySelector('aside > div:last-child .font-label.text-label-sm');
        const cinema = state.session.cinemas.find((c) => String(c.id) === state.cinema);
        if (staffMeta)
            staffMeta.textContent = 'Nhân viên bán vé · ' + ((cinema === null || cinema === void 0 ? void 0 : cinema.name) || 'Rạp chưa xác định');
    }
    async function shiftPage() {
        const history = await api('/shift');
        if (!state.shift) {
            shell('Mở ca làm việc', `<section class="card"><p class="muted">Chọn đúng rạp, quầy và ca được phân công. Hệ thống không cho mở đồng thời hai ca.</p>
      <form id="open">${cinemaSelect()}<div class="grid"><label>Mã quầy<input name="counter" maxlength="20" required placeholder="Quầy 02"></label>
      <label>Ca làm<select name="shiftName"><option value="SANG">Sáng</option><option value="CHIEU" selected>Chiều</option><option value="TOI">Tối</option></select></label>
      <label>Tiền đầu ca (đ)<input name="openingCash" type="number" min="0" step="1000" value="0" required></label></div><button>Mở ca</button></form></section>
      <section class="card"><h2>Lịch sử ca làm</h2>${history.map((s) => `<p>${esc(s.receipt)} · ${esc(s.shift_name)} · ${esc(s.status)} · ${s.chot_ca_luc ? date(s.chot_ca_luc) : 'Chưa chốt'}</p>`).join('') || 'Chưa có ca.'}</section>`);
            bind(root.querySelector('#open'), async (d) => { const opened = await api('/shifts/open', { cinema: d.get('cinema'), counter: d.get('counter'), shiftName: d.get('shiftName'), openingCash: Number(d.get('openingCash')) }); state.shift = opened; await shiftPage(); notice('Đã mở ca ' + opened.receipt + '.'); });
            return;
        }
        const r = await api('/reconciliation?shift=' + state.shift.id);
        shell('Ca trực & đối soát', `<section class="card"><div class="row"><h2>Ca đang mở · ${esc(state.shift.receipt)}</h2><span class="price">Đầu ca: ${money(r.opening_cash)}</span></div>
      <div class="grid"><p>Vé đã bán <b>${r.tickets}</b></p><p>Combo <b>${r.combos}</b></p><p>Tổng thu <b>${money(r.total)}</b></p><p>Tiền mặt bán vé <b>${money(r.cash_sales)}</b></p><p>Không tiền mặt <b>${money(r.non_cash)}</b></p>
      <p>Tiền cần có trong két <b>${money(Number(r.opening_cash) + Number(r.cash_sales))}</b></p></div>
      <h2>Chi tiết theo phương thức</h2><div class="grid">${Object.entries(r.methods || {}).map(([method, value]) => `<p>${esc(method)}: <b>${money(value.amount)}</b> · ${value.orders} giao dịch</p>`).join('') || '<p class="muted">Chưa có giao dịch.</p>'}</div></section>
      <section class="card"><h2>Chốt ca và kiểm đếm tiền mặt</h2><p class="muted">Nhập số tờ/đồng xu theo từng mệnh giá. Nếu lệch so với hệ thống, bắt buộc ghi chú nguyên nhân.</p>
      <form id="close"><div class="grid">${[500000, 200000, 100000, 50000, 20000, 10000, 5000, 2000, 1000, 500].map(v => `<label>${money(v)} · số lượng<input type="number" min="0" max="100000" step="1" name="d${v}" value="0"></label>`).join('')}</div>
      <label>Ghi chú chênh lệch (bắt buộc nếu lệch)<textarea name="note" maxlength="500" rows="3"></textarea></label><button>Chốt ca</button></form></section>
      <section class="card"><h2>Ca gần đây</h2>${history.map((s) => `<p>${esc(s.receipt)} · ${esc(s.status)} · ${s.chot_ca_luc ? date(s.chot_ca_luc) : 'Đang mở'}</p>`).join('')}</section>`);
        bind(root.querySelector('#close'), async (d) => {
            const values = [500000, 200000, 100000, 50000, 20000, 10000, 5000, 2000, 1000, 500].map(value => ({ value, quantity: Number(d.get('d' + value)) }));
            const closed = await api('/shifts/close', { shift: state.shift.id, denominations: values, note: d.get('note') });
            state.shift = null;
            await refreshSession();
            await shiftPage();
            notice(`Đã chốt ca. Tiền hệ thống ${money(closed.tien_mat_he_thong)}, kiểm đếm ${money(closed.tien_mat_kiem_dem)}, chênh lệch ${money(closed.chenh_lech)}.`);
        });
    }
    async function posPage() {
        var _a;
        if (!state.shift) {
            shell('Bán vé tại quầy', `<section class="card"><h2>Bạn chưa mở ca</h2><p>Vui lòng mở ca trước khi tạo đơn bán vé.</p><a href="ca-truc.html">Mở ca trực</a></section>`);
            return;
        }
        state.cinema = String(state.shift.cinema_id);
        const [screenings, products] = await Promise.all([api('/screenings?cinema=' + state.cinema), api('/products?cinema=' + state.cinema)]);
        state.screenings = screenings;
        state.products = products;
        shell('Bán vé & combo tại quầy', `<section class="card"><div class="row"><b>Ca ${esc(state.shift.receipt)} · ${esc(state.shift.quay)}</b><span class="muted">${esc(state.shift.shift_name)}</span></div>
      <form id="sale"><label>Suất chiếu<select name="screening" id="show">${screenings.map((s) => `<option value="${s.id}">${esc(s.film)} · ${esc(s.room)} · ${date(s.starts)} · còn ${s.available} ghế</option>`).join('')}</select></label>
      <div id="seat-area"><p class="muted">Đang tải sơ đồ ghế…</p></div><h2>Thông tin khách hàng</h2>
      <div class="grid"><label>Đối tượng khách<select name="customerType"><option value="KHACH_LE">Khách lẻ</option><option value="HSSV">Học sinh / sinh viên</option><option value="THANH_VIEN">Thành viên</option></select></label>
      <label>Mã khách hàng (nếu có)<input name="customerId" inputmode="numeric" placeholder="Mã người dùng"></label>
      <label>Số điện thoại<input name="phone" type="tel" placeholder="Bắt buộc với khách vãng lai"></label><label>Email nhận vé<input name="email" type="email"></label></div>
      <h2>Bắp nước / combo</h2><div class="grid">${products.map((p) => `<label>${esc(p.name)} · ${money(p.price)}<input type="number" min="0" max="20" value="0" name="product_${p.id}"></label>`).join('') || '<p>Chưa có sản phẩm đang bán.</p>'}</div>
      <div class="grid"><label>Mã khuyến mãi<input name="promotion" maxlength="30"></label><label>Phương thức thanh toán<select name="method" id="method"><option value="TIEN_MAT">Tiền mặt</option><option value="QR_NGAN_HANG">QR ngân hàng (ghi nhận tại quầy)</option><option value="THE_POS">Thẻ POS (ghi nhận tại quầy)</option></select></label>
      <label>Tiền khách đưa (đ)<input name="cashReceived" type="number" min="0" step="1000" value="0"></label></div>
      <button ${screenings.length ? '' : 'disabled'}>Tạo đơn và xác nhận thanh toán</button></form></section>`);
        async function loadSeats() {
            const show = root.querySelector('#show').value;
            const seats = await api('/seats?screening=' + show);
            state.seats = seats;
            state.selected = [];
            const area = root.querySelector('#seat-area');
            area.innerHTML = `<h2>Chọn ghế (tối đa 8)</h2><div class="seat-grid">${seats.map((s) => `<label class="seat ${s.status === 'TRONG' ? '' : 'busy'}"><input type="checkbox" value="${s.id}" ${s.status === 'TRONG' ? '' : 'disabled'}> ${esc(s.label)}<br><small>${esc(s.type)} · ${money(s.price)}</small></label>`).join('')}</div><div id="ticket-types"></div>`;
            const typePanel = area.querySelector('#ticket-types');
            const renderTypes = () => {
                const picked = [...area.querySelectorAll('.seat input:checked')];
                if (picked.length > 8) {
                    const latest = picked[picked.length - 1];
                    latest.checked = false;
                    notice('Mỗi đơn tối đa 8 ghế.', true);
                }
                const active = [...area.querySelectorAll('.seat input:checked')];
                state.selected = active.map(x => Number(x.value));
                typePanel.innerHTML = active.length ? '<h3>Loại vé theo ghế</h3>' + active.map(i => { const seat = seats.find((s) => s.id === Number(i.value)); return `<label>${esc(seat.label)}<select name="ticket_${seat.id}"><option value="ADULT">Người lớn</option><option value="CHILD">Trẻ em</option><option value="SENIOR">Người cao tuổi</option><option value="U23">U23 / FanC</option><option value="STUDENT">Học sinh / sinh viên</option></select></label>`; }).join('') : '';
            };
            area.querySelectorAll('.seat input').forEach(i => i.addEventListener('change', renderTypes));
        }
        if (screenings.length)
            await loadSeats();
        (_a = root.querySelector('#show')) === null || _a === void 0 ? void 0 : _a.addEventListener('change', () => { void loadSeats().catch(e => notice(e.message, true)); });
        bind(root.querySelector('#sale'), async (d) => {
            if (!state.selected.length)
                throw new Error('Chọn ít nhất một ghế.');
            const combos = products.map((p) => ({ id: p.id, quantity: Number(d.get('product_' + p.id)) })).filter((x) => x.quantity > 0);
            const ticketTypes = state.selected.map(id => String(d.get('ticket_' + id) || 'ADULT'));
            const result = await api('/sales', { shift: state.shift.id, screening: d.get('screening'), seats: state.selected,
                customerId: String(d.get('customerId') || '').trim() || null, phone: d.get('phone'), email: d.get('email'),
                customerType: d.get('customerType'), ticketTypes, combos, promotion: d.get('promotion'), method: d.get('method'), cashReceived: Number(d.get('cashReceived')) });
            shell('Giao dịch hoàn tất', `<section class="card"><h2>Đã thanh toán thành công</h2><p>Mã đơn <b>${esc(result.code)}</b></p>
        <p class="price">Tổng thanh toán: ${money(result.amount)}</p>${result.change ? `<p>Tiền thừa trả khách: <b>${money(result.change)}</b></p>` : ''}
        <p>Vé đã được phát hành trong hệ thống. Có thể in vé từ chức năng quản lý vé.</p><button id="new-sale">Bán đơn tiếp theo</button></section>`);
            root.querySelector('#new-sale').addEventListener('click', () => { void posPage(); });
        });
    }
    async function scanPage() {
        shell('Soát vé, tra cứu và in lại vé', `<section class="card"><h2>Soát vé tại cổng</h2><p class="muted">Nhập mã QR UUID hoặc số vé. Máy chủ kiểm tra rạp, trạng thái vé, suất chiếu, thời gian soát và điều kiện xác thực.</p>
      <form id="scan"><label>Mã QR hoặc số vé<input name="code" required autocomplete="off" autofocus></label><label>Mã suất chiếu (không bắt buộc)<input name="screening" inputmode="numeric"></label><button>Kiểm tra và soát vé</button></form><div id="scan-result"></div></section>
      <section class="card"><h2>Tra cứu / in lại vé</h2><form id="lookup"><label>Số vé hoặc mã QR<input name="code" required></label><button class="secondary">Tra cứu vé</button></form><div id="ticket-result"></div></section>
      <section class="card"><h2>Xác thực vé ưu đãi</h2><p class="muted">Chỉ thực hiện sau khi đối chiếu giấy tờ gốc của khách với điều kiện loại vé.</p>
      <form id="verify"><label>Số vé / mã QR<input name="code" required></label><label>Loại giấy tờ<select name="docType"><option value="CCCD">CCCD</option><option value="VNEID">VNeID</option><option value="BIRTH_CERT">Giấy khai sinh</option><option value="STUDENT_CARD">Thẻ học sinh / sinh viên</option></select></label><button>Xác thực vé</button></form></section>`);
        bind(root.querySelector('#scan'), async (d) => {
            const r = await api('/scan', { code: d.get('code'), screening: String(d.get('screening') || '').trim() || null });
            const box = root.querySelector('#scan-result');
            box.innerHTML = `<div class="notice ${r.hop_le ? 'good' : 'bad'}"><b>${r.hop_le ? 'VÉ HỢP LỆ – MỜI KHÁCH VÀO' : 'KHÔNG THỂ SOÁT VÉ'}</b><p>${esc(r.thong_bao || r.ma_loi || '')}</p>
        ${r.hop_le ? `<p>Số vé: ${esc(r.so_ve)} · Ghế: ${esc(r.ghe)} · Suất: ${esc(r.ma_suat)}</p>` : ''}</div>`;
            if (r.hop_le)
                (root.querySelector('#scan [name=code]')).value = '';
        });
        bind(root.querySelector('#lookup'), async (d) => {
            const t = await api('/tickets?code=' + encodeURIComponent(String(d.get('code'))));
            root.querySelector('#ticket-result').innerHTML = `<div class="notice good"><p><b>${esc(t.film)}</b> · ${esc(t.cinema)} · ${esc(t.room)}</p>
      <p>Vé ${esc(t.code)} · Ghế ${esc(t.seat)} · ${date(t.starts)} · Trạng thái: ${esc(t.status)}</p><p>Khách: ${esc(t.customer)}</p>
      ${t.requires_verification ? `<p>Xác thực: ${t.verified_at ? 'Đã xác thực' : 'Chưa xác thực'}</p>` : ''}
      <img alt="QR vé ${esc(t.code)}" width="190" height="190" src="/api/tv3/ticket-qr?ticket=${encodeURIComponent(t.id)}">
      <div class="row"><button type="button" id="print-ticket">In lại vé</button></div></div>`;
            root.querySelector('#print-ticket').addEventListener('click', () => window.print());
        });
        bind(root.querySelector('#verify'), async (d) => { const r = await api('/verify', { code: d.get('code'), docType: d.get('docType') }); notice(r.message); });
    }
    async function expressPage() {
        var _a, _b;
        if (!state.shift) {
            shell('Quầy bắp nước Express', `<section class="card"><h2>Bạn chưa mở ca</h2><p>Hãy mở ca trực trước khi xử lý đơn bắp nước.</p><a href="ca-truc.html">Mở ca trực</a></section>`);
            return;
        }
        state.cinema = String(state.shift.cinema_id);
        const data = await api('/express?cinema=' + state.cinema);
        const orders = data.orders || [], inventory = data.inventory || [], stats = data.stats || {};
        const fmt = (v) => money(v);
        const stateOf = (o) => o.delivered ? 'done' : o.prepared ? 'ready' : 'prep';
        const statusText = (o) => o.delivered ? 'Đã giao' : o.prepared ? 'Chờ khách nhận' : 'Đang chuẩn bị';
        shell('Quầy bắp nước Express & Giao đơn', `
      <section class="grid">
        <article class="card"><div class="muted">Đơn đang chuẩn bị</div><div class="price">${Number(stats.preparing || 0)}</div></article>
        <article class="card"><div class="muted">Chờ khách nhận</div><div class="price">${Number(stats.waiting || 0)}</div></article>
        <article class="card"><div class="muted">Đã giao hôm nay</div><div class="price">${Number(stats.delivered || 0)}</div></article>
        <article class="card"><div class="muted">Sản phẩm cần nhập kho</div><div class="price">${inventory.filter((x) => Number(x.on_hand) <= Number(x.low_stock)).length}</div></article>
      </section>
      <section class="card"><div class="row" style="justify-content:space-between"><h2>Hàng đợi đơn Express</h2><button type="button" id="express-refresh" class="secondary">Làm mới</button></div>
        <div class="row" id="express-filters"><button type="button" data-filter="all">Tất cả</button><button type="button" class="secondary" data-filter="prep">Đang làm</button><button type="button" class="secondary" data-filter="ready">Chờ nhận</button><button type="button" class="secondary" data-filter="done">Đã giao</button></div>
        <div id="express-orders">${orders.map((o) => `<article class="card express-order" data-state="${stateOf(o)}"><div class="row" style="justify-content:space-between"><div><b>#${esc(o.code)}</b> · ${date(o.showtime)} · ${esc(o.room)}</div><b>${statusText(o)}</b></div><p>Khách: ${esc(o.customer)} · Ghế: ${esc(o.seats || '—')}</p>
          ${o.items.map((it) => `<div class="row" style="justify-content:space-between;border-top:1px solid #e2e8f0;padding:8px 0"><span>${esc(it.name)} × ${it.quantity}</span><span>${fmt(Number(it.unit_price) * Number(it.quantity))}</span>
            ${it.claimed_at ? '<span class="muted">Đã giao</span>' : it.prepared_at ? `<button type="button" class="express-deliver" data-order="${o.order_id}" data-product="${it.product_id}">Giao khách</button>` : `<button type="button" class="express-prepare" data-order="${o.order_id}" data-product="${it.product_id}">Xong món</button>`}</div>`).join('')}</article>`).join('') || '<p class="muted">Hiện không có đơn bắp nước đã thanh toán cần xử lý.</p>'}</div>
      </section>
      <section class="card"><div class="row" style="justify-content:space-between"><h2>Tồn kho tại quầy</h2><button type="button" id="stock-refresh" class="secondary">Cập nhật</button></div>
        <p class="muted">Tồn kho được quản lý theo từng rạp. Giao món sẽ tự trừ kho trong cùng transaction; không cho giao nếu thiếu hàng.</p>
        <table><thead><tr><th>Sản phẩm</th><th>Tồn</th><th>Cảnh báo</th></tr></thead><tbody>${inventory.map((i) => `<tr><td>${esc(i.name)}</td><td>${i.on_hand}</td><td>${Number(i.on_hand) <= Number(i.low_stock) ? '<span class="notice bad">Sắp hết / hết hàng</span>' : 'Đủ hàng'}</td></tr>`).join('') || '<tr><td colspan="3">Chưa có dữ liệu tồn kho. Hãy nhập kho bên dưới.</td></tr>'}</tbody></table>
        <h2 style="margin-top:18px">Nhập kho / bổ sung hàng</h2><form id="stock-in" class="grid"><label>Sản phẩm<select name="product" required>${(await api('/products?cinema=' + state.cinema)).map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label><label>Số lượng nhập<input name="quantity" type="number" min="1" max="100000" step="1" required></label><label>Ngưỡng cảnh báo<input name="lowStock" type="number" min="0" max="100000" value="5"></label><div class="row" style="align-items:end"><button>Ghi nhận nhập kho</button></div></form>
      </section>`);
        (_a = root.querySelector('#express-refresh')) === null || _a === void 0 ? void 0 : _a.addEventListener('click', () => { void expressPage(); });
        (_b = root.querySelector('#stock-refresh')) === null || _b === void 0 ? void 0 : _b.addEventListener('click', () => { void expressPage(); });
        root.querySelectorAll('#express-filters button').forEach(btn => btn.addEventListener('click', () => {
            const filter = btn.dataset.filter;
            root.querySelectorAll('.express-order').forEach(card => card.hidden = filter !== 'all' && card.dataset.state !== filter);
            root.querySelectorAll('#express-filters button').forEach(b => b.classList.toggle('secondary', b !== btn));
        }));
        root.querySelectorAll('.express-prepare').forEach(btn => btn.addEventListener('click', async () => {
            btn.disabled = true;
            try {
                await api('/express/prepare', { order: Number(btn.dataset.order), product: Number(btn.dataset.product) });
                await expressPage();
                notice('Đã chuyển món sang trạng thái chờ khách nhận.');
            }
            catch (e) {
                notice(e.message, true);
                btn.disabled = false;
            }
        }));
        root.querySelectorAll('.express-deliver').forEach(btn => btn.addEventListener('click', async () => {
            btn.disabled = true;
            try {
                await api('/express/deliver', { order: Number(btn.dataset.order), product: Number(btn.dataset.product) });
                await expressPage();
                notice('Đã xác nhận giao món và cập nhật tồn kho.');
            }
            catch (e) {
                notice(e.message, true);
                btn.disabled = false;
            }
        }));
        bind(root.querySelector('#stock-in'), async (d) => { await api('/express/stock', { cinema: state.cinema, product: Number(d.get('product')), quantity: Number(d.get('quantity')), lowStock: Number(d.get('lowStock')) }); await expressPage(); notice('Đã ghi nhận nhập kho.'); });
    }
    function loginScreen(messageText = 'Vui lòng đăng nhập bằng tài khoản nhân viên bán vé.') {
        shell('Đăng nhập nhân viên', `<section class="card"><p class="muted">${esc(messageText)}</p><form id="staff-login"><label>Email<input name="email" type="email" autocomplete="username" required></label>
      <label>Mật khẩu<input name="password" type="password" autocomplete="current-password" required></label><button>Đăng nhập</button></form></section>`);
        bind(root.querySelector('#staff-login'), async (d) => {
            const response = await fetch('/api/tv2/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: d.get('email'), password: d.get('password') }) });
            const result = await response.json().catch(() => ({ message: 'Không đọc được phản hồi đăng nhập.' }));
            if (!response.ok)
                throw new Error(result.message || 'Đăng nhập thất bại.');
            await start();
        });
    }
    async function start() {
        var _a;
        try {
            await refreshSession();
            if (!state.session.cinemas.length)
                throw new Error('Bạn chưa được phân công tại rạp nào.');
            if (path.endsWith('ca-truc.html'))
                await shiftPage();
            else if (path.endsWith('soat-ve.html'))
                await scanPage();
            else if (path.endsWith('bap-nuoc.html'))
                await expressPage();
            else
                await posPage();
        }
        catch (e) {
            const msg = e.message;
            if (msg.includes('đăng nhập') || msg.includes('đăng nhập') || msg.includes('401'))
                loginScreen(msg);
            else
                shell('Không thể mở chức năng nhân viên', `<section class="card"><div class="notice bad">${esc(msg)}</div><p>Kiểm tra trạng thái tài khoản và phân công rạp trong cơ sở dữ liệu.</p><button id="retry">Thử lại</button></section>`);
            (_a = root.querySelector('#retry')) === null || _a === void 0 ? void 0 : _a.addEventListener('click', () => { void start(); });
        }
    }
    void start();
})();
