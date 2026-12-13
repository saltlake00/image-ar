import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildHTML, defaultDataPath } from './build.mjs';

export async function startServer({ port = 8141, dataPath = defaultDataPath, data } = {}) {
  const html = buildHTML({ dataPath, data });
  const body = Buffer.from(html, 'utf8');
  const server = http.createServer((req, res) => {
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405, { Allow: 'GET, HEAD' }); res.end(); return; }
    const route = new URL(req.url, 'http://127.0.0.1').pathname;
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
    const stop = () => server.close(() => process.exit(0)); process.once('SIGINT', stop); process.once('SIGTERM', stop);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
