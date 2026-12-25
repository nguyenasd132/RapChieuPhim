/* UI contract & integrity verifier across all 35 HTML files in GiaoDien/
 * Also tests filterMovies, filterPortalScreens, and Vietnamese đ/Đ normalizeText.
 * Usage: node verify/ui-contract.mjs [targetDir]
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const uiCore = require('../GiaoDien/assets/ui-core.js');

const root = path.resolve(process.argv[2] || 'GiaoDien');
const errors = [];

const dirs = {
  web: 10,
  mobile: 11,
  admin: 9,
  staff: 4,
};

// 1. Verify index.html redirects to web/trang-chu.html and danh-muc.html holds the 34-screen portal hub
const indexPath = path.join(root, 'index.html');
if (!fs.existsSync(indexPath)) {
  errors.push('Missing GiaoDien/index.html');
} else {
  const indexHtml = fs.readFileSync(indexPath, 'utf8');
  if (!indexHtml.includes('web/trang-chu.html')) {
    errors.push('index.html must redirect to web/trang-chu.html');
  }
}
const catalogPath = path.join(root, 'danh-muc.html');
if (!fs.existsSync(catalogPath)) {
  errors.push('Missing GiaoDien/danh-muc.html');
} else {
  const catalogHtml = fs.readFileSync(catalogPath, 'utf8');
  if (!catalogHtml.includes('id="portal-search"')) errors.push('danh-muc.html missing #portal-search');
  if (!catalogHtml.includes('data-portal-role="all"')) errors.push('danh-muc.html missing role filter tabs');
  const cardCount = (catalogHtml.match(/data-portal-card=/g) || []).length;
  if (cardCount !== 34) errors.push(`danh-muc.html expected 34 portal cards, found ${cardCount}`);
}

// 2. Verify tv4.js guards non-JSON responses, remounts shell, and replaces prompt/confirm with modals
const tv4Path = path.join(root, 'admin', 'tv4.js');
if (fs.existsSync(tv4Path)) {
  const tv4 = fs.readFileSync(tv4Path, 'utf8');
  if (!tv4.includes('application/json')) errors.push('admin/tv4.js must check content-type before r.json()');
  if (!tv4.includes('mountShell')) errors.push('admin/tv4.js must re-mount XiTrumUI shell after replaceChildren');
  if (/\bprompt\(/.test(tv4)) errors.push('admin/tv4.js still uses blocking window.prompt()');
  if (/\bconfirm\(/.test(tv4)) errors.push('admin/tv4.js still uses blocking window.confirm()');
}
const adminCorePath = path.join(root, 'admin', 'admin-core.ts');
if (fs.existsSync(adminCorePath)) {
  const coreTs = fs.readFileSync(adminCorePath, 'utf8');
  if (!coreTs.includes('previousElementSibling')) {
    errors.push('admin/admin-core.ts attachDataTable must resolve sibling [data-table-controls]');
  }
}

// 3. Verify all 34 HTML pages across 4 surfaces
const REQUIRED_STAFF_LINKS = ['soat-ve.html', 'ban-ve-pos.html', 'bap-nuoc.html', 'ca-truc.html', '../danh-muc.html'];
const REQUIRED_SOAT_VE_IDS = [
  'staff-account',
  'staff-name',
  'staff-logout',
  'staff-notice',
  'staff-login',
  'staff-workspace',
  'scan-form',
  'scan-input',
  'scan-btn',
  'scan-camera',
  'scan-file',
  'scan-video',
  'verify-status',
  'verify-details',
];

let totalChecked = 0;
for (const [dir, expectedCount] of Object.entries(dirs)) {
  const fullDir = path.join(root, dir);
  const files = fs.readdirSync(fullDir).filter((f) => f.endsWith('.html')).sort();
  if (files.length !== expectedCount) {
    errors.push(`${dir}/ expected ${expectedCount} html files, found ${files.length}`);
  }
  for (const file of files) {
    totalChecked++;
    const html = fs.readFileSync(path.join(fullDir, file), 'utf8');
    if (/min-h-\[(?:1024|884)px\]/.test(html)) {
      errors.push(`${dir}/${file} still contains hardcoded min-h-[1024px|884px]`);
    }
    if (!html.includes('../assets/app.js')) {
      errors.push(`${dir}/${file} missing ../assets/app.js`);
    }
    if (!html.includes('../assets/ui-core.js')) {
      errors.push(`${dir}/${file} missing ../assets/ui-core.js`);
    }
    if (dir === 'mobile' && html.includes('backdrop-blur')) {
      errors.push(`${dir}/${file} contains forbidden backdrop-blur`);
    }
    if (dir === 'admin' && html.includes('aria-label="Điều hướng quản trị"')) {
      if (!html.includes('href="nhan-vien.html"')) {
        errors.push(`admin/${file} sidebar missing nhan-vien.html`);
      }
      if (!html.includes('href="../danh-muc.html"')) {
        errors.push(`admin/${file} sidebar missing ../danh-muc.html portal link`);
      }
    }
    if (dir === 'staff') {
      for (const reqLink of REQUIRED_STAFF_LINKS) {
        if (!html.includes(`href="${reqLink}"`)) {
          errors.push(`${dir}/${file} missing staff nav link ${reqLink}`);
        }
      }
      if (file === 'soat-ve.html') {
        for (const id of REQUIRED_SOAT_VE_IDS) {
          if (!html.includes(`id="${id}"`)) {
            errors.push(`staff/soat-ve.html missing required JS hook id="${id}"`);
          }
        }
      }
    }
    if (dir === 'web' && file === 'trang-chu.html') {
      if (/<button[^>]*type="button"[^>]*>\s*(?:<span[^>]*>)?Mua vé(?:<\/span>)?\s*<\/button>/.test(html)) {
        errors.push('web/trang-chu.html still contains dead <button>Mua vé</button>');
      }
      if (/<button[^>]*aria-label="Xem trailer"/.test(html)) {
        errors.push('web/trang-chu.html still contains dead Xem trailer <button>');
      }
      if (html.includes('<a href="chon-ghe.html"  class="flex-1 py-gutter-xs')) {
        errors.push('web/trang-chu.html Mua vé <a> CTA missing flex centering');
      }
    }
    if (dir === 'mobile' && file === 'trang-chu.html') {
      if (/href="khieu-nai\.html"[\s\S]{0,200}Cụm rạp/.test(html)) {
        errors.push('mobile/trang-chu.html Cụm rạp link misdirected to khieu-nai.html');
      }
    }
    if (dir === 'staff' && file === 'ban-ve-pos.html') {
      if (/(?<!sm:)w-10 h-9/.test(html)) {
        errors.push('staff/ban-ve-pos.html seat buttons still uncompacted w-10 h-9 on mobile');
      }
    }
    // Check relative .html links (including those with ?query or #hash)
    const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    for (const href of hrefs) {
      if (href.startsWith('http') || href.startsWith('tel:') || href.startsWith('mailto:')) continue;
      const base = href.split('#')[0].split('?')[0];
      if (base.endsWith('.html')) {
        const target = path.resolve(fullDir, base);
        if (!fs.existsSync(target)) {
          errors.push(`${dir}/${file} has broken relative link: ${href}`);
        }
      }
    }
  }
}

// 4. Verify pure filter functions including Vietnamese đ/Đ normalization
assert.equal(uiCore.normalizeText('Đảo Rồng Thức Giấc'), 'dao rong thuc giac');
assert.equal(uiCore.normalizeText('đăng nhập'), 'dang nhap');

const sampleMovies = [
  { title: 'Biên Niên Sử Hành Tinh Cát', genre: 'Viễn tưởng', format: 'IMAX Laser', rating: '9.2', age: 'T16' },
  { title: 'Đảo Rồng Thức Giấc', genre: 'Hoạt hình', format: '2D Lồng tiếng', rating: '9.0', age: 'P' },
];
assert.equal(uiCore.filterMovies(sampleMovies, 'hanh tinh cat').length, 1);
assert.equal(uiCore.filterMovies(sampleMovies, 'dao rong').length, 1);
assert.equal(uiCore.filterMovies(sampleMovies, 'IMAX').length, 1);
assert.equal(uiCore.filterMovies(sampleMovies, '').length, 2);
assert.equal(uiCore.filterMovies(sampleMovies, 'khong-ton-tai').length, 0);

const sampleScreens = [
  { title: 'Trang chủ', path: 'web/trang-chu.html', role: 'web' },
  { title: 'Bán vé POS', path: 'staff/ban-ve-pos.html', role: 'staff' },
  { title: 'Doanh thu', path: 'admin/doanh-thu.html', role: 'admin' },
];
assert.equal(uiCore.filterPortalScreens(sampleScreens, 'all', '').length, 3);
assert.equal(uiCore.filterPortalScreens(sampleScreens, 'staff', '').length, 1);
assert.equal(uiCore.filterPortalScreens(sampleScreens, 'staff', 'pos').length, 1);
assert.equal(uiCore.filterPortalScreens(sampleScreens, 'web', 'pos').length, 0);

if (errors.length) {
  console.error(`UI CONTRACT FAILED (${errors.length} errors):`);
  for (const e of errors) console.error('  - ' + e);
  process.exit(1);
}

console.log(`UI CONTRACT PASS: ${totalChecked} screens + index.html + tv4.js verified, 0 violations, filter & đ/Đ checks passed.`);
