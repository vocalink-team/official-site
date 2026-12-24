// Share cards (OGP / X): every public page carries the tags and the image is published.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const pages = ['index.html','pricing.html','news.html','news-detail.html','recruit.html','request.html','terms.html','privacy.html','commercial-law.html','security.html','sitemap.html','status.html','company.html'];

test('public pages have share-card tags with an absolute image URL', () => {
  for (const page of pages) {
    const html = read(page);
    for (const key of ['og:title','og:description','og:type','og:site_name','og:image']) {
      assert.match(html, new RegExp('<meta property="' + key + '" content="[^"]+">'), page + ' ' + key);
    }
    assert.match(html, /<meta property="og:image" content="https:\/\/www\.vocalink-team\.com\/og-image\.png">/, page);
    assert.match(html, /<meta name="twitter:card" content="summary_large_image">/, page);
    assert.equal((html.match(/property="og:title"/g) || []).length, 1, page + ' duplicate og:title');
  }
});

test('admin and internal pages do not advertise share cards', () => {
  for (const page of ['admin.html','news-admin.html','404.html']) assert.doesNotMatch(read(page), /og:image/, page);
});

test('the share image is a 1200x630 PNG and is part of the published files', () => {
  const png = fs.readFileSync(path.join(root, 'og-image.png'));
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 630);
  assert.ok(png.length < 1024 * 1024, 'keep the image under 1 MB');
  assert.match(read('tools/build-public.cjs'), /'og-image\.png'/);
});
