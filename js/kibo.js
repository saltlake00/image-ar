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
 * 내 키보 카드 그림: 같은 종류 카드(700×1115, 54×86mm)와 같은 크기·비율이다. 그림창 아래쪽에 능력치 칸을 두고,
 * 그림창 내용(배경·캐릭터)은 칸 위 자리에 맞게 줄여 가운데에 놓는다. 줄어 남는 양옆은 같은 배경을
 * 흐리게 깔고 경계를 부드럽게 섞는다. 오른쪽 위 속성 배지는 원래 자리·크기로 다시 얹는다.
 * 좌표는 700 폭 기준이고 그림 크기에 맞춰 늘린다.
 * @param {CanvasImageSource & { width: number, height: number }} image  같은 종류의 카드 그림
 * @param {ReturnType<typeof parseKiboTable>[number]} kibo
 * @returns {HTMLCanvasElement}
 */
export function drawKiboCard(image, kibo) {
  const iw = image.naturalWidth ?? image.width, ih = image.naturalHeight ?? image.height;
  const k = iw / 700;                                   // 그림 px / 700 폭 좌표
  const canvas = document.createElement('canvas');
  canvas.width = iw;
  canvas.height = Math.round(1115 * k);                 // 옛 7:10 그림이 와도 54×86 카드로
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0, iw, canvas.height);
  const px = (y) => Array.from(ctx.getImageData(Math.round(350 * k), Math.round(y * k), 1, 1).data.slice(0, 3));
  let deep = px(WIN.Y + WIN.H - 6);                     // 그림창 아래 테두리 선(가장 짙은 색)
  for (let y = WIN.Y + WIN.H - 6; y < WIN.Y + WIN.H + 12; y++) { const c = px(y); if (c[0] + c[1] + c[2] < deep[0] + deep[1] + deep[2]) deep = c; }
  const light = px(WIN.Y + WIN.H + 13);

  const src = document.createElement('canvas');           // 정규화한 원본(아래에서 덮어 그리므로 따로 둔다)
  src.width = canvas.width; src.height = canvas.height;
  src.getContext('2d').drawImage(canvas, 0, 0);
  ctx.scale(k, k);
  ctx.save();
  roundRect(ctx, WIN.X, WIN.Y, WIN.W, WIN.H, WIN.R);
  ctx.clip();
  // 바탕: 그림창 위쪽 배경을 흐리게 크게
  // (ctx.filter는 사파리에서 안 될 수 있어 아주 작게 줄였다 늘리는 방법으로 흐린다)
  const small = document.createElement('canvas');
  small.width = 24; small.height = 36;
  small.getContext('2d').drawImage(src, (WIN.X + 40) * k, (WIN.Y + 140) * k, 480 * k, 140 * k, 0, 0, 24, 36);   // 배지 아래·캐릭터 위 배경만(잔상 방지)
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small, WIN.X, WIN.Y, WIN.W, WIN.H);
  // 그림창 전체를 칸 위 자리에 맞게 줄여 가운데에(양옆 경계는 투명하게 섞는다)
  const s = (CARD.Y - 8 - WIN.Y) / ART.H, w = WIN.W * s, h = ART.H * s, x0 = 350 - w / 2;
  const art = document.createElement('canvas');
  art.width = Math.round(w * k); art.height = Math.round(h * k);
  const a = art.getContext('2d');
  a.drawImage(src, WIN.X * k, ART.Y * k, WIN.W * k, ART.H * k, 0, 0, art.width, art.height);
  const fade = a.createLinearGradient(0, 0, art.width, 0), f = 36 / w;
  fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(f, '#000'); fade.addColorStop(1 - f, '#000'); fade.addColorStop(1, 'rgba(0,0,0,0)');
  a.globalCompositeOperation = 'destination-in';
  a.fillStyle = fade;
  a.fillRect(0, 0, art.width, art.height);
  // 줄인 그림 속 속성 배지는 지운다(원래 크기 배지를 원래 자리에 다시 얹는다)
  a.globalCompositeOperation = 'destination-out';
  const bx = (BADGE.X - WIN.X) * s * k, by = (BADGE.Y - ART.Y) * s * k, br = BADGE.R * s * k;
  const hole = a.createRadialGradient(bx, by, br * 0.8, bx, by, br * 1.25);
  hole.addColorStop(0, '#000'); hole.addColorStop(1, 'rgba(0,0,0,0)');
  a.fillStyle = hole;
  a.fillRect(bx - br * 1.3, by - br * 1.3, br * 2.6, br * 2.6);
  ctx.drawImage(art, x0, WIN.Y, w, h);
  // 속성 배지: 원래 그림에서 원래 자리로
  ctx.beginPath();
  ctx.arc(BADGE.X, BADGE.Y, BADGE.R, 0, Math.PI * 2);
  ctx.clip();
  ctx.drawImage(src, (BADGE.X - BADGE.R) * k, (BADGE.Y - BADGE.R) * k, BADGE.R * 2 * k, BADGE.R * 2 * k, BADGE.X - BADGE.R, BADGE.Y - BADGE.R, BADGE.R * 2, BADGE.R * 2);
  ctx.restore();
  drawCardPanel(ctx, kibo, CARD.X, CARD.Y, deep, light);
  return canvas;
}

