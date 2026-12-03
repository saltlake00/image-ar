// AR 페이지 (index.html)
import * as THREE from 'three';
import { MindARThree } from 'mindar-image-three';
import { TARGETS_SRC, CONTENTS, TRACKING, CAMERA, TARGET_ROTATION } from './config.js';
import { applyCameraTuning } from './camera.js';
import { createContent } from './content.js';
import { captureFrame, fileName } from './capture.js';

const startBtn = document.getElementById('start');
const statusEl = document.getElementById('status');

const mindar = new MindARThree({
  container: document.getElementById('container'),
  imageTargetSrc: TARGETS_SRC,
  uiScanning: true,
  uiLoading: true,
  ...TRACKING,
});
applyCameraTuning(mindar, CAMERA);
const { renderer, scene, camera } = mindar;
if (new URLSearchParams(location.search).has('debug')) window.__ar = { mindar, scene, camera, renderer, THREE };
renderer.outputColorSpace = THREE.SRGBColorSpace;
scene.add(new THREE.HemisphereLight(0xffffff, 0x666666, 2.5));
const sun = new THREE.DirectionalLight(0xffffff, 1.5);
sun.position.set(0.5, 1, 2);
scene.add(sun);

// 타깃별 앵커에 콘텐츠 연결
const contents = [];
const anchors = new Map();
for (const cfg of CONTENTS) {
  const content = createContent(cfg);
  contents.push(content);

  if (!anchors.has(cfg.target)) {
    const anchor = mindar.addAnchor(cfg.target);
    anchor.items = [];
    anchor.onTargetFound = () => {
      anchor.items.forEach((c) => c.onFound());
      setStatus('');
    };
    anchor.onTargetLost = () => anchor.items.forEach((c) => c.onLost());
    // 콘텐츠는 holder 아래에 붙임 → 타깃 방향 보정(회전·크기)을 한 곳에서 처리
    anchor.holder = new THREE.Group();
    anchor.holder.rotation.z = ((TARGET_ROTATION?.[cfg.target] ?? 0) * Math.PI) / 180;
    anchor.group.add(anchor.holder);
    anchors.set(cfg.target, anchor);
  }
  const anchor = anchors.get(cfg.target);
  anchor.holder.add(content.object);
  anchor.items.push(content);
}

// MindAR 좌표의 1 = .mind 에 저장된 이미지의 가로폭. 90° 돌아간 타깃이면
// 실제 이미지 가로폭은 저장된 세로폭이므로 그 비율만큼 줄여서 "가로폭 = 1" 규칙을 맞춤
function fitHolders() {
  const dims = mindar.controller?.markerDimensions;
  if (!dims) return;
  for (const [target, anchor] of anchors) {
    const rot = Math.abs(TARGET_ROTATION?.[target] ?? 0) % 180;
    const d = dims.at(target);
    if (d && rot === 90) anchor.holder.scale.setScalar(d.at(1) / d.at(0));
  }
}

function setStatus(text) {
  statusEl.textContent = text;
  statusEl.hidden = !text;
}

startBtn.addEventListener('click', async () => {
  startBtn.disabled = true;
  contents.forEach((c) => c.prime());   // 영상 소리 재생 권한 확보 (터치 직후여야 함)
  try {
    await mindar.start();
  } catch (e) {
    console.error(e);
    startBtn.disabled = false;
    setStatus('카메라를 시작하지 못했습니다. HTTPS 주소인지, 카메라 권한을 허용했는지 확인하세요.');
    return;
  }
  fitHolders();
  startBtn.parentElement.remove();
  document.getElementById('shutter').hidden = false;
  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const dt = clock.getDelta();
    contents.forEach((c) => c.update(dt));
    renderer.render(scene, camera);
  });
});

// ── 무음 촬영 ──
const shutter = document.getElementById('shutter');
const flash = document.getElementById('flash');
const shot = document.getElementById('shot');
const shotImg = document.getElementById('shot-img');
const shotSave = document.getElementById('shot-save');
const shotShare = document.getElementById('shot-share');
let shotFile = null;

shutter.addEventListener('click', async () => {
  shutter.disabled = true;
  try {
    const blob = await captureFrame(document.getElementById('container'), () => renderer.render(scene, camera));
    flash.classList.add('on');
    requestAnimationFrame(() => requestAnimationFrame(() => flash.classList.remove('on')));

    if (shotImg.src) URL.revokeObjectURL(shotImg.src);
    const url = URL.createObjectURL(blob);
    const name = fileName();
    shotFile = new File([blob], name, { type: 'image/jpeg' });
    shotImg.src = url;
    shotSave.href = url;
    shotSave.download = name;
    shotShare.hidden = !(navigator.canShare && navigator.canShare({ files: [shotFile] }));
    shot.hidden = false;
  } catch (e) {
    console.error(e);
    setStatus('촬영에 실패했습니다.');
  } finally {
    shutter.disabled = false;
  }
});

shotShare.addEventListener('click', async () => {
  try {
    await navigator.share({ files: [shotFile] });
  } catch (e) {
    if (e.name !== 'AbortError') console.warn(e);
  }
});
document.getElementById('shot-close').addEventListener('click', () => { shot.hidden = true; });

// 앱 전환 등으로 화면이 가려지면 영상 정지
document.addEventListener('visibilitychange', () => {
  if (document.hidden) contents.forEach((c) => c.onLost());
});

if (!window.isSecureContext) {
  setStatus('HTTPS가 아니라서 카메라가 켜지지 않을 수 있습니다.');
}
