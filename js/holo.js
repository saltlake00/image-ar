// 카드 크게 보기: 손가락·마우스나 폰 기울기를 따라 카드가 기울고, 빛 반사(글레어)와 은빛 박 광택이 움직인다.
// 실물 홀로 카드를 손에 들고 비춰 보는 느낌을 흉내 낸 것. 방식은 pokemon-cards-css(simeydotme)의
// 「포인터 위치 → CSS 변수 → 그라데이션 위치·혼합 모드」를 따랐고, 그림은 쓰지 않고 그라데이션만 쓴다.

import { CARD } from './kibo.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/**
 * @param {HTMLElement} root   .holo-view (index.html)
 * @param {{ image: string, name: string, sub?: string, rare?: boolean, framed?: boolean }} card
 * @returns {() => void}  닫기(정리)
 */
export function openHolo(root, card) {
  const tilt = root.querySelector('.holo-card');
  root.querySelector('.holo-card img').src = card.image;
  root.querySelector('.holo-name').textContent = card.name;
  root.querySelector('.holo-sub').textContent = card.sub ?? '';
  tilt.classList.toggle('rare', !!card.rare);
  tilt.classList.toggle('framed', !!card.framed);   // 키보 카드 틀: 반짝임을 테두리(+능력치 칸)에만
  // 내 키보 카드는 그림창 아래에 능력치 칸을 끼워 길어졌다(js/kibo.js CARD). 그림 높이로 마스크 위치를 잡는다
  const img = root.querySelector('.holo-card img');
  const place = () => {
    if (!card.rare || !img.naturalWidth) return;
    const H = 700 * img.naturalHeight / img.naturalWidth;
    tilt.style.aspectRatio = `700 / ${H.toFixed(1)}`;
    tilt.style.width = `min(78vw, ${(64 * 700 / H).toFixed(2)}vh, 380px)`;
    tilt.style.borderRadius = `4.5% / ${(3.2 * 1000 / H).toFixed(2)}%`;
    const box = (x, y, w, h) => `linear-gradient(#000 0 0) ${(x / (700 - w) * 100).toFixed(2)}% ${(y / (H - h) * 100).toFixed(2)}% / ${(w / 7).toFixed(2)}% ${(h / H * 100).toFixed(2)}% no-repeat`;
    for (const el of tilt.querySelectorAll('.holo-shine, .holo-glare')) {
      el.style.setProperty('--win', box(18, 18, 664, 897));
      el.style.setProperty('--panel', box(CARD.X, CARD.CUT + CARD.GAP, CARD.W, CARD.H));
    }
  };
  for (const p of ['aspect-ratio', 'width', 'border-radius']) tilt.style.removeProperty(p);
  for (const el of tilt.querySelectorAll('.holo-shine, .holo-glare')) { el.style.removeProperty('--win'); el.style.removeProperty('--panel'); }
  if (img.complete) place(); else img.addEventListener('load', place, { once: true });
  root.hidden = false;

  // x, y: 0~1 (카드 위 포인터 위치). 0.5, 0.5가 정면
  let x = 0.5, y = 0.5, tx = 0.5, ty = 0.5, raf = 0, idle = 0;
  const paint = () => {
    x += (tx - x) * 0.18;
    y += (ty - y) * 0.18;
    tilt.style.setProperty('--rx', `${((y - 0.5) * -26).toFixed(2)}deg`);
    tilt.style.setProperty('--ry', `${((x - 0.5) * 30).toFixed(2)}deg`);
    tilt.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
    tilt.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
    tilt.style.setProperty('--hyp', Math.hypot(x - 0.5, y - 0.5).toFixed(3));
    raf = requestAnimationFrame(paint);
  };
  raf = requestAnimationFrame(paint);

  const point = (e) => {
    const r = tilt.getBoundingClientRect();
    tx = clamp((e.clientX - r.left) / r.width, 0, 1);
    ty = clamp((e.clientY - r.top) / r.height, 0, 1);
    idle = performance.now();
  };
  const rest = () => { tx = 0.5; ty = 0.5; };
  // 폰 기울기: 화면을 들고 있는 기본 자세(앞으로 40° 숙임)를 정면으로 본다
  const orient = (e) => {
    if (e.gamma == null || performance.now() - idle < 1500) return;   // 손가락으로 만지는 중이면 손가락 우선
    tx = clamp(0.5 + e.gamma / 50, 0, 1);
    ty = clamp(0.5 + (e.beta - 40) / 50, 0, 1);
  };
  root.addEventListener('pointermove', point);
  root.addEventListener('pointerdown', point);
  root.addEventListener('pointerleave', rest);
  const up = (e) => { if (e.pointerType !== 'mouse') rest(); };
  root.addEventListener('pointerup', up);
  window.addEventListener('deviceorientation', orient);

  return () => {
    cancelAnimationFrame(raf);
    root.removeEventListener('pointermove', point);
    root.removeEventListener('pointerdown', point);
    root.removeEventListener('pointerleave', rest);
    root.removeEventListener('pointerup', up);
    window.removeEventListener('deviceorientation', orient);
    root.hidden = true;
  };
}
