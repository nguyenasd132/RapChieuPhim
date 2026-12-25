/**
 * Comprehensive live API + PostgreSQL contract & edge-case checker
 * Tests Customer, Staff (Cashier + Shift Lead), and Admin/Manager endpoints
 * Verifies: valid 2xx on clean input, clean 4xx (NEVER 500) on planted invalid/unauthorized input.
 */

const BASE = process.env.XITRUM_URL || 'http://127.0.0.1:3000';

class SessionClient {
  constructor(label) {
    this.label = label;
    this.cookie = '';
  }
  async req(method, path, body) {
    const headers = {};
    if (this.cookie) headers['Cookie'] = this.cookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(BASE + path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      const m = setCookie.match(/([^;]+)/);
      if (m) this.cookie = m[1];
    }
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('application/json') ? await res.json().catch(() => null) : await res.text();
    return { status: res.status, data, ct };
  }
  async login(email, password = 'XiTrum@12345') {
    return this.req('POST', '/api/tv2/login', { email, password });
  }
}

const results = [];
function check(name, pass, detail) {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'} | ${name.padEnd(46)} | ${detail}`);
}

// 1. Public & Auth
const anon = new SessionClient('anon');
{
  const r = await anon.req('GET', '/api/tv2/public/catalog');
  check('GET /public/catalog (200)', r.status === 200 && Array.isArray(r.data?.movies) && r.data.movies.length > 0, `status=${r.status}, movies=${r.data?.movies?.length}, screenings=${r.data?.screenings?.length}`);

  const badLogin = await anon.req('POST', '/api/tv2/login', { email: 'khach.demo@example.com', password: 'WrongPassword!' });
  check('POST /login wrong password (401)', badLogin.status === 401, `status=${badLogin.status} msg=${badLogin.data?.message}`);

  const unauth = await anon.req('GET', '/api/tv2/manager/queue');
  check('GET /manager/queue unauthenticated (401)', unauth.status === 401, `status=${unauth.status}`);
}

// 2. Customer endpoints + RBAC boundary
const cust = new SessionClient('customer');
{
  const l = await cust.login('khach.demo@example.com');
  check('Customer login (200)', l.status === 200, `status=${l.status}`);
  for (const ep of ['/api/tv2/session', '/api/tv2/orders', '/api/tv2/screenings', '/api/tv2/complaints']) {
    const r = await cust.req('GET', ep);
    check(`Customer GET ${ep}`, r.status === 200, `status=${r.status}`);
  }
  const scr = await cust.req('GET', '/api/tv2/screenings');
  const firstId = scr.data?.[0]?.id;
  if (firstId) {
    const seats = await cust.req('GET', `/api/tv2/seats?map=1&screening=${firstId}`);
    check('Customer GET /seats?map=1', seats.status === 200 && Array.isArray(seats.data) && seats.data.length > 0, `status=${seats.status}, seats=${seats.data?.length}`);
    const prods = await cust.req('GET', `/api/tv2/products?screening=${firstId}`);
    check('Customer GET /products', prods.status === 200 && Array.isArray(prods.data), `status=${prods.status}, products=${prods.data?.length}`);
  }
  const rbacAdmin = await cust.req('GET', '/api/tv2/manager/admin/movies');
  check('Customer blocked from Admin API (403)', rbacAdmin.status === 403, `status=${rbacAdmin.status}`);
  const rbacStaff = await cust.req('GET', '/api/tv2/staff/shift/current');
  check('Customer blocked from Staff API (403)', rbacStaff.status === 403, `status=${rbacStaff.status}`);
}

