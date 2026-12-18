// 생성기가 private/card-generator/ar-pack/에 만든 AR 묶음을 계정 전용 카드 폴더(private/)에 반영한다.
// 바꾸기 전의 카드 그림·인식 데이터·cards.json은 private/card-generator/backup-<시각>/에 옮겨 둔다.
// 모델(.glb)은 private/에 없을 때만 AZUR_MODELS의 models/에서 복사한다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { projectRoot } from './build.mjs';
import { defaultModelsDir, defaultPackDir } from './serve.mjs';

export const defaultPrivateDir = path.join(projectRoot, 'private');
const baseName = (p) => String(p ?? '').split(/[\\/]/).pop();

/** 묶음이 빠짐없는지 본다. 문제가 있으면 이유 목록. */
export function checkPack({ packDir = defaultPackDir, modelsDir = defaultModelsDir, privateDir = defaultPrivateDir } = {}) {
  const manifestPath = path.join(packDir, 'cards.json');
  if (!fs.existsSync(manifestPath)) return { problems: ['묶음이 없습니다: ' + manifestPath + ' (생성기에서 「AR 묶음 만들기」를 먼저 실행하세요)'] };
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const problems = [];
  if (!Array.isArray(manifest.cards) || !manifest.cards.length) problems.push('cards.json에 카드가 없습니다.');
  for (const c of manifest.cards ?? []) {
    for (const key of ['target', 'mind']) {
      if (!c[key]) problems.push(`${c.name}: ${key}가 비었습니다(.mind를 끄고 만들었으면 켜고 다시 만드세요).`);
      else if (!fs.existsSync(path.join(packDir, baseName(c[key])))) problems.push(`${c.name}: ${baseName(c[key])} 파일이 없습니다.`);
    }
    const glb = baseName(c.model);
    if (!fs.existsSync(path.join(privateDir, glb)) && !fs.existsSync(path.join(modelsDir, 'models', glb))) problems.push(`${c.name}: 모델 ${glb}을 찾지 못했습니다.`);
  }
  return { manifest, problems };
}

export function applyPack({ packDir = defaultPackDir, modelsDir = defaultModelsDir, privateDir = defaultPrivateDir, now = new Date() } = {}) {
  const { manifest, problems } = checkPack({ packDir, modelsDir, privateDir });
  if (problems.length) throw new Error('묶음을 반영하지 않았습니다.\n- ' + problems.join('\n- '));
  fs.mkdirSync(privateDir, { recursive: true });
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');
  const backup = path.join(privateDir, 'card-generator', 'backup-' + stamp);
  const moved = [];
  for (const f of fs.readdirSync(privateDir)) {
    if (!/\.(png|mind)$|\.card\.json$/i.test(f) && f !== 'cards.json') continue;
    fs.mkdirSync(backup, { recursive: true });
    fs.renameSync(path.join(privateDir, f), path.join(backup, f));
    moved.push(f);
  }
  const copied = [], models = [];
  for (const c of manifest.cards) {
    for (const key of ['target', 'mind']) {
      const f = baseName(c[key]);
      fs.copyFileSync(path.join(packDir, f), path.join(privateDir, f));
      copied.push(f);
    }
    const glb = baseName(c.model);
    if (!fs.existsSync(path.join(privateDir, glb))) { fs.copyFileSync(path.join(modelsDir, 'models', glb), path.join(privateDir, glb)); models.push(glb); }
  }
  fs.copyFileSync(path.join(packDir, 'cards.json'), path.join(privateDir, 'cards.json'));
  return { cards: manifest.cards.length, size: manifest.size, copied: copied.length, models: models.length, backup: moved.length ? backup : null, backedUp: moved.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (args.length && !(args.length === 1 && args[0] === '--check')) throw new Error('사용법: npm run cards:pack -- [--check]');
    if (args[0] === '--check') {
      const { manifest, problems } = checkPack();
      console.log(problems.length ? '문제:\n- ' + problems.join('\n- ') : `묶음 확인: ${manifest.cards.length}장, 문제 없음`);
      if (problems.length) process.exitCode = 1;
    } else console.log(JSON.stringify(applyPack(), null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
