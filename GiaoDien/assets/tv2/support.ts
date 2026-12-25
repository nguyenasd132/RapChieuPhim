namespace TV2Client {
  export async function complaints(ctx: Context) {
    native(ctx);
    const [orders, history] = await Promise.all([api<Order[]>('/orders'), api<Complaint[]>('/complaints')]);
    const pref = ctx.mobile ? 'm-' : '';
    const form = ctx.root.querySelector<HTMLFormElement>('#' + pref + 'support-form')!;
    const order = form.querySelector<HTMLSelectElement>('#' + pref + 'ticket-select')!;
    const cinema = form.querySelector<HTMLSelectElement>('#' + pref + 'cinema-select')!;
    const type = form.querySelector<HTMLSelectElement>('[data-complaint-type]')!;
    const phone = form.querySelector<HTMLInputElement>('#' + pref + 'contact-phone')!;
    const title = form.querySelector<HTMLInputElement>('#' + pref + 'issue-subject')!;
    const details = form.querySelector<HTMLTextAreaElement>('#' + pref + 'issue-desc')!;

    const countBadge = ctx.root.querySelector<HTMLElement>('[data-complaints-count]');
    if (countBadge) countBadge.textContent = (history.length < 10 ? '0' : '') + history.length + ' yêu cầu';
    ctx.root.querySelector('#m-requests-list,#my-requests-list')!.innerHTML = history.map(c =>
      `<article class="tv2-card"><h3>${safe(c.title)}</h3>
        <p class="tv2-history-status"><span class="tv2-mono">${safe(c.code)}</span>${chip(c.status)}</p>
        ${c.reply ? `<p>${safe(c.reply)}</p>` : ''}</article>`
    ).join('') || '<p>Chưa có khiếu nại.</p>';

    if (!orders.length) {
      form.hidden = true;
      message(ctx, 'Bạn chưa có đơn để gửi khiếu nại.');
      return;
    }

    order.innerHTML = orders.map(o => option(o.id, o.code + ' · ' + o.film)).join('');
    if (orders.some(o => o.id === ctx.params.get('order'))) order.value = ctx.params.get('order')!;
    const updateCinema = () => { cinema.innerHTML = option('', orders.find(o => o.id === order.value)?.cinema || ''); };
    cinema.disabled = true;
    order.addEventListener('change', updateCinema);
    updateCinema();

    type.innerHTML = option('THANH_TOAN', 'Thanh toán') + option('HOAN_DOI_VE', 'Hoàn hoặc đổi vé') +
      option('PHONG_CHIEU', 'Phòng chiếu') + option('BAP_NUOC', 'Bắp nước') + option('KHAC', 'Khác');
    title.maxLength = 150;
    details.maxLength = 2000;
    phone.maxLength = 15;
    title.required = details.required = phone.required = true;

    action(ctx, form, async () => {
      const item = await api<{ code: string }>('/complaints', {
        order: order.value,
        type: type.value,
        title: title.value,
        details: details.value,
        phone: phone.value
      });
      await ctx.render();
      message(ctx, 'Đã gửi khiếu nại ' + item.code + '.');
    });
  }

  export async function management(ctx: Context) {
    native(ctx);
    const q = await api<{ requests: Review[]; refunds: Refund[]; complaints: Complaint[] }>('/manager/queue');
    const filters = ctx.root.querySelector('#queue-filters')!;
    const search = ctx.root.querySelector<HTMLInputElement>('#queue-search')!;
    const queue = ctx.root.querySelector('#queue-list')!;
    const detail = ctx.root.querySelector<HTMLElement>('[data-case-detail]')!;
    let selected = '';

    const items = [
      ...q.requests.map(r => ({ id: r.id, group: 'requests', title: labels[r.type] || r.type, code: r.code, status: r.status, note: r.reason, booking: r.booking, amount: r.amount, type: r.type })),
      ...q.refunds.map(r => ({ id: r.id, group: 'refunds', title: 'Hoàn tiền', code: 'Hoàn #' + r.id, status: r.status, note: labels[r.reason] || r.reason, booking: r.booking, amount: r.amount, type: r.reason })),
      ...q.complaints.map(r => ({ id: r.id, group: 'complaints', title: r.title, code: r.code, status: r.status, note: r.details, booking: '', amount: 0, type: r.reply || '' }))
    ];

    function draw() {
      const term = search.value.trim().toLocaleLowerCase('vi');
      const filtered = items.filter(i => i.group === ctx.queueFilter && [i.title, i.code, i.booking].some(v => v.toLocaleLowerCase('vi').includes(term)));
      const item = filtered.find(i => i.id === selected) || filtered[0];
      selected = item?.id || '';
      queue.innerHTML = filtered.map(i => `<article class="tv2-card">
        <button type="button" class="tv2-queue-item" aria-pressed="${i.id === selected}" data-case="${i.id}">
        <span>${safe(i.code)} · ${safe(i.title)}</span>${chip(i.status)}</button></article>`).join('') || '<p>Chưa có yêu cầu phù hợp.</p>';
      if (!item) {
        detail.innerHTML = '';
        return;
      }
      let form = '';
      if (item.group === 'requests' && item.status === 'CHO_DUYET') {
        form = `<form class="tv2-form">
          ${item.type === 'DOI_SUAT' ? '<p>Ghi nhận kết quả duyệt yêu cầu đổi suất.</p>' : ''}
          <label>Ghi chú <input name="note" maxlength="255"></label><div class="tv2-actions">
          <button class="tv2-button" name="approve" value="yes">Duyệt</button><button class="tv2-button" name="approve" value="no">Từ chối</button></div></form>`;
      }
      if (item.group === 'refunds' && ctx.session.demo && item.status !== 'DONE') {
        form = '<form><button class="tv2-button">Hoàn tiền</button></form>';
      }
      if (item.group === 'complaints' && ['CHO_XU_LY', 'DANG_XU_LY'].includes(item.status)) {
        form = `<form class="tv2-form">
          <label>Phản hồi <textarea name="reply" required maxlength="2000"></textarea></label>
          <button class="tv2-button">Gửi phản hồi</button></form>`;
      }
      detail.innerHTML = `<article class="tv2-card"><p>${safe(item.code)} · ${chip(item.status)}</p><h2>${safe(item.title)}</h2>
        ${item.booking ? `<p>Mã đặt chỗ ${safe(item.booking)} · ${money(item.amount)}</p>` : ''}<p>${safe(item.note)}</p>
        ${item.group === 'complaints' && item.type ? `<p>Phản hồi: ${safe(item.type)}</p>` : ''}${form}</article>`;

      const active = item;
      const editor = detail.querySelector('form');
      if (editor) {
        action(ctx, editor, async data => {
          if (active.group === 'requests') await api('/manager/requests', { request: active.id, approve: data.get('approve') === 'yes', note: data.get('note') });
          if (active.group === 'refunds') await api('/manager/demo-refund', { refund: active.id });
          if (active.group === 'complaints') await api('/manager/complaints', { complaint: active.id, reply: data.get('reply') });
          await ctx.render();
          message(ctx, 'Đã cập nhật kết quả.');
        });
      }
    }

    function updateFilters() {
      filters.innerHTML = tabs(
        [['requests', 'Yêu cầu hủy và đổi suất'], ['refunds', 'Khoản hoàn'], ['complaints', 'Khiếu nại']],
        ctx.queueFilter,
        'queue'
      );
    }

    filters.addEventListener('click', event => {
      const button = (event.target as Element).closest<HTMLButtonElement>('[data-queue]');
      if (button) {
        ctx.queueFilter = button.dataset.queue!;
        selected = '';
        updateFilters();
        draw();
      }
    });
    queue.addEventListener('click', event => {
      const button = (event.target as Element).closest<HTMLButtonElement>('[data-case]');
      if (button) {
        selected = button.dataset.case!;
        draw();
        queue.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
      }
    });
    search.addEventListener('input', draw);
    updateFilters();
    draw();
  }
}
