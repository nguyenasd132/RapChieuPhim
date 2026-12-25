(function () {
  var core = window.XiTrumCore || (function () {
    var VALID_ROLES = ['all', 'web', 'mobile', 'admin', 'staff'];
    function normalizeText(value) {
      if (typeof value !== 'string') return '';
      return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase().trim();
    }
    function createInitialState() {
      return { drawerOpen: false, searchOpen: false, searchQuery: '', portalRole: 'all', portalQuery: '' };
    }
    function openDrawer(s) { return { drawerOpen: true, searchOpen: false, searchQuery: s.searchQuery || '', portalRole: s.portalRole || 'all', portalQuery: s.portalQuery || '' }; }
    function closeDrawer(s) { return { drawerOpen: false, searchOpen: Boolean(s.searchOpen), searchQuery: s.searchQuery || '', portalRole: s.portalRole || 'all', portalQuery: s.portalQuery || '' }; }
    function openSearch(s) { return { drawerOpen: false, searchOpen: true, searchQuery: s.searchQuery || '', portalRole: s.portalRole || 'all', portalQuery: s.portalQuery || '' }; }
    function closeSearch(s) { return { drawerOpen: Boolean(s.drawerOpen), searchOpen: false, searchQuery: '', portalRole: s.portalRole || 'all', portalQuery: s.portalQuery || '' }; }
    function closeAllOverlays(s) { return { drawerOpen: false, searchOpen: false, searchQuery: '', portalRole: s.portalRole || 'all', portalQuery: s.portalQuery || '' }; }
    function setSearchQuery(s, q) { return { drawerOpen: false, searchOpen: true, searchQuery: String(q || '').slice(0, 80), portalRole: s.portalRole || 'all', portalQuery: s.portalQuery || '' }; }
    function setPortalRole(s, r) { return { drawerOpen: Boolean(s.drawerOpen), searchOpen: Boolean(s.searchOpen), searchQuery: s.searchQuery || '', portalRole: VALID_ROLES.indexOf(r) !== -1 ? r : 'all', portalQuery: s.portalQuery || '' }; }
    function setPortalQuery(s, q) { return { drawerOpen: Boolean(s.drawerOpen), searchOpen: Boolean(s.searchOpen), searchQuery: s.searchQuery || '', portalRole: s.portalRole || 'all', portalQuery: String(q || '').slice(0, 80) }; }
    function filterMovies(catalog, query) {
      var needle = normalizeText(query || '');
      if (!needle) return catalog.slice();
      return catalog.filter(function (m) {
        return normalizeText([m.title, m.genre, m.format, m.rating, m.age].join(' ')).indexOf(needle) !== -1;
      });
    }
    function filterPortalScreens(screens, role, query) {
      var needle = normalizeText(query || '');
      return screens.filter(function (item) {
        if (role !== 'all' && item.role !== role) return false;
        if (!needle) return true;
        return normalizeText([item.title, item.path, item.role, item.keywords || ''].join(' ')).indexOf(needle) !== -1;
      });
    }
    return {
      normalizeText: normalizeText,
      createInitialState: createInitialState,
      openDrawer: openDrawer,
      closeDrawer: closeDrawer,
      openSearch: openSearch,
      closeSearch: closeSearch,
      closeAllOverlays: closeAllOverlays,
      setSearchQuery: setSearchQuery,
      setPortalRole: setPortalRole,
      setPortalQuery: setPortalQuery,
      filterMovies: filterMovies,
      filterPortalScreens: filterPortalScreens
    };
  })();

  var uiState = core.createInitialState();
  var lastTriggerEl = null;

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

  // 3. Skip-to-content accessibility link
  var mainEl = document.querySelector('main');
  if (mainEl && !document.querySelector('.xt-skip-link')) {
    if (!mainEl.id) mainEl.id = 'main-content';
    var skipLink = document.createElement('a');
    skipLink.href = '#' + mainEl.id;
    skipLink.className = 'xt-skip-link';
    skipLink.textContent = 'Bỏ qua điều hướng';
    document.body.insertBefore(skipLink, document.body.firstChild);
  }

  // 4. Shared backdrop & toast region
  var backdropEl = null;
  function ensureBackdrop() {
    if (backdropEl) return backdropEl;
    backdropEl = document.createElement('div');
    backdropEl.className = 'xt-overlay-backdrop';
    backdropEl.setAttribute('aria-hidden', 'true');
    backdropEl.addEventListener('click', function () {
      syncOverlays(core.closeAllOverlays(uiState));
    });
    document.body.appendChild(backdropEl);
    return backdropEl;
  }

  var toastRegion = null;
  function toast(message, variant) {
    if (!toastRegion) {
      toastRegion = document.createElement('div');
      toastRegion.className = 'xt-toast-region';
      toastRegion.setAttribute('aria-live', 'polite');
      document.body.appendChild(toastRegion);
    }
    var item = document.createElement('div');
    item.className = 'xt-toast xt-toast--' + (variant || 'info');
    item.setAttribute('role', 'status');
    item.textContent = String(message || '');
    toastRegion.appendChild(item);
    window.setTimeout(function () {
      item.remove();
    }, 3200);
  }

  // 5. Universal Responsive Navigation Drawer (for web, admin, staff pages with hidden desktop nav)
  var drawerEl = null;
  var searchModalEl = null;
  var searchInputEl = null;

  function syncOverlays(nextState) {
    uiState = nextState;
    var anyOpen = uiState.drawerOpen || uiState.searchOpen;
    if (backdropEl) {
      backdropEl.classList.toggle('is-open', anyOpen);
      backdropEl.setAttribute('aria-hidden', anyOpen ? 'false' : 'true');
    }
    if (drawerEl) {
      drawerEl.classList.toggle('is-open', uiState.drawerOpen);
      drawerEl.setAttribute('aria-hidden', uiState.drawerOpen ? 'false' : 'true');
    }
    if (searchModalEl) {
      searchModalEl.classList.toggle('is-open', uiState.searchOpen);
      searchModalEl.setAttribute('aria-hidden', uiState.searchOpen ? 'false' : 'true');
    }
    document.body.style.overflow = anyOpen ? 'hidden' : '';
    if (!anyOpen && lastTriggerEl && typeof lastTriggerEl.focus === 'function') {
      lastTriggerEl.focus();
      lastTriggerEl = null;
    }
  }

  function detectSurface() {
    var path = window.location.pathname.replace(/\\/g, '/').toLowerCase();
    if (path.indexOf('/admin/') !== -1) return { id: 'admin', label: 'XiTrum Admin', sub: 'Cổng quản trị rạp', icon: 'admin_panel_settings', portalHref: '../index.html' };
    if (path.indexOf('/staff/') !== -1) return { id: 'staff', label: 'XiTrum Staff', sub: 'Cổng nhân viên rạp', icon: 'badge', portalHref: '../index.html' };
    if (path.indexOf('/mobile/') !== -1) return { id: 'mobile', label: 'XiTrum Mobile', sub: 'Đặt vé nhanh', icon: 'theaters', portalHref: '../index.html' };
    if (path.indexOf('/web/') !== -1) return { id: 'web', label: 'XiTrum Cinemas', sub: 'Đặt vé trực tuyến', icon: 'theaters', portalHref: '../index.html' };
    return { id: 'portal', label: 'XiTrum Cinemas', sub: 'Danh mục giao diện', icon: 'theaters', portalHref: 'index.html' };
  }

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

    var links = Array.prototype.slice.call(sourceNav.querySelectorAll('a[href]')).map(function (a) {
      var iconEl = a.querySelector('.material-symbols-outlined');
      var text = a.textContent.replace(iconEl ? iconEl.textContent : '', '').trim();
      var href = a.getAttribute('href') || '#';
      var isActive = a.getAttribute('aria-current') === 'page' || a.className.indexOf('bg-light-primary') !== -1 || a.className.indexOf('border-light-primary') !== -1;
      return { href: href, label: text, icon: iconEl ? iconEl.textContent.trim() : 'chevron_right', active: isActive };
    });

    if (!links.length) return;

    var trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.setAttribute('data-nav-toggle', 'true');
    trigger.setAttribute('aria-label', 'Mở menu điều hướng');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.className = 'xt-nav-trigger ' + (hiddenAside ? 'xt-nav-trigger--lg' : 'xt-nav-trigger--md');
    trigger.innerHTML = '<span class="material-symbols-outlined text-title-lg" aria-hidden="true">menu</span>';

    var headerInner = header.firstElementChild;
    var insertionHost = (headerInner && headerInner.tagName === 'DIV' && header.children.length === 1) ? headerInner : header;
    insertionHost.insertBefore(trigger, insertionHost.firstChild);

    ensureBackdrop();
    drawerEl = document.createElement('aside');
    drawerEl.id = 'xt-mobile-drawer';
    drawerEl.className = 'xt-drawer';
    drawerEl.setAttribute('role', 'dialog');
    drawerEl.setAttribute('aria-modal', 'true');
    drawerEl.setAttribute('aria-label', 'Menu điều hướng ' + surface.label);
    drawerEl.setAttribute('aria-hidden', 'true');

    var navHtml = links.map(function (item) {
      return '<a href="' + item.href + '" class="xt-drawer__link' + (item.active ? ' is-active' : '') + '">' +
        '<span class="material-symbols-outlined text-title-md" aria-hidden="true">' + item.icon + '</span>' +
        '<span>' + item.label + '</span>' +
        '</a>';
    }).join('');

    drawerEl.innerHTML =
      '<div class="xt-drawer__head">' +
        '<div class="xt-drawer__brand">' +
          '<span class="xt-drawer__logo"><span class="material-symbols-outlined text-title-md icon-filled" aria-hidden="true">' + surface.icon + '</span></span>' +
          '<div><div class="xt-drawer__title">' + surface.label + '</div><div class="xt-drawer__sub">' + surface.sub + '</div></div>' +
        '</div>' +
        '<button type="button" class="xt-drawer__close" data-drawer-close aria-label="Đóng menu"><span class="material-symbols-outlined text-title-md" aria-hidden="true">close</span></button>' +
      '</div>' +
      '<nav class="xt-drawer__nav" aria-label="Điều hướng di động">' + navHtml + '</nav>' +
      '<div class="xt-drawer__foot">' +
        '<a href="' + surface.portalHref + '" class="xt-drawer__portal"><span class="material-symbols-outlined text-body-lg" aria-hidden="true">apps</span><span>Danh mục 34 màn hình</span></a>' +
      '</div>';

    document.body.appendChild(drawerEl);

    trigger.addEventListener('click', function () {
      lastTriggerEl = trigger;
      syncOverlays(core.openDrawer(uiState));
      trigger.setAttribute('aria-expanded', 'true');
      var closeBtn = drawerEl.querySelector('[data-drawer-close]');
      if (closeBtn) closeBtn.focus();
    });

    drawerEl.querySelector('[data-drawer-close]').addEventListener('click', function () {
      syncOverlays(core.closeDrawer(uiState));
      trigger.setAttribute('aria-expanded', 'false');
    });

    drawerEl.querySelectorAll('a').forEach(function (a) {
      a.addEventListener('click', function () {
        syncOverlays(core.closeDrawer(uiState));
        trigger.setAttribute('aria-expanded', 'false');
      });
    });
  }

  // 6. Live Movie Search Modal (wires all "Tìm kiếm phim" buttons on web & mobile)
  var FALLBACK_MOVIES = [
    { title: 'Biên Niên Sử Hành Tinh Cát', genre: 'Viễn tưởng • 154 phút', format: 'IMAX Laser', age: 'T16', rating: '9.2', detailHref: 'chi-tiet-phim.html', seatHref: 'chon-ghe.html' },
    { title: 'Biệt Đội Sấm Sét', genre: 'Hành động • 128 phút', format: '2D Phụ đề', age: 'T13', rating: '8.7', detailHref: 'chi-tiet-phim.html', seatHref: 'chon-ghe.html' },
    { title: 'Mật Danh Bóng Đêm', genre: 'Trinh thám • 118 phút', format: '4DX', age: 'T16', rating: '8.5', detailHref: 'chi-tiet-phim.html', seatHref: 'chon-ghe.html' },
    { title: 'Khu Rừng Phép Thuật', genre: 'Hoạt hình • 104 phút', format: '2D Lồng tiếng', age: 'P', rating: '9.0', detailHref: 'chi-tiet-phim.html', seatHref: 'chon-ghe.html' },
    { title: 'Chuyến Tàu Hoàng Hôn', genre: 'Tâm lý • 112 phút', format: '2D Phụ đề', age: 'T13', rating: '8.4', detailHref: 'chi-tiet-phim.html', seatHref: 'chon-ghe.html' }
  ];

  function extractMoviesFromDom() {
    var seen = {};
    var items = [];
    document.querySelectorAll('article').forEach(function (card) {
      var h = card.querySelector('h2, h3');
      if (!h) return;
      var title = h.textContent.trim();
      if (!title || title.length < 3 || seen[title]) return;
      var hasPoster = Boolean(card.querySelector('img'));
      if (!hasPoster) return;
      seen[title] = true;
      var metaEl = card.querySelector('p');
      items.push({
        title: title,
        genre: metaEl ? metaEl.textContent.trim() : 'Đang chiếu tại XiTrum',
        format: card.textContent.indexOf('IMAX') !== -1 ? 'IMAX' : (card.textContent.indexOf('4DX') !== -1 ? '4DX' : '2D'),
        age: (card.textContent.match(/\b(T18|T16|T13|P|K)\b/) || [''])[0] || 'T13',
        rating: (card.textContent.match(/\b([789]\.\d)\b/) || [''])[0] || '8.8',
        detailHref: 'chi-tiet-phim.html',
        seatHref: 'chon-ghe.html'
      });
    });
    return items.length >= 2 ? items : FALLBACK_MOVIES;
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
          '<input id="xt-movie-search-input" type="search" placeholder="Tìm tên phim, thể loại, định dạng (VD: IMAX, Hành Tinh Cát)..." autocomplete="off">' +
          '<span class="xt-search-kbd">ESC</span>' +
          '<button type="button" data-search-close aria-label="Đóng tìm kiếm" class="inline-flex items-center justify-center w-8 h-8 rounded hover:bg-light-surface-container text-light-on-surface-variant">' +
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
        resultsEl.innerHTML = '<div class="xt-search-empty">Không tìm thấy phim phù hợp với "' + query.replace(/</g, '&lt;') + '". Thử từ khóa khác nhé.</div>';
        return;
      }
      resultsEl.innerHTML = list.map(function (m) {
        return '<div class="xt-search-item">' +
          '<div class="xt-search-item__info">' +
            '<p class="xt-search-item__title">' + m.title + '</p>' +
            '<p class="xt-search-item__meta">' + m.format + ' • ' + m.age + ' • ★ ' + m.rating + ' • ' + m.genre + '</p>' +
          '</div>' +
          '<div class="xt-search-item__actions">' +
            '<a href="' + m.detailHref + '" class="px-3 py-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:border-light-primary text-label-sm font-label whitespace-nowrap">Chi tiết</a>' +
            '<a href="' + m.seatHref + '" class="px-3 py-1.5 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container text-label-sm font-label whitespace-nowrap">Chọn ghế</a>' +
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

  // Global Escape handler
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && (uiState.drawerOpen || uiState.searchOpen)) {
      syncOverlays(core.closeAllOverlays(uiState));
      var trigger = document.querySelector('[data-nav-toggle]');
      if (trigger) trigger.setAttribute('aria-expanded', 'false');
    }
  });

  initResponsiveDrawer();
  initMovieSearch();
  initPortalFilter();

  window.XiTrumUI = {
    getState: function () { return Object.assign({}, uiState); },
    openDrawer: function () { syncOverlays(core.openDrawer(uiState)); },
    closeDrawer: function () { syncOverlays(core.closeDrawer(uiState)); },
    openSearch: function () { syncOverlays(core.openSearch(uiState)); },
    closeSearch: function () { syncOverlays(core.closeSearch(uiState)); },
    toast: toast
  };
})();