// 3. Staff Cashier (Lê Thu Hà)
const staff = new SessionClient('staff-ha');
{
  const l = await staff.login('thuha.nv@xitrum.vn');
  check('Staff (Thu Hà) login (200)', l.status === 200, `status=${l.status}`);

  for (const ep of [
    '/api/tv2/staff/shift/current',
    '/api/tv2/staff/shift/reconcile',
    '/api/tv2/staff/schedules',
    '/api/tv2/staff/pos/screenings',
    '/api/tv2/staff/pos/products',
    '/api/tv2/staff/combos?status=pending',
    '/api/tv2/staff/combos?status=all'
  ]) {
    const r = await staff.req('GET', ep);
    check(`Staff GET ${ep}`, r.status === 200, `status=${r.status}`);
  }

  const scr = await staff.req('GET', '/api/tv2/staff/pos/screenings');
  const firstPosId = scr.data?.[0]?.id;
  if (firstPosId) {
    const seats = await staff.req('GET', `/api/tv2/staff/pos/seats?screening=${firstPosId}`);
    check('Staff GET /staff/pos/seats', seats.status === 200 && Array.isArray(seats.data?.seats), `status=${seats.status}, seats=${seats.data?.seats?.length}, types=${seats.data?.types?.length}`);
  }

  const combosActive = await staff.req('GET', '/api/tv2/staff/combos?status=pending&scope=active');
  const combosAll = await staff.req('GET', '/api/tv2/staff/combos?status=pending&scope=all');
  check('Staff GET /combos scope=active <= scope=all', combosActive.status === 200 && combosAll.status === 200 && Array.isArray(combosActive.data) && combosActive.data.length <= combosAll.data.length, `active=${combosActive.data?.length}, all=${combosAll.data?.length}`);

  const badScope = await staff.req('GET', '/api/tv2/staff/combos?status=pending&scope=invalid');
  check('Staff GET /combos invalid scope (422)', badScope.status === 422, `status=${badScope.status}`);

  const pctWildcard = await staff.req('GET', '/api/tv2/staff/combos?status=all&scope=active&q=%25');
  check('Staff GET /combos q=% does not bypass active scope', pctWildcard.status === 200 && Array.isArray(pctWildcard.data) && pctWildcard.data.length === 0, `rows=${pctWildcard.data?.length}`);

  const prods = await staff.req('GET', '/api/tv2/staff/pos/products');
  const firstProd = prods.data?.[0];
  check('Staff GET /pos/products returns live DB stock', prods.status === 200 && firstProd && typeof firstProd.stock === 'number', `sample=${firstProd?.name}:${firstProd?.stock}`);
  if (firstProd) {
    const inc = await staff.req('POST', '/api/tv2/staff/pos/products/stock', { productId: firstProd.id, delta: 1 });
    const dec = await staff.req('POST', '/api/tv2/staff/pos/products/stock', { productId: firstProd.id, delta: -1 });
    check('Staff POST /pos/products/stock persists delta to DB', inc.status === 200 && dec.status === 200 && inc.data?.product?.stock === firstProd.stock + 1 && dec.data?.product?.stock === firstProd.stock, `orig=${firstProd.stock}, inc=${inc.data?.product?.stock}, dec=${dec.data?.product?.stock}`);
  }

  // Planted invalid inputs for Staff (must return 4xx, never 500)
  const badLookup = await staff.req('POST', '/api/tv2/staff/lookup', { code: 'INVALID-CODE-999999' });
  check('Staff POST /lookup unknown code (4xx/200 no 500)', badLookup.status < 500, `status=${badLookup.status} msg=${badLookup.data?.message || badLookup.data?.ticket?.issue || ''}`);

  const forbiddenAll = await staff.req('GET', '/api/tv2/staff/shift/all');
  check('Cashier blocked from /staff/shift/all (403)', forbiddenAll.status === 403, `status=${forbiddenAll.status} msg=${forbiddenAll.data?.message}`);

  const badOrder = await staff.req('POST', '/api/tv2/staff/pos/orders', { screening: 'abc', seats: [] });
  check('Staff POST /pos/orders invalid payload (422)', badOrder.status === 422, `status=${badOrder.status} msg=${badOrder.data?.message}`);
}

