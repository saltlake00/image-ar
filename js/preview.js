// PC 미리보기 (preview.html) — 카메라 없이 타깃 이미지 위에 콘텐츠가
// 어떤 크기·위치로 올라가는지 마우스로 돌려보며 확인하는 용도
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CONTENTS, TARGET_IMAGES } from './config.js';
import { createContent } from './content.js';

const params = new URLSearchParams(location.search);
const targets = [...new Set(CONTENTS.map((c) => c.target))];
let current = Number(params.get('target') ?? targets[0] ?? 0);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.getElementById('container').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x20242b);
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

function buildTarget(index) {
  stage.clear();
  contents.forEach((c) => c.onLost());
  contents = [];

  // 타깃 이미지 (가로폭 1)
  const imgSrc = TARGET_IMAGES[index];
  if (imgSrc) {
    new THREE.TextureLoader().load(imgSrc, (tex) => {
      if (current !== index) return;   // 로딩 중 다른 타깃으로 바뀐 경우
      tex.colorSpace = THREE.SRGBColorSpace;
      const a = tex.image.height / tex.image.width;
      // AR의 카메라 화면처럼 '맨 뒤 배경' 역할: 깊이를 쓰지 않아야 portal 안쪽이 가려지지 않음
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, a), new THREE.MeshBasicMaterial({ map: tex, depthWrite: false }));
      plane.renderOrder = -20;
      stage.add(plane);
    });
  } else {
    const grid = new THREE.GridHelper(1, 10, 0x888888, 0x444444);
    grid.rotation.x = Math.PI / 2;
    stage.add(grid);
  }
  stage.add(new THREE.AxesHelper(0.2));

  for (const cfg of CONTENTS.filter((c) => c.target === index)) {
    const c = createContent(cfg);
    stage.add(c.object);
    contents.push(c);
    c.ready.then(() => c.onFound());
  }
  document.getElementById('label').textContent = `타깃 ${index}`;
}

// 타깃 선택 버튼
const bar = document.getElementById('targets');
for (const t of targets) {
  const b = document.createElement('button');
  b.textContent = `타깃 ${t}`;
  b.onclick = () => { current = t; buildTarget(t); };
  bar.appendChild(b);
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
buildTarget(current);

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = clock.getDelta();
  contents.forEach((c) => c.update(dt));
  controls.update();
  renderer.render(scene, camera);
});
