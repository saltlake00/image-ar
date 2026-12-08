// 설정 항목 하나 → three.js 오브젝트 하나 로 만들어 주는 공용 코드
// (AR 페이지와 PC 미리보기 페이지가 함께 사용)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { drawKiboPanel } from './kibo.js';

const DEG = Math.PI / 180;
const gltfLoader = new GLTFLoader();
const texLoader = new THREE.TextureLoader();

/**
 * @returns {{ object: THREE.Object3D, ready: Promise<void>,
 *             onFound(): void, onLost(): void, update(dt: number): void,
 *             prime(): void, dispose(): void, media: HTMLMediaElement[] }}
 *   media = 소리가 나는 영상 요소들 (녹화할 때 소리를 함께 담는 데 사용)
 */
export function createContent(cfg) {
  const root = new THREE.Group();
  const [px = 0, py = 0, pz = 0] = cfg.position ?? [];
  const [rx = 0, ry = 0, rz = 0] = cfg.rotation ?? [];
  root.position.set(px, py, pz);
  root.rotation.set(rx * DEG, ry * DEG, rz * DEG);

  const size = cfg.size ?? 1;
  const noop = () => {};
  const content = { object: root, ready: Promise.resolve(), onFound: noop, onLost: noop, update: noop, prime: noop, dispose: noop, media: [] };

  if (cfg.type === 'model') buildModel(cfg, size, root, content);
  else if (cfg.type === 'image') buildImage(cfg, size, root, content);
  else if (cfg.type === 'video') buildVideo(cfg, size, root, content);
  else if (cfg.type === 'portal') buildPortal(cfg, size, root, content);
  else if (cfg.type === 'cubes') buildCubes(cfg, size, root, content);
  else if (cfg.type === 'kiboPanel') buildKiboPanel(cfg, size, root, content);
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

// 내 키보 카드의 능력치 패널. 카드 아래쪽 가장자리 바로 바깥, 카드 면 위에 눕혀 둔다.
// 카드가 서 있어도 모델처럼 중력 방향으로 세우지 않는다(cfg.fixed → js/ar.js가 holder에 바로 붙임).
//   cfg.kibo   js/kibo.js parseKiboTable 한 줄
//   cfg.aspect 카드 세로/가로 (기본 1115/700, 54×86mm)
//   size       패널 가로폭 (카드 가로폭 = 1)
function buildKiboPanel(cfg, size, root, content) {
  content.fixed = true;
  const canvas = drawKiboPanel(cfg.kibo, 2);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  // 글꼴(Pretendard)이 늦게 오면 다시 그린다
  document.fonts?.ready?.then(() => {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(drawKiboPanel(cfg.kibo, 2), 0, 0);
    tex.needsUpdate = true;
  });
  const h = size * (canvas.height / canvas.width);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(size, h),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false }),
  );
  mesh.renderOrder = 5;
  // 카드 아래쪽 가장자리 바로 바깥: 카드 위에 선 캐릭터 아래(앞)에 능력치가 놓인다
  mesh.position.set(0, -((cfg.aspect ?? 1115 / 700) / 2 + h / 2 + (cfg.gap ?? 0.03)), 0.005);
  root.add(mesh);

  // 인식되면 가운데에서 위아래로 살짝 펼쳐지며 나타난다
  let t = 1;
  content.onFound = () => { t = 0; };
  content.update = (dt) => {
    if (t >= 1) return;
    t = Math.min(1, t + dt * 3);
    const e = 1 - (1 - t) ** 3;
    mesh.scale.set(1, Math.max(e, 0.001), 1);
    mesh.position.z = 0.005 + (1 - e) * 0.05;
  };
  content.dispose = () => { tex.dispose(); mesh.geometry.dispose(); mesh.material.dispose(); };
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

