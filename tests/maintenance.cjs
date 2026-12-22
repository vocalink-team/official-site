// Maintenance screen wiring: public pages load maintenance.js; the status page
// and admin tools must stay reachable during maintenance.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const publicPages = ['index.html','pricing.html','news.html','news-detail.html','recruit.html','request.html','terms.html','privacy.html','commercial-law.html','security.html','sitemap.html','404.html'];

test('public pages load the maintenance check after the Supabase SDK', () => {
  for (const page of publicPages) {
    const html = read(page);
    const sdk = html.indexOf('supabase-js@'), script = html.search(/<script src="\/?maintenance\.js\?v=[^"]+" defer><\/script>/);
    assert.ok(script > -1, page + ' is missing maintenance.js');
    assert.ok(sdk > -1 && sdk < script, page + ' must load the SDK before maintenance.js');
  }
});

test('status page and admin tools are never covered by the maintenance screen', () => {
  for (const page of ['status.html','admin.html','news-admin.html','reset-password.html'].filter(p => fs.existsSync(path.join(root, p)))) {
    assert.ok(!read(page).includes('maintenance.js'), page + ' must not load maintenance.js');
  }
});

test('maintenance.js reads only the public official-site status and renders text safely', () => {
  const js = read('maintenance.js');
  assert.match(js, /from\('service_statuses'\)\.select\('status,message'\)\.eq\('service_key','official-site'\)/);
  assert.ok(!/innerHTML/.test(js), 'message must be rendered with textContent');
  assert.match(js, /persistSession:false/);
});

test('preview bypass stores only a SHA-256 hash of the key', () => {
  const js = read('maintenance.js');
  const m = js.match(/PREVIEW_HASH='([^']*)'/);
  assert.ok(m && /^[0-9a-f]{64}$/.test(m[1]), 'PREVIEW_HASH must be a SHA-256 hex digest');
  assert.match(js, /searchParams\.delete\('preview'\)/, 'the key must be removed from the address bar');
});
