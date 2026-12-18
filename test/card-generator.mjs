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
  assert.match(html, /class CardRenderer/); assert.match(html, /class CardEffects/); assert.match(html, /function buildARPack/);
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

test('AR 묶음: 모델 목록·모델 파일을 내주고 묶음 폴더에만 정해진 파일을 쓴다', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'image-ar-arpack-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const modelsDir = path.join(dir, 'models-repo'), packDir = path.join(dir, '묶음');
  fs.mkdirSync(path.join(modelsDir, 'models'), { recursive: true });
  fs.writeFileSync(path.join(modelsDir, 'catalog.json'), JSON.stringify([{ name: '네뷸라 이온', id: 500220, number: 6, file: 'models/06_네뷸라 이온_대기.glb', sha256: 'x' }]));
  fs.writeFileSync(path.join(modelsDir, 'models', '06_네뷸라 이온_대기.glb'), 'glb');
  const { server, url } = await startServer({ data: data(), port: 0, modelsDir, packDir });
  t.after(() => new Promise(resolve => server.close(resolve)));
  assert.deepEqual(await (await fetch(url + '/models/catalog.json')).json(), [{ name: '네뷸라 이온', id: 500220, number: 6, file: 'models/06_네뷸라 이온_대기.glb' }]);
  assert.equal(await (await fetch(url + '/models/' + encodeURIComponent('06_네뷸라 이온_대기.glb'))).text(), 'glb');
  assert.equal((await fetch(url + '/models/' + encodeURIComponent('../catalog.json'))).status, 404);
  const put = (name, headers = { 'X-Card-Generator': '1' }) => fetch(url + '/ar-pack/' + encodeURIComponent(name), { method: 'PUT', body: 'png', headers });
  assert.equal((await put('06_네뷸라 이온.png')).status, 204);
  assert.equal(fs.readFileSync(path.join(packDir, '06_네뷸라 이온.png'), 'utf8'), 'png');
  assert.equal((await put('06.png', {})).status, 403, '머리말 없는 요청');
  for (const bad of ['../x.png', '.dev.vars', 'x.js', 'a\\b.png']) assert.equal((await put(bad)).status, 403, bad);
});

test('cards:pack은 빠진 파일이 있으면 멈추고, 반영할 때 옛 파일을 백업한다', async (t) => {
  const { applyPack, checkPack } = await import('../tools/card-generator/pack.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'image-ar-applypack-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const packDir = path.join(dir, 'pack'), privateDir = path.join(dir, 'private'), modelsDir = path.join(dir, 'models-repo');
  fs.mkdirSync(packDir); fs.mkdirSync(privateDir); fs.mkdirSync(path.join(modelsDir, 'models'), { recursive: true });
  const card = { name: '배추닭', number: 7, target: '07_배추닭.png', mind: '07_배추닭.mind', model: 'models/07_배추닭_대기.glb' };
  fs.writeFileSync(path.join(packDir, 'cards.json'), JSON.stringify({ version: 1, size: [700, 1073], cards: [card] }));
  fs.writeFileSync(path.join(packDir, '07_배추닭.png'), 'new');
  assert.match(checkPack({ packDir, privateDir, modelsDir }).problems.join(), /07_배추닭\.mind/);
  assert.throws(() => applyPack({ packDir, privateDir, modelsDir }), /반영하지 않았습니다/);
  fs.writeFileSync(path.join(packDir, '07_배추닭.mind'), 'mind');
  fs.writeFileSync(path.join(modelsDir, 'models', '07_배추닭_대기.glb'), 'glb');
  fs.writeFileSync(path.join(privateDir, '07_배추닭.png'), 'old');
  fs.writeFileSync(path.join(privateDir, '07_배추닭.card.json'), '{}');
  const r = applyPack({ packDir, privateDir, modelsDir, now: new Date('2026-12-13T00:00:00Z') });
  assert.equal(r.cards, 1); assert.equal(r.models, 1); assert.equal(r.backedUp, 2);
  assert.equal(fs.readFileSync(path.join(privateDir, '07_배추닭.png'), 'utf8'), 'new');
  assert.equal(fs.readFileSync(path.join(r.backup, '07_배추닭.png'), 'utf8'), 'old');
  assert.ok(fs.existsSync(path.join(privateDir, '07_배추닭_대기.glb')));
  assert.ok(!fs.existsSync(path.join(privateDir, '07_배추닭.card.json')));
});