// ─────────────────────────────────────────────────────────────
//  portal: 이미지 안쪽으로 움푹 파인 공간(방/상자)처럼 보이게 하는 효과
//
//  원리: 이미지 면(z=0)에 "구멍 뚫린 투명 가림판"을 먼저 그려 깊이만 기록하고
//        (색은 안 그림 → 카메라 화면이 그대로 보임), 그 아래(z<0)에 방을 그린다.
//        그러면 방은 구멍을 통해서만 보이고, 구멍 밖으로 삐져나온 부분은 가려진다.
// ─────────────────────────────────────────────────────────────
function buildPortal(cfg, size, root, content) {
  const depth = cfg.depth ?? 0.8;
  const border = cfg.frame === false ? 0 : (cfg.frameWidth ?? 0.04);
  const frameDepth = border ? (cfg.frameDepth ?? 0.03) : 0;
  const children = (cfg.inside ?? []).map((c) => createContent(c));
  const floor = new THREE.Group();          // 안쪽 콘텐츠의 기준점 = 바닥 중앙
  root.add(floor);

  let lid = null;
  let progress = 0;                          // 뚜껑 열림 0 → 1
  let opening = false;
  const duration = cfg.lidDuration ?? 1.2;
  const maxAngle = (cfg.lidOpen ?? 110) * DEG;

  const applyLid = () => {
    if (!lid) return;
    lid.pivot.rotation[lid.axis] = lid.sign * maxAngle * easeOutBack(progress);
    floor.visible = progress > 0.15;         // 뚜껑이 닫혀 있으면 안쪽 콘텐츠 숨김
  };

  const texP = cfg.image
    ? texLoader.loadAsync(cfg.image).catch((e) => { console.error('portal 이미지 로드 실패:', cfg.image, e); return null; })
    : Promise.resolve(null);

  content.ready = texP.then((tex) => {
    if (tex) tex.colorSpace = THREE.SRGBColorSpace;
    const w = size;
    const h = cfg.height ?? (tex ? size * tex.image.height / tex.image.width : size);
    const hw = w - 2 * border;
    const hh = h - 2 * border;

    root.add(makeOccluder(hw, hh));
    root.add(makeRoom(hw, hh, depth, cfg.wallColor ?? '#f2f2f2'));
    if (border) root.add(makeFrame(w, h, border, frameDepth, cfg.frameColor ?? '#1e1e1e'));
    floor.position.z = -depth;
    children.forEach((c) => floor.add(c.object));

    if (cfg.lid && tex) {
      lid = makeLid(tex, w, h, cfg.lidHinge ?? 'top', frameDepth);
      root.add(lid.pivot);
      applyLid();
    }
    return Promise.all(children.map((c) => c.ready));
  });

  content.prime = () => children.forEach((c) => c.prime());
  content.dispose = () => children.forEach((c) => c.dispose());
  content.media = children.flatMap((c) => c.media);
  content.onFound = () => {
    progress = 0;
    opening = true;
    applyLid();
    children.forEach((c) => c.onFound());
  };
  content.onLost = () => {
    opening = false;
    progress = 0;                            // 다시 인식되면 뚜껑이 새로 열리도록
    applyLid();
    children.forEach((c) => c.onLost());
  };
  content.update = (dt) => {
    if (lid && opening && progress < 1) {
      progress = Math.min(1, progress + dt / duration);
      applyLid();
    }
    children.forEach((c) => c.update(dt));
  };
}

// 이미지 면에 놓는 투명 가림판 (가운데 w×h 구멍). 색은 안 쓰고 깊이만 기록
function makeOccluder(w, h) {
  const R = 50;
  const shape = new THREE.Shape();
  shape.moveTo(-R, -R); shape.lineTo(R, -R); shape.lineTo(R, R); shape.lineTo(-R, R); shape.lineTo(-R, -R);
  const hole = new THREE.Path();
  hole.moveTo(-w / 2, -h / 2); hole.lineTo(-w / 2, h / 2); hole.lineTo(w / 2, h / 2); hole.lineTo(w / 2, -h / 2); hole.lineTo(-w / 2, -h / 2);
  shape.holes.push(hole);
  const mesh = new THREE.Mesh(
    new THREE.ShapeGeometry(shape),
    new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }),
  );
  mesh.renderOrder = -10;                    // 다른 것보다 먼저 그려야 가림 효과가 남
  return mesh;
}

// 안쪽 방: 윗면 없는 상자를 안쪽에서 보이게. 깊을수록 어둡게, 면마다 밝기를 달리해 입체감
function makeRoom(w, h, d, color) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const pos = geo.attributes.position;
  // 면 순서: +x(오른벽) -x(왼벽) +y(윗벽) -y(아랫벽) +z(뚫린 면) -z(바닥)
  const faceShade = [0.84, 0.93, 0.78, 1.0, 1.0, 0.66];
  const colors = [];
  for (let i = 0; i < pos.count; i++) {
    const face = Math.floor(i / 4);
    const t = (pos.getZ(i) + d / 2) / d;    // 0 = 바닥, 1 = 입구
    const k = face === 5 ? faceShade.at(5) : faceShade.at(face) * (0.5 + 0.5 * t);
    colors.push(k, k, k);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const wall = new THREE.MeshBasicMaterial({ color, vertexColors: true, side: THREE.BackSide });
  const none = new THREE.MeshBasicMaterial({ visible: false });
  const mesh = new THREE.Mesh(geo, [wall, wall, wall, wall, none, wall]);
  mesh.position.z = -d / 2;
  return mesh;
}

