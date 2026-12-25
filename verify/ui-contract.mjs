/* UI contract & integrity verifier across all 35 HTML files in GiaoDien/
 * Also tests filterMovies & filterPortalScreens from GiaoDien/assets/ui-core.js.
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

// 1. Verify index.html portal hub
const indexPath = path.join(root, 'index.html');
if (!fs.existsSync(indexPath)) {
  errors.push('Missing GiaoDien/index.html');
} else {
  const indexHtml = fs.readFileSync(indexPath, 'utf8');
  if (!indexHtml.includes('id="portal-search"')) errors.push('index.html missing #portal-search');
  if (!indexHtml.includes('data-portal-role="all"')) errors.push('index.html missing role filter tabs');
  const cardCount = (indexHtml.match(/data-portal-card=/g) || []).length;
  if (cardCount !== 34) errors.push(`index.html expected 34 portal cards, found ${cardCount}`);
}

// 2. Verify all 34 HTML pages across 4 surfaces
const REQUIRED_STAFF_LINKS = ['soat-ve.html', 'ban-ve-pos.html', 'bap-nuoc.html', 'ca-truc.html'];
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
    // Check relative .html links
    const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    for (const href of hrefs) {
      if (href.endsWith('.html') && !href.startsWith('http')) {
        const target = path.resolve(fullDir, href.split('#')[0].split('?')[0]);
        if (!fs.existsSync(target)) {
          errors.push(`${dir}/${file} has broken relative link: ${href}`);
        }
      }
    }
  }
}

// 3. Verify pure filter functions (diacritic-insensitive Vietnamese matching + role filtering)
const sampleMovies = [
  { title: 'Biên Niên Sử Hành Tinh Cát', genre: 'Viễn tưởng', format: 'IMAX Laser', rating: '9.2', age: 'T16' },
  { title: 'Khu Rừng Phép Thuật', genre: 'Hoạt hình', format: '2D Lồng tiếng', rating: '9.0', age: 'P' },
];
assert.equal(uiCore.filterMovies(sampleMovies, 'hanh tinh cat').length, 1);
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

console.log(`UI CONTRACT PASS: ${totalChecked} screens + index.html verified, 0 violations, filter checks passed.`);
