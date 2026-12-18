// 내 키보 넣기: 「키보 읽기」 인식기가 만든 표 한 줄 → 능력치가 적힌 카드 그림.
// 그림은 계정 전용 카드(js/pack.js)의 같은 종류 카드 위에 능력치 칸을 얹어 만든다.
// 표 읽기·종류 찾기는 화면을 쓰지 않으므로 test/kibo.mjs가 그대로 돌린다.

// 인식기 표의 열 순서. 머리줄이 없는 줄을 붙여 넣었을 때 이 순서로 읽는다.
export const COLUMNS = [
  'name', '전투력', '레벨', '태그', '체력', '체력등급', '공격', '공격등급', '방어', '방어등급',
  '속도', '속도등급', '치명', '치명등급', '여섯째', '여섯째등급', '스킬', '특성1', '특성2', '특성3', '특성4', 'note',
];
const STATS = ['체력', '공격', '방어', '속도', '치명', '여섯째'];

/**
 * 붙여 넣은 표(탭 구분)를 키보 목록으로. 첫 칸이 name인 줄은 머리줄로 본다.
 * 「확인필요」가 남은 칸은 비운다(인식기가 자신 없다고 표시한 값).
 * @returns {Array<{ name, power, level, tags: string[], stats: Array<{ label, value, grade }>, skill, traits: string[] }>}
 */
export function parseKiboTable(text) {
  const lines = String(text ?? '').replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  let cols = COLUMNS;
  const out = [];
  for (const line of lines) {
    const cells = line.split('\t').map((c) => c.trim());
    if (cells[0].toLowerCase() === 'name') { cols = cells; continue; }
    if (cells.length < 5) continue;                       // 탭이 없는 글은 표가 아니다
    const row = Object.fromEntries(cols.map((c, i) => [c, clean(cells[i])]));
    if (!row.name) continue;
    out.push({
      name: row.name,
      power: row['전투력'],
      level: row['레벨'],
      tags: row['태그'].split(',').map((t) => t.trim()).filter(Boolean),
      stats: STATS.map((s) => ({ label: s === '여섯째' ? '특수' : s, value: row[s], grade: row[`${s}등급`] }))
        .filter((s) => s.value),
      skill: row['스킬'],
      traits: ['특성1', '특성2', '특성3', '특성4'].map((k) => row[k]).filter(Boolean),
    });
  }
  return out;
}
const clean = (v) => {
  const s = String(v ?? '').trim();
  return /확인\s*필요/.test(s) || s === '?' ? '' : s;
};

/**
 * 이름으로 종류 찾기. 「별빛 팬텀플라이」처럼 앞에 꾸밈말이 붙으므로, 이름에 통째로 들어 있는
 * 카드 이름 가운데 가장 긴 것을 고른다(띄어쓰기는 무시).
 */
export function findSpecies(name, cards) {
  const squash = (s) => String(s ?? '').replace(/\s+/g, '');
  const n = squash(name);
  let best = null;
  for (const c of cards) {
    const k = squash(c.name);
    if (k && n.includes(k) && (!best || k.length > squash(best.name).length)) best = c;
  }
  return best;
}

/**
 * 계정에 올릴 키보 한 줄. 서버 검증(server/cards.js cleanKibo)과 같은 한도로 자른다. 쓸 수 없으면 null.
 * 다른 기기는 이 값과 계정 전용 카드로 그림·인식 데이터를 다시 만든다(js/main.js rebuildKibo).
 */
export function wireKibo(k) {
  if (!k || typeof k !== 'object') return null;
  const str = (v, n) => String(v ?? '').trim().slice(0, n);
  const name = str(k.name, 60);
  if (!name) return null;
  const out = {
    name,
    power: str(k.power, 20),
    level: str(k.level, 20),
    tags: (Array.isArray(k.tags) ? k.tags : []).slice(0, 10).map((t) => str(t, 30)).filter(Boolean),
    stats: (Array.isArray(k.stats) ? k.stats : []).slice(0, 6)
      .map((s) => ({ label: str(s?.label, 10), value: str(s?.value, 20), grade: str(s?.grade, 4) }))
      .filter((s) => s.label && s.value),
    skill: str(k.skill, 60),
    traits: (Array.isArray(k.traits) ? k.traits : []).slice(0, 4).map((t) => str(t, 60)).filter(Boolean),
  };
  if (typeof k.aspect === 'number' && k.aspect >= 0.2 && k.aspect <= 5) out.aspect = k.aspect;
  return out;
}

// 능력치 등급으로 매기는 별(1~5). SS 4, S 3, A 2, B 1점을 더해 5점마다 별 하나.
const GRADE_POINT = { SS: 4, S: 3, A: 2, B: 1 };
export function kiboStars(k) {
  const sum = (k?.stats ?? []).reduce((s, x) => s + (GRADE_POINT[x?.grade] ?? 0), 0);
  return Math.min(5, 1 + Math.floor(sum / 5));
}
export const starText = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);

