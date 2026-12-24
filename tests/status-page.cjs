// Public status page: automatic checks are read-only for the public and limited to vocalink-team.com.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('status page shows the summary, uptime bars, services and maintenance', () => {
  const html = read('status.html');
  for (const id of ['overall', 'uptime', 'services', 'maintenance', 'statusUpdated']) {
    assert.match(html, new RegExp('id="' + id + '"'), id + ' missing');
  }
  assert.match(html, /sb\.rpc\('service_uptime'\)/);
  assert.doesNotMatch(html, /\.innerHTML=[^;]*\+x\.(service_name|description|message)\b/, 'values must be escaped');
});

test('checks are written only by the scheduled job and only for vocalink-team.com', () => {
  const sql = read('supabase/sql/service_checks.sql');
  assert.match(sql, /vocalink-team\\\.com\//);
  assert.match(sql, /grant select on table public\.service_checks to anon, authenticated;/);
  assert.doesNotMatch(sql, /grant (insert|update|delete|all)[^;]*service_check/i);
  assert.match(sql, /revoke all on function private\.send_service_checks\(\) from public, anon, authenticated;/);
  assert.match(sql, /interval '8 days'/);
});
