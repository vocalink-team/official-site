// The admin "バージョン管理" tab lists every repository under github.com/vocalink-team.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');

test('version tab reads each current repository', () => {
  for (const repo of ['official-site', 'siteguard', 'vocal-check', 'employee-portal', 'discord-ticket-bot']) {
    assert.match(html, new RegExp("repo:'" + repo + "'"), repo + ' missing');
  }
  assert.match(html, /<div class="grid" id="versionCards"><\/div>/);
  assert.match(html, /package\.json/, 'package.json fallback missing');
});