/** 같은 키보를 두 번 넣었는지 가리는 열쇠. 이름·레벨·전투력·능력치 값이 모두 같으면 같은 줄로 본다. */
export const kiboKey = (k) => [k.name, k.level, k.power, ...(k.stats ?? []).map((s) => s.value)]
  .map((v) => String(v ?? '').replace(/\s+/g, '')).join('|');

/**
 * 표의 줄마다 만들 카드를 정한다. 종류를 못 찾은 줄, 이미 만든 줄, 표 안에서 겹친 줄은 까닭과 함께 뺀다.
 * @param {ReturnType<typeof parseKiboTable>} rows
 * @param {Array<{ name: string }>} species   계정 전용 카드(종류)
 * @param {Array<object>} made                이 기기에 이미 만든 카드의 kibo 값
 * @returns {{ jobs: Array<{ kibo, base }>, skipped: Array<{ name: string, reason: string }> }}
 */
export function planKiboCards(rows, species, made = []) {
  const seen = new Set(made.filter(Boolean).map(kiboKey));
  const jobs = [];
  const skipped = [];
  for (const kibo of rows) {
    const key = kiboKey(kibo);
    if (seen.has(key)) { skipped.push({ name: kibo.name, reason: '이미 만든 카드' }); continue; }
    const base = findSpecies(kibo.name, species);
    if (!base) { skipped.push({ name: kibo.name, reason: '맞는 종류 없음' }); continue; }
    seen.add(key);
    jobs.push({ kibo, base });
  }
  return { jobs, skipped };
}

// ── 그림 ──
const GRADE_COLOR = { SS: '#ffcf4a', S: '#f4b63a', A: '#b98cf0', B: '#62a8f5', C: '#6fcf8a', D: '#aab4b8' };
const FONT = '"Pretendard", "Noto Sans KR", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif';

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
// 칸 너비를 넘는 글은 줄여 쓴다
function fitText(ctx, text, x, y, maxWidth, size, weight = 700) {
  let px = size;
  do {
    ctx.font = `${weight} ${px}px ${FONT}`;
    px -= 1;
  } while (ctx.measureText(text).width > maxWidth && px > 10);
  ctx.fillText(text, x, y);
}

/**
 * 내 키보 카드 뒷면: 앞면(같은 종류 카드 그림, 키보 카드 생성기가 만든 것)과 같은 크기로 능력치 칸을 그린다.
 * 앞면은 AR 인식에 쓰고 손대지 않는다. 뒷면은 인쇄해 앞면 뒤에 붙이거나 카드 상세에서 넘겨 본다.
 * 좌표는 700 폭 기준이고 width에 맞춰 늘린다.
 * @param {ReturnType<typeof parseKiboTable>[number]} kibo
 * @param {number} width   앞면 그림 폭(px)
 * @param {number} height  앞면 그림 높이(px)
 * @param {string} [species]  종류 이름(카드 이름과 다를 때 아래에 적는다)
 * @returns {HTMLCanvasElement}
 */
export function drawKiboBack(kibo, width, height, species = '') {
  const k = width / 700, H = height / k;
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.scale(k, k);
  // 바탕: 짙은 청록 판 + 금빛 테두리 두 줄
  roundRect(ctx, 0, 0, 700, H, 34);
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0f2f3a'); bg.addColorStop(0.55, '#123f44'); bg.addColorStop(1, '#0b2530');
  ctx.fillStyle = bg; ctx.fill();
  ctx.save(); ctx.clip();
  ctx.globalAlpha = 0.07; ctx.strokeStyle = '#bfe9dc'; ctx.lineWidth = 2;
  for (let x = -H; x < 700; x += 38) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + H, H); ctx.stroke(); }
  ctx.restore();
  ctx.lineWidth = 10; ctx.strokeStyle = '#c9b27a';
  roundRect(ctx, 5, 5, 690, H - 10, 30); ctx.stroke();
  ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(233, 214, 160, .7)';
  roundRect(ctx, 22, 22, 656, H - 44, 22); ctx.stroke();

  // 위: 별 등급과 이름
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffe28a'; ctx.font = `800 52px ${FONT}`;
  ctx.fillText(starText(kiboStars(kibo)), 350, 120);
  ctx.fillStyle = '#fff';
  fitText(ctx, kibo.name, 350, 200, 600, 54, 800);
  const sub = [kibo.level ? `Lv.${kibo.level}` : '', species && species !== kibo.name ? species : ''].filter(Boolean).join(' · ');
  if (sub) { ctx.fillStyle = '#a9dccd'; fitText(ctx, sub, 350, 258, 560, 30, 700); }

  // 가운데: 능력치 칸(AR 패널과 같은 그림)을 폭 640으로
  const s = 640 / PANEL.W, top = Math.max(300, (H - PANEL.H * s) / 2 + 60);
  ctx.save(); ctx.translate(30, top); ctx.scale(s, s);
  drawPanel(ctx, kibo, 0, 0);
  ctx.restore();
  return canvas;
}

