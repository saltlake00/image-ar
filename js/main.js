// 앱 화면 전체 (index.html): 메인 → 카드 상세/추가/설정 시트 → AR 화면 → 촬영 결과
import {
  APP, TRACKING_PRESETS, DEFAULT_TRACKING, CAMERA_OPTIONS, DEFAULT_CAMERA,
  trackingFor, cameraFor, MAX_RECORD_SECONDS,
} from './config.js';
import { loadLibrary, activeVariant, typeLabel } from './cards.js';
import {
  loadSettings, saveSettings, listCards, getCard, putCard, deleteCard, updateCard, loadDeletes, saveDeletes, newId,
} from './store.js';
import { accountReady, onAccountChange, recheckAccount } from './account.js';
import { syncCards, adoptCards } from './sync.js';
import { loadPack, packMind } from './pack.js';
import { dexEntries, loadSeen, markSeen, speciesOf } from './dex.js';
import { kiboStars, starText, findSpecies } from './kibo.js';
import { openHolo } from './holo.js';
import { captureFrame, startRecording, canRecord, fileName } from './capture.js';

const $ = (id) => document.getElementById(id);

// 배포 직후에는 브라우저에 남아 있던 예전 index.html 과 새 스크립트가 섞일 수 있다.
// 그러면 화면 요소가 없어 아무것도 동작하지 않으므로, 한 번만 새로 받아 온다.
if (!$('grid') || !$('ar') || !$('remote')) {
  const url = new URL(location.href);
  if (!url.searchParams.has('fresh')) {
    url.searchParams.set('fresh', Date.now());
    location.replace(url);
  }
  throw new Error('예전 화면이 캐시에 남아 있습니다. 새로 고침해 주세요.');
}
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

// MindAR(약 2.5MB)는 메인 화면이 뜬 뒤 뒤에서 미리 받아 둠 → "스캔 시작"을 눌렀을 때 바로 시작
const arModule = import('./ar.js');
const compileModule = () => import('./compile.js');
arModule.catch((e) => console.error('AR 모듈 로드 실패:', e));

const settings = loadSettings();
settings.tracking ??= DEFAULT_TRACKING;
settings.camera ??= DEFAULT_CAMERA;
// 예전 주소(?demo=portal 등)로 들어오면 샘플 카드의 효과 선택으로 반영
const demo = new URLSearchParams(location.search).get('demo');
if (demo) settings.variant.sample = demo;

let library = [];

// ───────── 공용 ─────────
let toastTimer = 0;
function toast(text, ms = 2800) {
  const t = $('toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

// 터치로 쓰는 기기(폰·태블릿)인지. 마우스로 쓰는 PC와 동작을 달리할 때 사용
const isTouch = matchMedia('(pointer: coarse)').matches;

// ── 화면 겹(시트 · AR · 촬영 결과)과 뒤로가기 ──
// 겹을 열 때마다 방문 기록을 하나 쌓아 둔다. 그러면 폰의 뒤로가기(제스처)가
// 사이트를 떠나는 대신 맨 위 겹만 닫는다. 닫기 버튼도 같은 길(back)을 탄다.
const layers = [];
let busy = false;                                  // 컴파일·저장 중에는 닫지 못하게
// 기록에는 "이 지점에서 열려 있던 겹의 수"를 남긴다. 새로고침 전에 남은 기록과 섞이지 않게 이번 실행의 표식(run)도 함께
const run = Date.now();
const mark = () => ({ run, layer: layers.length });
history.replaceState(mark(), '');
function pushLayer(close) {
  layers.push(close);
  history.pushState(mark(), '');
}
function swapLayer(close) { layers.splice(-1, 1, close); }   // 맨 위 겹을 다른 화면으로 바꿔치기
function back() { if (layers.length && !busy) history.back(); }
addEventListener('popstate', (e) => {
  const depth = e.state?.run === run ? e.state.layer : 0;   // 돌아간 지점에 열려 있어야 할 겹의 수
  if (depth >= layers.length) return;
  if (busy) { history.pushState(mark(), ''); return; }
  while (layers.length > depth) layers.pop()();
});

function openSheet(id, replace = false) {
  const wrap = $(id);
  wrap.hidden = false;
  wrap.querySelector('.sheet').scrollTop = 0;
  const close = () => { wrap.hidden = true; };
  if (replace) swapLayer(close);
  else pushLayer(close);
}
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', back));
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') back();
  // PC: AR 화면에서 스페이스바로 촬영
  if (e.key === ' ' && session && $('result').hidden && e.target === document.body) { e.preventDefault(); shutter.click(); }
});

// 시트 위쪽 손잡이를 아래로 끌어내려 닫기 (폰)
document.querySelectorAll('.sheet').forEach((sheet) => {
  const grab = sheet.querySelector('.grab');
  let startY = null;
  let dy = 0;
  let t0 = 0;
  grab.addEventListener('pointerdown', (e) => {
    if (busy) return;
    startY = e.clientY;
    dy = 0;
    t0 = e.timeStamp;
    grab.setPointerCapture(e.pointerId);
    sheet.style.transition = 'none';
  });
  grab.addEventListener('pointermove', (e) => {
    if (startY === null) return;
    dy = Math.max(0, e.clientY - startY);
    sheet.style.transform = `translateY(${dy}px)`;
  });
  const end = (e) => {
    if (startY === null) return;
    const fast = dy / Math.max(1, e.timeStamp - t0) > 0.6;      // 빠르게 튕긴 경우
    startY = null;
    sheet.style.transition = '';
    sheet.style.transform = '';
    if (dy > 90 || (fast && dy > 24)) back();
  };
  grab.addEventListener('pointerup', end);
  grab.addEventListener('pointercancel', end);
});

// 확대 차단 보강: 브라우저가 "확대 금지" 설정을 무시하는 경우(삼성 인터넷, iOS Safari)
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault());

function segment(root, options, current, onPick) {
  root.replaceChildren(...Object.entries(options).map(([id, o]) => {
    const b = el('button', { textContent: o.label, className: id === current ? 'on' : '' });
    b.addEventListener('click', () => {
      root.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      onPick(id, o);
    });
    return b;
  }));
}

// ───────── 메인 화면 ─────────
$('app-name').textContent = APP.name;
document.title = APP.name;
$('headline').replaceChildren(APP.headline.at(0), el('br'), el('em', { textContent: APP.headline.at(1) }));
$('tagline').textContent = APP.tagline;

const PLUS = '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>';

// 첫 화면 오른쪽에 실물 카드처럼 겹쳐 놓는 카드 석 장: 도감에서 만난 키보 → 내 카드 → 기본 카드 순.
// 아직 못 만난 키보는 도감에서 실루엣이므로 여기서도 보여 주지 않는다.
let heroKey = '';
function renderHero() {
  const seen = loadSeen();
  const pick = [
    ...library.filter((c) => c.pack && seen[c.id]),
    ...library.filter((c) => !c.pack && !c.builtin),
    ...library.filter((c) => c.builtin),
  ].slice(0, 3);
  const key = pick.map((c) => `${c.id}:${c.image}`).join('|');   // 그림을 바꾸면 주소가 바뀌므로 그것도 본다
  if (key === heroKey) return;            // 같은 카드면 다시 그리지 않는다(나눠 주는 움직임이 또 나오지 않게)
  heroKey = key;
  $('hero-stack').dataset.n = pick.length;
  $('hero-stack').replaceChildren(...pick.map((c) => el('img', { src: c.image, alt: '', decoding: 'async' })));
}

