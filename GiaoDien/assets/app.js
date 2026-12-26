(function () {
  var core = window.XiTrumCore;
  if (!core) {
    throw new Error('XiTrumCore (assets/ui-core.js) must be loaded before assets/app.js');
  }

  var uiState = core.createInitialState();
  var lastTriggerEl = null;
  var backdropEl = null;
  var drawerEl = null;
  var searchModalEl = null;
  var searchInputEl = null;
  var toastRegion = null;

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
    });
  }

  function safeHref(href) {
    var trimmed = String(href || '').trim();
    if (/^(javascript|data|vbscript):/i.test(trimmed)) return '#';
    return trimmed || '#';
  }

  function slugify(text) {
    return core.normalizeText(text).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'phim';
  }

  // 1. Existing password visibility toggles
  document.querySelectorAll('[data-toggle-password]').forEach(function (btn) {
    var targetId = btn.getAttribute('data-toggle-password');
    var input = document.getElementById(targetId);
    if (!input) return;

    btn.addEventListener('click', function () {
      var isPassword = input.type === 'password';
      input.type = isPassword ? 'text' : 'password';
      var icon = btn.querySelector('.material-symbols-outlined');
      if (icon) {
        icon.textContent = isPassword ? 'visibility_off' : 'visibility';
      }
    });
  });

  // 2. Existing multi-step form switcher (e.g., Forgot Password flow)
  document.querySelectorAll('[data-step-container]').forEach(function (container) {
    var buttons = container.querySelectorAll('[data-step-btn]');
    var panels = container.querySelectorAll('[data-step-panel]');
    var activeClasses = ['bg-light-surface-container-lowest', 'text-light-primary', 'shadow-sm'];
    var inactiveClasses = ['text-light-on-surface-variant'];

    function showStep(step) {
      panels.forEach(function (panel) {
        var isActive = panel.getAttribute('data-step-panel') === String(step);
        panel.hidden = !isActive;
        panel.classList.toggle('hidden', !isActive);
        panel.classList.toggle('flex', isActive);
        if (isActive) triggerEnter(panel);
      });

      buttons.forEach(function (btn) {
        var isActive = btn.getAttribute('data-step-btn') === String(step);
        activeClasses.forEach(function (cls) {
          btn.classList.toggle(cls, isActive);
        });
        inactiveClasses.forEach(function (cls) {
          btn.classList.toggle(cls, !isActive);
        });
      });
    }

    buttons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        showStep(btn.getAttribute('data-step-btn'));
      });
    });

    container.querySelectorAll('[data-next-step]').forEach(function (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        showStep(form.getAttribute('data-next-step'));
      });
    });
  });

  // 3. Skip-to-content accessibility link + default inline SVG favicon
  function ensureFavicon() {
    if (document.querySelector('link[rel*="icon"]')) return;
    var link = document.createElement('link');
    link.rel = 'icon';
    link.type = 'image/svg+xml';
    link.href = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%23004AC6'/%3E%3Ctext x='16' y='22' text-anchor='middle' font-family='sans-serif' font-weight='800' font-size='16' fill='%23fff'%3EX%3C/text%3E%3C/svg%3E";
    document.head.appendChild(link);
  }

  function ensureSkipLink() {
    var mainEl = document.querySelector('main');
    if (mainEl && !document.querySelector('.xt-skip-link')) {
      if (!mainEl.id) mainEl.id = 'main-content';
      var skipLink = document.createElement('a');
      skipLink.href = '#' + mainEl.id;
      skipLink.className = 'xt-skip-link';
      skipLink.textContent = 'Bỏ qua điều hướng';
      document.body.insertBefore(skipLink, document.body.firstChild);
    }
  }

  // 4. Shared backdrop & toast region
  function ensureBackdrop() {
    if (backdropEl && document.body.contains(backdropEl)) return backdropEl;
    backdropEl = document.createElement('div');
    backdropEl.className = 'xt-overlay-backdrop';
    backdropEl.setAttribute('aria-hidden', 'true');
    backdropEl.addEventListener('click', function () {
      syncOverlays(core.closeAllOverlays(uiState));
    });
    document.body.appendChild(backdropEl);
    return backdropEl;
  }

  function prefersReducedMotion() {
    return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function triggerEnter(el) {
    if (!el || prefersReducedMotion()) return;
    el.classList.remove('xt-panel-enter');
    void el.offsetWidth;
    el.classList.add('xt-panel-enter');
  }

  function pulseElement(el) {
    if (!el || prefersReducedMotion()) return;
    el.classList.remove('xt-value-pop');
    void el.offsetWidth;
    el.classList.add('xt-value-pop');
  }

  function shakeElement(el) {
    if (!el || prefersReducedMotion()) return;
    el.classList.remove('xt-shake');
    void el.offsetWidth;
    el.classList.add('xt-shake');
  }

  var navProgressEl = null;
  function ensureNavProgress() {
    if (navProgressEl && document.body.contains(navProgressEl)) return navProgressEl;
    navProgressEl = document.getElementById('xt-nav-progress');
    if (!navProgressEl) {
      navProgressEl = document.createElement('div');
      navProgressEl.id = 'xt-nav-progress';
      navProgressEl.setAttribute('aria-hidden', 'true');
      document.body.appendChild(navProgressEl);
    }
    return navProgressEl;
  }

  function startNavProgress() {
    if (prefersReducedMotion()) return;
    var bar = ensureNavProgress();
    bar.classList.remove('is-done');
    bar.classList.remove('is-running');
    void bar.offsetWidth;
    bar.classList.add('is-running');
  }

  function doneNavProgress() {
    if (!navProgressEl) return;
    navProgressEl.classList.remove('is-running');
    navProgressEl.classList.add('is-done');
  }

  function smoothNavigate(url) {
    if (!url) return;
    if (prefersReducedMotion()) {
      window.location.assign(url);
      return;
    }
    startNavProgress();
    document.body.classList.add('xt-navigating');
    window.setTimeout(function () {
      window.location.assign(url);
    }, 150);
  }

  function withButtonFeedback(button, asyncFn, opts) {
    var options = opts || {};
    var minDelay = prefersReducedMotion() ? 0 : (options.minDelay != null ? options.minDelay : 240);
    var loadingText = options.loadingText || '';
    var startTs = Date.now();
    var spinner = null;
    var originalHtml = null;
    var hadDisabled = button ? Boolean(button.disabled) : false;

    if (button) {
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      button.classList.add('xt-btn-loading');
      if (loadingText) {
        originalHtml = button.innerHTML;
        button.innerHTML = '<span class="xt-btn-spinner" aria-hidden="true"></span><span>' + escapeHtml(loadingText) + '</span>';
      } else {
        spinner = document.createElement('span');
        spinner.className = 'xt-btn-spinner';
        spinner.setAttribute('aria-hidden', 'true');
        button.insertBefore(spinner, button.firstChild);
      }
    }

    return Promise.resolve()
      .then(function () { return asyncFn(); })
      .then(function (result) {
        var remain = Math.max(0, minDelay - (Date.now() - startTs));
        return new Promise(function (resolve) {
          window.setTimeout(function () { resolve(result); }, remain);
        });
      })
      .catch(function (err) {
        var remain = Math.max(0, Math.min(minDelay, 160) - (Date.now() - startTs));
        return new Promise(function (_, reject) {
          window.setTimeout(function () { reject(err); }, remain);
        });
      })
      .finally(function () {
        if (!button) return;
        button.classList.remove('xt-btn-loading');
        button.removeAttribute('aria-busy');
        if (originalHtml !== null) button.innerHTML = originalHtml;
        else if (spinner && spinner.parentNode === button) spinner.remove();
        button.disabled = hadDisabled;
      });
  }

  function initMotionFeedback() {
    if (window.__xtMotionInit) return;
    window.__xtMotionInit = true;
    ensureNavProgress();

    // Pointerdown tactile ripple on interactive controls across all portals
    document.addEventListener('pointerdown', function (ev) {
      if (prefersReducedMotion()) return;
      if (ev.button !== 0 && ev.pointerType === 'mouse') return;
      var target = ev.target && ev.target.closest
        ? ev.target.closest('button:not(:disabled), [role="button"]:not([aria-disabled="true"]), .tv2-button, .admin-btn-primary, .admin-btn-danger, .admin-btn-ghost, .admin-btn-xs, .xt-wallet-card, .tv2-seat, .admin-seat-btn, .admin-action-card, .pos-showtime-btn, aside nav a, header nav a, a.bg-light-primary, a[data-component-type="button"]')
        : null;
      if (!target || target.hasAttribute('disabled') || target.getAttribute('aria-disabled') === 'true') return;

      var rect = target.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      var size = Math.max(rect.width, rect.height) * 0.9;
      var ripple = document.createElement('span');
      ripple.className = 'xt-ripple';
      ripple.style.width = size + 'px';
      ripple.style.height = size + 'px';
      ripple.style.left = (ev.clientX - rect.left - size / 2) + 'px';
      ripple.style.top = (ev.clientY - rect.top - size / 2) + 'px';

      var computedPos = window.getComputedStyle(target).position;
      if (computedPos === 'static') target.classList.add('xt-ripple-host');
      else target.style.overflow = target.style.overflow || 'hidden';

      target.appendChild(ripple);
      window.setTimeout(function () {
        ripple.remove();
      }, 540);
    }, { passive: true });

    // Smooth top progress bar + gentle fade when clicking internal page links
    document.addEventListener('click', function (ev) {
      if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
      var link = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
      if (!link) return;
      if (link.target && link.target !== '_self') return;
      if (link.hasAttribute('download')) return;
      var rawHref = (link.getAttribute('href') || '').trim();
      if (!rawHref || rawHref.charAt(0) === '#' || /^(javascript|mailto|tel|data):/i.test(rawHref)) return;
      var resolved;
      try { resolved = new URL(link.href, window.location.href); } catch (_) { return; }
      if (resolved.origin !== window.location.origin) return;
      if (resolved.pathname === window.location.pathname && resolved.search === window.location.search) return;

      ev.preventDefault();
      smoothNavigate(resolved.href);
    });

    // Reset transition classes if user returns via browser back/forward cache
    window.addEventListener('pageshow', function () {
      document.body.classList.remove('xt-navigating');
      doneNavProgress();
    });
  }

  function toast(message, variant) {
    if (!toastRegion || !document.body.contains(toastRegion)) {
      toastRegion = document.createElement('div');
      toastRegion.className = 'xt-toast-region';
      toastRegion.setAttribute('aria-live', 'polite');
      document.body.appendChild(toastRegion);
    }
    var kind = variant || 'info';
    var text = String(message || '');
    var existing = Array.prototype.slice.call(toastRegion.children).find(function (el) {
      return el.getAttribute('data-toast-msg') === text;
    });
    if (existing) existing.remove();

    var iconName = kind === 'success' ? 'check_circle' : kind === 'error' ? 'error' : kind === 'warning' ? 'warning' : 'info';
    var item = document.createElement('div');
    item.className = 'xt-toast xt-toast--' + kind;
    item.setAttribute('role', 'status');
    item.setAttribute('data-toast-msg', text);
    item.innerHTML =
      '<span class="material-symbols-outlined xt-toast__icon" aria-hidden="true">' + iconName + '</span>' +
      '<span>' + escapeHtml(text) + '</span>';
    toastRegion.appendChild(item);

    window.setTimeout(function () {
      if (!item.parentNode) return;
      if (prefersReducedMotion()) {
        item.remove();
        return;
      }
      item.classList.add('xt-toast--leaving');
      window.setTimeout(function () { item.remove(); }, 230);
    }, 3200);
  }

  function getFocusable(container) {
    if (!container) return [];
    return Array.prototype.slice.call(
      container.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
    ).filter(function (el) { return !el.hidden && el.offsetParent !== null; });
  }

  function syncOverlays(nextState) {
    uiState = nextState;
    var anyOpen = uiState.drawerOpen || uiState.searchOpen;
    if (backdropEl && document.body.contains(backdropEl)) {
      backdropEl.classList.toggle('is-open', anyOpen);
      backdropEl.setAttribute('aria-hidden', anyOpen ? 'false' : 'true');
    }
    if (drawerEl && document.body.contains(drawerEl)) {
      drawerEl.classList.toggle('is-open', uiState.drawerOpen);
      drawerEl.setAttribute('aria-hidden', uiState.drawerOpen ? 'false' : 'true');
    }
    if (searchModalEl && document.body.contains(searchModalEl)) {
      searchModalEl.classList.toggle('is-open', uiState.searchOpen);
      searchModalEl.setAttribute('aria-hidden', uiState.searchOpen ? 'false' : 'true');
    }
    document.querySelectorAll('[data-nav-toggle]').forEach(function (btn) {
      btn.setAttribute('aria-expanded', uiState.drawerOpen ? 'true' : 'false');
    });
    document.body.style.overflow = anyOpen ? 'hidden' : '';
    if (!anyOpen && lastTriggerEl && typeof lastTriggerEl.focus === 'function' && document.body.contains(lastTriggerEl)) {
      lastTriggerEl.focus();
      lastTriggerEl = null;
    }
  }

  function detectSurface() {
    var path = window.location.pathname.replace(/\\/g, '/').toLowerCase();
    if (path.indexOf('/admin/') !== -1) return { id: 'admin', label: 'XiTrum Admin', sub: 'Cổng quản trị rạp', icon: 'admin_panel_settings', portalHref: '../web/trang-chu.html' };
    if (path.indexOf('/staff/') !== -1) return { id: 'staff', label: 'XiTrum Staff', sub: 'Cổng nhân viên rạp', icon: 'badge', portalHref: '../web/trang-chu.html' };
    if (path.indexOf('/mobile/') !== -1) return { id: 'mobile', label: 'XiTrum Mobile', sub: 'Đặt vé nhanh', icon: 'theaters', portalHref: 'trang-chu.html' };
    if (path.indexOf('/web/') !== -1) return { id: 'web', label: 'XiTrum Cinemas', sub: 'Đặt vé trực tuyến', icon: 'theaters', portalHref: 'trang-chu.html' };
    return { id: 'portal', label: 'XiTrum Cinemas', sub: 'Danh mục giao diện', icon: 'theaters', portalHref: 'web/trang-chu.html' };
  }

  function inferWebIcon(href, label) {
    var h = (href + ' ' + label).toLowerCase();
    if (h.indexOf('phim') !== -1) return 'movie';
    if (h.indexOf('lich-chieu') !== -1 || h.indexOf('lịch chiếu') !== -1) return 'schedule';
    if (h.indexOf('cum-rap') !== -1 || h.indexOf('cụm rạp') !== -1) return 'location_on';
    if (h.indexOf('ve-cua-toi') !== -1 || h.indexOf('vé') !== -1) return 'confirmation_number';
    if (h.indexOf('khieu-nai') !== -1 || h.indexOf('hỗ trợ') !== -1) return 'support_agent';
    return 'chevron_right';
  }

  // 5. Universal Responsive Navigation Drawer (for web, admin, staff pages with hidden desktop nav)
  function initResponsiveDrawer() {
    var surface = detectSurface();
    if (surface.id === 'portal' || surface.id === 'mobile') return;
    if (document.querySelector('[data-nav-toggle]')) return;

    var hiddenAside = document.querySelector('aside.hidden');
    var hiddenHeaderNav = document.querySelector('header nav.hidden');
    var sourceNav = hiddenAside ? hiddenAside.querySelector('nav') : hiddenHeaderNav;
    if (!sourceNav) return;

    var header = document.querySelector('header');
    if (!header) return;

    var links = Array.prototype.slice.call(sourceNav.querySelectorAll('a[href]')).filter(function (a) {
      var raw = (a.getAttribute('href') || '').trim();
      return raw !== '../index.html' && raw !== 'index.html' && raw !== '../danh-muc.html' && raw !== 'danh-muc.html';
    }).map(function (a) {
      var iconEl = a.querySelector('.material-symbols-outlined');
      var text = a.textContent.replace(iconEl ? iconEl.textContent : '', '').trim();
      var href = safeHref(a.getAttribute('href'));
      var isActive = a.getAttribute('aria-current') === 'page' || a.className.indexOf('bg-light-primary') !== -1 || a.className.indexOf('border-light-primary') !== -1;
      var icon = iconEl ? iconEl.textContent.trim() : inferWebIcon(href, text);
      return { href: href, label: text, icon: icon, active: isActive };
    });

    if (!links.length) return;

    var usesLg = Boolean(hiddenAside) || (hiddenHeaderNav && hiddenHeaderNav.className.indexOf('lg:flex') !== -1);
    var trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.setAttribute('data-nav-toggle', 'true');
    trigger.setAttribute('aria-label', 'Mở menu điều hướng');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.className = 'xt-nav-trigger ' + (usesLg ? 'xt-nav-trigger--lg' : 'xt-nav-trigger--md');
    trigger.innerHTML = '<span class="material-symbols-outlined text-title-lg" aria-hidden="true">menu</span>';

    var headerInner = header.firstElementChild;
    var insertionHost = (headerInner && headerInner.tagName === 'DIV' && header.children.length === 1) ? headerInner : header;
    var firstChild = insertionHost.firstElementChild;

    // Wrap [trigger, title/brand] in a flex lead container so justify-between never crushes <h1> or splits them apart
    if (firstChild) {
      var lead = document.createElement('div');
      lead.className = 'xt-header-lead';
      insertionHost.insertBefore(lead, firstChild);
      lead.appendChild(trigger);
      lead.appendChild(firstChild);
    } else {
      insertionHost.appendChild(trigger);
    }

    ensureBackdrop();
    if (drawerEl && document.body.contains(drawerEl)) drawerEl.remove();

    drawerEl = document.createElement('aside');
    drawerEl.id = 'xt-mobile-drawer';
    drawerEl.className = 'xt-drawer';
    drawerEl.setAttribute('role', 'dialog');
    drawerEl.setAttribute('aria-modal', 'true');
    drawerEl.setAttribute('aria-label', 'Menu điều hướng ' + surface.label);
    drawerEl.setAttribute('aria-hidden', 'true');

    var navHtml = links.map(function (item) {
      return '<a href="' + escapeHtml(item.href) + '" class="xt-drawer__link' + (item.active ? ' is-active' : '') + '">' +
        '<span class="material-symbols-outlined text-title-md" aria-hidden="true">' + escapeHtml(item.icon) + '</span>' +
        '<span>' + escapeHtml(item.label) + '</span>' +
        '</a>';
    }).join('');

    drawerEl.innerHTML =
      '<div class="xt-drawer__head">' +
        '<div class="xt-drawer__brand">' +
          '<span class="xt-drawer__logo"><span class="material-symbols-outlined text-title-md icon-filled" aria-hidden="true">' + escapeHtml(surface.icon) + '</span></span>' +
          '<div><div class="xt-drawer__title">' + escapeHtml(surface.label) + '</div><div class="xt-drawer__sub">' + escapeHtml(surface.sub) + '</div></div>' +
        '</div>' +
        '<button type="button" class="xt-drawer__close" data-drawer-close aria-label="Đóng menu"><span class="material-symbols-outlined text-title-md" aria-hidden="true">close</span></button>' +
      '</div>' +
      '<nav class="xt-drawer__nav" aria-label="Điều hướng di động">' + navHtml + '</nav>' +
      '<div class="xt-drawer__foot">' +
        '<a href="' + escapeHtml(surface.portalHref) + '" class="xt-drawer__portal"><span class="material-symbols-outlined text-body-lg" aria-hidden="true">home</span><span>Trang chủ khách hàng</span></a>' +
      '</div>';

    document.body.appendChild(drawerEl);

    trigger.addEventListener('click', function () {
      lastTriggerEl = trigger;
      syncOverlays(core.openDrawer(uiState));
      var closeBtn = drawerEl.querySelector('[data-drawer-close]');
      if (closeBtn) closeBtn.focus();
    });

    drawerEl.querySelector('[data-drawer-close]').addEventListener('click', function () {
      syncOverlays(core.closeDrawer(uiState));
    });

    drawerEl.querySelectorAll('a').forEach(function (a) {
      a.addEventListener('click', function () {
        syncOverlays(core.closeDrawer(uiState));
      });
    });
  }

  // 6. Live Movie Search Modal (wires all "Tìm kiếm phim" buttons on web & mobile)
  var FALLBACK_MOVIES = [
    { title: 'Dune: Hành Tinh Cát – Phần Hai', genre: 'Viễn tưởng, Hành động • 166 phút', format: 'IMAX 2D', age: 'T16', rating: '9.2', upcoming: false, detailHref: 'chi-tiet-phim.html?movie=bien-nien-su-hanh-tinh-cat', seatHref: 'chon-ghe.html?movie=bien-nien-su-hanh-tinh-cat' },
    { title: 'Dune: Hành Tinh Cát (Phần Một)', genre: 'Viễn tưởng, Phiêu lưu • 155 phút', format: 'IMAX 2D', age: 'T13', rating: '9.1', upcoming: false, detailHref: 'chi-tiet-phim.html?movie=dune-hanh-tinh-cat-phan-mot', seatHref: 'chon-ghe.html?movie=dune-hanh-tinh-cat-phan-mot' },
    { title: 'Đào, Phở và Piano', genre: 'Lịch sử, Tâm lý • 100 phút', format: '2D Phụ đề', age: 'T13', rating: '8.9', upcoming: false, detailHref: 'chi-tiet-phim.html?movie=mua-dong-ha-noi-1946', seatHref: 'chon-ghe.html?movie=mua-dong-ha-noi-1946' },
    { title: 'Vùng Đất Linh Hồn', genre: 'Hoạt hình, Gia đình • 125 phút', format: 'Studio Ghibli', age: 'P', rating: '9.3', upcoming: false, detailHref: 'chi-tiet-phim.html?movie=khu-vuon-den-long', seatHref: 'chon-ghe.html?movie=khu-vuon-den-long' },
    { title: 'Lâu Đài Di Động Của Howl', genre: 'Hoạt hình, Kỳ ảo • 119 phút', format: 'Studio Ghibli', age: 'P', rating: '9.1', upcoming: false, detailHref: 'chi-tiet-phim.html?movie=lau-dai-di-dong-cua-howl', seatHref: 'chon-ghe.html?movie=lau-dai-di-dong-cua-howl' },
    { title: 'Hàng Xóm Của Tôi Là Totoro', genre: 'Hoạt hình, Gia đình • 86 phút', format: 'Studio Ghibli', age: 'P', rating: '9.2', upcoming: false, detailHref: 'chi-tiet-phim.html?movie=hang-xom-cua-toi-la-totoro', seatHref: 'chon-ghe.html?movie=hang-xom-cua-toi-la-totoro' },
    { title: 'Công Chúa Mononoke', genre: 'Hoạt hình, Phiêu lưu • 134 phút', format: 'Studio Ghibli', age: 'T13', rating: '9.0', upcoming: false, detailHref: 'chi-tiet-phim.html?movie=cong-chua-mononoke', seatHref: 'chon-ghe.html?movie=cong-chua-mononoke' },
    { title: 'Người Dơi: Vạch Trần Sự Thật', genre: 'Hành động, Hình sự • 176 phút', format: '2D Phụ đề', age: 'T16', rating: '8.5', upcoming: false, detailHref: 'chi-tiet-phim.html?movie=mat-ma-dem-mua', seatHref: 'chon-ghe.html?movie=mat-ma-dem-mua' },
    { title: 'La La Land: Những Kẻ Khờ Mộng Mơ', genre: 'Tâm lý, Âm nhạc • 128 phút', format: '2D Phụ đề', age: 'T13', rating: '', upcoming: true, detailHref: 'chi-tiet-phim.html?movie=anh-trang-phuong-nam', seatHref: 'chon-ghe.html?movie=anh-trang-phuong-nam' },
    { title: 'Avatar: Dòng Chảy Của Nước', genre: 'Viễn tưởng, Phiêu lưu • 192 phút', format: 'IMAX 2D', age: 'T13', rating: '', upcoming: true, detailHref: 'chi-tiet-phim.html?movie=tieng-vong-dai-duong', seatHref: 'chon-ghe.html?movie=tieng-vong-dai-duong' },
    { title: 'Dịch Vụ Giao Hàng Của Phù Thủy Kiki', genre: 'Hoạt hình, Kỳ ảo • 103 phút', format: 'Studio Ghibli', age: 'P', rating: '', upcoming: true, detailHref: 'chi-tiet-phim.html?movie=dich-vu-giao-hang-cua-kiki', seatHref: 'chon-ghe.html?movie=dich-vu-giao-hang-cua-kiki' },
    { title: 'Cô Bé Người Cá Ponyo', genre: 'Hoạt hình, Gia đình • 101 phút', format: 'Studio Ghibli', age: 'P', rating: '', upcoming: true, detailHref: 'chi-tiet-phim.html?movie=co-be-nguoi-ca-ponyo', seatHref: 'chon-ghe.html?movie=co-be-nguoi-ca-ponyo' }
  ];

  function extractMoviesFromDom() {
    var seen = {};
    var items = [];
    var containers = [
      { el: document.querySelector('#panel-now-showing, #m-panel-now'), upcoming: false },
      { el: document.querySelector('#panel-coming-soon, #m-panel-soon'), upcoming: true }
    ];

    containers.forEach(function (entry) {
      if (!entry.el) return;
      entry.el.querySelectorAll('article').forEach(function (card) {
        var h = card.querySelector('h2, h3');
        if (!h) return;
        var title = h.textContent.trim();
        if (!title || title.length < 3 || seen[title]) return;
        seen[title] = true;
        var metaEl = card.querySelector('p');
        var rawText = card.textContent || '';
        var formatMatch = rawText.match(/(?:^|[^\p{L}\p{N}])(IMAX Laser|IMAX 2D|IMAX|4DX|2D Lồng tiếng|2D Phụ đề|2D)(?:$|[^\p{L}\p{N}])/iu);
        var ageMatch = rawText.match(/(?:^|[^\p{L}\p{N}])(T18|T16|T13|P|K)(?:$|[^\p{L}\p{N}])/u);
        var ratingMatch = rawText.match(/\b([789]\.\d)\b/);
        var releaseMatch = rawText.match(/Khởi chiếu\s+\d{1,2}\/\d{1,2}/i);
        var buyLink = card.querySelector('a[data-movie-buy]');
        var movieHrefLink = card.querySelector('a[href*="movie="]');
        var hrefSlugMatch = movieHrefLink ? /[?&]movie=([^&#]+)/.exec(movieHrefLink.getAttribute('href') || '') : null;
        var slug = (buyLink && buyLink.getAttribute('data-movie-buy')) || (hrefSlugMatch && decodeURIComponent(hrefSlugMatch[1])) || slugify(title);
        items.push({
          title: title,
          genre: metaEl ? metaEl.textContent.trim() : (releaseMatch ? releaseMatch[0] : ''),
          format: formatMatch ? formatMatch[1] : '',
          age: ageMatch ? ageMatch[1] : '',
          rating: ratingMatch ? ratingMatch[1] : '',
          upcoming: entry.upcoming,
          detailHref: 'chi-tiet-phim.html?movie=' + encodeURIComponent(slug),
          seatHref: 'chon-ghe.html?movie=' + encodeURIComponent(slug)
        });
      });
    });

    return items.length ? items : FALLBACK_MOVIES;
  }

  function initMovieSearch() {
    var searchBtns = document.querySelectorAll('button[aria-label="Tìm kiếm phim"]');
    if (!searchBtns.length) return;

    var catalog = extractMoviesFromDom();
    ensureBackdrop();

    searchModalEl = document.createElement('div');
    searchModalEl.id = 'xt-search-modal';
    searchModalEl.className = 'xt-search-modal';
    searchModalEl.setAttribute('role', 'dialog');
    searchModalEl.setAttribute('aria-modal', 'true');
    searchModalEl.setAttribute('aria-label', 'Tìm kiếm phim nhanh');
    searchModalEl.setAttribute('aria-hidden', 'true');

    searchModalEl.innerHTML =
      '<div class="xt-search-dialog">' +
        '<div class="xt-search-bar">' +
          '<span class="material-symbols-outlined text-title-lg text-light-primary" aria-hidden="true">search</span>' +
          '<input id="xt-movie-search-input" type="search" placeholder="Tìm phim, thể loại, IMAX..." autocomplete="off">' +
          '<span class="xt-search-kbd">ESC</span>' +
          '<button type="button" data-search-close aria-label="Đóng tìm kiếm" class="inline-flex items-center justify-center w-11 h-11 rounded hover:bg-light-surface-container text-light-on-surface-variant">' +
            '<span class="material-symbols-outlined text-title-md" aria-hidden="true">close</span>' +
          '</button>' +
        '</div>' +
        '<div id="xt-search-results" class="xt-search-results"></div>' +
      '</div>';

    document.body.appendChild(searchModalEl);
    searchInputEl = searchModalEl.querySelector('#xt-movie-search-input');
    var resultsEl = searchModalEl.querySelector('#xt-search-results');

    function renderResults(query) {
      var list = core.filterMovies(catalog, query);
      if (!list.length) {
        resultsEl.innerHTML = '<div class="xt-search-empty">Không tìm thấy phim phù hợp với "' + escapeHtml(query) + '". Thử từ khóa khác nhé.</div>';
        return;
      }
      resultsEl.innerHTML = list.map(function (m) {
        var metaParts = [];
        if (m.upcoming) metaParts.push('Sắp chiếu');
        if (m.format) metaParts.push(m.format);
        if (m.age) metaParts.push(m.age);
        if (m.rating) metaParts.push('★ ' + m.rating);
        if (m.genre) metaParts.push(m.genre);
        var ctaHtml = m.upcoming
          ? '<span class="inline-flex items-center justify-center min-h-[44px] px-3 py-2 rounded bg-light-surface-container text-light-on-surface-variant text-label-sm font-label whitespace-nowrap">Sắp chiếu</span>'
          : '<a href="' + escapeHtml(safeHref(m.seatHref)) + '" class="inline-flex items-center justify-center min-h-[44px] px-3 py-2 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container text-label-sm font-label whitespace-nowrap">Chọn ghế</a>';

        return '<div class="xt-search-item">' +
          '<div class="xt-search-item__info">' +
            '<p class="xt-search-item__title">' + escapeHtml(m.title) + '</p>' +
            '<p class="xt-search-item__meta">' + escapeHtml(metaParts.join(' • ')) + '</p>' +
          '</div>' +
          '<div class="xt-search-item__actions">' +
            '<a href="' + escapeHtml(safeHref(m.detailHref)) + '" class="inline-flex items-center justify-center min-h-[44px] px-3 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:border-light-primary text-label-sm font-label whitespace-nowrap">Chi tiết</a>' +
            ctaHtml +
          '</div>' +
        '</div>';
      }).join('');
    }

    function openModal(triggerBtn) {
      lastTriggerEl = triggerBtn || document.activeElement;
      syncOverlays(core.openSearch(uiState));
      searchInputEl.value = uiState.searchQuery;
      renderResults(uiState.searchQuery);
      window.setTimeout(function () { searchInputEl.focus(); }, 20);
    }

    searchBtns.forEach(function (btn) {
      btn.addEventListener('click', function () { openModal(btn); });
    });

    searchModalEl.querySelector('[data-search-close]').addEventListener('click', function () {
      syncOverlays(core.closeSearch(uiState));
    });

    searchModalEl.addEventListener('click', function (e) {
      if (e.target === searchModalEl) syncOverlays(core.closeSearch(uiState));
    });

    searchInputEl.addEventListener('input', function () {
      if (!uiState.searchOpen) return;
      uiState = core.setSearchQuery(uiState, searchInputEl.value);
      renderResults(uiState.searchQuery);
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === '/' && !uiState.searchOpen && !/INPUT|TEXTAREA|SELECT/.test((document.activeElement && document.activeElement.tagName) || '')) {
        e.preventDefault();
        openModal(searchBtns[0]);
      }
    });
  }

  // 7. Portal Hub (GiaoDien/index.html) role filter & live search
  function initPortalFilter() {
    var searchInput = document.getElementById('portal-search');
    var roleBtns = document.querySelectorAll('[data-portal-role]');
    var cards = Array.prototype.slice.call(document.querySelectorAll('[data-portal-card]'));
    var sections = Array.prototype.slice.call(document.querySelectorAll('[data-portal-section]'));
    var countEl = document.getElementById('portal-visible-count');
    var emptyEl = document.getElementById('portal-empty');
    if (!searchInput || !roleBtns.length || !cards.length) return;

    var screens = cards.map(function (card, idx) {
      return {
        idx: idx,
        el: card,
        role: card.getAttribute('data-portal-card') || 'web',
        title: (card.querySelector('p') ? card.querySelector('p').textContent : card.textContent).trim(),
        path: (card.getAttribute('href') || '').trim(),
        keywords: card.getAttribute('data-keywords') || ''
      };
    });

    function applyPortalFilter() {
      var matched = core.filterPortalScreens(screens, uiState.portalRole, uiState.portalQuery);
      var matchedSet = {};
      matched.forEach(function (m) { matchedSet[m.idx] = true; });

      screens.forEach(function (s) {
        s.el.hidden = !matchedSet[s.idx];
      });

      sections.forEach(function (sec) {
        var role = sec.getAttribute('data-portal-section');
        var hasVisible = screens.some(function (s) { return s.role === role && !s.el.hidden; });
        sec.hidden = !hasVisible;
      });

      if (countEl) countEl.textContent = String(matched.length) + ' / ' + String(screens.length) + ' màn hình';
      if (emptyEl) emptyEl.hidden = matched.length > 0;

      roleBtns.forEach(function (btn) {
        var active = btn.getAttribute('data-portal-role') === uiState.portalRole;
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        btn.classList.toggle('bg-light-primary', active);
        btn.classList.toggle('text-light-on-primary', active);
        btn.classList.toggle('border-light-primary', active);
        btn.classList.toggle('bg-light-surface-container-lowest', !active);
        btn.classList.toggle('text-light-on-surface-variant', !active);
        btn.classList.toggle('border-light-outline-variant', !active);
      });
    }

    roleBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        uiState = core.setPortalRole(uiState, btn.getAttribute('data-portal-role'));
        applyPortalFilter();
      });
    });

    searchInput.addEventListener('input', function () {
      uiState = core.setPortalQuery(uiState, searchInput.value);
      applyPortalFilter();
    });

    applyPortalFilter();
  }

  // Global keyboard handlers: Escape + Tab focus trap inside open dialog
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && (uiState.drawerOpen || uiState.searchOpen)) {
      syncOverlays(core.closeAllOverlays(uiState));
      return;
    }
    if (e.key === 'Tab' && (uiState.drawerOpen || uiState.searchOpen)) {
      var activeDialog = uiState.searchOpen ? searchModalEl : drawerEl;
      var focusables = getFocusable(activeDialog);
      if (!focusables.length) return;
      var first = focusables[0];
      var last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  var CANONICAL_MOVIE_BY_SLUG = {
    'bien-nien-su-hanh-tinh-cat': {
      title: 'Dune: Hành Tinh Cát – Phần Hai',
      originalTitle: 'Dune: Part Two',
      duration: 166,
      ratingAge: 'T16',
      score: 9.2,
      trailerId: 'Way9Dexny3w',
      genres: ['Viễn tưởng', 'Hành động'],
      director: 'Denis Villeneuve',
      cast: ['Timothée Chalamet', 'Zendaya', 'Rebecca Ferguson', 'Javier Bardem'],
      description: 'Paul Atreides hợp sức cùng Chani và người Fremen trên sa mạc Arrakis trong siêu phẩm IMAX 4K của đạo diễn Denis Villeneuve.'
    },
    'dune-hanh-tinh-cat-phan-mot': {
      title: 'Dune: Hành Tinh Cát (Phần Một)',
      originalTitle: 'Dune: Part One',
      duration: 155,
      ratingAge: 'T13',
      score: 9.1,
      trailerId: '8g18jFHCLXk',
      bannerUrl: '../assets/images/banner-hanh-tinh-cat.png',
      genres: ['Viễn tưởng', 'Phiêu lưu'],
      director: 'Denis Villeneuve',
      cast: ['Timothée Chalamet', 'Rebecca Ferguson', 'Oscar Isaac', 'Zendaya'],
      description: 'Khởi đầu hành trình định mệnh của Paul Atreides khi gia tộc Atreides tiếp quản hành tinh sa mạc Arrakis dưới hai mặt trời rực lửa.'
    },
    'mua-dong-ha-noi-1946': {
      title: 'Đào, Phở và Piano',
      originalTitle: 'Peach Blossom, Pho and Piano',
      duration: 100,
      ratingAge: 'T13',
      score: 8.9,
      trailerId: 'qn1t_biQigc',
      genres: ['Lịch sử', 'Tâm lý'],
      director: 'Phi Tiến Sơn',
      cast: ['Doãn Quốc Đam', 'Cao Thị Thùy Linh', 'NSND Trần Lực', 'NSƯT Nguyệt Hằng'],
      description: 'Bản hùng ca lãng mạn giữa 60 ngày đêm khói lửa bảo vệ Thủ đô mùa đông 1946 của chàng vệ quốc quân và cô tiểu thư Hà Thành.'
    },
    'khu-vuon-den-long': {
      title: 'Vùng Đất Linh Hồn',
      originalTitle: 'Spirited Away',
      duration: 125,
      ratingAge: 'P',
      score: 9.3,
      trailerId: 'ByXuk9QqQkk',
      genres: ['Hoạt hình', 'Gia đình'],
      director: 'Hayao Miyazaki',
      cast: ['Rumi Hiiragi', 'Miyu Irino', 'Mari Natsuki'],
      description: 'Kiệt tác hoạt hình của Hayao Miyazaki: cô bé Chihiro lạc vào thế giới linh hồn rực rỡ ánh đèn và hành trình giải cứu cha mẹ.'
    },
    'lau-dai-di-dong-cua-howl': {
      title: 'Lâu Đài Di Động Của Howl',
      originalTitle: "Howl's Moving Castle",
      duration: 119,
      ratingAge: 'P',
      score: 9.1,
      trailerId: 'iwROgK94zcM',
      genres: ['Hoạt hình', 'Kỳ ảo', 'Lãng mạn'],
      director: 'Hayao Miyazaki',
      cast: ['Chieko Baisho', 'Takuya Kimura', 'Akihiro Miwa'],
      description: 'Cô gái làm mũ Sophie bị dính lời nguyền hóa thành bà lão và bước lên tòa lâu đài bay kỳ diệu của pháp sư bí ẩn Howl.'
    },
    'hang-xom-cua-toi-la-totoro': {
      title: 'Hàng Xóm Của Tôi Là Totoro',
      originalTitle: 'My Neighbor Totoro',
      duration: 86,
      ratingAge: 'P',
      score: 9.2,
      trailerId: '92a7Hj0ijLs',
      genres: ['Hoạt hình', 'Gia đình', 'Kỳ ảo'],
      director: 'Hayao Miyazaki',
      cast: ['Noriko Hidaka', 'Chika Sakamoto', 'Hitoshi Takagi'],
      description: 'Hai chị em Satsuki và Mei chuyển về miền quê xanh mát và gặp gỡ thần rừng khổng lồ Totoro cùng chuyến xe buýt Mèo kỳ diệu.'
    },
    'cong-chua-mononoke': {
      title: 'Công Chúa Mononoke',
      originalTitle: 'Princess Mononoke',
      duration: 134,
      ratingAge: 'T13',
      score: 9.0,
      trailerId: '4OiMOHRDs14',
      genres: ['Hoạt hình', 'Phiêu lưu', 'Kỳ ảo'],
      director: 'Hayao Miyazaki',
      cast: ['Yoji Matsuda', 'Yuriko Ishida', 'Yuko Tanaka'],
      description: 'Hoàng tử Ashitaka bị vướng vào cuộc chiến khốc liệt giữa các vị thần rừng cổ đại và công chúa sói San với thị trấn luyện thép.'
    },
    'mat-ma-dem-mua': {
      title: 'Người Dơi: Vạch Trần Sự Thật',
      originalTitle: 'The Batman',
      duration: 176,
      ratingAge: 'T16',
      score: 8.5,
      trailerId: 'mqqft2x_Aa4',
      genres: ['Hành động', 'Hình sự'],
      director: 'Matt Reeves',
      cast: ['Robert Pattinson', 'Zoë Kravitz', 'Paul Dano', 'Colin Farrell'],
      description: 'Trong màn mưa đêm Gotham, Batman lần theo chuỗi mật mã chết chóc của Riddler để phơi bày sự thật đen tối.'
    },
    'anh-trang-phuong-nam': {
      title: 'La La Land: Những Kẻ Khờ Mộng Mơ',
      originalTitle: 'La La Land',
      duration: 128,
      ratingAge: 'T13',
      score: 8.8,
      trailerId: '0pdqf4P9MB8',
      genres: ['Tâm lý', 'Âm nhạc'],
      director: 'Damien Chazelle',
      cast: ['Ryan Gosling', 'Emma Stone', 'John Legend'],
      description: 'Câu chuyện tình yêu lãng mạn đầy giai điệu jazz giữa chàng nghệ sĩ dương cầm và nữ diễn viên trẻ tại Los Angeles.'
    },
    'tieng-vong-dai-duong': {
      title: 'Avatar: Dòng Chảy Của Nước',
      originalTitle: 'Avatar: The Way of Water',
      duration: 192,
      ratingAge: 'T13',
      score: 8.7,
      trailerId: 'd9MyW72ELq0',
      genres: ['Viễn tưởng', 'Phiêu lưu'],
      director: 'James Cameron',
      cast: ['Sam Worthington', 'Zoe Saldaña', 'Sigourney Weaver', 'Kate Winslet'],
      description: 'Gia đình Jake Sully rời rừng xanh để tìm nơi trú ẩn cùng bộ tộc đại dương Metkayina giữa biển cả kỳ vĩ của Pandora.'
    },
    'dich-vu-giao-hang-cua-kiki': {
      title: 'Dịch Vụ Giao Hàng Của Phù Thủy Kiki',
      originalTitle: "Kiki's Delivery Service",
      duration: 103,
      ratingAge: 'P',
      score: 8.9,
      trailerId: '4bG17OYs-GA',
      genres: ['Hoạt hình', 'Kỳ ảo', 'Gia đình'],
      director: 'Hayao Miyazaki',
      cast: ['Minami Takayama', 'Rei Sakuma', 'Kappei Yamaguchi'],
      description: 'Cô phù thủy nhỏ 13 tuổi Kiki cùng chú mèo đen Jiji rời nhà đến thành phố ven biển lập nghiệp bằng dịch vụ giao hàng trên chổi bay.'
    },
    'co-be-nguoi-ca-ponyo': {
      title: 'Cô Bé Người Cá Ponyo',
      originalTitle: 'Ponyo',
      duration: 101,
      ratingAge: 'P',
      score: 8.8,
      trailerId: 'CsR3KVgBzSM',
      genres: ['Hoạt hình', 'Gia đình', 'Phiêu lưu'],
      director: 'Hayao Miyazaki',
      cast: ['Yuria Nara', 'Hiroki Doi', 'Tomoko Yamaguchi'],
      description: 'Nàng cá vàng phép thuật Ponyo đem lòng quý mến cậu bé Sosuke bên vách đá ven biển và ước mơ trở thành con người.'
    }
  };

  var TRAILER_IMG_BY_SLUG = {
    'bien-nien-su-hanh-tinh-cat': '../assets/images/trailer-bien-nien-su-hanh-tinh-cat.jpg',
    'dune-hanh-tinh-cat-phan-mot': '../assets/images/poster-hanh-tinh-cat.png',
    'mua-dong-ha-noi-1946': '../assets/images/trailer-mua-dong-ha-noi-1946.jpg',
    'khu-vuon-den-long': '../assets/images/trailer-khu-vuon-den-long.jpg',
    'lau-dai-di-dong-cua-howl': '../assets/images/trailer-lau-dai-di-dong-cua-howl.jpg',
    'hang-xom-cua-toi-la-totoro': '../assets/images/trailer-hang-xom-cua-toi-la-totoro.jpg',
    'cong-chua-mononoke': '../assets/images/trailer-cong-chua-mononoke.jpg',
    'mat-ma-dem-mua': '../assets/images/trailer-mat-ma-dem-mua.jpg',
    'anh-trang-phuong-nam': '../assets/images/trailer-anh-trang-phuong-nam.jpg',
    'tieng-vong-dai-duong': '../assets/images/trailer-tieng-vong-dai-duong.jpg',
    'dich-vu-giao-hang-cua-kiki': '../assets/images/trailer-dich-vu-giao-hang-cua-kiki.jpg',
    'co-be-nguoi-ca-ponyo': '../assets/images/trailer-co-be-nguoi-ca-ponyo.jpg'
  };

  function resolvePosterUrl(key, slug) {
    if (slug && TRAILER_IMG_BY_SLUG[slug]) return TRAILER_IMG_BY_SLUG[slug];
    var m = /^phim\/((?:poster|banner|trailer)-[a-z0-9-]+\.(?:webp|png|jpg))$/.exec(String(key || ''));
    return m ? '../assets/images/' + m[1] : '../assets/images/trailer-bien-nien-su-hanh-tinh-cat.jpg';
  }

  function vnDateParts(iso) {
    var d = new Date(iso);
    var dayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    var todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    var ddmm = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit' }).format(d);
    var weekday = dayStr === todayStr
      ? 'Hôm nay'
      : new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', weekday: 'short' }).format(d);
    var labelStr = weekday + ' · ' + ddmm;
    var timeStr = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
    return { dayKey: dayStr, weekday: weekday, ddmm: ddmm, dayLabel: labelStr, time: timeStr };
  }

  function formatVnd(v) {
    return new Intl.NumberFormat('vi-VN').format(Number(v || 0)) + 'đ';
  }

  async function initPublicCatalogHydration() {
    var surface = detectSurface();
    if (surface.id !== 'web' && surface.id !== 'mobile') return;
    var path = window.location.pathname.replace(/\\/g, '/').toLowerCase();
    var isHome = path.indexOf('trang-chu.html') !== -1;
    var isDetail = path.indexOf('chi-tiet-phim.html') !== -1;
    if (!isHome && !isDetail) return;

    var catalog = null;
    try {
      var res = await fetch('/api/tv2/public/catalog', { credentials: 'same-origin' });
      var ct = res.headers.get('content-type') || '';
      if (res.ok && ct.indexOf('application/json') !== -1) {
        catalog = await res.json();
      }
    } catch (_) {
      catalog = null;
    }
    if (!catalog || !Array.isArray(catalog.movies) || !catalog.movies.length) {
      if (isDetail) {
        var staticSlug = new URLSearchParams(window.location.search).get('movie') || 'bien-nien-su-hanh-tinh-cat';
        var fallbackMovie = CANONICAL_MOVIE_BY_SLUG[staticSlug];
        if (fallbackMovie) {
          var fallbackImg = TRAILER_IMG_BY_SLUG[staticSlug] || '../assets/images/trailer-bien-nien-su-hanh-tinh-cat.jpg';
          var fallbackBanner = fallbackMovie.bannerUrl || fallbackImg;
          document.title = fallbackMovie.title + ' — XiTrum Cinemas';
          document.querySelectorAll('[data-detail-title]').forEach(function (el) { el.textContent = fallbackMovie.title; });
          document.querySelectorAll('[data-detail-breadcrumb]').forEach(function (el) { el.textContent = fallbackMovie.title; });
          document.querySelectorAll('[data-detail-age]').forEach(function (el) { el.textContent = fallbackMovie.ratingAge || 'P'; });
          document.querySelectorAll('[data-detail-duration]').forEach(function (el) { el.textContent = fallbackMovie.duration + ' phút'; });
          if (fallbackMovie.score) {
            document.querySelectorAll('[data-detail-score]').forEach(function (el) { el.textContent = String(fallbackMovie.score); });
          }
          document.querySelectorAll('[data-detail-description]').forEach(function (el) { el.textContent = fallbackMovie.description; });
          document.querySelectorAll('[data-detail-genres]').forEach(function (el) { el.textContent = fallbackMovie.genres.join(', '); });
          document.querySelectorAll('[data-detail-director]').forEach(function (el) { el.textContent = fallbackMovie.director; });
          document.querySelectorAll('[data-detail-cast]').forEach(function (el) { el.textContent = fallbackMovie.cast.join(', '); });
          document.querySelectorAll('[data-detail-poster]').forEach(function (img) {
            img.setAttribute('src', fallbackImg);
            img.setAttribute('alt', fallbackMovie.title);
          });
          document.querySelectorAll('[data-detail-banner],[data-detail-trailer-img],[data-detail-modal-img]').forEach(function (img) {
            img.setAttribute('src', fallbackBanner);
            img.setAttribute('alt', fallbackMovie.title);
          });
          if (fallbackMovie.trailerId) {
            document.querySelectorAll('[data-detail-trailer-link]').forEach(function (a) {
              a.setAttribute('href', 'https://www.youtube.com/watch?v=' + fallbackMovie.trailerId);
            });
          }
          var staticModalTitle = document.getElementById('trailer-modal-title');
          if (staticModalTitle) staticModalTitle.textContent = 'Trailer: ' + fallbackMovie.title + ' (YouTube HD)';
          document.querySelectorAll('[data-detail-book-cta]').forEach(function (a) {
            a.setAttribute('href', 'chon-ghe.html?movie=' + encodeURIComponent(staticSlug));
          });
        }
      }
      return;
    }

    var movies = catalog.movies.map(function (m) {
      var canon = CANONICAL_MOVIE_BY_SLUG[m.slug];
      return canon ? Object.assign({}, m, canon) : m;
    });
    var cinemas = Array.isArray(catalog.cinemas) ? catalog.cinemas : [];
    var screenings = Array.isArray(catalog.screenings) ? catalog.screenings.map(function (s) {
      var canon = CANONICAL_MOVIE_BY_SLUG[s.slug];
      return canon ? Object.assign({}, s, { film: canon.title }) : s;
    }) : [];
    var bySlug = {};
    movies.forEach(function (m) { bySlug[m.slug] = m; });

    function firstScreeningFor(slug) {
      return screenings.filter(function (s) { return s.slug === slug; })[0] || null;
    }

    // 1. Home page hydration (Web + Mobile) — 100% synced with DB (only DANG_CHIEU & SAP_CHIEU)
    if (isHome) {
      var nowPanel = document.getElementById('panel-now-showing');
      var nowShowingMovies = movies.filter(function (m) { return m.status === 'DANG_CHIEU'; });
      if (nowPanel && nowShowingMovies.length) {
        nowPanel.innerHTML = nowShowingMovies.map(function (m) {
          var first = firstScreeningFor(m.slug);
          var firstDayKey = first ? vnDateParts(first.starts).dayKey : '';
          var buyHref = first
            ? 'chon-ghe.html?screening=' + encodeURIComponent(first.id) + '&movie=' + encodeURIComponent(m.slug) + '&date=' + encodeURIComponent(firstDayKey)
            : 'chon-ghe.html?movie=' + encodeURIComponent(m.slug);
          var posterImg = resolvePosterUrl(m.poster, m.slug);
          var trailerHref = m.trailerUrl || (m.trailerId ? 'https://www.youtube.com/watch?v=' + m.trailerId : 'chi-tiet-phim.html?movie=' + encodeURIComponent(m.slug));
          var age = String(m.ratingAge || 'P').toUpperCase();
          var ageCls = age === 'T16' || age === 'T18' ? 'xt-age-badge--t16' : (age === 'T13' ? 'xt-age-badge--t13' : 'xt-age-badge--p');
          var isGhibli = String(m.director || '').indexOf('Miyazaki') !== -1;
          var hasImax = screenings.some(function (s) { return s.slug === m.slug && String(s.format || '').toUpperCase().indexOf('IMAX') !== -1; });
          var topBadge = hasImax
            ? '<div class="absolute top-gutter-sm left-gutter-sm flex items-center gap-gutter-xs z-10"><span class="px-gutter-sm py-0.5 rounded bg-light-secondary text-light-on-secondary font-label text-label-sm shadow-sm">IMAX</span></div>'
            : (isGhibli
              ? '<div class="absolute top-gutter-sm left-gutter-sm flex items-center gap-gutter-xs z-10"><span class="px-gutter-sm py-0.5 rounded bg-dark-surface-container-lowest/85 text-light-on-primary font-label text-label-sm shadow-sm">Ghibli</span></div>'
              : '');
          var genres = Array.isArray(m.genres) && m.genres.length ? m.genres.join(', ') + ' • ' : '';
          var scoreStr = m.score ? Number(m.score).toFixed(1) : '8.8';
          return '<article class="xt-poster-card group h-full rounded-xl bg-light-surface-container-lowest border border-light-outline-variant overflow-hidden shadow-sm hover:-translate-y-1 hover:shadow-lg hover:border-light-outline transition duration-state-change ease-state-change flex flex-col">' +
            '<div class="relative aspect-[2/3] overflow-hidden bg-dark-surface-container-lowest">' +
              '<img src="' + escapeHtml(posterImg) + '" alt="' + escapeHtml(m.title) + '" class="w-full h-full object-cover group-hover:scale-105 group-hover:brightness-90 transition duration-surface-enter">' +
              '<div class="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-dark-surface-container-lowest via-dark-surface-container-lowest/40 to-transparent pointer-events-none"></div>' +
              topBadge +
              '<div class="absolute bottom-gutter-sm right-gutter-sm z-10 flex flex-col items-end gap-1.5">' +
                '<div class="px-2 py-0.5 rounded bg-dark-surface-container-lowest/90 text-accent font-mono text-label-sm font-bold flex items-center gap-1 tabular-nums">' +
                  '<span class="material-symbols-outlined text-body-md text-accent" style="font-variation-settings: \'FILL\' 1;" aria-hidden="true">star</span>' +
                  escapeHtml(scoreStr) +
                '</div>' +
                '<span class="xt-age-badge ' + ageCls + '">' + escapeHtml(age) + '</span>' +
              '</div>' +
              '<div class="xt-poster-overlay">' +
                '<a href="' + escapeHtml(buyHref) + '" data-movie-buy="' + escapeHtml(m.slug) + '" class="xt-poster-overlay__btn min-h-[44px] w-40 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-light-primary text-light-on-primary hover:brightness-90 font-label text-label-lg shadow-md">' +
                  '<span class="material-symbols-outlined text-title-md" aria-hidden="true">confirmation_number</span><span>Mua vé</span>' +
                '</a>' +
                '<a href="' + escapeHtml(trailerHref) + '" target="_blank" rel="noopener noreferrer" class="xt-poster-overlay__btn min-h-[44px] w-40 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg border border-white/75 bg-white/10 text-light-on-primary hover:bg-white/20 font-label text-label-lg">' +
                  '<span class="material-symbols-outlined text-title-md" aria-hidden="true">play_circle</span><span>Trailer</span>' +
                '</a>' +
              '</div>' +
            '</div>' +
            '<div class="p-gutter-md flex-1 flex flex-col justify-between gap-gutter-sm">' +
              '<div>' +
                '<h3 class="font-headline text-title-lg text-light-on-surface text-balance"><a href="chi-tiet-phim.html?movie=' + escapeHtml(m.slug) + '" class="hover:opacity-75 transition-opacity">' + escapeHtml(m.title) + '</a></h3>' +
                '<p class="font-body text-body-md text-light-on-surface-variant">' + escapeHtml(genres + (m.duration || 110) + ' phút') + '</p>' +
              '</div>' +
              '<div class="flex items-center gap-gutter-xs">' +
                '<a href="' + escapeHtml(buyHref) + '" data-movie-buy="' + escapeHtml(m.slug) + '" class="flex-1 inline-flex items-center justify-center min-h-[44px] px-gutter-md py-2 rounded-lg bg-light-primary text-light-on-primary hover:brightness-90 font-label text-label-lg transition duration-state-change">Mua vé</a>' +
                '<a href="chi-tiet-phim.html?movie=' + escapeHtml(m.slug) + '" aria-label="Xem chi tiết ' + escapeHtml(m.title) + '" class="inline-flex items-center justify-center min-h-[44px] min-w-[44px] px-gutter-sm py-2 rounded-lg border border-light-outline-variant text-light-on-surface hover:bg-light-surface-container-low transition-colors">' +
                  '<span class="material-symbols-outlined text-title-md" aria-hidden="true">play_arrow</span>' +
                '</a>' +
              '</div>' +
            '</div>' +
          '</article>';
        }).join('');
      }

      // Update all remaining movie-specific buy links (hero / mobile) with real first screening id + movie slug + date
      document.querySelectorAll('a[data-movie-buy]').forEach(function (a) {
        var sl = a.getAttribute('data-movie-buy');
        var first = firstScreeningFor(sl);
        var firstDay = first ? vnDateParts(first.starts).dayKey : '';
        a.setAttribute('href', first
          ? 'chon-ghe.html?screening=' + encodeURIComponent(first.id) + '&movie=' + encodeURIComponent(sl) + '&date=' + encodeURIComponent(firstDay)
          : 'chon-ghe.html?movie=' + encodeURIComponent(sl));
      });

      // Hydrate Web Quick Ticket Booker (#qb-movie -> #qb-cinema -> #qb-date -> #qb-time -> #qb-submit)
      var qbMovie = document.getElementById('qb-movie');
      var qbCinema = document.getElementById('qb-cinema');
      var qbDate = document.getElementById('qb-date');
      var qbTime = document.getElementById('qb-time');
      var qbSubmit = document.getElementById('qb-submit');
      if (qbMovie && qbDate && qbTime && qbSubmit) {
        var nowMovies = movies.filter(function (m) { return m.status === 'DANG_CHIEU'; });
        qbMovie.innerHTML = nowMovies.map(function (m) {
          return '<option value="' + escapeHtml(m.slug) + '">' + escapeHtml(m.title) + '</option>';
        }).join('');

        function filterQbScreenings(slug, cinemaVal) {
          return screenings.filter(function (s) {
            if (s.slug !== slug) return false;
            if (cinemaVal && cinemaVal !== 'all' && String(s.cinemaId) !== String(cinemaVal)) return false;
            return true;
          });
        }

        function syncQbHref() {
          var slug = qbMovie.value;
          var sid = qbTime.value;
          var dayKey = qbDate.value;
          var q = [];
          if (sid) q.push('screening=' + encodeURIComponent(sid));
          if (slug) q.push('movie=' + encodeURIComponent(slug));
          if (dayKey) q.push('date=' + encodeURIComponent(dayKey));
          qbSubmit.setAttribute('href', 'chon-ghe.html' + (q.length ? '?' + q.join('&') : ''));
        }

        function syncQbTimes() {
          var slug = qbMovie.value;
          var cinemaVal = qbCinema ? qbCinema.value : 'all';
          var dayKey = qbDate.value;
          var matching = filterQbScreenings(slug, cinemaVal).filter(function (s) {
            return vnDateParts(s.starts).dayKey === dayKey;
          });
          if (!matching.length) {
            qbTime.innerHTML = '<option value="">Chưa có suất chiếu</option>';
            qbSubmit.setAttribute('href', 'chon-ghe.html?movie=' + encodeURIComponent(slug));
            return;
          }
          qbTime.innerHTML = matching.map(function (s) {
            var p = vnDateParts(s.starts);
            return '<option value="' + escapeHtml(s.id) + '">' + escapeHtml(p.time + ' • ' + (s.formatName || s.format || '2D') + ' • ' + s.cinema) + '</option>';
          }).join('');
          syncQbHref();
        }

        function syncQbDates() {
          var slug = qbMovie.value;
          var cinemaVal = qbCinema ? qbCinema.value : 'all';
          var dateMap = {};
          var dateList = [];
          filterQbScreenings(slug, cinemaVal).forEach(function (s) {
            var p = vnDateParts(s.starts);
            if (!dateMap[p.dayKey]) {
              dateMap[p.dayKey] = p.dayLabel;
              dateList.push(p);
            }
          });
          if (!dateList.length) {
            qbDate.innerHTML = '<option value="">Chưa mở lịch</option>';
            syncQbTimes();
            return;
          }
          qbDate.innerHTML = dateList.map(function (d) {
            return '<option value="' + escapeHtml(d.dayKey) + '">' + escapeHtml(d.dayLabel) + '</option>';
          }).join('');
          syncQbTimes();
        }

        function syncQbCinemas() {
          if (qbCinema) {
            var slug = qbMovie.value;
            var cinemaMap = {};
            var cinemaOpts = [];
            screenings.filter(function (s) { return s.slug === slug; }).forEach(function (s) {
              var cid = String(s.cinemaId);
              if (!cinemaMap[cid]) {
                cinemaMap[cid] = s.cinema;
                cinemaOpts.push({ id: cid, name: s.cinema });
              }
            });
            var allOpts = [{ id: 'all', name: 'Tất cả cụm rạp XiTrum' }].concat(cinemaOpts);
            qbCinema.innerHTML = allOpts.map(function (c) {
              return '<option value="' + escapeHtml(c.id) + '">' + escapeHtml(c.name) + '</option>';
            }).join('');
          }
          syncQbDates();
        }

        qbMovie.addEventListener('change', syncQbCinemas);
        if (qbCinema) qbCinema.addEventListener('change', syncQbDates);
        qbDate.addEventListener('change', syncQbTimes);
        qbTime.addEventListener('change', syncQbHref);
        syncQbCinemas();
      }

      // Hydrate Moveek-style Upcoming Showtimes Strip (#xt-upcoming-strip)
      var upcomingStrip = document.getElementById('xt-upcoming-strip');
      if (upcomingStrip && screenings.length) {
        var soonest = screenings.slice().sort(function (a, b) {
          return new Date(a.starts).getTime() - new Date(b.starts).getTime();
        }).slice(0, 8);
        upcomingStrip.innerHTML = soonest.map(function (s) {
          var p = vnDateParts(s.starts);
          var movie = bySlug[s.slug] || { title: s.film, poster: s.poster };
          var posterUrl = resolvePosterUrl(movie.poster || s.poster, s.slug);
          var href = 'chon-ghe.html?screening=' + encodeURIComponent(s.id) + '&movie=' + encodeURIComponent(s.slug);
          return '<a href="' + escapeHtml(href) + '" class="xt-quick-show-card group">' +
            '<img src="' + escapeHtml(posterUrl) + '" alt="' + escapeHtml(movie.title) + '" class="w-12 h-[68px] rounded-md object-cover shrink-0">' +
            '<div class="flex-1 min-w-0">' +
              '<div class="flex items-center justify-between gap-2">' +
                '<span class="font-mono text-title-md font-bold text-light-on-primary tabular-nums">' + escapeHtml(p.time) + '</span>' +
                '<span class="font-mono text-label-sm text-accent tabular-nums">' + escapeHtml(formatVnd(s.priceStd || 85000)) + '</span>' +
              '</div>' +
              '<p class="font-title text-label-lg text-light-on-primary truncate mt-0.5">' + escapeHtml(movie.title) + '</p>' +
              '<p class="font-body text-label-sm text-dark-on-surface-variant truncate">' + escapeHtml(s.cinema + ' • ' + (s.formatName || s.format || '2D')) + '</p>' +
            '</div>' +
          '</a>';
        }).join('');
      }

      // Hydrate Web Showtime Ticket Cards (#showtimes-grid) with REAL DB screenings + cinema filter + date filter
      var showtimesGrid = document.getElementById('showtimes-grid');
      var cinemaFilters = document.getElementById('home-cinema-filters');
      var dateFilters = document.getElementById('home-date-filters');
      var dock = document.getElementById('selection-dock');
      var dockMovie = document.getElementById('dock-movie');
      var dockMeta = document.getElementById('dock-meta');
      var dockCta = document.getElementById('dock-cta');
      if (showtimesGrid && screenings.length) {
        var activeCinemaId = cinemas[0] ? String(cinemas[0].id) : 'all';
        var activeDateKey = '';

        function availableDatesForCinema() {
          var pool = activeCinemaId === 'all'
            ? screenings
            : screenings.filter(function (s) { return String(s.cinemaId) === activeCinemaId; });
          var map = {};
          var list = [];
          pool.forEach(function (s) {
            var p = vnDateParts(s.starts);
            if (!map[p.dayKey]) {
              map[p.dayKey] = { key: p.dayKey, weekday: p.weekday, ddmm: p.ddmm, label: p.dayLabel, count: 0 };
              list.push(map[p.dayKey]);
            }
            map[p.dayKey].count += 1;
          });
          list.sort(function (a, b) { return a.key.localeCompare(b.key); });
          return list;
        }

        function renderDateButtons() {
          if (!dateFilters) return;
          var dates = availableDatesForCinema();
          if (!dates.some(function (d) { return d.key === activeDateKey; })) {
            activeDateKey = dates[0] ? dates[0].key : '';
          }
          dateFilters.innerHTML = dates.map(function (d) {
            var active = d.key === activeDateKey;
            return '<button type="button" data-home-date="' + escapeHtml(d.key) + '" aria-pressed="' + (active ? 'true' : 'false') + '" class="min-h-[48px] px-3 py-1.5 rounded-lg font-label text-label-sm flex flex-col items-center justify-center transition ' +
              (active
                ? 'bg-light-primary text-light-on-primary shadow-sm hover:brightness-110'
                : 'border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:brightness-95') +
              '"><span class="text-[11px] ' + (active ? 'opacity-90' : 'text-light-on-surface-variant') + '">' + escapeHtml(d.weekday) + '</span><span class="font-mono text-label-lg font-bold tabular-nums">' + escapeHtml(d.ddmm) + '</span></button>';
          }).join('');
          dateFilters.querySelectorAll('[data-home-date]').forEach(function (btn) {
            btn.addEventListener('click', function () {
              activeDateKey = btn.getAttribute('data-home-date') || '';
              renderDateButtons();
              renderShowtimeTickets();
            });
          });
        }

        function renderCinemaButtons() {
          if (!cinemaFilters) return;
          var opts = [{ id: 'all', name: 'Tất cả rạp' }].concat(cinemas.map(function (c) {
            return { id: String(c.id), name: c.name };
          }));
          cinemaFilters.innerHTML = opts.map(function (c) {
            var active = activeCinemaId === c.id;
            return '<button type="button" data-home-cinema="' + escapeHtml(c.id) + '" class="min-h-[40px] px-3 py-1.5 rounded-full font-label text-label-sm transition ' +
              (active ? 'bg-light-primary text-light-on-primary hover:brightness-110' : 'border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:brightness-95') +
              '">' + escapeHtml(c.name) + '</button>';
          }).join('');
          cinemaFilters.querySelectorAll('[data-home-cinema]').forEach(function (btn) {
            btn.addEventListener('click', function () {
              activeCinemaId = btn.getAttribute('data-home-cinema') || 'all';
              renderCinemaButtons();
              renderDateButtons();
              renderShowtimeTickets();
            });
          });
        }

        function renderShowtimeTickets() {
          var pool = activeCinemaId === 'all'
            ? screenings
            : screenings.filter(function (s) { return String(s.cinemaId) === activeCinemaId; });
          if (activeDateKey) {
            pool = pool.filter(function (s) { return vnDateParts(s.starts).dayKey === activeDateKey; });
          }
          var grouped = {};
          var order = [];
          pool.forEach(function (s) {
            if (!grouped[s.slug]) {
              grouped[s.slug] = [];
              order.push(s.slug);
            }
            grouped[s.slug].push(s);
          });
          if (!order.length) {
            showtimesGrid.innerHTML = '<div class="col-span-full rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-gutter-lg text-center text-light-on-surface-variant">Chưa có suất chiếu mở bán vào ngày này tại rạp đã chọn.</div>';
            return;
          }
          showtimesGrid.innerHTML = order.map(function (slug) {
            var list = grouped[slug];
            var pickedDay = activeDateKey || vnDateParts(list[0].starts).dayKey;
            var dayLabel = vnDateParts(list[0].starts).dayLabel;
            var sameDay = list.filter(function (s) { return vnDateParts(s.starts).dayKey === pickedDay; }).slice(0, 8);
            var movie = bySlug[slug] || { title: list[0].film, ratingAge: 'T13', duration: 110, genres: [], poster: list[0].poster };
            var posterUrl = resolvePosterUrl(movie.poster || list[0].poster, slug);
            var minPrice = Math.min.apply(null, sameDay.map(function (s) { return Number(s.priceStd || 85000); }));
            var fmt = sameDay[0].formatName || sameDay[0].format || '2D';
            var genresText = Array.isArray(movie.genres) && movie.genres.length ? movie.genres.join(', ') + ' • ' : '';
            var btns = sameDay.map(function (s) {
              var p = vnDateParts(s.starts);
              return '<button type="button" data-screening-id="' + escapeHtml(s.id) + '" data-slug="' + escapeHtml(slug) + '" data-date="' + escapeHtml(p.dayKey) + '" data-movie="' + escapeHtml(movie.title) + '" data-cinema="' + escapeHtml(s.cinema) + '" data-room="' + escapeHtml(s.room) + '" data-time="' + escapeHtml(p.time + ' · ' + p.dayLabel) + '" data-format="' + escapeHtml(s.formatName || s.format || '2D') + '" data-price="' + escapeHtml(formatVnd(s.priceStd)) + '" class="showtime-btn min-h-[44px] inline-flex items-center justify-center px-gutter-md py-gutter-sm rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:border-light-outline hover:bg-light-surface-container transition-colors duration-state-change"><span class="font-mono text-mono-md tabular-nums">' + escapeHtml(p.time) + '</span></button>';
            }).join('');
            return '<article class="flex flex-col sm:flex-row rounded-md bg-light-surface-container-lowest border border-light-outline-variant shadow-sm overflow-hidden">' +
              '<div class="flex-1 p-gutter-lg flex flex-col justify-between gap-gutter-md min-w-0">' +
                '<div class="flex flex-col sm:flex-row items-stretch sm:items-start gap-gutter-md">' +
                  '<a href="chi-tiet-phim.html?movie=' + escapeHtml(slug) + '" class="shrink-0"><img src="' + escapeHtml(posterUrl) + '" alt="' + escapeHtml(movie.title) + '" class="w-full aspect-[16/10] sm:w-16 sm:h-24 sm:aspect-auto rounded-md sm:rounded object-cover object-center shadow-sm"></a>' +
                  '<div class="flex-1 min-w-0 flex flex-col gap-1">' +
                    '<div class="flex flex-wrap items-center gap-gutter-xs">' +
                      '<span class="px-gutter-sm py-0.5 rounded bg-light-primary text-light-on-primary font-label text-label-sm">' + escapeHtml(fmt) + '</span>' +
                      '<span class="px-gutter-sm py-0.5 rounded bg-light-surface-variant text-light-on-surface font-label text-label-sm">' + escapeHtml(movie.ratingAge || 'P') + '</span>' +
                      '<span class="font-label text-label-sm text-light-on-surface-variant">' + escapeHtml(sameDay[0].cinema + ' • ' + dayLabel) + '</span>' +
                    '</div>' +
                    '<h3 class="font-headline text-title-lg text-light-on-surface leading-snug"><a href="chi-tiet-phim.html?movie=' + escapeHtml(slug) + '" class="hover:opacity-75 transition-opacity">' + escapeHtml(movie.title) + '</a></h3>' +
                    '<p class="font-body text-body-md text-light-on-surface-variant">' + escapeHtml(genresText + (movie.duration || 110) + ' phút') + '</p>' +
                  '</div>' +
                '</div>' +
                '<div class="pt-gutter-sm border-t border-dashed border-light-outline-variant flex flex-wrap items-center gap-gutter-sm">' + btns + '</div>' +
              '</div>' +
              '<div class="hidden sm:flex flex-col items-center justify-between w-4 bg-light-surface-container-lowest relative" aria-hidden="true">' +
                '<div class="w-4 h-2 rounded-b-full bg-light-surface-container-low border-b border-x border-light-outline-variant"></div>' +
                '<div class="flex-1 border-l-2 border-dashed border-light-outline-variant my-1"></div>' +
                '<div class="w-4 h-2 rounded-t-full bg-light-surface-container-low border-t border-x border-light-outline-variant"></div>' +
              '</div>' +
              '<div class="sm:w-36 bg-gradient-to-br from-light-primary to-light-secondary text-light-on-primary p-gutter-md flex sm:flex-col items-center justify-between gap-gutter-sm text-center shrink-0">' +
                '<span class="px-gutter-sm py-0.5 rounded-full bg-accent text-light-on-surface font-label text-label-sm whitespace-nowrap">VÉ XEM PHIM</span>' +
                '<div class="flex flex-col items-center"><span class="font-mono text-title-lg text-light-on-primary tabular-nums">' + escapeHtml(formatVnd(minPrice)) + '</span><span class="font-label text-label-sm text-light-on-primary-container">Giá từ / vé</span></div>' +
                '<a href="chon-ghe.html?screening=' + escapeHtml(sameDay[0].id) + '&movie=' + escapeHtml(slug) + '&date=' + escapeHtml(pickedDay) + '" class="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-light-on-primary/15 hover:bg-light-on-primary/25 text-light-on-primary font-label text-label-sm whitespace-nowrap">Chọn ghế →</a>' +
              '</div>' +
            '</article>';
          }).join('');

          showtimesGrid.querySelectorAll('.showtime-btn').forEach(function (btn) {
            btn.addEventListener('click', function () {
              showtimesGrid.querySelectorAll('.showtime-btn').forEach(function (b) {
                b.className = 'showtime-btn min-h-[44px] inline-flex items-center justify-center px-gutter-md py-gutter-sm rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:border-light-outline hover:bg-light-surface-container transition-colors duration-state-change';
              });
              btn.className = 'showtime-btn min-h-[44px] inline-flex items-center justify-center px-gutter-md py-gutter-sm rounded border border-light-primary bg-light-primary text-light-on-primary transition-colors duration-state-change';
              var sid = btn.getAttribute('data-screening-id') || '';
              var slug = btn.getAttribute('data-slug') || '';
              var dayKey = btn.getAttribute('data-date') || '';
              if (dock && dockMovie && dockMeta) {
                dockMovie.textContent = btn.getAttribute('data-movie') || '';
                dockMeta.textContent = (btn.getAttribute('data-cinema') || '') + ' • ' + (btn.getAttribute('data-room') || '') + ' • ' + (btn.getAttribute('data-time') || '') + ' • ' + (btn.getAttribute('data-format') || '') + ' • ' + (btn.getAttribute('data-price') || '') + '/vé';
                if (dockCta) {
                  dockCta.setAttribute('href', 'chon-ghe.html?screening=' + encodeURIComponent(sid) + '&movie=' + encodeURIComponent(slug) + (dayKey ? '&date=' + encodeURIComponent(dayKey) : ''));
                }
                dock.classList.remove('hidden');
              }
            });
          });
        }

        renderCinemaButtons();
        renderDateButtons();
        renderShowtimeTickets();
      }

      // Hydrate Coming Soon panel strictly from real SAP_CHIEU movies in DB
      var comingPanel = document.getElementById('panel-coming-soon');
      var comingMovies = movies.filter(function (m) { return m.status === 'SAP_CHIEU'; });
      if (comingPanel) {
        if (!comingMovies.length) {
          comingPanel.innerHTML = '<div class="col-span-full rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-gutter-lg text-center text-light-on-surface-variant">Hiện chưa có phim sắp chiếu.</div>';
        } else {
        comingPanel.innerHTML = comingMovies.map(function (m, idx) {
          var fallbackImg = idx % 2 === 0 ? '../assets/images/poster-hanh-tinh-cat.png' : '../assets/images/poster-khu-vuon-den-long.png';
          var posterImg = resolvePosterUrl(m.poster, m.slug) || fallbackImg;
          var rel = m.releaseDate ? new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit' }).format(new Date(m.releaseDate)) : 'Sắp chiếu';
          var genres = Array.isArray(m.genres) && m.genres.length ? m.genres.join(', ') + ' • ' : '';
          var isGhibli = String(m.director || '').indexOf('Miyazaki') !== -1;
          return '<article class="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant overflow-hidden shadow-sm flex flex-col">' +
            '<div class="relative aspect-[2/3] bg-dark-surface-container-lowest">' +
              '<img src="' + escapeHtml(posterImg) + '" alt="' + escapeHtml(m.title) + '" class="w-full h-full object-cover">' +
              (isGhibli ? '<span class="absolute top-gutter-sm left-gutter-sm px-gutter-sm py-0.5 rounded bg-dark-surface-container-lowest/85 text-light-on-primary font-label text-label-sm shadow-sm">Ghibli</span>' : '') +
              '<span class="absolute bottom-gutter-sm left-gutter-sm px-2.5 py-1 rounded-full bg-light-surface-container-lowest text-light-on-surface font-mono text-label-sm font-bold shadow">' + escapeHtml(rel) + '</span>' +
            '</div>' +
            '<div class="p-gutter-md flex flex-col gap-1">' +
              '<h3 class="font-headline text-title-lg text-light-on-surface"><a href="chi-tiet-phim.html?movie=' + escapeHtml(m.slug) + '" class="hover:opacity-75 transition-opacity">' + escapeHtml(m.title) + '</a></h3>' +
              '<p class="font-body text-body-md text-light-on-surface-variant">' + escapeHtml(genres + (m.duration || 105) + ' phút') + '</p>' +
            '</div>' +
          '</article>';
        }).join('');
        }
      }
    }

    // 2. Movie Detail page hydration (Web + Mobile)
    if (isDetail) {
      var params = new URLSearchParams(window.location.search);
      var reqSlug = params.get('movie') || '';
      var canonFallback = CANONICAL_MOVIE_BY_SLUG[reqSlug] ? Object.assign({ slug: reqSlug }, CANONICAL_MOVIE_BY_SLUG[reqSlug]) : null;
      var movie = bySlug[reqSlug] || canonFallback || movies.filter(function (m) { return slugify(m.title) === reqSlug; })[0] || movies[0];
      if (!movie) return;

      var movieScreenings = screenings.filter(function (s) { return s.slug === movie.slug; });
      var posterUrl = resolvePosterUrl(movie.poster, movie.slug);
      var bannerUrl = movie.bannerUrl || TRAILER_IMG_BY_SLUG[movie.slug] || (movie.banner ? resolvePosterUrl(movie.banner, movie.slug) : posterUrl);
      var firstShow = movieScreenings[0] || null;
      var firstShowDay = firstShow ? vnDateParts(firstShow.starts).dayKey : '';
      var bookHref = firstShow
        ? 'chon-ghe.html?screening=' + encodeURIComponent(firstShow.id) + '&movie=' + encodeURIComponent(movie.slug) + '&date=' + encodeURIComponent(firstShowDay)
        : 'chon-ghe.html?movie=' + encodeURIComponent(movie.slug);

      document.title = movie.title + ' — XiTrum Cinemas';
      document.querySelectorAll('[data-detail-title]').forEach(function (el) { el.textContent = movie.title; });
      document.querySelectorAll('[data-detail-breadcrumb]').forEach(function (el) { el.textContent = movie.title; });
      document.querySelectorAll('[data-detail-age]').forEach(function (el) { el.textContent = movie.ratingAge || 'P'; });
      document.querySelectorAll('[data-detail-duration]').forEach(function (el) { el.textContent = (movie.duration || 110) + ' phút'; });
      document.querySelectorAll('[data-detail-score]').forEach(function (el) {
        el.textContent = movie.score ? String(movie.score) + (movie.ratingCount ? ' (' + movie.ratingCount + ' đánh giá)' : ' / 10') : 'Sắp công bố';
      });
      var relStr = movie.releaseDate ? new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(movie.releaseDate)) : '';
      document.querySelectorAll('[data-detail-subtitle]').forEach(function (el) {
        el.textContent = (movie.originalTitle ? movie.originalTitle + ' • ' : '') + (relStr ? 'Khởi chiếu ' + relStr : '');
      });
      if (movie.description) {
        document.querySelectorAll('[data-detail-description]').forEach(function (el) { el.textContent = movie.description; });
      }
      var genresList = Array.isArray(movie.genres) && movie.genres.length ? movie.genres.join(', ') : 'Đang cập nhật';
      document.querySelectorAll('[data-detail-genres]').forEach(function (el) { el.textContent = genresList; });
      document.querySelectorAll('[data-detail-director]').forEach(function (el) { el.textContent = movie.director || 'Đang cập nhật'; });
      var castList = Array.isArray(movie.cast) && movie.cast.length ? movie.cast.join(', ') : 'Đang cập nhật';
      document.querySelectorAll('[data-detail-cast]').forEach(function (el) { el.textContent = castList; });

      var fmts = [];
      movieScreenings.forEach(function (s) {
        var f = s.formatName || s.format;
        if (f && fmts.indexOf(f) === -1) fmts.push(f);
      });
      if (fmts.length) {
        document.querySelectorAll('[data-detail-formats]').forEach(function (el) { el.textContent = fmts.join(' • '); });
      }
      document.querySelectorAll('[data-detail-poster]').forEach(function (img) {
        img.setAttribute('src', posterUrl);
        img.setAttribute('alt', movie.title);
      });
      document.querySelectorAll('[data-detail-banner],[data-detail-trailer-img],[data-detail-modal-img]').forEach(function (img) {
        img.setAttribute('src', bannerUrl);
        img.setAttribute('alt', movie.title);
      });
      var TRAILER_BY_SLUG = {
        'bien-nien-su-hanh-tinh-cat': 'Way9Dexny3w',
        'mua-dong-ha-noi-1946': 'qn1t_biQigc',
        'khu-vuon-den-long': 'ByXuk9QqQkk',
        'mat-ma-dem-mua': 'mqqft2x_Aa4',
        'anh-trang-phuong-nam': '0pdqf4P9MB8',
        'tieng-vong-dai-duong': 'd9MyW72ELq0'
      };
      function extractYouTubeId(rawUrl) {
        if (!rawUrl) return '';
        var m = String(rawUrl).match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([A-Za-z0-9_-]{11})/);
        return m ? m[1] : '';
      }
      var ytId = extractYouTubeId(movie.trailerUrl) || TRAILER_BY_SLUG[movie.slug] || 'Way9Dexny3w';
      var ytWatchUrl = 'https://www.youtube.com/watch?v=' + ytId;
      var ytEmbedUrl = 'https://www.youtube.com/embed/' + ytId + '?autoplay=1&rel=0';
      window.XiTrumCurrentTrailer = { id: ytId, watchUrl: ytWatchUrl, embedUrl: ytEmbedUrl, title: movie.title };

      var modalTitle = document.getElementById('trailer-modal-title');
      if (modalTitle) modalTitle.textContent = 'Trailer: ' + movie.title + ' (YouTube HD)';
      var mobileModalTitle = document.getElementById('m-trailer-title');
      if (mobileModalTitle) mobileModalTitle.textContent = 'Trailer: ' + movie.title;
      document.querySelectorAll('[data-detail-trailer-link]').forEach(function (a) {
        a.setAttribute('href', ytWatchUrl);
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
      });
      document.querySelectorAll('[data-detail-book-cta]').forEach(function (a) {
        a.setAttribute('href', bookHref);
      });

      // Render REAL date tabs and REAL cinema showtimes for this movie
      var dateTabs = document.getElementById('detail-date-tabs');
      var showGrid = document.getElementById('detail-showtimes-grid');
      if (dateTabs && showGrid) {
        if (!movieScreenings.length) {
          dateTabs.innerHTML = '';
          showGrid.innerHTML = '<div class="col-span-full rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-gutter-lg text-center text-light-on-surface-variant">Phim hiện chưa có suất chiếu mở bán. Vui lòng quay lại sau hoặc chọn phim đang chiếu khác.</div>';
          return;
        }
        var dayMap = {};
        var days = [];
        movieScreenings.forEach(function (s) {
          var p = vnDateParts(s.starts);
          if (!dayMap[p.dayKey]) {
            dayMap[p.dayKey] = { key: p.dayKey, label: p.dayLabel, items: [] };
            days.push(dayMap[p.dayKey]);
          }
          dayMap[p.dayKey].items.push(s);
        });
        var activeDay = days[0].key;

        function renderDetailDates() {
          dateTabs.innerHTML = days.map(function (d) {
            var active = d.key === activeDay;
            return '<button type="button" data-detail-day="' + escapeHtml(d.key) + '" class="detail-date-btn min-h-[44px] inline-flex items-center justify-center px-gutter-md py-gutter-xs rounded-full font-label text-label-sm ' +
              (active ? 'bg-light-primary text-light-on-primary' : 'bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface hover:border-light-primary') +
              '">' + escapeHtml(d.label) + '</button>';
          }).join('');
          dateTabs.querySelectorAll('[data-detail-day]').forEach(function (btn) {
            btn.addEventListener('click', function () {
              activeDay = btn.getAttribute('data-detail-day') || days[0].key;
              renderDetailDates();
              renderDetailShows();
            });
          });
        }

        function renderDetailShows() {
          var dayItems = (dayMap[activeDay] && dayMap[activeDay].items) || [];
          var byCinemaRoom = {};
          var groups = [];
          dayItems.forEach(function (s) {
            var key = s.cinema + '||' + s.room + '||' + (s.formatName || s.format || '2D');
            if (!byCinemaRoom[key]) {
              byCinemaRoom[key] = { cinema: s.cinema, room: s.room, format: s.formatName || s.format || '2D', items: [] };
              groups.push(byCinemaRoom[key]);
            }
            byCinemaRoom[key].items.push(s);
          });
          showGrid.innerHTML = groups.map(function (g) {
            var links = g.items.map(function (s) {
              var p = vnDateParts(s.starts);
              var href = 'chon-ghe.html?screening=' + encodeURIComponent(s.id) + '&movie=' + encodeURIComponent(movie.slug) + '&date=' + encodeURIComponent(p.dayKey);
              return '<a href="' + escapeHtml(href) + '" class="min-h-[44px] inline-flex flex-col items-center justify-center px-gutter-md py-1.5 rounded border border-light-outline-variant bg-light-surface-container-low hover:border-light-primary hover:bg-light-primary hover:text-light-on-primary transition-colors font-mono text-mono-md tabular-nums"><span>' + escapeHtml(p.time) + '</span><small class="text-[11px] opacity-75">' + escapeHtml(s.availableSeats + ' ghế trống') + '</small></a>';
            }).join('');
            return '<article class="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-gutter-lg shadow-sm flex flex-col gap-gutter-md">' +
              '<div class="flex items-start justify-between gap-gutter-sm">' +
                '<div><h3 class="font-headline text-title-lg text-light-on-surface">' + escapeHtml(g.cinema) + '</h3>' +
                '<span class="font-body text-body-md text-light-on-surface-variant">' + escapeHtml(g.room + ' • Giá từ ' + formatVnd(g.items[0].priceStd)) + '</span></div>' +
                '<span class="px-gutter-sm py-0.5 rounded bg-light-surface-variant text-light-primary font-label text-label-sm shrink-0">' + escapeHtml(g.format) + '</span>' +
              '</div>' +
              '<div class="flex flex-wrap gap-gutter-sm">' + links + '</div>' +
            '</article>';
          }).join('');
        }

        renderDetailDates();
        renderDetailShows();
      }
    }
  }

  // 8. UX-09: Friendly inline validation hints & textarea live character counters
  function initFriendlyFormEnhancements() {
    var emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    var phoneRe = /^(?:0|\+?84)[35789][0-9]{8}$/;

    function showFieldHint(input, msg) {
      var id = input.id ? input.id + '-xt-hint' : '';
      var hint = (id && document.getElementById(id)) || input.parentElement.querySelector('.xt-field-error');
      if (!msg) {
        if (hint) hint.remove();
        input.removeAttribute('aria-invalid');
        return;
      }
      if (!hint) {
        hint = document.createElement('p');
        if (id) hint.id = id;
        hint.className = 'xt-field-error';
        hint.setAttribute('role', 'alert');
        input.insertAdjacentElement('afterend', hint);
      }
      hint.textContent = msg;
      input.setAttribute('aria-invalid', 'true');
    }

    document.querySelectorAll('input[type="email"], input[type="tel"]').forEach(function (input) {
      if (input.closest('[data-otp-flow]')) return; // otp-flow.js handles its own inline feedback
      input.addEventListener('blur', function () {
        var val = (input.value || '').trim();
        if (!val) { showFieldHint(input, ''); return; }
        if (input.type === 'email' && !emailRe.test(val)) {
          showFieldHint(input, 'Email chưa đúng định dạng (ví dụ: ten@email.com).');
        } else if (input.type === 'tel' && !phoneRe.test(val.replace(/[\s().-]/g, ''))) {
          showFieldHint(input, 'Số điện thoại cần đủ 10 số di động Việt Nam (VD: 0901234567).');
        } else {
          showFieldHint(input, '');
        }
      });
      input.addEventListener('input', function () {
        if (input.getAttribute('aria-invalid') === 'true') showFieldHint(input, '');
      });
    });

    document.querySelectorAll('textarea[maxlength]').forEach(function (ta) {
      var max = Number(ta.getAttribute('maxlength') || 0);
      if (!max || ta.parentElement.querySelector('.xt-char-counter')) return;
      var counter = document.createElement('span');
      counter.className = 'xt-char-counter';
      counter.setAttribute('aria-live', 'polite');
      function update() {
        var len = (ta.value || '').length;
        counter.textContent = len + ' / ' + max + ' ký tự';
        counter.classList.toggle('is-near-limit', len >= max * 0.9);
      }
      ta.addEventListener('input', update);
      ta.insertAdjacentElement('afterend', counter);
      update();
    });
  }

  // 9. Real Login API + Persistent Customer Account Session (Web & Mobile)
  var DEMO_USER_KEY = 'xitrum_demo_user';

  function getInitials(name) {
    var parts = String(name || 'XT').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'XT';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[parts.length - 2][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function nameFromEmail(email) {
    var local = String(email || '').split('@')[0] || 'Thành viên';
    return local
      .replace(/[._-]+/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
      .map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); })
      .join(' ') || 'Thành viên XiTrum';
  }

  function readDemoUser() {
    try {
      var raw = window.localStorage.getItem(DEMO_USER_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function writeDemoUser(user) {
    try {
      if (user) window.localStorage.setItem(DEMO_USER_KEY, JSON.stringify(user));
      else window.localStorage.removeItem(DEMO_USER_KEY);
    } catch (_) {}
  }

  async function performLogout(redirectHref) {
    startNavProgress();
    try {
      await fetch('/api/tv2/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: '{}'
      });
    } catch (_) {}
    writeDemoUser(null);
    toast('Đã đăng xuất tài khoản.', 'info');
    if (redirectHref) smoothNavigate(redirectHref);
    else window.setTimeout(function () { window.location.reload(); }, prefersReducedMotion() ? 0 : 220);
  }

  function initLoginForms() {
    var emailInput = document.getElementById('login-email') || document.getElementById('m-login-email');
    var pwInput = document.getElementById('login-password') || document.getElementById('m-login-password');
    if (!emailInput || !pwInput) return;
    var form = emailInput.closest('form');
    if (!form) return;

    var alertBox = document.createElement('p');
    alertBox.id = 'xt-login-error';
    alertBox.setAttribute('role', 'alert');
    alertBox.hidden = true;
    alertBox.className = 'rounded-md border border-light-error/30 bg-light-error-container text-light-on-error-container px-3 py-2.5 text-body-md font-medium';
    var submitBtn = form.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.insertAdjacentElement('beforebegin', alertBox);
    else form.appendChild(alertBox);

    function showLoginError(msg) {
      alertBox.textContent = msg || '';
      alertBox.hidden = !msg;
      if (msg) shakeElement(alertBox);
    }

    var isMobilePage = window.location.pathname.replace(/\\/g, '/').toLowerCase().indexOf('/mobile/') !== -1;

    form.addEventListener('submit', async function (ev) {
      ev.preventDefault();
      showLoginError('');
      var email = (emailInput.value || '').trim();
      var password = pwInput.value || '';
      if (!email) {
        showLoginError('Vui lòng nhập email hoặc số điện thoại.');
        emailInput.focus();
        return;
      }
      if (!password) {
        showLoginError('Vui lòng nhập mật khẩu.');
        pwInput.focus();
        return;
      }

      try {
        var redirectDest = await withButtonFeedback(submitBtn, async function () {
          var res = await fetch('/api/tv2/login', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: email, password: password })
          });
          var ct = res.headers.get('content-type') || '';

          if (ct.indexOf('application/json') !== -1 && res.status !== 404) {
            var payload = await res.json().catch(function () { return {}; });
            if (!res.ok) {
              throw new Error(payload.message || 'Email hoặc mật khẩu không đúng.');
            }
            var sRes = await fetch('/api/tv2/session', { credentials: 'same-origin' });
            var session = sRes.ok ? await sRes.json().catch(function () { return null; }) : null;
            writeDemoUser(null);
            var nextParam = new URLSearchParams(window.location.search).get('next') || '';
            var safeNext = (/^(?:\.\.\/(?:web|mobile|staff|admin)\/)?[a-z0-9_-]+\.html(?:\?[^\s#]*)?$/i.test(nextParam)) ? nextParam : '';
            if (safeNext) return safeNext;
            if (session && (session.role === 'QUAN_LY_RAP' || session.role === 'ADMIN')) return '../admin/dashboard.html';
            if (session && (session.role === 'NHAN_VIEN_BAN_VE' || session.role === 'QUAN_LY_CA')) return '../staff/ban-ve-pos.html';
            return isMobilePage ? 'tai-khoan.html' : 'trang-chu.html';
          }

          writeDemoUser({
            name: nameFromEmail(email),
            email: email,
            role: 'KHACH_HANG',
            mode: 'demo'
          });
          return isMobilePage ? 'tai-khoan.html' : 'trang-chu.html';
        }, { minDelay: 320, loadingText: 'Đang đăng nhập...' });

        toast('Đăng nhập thành công! Đang chuyển trang...', 'success');
        smoothNavigate(redirectDest);
      } catch (err) {
        showLoginError((err && err.message) || 'Không kết nối được máy chủ đăng nhập. Thử lại sau.');
      }
    });
  }

  async function initCustomerSession() {
    var surface = detectSurface();
    if (surface.id !== 'web' && surface.id !== 'mobile') return;
    var path = window.location.pathname.replace(/\\/g, '/').toLowerCase();
    if (path.indexOf('dang-nhap.html') !== -1 || path.indexOf('dang-ky.html') !== -1 || path.indexOf('quen-mat-khau.html') !== -1) return;
    // Let tv2.js manage its own authenticated workspace header on TV2 pages if needed, while still syncing static headers
    var user = null;
    try {
      var res = await fetch('/api/tv2/session?optional=1', { credentials: 'same-origin' });
      var ct = res.headers.get('content-type') || '';
      if (ct.indexOf('application/json') !== -1 && res.status !== 404) {
        if (res.ok) {
          var payload = await res.json();
          if (payload && payload.authenticated !== false && payload.name) {
            user = payload;
            writeDemoUser(null);
          } else {
            writeDemoUser(null);
            user = null;
          }
        } else {
          // Real backend says 401/403 not logged in -> clear any stale demo user
          writeDemoUser(null);
          user = null;
        }
      } else {
        user = readDemoUser();
      }
    } catch (_) {
      user = readDemoUser();
    }

    if (!user || !user.name) return;

    var displayName = String(user.name).trim();
    var initials = getInitials(displayName);
    var roleDest = (user.role === 'QUAN_LY_RAP' || user.role === 'ADMIN')
      ? '../admin/dashboard.html'
      : (user.role === 'NHAN_VIEN_BAN_VE' || user.role === 'QUAN_LY_CA')
        ? '../staff/ban-ve-pos.html'
        : 've-cua-toi.html';

    // Hydrate Web header login button -> User account pill + Logout button
    var loginLink = document.querySelector('header a[href="dang-nhap.html"]');
    if (loginLink && surface.id === 'web') {
      var wrap = document.createElement('div');
      wrap.className = 'inline-flex items-center gap-1.5 shrink-0';
      wrap.setAttribute('data-xt-user-menu', 'true');

      var userLink = document.createElement('a');
      userLink.href = roleDest;
      userLink.className = 'min-h-[44px] inline-flex items-center gap-2 px-3 py-1.5 rounded border border-light-outline-variant bg-light-surface-container-low hover:border-light-primary text-light-on-surface transition-colors';
      userLink.innerHTML =
        '<span class="w-7 h-7 rounded-full bg-light-primary text-light-on-primary font-label text-label-sm inline-flex items-center justify-center shrink-0">' + escapeHtml(initials) + '</span>' +
        '<span class="hidden sm:inline font-label text-label-sm max-w-[130px] truncate">' + escapeHtml(displayName) + '</span>';

      var logoutBtn = document.createElement('button');
      logoutBtn.type = 'button';
      logoutBtn.setAttribute('data-xt-logout', 'true');
      logoutBtn.setAttribute('aria-label', 'Đăng xuất');
      logoutBtn.className = 'min-h-[44px] inline-flex items-center justify-center gap-1 px-2.5 sm:px-3 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface-variant hover:border-light-error hover:text-light-error font-label text-label-sm transition-colors';
      logoutBtn.innerHTML = '<span class="material-symbols-outlined text-title-md" aria-hidden="true">logout</span><span class="hidden md:inline">Đăng xuất</span>';
      logoutBtn.addEventListener('click', function () { void performLogout(); });

      wrap.appendChild(userLink);
      wrap.appendChild(logoutBtn);
      loginLink.replaceWith(wrap);
    }

    // Hydrate static "Trung Nguyên" header pill on web subpages (e.g. chi-tiet-phim.html)
    if (surface.id === 'web') {
      document.querySelectorAll('header a').forEach(function (a) {
        if (a.textContent && a.textContent.indexOf('Trung Nguyên') !== -1) {
          a.querySelectorAll('span').forEach(function (sp) {
            if (sp.textContent.trim() === 'Trung Nguyên') sp.textContent = displayName;
          });
        }
      });
    }

    // Hydrate Mobile account page (mobile/tai-khoan.html)
    if (surface.id === 'mobile' && path.indexOf('tai-khoan.html') !== -1) {
      var h1 = document.querySelector('main h1');
      if (h1) h1.textContent = displayName;
      var emailEl = h1 ? h1.nextElementSibling : null;
      if (emailEl && user.email) emailEl.textContent = user.email;
      document.querySelectorAll('main span').forEach(function (sp) {
        if (sp.textContent.trim() === 'TN') sp.textContent = initials;
      });
      var switchLink = document.querySelector('header a[href="dang-nhap.html"]');
      if (switchLink) {
        var mLogout = document.createElement('button');
        mLogout.type = 'button';
        mLogout.className = 'shrink-0 min-h-[44px] px-3 rounded-full border border-light-outline-variant bg-light-surface-container-lowest text-light-error font-label text-label-sm inline-flex items-center gap-1 whitespace-nowrap';
        mLogout.innerHTML = '<span class="material-symbols-outlined text-body-md" aria-hidden="true">logout</span><span>Đăng xuất</span>';
        mLogout.addEventListener('click', function () { void performLogout('dang-nhap.html'); });
        switchLink.replaceWith(mLogout);
      }
    }
  }

  // 9.5 Dynamic Cinema Color Theme Switcher (Customer default: Xanh IMAX; Staff/Admin default: Đỏ Rạp Phim)
  var THEME_STORAGE_KEY_WEB = 'xitrum_theme_palette';
  var THEME_STORAGE_KEY_OPS = 'xitrum_ops_theme_palette';
  var THEME_PRESETS = [
    { id: 'crimson', name: 'Đỏ Rạp Phim', swatch: 'conic-gradient(from 135deg, #B91C1C 0deg 180deg, #7F1D1D 180deg 300deg, #F59E0B 300deg 360deg)', snowGlow: '252, 165, 165' },
    { id: 'blue', name: 'Xanh IMAX', swatch: 'conic-gradient(from 135deg, #004AC6 0deg 180deg, #712AE2 180deg 300deg, #FACC15 300deg 360deg)', snowGlow: '148, 185, 235' },
    { id: 'emerald', name: 'Ngọc Lục Bảo', swatch: 'conic-gradient(from 135deg, #047857 0deg 180deg, #0E7490 180deg 300deg, #FACC15 300deg 360deg)', snowGlow: '110, 231, 183' },
    { id: 'violet', name: 'Tím Dolby', swatch: 'conic-gradient(from 135deg, #6D28D9 0deg 180deg, #BE185D 180deg 300deg, #38BDF8 300deg 360deg)', snowGlow: '196, 181, 253' },
    { id: 'amber', name: 'Cam Hoàng Hôn', swatch: 'conic-gradient(from 135deg, #C2410C 0deg 180deg, #B45309 180deg 300deg, #FDE047 300deg 360deg)', snowGlow: '253, 186, 116' },
    { id: 'midnight', name: 'Tối Rạp Phim', swatch: 'conic-gradient(from 135deg, #0F172A 0deg 180deg, #3B82F6 180deg 300deg, #FACC15 300deg 360deg)', snowGlow: '147, 197, 253' }
  ];
  var isOpsSurface = function () {
    var s = detectSurface().id;
    return s === 'staff' || s === 'admin';
  };
  var currentThemeStorageKey = function () {
    return isOpsSurface() ? THEME_STORAGE_KEY_OPS : THEME_STORAGE_KEY_WEB;
  };
  var defaultThemeForSurface = function () {
    return isOpsSurface() ? 'crimson' : 'blue';
  };
  var activeThemeId = defaultThemeForSurface();

  function getThemePreset(id) {
    return THEME_PRESETS.find(function (t) { return t.id === id; }) || getThemePreset(defaultThemeForSurface());
  }

  function applyTheme(id, opts) {
    var preset = THEME_PRESETS.find(function (t) { return t.id === id; }) || THEME_PRESETS.find(function (t) { return t.id === defaultThemeForSurface(); }) || THEME_PRESETS[0];
    activeThemeId = preset.id;
    var root = document.documentElement;
    if (opts && opts.animate && !prefersReducedMotion()) {
      root.classList.add('xt-theme-switching');
      window.setTimeout(function () { root.classList.remove('xt-theme-switching'); }, 320);
    }
    if (preset.id === 'blue') root.removeAttribute('data-xt-theme');
    else root.setAttribute('data-xt-theme', preset.id);
    if (!opts || opts.persist !== false) {
      try { window.localStorage.setItem(currentThemeStorageKey(), preset.id); } catch (_) {}
    }

    document.querySelectorAll('[data-theme-swatch]').forEach(function (btn) {
      var active = btn.getAttribute('data-theme-swatch') === preset.id;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      var dot = btn.querySelector('.xt-theme-swatch__dot');
      if (dot) dot.textContent = active ? '✓' : '';
    });
    document.querySelectorAll('[data-theme-toggle]').forEach(function (btn) {
      btn.setAttribute('title', 'Đổi màu giao diện (' + preset.name + ')');
      btn.setAttribute('aria-label', 'Đổi màu giao diện — hiện tại: ' + preset.name);
    });
    if (opts && opts.notify) {
      toast('Đã đổi giao diện sang ' + preset.name + '.', 'success');
    }
  }

  var openThemePopover = null;
  var openThemeToggle = null;
  function closeThemeMenu() {
    if (openThemePopover) openThemePopover.classList.remove('is-open');
    if (openThemeToggle) openThemeToggle.setAttribute('aria-expanded', 'false');
    openThemePopover = null;
    openThemeToggle = null;
  }

  function hydrateThemeWrap(wrap) {
    var toggle = wrap ? wrap.querySelector('[data-theme-toggle]') : null;
    if (!toggle || wrap.querySelector('.xt-theme-popover')) return;

    var popover = document.createElement('div');
    popover.className = 'xt-theme-popover';
    popover.setAttribute('role', 'dialog');
    popover.setAttribute('aria-label', 'Chọn màu giao diện');
    popover.innerHTML =
      '<div class="xt-theme-popover__title">' +
        '<span>Màu giao diện</span>' +
        '<span class="material-symbols-outlined text-[15px]" aria-hidden="true">palette</span>' +
      '</div>' +
      '<div class="xt-theme-swatches">' +
        THEME_PRESETS.map(function (t) {
          var isAct = t.id === activeThemeId;
          return '<button type="button" class="xt-theme-swatch' + (isAct ? ' is-active' : '') + '" data-theme-swatch="' + t.id + '" aria-pressed="' + (isAct ? 'true' : 'false') + '">' +
            '<span class="xt-theme-swatch__dot" style="background:' + t.swatch + '" aria-hidden="true">' + (isAct ? '✓' : '') + '</span>' +
            '<span class="xt-theme-swatch__name">' + escapeHtml(t.name) + '</span>' +
          '</button>';
        }).join('') +
      '</div>';
    wrap.appendChild(popover);

    toggle.addEventListener('click', function (ev) {
      ev.stopPropagation();
      var willOpen = !popover.classList.contains('is-open');
      closeThemeMenu();
      if (willOpen) {
        popover.classList.add('is-open');
        toggle.setAttribute('aria-expanded', 'true');
        openThemePopover = popover;
        openThemeToggle = toggle;
      }
    });

    popover.addEventListener('click', function (ev) {
      ev.stopPropagation();
      var swatch = ev.target && ev.target.closest ? ev.target.closest('[data-theme-swatch]') : null;
      if (!swatch) return;
      applyTheme(swatch.getAttribute('data-theme-swatch'), { animate: true, notify: true });
      closeThemeMenu();
    });
  }

  function mountThemeButton(container, opts) {
    if (!container || container.querySelector('[data-theme-wrap]')) return;
    var wrap = document.createElement('div');
    wrap.className = 'xt-theme-wrap';
    wrap.setAttribute('data-theme-wrap', 'true');
    var lightCls = opts && opts.light ? ' xt-theme-btn--light' : '';
    var preset = getThemePreset(activeThemeId);
    wrap.innerHTML =
      '<button type="button" data-theme-toggle aria-haspopup="true" aria-expanded="false" ' +
      'aria-label="Đổi màu giao diện — hiện tại: ' + escapeHtml(preset.name) + '" ' +
      'title="Đổi màu giao diện (' + escapeHtml(preset.name) + ')" class="xt-theme-btn' + lightCls + '">' +
        '<span class="xt-theme-btn__orb" aria-hidden="true"></span>' +
      '</button>';
    if (opts && opts.prepend && container.firstChild) container.insertBefore(wrap, container.firstChild);
    else container.appendChild(wrap);
    hydrateThemeWrap(wrap);
  }

  function ensureTopbarThemeAndSnowControls() {
    var surface = detectSurface();
    if (surface.id === 'staff') {
      var staffRight = document.getElementById('staff-header-account')?.parentElement || document.getElementById('staff-account')?.parentElement;
      if (staffRight) mountThemeButton(staffRight, { light: true, prepend: true });
      return;
    }
    if (surface.id !== 'web') return;
    if (document.querySelector('[data-theme-toggle]')) return;

    // On other web pages with a dark utility bar above <header>, mount Noel & Tuyết + circular theme button cleanly
    var header = document.querySelector('header');
    var topbar = header ? header.previousElementSibling : null;
    if (!topbar || topbar.tagName !== 'DIV') return;
    var inner = topbar.firstElementChild;
    if (!inner) return;
    var rightSlot = inner.lastElementChild;
    if (!rightSlot) return;

    topbar.classList.add('xt-noel-topbar');
    rightSlot.classList.remove('hidden');
    rightSlot.classList.add('flex', 'items-center', 'gap-2', 'sm:gap-3', 'shrink-0');

    var cluster = document.createElement('div');
    cluster.className = 'inline-flex items-center gap-2';
    cluster.innerHTML =
      '<button type="button" data-snow-toggle aria-pressed="true" aria-label="Bật hoặc tắt trang trí Noel và tuyết rơi" class="xt-snow-toggle">' +
        '<span class="xt-snow-toggle__dot" aria-hidden="true"></span>' +
        '<span class="material-symbols-outlined text-[15px] text-sky-300" aria-hidden="true">ac_unit</span>' +
        '<span class="hidden sm:inline">Noel &amp; Tuyết</span>' +
      '</button>' +
      '<div class="xt-theme-wrap" data-theme-wrap>' +
        '<button type="button" data-theme-toggle aria-haspopup="true" aria-expanded="false" aria-label="Đổi màu giao diện" title="Đổi màu giao diện" class="xt-theme-btn">' +
          '<span class="xt-theme-btn__orb" aria-hidden="true"></span>' +
        '</button>' +
      '</div>';
    rightSlot.insertBefore(cluster, rightSlot.firstChild);
  }

  function initThemeSwitcher() {
    var saved = '';
    try { saved = window.localStorage.getItem(currentThemeStorageKey()) || ''; } catch (_) {}
    applyTheme(saved || defaultThemeForSurface(), { animate: false, notify: false, persist: false });
    ensureTopbarThemeAndSnowControls();

    document.querySelectorAll('[data-theme-wrap]').forEach(hydrateThemeWrap);

    if (!window.__xtThemeEventsBound) {
      window.__xtThemeEventsBound = true;
      document.addEventListener('click', function () { closeThemeMenu(); });
      document.addEventListener('keydown', function (ev) {
        if (ev.key === 'Escape' && openThemePopover) {
          var backBtn = openThemeToggle;
          closeThemeMenu();
          if (backBtn) backBtn.focus();
        }
      });
    }
  }

  // 10. Moveek-inspired Noel Decorations (Fairy Lights + Santa Hat on Header Logo) + Canvas Snowfall
  function initNoelHeaderDecorations() {
    var surface = detectSurface();
    if (surface.id !== 'web') return;

    var header = document.querySelector('header');
    if (header && !header.querySelector('.xt-noel-lights')) {
      var lights = document.createElement('div');
      lights.className = 'xt-noel-lights';
      lights.setAttribute('aria-hidden', 'true');
      var bulbColors = ['#ff5a52', '#ffd166', '#5ee08a', '#6fb7ff'];
      var bulbAnim = ['a', 'b', 'c'];
      var wireD = 'M0,2 ';
      var bulbsSvg = '';
      var step = 72;
      for (var i = 0; i < 20; i++) {
        var x0 = i * step;
        var xm = x0 + step / 2;
        var x1 = x0 + step;
        wireD += 'Q' + xm + ',15 ' + x1 + ',2 ';
        var color = bulbColors[i % bulbColors.length];
        var anim = bulbAnim[i % bulbAnim.length];
        bulbsSvg +=
          '<rect x="' + (xm - 2.2).toFixed(1) + '" y="7.5" width="4.4" height="3.2" rx="1" fill="#334155"/>' +
          '<ellipse class="xt-noel-bulb xt-noel-bulb--' + anim + '" cx="' + xm.toFixed(1) + '" cy="13.5" rx="3.4" ry="4.6" fill="' + color + '" style="color:' + color + '"/>';
      }
      lights.innerHTML =
        '<svg viewBox="0 0 1440 24" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">' +
          '<path d="' + wireD + '" fill="none" stroke="rgba(51,65,85,0.45)" stroke-width="1.35"/>' +
          bulbsSvg +
        '</svg>';
      header.insertBefore(lights, header.firstChild);
    }

    // Add playful Santa Hat SVG on top-left corner of the XiTrum brand square logo
    var brandLink = header ? header.querySelector('a') : null;
    if (brandLink && !brandLink.querySelector('.xt-noel-hat')) {
      var logoBadge = brandLink.querySelector('span');
      if (logoBadge) {
        brandLink.classList.add('xt-noel-brand-link');
        logoBadge.classList.add('xt-noel-logo-wrap');
        var hat = document.createElement('span');
        hat.className = 'xt-noel-hat';
        hat.setAttribute('aria-hidden', 'true');
        hat.innerHTML =
          '<svg viewBox="0 0 36 28" fill="none" xmlns="http://www.w3.org/2000/svg">' +
            '<path d="M5 20 C7 8 18 3 29 9 C31 11 32 14 31 17 C25 14 20 14 14 17 C10 19 7 20 5 20 Z" fill="#DC2626"/>' +
            '<rect x="3" y="17" width="23" height="5.5" rx="2.75" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="1"/>' +
            '<circle cx="31.5" cy="17" r="3.6" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="1"/>' +
          '</svg>';
        logoBadge.appendChild(hat);
      }
    }
  }

  function initSnowfall() {
    var surface = detectSurface();
    if (surface.id !== 'web' && surface.id !== 'mobile') return;
    if (document.getElementById('xt-snow')) return;

    var STORAGE_KEY = 'xitrum_snow_enabled';
    var reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var enabled = true;
    try {
      var saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === '0') enabled = false;
    } catch (_) {}
    if (reducedMotion) enabled = false;

    initNoelHeaderDecorations();
    document.body.classList.toggle('xt-noel-off', !enabled);

    var canvas = document.createElement('canvas');
    canvas.id = 'xt-snow';
    canvas.setAttribute('aria-hidden', 'true');
    if (!enabled) canvas.classList.add('is-paused');
    document.body.appendChild(canvas);

    var ctx = canvas.getContext('2d');
    if (!ctx) return;

    var width = 0;
    var height = 0;
    var dpr = 1;
    var flakes = [];
    var rafId = null;
    var lastTime = 0;

    function createFlake(randomY) {
      var layer = Math.random();
      var radius = 1.15 + layer * 3.1;
      return {
        x: Math.random() * Math.max(width, 320),
        y: randomY ? Math.random() * Math.max(height, 480) : -radius - Math.random() * 40,
        r: radius,
        speedY: 16 + layer * 32,
        driftX: (Math.random() - 0.5) * 14,
        swayAmp: 6 + layer * 18,
        swayFreq: 0.45 + Math.random() * 0.85,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.35 + layer * 0.52
      };
    }

    function targetCount() {
      var area = width * height;
      var count = Math.round(area / 32000);
      return Math.max(18, Math.min(46, count));
    }

    function resize() {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      var desired = targetCount();
      while (flakes.length < desired) flakes.push(createFlake(true));
      if (flakes.length > desired) flakes.length = desired;
    }

    function drawFrame(now) {
      rafId = null;
      if (!enabled || document.visibilityState === 'hidden') return;

      var dt = lastTime ? Math.min((now - lastTime) / 1000, 0.05) : 0.016;
      lastTime = now;
      var sec = now * 0.001;

      ctx.clearRect(0, 0, width, height);
      for (var i = 0; i < flakes.length; i++) {
        var f = flakes[i];
        f.y += f.speedY * dt;
        f.x += (f.driftX + Math.sin(sec * f.swayFreq + f.phase) * f.swayAmp) * dt;

        if (f.y - f.r > height) {
          flakes[i] = createFlake(false);
          continue;
        }
        if (f.x < -12) f.x = width + 10;
        else if (f.x > width + 12) f.x = -10;

        // Subtle theme-tinted outer ring keeps flakes visible on white sections without clutter
        var glowRgb = getThemePreset(activeThemeId).snowGlow || '148, 185, 235';
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r + 0.6, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(' + glowRgb + ', ' + (f.alpha * 0.3).toFixed(3) + ')';
        ctx.fill();

        // Crisp bright snow core shines on dark cinema sections
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 255, 255, ' + f.alpha.toFixed(3) + ')';
        ctx.fill();
      }

      rafId = window.requestAnimationFrame(drawFrame);
    }

    function start() {
      if (rafId || !enabled || document.visibilityState === 'hidden') return;
      lastTime = 0;
      rafId = window.requestAnimationFrame(drawFrame);
    }

    function stop() {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      ctx.clearRect(0, 0, width, height);
    }

    function syncToggles() {
      document.querySelectorAll('[data-snow-toggle]').forEach(function (btn) {
        btn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
      });
    }

    document.querySelectorAll('[data-snow-toggle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        enabled = !enabled;
        canvas.classList.toggle('is-paused', !enabled);
        document.body.classList.toggle('xt-noel-off', !enabled);
        try { window.localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0'); } catch (_) {}
        syncToggles();
        if (enabled) {
          start();
          toast('Đã bật trang trí Noel & tuyết rơi.', 'info');
        } else {
          stop();
          toast('Đã tắt trang trí Noel & tuyết rơi.', 'info');
        }
      });
    });

    window.addEventListener('resize', resize, { passive: true });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') stop();
      else start();
    });

    resize();
    syncToggles();
    if (enabled) start();
  }

  // Static fallback sync for Quick Booker when backend API is offline
  function initQuickBookerFallback() {
    var qbMovie = document.getElementById('qb-movie');
    var qbSubmit = document.getElementById('qb-submit');
    if (!qbMovie || !qbSubmit) return;
    qbMovie.addEventListener('change', function () {
      var slug = qbMovie.value || slugify(qbMovie.options[qbMovie.selectedIndex]?.text || '');
      if (slug) qbSubmit.setAttribute('href', 'chon-ghe.html?movie=' + encodeURIComponent(slug));
    });
  }

  function mountShell() {
    ensureFavicon();
    ensureSkipLink();
    initResponsiveDrawer();
  }

  mountShell();
  initMotionFeedback();
  initThemeSwitcher();
  initMovieSearch();
  initPortalFilter();
  initQuickBookerFallback();
  initSnowfall();
  void initPublicCatalogHydration();
  initFriendlyFormEnhancements();
  initLoginForms();
  void initCustomerSession();

  window.XiTrumUI = {
    getState: function () { return Object.assign({}, uiState); },
    mountShell: mountShell,
    openDrawer: function () { syncOverlays(core.openDrawer(uiState)); },
    closeDrawer: function () { syncOverlays(core.closeDrawer(uiState)); },
    openSearch: function () { syncOverlays(core.openSearch(uiState)); },
    closeSearch: function () { syncOverlays(core.closeSearch(uiState)); },
    toast: toast,
    showToast: function (msg, variant) { toast(msg, variant || 'info'); },
    withButtonFeedback: withButtonFeedback,
    pulse: pulseElement,
    enter: triggerEnter,
    shake: shakeElement,
    navigate: smoothNavigate,
    startProgress: startNavProgress,
    doneProgress: doneNavProgress,
    setTheme: function (id) { applyTheme(id, { animate: true, notify: true }); },
    getTheme: function () { return activeThemeId; },
    mountThemeButton: mountThemeButton
  };
})();