// 4. Shift Lead (QUAN_LY_CA — Nguyễn Hoàng Minh)
const lead = new SessionClient('shift-lead');
{
  const l = await lead.login('truongca.q1@xitrum.vn');
  check('Shift Lead (QUAN_LY_CA) login (200)', l.status === 200, `status=${l.status}`);
  const allShifts = await lead.req('GET', '/api/tv2/staff/shift/all');
  const shiftsArr = allShifts.data?.shifts || [];
  const openWithCash = shiftsArr.find(s => s.status === 'DANG_MO' && Number(s.systemCash) > 0);
  const withCashierNote = shiftsArr.find(s => Boolean(s.cashierNote));
  check('Shift Lead GET /staff/shift/all (200 + live cash & notes)', allShifts.status === 200 && Boolean(openWithCash) && Boolean(withCashierNote), `count=${shiftsArr.length}, openCash=${openWithCash?.systemCash}, note=${Boolean(withCashierNote)}`);
  const badConfirm = await lead.req('POST', '/api/tv2/staff/shift/confirm', { shiftId: '999999' });
  check('Shift Lead POST /shift/confirm unknown (404 clean msg)', badConfirm.status === 404 && !String(badConfirm.data?.message || '').includes('#999999s'), `status=${badConfirm.status} msg=${badConfirm.data?.message}`);
}

