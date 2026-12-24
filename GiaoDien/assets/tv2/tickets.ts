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
    const filtered = orders.filter(o => group(o) === ctx.ticketFilter);
    const tabsByGroup = { current: 'upcoming', history: 'watched', closed: 'cancelled' };
    const pref = ctx.mobile ? 'm-' : '';
    for (const [grp, key] of Object.entries(tabsByGroup)) {
      const btn = ctx.root.querySelector<HTMLElement>('#' + pref + 'tab-' + key)!;
      const panel = ctx.root.querySelector<HTMLElement>('#' + pref + 'panel-' + key)!;
      btn.dataset.tickets = grp;
      btn.setAttribute('aria-pressed', String(ctx.ticketFilter === grp));
      const visible = ctx.ticketFilter === grp;
      panel.hidden = !visible;
      panel.classList.toggle('hidden', !visible);
    }
    const target = ctx.root.querySelector<HTMLElement>('#' + pref + 'panel-' + tabsByGroup[ctx.ticketFilter as keyof typeof tabsByGroup])!;
    target.insertAdjacentHTML('beforebegin', policy(ctx) + '<dialog class="tv2-dialog" aria-labelledby="tv2-request-title" data-request-form></dialog>');
    target.innerHTML = `<div class="tv2-ticket-list">${filtered.map(o => {
      const canRequest = o.status === 'DA_THANH_TOAN' && o.screening_status !== 'DA_HUY' && !o.request &&
        o.tickets.every(t => t.status !== 'DA_SOAT') && Date.parse(o.starts) - Date.now() >= ctx.session.policy.minutes * 60000;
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

    for (const button of ctx.root.querySelectorAll<HTMLButtonElement>('[data-tickets]')) {
      button.addEventListener('click', () => {
        ctx.ticketFilter = button.dataset.tickets!;
        void ctx.render()
          .then(() => ctx.root.querySelector<HTMLButtonElement>('[data-tickets][aria-pressed=true]')?.focus())
          .catch(error => message(ctx, error.message, true));
      });
    }

    for (const button of ctx.root.querySelectorAll<HTMLButtonElement>('[data-request]')) {
      button.addEventListener('click', async () => {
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
            <div class="tv2-actions"><button class="${exchange ? '' : 'danger'}">Gửi yêu cầu</button><button type="button" class="secondary" data-close>Đóng</button></div></form>`;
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
      });
    }
  }
}
