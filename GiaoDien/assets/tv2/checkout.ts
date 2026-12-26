namespace TV2Client {
  export async function checkout(ctx: Context) {
    native(ctx);
    window.clearInterval(ctx.clock);
    const orders = await api<Order[]>('/orders');
    const order = orders.find(o => o.id === ctx.params.get('order'));
    if (!order) {
      const tools = ctx.root.querySelector('.tv2-native-tools')!;
      while (tools.nextSibling) tools.nextSibling.remove();
      tools.insertAdjacentHTML(
        'afterend',
        '<p>Chọn đơn đang giữ ghế hoặc bắt đầu đặt vé.</p><a href="trang-chu.html#phim">Chọn phim ngay</a>' +
          orders.filter(o => o.status === 'CHO_THANH_TOAN' && Date.parse(o.deadline) > Date.now())
            .map(o => `<a class="tv2-resume" href="?order=${o.id}">${safe(o.code)} · ${safe(o.film)} · ${money(o.amount)}</a>`).join('')
      );
      document.querySelector('footer:has([data-payment-confirm])')?.setAttribute('hidden', '');
      return;
    }

    const seatLabels = order.tickets.length ? order.tickets.map(t => t.seat) : order.seats;
    filmDetails(order, seatLabels);
    const fields = {
      code: order.code,
      seats: seatLabels.join(', '),
      ticketCodes: order.tickets.map(t => t.code).join(', '),
      amount: money(order.amount),
      fare: money(order.fare),
      fareLabel: 'Vé xem phim (' + order.seats.length + ' ghế)'
    };
    for (const [key, text] of Object.entries(fields)) value('[data-tv2-field="' + key + '"]', text);
    value('#sum-snack', money(order.snacks));
    value('#sum-disc', '−' + money(order.discount));
    const discount = ctx.root.querySelector('#sum-disc-row');
    if (discount) discount.classList.toggle('hidden', !order.discount);
    const qr = order.tickets.some(t => t.canScan);
    const qrImg = ctx.root.querySelector<HTMLImageElement>('#ticket-qr');
    if (qrImg && qr) {
      qrImg.src = '/api/tv2/qr?order=' + encodeURIComponent(order.id);
      qrImg.hidden = false;
    }
    if (qrImg && !qr) qrImg.parentElement!.hidden = true;

    const method = ctx.root.querySelector<HTMLSelectElement>('[data-method]')!;
    method.innerHTML = option('MOMO', 'Ví MoMo · 1.000.000đ') + option('ZALOPAY', 'Ví ZaloPay · 30.000đ');
    if (order.payment_method === 'ZALOPAY') method.value = 'ZALOPAY';
    const methodLabel = () => method.value === 'ZALOPAY' ? 'Ví ZaloPay' : 'Ví MoMo';

    // UX-04: 1-tap Wallet Cards replace the redundant native <select data-method> visually while keeping it synced
    const methodHost = method.closest('label') || method;
    (methodHost as HTMLElement).hidden = true;
    let walletGrid = ctx.root.querySelector<HTMLElement>('.xt-wallet-grid');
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
      walletGrid?.querySelectorAll<HTMLButtonElement>('[data-wallet-pick]').forEach(btn => {
        const active = btn.dataset.walletPick === method.value;
        btn.classList.toggle('is-selected', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    };
    walletGrid?.querySelectorAll<HTMLButtonElement>('[data-wallet-pick]').forEach(btn => {
      btn.onclick = () => {
        if (method.disabled) return;
        method.value = btn.dataset.walletPick || 'MOMO';
        method.dispatchEvent(new Event('change'));
        syncWalletCards();
      };
    });
    syncWalletCards();
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('[data-payment-confirm]')];
    const waiting = ctx.root.querySelector<HTMLElement>('[data-payment-waiting]');
    const hold = document.getElementById('hold-chip')!;
    const timer = document.getElementById('hold-timer')!;
    const deadline = Date.parse(order.deadline);

    let state = order.status === 'DA_THANH_TOAN' && !order.refunds?.length
      ? 'success'
      : order.status === 'CHO_THANH_TOAN' && deadline > Date.now()
        ? 'pending'
        : 'expired';
    let busy = false;
    let attempt: string | undefined;

    const update = (next: string) => {
      state = next;
      const ui = (window as any).XiTrumUI;
      document.querySelectorAll<HTMLElement>('[data-state-panel],[data-action]').forEach(el => {
        const show = (el.dataset.statePanel || el.dataset.action) === state;
        el.hidden = !show;
        el.classList.toggle('hidden', !show);
        if (show) ui?.enter?.(el);
      });
      hold.hidden = !['pending', 'failed'].includes(state);
      value('[data-tv2-field="method"]', methodLabel());
      value(
        '#sum-status',
        state === 'success'
          ? 'Đã thanh toán'
          : state === 'expired'
            ? label(order.status === 'CHO_THANH_TOAN' ? 'HET_HAN' : order.status)
            : state === 'failed'
              ? 'Thanh toán thất bại'
              : 'Chờ thanh toán'
      );
    };

    const expired = ctx.root.querySelector<HTMLElement>('[data-state-panel="expired"]')!;
    if (order.refunds?.length || !['CHO_THANH_TOAN', 'HET_HAN', 'DA_THANH_TOAN'].includes(order.status)) {
      expired.innerHTML = `<h2>${label(order.status)}</h2>${refundLines(order.refunds)}<a href="ve-cua-toi.html">Xem Vé của tôi</a>`;
    }
    update(state);
    method.addEventListener('change', () => {
      attempt = undefined;
      value('[data-tv2-field="method"]', methodLabel());
    });
    value('[data-tv2-field="gatewayError"]', 'Số dư ví không đủ để thanh toán đơn.');
    for (const btn of document.querySelectorAll<HTMLElement>('[data-goto="pending"]')) {
      btn.addEventListener('click', event => {
        event.preventDefault();
        if (Date.now() < deadline) update('pending');
      });
    }
    if (!ctx.session.demo) {
      buttons.forEach(button => { button.disabled = true; });
      if (state === 'pending') message(ctx, 'Cổng thanh toán chưa được cấu hình.', true);
    }

    const tick = () => {
      const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      timer.textContent = String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
      if (!seconds && !busy) {
        window.clearInterval(ctx.clock);
        if (state === 'pending' || state === 'failed') update('expired');
      }
    };
    if (state === 'pending') {
      ctx.clock = window.setInterval(tick, 1000);
      tick();
    }

    for (const button of buttons) {
      button.addEventListener('click', async () => {
        if (busy || !ctx.session.demo || state !== 'pending') return;
        if (Date.now() >= deadline) { update('expired'); return; }
        busy = true;
        method.disabled = true;
        message(ctx, '');
        waiting?.classList.remove('hidden');
        attempt ||= crypto.randomUUID();
        const ui = (window as any).XiTrumUI;
        try {
          const runPay = () => api<{ result: string }>('/payment/pay', {
            order: order.id,
            method: method.value,
            attempt
          });
          const { result } = ui?.withButtonFeedback
            ? await ui.withButtonFeedback(button, runPay, { minDelay: 420, loadingText: 'Đang thanh toán...' })
            : await runPay();
          attempt = undefined;
          if (result === 'FAILED') {
            update('failed');
            ui?.toast?.('Thanh toán thất bại. Kiểm tra lại số dư ví.', 'error');
          } else if (result === 'HET_GIO_GIU_GHE') {
            update('expired');
            ui?.toast?.('Đơn đã hết thời gian giữ ghế.', 'warning');
          } else if (result === 'CONFIRMED' || result === 'LATE_REFUND') {
            ui?.toast?.('Thanh toán thành công! Vé QR đã được phát hành.', 'success');
            await checkout(ctx);
          } else {
            message(ctx, 'Giao dịch đã được ghi nhận để kiểm tra. Kết quả: ' + result, true);
          }
        } catch (error) {
          message(ctx, (error as Error).message, true);
        } finally {
          busy = false;
          method.disabled = false;
          waiting?.classList.add('hidden');
        }
      });
    }
  }
}
