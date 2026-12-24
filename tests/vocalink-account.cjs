// VOCALINK ACCOUNT wiring that must not regress.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const js = read('account.js'), html = read('account.html');

test('account page stays reachable during maintenance, because other services sign in through it', () => {
  assert.ok(!html.includes('maintenance.js'));
});
test('account page refuses to run in a frame before creating a client', () => {
  const guard = js.indexOf('window.top !== window.self');
  assert.ok(guard > -1 && guard < js.indexOf('createClient('));
});
test('names from the server are rendered as text', () => {
  assert.doesNotMatch(js, /innerHTML|insertAdjacentHTML|document\.write/);
});
test('every element the script looks up exists in the page', () => {
  for (const [, id] of js.matchAll(/byId\('([\w-]+)'\)/g)) {
    if (id !== 'view-') assert.ok(html.includes('id="' + id + '"'), id);
  }
});
test('tokens issued to connected services never resolve to an official role', () => {
  const sql = read('supabase/sql/vocalink_account_oauth_scope.sql');
  const block = sql.indexOf("if auth.jwt()->>'client_id' is not null then return null; end if;");
  assert.ok(block > -1 && block < sql.indexOf('from public.team_members'));
});
test('every page with the contact button in its header also links to the account page', () => {
  const pages = fs.readdirSync(path.join(__dirname, '..')).filter(n => n.endsWith('.html') && read(n).includes('class="nav-cta"'));
  assert.ok(pages.length >= 14);
  for (const page of pages) assert.match(read(page), /class="nav-cta"[^\n]*\n\s*<a class="nav-account" href="\/?account\.html"/, page);
});

test('service links start hidden, and the list comes from the database', () => {
  const html = read('account.html');
  for (const id of ['services', 'service-admin']) {
    assert.match(html, new RegExp('id="' + id + '"[^>]* hidden>'), id);
  }
  assert.doesNotMatch(html, /portal\.vocalink-team\.com/);
  assert.match(read('account.js'), /rpc\('my_account_services'\)/);
});

test('withdrawing needs a fresh password sign-in, and the database refuses members and service tokens', () => {
  const submit = js.slice(js.indexOf("onSubmit('withdraw-form'"));
  const check = submit.indexOf('signInWithPassword(');
  assert.ok(check > 0 && check < submit.indexOf("rpc('withdraw_my_account')"));
  assert.ok(submit.indexOf("rpc('my_withdrawal_block')") < submit.indexOf('leavePortal('));
  assert.ok(submit.indexOf('leavePortal(') < submit.indexOf("rpc('withdraw_my_account')"));
  const sql = read('supabase/sql/withdraw_by_role.sql');
  const remove = sql.indexOf('delete from auth.users');
  for (const guard of ["auth.jwt()->>'client_id' is not null", "detail = 'reauth'", 'v_block := private.my_withdrawal_block()', "'employee'", "'admin'", "'signatures'"]) {
    const at = sql.indexOf(guard);
    assert.ok(at > 0 && at < remove, guard);
  }
  assert.match(sql, /revoke all on function public\.my_withdrawal_block\(\) from public, anon/);
});
