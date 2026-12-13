import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildHTML, defaultDataPath, projectRoot } from './build.mjs';

export const defaultModelsDir = process.env.AZUR_MODELS || 'E:/GitHub/azur-kibo-models';
export const defaultPackDir = path.join(projectRoot, 'private/card-generator/ar-pack');
const MAX_UPLOAD = 32 * 1024 * 1024;
// 묶음 폴더에 쓸 수 있는 파일: 폴더 구분자 없이, 점으로 시작하지 않고, 정해진 확장자만
const PACK_NAME = /^[^\\/.:*?"<>|][^\\/:*?"<>|]*\.(png|mind|json)$/i;
const GLB_NAME = /^[^\\/.:*?"<>|][^\\/:*?"<>|]*\.glb$/i;

/** azur-kibo-models/catalog.json에서 묶음에 필요한 칸만. 없으면 null. */
export function readModelCatalog(modelsDir = defaultModelsDir) {
  const file = path.join(modelsDir, 'catalog.json');
  if (!fs.existsSync(file)) return null;
  const list = JSON.parse(fs.readFileSync(file, 'utf8'));
  return list.filter((m) => m && Number.isFinite(m.id) && m.file)
    .map(({ name, id, number, file: model }) => ({ name, id, number, file: model }));
}

export async function startServer({ port = 8141, dataPath = defaultDataPath, data, modelsDir = defaultModelsDir, packDir = defaultPackDir } = {}) {
  const html = buildHTML({ dataPath, data });
  const body = Buffer.from(html, 'utf8');
  const send = (res, status, payload, type = 'text/plain; charset=utf-8') => {
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(payload);
  };
  const server = http.createServer((req, res) => {
    const route = new URL(req.url, 'http://127.0.0.1').pathname;
    let name;
    try { name = decodeURIComponent(route.split('/').pop()); } catch { send(res, 400, 'Bad name'); return; }

    // 생성기가 만든 AR 묶음 파일을 private/card-generator/ar-pack/에 쓴다.
    // 다른 사이트의 페이지가 보내지 못하도록 사용자 머리말을 요구한다(PUT·사용자 머리말은 CORS 사전 확인이 필요한데 이 서버는 답하지 않는다).
    if (req.method === 'PUT' && route.startsWith('/ar-pack/') && route.split('/').length === 3) {
      if (req.headers['x-card-generator'] !== '1' || !PACK_NAME.test(name)) { send(res, 403, 'Forbidden'); return; }
      const chunks = []; let size = 0;
      req.on('data', (c) => { size += c.length; if (size > MAX_UPLOAD) { req.destroy(); } else chunks.push(c); });
      req.on('end', () => {
        fs.mkdirSync(packDir, { recursive: true });
        fs.writeFileSync(path.join(packDir, name), Buffer.concat(chunks));
        send(res, 204, '');
      });
      return;
    }
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405, { Allow: 'GET, HEAD' }); res.end(); return; }
    if (route === '/models/catalog.json') {
      const list = readModelCatalog(modelsDir);
      if (!list) { send(res, 404, 'Model catalog not found'); return; }
      send(res, 200, req.method === 'HEAD' ? undefined : JSON.stringify(list), 'application/json; charset=utf-8');
      return;
    }
    if (route.startsWith('/models/') && route.split('/').length === 3 && GLB_NAME.test(name)) {
      const file = path.join(modelsDir, 'models', name);
      if (!fs.existsSync(file)) { send(res, 404, 'Not found'); return; }
      send(res, 200, req.method === 'HEAD' ? undefined : fs.readFileSync(file), 'model/gltf-binary');
      return;
    }
    if (!['/', '/index.html'].includes(route)) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : body);
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  return { server, url: 'http://127.0.0.1:' + server.address().port };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2); let port = 8141;
    if (args.length) {
      if (args.length !== 2 || args[0] !== '--port' || !/^\d+$/.test(args[1])) throw new Error('사용법: npm run cards:studio -- [--port 8141]');
      port = Number(args[1]); if (port > 65535) throw new Error('포트는 0~65535 범위여야 합니다.');
    }
    const { server, url } = await startServer({ port }); console.log('키보 카드 생성기: ' + url);
    if (!readModelCatalog()) console.log('3D 모델 목록이 없습니다(' + defaultModelsDir + '). AR 묶음을 만들려면 AZUR_MODELS를 지정하세요.');
    const stop = () => server.close(() => process.exit(0)); process.once('SIGINT', stop); process.once('SIGTERM', stop);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
