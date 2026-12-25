/* Pure UI shell state machine & filter helpers for XiTrum Cinemas.
 * Loaded in the browser as window.XiTrumCore and imported by Node verification checks.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.XiTrumCore = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  var VALID_ROLES = ['all', 'web', 'mobile', 'admin', 'staff'];

  function normalizeText(value) {
    if (typeof value !== 'string') return '';
    return value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'd')
      .toLowerCase()
      .trim();
  }

  function createInitialState() {
    return {
      drawerOpen: false,
      searchOpen: false,
      searchQuery: '',
      portalRole: 'all',
      portalQuery: ''
    };
  }

  function openDrawer(state) {
    if (!state || typeof state !== 'object') {
      throw new TypeError('State object is required');
    }
    return {
      drawerOpen: true,
      searchOpen: false,
      searchQuery: state.searchQuery || '',
      portalRole: state.portalRole || 'all',
      portalQuery: state.portalQuery || ''
    };
  }

  function closeDrawer(state) {
    if (!state || typeof state !== 'object') {
      throw new TypeError('State object is required');
    }
    return {
      drawerOpen: false,
      searchOpen: Boolean(state.searchOpen),
      searchQuery: state.searchQuery || '',
      portalRole: state.portalRole || 'all',
      portalQuery: state.portalQuery || ''
    };
  }

  function openSearch(state) {
    if (!state || typeof state !== 'object') {
      throw new TypeError('State object is required');
    }
    return {
      drawerOpen: false,
      searchOpen: true,
      searchQuery: state.searchQuery || '',
      portalRole: state.portalRole || 'all',
      portalQuery: state.portalQuery || ''
    };
  }

  function closeSearch(state) {
    if (!state || typeof state !== 'object') {
      throw new TypeError('State object is required');
    }
    return {
      drawerOpen: Boolean(state.drawerOpen),
      searchOpen: false,
      searchQuery: '',
      portalRole: state.portalRole || 'all',
      portalQuery: state.portalQuery || ''
    };
  }

  function closeAllOverlays(state) {
    if (!state || typeof state !== 'object') {
      throw new TypeError('State object is required');
    }
    return {
      drawerOpen: false,
      searchOpen: false,
      searchQuery: '',
      portalRole: state.portalRole || 'all',
      portalQuery: state.portalQuery || ''
    };
  }

  function setSearchQuery(state, query) {
    if (!state || typeof state !== 'object') {
      throw new TypeError('State object is required');
    }
    if (typeof query !== 'string') {
      throw new TypeError('Search query must be a string');
    }
    if (!state.searchOpen) {
      throw new Error('Cannot update search query while search is closed');
    }
    return {
      drawerOpen: false,
      searchOpen: true,
      searchQuery: query.slice(0, 80),
      portalRole: state.portalRole || 'all',
      portalQuery: state.portalQuery || ''
    };
  }

  function setPortalRole(state, role) {
    if (!state || typeof state !== 'object') {
      throw new TypeError('State object is required');
    }
    if (VALID_ROLES.indexOf(role) === -1) {
      throw new RangeError('Invalid portal role: ' + String(role));
    }
    return {
      drawerOpen: Boolean(state.drawerOpen),
      searchOpen: Boolean(state.searchOpen),
      searchQuery: state.searchQuery || '',
      portalRole: role,
      portalQuery: state.portalQuery || ''
    };
  }

  function setPortalQuery(state, query) {
    if (!state || typeof state !== 'object') {
      throw new TypeError('State object is required');
    }
    if (typeof query !== 'string') {
      throw new TypeError('Portal query must be a string');
    }
    return {
      drawerOpen: Boolean(state.drawerOpen),
      searchOpen: Boolean(state.searchOpen),
      searchQuery: state.searchQuery || '',
      portalRole: state.portalRole || 'all',
      portalQuery: query.slice(0, 80)
    };
  }

  function filterMovies(catalog, query) {
    if (!Array.isArray(catalog)) {
      throw new TypeError('Catalog must be an array');
    }
    var needle = normalizeText(query || '');
    if (!needle) return catalog.slice();
    return catalog.filter(function (movie) {
      var haystack = normalizeText(
        [movie.title, movie.genre, movie.format, movie.rating, movie.age].join(' ')
      );
      return haystack.indexOf(needle) !== -1;
    });
  }

  function filterPortalScreens(screens, role, query) {
    if (!Array.isArray(screens)) {
      throw new TypeError('Screens must be an array');
    }
    if (VALID_ROLES.indexOf(role) === -1) {
      throw new RangeError('Invalid portal role: ' + String(role));
    }
    var needle = normalizeText(query || '');
    return screens.filter(function (item) {
      var roleMatch = role === 'all' || item.role === role;
      if (!roleMatch) return false;
      if (!needle) return true;
      var haystack = normalizeText([item.title, item.path, item.role, item.keywords || ''].join(' '));
      return haystack.indexOf(needle) !== -1;
    });
  }

  return {
    VALID_ROLES: VALID_ROLES,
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
});
