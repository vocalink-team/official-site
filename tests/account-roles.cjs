// Account roles: administrators manage them, everyone else only reads their own result.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const sql = read('supabase/sql/account_roles.sql');

test('every role table has row level security and no anonymous access', () => {
  const tables = [...sql.matchAll(/create table public\.(\w+)/g)].map(m => m[1]);
  assert.equal(tables.length, 4);
  const locked = sql.match(/foreach t in array array\[([^\]]+)\]/)[1];
  for (const table of tables) assert.ok(locked.includes(`'${table}'`), table);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on public\.%I from public, anon, authenticated/);
});
test('every role function is closed to anonymous callers and checks who is calling', () => {
  const functions = [...sql.matchAll(/create function ((?:public|private)\.\w+)\(/g)].map(m => m[1]);
  assert.equal(functions.length, 4);
  for (const name of functions) assert.match(sql, new RegExp('revoke all on function ' + name.replace('.', '\\.') + '\\([^)]*\\) from public, anon;'), name);
  assert.equal(sql.match(/if not private\.is_vocalink_admin\(\) then/g).length, 2);
  assert.match(sql, /auth\.jwt\(\) ->> 'client_id' is not null/);
});
test('role and service text is never written as markup', () => {
  for (const file of ['admin-roles.js', 'account.js']) assert.doesNotMatch(read(file), /innerHTML|insertAdjacentHTML|outerHTML/, file);
});
