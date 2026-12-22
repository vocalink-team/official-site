// Account overview: administrators only, and account-supplied text is never markup.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');

test('the overview function checks the administrator role and is closed to anonymous callers', () => {
  const sql = read('supabase/sql/admin_account_overview.sql');
  assert.match(sql, /if not private\.is_vocalink_admin\(\) then\s+raise exception/);
  for (const schema of ['private', 'public']) {
    assert.ok(sql.includes(`revoke all on function ${schema}.admin_account_overview() from public, anon;`), schema);
  }
  assert.doesNotMatch(sql, /encrypted_password|_token|select \*/);
});
test('the admin page escapes every account field', () => {
  const html = read('admin.html');
  const render = html.slice(html.indexOf('function renderAccounts('), html.indexOf('async function loadSecurity()'));
  for (const field of ['display_name', 'email', 'created_at', 'last_sign_in_at', 'role']) {
    for (const m of render.matchAll(new RegExp('\\$\\{([^}]*a\\.' + field + '[^}]*)\\}', 'g'))) assert.match(m[1], /^esc\(/, field);
  }
});
