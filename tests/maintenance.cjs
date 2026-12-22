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
  assert.match(js, /from\('service_statuses'\)\.select\('\*'\)\.eq\('service_key','official-site'\)/);
  assert.ok(!/innerHTML/.test(js), 'message must be rendered with textContent');
  assert.match(js, /persistSession:false/);
});

test('preview keys are checked with the database, never embedded in the page', () => {
  const js = read('maintenance.js');
  assert.ok(!/[0-9a-f]{64}/.test(js), 'no key hash may be hard-coded');
  assert.match(js, /rpc\('check_maintenance_preview',\{p_hash:h\}\)/);
  assert.match(js, /searchParams\.delete\('preview'\)/, 'the key must be removed from the address bar');
});

test('preview key table is admin-only and the anon check returns only a boolean', () => {
  const sql = read('supabase/sql/maintenance_preview_keys.sql');
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on public\.maintenance_preview_keys from public, anon, authenticated/);
  for (const op of ['select','insert','update']) assert.match(sql, new RegExp('for ' + op + ' to authenticated[^;]*private\\.is_vocalink_admin\\(\\)'));
  assert.match(sql, /check_maintenance_preview\(p_hash text\)\s*returns boolean/);
  assert.match(sql, /grant execute on function public\.check_maintenance_preview\(text\) to anon, authenticated/);
});

test('scheduled maintenance window columns are guarded by a CHECK constraint', () => {
  const sql = read('supabase/sql/service_status_maintenance_window.sql');
  assert.match(sql, /add column if not exists maintenance_starts_at timestamptz/);
  assert.match(sql, /add column if not exists maintenance_ends_at timestamptz/);
  assert.match(sql, /maintenance_ends_at > maintenance_starts_at/);
  const js = read('maintenance.js');
  assert.match(js, /row\.status==='maintenance'\|\|inWindow/, 'manual maintenance must always win');
});
