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
    const normSlug = (v: string) =>
      String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const CANON_TITLE: Record<string, string> = {
      'bien-nien-su-hanh-tinh-cat': 'Dune: Hành Tinh Cát – Phần Hai',
      'dune-hanh-tinh-cat-phan-mot': 'Dune: Hành Tinh Cát (Phần Một)',
      'mua-dong-ha-noi-1946': 'Đào, Phở và Piano',
      'khu-vuon-den-long': 'Vùng Đất Linh Hồn',
      'lau-dai-di-dong-cua-howl': 'Lâu Đài Di Động Của Howl',
      'hang-xom-cua-toi-la-totoro': 'Hàng Xóm Của Tôi Là Totoro',
      'cong-chua-mononoke': 'Công Chúa Mononoke',
      'mat-ma-dem-mua': 'Người Dơi: Vạch Trần Sự Thật'
    };
    for (const item of screenings) {
      const k = normSlug(item.slug || item.film);
      if (CANON_TITLE[k]) item.film = CANON_TITLE[k];
    }

    const wantedScreening = ctx.params.get('screening');
    const wantedMovie = normSlug(ctx.params.get('movie') || '');
    const wantedDate = (ctx.params.get('date') || '').trim();
    const prior = readDraft();

    const todayKey = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date());

    const dayInfo = (iso: string) => {
      const d = new Date(iso);
      const key = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(d);
      const weekday = key === todayKey
        ? 'Hôm nay'
        : new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', weekday: 'short' }).format(d);
      const ddmm = new Intl.DateTimeFormat('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        day: '2-digit',
        month: '2-digit'
      }).format(d);
      const time = new Intl.DateTimeFormat('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).format(d);
      return { key, weekday, ddmm, time, label: `${weekday} · ${ddmm}` };
    };

    // Build distinct movie list so user selects 1. Movie -> 2. Date -> 3. Showtime
    const moviesBySlug = new Map<string, string>();
    for (const item of screenings) {
      const s = normSlug(item.slug || item.film);
      if (!moviesBySlug.has(s)) moviesBySlug.set(s, item.film);
    }

    let initialMovie = '';
    let initialDate = '';
    if (wantedScreening) {
      const matched = screenings.find(item => String(item.id) === String(wantedScreening));
      if (matched) {
        initialMovie = normSlug(matched.slug || matched.film);
        initialDate = dayInfo(matched.starts).key;
      }
    }
    if (!initialMovie && wantedMovie && moviesBySlug.has(wantedMovie)) {
      initialMovie = wantedMovie;
    }
    if (!initialMovie && prior?.screening.id) {
      const matchedPrior = screenings.find(item => String(item.id) === String(prior.screening.id));
      if (matchedPrior) {
        initialMovie = normSlug(matchedPrior.slug || matchedPrior.film);
        if (!initialDate) initialDate = dayInfo(matchedPrior.starts).key;
      }
    }
    if (!initialMovie) {
      initialMovie = Array.from(moviesBySlug.keys())[0] || '';
    }
    if (!initialDate && wantedDate) {
      initialDate = wantedDate;
    }

    const filterForMovie = (movieSlug: string) => {
      const list = movieSlug ? screenings.filter(item => normSlug(item.slug || item.film) === movieSlug) : screenings;
      return list.length ? list : screenings;
    };

    const datesForMovie = (movieSlug: string) => {
      const list = filterForMovie(movieSlug);
      const map = new Map<string, { key: string; weekday: string; ddmm: string; label: string; count: number }>();
      for (const item of list) {
        const info = dayInfo(item.starts);
        const existing = map.get(info.key);
        if (existing) existing.count += 1;
        else map.set(info.key, { key: info.key, weekday: info.weekday, ddmm: info.ddmm, label: info.label, count: 1 });
      }
      return Array.from(map.values()).sort((a, b) => a.key.localeCompare(b.key));
    };

    const filterForMovieAndDate = (movieSlug: string, dateKey: string) => {
      const byMovie = filterForMovie(movieSlug);
      if (!dateKey) return byMovie;
      const byDate = byMovie.filter(item => dayInfo(item.starts).key === dateKey);
      return byDate.length ? byDate : byMovie;
    };

    const screeningChoices = (rows: Screening[]) =>
      rows.map(s => {
        const info = dayInfo(s.starts);
        return option(s.id, [info.time, s.cinema, s.room, info.ddmm].join(' · '));
      }).join('');

    const pickerHost = ctx.root.querySelector<HTMLElement>('[data-booking-picker]')
      || select.closest<HTMLElement>('.tv2-screening-picker')
      || select.parentElement;

    let movieSelect = ctx.root.querySelector<HTMLSelectElement>('[data-movie-filter]');
    let datePillsHost = ctx.root.querySelector<HTMLElement>('[data-date-pills]');
    let timeChipsHost = ctx.root.querySelector<HTMLElement>('[data-showtime-chips]');

    if (pickerHost && !movieSelect) {
      pickerHost.classList.add('tv2-booking-steps');

      const movieWrap = document.createElement('label');
      movieWrap.className = 'tv2-native-input tv2-step-select';
      movieWrap.innerHTML = '<span class="tv2-step-label"><span class="tv2-step-badge" aria-hidden="true">1</span> Chọn phim</span>';
      movieSelect = document.createElement('select');
      movieSelect.dataset.movieFilter = 'true';
      movieSelect.className = select.className;
      movieWrap.appendChild(movieSelect);

      const dateGroup = document.createElement('div');
      dateGroup.className = 'tv2-step-group';
      dateGroup.innerHTML = '<span class="tv2-step-label"><span class="tv2-step-badge" aria-hidden="true">2</span> Chọn ngày chiếu</span>';
      datePillsHost = document.createElement('div');
      datePillsHost.className = 'tv2-date-pills';
      datePillsHost.dataset.datePills = 'true';
      datePillsHost.setAttribute('role', 'group');
      datePillsHost.setAttribute('aria-label', 'Chọn ngày chiếu');
      dateGroup.appendChild(datePillsHost);

      const timeChipsWrap = document.createElement('div');
      timeChipsWrap.className = 'tv2-time-chips';
      timeChipsWrap.dataset.showtimeChips = 'true';
      timeChipsWrap.setAttribute('role', 'group');
      timeChipsWrap.setAttribute('aria-label', 'Chọn khung giờ chiếu');
      timeChipsHost = timeChipsWrap;

      pickerHost.insertBefore(dateGroup, pickerHost.firstChild);
      pickerHost.insertBefore(movieWrap, pickerHost.firstChild);
      pickerHost.appendChild(timeChipsWrap);
    }

    if (movieSelect) {
      movieSelect.innerHTML = Array.from(moviesBySlug.entries())
        .map(([slug, title]) => `<option value="${safe(slug)}">${safe(title)}</option>`)
        .join('');
      if (initialMovie) movieSelect.value = initialMovie;
    }

    let selectedDateKey = initialDate;
    let currentSeats: Seat[] = [];
    let version = 0;

    function renderTimeChips(list: Screening[]) {
      if (!timeChipsHost) return;
      timeChipsHost.innerHTML = list.map(s => {
        const info = dayInfo(s.starts);
        const active = String(s.id) === String(select.value);
        return `<button type="button" class="tv2-time-chip${active ? ' is-active' : ''}" data-time-pick="${safe(s.id)}" aria-pressed="${active}">
          <span class="tv2-time-chip__hour">${safe(info.time)}</span>
          <span class="tv2-time-chip__meta">${safe(s.cinema)} · ${safe(s.room)}</span>
        </button>`;
      }).join('');
      timeChipsHost.querySelectorAll<HTMLButtonElement>('[data-time-pick]').forEach(btn => {
        btn.addEventListener('click', () => {
          const sid = btn.dataset.timePick || '';
          if (!sid || select.value === sid) return;
          select.value = sid;
          renderTimeChips(list);
          void loadSeats();
        });
      });
    }

    function renderDatePills(movieSlug: string, preferredScreeningId?: string) {
      const days = datesForMovie(movieSlug);
      if (!days.some(d => d.key === selectedDateKey)) {
        selectedDateKey = days[0]?.key || '';
      }
      if (datePillsHost) {
        datePillsHost.innerHTML = days.map(d => {
          const active = d.key === selectedDateKey;
          return `<button type="button" class="tv2-date-pill${active ? ' is-active' : ''}" data-date-pick="${safe(d.key)}" aria-pressed="${active}">
            <span class="tv2-date-pill__day">${safe(d.weekday)}</span>
            <strong class="tv2-date-pill__date">${safe(d.ddmm)}</strong>
            <span class="tv2-date-pill__count">${d.count} suất</span>
          </button>`;
        }).join('');
        datePillsHost.querySelectorAll<HTMLButtonElement>('[data-date-pick]').forEach(btn => {
          btn.addEventListener('click', () => {
            const nextDate = btn.dataset.datePick || '';
            if (!nextDate || nextDate === selectedDateKey) return;
            selectedDateKey = nextDate;
            renderDatePills(movieSlug);
            void loadSeats();
          });
        });
      }
      const list = filterForMovieAndDate(movieSlug, selectedDateKey);
      select.innerHTML = screeningChoices(list);
      if (preferredScreeningId && list.some(item => String(item.id) === String(preferredScreeningId))) {
        select.value = String(preferredScreeningId);
      } else if (list.length) {
        select.value = String(list[0].id);
      }
      renderTimeChips(list);
    }

    const preferredInitialScreening =
      wantedScreening || (!wantedMovie && !wantedDate ? prior?.screening.id : undefined);
    renderDatePills(initialMovie, preferredInitialScreening);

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
      value('#seat-count', (selected.length > 0 && selected.length < 10 ? '0' : '') + selected.length + ' ghế');
      const ui = (window as any).XiTrumUI;
      document.querySelectorAll<HTMLElement>('#total-price,#m-total-price,#seat-count').forEach(el => ui?.pulse?.(el));
      value(
        '#m-seat-summary',
        selected.length > 8
          ? 'Mỗi đơn chọn tối đa 8 ghế.'
          : selected.length
            ? selected.map(seat => seat.label).join(', ')
            : 'Chưa chọn ghế'
      );
      const desktopList = document.getElementById('selected-seats-list');
      if (desktopList) {
        if (selected.length > 8) {
          desktopList.innerHTML = '<span class="tv2-seat-pill tv2-seat-pill--error">Mỗi đơn chọn tối đa 8 ghế.</span>';
        } else if (!selected.length) {
          desktopList.innerHTML = '<span class="tv2-seat-empty">Chưa chọn ghế nào</span>';
        } else {
          desktopList.innerHTML = selected.map(seat => {
            const tag = seat.type === 'VIP' ? ' (VIP)' : seat.type === 'SWEETBOX' ? ' (Đôi)' : '';
            return `<span class="tv2-seat-pill">${safe(seat.label + tag)}</span>`;
          }).join('');
        }
      }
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
        const fmtK = (price: number | string | null | undefined) => Number(price) > 0 ? Math.round(Number(price) / 1000) + 'k' : '';
        const stdSample = seats.find(seat => seat.type !== 'VIP' && seat.type !== 'SWEETBOX' && Number(seat.price) > 0);
        const vipSample = seats.find(seat => seat.type === 'VIP' && Number(seat.price) > 0);
        const sbSample = seats.find(seat => seat.type === 'SWEETBOX' && Number(seat.price) > 0);
        const sbPrice = sbSample
          ? Number(sbSample.price) + Number((sbSample.pairId ? seatsById.get(sbSample.pairId)?.price : 0) ?? 0)
          : 0;
        const stdLabel = stdSample && fmtK(stdSample.price) ? `Ghế thường (${fmtK(stdSample.price)})` : 'Ghế thường';
        const vipLabel = vipSample && fmtK(vipSample.price) ? `Ghế VIP (${fmtK(vipSample.price)})` : 'Ghế VIP';
        const sbLabel = sbPrice > 0 ? `Sweetbox (${fmtK(sbPrice)})` : 'Sweetbox';
        const screenTitle = `MÀN HÌNH • ${screening.cinema.toUpperCase()} • ${screening.room.toUpperCase()}`;
        seatPanel.innerHTML = `<legend class="sr-only">Chọn ghế người lớn</legend>
          <div class="tv2-screen-wrap">
            <div class="tv2-screen-bar" aria-hidden="true"></div>
            <span class="tv2-screen-label">${safe(screenTitle)}</span>
          </div>
          <div class="tv2-seat-scroll"><div class="tv2-seats" style="--seat-columns:${columns}">
            ${Array.from(rows.entries()).map(([rowName, items]) => {
              const rowType = items.every(s => s.type === 'SWEETBOX')
                ? 'SWEETBOX'
                : items.some(s => s.type === 'VIP')
                  ? 'VIP'
                  : 'STANDARD';
              return `<div class="tv2-seat-row-wrap" data-row-type="${rowType}">
                <span class="tv2-row-label" aria-hidden="true">${safe(rowName)}</span>
                <div class="tv2-seat-row">
                  ${items.map(seat => {
                    const pair = seat.type === 'SWEETBOX' && seat.pairId ? seatsById.get(seat.pairId) : undefined;
                    const joined = pair?.type === 'SWEETBOX' && pair.pairId === seat.id && pair.row === seat.row && Math.abs(pair.number - seat.number) === 1 ? pair : undefined;
                    if (joined && seat.number > joined.number) return '';
                    const available = seat.available && (seat.type !== 'SWEETBOX' || joined?.available === true);
                    const code = joined ? seat.label + '–' + joined.label : seat.label;
                    const category = seat.type === 'VIP' ? 'VIP' : seat.type === 'SWEETBOX' ? 'Sweetbox' : 'Ghế thường';
                    const description = [code, category, available ? money(Number(seat.price) + Number(joined?.price ?? 0)) : 'Đã đặt'].join(' · ');
                    return `<label class="tv2-seat" data-seat-type="${safe(seat.type)}" title="${safe(description)}"
                      style="grid-column:${seat.number}${joined ? ' / span 2' : ''}">
                      <input name="seats" type="checkbox" value="${seat.id}" ${joined ? `data-pair="${joined.id}"` : ''}
                        aria-label="${safe(description)}" ${available ? '' : 'disabled'}>
                      <span aria-hidden="true">${safe(code)}</span></label>`;
                  }).join('')}
                </div>
              </div>`;
            }).join('')}
          </div></div>
          <div class="tv2-seat-key">
            <span class="std">${stdLabel}</span>
            ${seats.some(seat => seat.type === 'VIP') ? `<span class="vip">${vipLabel}</span>` : ''}
            ${seats.some(seat => seat.type === 'SWEETBOX') ? `<span class="pair">${sbLabel}</span>` : ''}
            <span class="selected">Đang chọn</span>
            <span class="booked">Đã đặt</span>
          </div>`;
        if (requested === 1 && prior?.screening.id === screening.id) {
          const saved = new Set(prior.seats.map(seat => seat.id));
          for (const input of seatPanel.querySelectorAll<HTMLInputElement>('input:not(:disabled)')) {
            input.checked = saved.has(Number(input.value));
          }
        }
        seatPanel.disabled = false;
        (window as any).XiTrumUI?.enter?.(seatPanel);
        updateSelection();
        if (!seats.some(seat => seat.available)) message(ctx, 'Suất này đã hết ghế trống.', true);
      } catch (err) {
        if (requested === version) message(ctx, (err as Error).message, true);
      }
    }

    seatPanel.addEventListener('change', updateSelection);
    if (movieSelect) {
      movieSelect.addEventListener('change', () => {
        renderDatePills(movieSelect!.value);
        void loadSeats();
      });
    }
    select.addEventListener('change', () => {
      const movieSlug = movieSelect ? movieSelect.value : initialMovie;
      renderTimeChips(filterForMovieAndDate(movieSlug, selectedDateKey));
      void loadSeats();
    });
    reserve.addEventListener('click', event => {
      event.preventDefault();
      const screening = screenings.find(item => item.id === select.value);
      if (!screening || reserve.getAttribute('aria-disabled') === 'true') return;
      const checked = new Set(selectedIds());
      sessionStorage.setItem(draftKey, JSON.stringify({ screening, seats: currentSeats.filter(seat => checked.has(seat.id)) }));
      const ui = (window as any).XiTrumUI;
      if (ui?.navigate) ui.navigate('combo.html');
      else location.assign('combo.html');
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
      const ui = (window as any).XiTrumUI;
      document.querySelectorAll<HTMLElement>('#grand-total,#m-grand-total').forEach(el => ui?.pulse?.(el));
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
      const ui = (window as any).XiTrumUI;
      try {
        const runCreate = () => api<{ id: string }>('/orders', {
          screening: screening.id,
          seats: seats.map(seat => seat.id),
          products: selected(),
          promo: promo.value.trim().toUpperCase(),
          mobile: ctx.mobile
        });
        const order = ui?.withButtonFeedback
          ? await ui.withButtonFeedback(button, runCreate, { minDelay: 320, loadingText: 'Đang giữ ghế...' })
          : await runCreate();
        sessionStorage.removeItem(draftKey);
        if (ui?.navigate) ui.navigate('thanh-toan.html?order=' + encodeURIComponent(order.id));
        else location.assign('thanh-toan.html?order=' + encodeURIComponent(order.id));
      } catch (error) {
        message(ctx, (error as Error).message, true);
        setAvailable(button, true);
      }
    });
    refresh();
  }
}
