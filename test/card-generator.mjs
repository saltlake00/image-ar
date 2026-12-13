import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildHTML, extractData, validateData, writeBuild } from '../tools/card-generator/build.mjs';
import { importHTML } from '../tools/card-generator/import.mjs';
import { startServer } from '../tools/card-generator/serve.mjs';

const data = () => ({ catalog: [{ id: 500220, name: '네뷸라 이온' }], images: { 'pixel.png': 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0ioAAAAASUVORK5CYII=' }, tags: {}, elements: {}, outline: {}, deck: [] });

test('standalone build keeps Korean data and contains the renderer', () => {
  const original = data(); const html = buildHTML({ data: original });
  assert.deepEqual(extractData(html), original);
  assert.match(html, /class CardRenderer/); assert.match(html, /class CardEffects/);
  assert.ok(!html.includes('__CARD_DATA__')); assert.ok(!html.includes('/*__APP__*/'));
});

test('data cannot terminate the JSON script element', () => {
  const original = data(); original.catalog[0].name = '</script><script>unexpected()</script>';
  const html = buildHTML({ data: original });
  assert.ok(!html.includes(original.catalog[0].name));
  assert.deepEqual(extractData(html), original);
});

test('import and build work from a different folder with Korean names', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'image-ar-generator-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const input = path.join(dir, '기존 공방.html'), payload = path.join(dir, '원본/data.json'), output = path.join(dir, '결과/카드.html');
  fs.writeFileSync(input, buildHTML({ data: data() }));
  const report = importHTML(input, payload); assert.equal(report.catalogRows, 1); assert.equal(report.images, 1);
  const result = writeBuild({ dataPath: payload, outputPath: output });
  assert.equal(result.bytes, fs.statSync(output).size); assert.deepEqual(extractData(fs.readFileSync(output, 'utf8')), data());
});

test('missing and unrelated data explain the required import', () => {
  assert.throws(() => buildHTML({ dataPath: path.join(os.tmpdir(), 'missing-generator-data-'+Date.now()+'.json') }), /cards:import/);
  assert.throws(() => extractData('<html>other page</html>'), /데이터 블록/);
  assert.throws(() => validateData({ catalog: [], images: {} }), /데이터 형식/);
  const remote = data(); remote.images['pixel.png'] = 'https://example.test/pixel.png';
  assert.throws(() => validateData(remote), /원본 이미지/);
});

test('local server serves only the generator and binds to loopback', async (t) => {
  const { server, url } = await startServer({ data: data(), port: 0 });
  t.after(() => new Promise(resolve => server.close(resolve)));
  assert.equal(server.address().address, '127.0.0.1');
  const response = await fetch(url); assert.equal(response.status, 200); assert.match(response.headers.get('content-type'), /text\/html/);
  assert.deepEqual(extractData(await response.text()), data());
  const head = await fetch(url, { method: 'HEAD' }); assert.equal(head.status, 200); assert.equal(await head.text(), '');
  for (const route of ['/private/card-generator/data.json', '/.dev.vars', '/tools/card-generator/build.mjs', '/%2e%2e/private/cards.json']) {
    assert.equal((await fetch(url+route)).status, 404, route);
  }
  assert.equal((await fetch(url, { method: 'POST', body: 'no write' })).status, 405);
});
