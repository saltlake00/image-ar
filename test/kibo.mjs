// 내 키보 넣기(js/kibo.js)의 표 읽기·종류 찾기 시험. 서버 없이 돈다.
// 실행: npm run test:kibo
import { COLUMNS, parseKiboTable, findSpecies, planKiboCards, kiboKey, kiboStars, starText } from '../js/kibo.js';

let pass = 0;
const fails = [];
function check(name, cond, detail = '') {
  if (cond) { pass += 1; console.log(`  ok   ${name}`); }
  else { fails.push(name); console.log(`  FAIL ${name} ${detail}`); }
}

const ROW = '별빛 팬텀플라이\t13013\t70\t화력, 귀염둥이, 활성 비늘 가루\t10046\tD\t886\tS\t443\tD\t336\tS\t32.1%\tSS\t246\tS\t미혹의 바람\t거침없는 기세\t기발한 생각\t정직·우수\t신중·일반\t';
const HEAD = COLUMNS.join('\t');

const [k] = parseKiboTable(`﻿${HEAD}\r\n${ROW}\r\n`);
check('머리줄이 있는 표를 읽는다', k?.name === '별빛 팬텀플라이' && k.power === '13013' && k.level === '70');
check('태그를 쉼표로 나눈다', JSON.stringify(k.tags) === JSON.stringify(['화력', '귀염둥이', '활성 비늘 가루']));
check('능력치 6칸과 등급', k.stats.length === 6 && k.stats[1].value === '886' && k.stats[1].grade === 'S' && k.stats[4].value === '32.1%' && k.stats[4].grade === 'SS');
check('스킬과 특성 4개', k.skill === '미혹의 바람' && k.traits.length === 4 && k.traits[3] === '신중·일반');
check('머리줄 없이 한 줄만 붙여도 읽는다', parseKiboTable(ROW)[0]?.stats[0].value === '10046');
check('여러 줄이면 줄마다 한 장', parseKiboTable(`${HEAD}\n${ROW}\n${ROW.replace('별빛 팬텀플라이', '나이트폴')}`).length === 2);
check('표가 아닌 글은 빈 목록', parseKiboTable('안녕하세요\n이건 표가 아닙니다').length === 0);
const unsure = parseKiboTable(ROW.replace('\t886\t', '\t확인필요\t'))[0];
check('확인필요 칸은 뺀다', unsure.stats.length === 5 && !unsure.stats.some((s) => s.label === '공격'));
// 열 순서가 다른 머리줄도 이름으로 맞춘다
const swapped = parseKiboTable('name\t레벨\t전투력\t태그\t체력\n별빛 팬텀플라이\t70\t13013\t화력\t10046')[0];
check('머리줄의 열 이름을 따른다', swapped.level === '70' && swapped.power === '13013');

const cards = [{ name: '여우' }, { name: '왕관 여우' }, { name: '팬텀플라이' }];
check('꾸밈말이 붙은 이름에서 종류를 찾는다', findSpecies('별빛 팬텀플라이', cards)?.name === '팬텀플라이');
check('겹치면 긴 이름을 고른다', findSpecies('빛나는 왕관여우', cards)?.name === '왕관 여우');
check('없는 종류는 null', findSpecies('알 수 없는 키보', cards) === null);

// 여러 줄 → 만들 카드 정하기
const pack = [{ name: '팬텀플라이' }, { name: '나이트폴' }];
const night = ROW.replace('별빛 팬텀플라이', '나이트폴');
const odd = ROW.replace('별빛 팬텀플라이', '알 수 없는 키보');
const three = parseKiboTable(`${HEAD}\n${ROW}\n${night}\n${odd}`);
const plan = planKiboCards(three, pack);
check('줄마다 종류를 찾아 카드로', plan.jobs.length === 2 && plan.jobs[1].base.name === '나이트폴');
check('종류 없는 줄은 까닭과 함께 건너뜀', plan.skipped.length === 1 && plan.skipped[0].reason === '맞는 종류 없음');
const again = planKiboCards(three, pack, [three[0]]);
check('이미 만든 줄은 건너뜀', again.jobs.length === 1 && again.skipped.some((s) => s.reason === '이미 만든 카드'));
const dup = planKiboCards(parseKiboTable(`${ROW}\n${ROW}`), pack);
check('표 안에서 겹친 줄은 한 장만', dup.jobs.length === 1 && dup.skipped.length === 1);
const lvUp = parseKiboTable(ROW.replace('\t70\t', '\t71\t'))[0];
check('레벨이 다르면 다른 카드', kiboKey(lvUp) !== kiboKey(three[0]) && planKiboCards([lvUp], pack, [three[0]]).jobs.length === 1);

// 별: SS 4, S 3, A 2, B 1점, 5점마다 하나
check('팬텀플라이 줄은 별 3개', kiboStars(three[0]) === 3 && starText(3) === '★★★☆☆');
check('등급이 없으면 별 1개', kiboStars({ stats: [] }) === 1 && kiboStars(null) === 1);
check('모두 SS면 별 5개', kiboStars({ stats: Array(6).fill({ grade: 'SS' }) }) === 5);

console.log(`\n${pass} 통과, ${fails.length} 실패`);
process.exit(fails.length ? 1 : 0);