function renderGrid() {
  const grid = $('grid');
  // 도감에 나오는 계정 전용 카드는 도감에서만 보여 준다 (같은 카드가 두 번 나오지 않게)
  const mine = library.filter((c) => !c.pack);
  const tiles = mine.map((card) => {
    const variant = activeVariant(card, settings);
    const k = card.record?.kibo;
    const tile = el('button', { className: 'card' },
      el('div', { className: 'card-img' }, el('img', { src: card.image, alt: '', loading: 'lazy' })),
      el('div', { className: 'card-meta' },
        el('b', { textContent: card.name }),
        el('span', { textContent: [k && starText(kiboStars(k)), variant.label].filter(Boolean).join(' · ') }),
        // 주인(이 기기·내 계정·다른 계정)은 좁은 칸에서도 잘리지 않게 따로 한 줄
        el('span', { textContent: card.builtin ? '기본 카드' : ownerLabel(card.record) }),
      ),
    );
    tile.addEventListener('click', () => openDetail(card));
    return tile;
  });

  const add = el('button', { className: 'card add' },
    el('div', { className: 'card-img' }, el('span', { className: 'plus', innerHTML: PLUS }), el('b', { textContent: '카드 추가' })),
    el('div', { className: 'card-meta' }, el('span', { textContent: '내 이미지와 콘텐츠로' })),
  );
  add.addEventListener('click', () => openEditor(null));

  grid.replaceChildren(...tiles, add);
  $('card-count').textContent = `${mine.length}장`;
  renderDex();
}

const STAMP_OPTIONS = { on: { label: '넣기' }, off: { label: '빼기' } };

// ───────── 키보 도감 ─────────
// 계정 전용 카드(종류)마다 「본 적 없음 → 스캔함 → 내 카드 있음」. 규칙은 js/dex.js
const packSpecies = () => library.filter((c) => c.pack);
function renderDex() {
  renderHero();             // 도감이 바뀌면(새로 만남) 첫 화면 카드 묶음도 바뀐다
  const species = packSpecies();
  $('dex').hidden = !species.length;
  if (!species.length) return;
  const d = dexEntries(species, library, loadSeen());
  $('dex-count').replaceChildren(el('b', { textContent: String(d.seen).padStart(2, '0') }), ` / ${d.total}`);
  $('dex-bar').replaceChildren(...d.entries.map((e) => el('i', { className: e.owned.length ? 'owned' : e.seen ? 'seen' : '' })));
  $('dex-note').textContent = d.seen === d.total
    ? `${d.total}종을 모두 만났어요! 내 키보 카드 ${d.owned}종`
    : `카드를 비추면 도감에 올라가요. 내 키보 카드 ${d.owned}종`;
  $('dex-grid').replaceChildren(...d.entries.map((e) => {
    const lv = e.best?.record.kibo.level;
    const cell = el('button', { className: `dex-cell ${e.seen ? 'seen' : 'unseen'}${e.owned.length ? ' owned' : ''}`, type: 'button' },
      el('div', { className: 'dex-img' }, el('img', { src: e.card.image, alt: '', loading: 'lazy' })),
      el('span', { className: 'no', textContent: `No.${String(e.number).padStart(2, '0')}${e.owned.length > 1 ? ` · ${e.owned.length}장` : ''}` }),
      el('b', { textContent: e.card.name }),
    );
    if (lv) cell.append(el('span', { className: 'lv', textContent: `Lv.${lv}` }));
    if (e.best) cell.append(el('span', { className: 'stars', textContent: '★'.repeat(kiboStars(e.best.record.kibo)) }));
    // 도감 칸은 늘 종류 카드(원본)를 연다. 내 키보 카드는 「내 카드」에서 연다.
    cell.addEventListener('click', () => openDetail(e.card));
    return cell;
  }));
}

async function refresh() {
  library = await loadLibrary(await loadPack(user));
  renderGrid();
  renderSync();
  rebuildKibo();          // 계정 전용 카드가 이제 막 보이게 됐을 수 있다
}

// ───────── 계정과 카드 맞추기 ─────────
// 로그인했을 때만 움직인다. 서버가 없는 곳에서는 user가 늘 null이라 아무 요청도 나가지 않는다.
let user = null;
let remoteOnly = [];
let waiting = 0;
let syncing = false;
let syncAgain = false;
const cardStore = { listCards, getCard, putCard, deleteCard, updateCard, loadDeletes, saveDeletes, newId };

async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* 본문 없음 */ }
  return { status: res.status, body: data };
}

// 다른 계정이 주인인 카드는 그 계정으로 로그인하지 않은 동안 고치거나 지우지 않는다.
const lockedCard = (record) => !!(user && record?.owner && record.owner !== user.id);
function ownerLabel(record) {
  if (!user) return '내가 추가한 카드';
  if (!record.owner) return '이 기기에만 있음';
  return record.owner === user.id ? '내 계정 카드' : '다른 계정 카드';
}
const looseCards = () => library.filter((c) => c.record && !c.record.owner);
const askKey = () => `ar-cards-ask-later:${user.id}`;
function askedLater() {
  try { return sessionStorage.getItem(askKey()) === '1'; } catch { return false; }
}

function renderSync() {
  const loose = user ? looseCards().length : 0;
  $('sync-ask').hidden = true;   // 로그인하면 자동으로 넣으므로 묻지 않는다(sync). 띠와 버튼은 남겨 둔다
  $('sync-ask-text').textContent = `이 기기의 카드 ${loose}장을 이 계정에 넣을까요?`;
  $('sync-wait').hidden = !user || !waiting || syncing;
  $('sync-wait-text').textContent = `서버에 보내지 못한 변경이 ${waiting}건 있어요.`;
  $('remote').hidden = !user || !remoteOnly.length;
  $('remote-count').textContent = `${remoteOnly.length}장`;
  $('remote-list').replaceChildren(...remoteOnly.map((c) => el('li', { textContent: c.name })));
  $('foot').textContent = user
    ? '카드의 이름과 설정은 계정에 저장되고, 파일은 이 기기의 브라우저에만 있어요.'
    : '직접 추가한 카드는 이 기기의 브라우저에만 저장돼요.';
}

