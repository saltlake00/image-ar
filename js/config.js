// ─────────────────────────────────────────────────────────────
//  AR 콘텐츠 설정 — 대부분의 수정은 이 파일에서만 하면 됩니다.
// ─────────────────────────────────────────────────────────────
//
//  좌표 기준 (타깃 이미지 기준)
//    - 타깃 이미지의 가로폭 = 1
//    - 이미지 중심 = (0, 0, 0)
//    - x: 오른쪽, y: 위쪽, z: 이미지 면에서 카메라 쪽으로 튀어나오는 방향
//
//  콘텐츠 항목 공통 옵션
//    target   : targets.mind 안의 타깃 번호 (컴파일러에 올린 순서, 0부터)
//    type     : 'model' | 'image' | 'video'
//    src      : 파일 경로 (예: './assets/model.glb') 또는 URL
//    size     : 타깃 가로폭 대비 크기 (1 = 타깃 이미지와 같은 폭)
//    position : [x, y, z] 추가 이동 (선택)
//    rotation : [x, y, z] 추가 회전, 단위 도(°) (선택)
//
//  type별 옵션
//    model : upright  — true면 이미지 위에 세워서 표시 (기본 true)
//            autoRotate — 초당 회전 각도(°), 0이면 정지 (기본 0)
//    video : sound — true면 소리 재생 (기본 false)
//            loop  — 반복 재생 (기본 true)

// 1) 타깃 파일 — 직접 만든 걸 쓰려면 './assets/targets.mind' 로 바꾸세요.
const SAMPLE = 'https://cdn.jsdelivr.net/gh/hiukim/mind-ar-js@1.2.5/examples/image-tracking/assets/card-example';
export const TARGETS_SRC = `${SAMPLE}/card.mind`;

// PC 미리보기(preview.html)에서 바닥에 깔 타깃 이미지 (타깃 번호 → 이미지 경로)
export const TARGET_IMAGES = {
  0: `${SAMPLE}/card.png`,
};

// 2) 타깃별로 띄울 콘텐츠
//    샘플은 같은 카드 이미지 하나로 세 가지를 시험할 수 있게
//    주소 뒤에 ?demo=model / ?demo=image / ?demo=video 를 붙여 고릅니다.
const DEMOS = {
  model: [
    { target: 0, type: 'model', src: `${SAMPLE}/softmind/scene.gltf`, size: 0.6, autoRotate: 30 },
  ],
  image: [
    { target: 0, type: 'image', src: 'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r160/examples/textures/uv_grid_opengl.jpg', size: 0.8, position: [0, 0, 0.01] },
  ],
  video: [
    { target: 0, type: 'video', src: 'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r160/examples/textures/sintel.mp4', size: 1, sound: true, position: [0, 0, 0.01] },
  ],
};

const demo = new URLSearchParams(location.search).get('demo');
export const CONTENTS = DEMOS[demo] ?? DEMOS.model;

// 직접 만든 콘텐츠를 쓸 때는 위 CONTENTS 줄을 지우고 이렇게 작성하세요:
// export const CONTENTS = [
//   { target: 0, type: 'model', src: './assets/building.glb', size: 0.8 },
//   { target: 1, type: 'image', src: './assets/drawing.png',  size: 1, position: [0, 0, 0.01] },
//   { target: 2, type: 'video', src: './assets/intro.mp4',    size: 1, sound: true },
// ];

// 3) 흔들림 보정 (One Euro 필터) — MindAR 기본값: cf 0.001, beta 1000
//    - 멈춰 있을 때 떨린다      → filterMinCF 를 낮춤 (예: 0.0001)
//    - 움직일 때 늦게 따라온다  → filterBeta 를 높임 (예: 1000 → 5000)
//    폰에서 바로 시험하려면 주소 뒤에 ?cf=0.0005&beta=3000 처럼 붙이면 됩니다.
const q = new URLSearchParams(location.search);
const num = (key, fallback) => (q.has(key) && !Number.isNaN(Number(q.get(key))) ? Number(q.get(key)) : fallback);
export const TRACKING = {
  filterMinCF: num('cf', 0.001),
  filterBeta: num('beta', 1000),
  warmupTolerance: num('warmup', 5),   // 몇 프레임 연속 인식돼야 표시할지
  missTolerance: num('miss', 5),       // 몇 프레임 놓쳐야 숨길지
};
