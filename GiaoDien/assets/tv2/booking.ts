namespace TV2Client {
  export async function seatSelection(ctx: Context) {
    native(ctx);
    const screenings = await api<Screening[]>('/screenings');
    const select = ctx.root.querySelector<HTMLSelectElement>('[data-screening]')!;
    const seatPanel = ctx.root.querySelector<HTMLFieldSetElement>('[data-seat-map]')!;
    const reserve = document.querySelector<HTMLElement>('[data-reserve]')!;
    setAvailable(reserve, false);
    if (!screenings.length) {
      message(ctx, 'Hiện không có suất mở bán.', true);
      return;
    }
    select.innerHTML = choices(screenings);
    const prior = readDraft();
    const wanted = ctx.params.get('screening') || prior?.screening.id;
    if (screenings.some(item => item.id === wanted)) select.value = wanted!;

    let currentSeats: Seat[] = [];
    let version = 0;

    function selectedIds() {
      const ids: number[] = [];
      for (const input of seatPanel.querySelectorAll<HTMLInputElement>('input:checked')) {
        ids.push(Number(input.value));
        if (input.dataset.pair) ids.push(Number(input.dataset.pair));
      }
      return ids;
    }

    function updateSelection() {
      const checked = new Set(selectedIds());
      const selected = currentSeats.filter(seat => checked.has(seat.id));
      value('#total-price,#m-total-price', money(selected.reduce((sum, seat) => sum + Number(seat.price), 0)));
      value('#seat-count', selected.length + ' ghế');
      value(
        '#selected-seats-list,#m-seat-summary',
        selected.length > 8
          ? 'Mỗi đơn chọn tối đa 8 ghế.'
          : selected.length
            ? selected.map(seat => seat.label).join(', ')
            : 'Chưa chọn ghế'
      );
      setAvailable(reserve, selected.length > 0 && selected.length <= 8);
    }

    async function loadSeats() {
      const requested = ++version;
      const screening = screenings.find(item => item.id === select.value);
      if (!screening) return;
      filmDetails(screening);
      currentSeats = [];
      updateSelection();
      seatPanel.disabled = true;
      seatPanel.innerHTML = '<legend>Chọn ghế</legend><p role="status">Đang tải sơ đồ ghế…</p>';
      try {
        const seats = await api<Seat[]>('/seats?map=1&screening=' + encodeURIComponent(select.value));
        if (requested !== version) return;
        currentSeats = seats;
        const seatsById = new Map(seats.map(seat => [seat.id, seat]));
        const rows = new Map<string, Seat[]>();
        for (const seat of seats) {
          if (!rows.has(seat.row)) rows.set(seat.row, []);
          rows.get(seat.row)!.push(seat);
        }
        const columns = Math.max(1, ...seats.map(seat => seat.number));
        seatPanel.innerHTML = `<legend>Chọn ghế người lớn</legend>
          <div class="tv2-seat-scroll"><div class="tv2-seats" style="--seat-columns:${columns}">
            <div class="tv2-screen">Màn hình</div>
            ${Array.from(rows.values()).map(items => `<div class="tv2-seat-row">
              ${items.map(seat => {
                const pair = seat.type === 'SWEETBOX' && seat.pairId ? seatsById.get(seat.pairId) : undefined;
                const joined = pair?.type === 'SWEETBOX' && pair.pairId === seat.id && pair.row === seat.row && Math.abs(pair.number - seat.number) === 1 ? pair : undefined;
                if (joined && seat.number > joined.number) return '';
                const available = seat.available && (seat.type !== 'SWEETBOX' || joined?.available === true);
                const code = joined ? seat.label + '–' + joined.label : seat.label;
                const category = seat.type === 'VIP' ? 'VIP' : seat.type === 'SWEETBOX' ? 'Ghế đôi' : 'Ghế thường';
                const description = [code, category, available ? money(Number(seat.price) + Number(joined?.price ?? 0)) : 'Không khả dụng'].join(' · ');
                return `<label class="tv2-seat" data-seat-type="${safe(seat.type)}" title="${safe(description)}"
                  style="grid-column:${seat.number}${joined ? ' / span 2' : ''}">
                  <input name="seats" type="checkbox" value="${seat.id}" ${joined ? `data-pair="${joined.id}"` : ''}
                    aria-label="${safe(description)}" ${available ? '' : 'disabled'}>
                  <span aria-hidden="true">${safe(code)}</span></label>`;
              }).join('')}</div>`).join('')}
          </div></div><div class="tv2-seat-key"><span>Ghế thường</span><span>Đang chọn</span><span>Không khả dụng</span>
            ${seats.some(seat => seat.type === 'VIP') ? '<span class="vip">VIP</span>' : ''}
            ${seats.some(seat => seat.type === 'SWEETBOX') ? '<span class="pair">Ghế đôi</span>' : ''}</div>`;
        if (requested === 1 && prior?.screening.id === screening.id) {
          const saved = new Set(prior.seats.map(seat => seat.id));
          for (const input of seatPanel.querySelectorAll<HTMLInputElement>('input:not(:disabled)')) {
            input.checked = saved.has(Number(input.value));
          }
        }
        seatPanel.disabled = false;
        updateSelection();
        if (!seats.some(seat => seat.available)) message(ctx, 'Suất này đã hết ghế trống.', true);
      } catch (err) {
        if (requested === version) message(ctx, (err as Error).message, true);
      }
    }

    seatPanel.addEventListener('change', updateSelection);
    select.addEventListener('change', () => { void loadSeats(); });
    reserve.addEventListener('click', event => {
      event.preventDefault();
      const screening = screenings.find(item => item.id === select.value);
      if (!screening || reserve.getAttribute('aria-disabled') === 'true') return;
      const checked = new Set(selectedIds());
      sessionStorage.setItem(draftKey, JSON.stringify({ screening, seats: currentSeats.filter(seat => checked.has(seat.id)) }));
      location.assign('combo.html');
    });
    await loadSeats();
  }

  export async function combo(ctx: Context) {
    native(ctx);
    const draft = readDraft();
    if (!draft?.seats.length) {
      location.replace('chon-ghe.html');
      return;
    }
    const { screening, seats } = draft;
    filmDetails(screening, seats.map(seat => seat.label));
    const fare = seats.reduce((sum, seat) => sum + Number(seat.price), 0);
    value('[data-tv2-field="fare"]', money(fare));
    value('[data-tv2-field="fareLabel"]', 'Vé xem phim (' + seats.length + ' ghế)');

    const catalog = await api<Product[]>('/products?screening=' + encodeURIComponent(screening.id));
    const container = ctx.root.querySelector<HTMLElement>('[data-products]')!;
    container.innerHTML = catalog.map(p => {
      const image = p.image?.match(/^combo\/([a-z0-9-]+\.(?:png|webp|jpg))$/)?.[1];
      return `<article class="tv2-card tv2-product">
        ${image ? `<img src="../assets/images/${image}" alt="" loading="lazy">` : icon('fastfood')}
        <div><h2>${safe(p.name)}</h2><p>${safe(p.description)}</p><strong>${money(p.price)}</strong>
        <label class="tv2-native-input">Số lượng <input data-product="${p.id}" type="number" min="0" max="10" step="1" value="0"></label>
        </div></article>`;
    }).join('') || '<p>Rạp chưa có bắp nước đang bán. Bạn có thể tiếp tục.</p>';

    const quantities = [...container.querySelectorAll<HTMLInputElement>('[data-product]')];
    const selected = () =>
      quantities.filter(input => Number(input.value) > 0).map(input => ({ id: Number(input.dataset.product), quantity: Number(input.value) }));
    const refresh = () => {
      const lines = selected().map(line => ({ ...line, product: catalog.find(p => p.id === line.id)! }));
      const total = lines.reduce((sum, line) => sum + line.quantity * line.product.price, 0);
      value('#grand-total,#m-grand-total', money(fare + total));
      value('#m-snack-summary', 'Tạm tính · ' + seats.length + ' ghế' + (lines.length ? ' · ' + lines.reduce((n, line) => n + line.quantity, 0) + ' món' : ''));
      const summary = ctx.root.querySelector('#snack-summary-list');
      if (summary) {
        summary.innerHTML = lines.map(line => `<p>${line.quantity} × ${safe(line.product.name)} · ${money(line.quantity * line.product.price)}</p>`).join('') || '<p>Chưa chọn bắp nước.</p>';
      }
    };

    container.addEventListener('input', refresh);
    ctx.root.querySelector('#clear-snacks-btn')?.addEventListener('click', () => {
      quantities.forEach(input => { input.value = '0'; });
      refresh();
    });
    const promo = ctx.root.querySelector<HTMLInputElement>('#d-promo-input,#m-promo-input')!;
    promo.maxLength = 50;
    ctx.root.querySelector('#d-apply-promo,#m-apply-promo')?.addEventListener('click', () => {
      promo.value = promo.value.trim().toUpperCase();
      message(ctx, promo.value ? 'Mã ' + promo.value + ' sẽ được kiểm tra khi giữ ghế.' : 'Nhập mã khuyến mãi để sử dụng.', !promo.value);
    });
    const button = document.querySelector<HTMLElement>('#pay-btn')!;
    button.addEventListener('click', async event => {
      event.preventDefault();
      if (button.getAttribute('aria-disabled') === 'true') return;
      if (quantities.some(input => !input.checkValidity())) {
        message(ctx, 'Số lượng mỗi món phải từ 0 đến 10.', true);
        return;
      }
      setAvailable(button, false);
      try {
        const order = await api<{ id: string }>('/orders', {
          screening: screening.id,
          seats: seats.map(seat => seat.id),
          products: selected(),
          promo: promo.value.trim().toUpperCase(),
          mobile: ctx.mobile
        });
        sessionStorage.removeItem(draftKey);
        location.assign('thanh-toan.html?order=' + encodeURIComponent(order.id));
      } catch (error) {
        message(ctx, (error as Error).message, true);
        setAvailable(button, true);
      }
    });
    refresh();
  }
}
