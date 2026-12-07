// 키보 도감(js/dex.js) 시험. 서버 없이 돈다. 실행: npm run test:dex
import { dexEntries, markSeen, loadSeen, speciesOf } from '../js/dex.js';

let pass = 0;
const fails = [];
function check(name, cond, detail = '') {
  if (cond) { pass += 1; console.log(`  ok   ${name}`); }
  else { fails.push(name); console.log(`  FAIL ${name} ${detail}`); }
}
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };

const species = [
  { id: 'pack-b', name: '나이트폴', pack: true, number: 2 },
  { id: 'pack-a', name: '팬텀플라이', pack: true, number: 1 },
  { id: 'pack-c', name: '왕관여우', pack: true, number: 4 },
];
const kibo = (name, power) => ({ id: `u-${name}-${power}`, record: { kibo: { name, power: String(power) } } });
const cards = [{ id: 'sample', builtin: true }, ...species, kibo('별빛 팬텀플라이', 13013), kibo('빛나는 팬텀플라이', 9000), kibo('그림자 나이트폴', 15820)];

const st = memory();
check('처음에는 본 기록 없음', Object.keys(loadSeen(st)).length === 0);
let d = dexEntries(species, cards, loadSeen(st));
check('번호 순서', d.entries.map((e) => e.number).join() === '1,2,4');
check('내 키보 카드가 있으면 본 것·가진 것', d.seen === 2 && d.owned === 2 && d.total === 3);
check('여러 장이면 전투력 높은 카드가 대표', d.entries[0].best.record.kibo.power === '13013' && d.entries[0].owned.length === 2);
check('없는 종류는 안 봄', d.entries[2].seen === false && d.entries[2].best === null);

let r = markSeen(species[2], species, st, 1000);
check('종류 카드를 처음 보면 first', r?.first === true && r.species.id === 'pack-c');
r = markSeen(species[2], species, st, 2000);
check('두 번째는 first 아님, 횟수 2', r?.first === false && loadSeen(st)['pack-c'].count === 2 && loadSeen(st)['pack-c'].first === 1000);
r = markSeen(cards.at(-1), species, st);
check('내 키보 카드는 그 종류로 적힘', r?.species.id === 'pack-b' && r.first === true);
check('도감에 없는 카드는 null', markSeen(cards[0], species, st) === null && speciesOf(null, species) === null);
d = dexEntries(species, cards, loadSeen(st));
check('스캔하면 본 종류가 늘어남', d.seen === 3 && d.entries[2].scans === 2);
check('깨진 저장값은 빈 기록', Object.keys(loadSeen({ getItem: () => '{broken' })).length === 0);

console.log(`\n${pass} 통과, ${fails.length} 실패`);
process.exit(fails.length ? 1 : 0);
