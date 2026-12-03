// 앱 화면 전체 (index.html): 메인 → 카드 상세/추가/설정 시트 → AR 화면 → 촬영 결과
import {
  APP, TRACKING_PRESETS, DEFAULT_TRACKING, CAMERA_OPTIONS, DEFAULT_CAMERA,
  trackingFor, cameraFor, MAX_RECORD_SECONDS,
} from './config.js';
import { loadLibrary, activeVariant, typeLabel } from './cards.js';
import { loadSettings, saveSettings, putCard, deleteCard, newId } from './store.js';
import { captureFrame, startRecording, canRecord, fileName } from './capture.js';

const $ = (id) => document.getElementById(id);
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

function openSheet(id) { $(id).hidden = false; }
function closeSheets() {
  if (busy) return;
  document.querySelectorAll('.sheet-wrap').forEach((s) => { s.hidden = true; });
}
let busy = false;                                  // 컴파일·저장 중에는 시트를 닫지 못하게
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeSheets));
addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheets(); });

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

function renderGrid() {
  const grid = $('grid');
  const tiles = library.map((card) => {
    const variant = activeVariant(card, settings);
    const tile = el('button', { className: 'card' },
      el('div', { className: 'card-img' },
        el('img', { className: 'blur', src: card.image, alt: '', loading: 'lazy' }),
        el('img', { src: card.image, alt: '', loading: 'lazy' }),
      ),
      el('span', { className: 'badge', textContent: variant.label }),
      el('div', { className: 'card-meta' },
        el('b', { textContent: card.name }),
        el('span', { textContent: card.builtin ? '기본 카드' : '내가 추가한 카드' }),
      ),
    );
    tile.addEventListener('click', () => openDetail(card));
    return tile;
  });

  const add = el('button', { className: 'card add' },
    el('div', { className: 'card-img' }, el('span', { className: 'plus', innerHTML: PLUS })),
    el('div', { className: 'card-meta' }, el('b', { textContent: '카드 추가' }), el('span', { textContent: '내 이미지와 콘텐츠로' })),
  );
  add.addEventListener('click', () => openEditor(null));

  grid.replaceChildren(...tiles, add);
  $('card-count').textContent = `${library.length}장`;
}

async function refresh() {
  library = await loadLibrary();
  renderGrid();
}

// ───────── 카드 상세 ─────────
let detailCard = null;
function openDetail(card) {
  detailCard = card;
  $('detail-img').src = card.image;
  $('detail-name').textContent = card.name;
  $('detail-open').href = card.image;
  $('detail-preview').href = `./preview.html?card=${encodeURIComponent(card.id)}`;
  $('detail-own').hidden = card.builtin;
  $('detail-note').textContent = card.builtin
    ? '카드 이미지를 다른 화면에 띄우거나 인쇄한 뒤, 스캔 시작을 눌러 비춰 보세요.'
    : '인식할 이미지를 인쇄하거나 다른 화면에 띄운 뒤 비춰 보세요. 이 카드는 이 기기에만 저장되어 있어요.';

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

$('detail-edit').addEventListener('click', () => { closeSheets(); openEditor(detailCard.record); });
$('detail-delete').addEventListener('click', async () => {
  if (!confirm(`'${detailCard.name}' 카드를 삭제할까요? 되돌릴 수 없어요.`)) return;
  await deleteCard(detailCard.id);
  closeSheets();
  await refresh();
  toast('카드를 삭제했어요');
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

function openEditor(record) {
  ed.urls.forEach((u) => URL.revokeObjectURL(u));
  Object.assign(ed, { record, targetFile: null, contentFile: null, type: record?.content.type ?? null, urls: [] });
  $('ed-title').textContent = record ? '카드 수정' : '카드 추가';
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
  openSheet('sheet-editor');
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
    await putCard({
      id: rec?.id ?? newId(),
      created: rec?.created ?? Date.now(),
      name: $('ed-name').value.trim() || `내 카드 ${library.filter((c) => !c.builtin).length + (rec ? 0 : 1)}`,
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
    });
    busy = false;
    closeSheets();
    await refresh();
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

// ───────── 설정 ─────────
$('open-settings').addEventListener('click', () => {
  segment($('set-tracking'), TRACKING_PRESETS, settings.tracking, (id, o) => {
    settings.tracking = id;
    $('set-tracking-hint').textContent = o.hint;
    saveSettings(settings);
  });
  $('set-tracking-hint').textContent = TRACKING_PRESETS[settings.tracking]?.hint ?? '';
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

function setTarget(card) {
  $('scan').classList.toggle('off', !!card);
  $('ar-pill').hidden = !card || !!recording;
  if (card) $('ar-pill').textContent = card.name;
}

async function startAR() {
  if (session || !arView.hidden) return;
  if (!library.length) { toast('먼저 카드를 추가해 주세요'); return; }

  document.body.classList.add('in-ar');
  arView.hidden = false;
  $('ar-loading').hidden = false;
  $('last-shot').hidden = true;
  setTarget(null);
  setMode('photo');
  history.pushState({ ar: true }, '');           // 폰의 뒤로가기 버튼으로 AR을 닫을 수 있게

  try {
    const { startSession } = await arModule;
    const started = await startSession({
      container: $('container'),
      entries: library.map((card) => ({ card, contents: activeVariant(card, settings).contents })),
      tracking: trackingFor(settings.tracking),
      camera: cameraFor(settings.camera),
      onTarget: setTarget,
      onStage: (text) => { $('ar-loading-text').textContent = text; },
    });
    if (arView.hidden) { started.stop(); return; }   // 준비되는 동안 사용자가 닫은 경우
    session = started;
    $('ar-loading').hidden = true;
    navigator.wakeLock?.request('screen').then((l) => { wakeLock = l; }).catch(() => {});
  } catch (e) {
    console.error(e);
    if (!arView.hidden) history.back();
    toast(e?.message || 'AR을 시작하지 못했습니다.', 4500);
  }
}

function exitAR() {
  if (arView.hidden) return;
  if (recording) stopRecording(true);
  session?.stop();
  session = null;
  wakeLock?.release().catch(() => {});
  wakeLock = null;
  arView.hidden = true;
  $('result').hidden = true;
  document.body.classList.remove('in-ar');
}

$('start').addEventListener('click', startAR);
$('ar-close').addEventListener('click', () => history.back());
addEventListener('popstate', exitAR);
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
  try {
    const blob = await captureFrame(session.container, session.renderNow);
    $('flash').classList.add('on');
    requestAnimationFrame(() => requestAnimationFrame(() => $('flash').classList.remove('on')));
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
    rec = startRecording(session.container, session.media);
  } catch (e) {
    console.error(e);
    toast(e.message);
    return;
  }
  session.setAfterRender(rec.draw);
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
  $('result').hidden = false;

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

function closeResult() {
  $('result-video').pause();
  $('result').hidden = true;
}
$('result-close').addEventListener('click', closeResult);
$('last-shot').addEventListener('click', () => {
  if (!resultUrl) return;
  $('result').hidden = false;
  if (!$('result-video').hidden) $('result-video').play().catch(() => {});
});
$('result-share').addEventListener('click', async () => {
  try {
    await navigator.share({ files: [resultFile] });
  } catch (e) {
    if (e.name !== 'AbortError') console.warn(e);
  }
});

// ───────── 시작 ─────────
refresh();
if (!window.isSecureContext) toast('HTTPS 주소가 아니라서 카메라가 켜지지 않을 수 있어요', 5000);