// 5. Manager / Admin (Dương Trung Nguyên — QUAN_LY_RAP)
const admin = new SessionClient('admin-q1');
{
  const l = await admin.login('quanly.q1@xitrum.vn');
  check('Admin (Quản lý Q1) login (200)', l.status === 200, `status=${l.status}`);

  for (const ep of [
    '/api/tv2/manager/queue',
    '/api/tv2/manager/revenue?from=2026-12-01&to=2026-12-26',
    '/api/tv2/manager/admin/movies',
    '/api/tv2/manager/admin/rooms',
    '/api/tv2/manager/admin/cinemas',
    '/api/tv2/manager/admin/screenings',
    '/api/tv2/manager/admin/promotions',
    '/api/tv2/manager/admin/staff',
    '/api/tv2/manager/admin/schedules',
    '/api/tv2/manager/admin/formats'
  ]) {
    const r = await admin.req('GET', ep);
    check(`Admin GET ${ep.split('?')[0]}`, r.status === 200, `status=${r.status}`);
  }

  const rooms = await admin.req('GET', '/api/tv2/manager/admin/rooms');
  const firstRoomId = rooms.data?.[0]?.id;
  if (firstRoomId) {
    const rSeats = await admin.req('GET', `/api/tv2/manager/admin/seats?room=${firstRoomId}`);
    check('Admin GET /admin/seats?room=...', rSeats.status === 200 && Array.isArray(rSeats.data), `status=${rSeats.status}, seats=${rSeats.data?.length}`);
  }

  // Planted invalid inputs for Admin (must return 4xx, never 500)
  const revRange = await admin.req('GET', '/api/tv2/manager/revenue?from=2026-12-01&to=2026-12-26');
  const trendFirst = revRange.data?.trend?.[0]?.date;
  const trendLast = revRange.data?.trend?.[revRange.data?.trend?.length - 1]?.date;
  check('Admin GET /revenue trend dates exact VN YYYY-MM-DD', revRange.status === 200 && trendFirst === '2026-12-01' && trendLast === '2026-12-26', `first=${trendFirst}, last=${trendLast}`);

  const badShrink = await admin.req('PATCH', '/api/tv2/manager/admin/rooms', { id: '5', capacity: 5 });
  check('Admin PATCH /rooms shrink below seats (409)', badShrink.status === 409, `status=${badShrink.status} msg=${badShrink.data?.message}`);

  const badImax2d = await admin.req('POST', '/api/tv2/manager/admin/screenings', { movie: '1', room: '5', format: '1', starts: '2027-02-01T10:00:00Z', ends: '2027-02-01T12:00:00Z', clean_until: '2027-02-01T12:15:00Z', regular_price: 90000, vip_price: 110000, sweetbox_price: 200000 });
  check('Admin POST /screenings IMAX in 2D room blocked (422)', badImax2d.status === 422, `status=${badImax2d.status} msg=${badImax2d.data?.message}`);

  const badRev = await admin.req('GET', '/api/tv2/manager/revenue?from=2026-12-30&to=2026-12-01');
  check('Admin GET /revenue invalid range (422)', badRev.status >= 400 && badRev.status < 500, `status=${badRev.status} msg=${badRev.data?.message}`);

  const badMovie = await admin.req('POST', '/api/tv2/manager/admin/movies', { name: 'X', slug: 'x', minutes: 10, rating: 'T13', release_date: '2026-12-26' });
  check('Admin POST /movies invalid minutes (422)', badMovie.status === 422, `status=${badMovie.status} msg=${badMovie.data?.message}`);

  const staffRows = await admin.req('GET', '/api/tv2/manager/admin/staff');
  check('Admin GET /staff returns cinema_names', staffRows.status === 200 && Array.isArray(staffRows.data) && staffRows.data.every(s => Array.isArray(s.cinema_names) && s.cinema_names.length > 0), `count=${staffRows.data?.length}, sample=${staffRows.data?.[0]?.cinema_names?.[0]}`);

  const badPromo = await admin.req('POST', '/api/tv2/manager/admin/promotions', { code: 'BAD', name: 'Bad', discount_type: 'PHAN_TRAM', discount_value: 200, usage_limit: 10, starts: '2026-12-26T00:00:00Z', ends: '2026-12-27T00:00:00Z' });
  check('Admin POST /promotions >100% check (422)', badPromo.status === 422, `status=${badPromo.status} msg=${badPromo.data?.message}`);

  const badPromoDate = await admin.req('POST', '/api/tv2/manager/admin/promotions', { code: 'BAD2', name: 'Bad Date', discount_type: 'PHAN_TRAM', discount_value: 20, usage_limit: 10, starts: '2026-12-28T00:00:00Z', ends: '2026-12-27T00:00:00Z' });
  check('Admin POST /promotions ends<=starts (422)', badPromoDate.status === 422, `status=${badPromoDate.status} msg=${badPromoDate.data?.message}`);

  const badScreenTime = await admin.req('POST', '/api/tv2/manager/admin/screenings', { movie: '1', room: '1', format: '1', starts: '2026-12-28T18:00:00Z', ends: '2026-12-28T16:00:00Z', clean_until: '2026-12-28T16:20:00Z', regular_price: 90000, vip_price: 110000, sweetbox_price: 200000 });
  check('Admin POST /screenings ends<=starts (422)', badScreenTime.status === 422, `status=${badScreenTime.status} msg=${badScreenTime.data?.message}`);

  const badStaffRole = await admin.req('POST', '/api/tv2/manager/admin/staff', { name: 'Test', email: 'test@xitrum.vn', password: 'Password12345', cinema: '1', role: 'ADMIN' });
  check('Admin POST /staff invalid role (422)', badStaffRole.status === 422, `status=${badStaffRole.status} msg=${badStaffRole.data?.message}`);

  const badSchedule = await admin.req('POST', '/api/tv2/manager/admin/schedules', { cinema: '1', staff_id: '4', work_date: 'bad-date', shift: 'SANG', position: 'QUAY_VE' });
  check('Admin POST /schedules invalid date (422)', badSchedule.status === 422, `status=${badSchedule.status}`);

  const badCancelScr = await admin.req('DELETE', '/api/tv2/manager/admin/screenings', { id: '999999', reason: 'Test' });
  check('Admin DELETE /screenings unknown id (4xx no 500)', badCancelScr.status >= 400 && badCancelScr.status < 500, `status=${badCancelScr.status} msg=${badCancelScr.data?.message}`);

  const badRefund = await admin.req('POST', '/api/tv2/manager/demo-refund', { refund: '999999' });
  check('Admin POST /demo-refund unknown id (404 no 500)', badRefund.status >= 400 && badRefund.status < 500, `status=${badRefund.status} msg=${badRefund.data?.message}`);
}

const failed = results.filter(r => !r.pass);
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed, ${failed.length} failed.`);
if (failed.length) {
  console.log('FAILURES:');
  failed.forEach(f => console.log(`  - ${f.name}: ${f.detail}`));
  process.exit(1);
}
