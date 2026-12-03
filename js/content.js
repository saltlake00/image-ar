// 설정 항목 하나 → three.js 오브젝트 하나 로 만들어 주는 공용 코드
// (AR 페이지와 PC 미리보기 페이지가 함께 사용)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const DEG = Math.PI / 180;
const gltfLoader = new GLTFLoader();
const texLoader = new THREE.TextureLoader();

/**
 * @returns {{ object: THREE.Object3D, ready: Promise<void>,
 *             onFound(): void, onLost(): void, update(dt: number): void,
 *             prime(): void }}
 */
export function createContent(cfg) {
  const root = new THREE.Group();
  const [px = 0, py = 0, pz = 0] = cfg.position ?? [];
  const [rx = 0, ry = 0, rz = 0] = cfg.rotation ?? [];
  root.position.set(px, py, pz);
  root.rotation.set(rx * DEG, ry * DEG, rz * DEG);

  const size = cfg.size ?? 1;
  const noop = () => {};
  const content = { object: root, ready: Promise.resolve(), onFound: noop, onLost: noop, update: noop, prime: noop };

  if (cfg.type === 'model') buildModel(cfg, size, root, content);
  else if (cfg.type === 'image') buildImage(cfg, size, root, content);
  else if (cfg.type === 'video') buildVideo(cfg, size, root, content);
  else console.warn('알 수 없는 type:', cfg.type);

  return content;
}

function buildModel(cfg, size, root, content) {
  const spin = new THREE.Group();          // autoRotate 용 (z축 = 이미지 면의 법선)
  root.add(spin);
  let mixer = null;

  content.ready = gltfLoader.loadAsync(cfg.src).then((gltf) => {
    const model = gltf.scene;
    const fit = new THREE.Group();
    fit.add(model);
    if (cfg.upright ?? true) model.rotation.x = Math.PI / 2;   // 모델의 Y-up → 이미지의 Z(바깥쪽)

    // 크기 자동 맞춤: 가장 긴 변 = size, 바닥이 이미지 면(z=0)에 닿고 중심 정렬
    fit.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(fit);
    const dim = box.getSize(new THREE.Vector3());
    const s = size / Math.max(dim.x, dim.y, dim.z, 1e-6);
    const c = box.getCenter(new THREE.Vector3());
    fit.scale.setScalar(s);
    fit.position.set(-c.x * s, -c.y * s, -box.min.z * s);
    spin.add(fit);

    if (gltf.animations.length) {
      mixer = new THREE.AnimationMixer(model);
      gltf.animations.forEach((clip) => mixer.clipAction(clip).play());
    }
  }).catch((e) => console.error('모델 로드 실패:', cfg.src, e));

  const speed = (cfg.autoRotate ?? 0) * DEG;
  content.update = (dt) => {
    mixer?.update(dt);
    if (speed) spin.rotation.z += speed * dt;
  };
}

function buildImage(cfg, size, root, content) {
  content.ready = texLoader.loadAsync(cfg.src).then((tex) => {
    tex.colorSpace = THREE.SRGBColorSpace;
    const aspect = tex.image.height / tex.image.width;
    root.add(new THREE.Mesh(
      new THREE.PlaneGeometry(size, size * aspect),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide }),
    ));
  }).catch((e) => console.error('이미지 로드 실패:', cfg.src, e));
}

function buildVideo(cfg, size, root, content) {
  const video = document.createElement('video');
  video.src = cfg.src;
  video.crossOrigin = 'anonymous';
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.loop = cfg.loop ?? true;
  video.muted = !cfg.sound;
  video.preload = 'auto';

  const tex = new THREE.VideoTexture(video);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size * 9 / 16),   // 메타데이터 로드 후 실제 비율로 교체
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }),
  );
  root.add(mesh);

  content.ready = new Promise((resolve) => {
    video.addEventListener('loadedmetadata', () => {
      const aspect = video.videoHeight / video.videoWidth;
      mesh.geometry.dispose();
      mesh.geometry = new THREE.PlaneGeometry(size, size * aspect);
      resolve();
    }, { once: true });
    video.addEventListener('error', () => { console.error('영상 로드 실패:', cfg.src); resolve(); }, { once: true });
  });

  // 사용자 터치 직후 호출 → 이후 소리 있는 자동 재생이 허용됨
  content.prime = () => {
    video.play().then(() => video.pause()).catch(() => {});
  };
  content.onFound = () => { video.play().catch((e) => console.warn('영상 재생 실패:', e)); };
  content.onLost = () => video.pause();
}
