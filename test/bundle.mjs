// 카드 묶음 읽기(js/bundle.js) 시험. 서버 없이 돈다.
// 실행: npm run test:bundle
import zlib from 'node:zlib';
import { readZip, readBundle } from '../js/bundle.js';

let pass = 0;
const fails = [];
function check(name, cond, detail = '') {
  if (cond) { pass += 1; console.log(`  ok   ${name}`); }
  else { fails.push(name); console.log(`  FAIL ${name} ${detail}`); }
}

// 시험용 zip 만들기. deflate=true면 압축해서 넣는다.
function zip(entries, deflate = false) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const [name, text] of entries) {
    const nameBytes = Buffer.from(name);
    const raw = Buffer.from(text);
    const data = deflate ? zlib.deflateRawSync(raw) : raw;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(0x800, 6); local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(zlib.crc32?.(raw) ?? 0, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(0x800, 8); dir.writeUInt16LE(deflate ? 8 : 0, 10);
    dir.writeUInt32LE(data.length, 20); dir.writeUInt32LE(raw.length, 24); dir.writeUInt16LE(nameBytes.length, 28);
    dir.writeUInt32LE(offset, 42);
    parts.push(local, nameBytes, data);
    central.push(dir, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const size = central.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(size, 12); end.writeUInt32LE(offset, 16);
  const all = Buffer.concat([...parts, ...central, end]);
  return all.buffer.slice(all.byteOffset, all.byteOffset + all.length);
}
const file = (name, buffer) => ({ name, arrayBuffer: async () => buffer });
const text = (bytes) => new TextDecoder().decode(bytes);
const list = (cards) => JSON.stringify({ version: 1, cards });

for (const deflate of [false, true]) {
  const kind = deflate ? '압축' : '저장';
  const files = await readZip(zip([['폴더/가.txt', '안녕'], ['b.bin', 'x'.repeat(5000)]], deflate));
  check(`zip 읽기(${kind}): 폴더를 뺀 이름`, files.has('가.txt') && files.has('b.bin'));
  check(`zip 읽기(${kind}): 내용`, text(files.get('가.txt')) === '안녕' && files.get('b.bin').length === 5000);
}
check('zip이 아니면 거절', await readZip(new ArrayBuffer(40)).then(() => false, (e) => /zip 파일이 아닙니다/.test(e.message)));

const cards = [
  { name: '배추닭', number: 7, target: '07_배추닭.png', mind: '07_배추닭.mind', model: 'models/07_배추닭_대기.glb' },
  { name: '팬텀플라이', number: 1, target: '01_팬텀플라이.png', mind: null, model: 'models/01_팬텀플라이_대기.glb' },
  { name: '모델없음', number: 2, target: '02_모델없음.png', mind: null, model: null },
  { name: '그림없음', number: 3, target: '03_그림없음.png', mind: null, model: 'a.glb' },
  { name: '', number: 4, target: '07_배추닭.png', mind: null, model: 'a.glb' },
];
const bundle = zip([
  ['cards.json', list(cards)], ['07_배추닭.png', 'PNG7'], ['07_배추닭.mind', 'MIND7'], ['01_팬텀플라이.png', 'PNG1'],
  ['02_모델없음.png', 'PNG2'], ['07_배추닭_대기.glb', 'GLB7'],
], true);

const r = await readBundle([file('cards.zip', bundle), file('01_팬텀플라이_대기.glb', new TextEncoder().encode('GLB1').buffer), file('a.glb', new ArrayBuffer(1))]);
check('만들 카드 2장', r.cards.length === 2, JSON.stringify(r.cards.map((c) => c.name)));
check('zip 안의 모델을 찾는다', text(r.cards[0].content) === 'GLB7' && r.cards[0].contentName === '07_배추닭_대기.glb');
check('zip 안의 .mind를 싣는다', text(r.cards[0].mind) === 'MIND7');
check('같이 고른 모델을 찾는다', r.cards[1].contentName === '01_팬텀플라이_대기.glb' && r.cards[1].content.length === 4);
check('.mind가 없으면 null', r.cards[1].mind === null);
check('빠진 카드 3장을 까닭과 함께 알린다', r.skipped.length === 3 && /모델없음: 띄울 모델/.test(r.skipped[0]) && /그림없음: 카드 이미지/.test(r.skipped[1]) && /이름이 없습니다/.test(r.skipped[2]), JSON.stringify(r.skipped));

const noModel = await readBundle([file('cards.zip', bundle)]);
check('모델을 같이 고르지 않으면 그 카드를 알린다', noModel.cards.length === 1 && noModel.skipped.some((s) => /팬텀플라이: 모델 파일\(01_팬텀플라이_대기.glb\)/.test(s)));
const fail = (files, re) => readBundle(files).then(() => false, (e) => re.test(e.message));
check('zip이 없으면 거절', await fail([file('a.glb', new ArrayBuffer(1))], /zip\)을 골라/));
check('cards.json이 없으면 거절', await fail([file('x.zip', zip([['a.png', 'x']]))], /cards\.json이 없습니다/));
check('cards.json이 깨졌으면 거절', await fail([file('x.zip', zip([['cards.json', '{']]))], /읽지 못했습니다/));
check('카드 목록이 없으면 거절', await fail([file('x.zip', zip([['cards.json', '{}']]))], /카드 목록이 없습니다/));

console.log(`\n${pass}개 통과, ${fails.length}개 실패`);
if (fails.length) process.exit(1);
