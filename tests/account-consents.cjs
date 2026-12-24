// VOCALINK ACCOUNT sign-up records which terms / privacy versions were agreed to.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const toVersion = html => {
  const m = html.match(/(?:最終改定日|制定日)：(\d{4})年(\d{1,2})月(\d{1,2})日/g);
  assert.ok(m, 'page date not found');
  const last = m[m.length - 1].match(/(\d{4})年(\d{1,2})月(\d{1,2})日/);
  return [last[1], last[2].padStart(2, '0'), last[3].padStart(2, '0')].join('-');
};

test('sign-up sends the versions shown on the terms and privacy pages', () => {
  const js = read('account.js');
  const m = js.match(/POLICY_VERSIONS = \{terms_version: '([\d-]+)', privacy_version: '([\d-]+)'\}/);
  assert.ok(m, 'POLICY_VERSIONS missing');
  assert.equal(m[1], toVersion(read('terms.html')), 'terms version out of date');
  assert.equal(m[2], toVersion(read('privacy.html')), 'privacy version out of date');
  assert.match(js, /data: \{display_name: name, name, \.\.\.POLICY_VERSIONS\}/);
  assert.match(js, /signup-consent'\)\.checked\) return say\(/);
});

test('consent records are written only by the sign-up trigger and readable by their owner or admins', () => {
  const sql = read('supabase/sql/account_consents.sql');
  assert.match(sql, /references auth\.users\(id\) on delete cascade/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on table public\.account_consents from public, anon, authenticated;/);
  assert.match(sql, /grant select on table public\.account_consents to authenticated;/);
  assert.doesNotMatch(sql, /grant (insert|update|delete|all)[^;]*account_consents/i);
  assert.doesNotMatch(sql, /create policy[^;]*for (insert|update|delete|all)/i);
  assert.match(sql, /insert into public\.profiles/, 'profile creation must be kept');
  assert.match(sql, /security definer set search_path = ''/);
});