async function sync() {
  if (!user) return;
  if (syncing) { syncAgain = true; return; }
  syncing = true;
  try {
    do {
      syncAgain = false;
      const who = user;
      // 로그인한 계정으로 이 기기의 주인 없는 카드를 바로 넣는다(묻지 않음). 다른 계정 카드는 건드리지 않는다.
      const adopted = await adoptCards({ user: who, store: cardStore });
      if (adopted) toast(`이 기기의 카드 ${adopted}장을 계정에 넣었어요`, 3500);
      const r = await syncCards({ user: who, store: cardStore, api });
      if (user !== who) break;                       // 그사이 로그아웃했거나 계정이 바뀌었다
      if (!r.auth) { syncing = false; await recheckAccount(); return; }
      if (r.remoteOnly) remoteOnly = r.remoteOnly;
      rebuildKibo();
      waiting = r.waiting;
      if (r.changed) await refresh();
      if (r.orphaned.length) toast(`'${r.orphaned.at(0)}' 카드는 다른 기기에서 지워져 계정에서 빠졌어요. 이 기기에는 남아 있어요.`, 5000);
      else if (r.overwritten.length) toast(`'${r.overwritten.at(0)}' 카드는 다른 기기에서 먼저 고쳐서 그쪽 내용으로 맞췄어요.`, 5000);
    } while (syncAgain && user);
  } catch (e) {
    console.warn('카드를 서버와 맞추지 못했습니다:', e);
  } finally {
    syncing = false;
    renderSync();
  }
}

// 다른 기기에서 만든 내 키보 카드: 계정에는 능력치 한 줄만 있으므로, 계정 전용 카드의 그림·모델로
// 이 기기에서 그림과 인식 데이터를 다시 만든다(한 장에 약 10초). 만든 카드는 서버 카드와 같은 id라 다시 올라가지 않는다.
let rebuilding = false;
const rebuildFailed = new Set();
// 바탕 카드 그림(계정 전용 카드 묶음)이 바뀐 판. 바뀌면 이 기기에 이미 만든 내 키보 카드도 새 바탕으로 다시 그린다.
//   1: 깎인 모서리   2: 둥근 모서리(2026-12-08)
const KIBO_FRAME = 5;   // 1: 깎인 모서리  2: 둥근 모서리  3: (배포 안 됨) 4: 54×86 비율·능력치 칸을 캐릭터 아래로  5: 카드 생성기 게임 카드 앞면 + 능력치 뒷면
async function refreshKiboFrames(species, findSpecies) {
  const old = (await listCards()).filter((r) => r.kibo && (r.frame ?? 1) < KIBO_FRAME && !rebuildFailed.has(r.id))
    .map((r) => ({ r, base: findSpecies(r.kibo.name, species) })).filter((j) => j.base);
  if (!old.length) return 0;
  const files = new Map();
  const bar = $('kibo-restore');
  let made = 0;
  for (const [i, { r, base }] of old.entries()) {
    if (busy || !$('ar').hidden) break;
    const head = `새 카드 틀로 내 키보 카드를 다시 그리는 중… ${i + 1}/${old.length} ${r.name}`;
    bar.hidden = false;
    $('kibo-restore-text').textContent = head;
    try {
      await makeKiboCard({ kibo: r.kibo, base }, files,
        (p) => { $('kibo-restore-text').textContent = `${head} ${Math.round(p)}%`; }, null, r);
      made += 1;
    } catch (e) {
      console.warn('키보 카드를 새 틀로 다시 그리지 못했습니다:', r.name, e);
      rebuildFailed.add(r.id);
    }
  }
  bar.hidden = true;
  return made;
}

async function rebuildKibo() {
  if (rebuilding || busy || !user || !$('ar').hidden) return;
  const species = library.filter((c) => c.pack);
  if (!species.length) return;
  const { findSpecies } = await import('./kibo.js');
  rebuilding = true;
  let redrawn = 0;
  try { redrawn = await refreshKiboFrames(species, findSpecies); } finally { rebuilding = false; }
  if (redrawn) {
    toast(`내 키보 카드 ${redrawn}장을 새 카드 틀로 다시 그렸어요. 인쇄한 카드는 새로 뽑아 주세요`, 4500);
    await refresh();
    return;                 // refresh()가 다시 불러 계정 카드 만들기를 이어 간다
  }
  const jobs = remoteOnly.filter((c) => c.kibo && !rebuildFailed.has(c.id))
    .map((c) => ({ c, base: findSpecies(c.kibo.name, species) })).filter((j) => j.base);
  if (!jobs.length) return;
  rebuilding = true;
  const who = user;
  const files = new Map();
  const bar = $('kibo-restore');
  let made = 0;
  try {
    for (const [i, { c, base }] of jobs.entries()) {
      if (user !== who || busy || !$('ar').hidden) break;       // 로그아웃·직접 만들기·AR이 시작되면 멈춘다
      if (await getCard(c.id)) continue;
      const head = `계정의 키보 카드를 이 기기에 만드는 중… ${i + 1}/${jobs.length} ${c.name}`;
      bar.hidden = false;
      $('kibo-restore-text').textContent = head;
      try {
        await makeKiboCard({ kibo: c.kibo, base }, files,
          (p) => { $('kibo-restore-text').textContent = `${head} ${Math.round(p)}%`; },
          { ...c, owner: who.id });
        made += 1;
      } catch (e) {
        console.warn('키보 카드를 다시 만들지 못했습니다:', c.name, e);
        rebuildFailed.add(c.id);
      }
    }
  } finally {
    rebuilding = false;
    bar.hidden = true;
  }
  if (made) {
    toast(`계정의 키보 카드 ${made}장을 이 기기에 만들었어요`, 3500);
    await refresh();
    sync();
  }
}

function setUser(next) {
  user = next ?? null;
  remoteOnly = [];
  waiting = 0;
  renderGrid();
  renderSync();
  sync();
  // 계정 전용 카드는 로그인한 계정에 따라 생기거나 사라진다
  if (user?.pack || library.some((c) => c.pack)) refresh();
}
accountReady.then(setUser);
onAccountChange(setUser);

$('sync-ask-yes').addEventListener('click', async () => {
  $('sync-ask').hidden = true;
  await adoptCards({ user, store: cardStore });
  await refresh();
  sync();
});
$('sync-ask-no').addEventListener('click', () => {
  try { sessionStorage.setItem(askKey(), '1'); } catch { /* 저장이 안 되면 다음에 다시 묻는다 */ }
  renderSync();
});
$('sync-retry').addEventListener('click', sync);
// 다시 연결됐거나 화면으로 돌아왔을 때 맞춘다. AR 중에는 목록을 다시 그리면 쓰던 파일 주소가 끊기므로 하지 않는다.
const syncIfIdle = () => { if ($('ar').hidden && document.visibilityState === 'visible') sync(); };
window.addEventListener('online', syncIfIdle);
document.addEventListener('visibilitychange', syncIfIdle);

// ───────── 카드 크게 보기 (홀로) ─────────
$('detail-zoom').addEventListener('click', () => {
  const card = detailCard;
  if (!card) return;
  const k = card.record?.kibo;
  const sub = k ? [starText(kiboStars(k)), k.level && `Lv.${k.level}`, powerText(k)].filter(Boolean).join(' · ')
    : card.pack ? '계정 전용 카드' : card.builtin ? '기본 카드' : '';
  const close = openHolo($('holo'), { image: detailImage(), name: card.name, sub, rare: !!k && (card.record.frame ?? 1) >= KIBO_FRAME, framed: !detailBack && !!(k || card.pack) });
  pushLayer(close);
});
// 카드를 끄는 손가락이 닫기로 읽히지 않게, 카드 바깥을 눌렀을 때만 닫는다
$('holo').addEventListener('click', (e) => { if (!e.target.closest('.holo-card')) back(); });

