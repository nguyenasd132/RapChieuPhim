namespace TV2Client {
  export async function tickets(ctx: Context) {
    const orders = await api<Order[]>('/orders');
    const now = Date.now();
    const group = (o: Order) => {
      if (o.screening_status === 'DA_HUY' || ['DA_HUY', 'DA_HOAN_TIEN', 'HET_HAN'].includes(o.status)
          || o.refunds?.length || (o.status === 'CHO_THANH_TOAN' && Date.parse(o.deadline) <= now)) return 'closed';
      if ((o.tickets.length > 0 && o.tickets.every(t => t.status === 'DA_SOAT')) ||
          (Date.parse(o.starts) <= now && !o.tickets.some(t => t.canScan))) return 'history';
      return 'current';
    };
    native(ctx);

    const counts = {
      current: orders.filter(o => group(o) === 'current').length,
      history: orders.filter(o => group(o) === 'history').length,
      closed: orders.filter(o => group(o) === 'closed').length
    };
    const upcomingCountEl = ctx.root.querySelector<HTMLElement>('[data-upcoming-count]');
    if (upcomingCountEl) {
      upcomingCountEl.textContent = (counts.current < 10 ? '0' : '') + counts.current + ' vé';
    }
    const mobileSubEl = ctx.root.querySelector<HTMLElement>('[data-mobile-ticket-sub]');
    if (mobileSubEl) {
      mobileSubEl.textContent = `${ctx.session.name} • ${counts.current} vé sắp chiếu`;
    }

    const filtered = orders.filter(o => group(o) === ctx.ticketFilter);
    const tabsByGroup = { current: 'upcoming', history: 'watched', closed: 'cancelled' } as const;
    const tabLabels = {
      current: `Sắp chiếu (${counts.current})`,
      history: `Đã xem (${counts.history})`,
      closed: `Đã huỷ (${counts.closed})`
    };
    const pref = ctx.mobile ? 'm-' : '';
    for (const [grp, key] of Object.entries(tabsByGroup)) {
      const btn = ctx.root.querySelector<HTMLElement>('#' + pref + 'tab-' + key);
      const panel = ctx.root.querySelector<HTMLElement>('#' + pref + 'panel-' + key);
      if (!btn || !panel) continue;
      btn.dataset.tickets = grp;
      const visible = ctx.ticketFilter === grp;
      btn.setAttribute('aria-pressed', String(visible));
      btn.setAttribute('aria-selected', String(visible));
      btn.classList.toggle('border-light-primary', visible);
      btn.classList.toggle('text-light-primary', visible);
      btn.classList.toggle('border-transparent', !visible);
      btn.classList.toggle('text-light-on-surface-variant', !visible);
      const labelSpan = btn.querySelector('span');
      if (labelSpan) labelSpan.textContent = tabLabels[grp as keyof typeof tabLabels];
      else btn.textContent = tabLabels[grp as keyof typeof tabLabels];
      panel.hidden = !visible;
      panel.classList.toggle('hidden', !visible);
      if (visible) (window as any).XiTrumUI?.enter?.(panel);
    }

    const target = ctx.root.querySelector<HTMLElement>('#' + pref + 'panel-' + tabsByGroup[ctx.ticketFilter as keyof typeof tabsByGroup])!;
    target.insertAdjacentHTML('beforebegin', policy(ctx) + '<dialog class="tv2-dialog" aria-labelledby="tv2-request-title" data-request-form></dialog>');

    const canRequestOrder = (o: Order) =>
      o.status === 'DA_THANH_TOAN' && o.screening_status !== 'DA_HUY' && !o.request &&
      o.tickets.every(t => t.status !== 'DA_SOAT') && Date.parse(o.starts) - Date.now() >= ctx.session.policy.minutes * 60000;

    const orderState = (o: Order) =>
      o.status === 'CHO_THANH_TOAN' && Date.parse(o.deadline) <= now ? 'HET_HAN' : o.status;

    const renderOrderMeta = (o: Order) => {
      const seatList = o.tickets.length ? o.tickets.map(t => t.seat) : (o.seats || []);
      const state = orderState(o);
      const reqBlock = o.request
        ? `<div class="tv2-request-note"><strong>Yêu cầu ${label(o.request.type).toLowerCase()}</strong> · ${chip(o.request.status)}${o.request.note ? `<span>${safe(o.request.note)}</span>` : ''}${o.request.type === 'DOI_SUAT' && o.request.status === 'DA_DUYET' ? '<span>Đã duyệt yêu cầu. Vé mới chưa được phát hành.</span>' : ''}</div>`
        : '';
      return { seatList, state, reqBlock };
    };

    if (ctx.mobile) {
      target.innerHTML = `<div class="tv2-ticket-list">${filtered.map(o => {
        const canRequest = canRequestOrder(o);
        const { seatList, state, reqBlock } = renderOrderMeta(o);
        const canScanOrder = o.tickets.some(t => t.canScan);
        const items = o.tickets.map(t => `<li><div class="tv2-ticket-seat">${icon('event_seat')} <strong>${safe(t.seat)}</strong>
          <span class="tv2-mono">${safe(t.code)}</span> ${chip(t.status)}</div></li>`).join('');
        const orderQr = canScanOrder
          ? `<details class="tv2-qr"><summary>${icon('qr_code_2')} Xem mã QR vào rạp${seatList.length > 1 ? ` (dùng chung ${seatList.length} ghế)` : ''}</summary><img loading="lazy" width="220" height="220"
              src="/api/tv2/qr?order=${encodeURIComponent(o.id)}" alt="Mã QR hóa đơn ${safe(o.code)}"></details>`
          : '';
        return `<article class="tv2-card tv2-ticket"><div class="tv2-film">${poster(o.poster)}<div>
          <span class="tv2-mono tv2-code">${safe(o.code)}</span><h2>${safe(o.film)}</h2>
          <p class="tv2-meta">${icon('location_on')} ${safe(o.cinema)} · ${safe(o.room)}</p><p class="tv2-meta tv2-mono">${icon('schedule')} ${date(o.starts)}</p>
          </div><div class="tv2-ticket-total">${chip(state)}<strong class="tv2-mono">${money(o.amount)}</strong></div></div>
          ${items ? `<ul class="tv2-ticket-items">${items}</ul>` : ''}
          ${orderQr}
          ${refundLines(o.refunds)}${reqBlock}
          <div class="tv2-actions">
          ${o.status === 'CHO_THANH_TOAN' && Date.parse(o.deadline) > Date.now() ? `<a class="tv2-button" href="thanh-toan.html?order=${o.id}">Thanh toán</a>` : ''}
          ${canRequest ? `<button type="button" class="tv2-button secondary" data-request="${o.id}" data-kind="DOI_SUAT">Đổi suất</button>
            <button type="button" class="tv2-button danger" data-request="${o.id}" data-kind="HUY_VE">Yêu cầu hủy vé</button>` : ''}
          <a class="tv2-link-muted" href="khieu-nai.html?order=${o.id}">Gửi khiếu nại</a></div></article>`;
      }).join('') || '<div class="tv2-card tv2-empty"><p>Chưa có vé trong mục này.</p><a class="tv2-button" href="trang-chu.html#phim">Chọn phim ngay</a></div>'}</div>`;
    } else {
      let activeId = filtered[0]?.id || '';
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
          return `<article class="tv2-stitch-ticket${isSelected ? ' is-active' : ''}" data-select-order="${safe(o.id)}">
            <div class="tv2-stitch-ticket__body">
              <div class="tv2-stitch-ticket__top">
                ${poster(o.poster)}
                <div class="tv2-stitch-ticket__info">
                  <div class="tv2-stitch-ticket__badges">
                    <span class="tv2-badge-room">${safe(o.room)}</span>
                    ${chip(state)}
                  </div>
                  <h2>${safe(o.film)}</h2>
                  <div class="tv2-stitch-ticket__meta">
                    <span>${icon('schedule')} <span class="tv2-mono">${date(o.starts)}</span></span>
                    <span>${icon('location_on')} ${safe(o.cinema)} · ${safe(o.room)}</span>
                    <span>${icon('event_seat')} <strong class="tv2-mono">Ghế: ${safe(seatText)}</strong></span>
                    <span>${icon('payments')} <strong class="tv2-mono tv2-price-accent">${money(o.amount)}</strong></span>
                  </div>
                </div>
              </div>
              ${refundLines(o.refunds)}${reqBlock}
              <div class="tv2-stitch-ticket__foot">
                <span class="tv2-mono tv2-code">Mã đặt vé: ${safe(o.code)}</span>
                <div class="tv2-actions">
                  ${o.status === 'CHO_THANH_TOAN' && Date.parse(o.deadline) > Date.now() ? `<a class="tv2-button" href="thanh-toan.html?order=${o.id}">Thanh toán</a>` : ''}
                  ${canRequest ? `<button type="button" class="tv2-button secondary" data-request="${o.id}" data-kind="DOI_SUAT">Đổi suất</button>
                    <button type="button" class="tv2-button danger" data-request="${o.id}" data-kind="HUY_VE">Hủy vé</button>` : ''}
                  <a class="tv2-link-muted" href="khieu-nai.html?order=${o.id}">Khiếu nại</a>
                  <button type="button" class="tv2-button ${isSelected ? '' : 'secondary'}" data-pick-qr="${safe(o.id)}">
                    ${icon('qr_code_2')} ${isSelected ? 'Đang xem QR' : (scanTicket ? 'Xem mã QR' : 'Xem chi tiết')}
                  </button>
                </div>
              </div>
            </div>
            <div class="tv2-stitch-ticket__perf" aria-hidden="true"><span></span><i></i><span></span></div>
            <div class="tv2-stitch-ticket__stub">
              <div class="tv2-stitch-ticket__stub-qr">
                ${scanTicket
                  ? `<img loading="lazy" src="/api/tv2/qr?order=${encodeURIComponent(o.id)}" alt="QR hóa đơn ${safe(o.code)}">`
                  : `<span class="material-symbols-outlined" aria-hidden="true">qr_code_2</span>`}
              </div>
              <span class="tv2-mono">${safe(stubSeats)}</span>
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
              <strong class="tv2-mono">${safe(activeOrder.code)}</strong>
            </div>
            <span class="tv2-pass-card__badge">${canScanActive ? 'Sẵn sàng' : label(orderState(activeOrder))}</span>
          </div>
          <div class="tv2-pass-card__qr">
            ${canScanActive
              ? `<img src="/api/tv2/qr?order=${encodeURIComponent(activeOrder.id)}" alt="Mã QR hóa đơn ${safe(activeOrder.code)}">
                 <p>Đưa mã QR này tại cổng soát vé trước giờ chiếu 15 phút để vào phòng chiếu${activeSeats.length > 1 ? ` (dùng chung cho cả ${activeSeats.length} vé)` : ''}.</p>`
              : `<div class="tv2-pass-card__qr-empty">${icon('confirmation_number')}<p>Đơn hiện chưa có mã QR vào rạp (${label(orderState(activeOrder))}).</p></div>`}
          </div>
          <dl class="tv2-pass-card__details">
            <div><dt>Phim</dt><dd><strong>${safe(activeOrder.film)}</strong></dd></div>
            <div><dt>Cụm rạp</dt><dd>${safe(activeOrder.cinema)}</dd></div>
            <div><dt>Phòng chiếu</dt><dd>${safe(activeOrder.room)}</dd></div>
            <div><dt>Suất chiếu</dt><dd class="tv2-mono">${date(activeOrder.starts)}</dd></div>
            <div><dt>Ghế đã đặt</dt><dd class="tv2-mono">${safe(activeSeats.join(', ') || '—')} (${activeSeats.length} vé)</dd></div>
            <div><dt>Mã hóa đơn</dt><dd class="tv2-mono" data-pass-code-label>${safe(activeOrder.code)}</dd></div>
            <div class="tv2-pass-card__total"><dt>Tổng thanh toán</dt><dd class="tv2-mono">${money(activeOrder.amount)}</dd></div>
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

        for (const btn of target.querySelectorAll<HTMLButtonElement>('[data-pick-qr]')) {
          btn.addEventListener('click', () => {
            activeId = btn.dataset.pickQr!;
            renderDesktop();
          });
        }
        bindRequestButtons();
      };

      const bindRequestButtons = () => {
        for (const button of target.querySelectorAll<HTMLButtonElement>('[data-request]')) {
          button.addEventListener('click', () => { void openRequestDialog(button); });
        }
      };

      renderDesktop();
    }

    async function openRequestDialog(button: HTMLButtonElement) {
      try {
        const order = button.dataset.request!;
        const type = button.dataset.kind!;
        const exchange = type === 'DOI_SUAT';
        const screenings = exchange ? await api<Screening[]>('/screenings?exchange=' + encodeURIComponent(order)) : [];
        if (exchange && !screenings.length) return message(ctx, 'Chưa có suất phù hợp.', true);
        const panel = ctx.root.querySelector<HTMLDialogElement>('[data-request-form]')!;
        panel.innerHTML = `<form class="tv2-form"><h2 id="tv2-request-title">${exchange ? 'Yêu cầu đổi suất' : 'Yêu cầu hủy vé'}</h2>
          ${exchange ? `<label>Suất muốn đổi <select name="target">${choices(screenings)}</select></label>` : policy(ctx)}
          <label>Lý do <textarea name="reason" maxlength="255" required></textarea></label>
          <p class="tv2-dialog-error" hidden role="alert"></p>
          <div class="tv2-actions"><button class="tv2-button ${exchange ? '' : 'danger'}">Gửi yêu cầu</button><button type="button" class="tv2-button secondary" data-close>Đóng</button></div></form>`;
        panel.querySelector('[data-close]')!.addEventListener('click', () => panel.close());
        panel.addEventListener('close', () => button.focus(), { once: true });
        action(ctx, panel.querySelector('form')!, async f => {
          try {
            await api('/requests', { order, type, target: f.get('target'), reason: f.get('reason') });
          } catch (error) {
            const feedback = panel.querySelector<HTMLElement>('.tv2-dialog-error')!;
            feedback.textContent = (error as Error).message;
            feedback.hidden = false;
            return;
          }
          panel.close();
          await ctx.render();
          message(ctx, 'Đã gửi yêu cầu cho quản lý rạp.');
        });
        panel.showModal();
        panel.querySelector('textarea')!.focus();
      } catch (err) {
        message(ctx, (err as Error).message, true);
      }
    }

    if (ctx.mobile) {
      for (const button of ctx.root.querySelectorAll<HTMLButtonElement>('[data-request]')) {
        button.addEventListener('click', () => { void openRequestDialog(button); });
      }
    }

    for (const button of ctx.root.querySelectorAll<HTMLButtonElement>('[data-tickets]')) {
      button.addEventListener('click', () => {
        ctx.ticketFilter = button.dataset.tickets!;
        void ctx.render()
          .then(() => ctx.root.querySelector<HTMLButtonElement>('[data-tickets][aria-pressed=true]')?.focus())
          .catch(error => message(ctx, error.message, true));
      });
    }
  }
}
