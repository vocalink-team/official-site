// SiteGuard ownership proof: the file exists and is part of the published files.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');

test('the SiteGuard ownership file is published', () => {
  assert.match(read('.well-known/siteguard-verify.txt').trim(), /^siteguard-verify=[\w-]{32}$/);
  assert.match(read('tools/build-public.cjs'), /siteguard-verify\.txt/);
});