// ───────── 카드 상세 ─────────
let detailCard = null;
let detailBack = false;          // 내 키보 카드: 뒷면(능력치 칸)을 보는 중
const detailImage = () => (detailBack && detailCard.back ? detailCard.back : detailCard.image);
function showSide(backSide) {
  detailBack = backSide && !!detailCard.back;
  $('detail-img').src = detailImage();
  $('detail-open').href = detailImage();
  $('detail-flip').hidden = !detailCard.back;
  $('detail-flip').textContent = detailBack ? '앞면 보기' : '뒷면 보기';
}
function openDetail(card) {
  detailCard = card;
  $('detail-img').src = card.image;
  $('detail-name').textContent = card.name;
  showSide(false);
  $('detail-preview').href = `./preview.html?card=${encodeURIComponent(card.id)}`;
  const locked = lockedCard(card.record);
  $('detail-own').hidden = card.builtin || card.pack || locked;
  const where = locked ? '다른 계정의 카드라서 그 계정으로 로그인해야 고치거나 지울 수 있어요.'
    : user && card.record?.owner ? '이름과 설정은 계정에 저장되고, 파일은 이 기기에만 있어요.'
      : '이 카드는 이 기기에만 저장되어 있어요.';
  $('detail-note').textContent = card.builtin || card.pack
    ? '카드 이미지를 다른 화면에 띄우거나 인쇄한 뒤, 스캔 시작을 눌러 비춰 보세요.'
    : `인식할 이미지를 인쇄하거나 다른 화면에 띄운 뒤 비춰 보세요. ${where}`;

  const paint = () => {
    const current = activeVariant(card, settings);
    $('detail-type').textContent = `띄우는 콘텐츠 · ${current.label}`;
    const chips = $('detail-variants');
    chips.hidden = card.variants.length < 2;
    chips.replaceChildren(...card.variants.map((v) => {
      const b = el('button', { textContent: v.label, className: v.id === current.id ? 'on' : '' });
      b.addEventListener('click', () => {
        settings.variant[card.id] = v.id;
        saveSettings(settings);
        paint();
        renderGrid();
      });
      return b;
    }));
  };
  paint();
  openSheet('sheet-card');
}

// 폰에서는 같은 화면에 카드를 띄워 봐야 비출 수 없으므로 "보내기"(다른 기기·프린터로 공유),
// PC에서는 새 탭에 크게 띄우기
const canSendCard = isTouch && !!navigator.share;
$('detail-open').textContent = canSendCard ? '카드 이미지 보내기' : '카드 이미지 열기';
$('detail-open').addEventListener('click', async (e) => {
  if (!canSendCard) return;
  e.preventDefault();
  const card = detailCard;
  try {
    if (card.record) {
      const blob = detailBack && card.record.back ? card.record.back : card.record.thumb;
      const file = new File([blob], `${card.name}${detailBack ? ' 뒷면' : ''}.${blob.type === 'image/png' ? 'png' : 'jpg'}`, { type: blob.type || 'image/jpeg' });
      if (!navigator.canShare?.({ files: [file] })) throw new Error('파일 공유 불가');
      await navigator.share({ files: [file], title: card.name });
    } else {
      await navigator.share({ title: card.name, url: new URL(card.image, location.href).href });
    }
  } catch (err) {
    if (err.name !== 'AbortError') window.open(detailImage(), '_blank', 'noopener');
  }
});

$('detail-flip').addEventListener('click', () => showSide(!detailBack));
$('detail-edit').addEventListener('click', () => { $('sheet-card').hidden = true; openEditor(detailCard.record, true); });
$('detail-delete').addEventListener('click', async () => {
  if (!confirm(`'${detailCard.name}' 카드를 삭제할까요? 되돌릴 수 없어요.`)) return;
  // 계정에 있던 카드는 서버가 받았다고 답할 때까지 「보낼 삭제」에 남긴다.
  const cur = await getCard(detailCard.id);
  if (cur?.owner) saveDeletes([...loadDeletes().filter((d) => d.id !== cur.id), { id: cur.id, owner: cur.owner, rev: cur.rev ?? 0 }]);
  await deleteCard(detailCard.id);
  back();
  await refresh();
  toast('카드를 삭제했어요');
  sync();
});

// ───────── 카드 추가·수정 ─────────
const ed = { record: null, targetFile: null, contentFile: null, type: null, urls: [] };

function contentTypeOf(file) {
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('video/')) return 'video';
  if (/\.glb$/i.test(file.name) || file.type === 'model/gltf-binary') return 'model';
  return null;
}

function edUrl(blob) {
  const u = URL.createObjectURL(blob);
  ed.urls.push(u);
  return u;
}

function showPicked(prevId, blob, type, name) {
  const prev = $(prevId);
  let node;
  if (type === 'image') node = el('img', { src: edUrl(blob), alt: '' });
  else if (type === 'video') node = el('video', { src: edUrl(blob), muted: true, playsInline: true, preload: 'metadata' });
  else node = el('div', { className: 'file', textContent: name ?? '3D 모델' });
  prev.replaceChildren(node);
  prev.parentElement.classList.add('filled');
}

function paintOptions() {
  $('ed-options').hidden = !ed.type;
  document.querySelectorAll('#ed-options [data-for]').forEach((row) => {
    row.hidden = !row.dataset.for.split(' ').includes(ed.type);
  });
  $('ed-size-out').textContent = `카드 폭의 ${Math.round($('ed-size').value * 100)}%`;
}
$('ed-size').addEventListener('input', paintOptions);

const pickerDefaults = { 'ed-target-prev': $('ed-target-prev').innerHTML, 'ed-content-prev': $('ed-content-prev').innerHTML };

function openEditor(record, replace = false) {
  ed.urls.forEach((u) => URL.revokeObjectURL(u));
  Object.assign(ed, { record, targetFile: null, contentFile: null, type: record?.content.type ?? null, urls: [] });
  $('ed-title').textContent = record ? '카드 수정' : '카드 추가';
  $('ed-bundle').hidden = !!record;
  $('ed-kibo').hidden = !!record || !library.some((c) => c.pack);
  $('ed-name').value = record?.name ?? '';
  $('ed-target').value = '';
  $('ed-content').value = '';
  for (const [id, html] of Object.entries(pickerDefaults)) {
    $(id).innerHTML = html;
    $(id).parentElement.classList.remove('filled');
  }
  $('ed-size').value = record?.content.size ?? 1;
  $('ed-rotate').checked = record?.content.autoRotate ?? true;
  $('ed-sound').checked = record?.content.sound ?? true;
  $('ed-lift').checked = record?.content.lift ?? false;
  if (record) {
    showPicked('ed-target-prev', record.thumb, 'image');
    showPicked('ed-content-prev', record.content.blob, record.content.type, record.content.fileName);
  }
  $('ed-progress').hidden = true;
  $('ed-save').disabled = false;
  paintOptions();
  openSheet('sheet-editor', replace);
}

$('ed-target').addEventListener('change', (e) => {
  const file = e.target.files.item(0);
  if (!file) return;
  if (!file.type.startsWith('image/')) { toast('이미지 파일을 골라 주세요'); return; }
  ed.targetFile = file;
  showPicked('ed-target-prev', file, 'image');
});