// 700×1115(54×86mm) 카드 좌표. WIN: 그림창, ART: 줄여 옮길 그림창 윗부분(번호표·클로버가 있는 아래 띠는 뺀다),
// BADGE: 속성 배지(그림자 포함), CARD: 능력치 칸(그림창 아래쪽)
const WIN = { X: 18, Y: 18, W: 664, H: 1015, R: 26 };
const ART = { Y: 18, H: 887 };
const BADGE = { X: 626, Y: 78, R: 50 };
export const CARD = { X: 30, Y: 781, W: 640, H: 244 };

/** 카드 속 능력치 칸: 이름·레벨, 전투력·태그, 능력치 3열 × 2줄, 스킬·특성 */
function drawCardPanel(ctx, kibo, X, Y, deep, light) {
  const { W, H } = CARD;
  const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  ctx.textBaseline = 'middle';
  roundRect(ctx, X, Y, W, H, 16);
  ctx.fillStyle = rgb(deep.map((v) => v * 0.55), 0.96);
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = rgb(light.map((v) => Math.min(255, v + 40)));
  ctx.stroke();

  ctx.fillStyle = '#fff';
  ctx.textAlign = 'left';
  fitText(ctx, kibo.name, X + 20, Y + 28, W - 160, 30, 800);
  if (kibo.level) {
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffe28a';
    fitText(ctx, `Lv.${kibo.level}`, X + W - 20, Y + 28, 120, 26, 800);
  }
  ctx.textAlign = 'left';
  let tx = X + 20;
  const chip = (label, fill, ink, font, stroke) => {
    ctx.font = font;
    const w = ctx.measureText(label).width + 20;
    if (tx + w > X + W - 16) return false;
    roundRect(ctx, tx, Y + 50, w, 30, 7);
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.stroke(); }
    ctx.fillStyle = ink;
    ctx.fillText(label, tx + 10, Y + 66);
    tx += w + 8;
    return true;
  };
  if (kibo.power) {
    const power = Number(kibo.power.replace(/\D/g, ''));
    chip(`전투력 ${Number.isFinite(power) && power ? power.toLocaleString('en-US') : kibo.power}`, '#ffe28a', '#1f1a08', `800 21px ${FONT}`);
  }
  for (const tag of kibo.tags) if (!chip(tag, 'rgba(255,255,255,.14)', '#f2f7f4', `700 18px ${FONT}`, 'rgba(255,255,255,.5)')) break;

  const cw = (W - 40 - 2 * 10) / 3;
  kibo.stats.slice(0, 6).forEach((s, i) => {
    const x = X + 20 + (i % 3) * (cw + 10);
    const y = Y + 90 + Math.floor(i / 3) * 44;
    roundRect(ctx, x, y, cw, 38, 7);
    ctx.fillStyle = (i + Math.floor(i / 3)) % 2 ? 'rgba(0,0,0,.28)' : 'rgba(255,255,255,.12)';
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,.72)';
    ctx.font = `700 18px ${FONT}`;
    ctx.fillText(s.label, x + 10, y + 21);
    const grade = s.grade && GRADE_COLOR[s.grade] ? s.grade : '';
    if (grade) {
      roundRect(ctx, x + cw - 40, y + 7, 32, 26, 5);
      ctx.fillStyle = GRADE_COLOR[grade];
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#1a1a1a';
      ctx.font = `900 18px ${FONT}`;
      ctx.fillText(grade, x + cw - 24, y + 21);
    }
    ctx.textAlign = 'right';
    ctx.fillStyle = '#fff';
    fitText(ctx, s.value, x + cw - (grade ? 48 : 10), y + 21, cw - 100, 23, 800);
  });

  ctx.textAlign = 'left';
  let y = Y + 90 + 2 * 44 + 18;
  const line = (head, text, color, px) => {
    ctx.fillStyle = '#ffe28a';
    ctx.font = `800 19px ${FONT}`;
    ctx.fillText(head, X + 20, y);
    ctx.fillStyle = color;
    fitText(ctx, text, X + 68, y, W - 88, px, 700);
    y += 29;
  };
  if (kibo.skill) line('스킬', kibo.skill, '#fff', 21);
  if (kibo.traits.length) line('특성', kibo.traits.join(' · '), '#eef6f2', 19);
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