// 이미지 가장자리를 따라 두르는 액자 테두리
function makeFrame(w, h, b, fd, color) {
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.55 });
  const g = new THREE.Group();
  const bar = (bw, bh, x, y) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, fd), mat);
    m.position.set(x, y, fd / 2);
    g.add(m);
  };
  bar(w, b, 0, h / 2 - b / 2);
  bar(w, b, 0, -h / 2 + b / 2);
  bar(b, h - 2 * b, -w / 2 + b / 2, 0);
  bar(b, h - 2 * b, w / 2 - b / 2, 0);
  return g;
}

// 타깃 이미지를 그대로 입힌 뚜껑. hinge 쪽 모서리를 축으로 열림
function makeLid(tex, w, h, hinge, z) {
  const t = 0.01;
  const side = new THREE.MeshStandardMaterial({ color: '#d8cfbf', roughness: 0.8 });
  const back = new THREE.MeshStandardMaterial({ color: '#c9bea9', roughness: 0.9 });
  const front = new THREE.MeshBasicMaterial({ map: tex });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, t), [side, side, side, side, front, back]);
  mesh.position.z = t / 2;
  const pivot = new THREE.Group();
  pivot.position.z = z;
  pivot.add(mesh);
  let axis = 'x', sign = -1;
  if (hinge === 'bottom') { pivot.position.y = -h / 2; mesh.position.y = h / 2; sign = 1; }
  else if (hinge === 'left') { pivot.position.x = -w / 2; mesh.position.x = w / 2; axis = 'y'; sign = -1; }
  else if (hinge === 'right') { pivot.position.x = w / 2; mesh.position.x = -w / 2; axis = 'y'; sign = 1; }
  else { pivot.position.y = h / 2; mesh.position.y = -h / 2; }       // top
  return { pivot, axis, sign };
}

function easeOutBack(x) {
  const c1 = 1.4, c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

// ─────────────────────────────────────────────────────────────
//  cubes: 둥둥 떠 있는 파스텔 큐브 묶음 (portal 안쪽 장식용)
//    count  : 개수 (기본 24)
//    spread : [가로, 세로, 높이] 흩어지는 범위 (기본 [0.7, 0.5, 1.0])
//    colors : 색 목록
//    seed   : 배치 모양을 바꾸고 싶을 때 다른 숫자로
// ─────────────────────────────────────────────────────────────
function buildCubes(cfg, size, root, content) {
  const rand = mulberry32(cfg.seed ?? 7);
  const [sx, sy, sz] = cfg.spread ?? [0.7, 0.5, 1.0];
  const palette = cfg.colors ?? ['#b9a7ff', '#f4b6e6', '#a8d8ff', '#d6c8ff', '#ffd1ec', '#c3f0ff'];
  const items = [];
  for (let i = 0; i < (cfg.count ?? 24); i++) {
    const s = size * (0.05 + rand() * 0.07);
    const color = palette.at(Math.floor(rand() * palette.length));
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(s, s, s),
      new THREE.MeshStandardMaterial({
        color, emissive: color, emissiveIntensity: 0.45,
        roughness: 0.35, transparent: true, opacity: 0.9,
      }),
    );
    const base = new THREE.Vector3((rand() - 0.5) * sx, (rand() - 0.5) * sy, rand() * sz);
    mesh.position.copy(base);
    mesh.rotation.set(rand() * 3, rand() * 3, rand() * 3);
    root.add(mesh);
    items.push({ mesh, base, phase: rand() * Math.PI * 2, spin: (rand() - 0.5) * 1.2 });
  }
  let time = 0;
  content.update = (dt) => {
    time += dt;
    for (const it of items) {
      it.mesh.position.z = it.base.z + Math.sin(time * 0.9 + it.phase) * 0.04 * size;
      it.mesh.rotation.x += it.spin * dt;
      it.mesh.rotation.y += it.spin * 0.7 * dt;
    }
  };
}

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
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
  content.dispose = () => {
    video.pause();
    video.removeAttribute('src');
    video.load();
    tex.dispose();
  };
  if (cfg.sound) content.media.push(video);
}