$('ed-content').addEventListener('change', (e) => {
  const file = e.target.files.item(0);
  if (!file) return;
  const type = contentTypeOf(file);
  if (!type) { toast('3D 모델(.glb), 이미지, 영상 파일만 쓸 수 있어요'); return; }
  ed.contentFile = file;
  ed.type = type;
  showPicked('ed-content-prev', file, type, file.name);
  paintOptions();
});

function setProgress(percent, text) {
  const bar = $('ed-progress');
  bar.hidden = false;
  bar.firstElementChild.style.width = `${percent}%`;
  bar.lastElementChild.textContent = text;
}

$('ed-save').addEventListener('click', async () => {
  const rec = ed.record;
  if (!rec && !ed.targetFile) { toast('① 인식할 이미지를 골라 주세요'); return; }
  if (!rec && !ed.contentFile) { toast('② 띄울 콘텐츠를 골라 주세요'); return; }

  busy = true;
  $('ed-save').disabled = true;
  try {
    let target = rec ? { mind: rec.mind, thumb: rec.thumb, points: rec.points, features: rec.features } : null;
    let rating = null;
    if (ed.targetFile) {
      setProgress(0, '이미지 분석 준비 중…');
      const { compileTarget, rateTarget } = await compileModule();
      target = await compileTarget(ed.targetFile, (p) => setProgress(p, `이미지 분석 중… ${Math.round(p)}%`));
      rating = rateTarget(target.points, target.features);
    }
    const blob = ed.contentFile ?? rec.content.blob;
    // 편집 화면을 연 사이 맞추기가 rev를 바꿨을 수 있으므로 계정 표시는 지금 저장된 값에서 읽는다.
    const cur = rec ? await getCard(rec.id) : null;
    if (rec && !cur) throw new Error('카드가 그사이 바뀌었어요. 목록에서 다시 열어 주세요.');
    const owner = rec ? cur.owner : user?.id;
    await putCard({
      id: rec?.id ?? newId(),
      created: rec?.created ?? Date.now(),
      name: $('ed-name').value.trim() || `내 카드 ${library.filter((c) => c.record).length + (rec ? 0 : 1)}`,
      ...target,
      content: {
        type: ed.type,
        blob,
        fileName: ed.contentFile?.name ?? rec.content.fileName,
        size: Number($('ed-size').value),
        autoRotate: $('ed-rotate').checked,
        sound: $('ed-sound').checked,
        lift: $('ed-lift').checked,
      },
      ...(cur?.kibo ? { kibo: cur.kibo } : {}),
      ...(owner ? { owner, rev: cur?.rev ?? 0, dirty: true } : {}),
    });
    busy = false;
    back();
    await refresh();
    sync();
    toast(rating ? `저장했어요 · ${rating.text}` : '저장했어요', rating?.level === 'good' ? 2800 : 4500);
  } catch (e) {
    console.error(e);
    $('ed-progress').hidden = true;
    toast(e?.name === 'QuotaExceededError' ? '저장 공간이 부족해요. 더 작은 파일로 시도해 주세요.' : `저장하지 못했어요. ${e?.message ?? ''}`, 4500);
  } finally {
    busy = false;
    $('ed-save').disabled = false;
  }
});

// ───────── 내 키보 넣기 ─────────
// 「키보 읽기」 인식기의 표 → 줄마다 계정 전용 카드의 같은 종류 그림에 능력치를 얹은 카드 한 장. 규칙은 js/kibo.js.
// 표는 붙여 넣거나, 인식기가 남긴 kibo-data.tsv 파일을 골라 넣는다(폰으로 옮길 때는 파일이 편하다).
$('kibo-pick').addEventListener('click', () => $('kibo-file').click());
$('kibo-file').addEventListener('change', async (e) => {
  const file = e.target.files.item(0);
  e.target.value = '';
  if (!file) return;
  try {
    $('kibo-text').value = await file.text();
    const { parseKiboTable } = await import('./kibo.js');
    const n = parseKiboTable($('kibo-text').value).length;
    toast(n ? `표 ${n}줄을 읽었어요. 「능력치 카드 만들기」를 누르세요` : '표를 읽지 못했어요. 「키보 읽기」가 남긴 kibo-data.tsv를 골라 주세요', 4000);
  } catch (err) {
    console.error(err);
    toast('파일을 읽지 못했어요', 4000);
  }
});

// 한 줄 → 카드 한 장. 같은 종류의 그림·모델은 한 번만 내려받는다.
// keep: 계정에서 받아 다시 만들 때 서버 카드의 id·만든 때·revision을 그대로 쓴다
async function makeKiboCard({ kibo, base }, files, onProgress, keep = null, redraw = null) {
  const { drawKiboBack } = await import('./kibo.js');
  const model = base.variants[0].contents[0];
  if (!files.has(base.id)) {
    files.set(base.id, (async () => {
      const [imgRes, modelRes] = await Promise.all([fetch(base.image), fetch(model.src)]);
      if (!imgRes.ok || !modelRes.ok) throw new Error(`${base.name} 카드 파일을 내려받지 못했어요.`);
      const front = await imgRes.blob();
      return { front, image: await createImageBitmap(front), model: await modelRes.blob() };
    })());
    files.get(base.id).catch(() => files.delete(base.id));
  }
  const src = await files.get(base.id);
  // 앞면 = 같은 종류 카드 그림 그대로(AR 인식용), 뒷면 = 능력치 칸
  const image = src.front;
  const canvas = drawKiboBack(kibo, src.image.width, src.image.height, base.name);
  const back = await new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('뒷면 그림을 만들지 못했어요.'))), 'image/png'));
  const { compileTarget, importTarget, rateTarget } = await compileModule();
  // 앞면이 종류 카드와 같으므로 그 인식 데이터를 그대로 쓴다(못 쓰면 새로 만든다)
  let target = null;
  if (base.pack) {
    try { target = await importTarget(image, new Uint8Array(await packMind(base))); } catch { target = null; }
  }
  target ??= await compileTarget(image, onProgress);
  onProgress(100);
  const fileName = decodeURIComponent(model.src.split('/').pop());
  // 새 틀로 다시 그리기: 이름·주인·판 번호·띄울 콘텐츠 설정은 그대로, 그림과 인식 데이터만 바꾼다(계정에 보낼 것 없음)
  if (redraw) {
    // 다시 그리는 사이 지워졌으면 되살리지 않고, 고친 이름·설정은 지금 값으로 둔다
    await updateCard(redraw.id, (now) => now && { ...now, ...target, thumb: image, back, kibo: { ...now.kibo, aspect: canvas.height / canvas.width }, frame: KIBO_FRAME });
    return rateTarget(target.points, target.features);
  }
  await putCard({
    frame: KIBO_FRAME,
    id: keep?.id ?? newId(),
    created: keep?.createdAt ?? Date.now(),
    name: keep?.name ?? kibo.name,
    ...target,
    thumb: image,                         // 띄우거나 인쇄할 그림이라 줄이지 않고 둔다
    back,                                 // 뒷면(능력치 칸). 인쇄해 앞면 뒤에 붙인다
    content: {
      type: 'model',
      blob: new File([src.model], fileName, { type: 'model/gltf-binary' }),
      fileName, size: 1, autoRotate: true, sound: true, lift: false,
    },
    kibo: { ...kibo, aspect: canvas.height / canvas.width },
    ...(keep ? { owner: keep.owner, rev: keep.revision, dirty: false }
      : user?.id ? { owner: user.id, rev: 0, dirty: true } : {}),
  });
  return rateTarget(target.points, target.features);
}

