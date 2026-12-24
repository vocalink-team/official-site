// Member management: account deletion is for super administrators, and values are never markup.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');

test('account deletion checks the caller, the target, and signature documents before deleting', () => {
  const sql = read('supabase/sql/admin_delete_account.sql');
  const steps = ['if not private.is_vocalink_super_admin() then', 'if p_user = auth.uid() then', "detail = 'mismatch'", "detail = 'signatures'", 'delete from auth.users'];
  const at = steps.map(step => sql.indexOf(step));
  assert.ok(at[0] > 0);
  assert.deepEqual(at, [...at].sort((a, b) => a - b));
  for (const schema of ['private', 'public']) {
    assert.ok(sql.includes(`revoke all on function ${schema}.admin_delete_account(uuid, text) from public, anon;`), schema);
  }
});
test('the member page shares the admin style and never writes values as markup', () => {
  const html = read('members.html');
  assert.match(html, /href="admin\.css\?v=/);
  assert.doesNotMatch(html, /<style|style=/);
  assert.doesNotMatch(read('members.js'), /innerHTML|insertAdjacentHTML|outerHTML/);
});
test('only the member and account pages may contact the staff portal, and leaving members stops portal access first', () => {
  const portal = 'https://cmlafkiwveixvrctnnlx.supabase.co';
  for (const name of fs.readdirSync(path.join(__dirname, '..')).filter(n => n.endsWith('.html'))) {
    assert.equal(read(name).includes(portal), ['members.html', 'account.html'].includes(name), name);
  }
  const js = read('members.js');
  const remove = js.slice(js.indexOf('async function submitDelete('), js.indexOf("byId('removeMember').onclick"));
  assert.ok(remove.indexOf('setPortal(current, false)') > 0);
  assert.ok(remove.indexOf('setPortal(current, false)') < remove.indexOf('await action()'));
});

test('the log forgets the address of an account once it is deleted', () => {
  const sql = read('supabase/sql/team_audit_log_privacy.sql');
  assert.match(sql, /create trigger trg_forget_log_email after delete on auth\.users/);
  assert.match(sql, /'DELETE_ACCOUNT', 'account', p_user::text, '\{\}'::jsonb/);
});
