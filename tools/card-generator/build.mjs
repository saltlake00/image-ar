import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const toolDir = path.dirname(fileURLToPath(import.meta.url));
export const projectRoot = path.resolve(toolDir, '../..');
export const defaultDataPath = path.join(projectRoot, 'private/card-generator/data.json');
export const defaultOutputPath = path.join(projectRoot, 'private/card-generator/카드-재현-공방.html');

export function validateData(data) {
  if (!data || !Array.isArray(data.catalog) || data.catalog.length === 0 || !data.images || typeof data.images !== 'object') {
    throw new Error('카드 생성기 데이터 형식이 아닙니다. 재현 공방 HTML을 cards:import로 가져오세요.');
  }
  for (const [name, value] of Object.entries(data.images)) {
    if (name.includes('/') || name.includes(String.fromCharCode(92)) || !name.toLowerCase().endsWith('.png') || typeof value !== 'string' || !value.startsWith('data:image/png;base64,')) {
      throw new Error('잘못된 원본 이미지 항목: ' + name);
    }
  }
  return data;
}

export function extractData(html) {
  const start = html.match(/<script[^>]*id=["']data["'][^>]*>/i);
  if (!start || !start[0].includes('application/json')) throw new Error('HTML에서 카드 데이터 블록을 찾지 못했습니다.');
  const contentStart = start.index + start[0].length;
  const contentEnd = html.indexOf('</script>', contentStart);
  if (contentEnd < 0) throw new Error('카드 데이터 블록이 닫히지 않았습니다.');
  return validateData(JSON.parse(html.slice(contentStart, contentEnd)));
}

export function buildHTML({ dataPath = defaultDataPath, data, sourceDir = toolDir } = {}) {
  if (!data) {
    if (!fs.existsSync(dataPath)) throw new Error('원본 데이터가 없습니다. npm run cards:import -- <재현 공방 HTML 경로>로 가져오세요.');
    data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
  }
  validateData(data);
  let html = fs.readFileSync(path.join(sourceDir, 'index.html'), 'utf8');
  for (const [marker, file] of [['/*__SHADERS__*/', 'effects.js'], ['/*__RENDERER__*/', 'renderer.js'], ['/*__APP__*/', 'app.js'], ['/*__ARPACK__*/', 'arpack.js']]) {
    if (!html.includes(marker)) throw new Error('생성기 템플릿 표시가 없습니다: ' + marker);
    // A function replacement preserves literal $& and $` inside JavaScript sources.
    html = html.replace(marker, () => fs.readFileSync(path.join(sourceDir, file), 'utf8'));
  }
  if (!html.includes('__CARD_DATA__')) throw new Error('생성기 데이터 표시가 없습니다.');
  return html.replace('__CARD_DATA__', () => JSON.stringify(data).replace(/</g, () => String.fromCharCode(92) + 'u003c'));
}

export function writeBuild({ outputPath = defaultOutputPath, ...options } = {}) {
  const html = buildHTML(options);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, html, 'utf8');
  return { path: outputPath, bytes: Buffer.byteLength(html) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2); const options = {};
    for (let i = 0; i < args.length; i += 2) {
      if (!['--data', '--out'].includes(args[i]) || !args[i + 1]) throw new Error('사용법: cards:build -- [--data data.json] [--out output.html]');
      options[args[i] === '--data' ? 'dataPath' : 'outputPath'] = path.resolve(args[i + 1]);
    }
    console.log(JSON.stringify(writeBuild(options), null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