$('kibo-make').addEventListener('click', async () => {
  if (busy) return;
  if (rebuilding) { toast('계정의 키보 카드를 만드는 중이에요. 끝난 뒤에 다시 눌러 주세요', 3500); return; }
  const { parseKiboTable, planKiboCards } = await import('./kibo.js');
  const rows = parseKiboTable($('kibo-text').value);
  if (!rows.length) { toast('표를 읽지 못했어요. 「키보 읽기」에서 [표 복사]한 내용을 그대로 붙여 넣어 주세요', 4500); return; }
  const made = library.map((c) => c.record?.kibo).filter(Boolean);
  const { jobs, skipped } = planKiboCards(rows, library.filter((c) => c.pack), made);
  const why = skipped.map((s) => `${s.name}(${s.reason})`).join(', ');
  if (!jobs.length) { toast(`만들 카드가 없어요 · ${why}`, 5000); return; }
  busy = true;
  $('ed-save').disabled = true;
  $('kibo-make').disabled = true;
  $('kibo-pick').disabled = true;
  const files = new Map();
  const done = [];
  const failed = [];
  const weak = [];
  let last = null;
  try {
    for (const [i, job] of jobs.entries()) {
      const head = jobs.length > 1 ? `${i + 1}/${jobs.length} ${job.kibo.name} · ` : '';
      const span = 100 / jobs.length;
      setProgress(i * span, `${head}카드 그림을 만드는 중…`);
      try {
        const rating = await makeKiboCard(job, files,
          (p) => setProgress(i * span + (p * span) / 100, `${head}이미지 분석 중… ${Math.round(p)}%`));
        done.push(job.kibo.name);
        last = rating;
        if (rating.level !== 'good') weak.push(`${job.kibo.name}(${rating.level === 'low' ? '약함' : '보통'})`);
      } catch (e) {
        console.error(e);
        if (e?.name === 'QuotaExceededError') { failed.push(`${job.kibo.name}(저장 공간 부족)`); break; }
        failed.push(`${job.kibo.name}(${e?.message ?? '오류'})`);
      }
    }
  } finally {
    busy = false;
    $('ed-save').disabled = false;
    $('kibo-make').disabled = false;
    $('kibo-pick').disabled = false;
    $('ed-progress').hidden = true;
  }
  if (done.length) {
    $('kibo-text').value = '';
    back();
    await refresh();
    sync();
  }
  const parts = [done.length === 1 ? `「${done[0]}」 카드를 만들었어요 · ${last.text}` : `카드 ${done.length}장을 만들었어요`];
  if (weak.length && done.length > 1) parts.push(`인식이 약할 수 있음: ${weak.join(', ')}`);
  if (skipped.length) parts.push(`건너뜀: ${why}`);
  if (failed.length) parts.push(`실패: ${failed.join(', ')}`);
  toast(done.length ? parts.join(' · ') : `만들지 못했어요 · ${failed.join(', ')}`, parts.length > 1 || !done.length ? 6500 : 3500);
});

// ───────── 카드 묶음 가져오기 ─────────
// AR 카드 공방의 zip(cards.json + PNG + .mind + 모델)을 카드 여러 장으로 저장한다. 읽는 규칙은 js/bundle.js.
$('bundle-pick').addEventListener('click', () => $('bundle-files').click());
$('bundle-files').addEventListener('change', async (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  if (!files.length || busy) return;
  busy = true;
  $('ed-save').disabled = true;
  $('bundle-pick').disabled = true;
  let saved = 0;
  const notes = [];
  try {
    setProgress(0, '묶음을 읽는 중…');
    const { readBundle } = await import('./bundle.js');
    const { cards, skipped } = await readBundle(files);
    notes.push(...skipped);
    const have = new Set((await listCards()).map((c) => `${c.name}\n${c.content.fileName}`));
    const { compileTarget, importTarget } = await compileModule();
    const start = Date.now();
    for (const [i, c] of cards.entries()) {
      const step = (p) => setProgress(((i + p / 100) / cards.length) * 100, `${i + 1}/${cards.length} ${c.name}`);
      step(0);
      if (have.has(`${c.name}\n${c.contentName}`)) { notes.push(`${c.name}: 이미 있는 카드라 건너뜀`); continue; }
      const content = new File([c.content], c.contentName, /\.glb$/i.test(c.contentName) ? { type: 'model/gltf-binary' } : {});
      const type = contentTypeOf(content);
      if (!type) { notes.push(`${c.name}: ${c.contentName}은 쓸 수 없는 파일`); continue; }
      try {
        const image = new Blob([c.target], { type: 'image/png' });
        const target = (c.mind && await importTarget(image, c.mind)) || await compileTarget(image, step);
        await putCard({
          id: newId(),
          created: start + i,                 // 묶음의 순서대로 목록에 놓인다
          name: c.name,
          ...target,
          content: { type, blob: content, fileName: c.contentName, size: 1, autoRotate: true, sound: true, lift: false },
          ...(user?.id ? { owner: user.id, rev: 0, dirty: true } : {}),
        });
        saved += 1;
      } catch (err) {
        console.error(err);
        if (err?.name === 'QuotaExceededError') { notes.push(`${c.name}부터: 저장 공간이 부족해 멈춤`); break; }
        notes.push(`${c.name}: ${err?.message ?? '저장하지 못함'}`);
      }
    }
  } catch (err) {
    console.error(err);
    notes.push(err?.message ?? '묶음을 읽지 못했어요.');
  } finally {
    busy = false;
    $('ed-save').disabled = false;
    $('bundle-pick').disabled = false;
    $('ed-progress').hidden = true;
  }
  if (saved) {
    back();
    await refresh();
    sync();
  }
  const more = notes.length > 2 ? ` 외 ${notes.length - 2}건` : '';
  toast(`${saved ? `카드 ${saved}장을 가져왔어요.` : '가져온 카드가 없어요.'}${notes.length ? ` ${notes.slice(0, 2).join(' / ')}${more}` : ''}`, notes.length ? 7000 : 2800);
});

// ───────── 설정 ─────────
$('open-settings').addEventListener('click', () => {
  segment($('set-tracking'), TRACKING_PRESETS, settings.tracking, (id, o) => {
    settings.tracking = id;
    $('set-tracking-hint').textContent = o.hint;
    saveSettings(settings);
  });
  $('set-tracking-hint').textContent = TRACKING_PRESETS[settings.tracking]?.hint ?? '';
  segment($('set-stamp'), STAMP_OPTIONS, settings.stamp ?? 'on', (id) => { settings.stamp = id; saveSettings(settings); });
  segment($('set-camera'), CAMERA_OPTIONS, settings.camera, (id, o) => {
    settings.camera = id;
    $('set-camera-hint').textContent = o.hint;
    saveSettings(settings);
  });
  $('set-camera-hint').textContent = CAMERA_OPTIONS[settings.camera]?.hint ?? '';
  openSheet('sheet-settings');
});

