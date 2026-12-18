import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { extractData, defaultDataPath } from './build.mjs';

export function importHTML(inputPath, outputPath = defaultDataPath) {
  const data = extractData(fs.readFileSync(inputPath, 'utf8'));
  const content = JSON.stringify(data);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, content, 'utf8');
  const report = { file: outputPath, catalogRows: data.catalog.length, images: Object.keys(data.images).length, bytes: Buffer.byteLength(content), sha256: crypto.createHash('sha256').update(content).digest('hex') };
  fs.writeFileSync(path.join(path.dirname(outputPath), 'import-report.json'), JSON.stringify(report, null, 2), 'utf8');
  return report;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 3) throw new Error('사용법: npm run cards:import -- "재현 공방 HTML 경로"');
    console.log(JSON.stringify(importHTML(path.resolve(process.argv[2])), null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
