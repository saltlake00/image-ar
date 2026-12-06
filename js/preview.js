// PC 미리보기 (preview.html) — 카메라 없이 카드 이미지 위에 콘텐츠가
// 어떤 크기·위치로 올라가는지 마우스로 돌려보며 확인하는 용도
//   preview.html?card=<카드 id>  로 특정 카드를 바로 열 수 있음
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadLibrary, activeVariant } from './cards.js';
import { loadPack } from './pack.js';
import { loadSettings } from './store.js';
import { createContent } from './content.js';

const settings = loadSettings();
// 계정 전용 카드도 미리 볼 수 있게 로그인 상태를 묻는다 (서버가 없는 GitHub Pages에서는 묻지 않는다)
let me = null;
if (!location.hostname.endsWith('.github.io')) {
  try { me = (await (await fetch('api/me', { headers: { Accept: 'application/json' } })).json()).user ?? null; } catch { /* 서버 없음 */ }
}
const library = await loadLibrary(await loadPack(me));
const wanted = new URLSearchParams(location.search).get('card');
let current = library.find((c) => c.id === wanted) ?? library.at(0);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.getElementById('container').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x15151d);
scene.add(new THREE.HemisphereLight(0xffffff, 0x666666, 2.5));
const sun = new THREE.DirectionalLight(0xffffff, 1.5);
sun.position.set(0.5, 1, 2);
scene.add(sun);

// AR과 같은 좌표계를 쓰기 위해 이미지 면을 XY로 두고, 카메라는 비스듬히 위에서 봄
const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 100);
camera.position.set(0, -2.4, 2.0);
camera.up.set(0, 0, 1);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0, 0.15);
controls.enableDamping = true;

const stage = new THREE.Group();
scene.add(stage);
let contents = [];

function show(card, variant = activeVariant(card, settings)) {
  current = card;
  stage.clear();
  contents.forEach((c) => { c.onLost(); c.dispose(); });
  contents = [];

  // 카드 이미지 (가로폭 1)
  new THREE.TextureLoader().load(card.image, (tex) => {
    if (current !== card) return;       // 로딩 중 다른 카드로 바뀐 경우
    tex.colorSpace = THREE.SRGBColorSpace;
    const a = tex.image.height / tex.image.width;
    // AR의 카메라 화면처럼 '맨 뒤 배경' 역할: 깊이를 쓰지 않아야 portal 안쪽이 가려지지 않음
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, a), new THREE.MeshBasicMaterial({ map: tex, depthWrite: false }));
    plane.renderOrder = -20;
    stage.add(plane);
  });
  stage.add(new THREE.AxesHelper(0.2));

  for (const cfg of variant.contents) {
    const c = createContent(cfg);
    stage.add(c.object);
    contents.push(c);
    c.ready.then(() => c.onFound());
  }
  document.getElementById('label').textContent = card.variants.length > 1 ? `${card.name} · ${variant.label}` : card.name;
  paintButtons(card, variant);
}

// 카드·효과 선택 버튼
function paintButtons(card, variant) {
  const button = (text, on, onClick) => {
    const b = document.createElement('button');
    b.textContent = text;
    b.className = on ? 'on' : '';
    b.onclick = onClick;
    return b;
  };
  document.getElementById('targets').replaceChildren(
    ...library.map((c) => button(c.name, c === card, () => show(c))));
  document.getElementById('variants').replaceChildren(
    ...(card.variants.length > 1 ? card.variants.map((v) => button(v.label, v === variant, () => show(card, v))) : []));
}

// 브라우저 자동재생 정책 때문에 영상은 클릭 후 재생
addEventListener('pointerdown', () => contents.forEach((c) => c.onFound()), { once: true });

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();
if (current) show(current);
else document.getElementById('label').textContent = '카드가 없습니다';

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = clock.getDelta();
  contents.forEach((c) => c.update(dt));
  controls.update();
  renderer.render(scene, camera);
});