// ───────── AR 화면 ─────────
const arView = $('ar');
const shutter = $('shutter');
let session = null;
let mode = 'photo';
let recording = null;          // { rec, timer, started }
let wakeLock = null;

// 처음 만난 키보는 「새로 발견!」을 띄운다. 도감에 없는 카드(샘플·사진 카드)는 조용히 지나간다.
let discoverTimer = 0;
function discover(card) {
  const before = dexEntries(packSpecies(), library, loadSeen()).seen;
  const hit = markSeen(card, packSpecies());
  if (!hit) return;
  renderDex();
  if (!hit.first) return;
  const d = dexEntries(packSpecies(), library, loadSeen());
  const box = $('ar-discover');
  // 내 키보 카드가 있어 도감에 이미 올라 있던 종류는 「첫 스캔」, 처음 보는 종류는 「새로 발견」
  box.querySelector('.discover-tag').textContent = d.seen > before ? '새로 발견!' : '첫 스캔!';
  $('discover-name').textContent = hit.species.name;
  $('discover-sub').textContent = `키보 도감 ${d.seen}/${d.total}`;
  const no = d.entries.find((e) => e.card === hit.species)?.number;   // 도감 칸과 같은 번호
  box.querySelector('.discover-tag').dataset.no = no != null ? `No.${String(no).padStart(2, '0')}` : '';
  box.classList.remove('out');
  box.hidden = false;
  navigator.vibrate?.(40);
  clearTimeout(discoverTimer);
  discoverTimer = setTimeout(() => {
    box.classList.add('out');
    discoverTimer = setTimeout(() => { box.hidden = true; }, 350);
  }, 2600);
}

// 사진·영상에 넣는 카드 정보 띠 (설정에서 끌 수 있음)
let targetCard = null;
const powerText = (k) => k?.power && `전투력 ${Number(String(k.power).replace(/\D/g, '')).toLocaleString('en-US')}`;
function stampFor(card) {
  if (!card || settings.stamp === 'off') return null;
  const sp = speciesOf(card, packSpecies());
  const no = sp?.number != null ? `No.${String(sp.number).padStart(2, '0')} ` : '';
  const k = card.record?.kibo;
  if (k) {
    return { tag: `${no}${sp?.name ?? '키보'} · ${starText(kiboStars(k))}`, title: k.name,
      sub: [k.level && `Lv.${k.level}`, powerText(k)].filter(Boolean).join(' · ') };
  }
  if (sp) return { tag: `${no}키보 도감`, title: card.name, sub: APP.name };
  return { tag: APP.name, title: card.name };
}
const currentStamp = () => stampFor(targetCard);

function setTarget(card) {
  targetCard = card;
  if (card) discover(card);
  $('scan').classList.toggle('off', !!card);
  $('ar-pill').hidden = !card || !!recording;
  if (card) $('ar-pill').textContent = card.name;
}

async function startAR() {
  if (session || !arView.hidden) return;
  if (!library.length) { toast('먼저 카드를 추가해 주세요'); return; }

  document.body.classList.add('in-ar');
  arView.hidden = false;
  $('last-shot').hidden = true;
  setMode('photo');
  pushLayer(exitAR);
  enterImmersive();
  await launchSession();
  if (session) navigator.wakeLock?.request('screen').then((l) => { wakeLock = l; }).catch(() => {});
}

// 스캔할 카드. 내 키보 카드(5판부터)는 앞면이 같은 종류 카드와 같으므로, 그런 종류 카드는 빼서
// 비추면 능력치가 붙은 내 카드로 잡히게 한다. 같은 종류 내 키보 카드끼리는 AR에서 가리지 못한다(뒷면으로 가린다).
function scanCards() {
  const packs = library.filter((c) => c.pack);
  const covered = new Set(library
    .filter((c) => c.record?.kibo && (c.record.frame ?? 1) >= KIBO_FRAME)
    .map((c) => findSpecies(c.record.kibo.name, packs)?.id).filter(Boolean));
  return library.filter((c) => !covered.has(c.id));
}

// 세션 띄우기 (처음 시작 + 카메라 방향이 바뀌어 다시 띄울 때 공용)
let launching = false;
async function launchSession() {
  launching = true;
  $('ar-loading').hidden = false;
  setTarget(null);
  try {
    const { startSession } = await arModule;
    const started = await startSession({
      container: $('container'),
      entries: scanCards().map((card) => ({ card, contents: activeVariant(card, settings).contents })),
      tracking: trackingFor(settings.tracking),
      camera: cameraFor(settings.camera),
      onTarget: setTarget,
      onStage: (text) => { $('ar-loading-text').textContent = text; },
      onCameraChange: relaunchSession,
    });
    if (arView.hidden) { started.stop(); return; }   // 준비되는 동안 사용자가 닫은 경우
    session = started;
    $('ar-loading').hidden = true;
  } catch (e) {
    console.error(e);
    leaveAR();
    toast(e?.message || 'AR을 시작하지 못했습니다.', 4500);
  } finally {
    launching = false;
  }
}

// 화면이 가로↔세로로 돌아가면 카메라 영상의 가로세로가 바뀐다. MindAR는 시작할 때의 크기로
// 고정되어 있어 그대로 두면 인식이 틀어지므로, 새 크기로 세션을 다시 띄운다.
async function relaunchSession() {
  if (launching || !session) return;
  if (recording) await stopRecording(false);       // 그때까지 찍힌 분량은 살림
  session.stop();
  session = null;
  await launchSession();
}

// AR 겹과 그 위에 열린 겹(촬영 결과)을 한꺼번에 닫음
function leaveAR() {
  const i = layers.indexOf(exitAR);
  if (i >= 0) history.go(i - layers.length);
}

function exitAR() {
  if (arView.hidden) return;
  if (recording) stopRecording(true);
  session?.stop();
  session = null;
  wakeLock?.release().catch(() => {});
  wakeLock = null;
  leaveImmersive();
  $('ar-discover').hidden = true;
  arView.hidden = true;
  document.body.classList.remove('in-ar');
}

// 폰·태블릿: AR 동안 전체 화면 + 화면 회전 고정.
// 카드를 내려다보며 폰을 눕히면 화면이 가로·세로로 계속 뒤집혀서 카메라 영상이 커졌다 작아졌다 하기 때문.
// (회전 고정은 전체 화면에서만 허용됨. 지원하지 않는 브라우저에서는 그냥 넘어감)
let immersive = false;
async function enterImmersive() {
  if (!isTouch || matchMedia('(display-mode: standalone)').matches) return;
  try {
    await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
    immersive = !!document.fullscreenElement;
    await screen.orientation?.lock?.(screen.orientation.type.startsWith('landscape') ? 'landscape' : 'portrait');
  } catch { /* 전체 화면·회전 고정을 못 해도 AR은 그대로 동작 */ }
}
function leaveImmersive() {
  try { screen.orientation?.unlock?.(); } catch { /* 지원 안 함 */ }
  if (immersive && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  immersive = false;
}

$('start').addEventListener('click', startAR);
$('start-wide').addEventListener('click', startAR);
$('ar-close').addEventListener('click', leaveAR);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  if (recording) stopRecording(false);            // 앱 전환 시 그때까지 찍힌 분량은 살림
  session?.pause();
});