// 능력치 칸 크기(700 폭 카드 기준 좌표)
export const PANEL = { W: 612, H: 362 };

/**
 * 능력치 칸만 그린 그림. AR에서 모델 옆에 띄우는 패널(js/content.js kiboPanel)이 쓴다.
 * 가장자리는 투명하다. @param {number} scale  해상도 배율
 */
export function drawKiboPanel(kibo, scale = 2) {
  const pad = 6;
  const canvas = document.createElement('canvas');
  canvas.width = (PANEL.W + pad * 2) * scale;
  canvas.height = (PANEL.H + pad * 2) * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  drawPanel(ctx, kibo, pad, pad);
  return canvas;
}

function drawPanel(ctx, kibo, X, Y) {
  const { W, H } = PANEL;
  ctx.textBaseline = 'middle';
  roundRect(ctx, X, Y, W, H, 18);
  ctx.fillStyle = 'rgba(12, 44, 46, .86)';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#bfe9dc';
  ctx.stroke();

  // 이름 · 레벨
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'left';
  fitText(ctx, kibo.name, X + 22, Y + 40, W - 170, 36, 800);
  if (kibo.level) {
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffe28a';
    fitText(ctx, `Lv.${kibo.level}`, X + W - 22, Y + 40, 120, 32, 800);
  }
  // 전투력 · 태그
  ctx.textAlign = 'left';
  let tx = X + 22;
  if (kibo.power) {
    const power = Number(kibo.power.replace(/\D/g, ''));
    const label = `전투력 ${Number.isFinite(power) && power ? power.toLocaleString('en-US') : kibo.power}`;
    ctx.font = `800 24px ${FONT}`;
    const w = ctx.measureText(label).width + 24;
    roundRect(ctx, tx, Y + 70, w, 36, 8);
    ctx.fillStyle = '#ffe28a';
    ctx.fill();
    ctx.fillStyle = '#12302f';
    ctx.fillText(label, tx + 12, Y + 89);
    tx += w + 10;
  }
  ctx.font = `700 20px ${FONT}`;
  for (const tag of kibo.tags) {
    const w = ctx.measureText(tag).width + 20;
    if (tx + w > X + W - 18) break;
    roundRect(ctx, tx, Y + 70, w, 36, 8);
    ctx.fillStyle = 'rgba(255,255,255,.16)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.55)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#e8fff8';
    ctx.fillText(tag, tx + 10, Y + 89);
    tx += w + 8;
  }

  // 능력치 6칸 (2열 × 3줄)
  const cw = (W - 44 - 14) / 2;
  kibo.stats.slice(0, 6).forEach((s, i) => {
    const x = X + 22 + (i % 2) * (cw + 14);
    const y = Y + 122 + Math.floor(i / 2) * 52;
    roundRect(ctx, x, y, cw, 44, 8);
    ctx.fillStyle = i % 4 === 0 || i % 4 === 3 ? 'rgba(255,255,255,.14)' : 'rgba(0,0,0,.28)';
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#a9dccd';
    ctx.font = `700 21px ${FONT}`;
    ctx.fillText(s.label, x + 12, y + 23);
    const grade = s.grade && GRADE_COLOR[s.grade] ? s.grade : '';
    if (grade) {
      roundRect(ctx, x + cw - 54, y + 7, 44, 30, 6);
      ctx.fillStyle = GRADE_COLOR[grade];
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#1a1a1a';
      ctx.font = `900 21px ${FONT}`;
      ctx.fillText(grade, x + cw - 32, y + 23);
    }
    ctx.textAlign = 'right';
    ctx.fillStyle = '#fff';
    fitText(ctx, s.value, x + cw - (grade ? 64 : 12), y + 23, cw - 150, 27, 800);
  });

  // 스킬 · 특성
  ctx.textAlign = 'left';
  let y = Y + 122 + 3 * 52 + 22;
  if (kibo.skill) {
    ctx.fillStyle = '#ffe28a';
    ctx.font = `800 21px ${FONT}`;
    ctx.fillText('스킬', X + 22, y);
    ctx.fillStyle = '#fff';
    fitText(ctx, kibo.skill, X + 74, y, W - 100, 23, 700);
  }
  if (kibo.traits.length) {
    y += 34;
    ctx.fillStyle = '#ffe28a';
    ctx.font = `800 21px ${FONT}`;
    ctx.fillText('특성', X + 22, y);
    ctx.fillStyle = '#e8fff8';
    fitText(ctx, kibo.traits.join(' · '), X + 74, y, W - 100, 21, 700);
  }
}