// 사진 / 동영상 전환
function setMode(next) {
  mode = next;
  document.querySelectorAll('#modes button').forEach((b) => b.classList.toggle('on', b.dataset.mode === next));
  shutter.classList.toggle('video', next === 'video');
  shutter.setAttribute('aria-label', next === 'video' ? '녹화' : '사진 찍기');
}
document.querySelectorAll('#modes button').forEach((b) => b.addEventListener('click', () => {
  if (b.dataset.mode === 'video' && !canRecord()) { toast('이 브라우저는 녹화를 지원하지 않아요'); return; }
  setMode(b.dataset.mode);
}));

shutter.addEventListener('click', () => {
  if (!session) return;
  if (mode === 'photo') takePhoto();
  else if (recording) stopRecording(false);
  else beginRecording();
});

async function takePhoto() {
  shutter.disabled = true;
  const current = session;
  try {
    // 화면은 누른 순간 바로 찍히고(동기), 파일로 만드는 데만 시간이 걸린다.
    // 그래서 반응(번쩍임·진동)은 기다리지 않고 먼저 준다.
    const pending = captureFrame(session.container, session.renderNow, currentStamp());
    navigator.vibrate?.(12);                       // 소리 대신 짧은 진동 (안드로이드)
    $('flash').classList.add('on');
    requestAnimationFrame(() => requestAnimationFrame(() => $('flash').classList.remove('on')));
    const blob = await pending;
    if (session !== current) return;               // 저장되는 사이 AR을 닫았거나 다시 띄운 경우
    showResult(blob, 'image', fileName('jpg'));
  } catch (e) {
    console.error(e);
    toast('촬영에 실패했습니다.');
  } finally {
    shutter.disabled = false;
  }
}

function beginRecording() {
  let rec;
  try {
    rec = startRecording(session.container, session.media, currentStamp);
  } catch (e) {
    console.error(e);
    toast(e.message);
    return;
  }
  session.setAfterRender(rec.draw);
  navigator.vibrate?.(12);
  const started = performance.now();
  const label = $('rec-time').lastElementChild;
  const tick = () => {
    const sec = Math.floor((performance.now() - started) / 1000);
    label.textContent = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
    if (sec >= MAX_RECORD_SECONDS) stopRecording(false);
  };
  recording = { rec, timer: setInterval(tick, 250) };
  tick();
  $('rec-time').hidden = false;
  $('ar-pill').hidden = true;
  shutter.classList.add('recording');
  shutter.setAttribute('aria-label', '녹화 끝내기');
  arView.classList.add('recording');
}

async function stopRecording(discard) {
  const { rec, timer } = recording;
  recording = null;
  clearInterval(timer);
  session?.setAfterRender(null);
  $('rec-time').hidden = true;
  shutter.classList.remove('recording');
  shutter.setAttribute('aria-label', '녹화');
  arView.classList.remove('recording');
  navigator.vibrate?.([10, 60, 10]);
  try {
    const { blob, ext } = await rec.stop();
    if (!discard) showResult(blob, 'video', fileName(ext));
  } catch (e) {
    console.error(e);
    if (!discard) toast('녹화를 저장하지 못했습니다.');
  }
}

// ───────── 촬영 결과 ─────────
let resultUrl = null;
let resultFile = null;

function showResult(blob, kind, name) {
  if (resultUrl) URL.revokeObjectURL(resultUrl);
  resultUrl = URL.createObjectURL(blob);
  resultFile = new File([blob], name, { type: blob.type });

  const img = $('result-img');
  const video = $('result-video');
  img.hidden = kind !== 'image';
  video.hidden = kind !== 'video';
  if (kind === 'image') {
    img.src = resultUrl;
  } else {
    video.src = resultUrl;
    video.play().catch(() => {});
  }
  $('result-save').href = resultUrl;
  $('result-save').download = name;
  const shareable = !!navigator.canShare?.({ files: [resultFile] });
  $('result-share').hidden = !shareable;
  $('result-hint').textContent = kind === 'image'
    ? (shareable ? '공유 → 이미지 저장을 누르면 사진첩에 들어가요' : '사진을 길게 눌러도 저장할 수 있어요')
    : (shareable ? '공유 → 비디오 저장을 누르면 사진첩에 들어가요' : '');
  openResult();

  // AR 화면의 "방금 찍은 것" 썸네일
  const last = $('last-shot');
  last.hidden = false;
  if (kind === 'image') {
    last.style.backgroundImage = `url(${resultUrl})`;
  } else {
    last.style.backgroundImage = '';
    video.addEventListener('loadeddata', () => {
      const c = document.createElement('canvas');
      c.width = 100;
      c.height = 100;
      const s = Math.min(video.videoWidth, video.videoHeight);
      c.getContext('2d').drawImage(video, (video.videoWidth - s) / 2, (video.videoHeight - s) / 2, s, s, 0, 0, 100, 100);
      last.style.backgroundImage = `url(${c.toDataURL('image/jpeg', 0.7)})`;
    }, { once: true });
  }
}

function openResult() {
  if (!$('result').hidden) return;
  $('result').hidden = false;
  pushLayer(() => {
    $('result-video').pause();
    $('result').hidden = true;
  });
}
$('result-close').addEventListener('click', back);
$('last-shot').addEventListener('click', () => {
  if (!resultUrl) return;
  openResult();
  if (!$('result-video').hidden) $('result-video').play().catch(() => {});
});
$('result-share').addEventListener('click', async () => {
  try {
    await navigator.share({ files: [resultFile] });
  } catch (e) {
    if (e.name !== 'AbortError') console.warn(e);
  }
});

// ───────── PC: 폰으로 이어서 열기 (QR) ─────────
// 마우스로 쓰는 넓은 화면에서만. QR은 브라우저 안에서 그리고, 주소를 밖으로 보내지 않음
async function showHandoff() {
  if (isTouch) return;
  const panel = $('handoff');
  panel.hidden = false;
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  if (location.protocol !== 'https:' || local) {
    $('handoff-text').textContent = '폰 카메라는 HTTPS 주소에서만 켜져요. 배포한 주소(GitHub Pages 등)로 열면 여기에 폰으로 여는 QR이 표시됩니다.';
    return;
  }
  try {
    const { default: qrcode } = await import('https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/+esm');
    const qr = qrcode(0, 'M');
    qr.addData(location.origin + location.pathname);
    qr.make();
    $('handoff-qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  } catch (e) {
    console.warn('QR을 만들지 못했습니다:', e);
    $('handoff-text').textContent = '폰 브라우저에서 이 주소를 그대로 열어 주세요. 카드는 이 화면에 띄워 두고 폰으로 비추면 됩니다.';
  }
}
showHandoff();

// ───────── 시작 ─────────
refresh();
if (!window.isSecureContext) toast('HTTPS 주소가 아니라서 카메라가 켜지지 않을 수 있어요', 5000);
