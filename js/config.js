// ─────────────────────────────────────────────────────────────
//  서비스 설정 — 기본 제공 카드와 트래킹 값은 이 파일에서만 고치면 됩니다.
//  (사용자가 앱 화면의 "카드 추가"로 넣는 카드는 그 기기 브라우저에만 저장됩니다)
// ─────────────────────────────────────────────────────────────

// 0) 서비스 이름·문구 (메인 화면에 표시)
export const APP = {
  name: 'AR 카드',
  headline: ['카드를 비추면', '살아 움직여요'],
  tagline: '앱 설치 없이, 카메라로 카드를 비추기만 하세요. 사진과 영상으로 남길 수 있어요.',
};

// ─────────────────────────────────────────────────────────────
//  1) 기본 제공 카드 (모든 방문자에게 보이는 카드)
//
//  mind  : 타깃 이미지를 컴파일한 .mind 파일 (여러 장을 한 파일에)
//          https://hiukim.github.io/mind-ar-js-doc/tools/compile
//  cards : 카드 목록
//    id       : 영문 고유 이름
//    name     : 화면에 보일 이름
//    target   : .mind 안의 타깃 번호 (컴파일러에 올린 순서, 0부터)
//    image    : 타깃 원본 이미지 (목록 썸네일·미리보기에 사용)
//    rotation : .mind 가 원본과 90° 돌아간 채 컴파일된 경우에만 90 또는 -90
//    contents : 띄울 콘텐츠 목록  ─ 또는 ─
//    variants : [{ id, label, contents }] 한 카드에 효과를 여러 개 두고 고르게 할 때
//
//  콘텐츠 좌표 기준 (타깃 이미지 기준)
//    - 타깃 이미지의 가로폭 = 1, 이미지 중심 = (0, 0, 0)
//    - x: 오른쪽, y: 위쪽, z: 이미지 면에서 카메라 쪽으로 튀어나오는 방향
//
//  콘텐츠 공통 옵션
//    type     : 'model' | 'image' | 'video' | 'portal'
//    src      : 파일 경로 (예: './assets/model.glb') 또는 URL
//    size     : 타깃 가로폭 대비 크기 (1 = 타깃 이미지와 같은 폭)
//    position : [x, y, z] 추가 이동 (선택)
//    rotation : [x, y, z] 추가 회전, 단위 도(°) (선택)
//  type별 옵션
//    model  : upright(기본 true, 이미지 위에 세움) / autoRotate(초당 회전 각도°)
//    video  : sound(기본 false) / loop(기본 true)
//    portal : image(타깃 이미지), depth, wallColor, frame, lid, lidHinge, inside[...]
//             → 이미지 안쪽이 파인 공간처럼 보이는 효과. 자세한 건 README 참고
// ─────────────────────────────────────────────────────────────
const SAMPLE = 'https://cdn.jsdelivr.net/gh/hiukim/mind-ar-js@1.2.5/examples/image-tracking/assets/card-example';

export const BUILTIN = {
  mind: `${SAMPLE}/card.mind`,
  cards: [
    {
      id: 'sample',
      name: '샘플 카드',
      target: 0,
      image: `${SAMPLE}/card.png`,
      rotation: 90,          // MindAR 샘플 card.mind 는 90° 돌아간 채 컴파일되어 있음
      variants: [
        { id: 'model', label: '3D 모델', contents: [
          { type: 'model', src: `${SAMPLE}/softmind/scene.gltf`, size: 0.6, autoRotate: 30 },
        ] },
        { id: 'video', label: '영상', contents: [
          { type: 'video', src: 'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r160/examples/textures/sintel.mp4', size: 1, sound: true, position: [0, 0, 0.01] },
        ] },
        { id: 'image', label: '이미지', contents: [
          { type: 'image', src: 'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r160/examples/textures/uv_grid_opengl.jpg', size: 0.8, position: [0, 0, 0.01] },
        ] },
        // 액자 안쪽이 하얀 방처럼 파여 있고, 큐브가 밖으로 떠오름
        { id: 'portal', label: '포털', contents: [
          { type: 'portal', image: `${SAMPLE}/card.png`, depth: 0.8,
            inside: [{ type: 'cubes', count: 26, spread: [0.75, 0.6, 1.15] }] },
        ] },
        // 이미지가 상자 뚜껑처럼 열리고, 안에 모델이 들어 있음
        { id: 'box', label: '상자', contents: [
          { type: 'portal', image: `${SAMPLE}/card.png`, depth: 0.4,
            frame: false, lid: true, lidHinge: 'top', wallColor: '#c89f6e',
            inside: [{ type: 'model', src: `${SAMPLE}/softmind/scene.gltf`, size: 0.7, autoRotate: 30 }] },
        ] },
      ],
    },
    // 직접 만든 카드 예시:
    // { id: 'card01', name: '멤버 A', target: 1, image: './assets/card01.jpg',
    //   contents: [{ type: 'video', src: './assets/card01.mp4', size: 1, sound: true, position: [0, 0, 0.01] }] },
  ],
};

// ─────────────────────────────────────────────────────────────
//  2) 트래킹 프리셋 (설정 화면에서 고름)
//    filterMinCF : 낮을수록 멈춰 있을 때 덜 떨림 (대신 살짝 늦게 따라옴)
//    filterBeta  : 높을수록 움직일 때 빨리 따라옴
//    follow      : 화면 주사율에 맞춘 추가 보간 속도(1/초). 인식은 초당 15~30번인데 화면은 60번
//                  그리므로, 그 사이를 이어 줘서 뚝뚝 끊기지 않게 함. 0이면 보간 없음(즉시 반영)
//  주소 뒤에 ?cf=0.0005&beta=3000&follow=30 처럼 붙이면 프리셋 대신 그 값으로 시험할 수 있습니다.
// ─────────────────────────────────────────────────────────────
export const TRACKING_PRESETS = {
  smooth:   { label: '부드럽게', hint: '떨림 최소 · 살짝 느림', filterMinCF: 0.0003, filterBeta: 1000, follow: 16 },
  balanced: { label: '균형',     hint: '추천',                 filterMinCF: 0.001,  filterBeta: 1000, follow: 28 },
  fast:     { label: '빠르게',   hint: '즉시 반응 · 약간 떨림', filterMinCF: 0.005,  filterBeta: 5000, follow: 0 },
};
export const DEFAULT_TRACKING = 'balanced';

const q = new URLSearchParams(location.search);
const num = (key, fallback) => (q.has(key) && !Number.isNaN(Number(q.get(key))) ? Number(q.get(key)) : fallback);

export function trackingFor(presetId) {
  const p = TRACKING_PRESETS[presetId] ?? TRACKING_PRESETS[DEFAULT_TRACKING];
  return {
    filterMinCF: num('cf', p.filterMinCF),
    filterBeta: num('beta', p.filterBeta),
    follow: num('follow', p.follow),
    warmupTolerance: num('warmup', 5),   // 몇 프레임 연속 인식돼야 표시할지
    missTolerance: num('miss', 5),       // 몇 프레임 놓쳐야 숨길지
  };
}

// ─────────────────────────────────────────────────────────────
//  3) 카메라
//    fov        : 카메라 화각(긴 변 기준, 도). MindAR는 45°로 가정하지만 실제 폰은 60~70°라서
//                 맞춰 주면 3D 모델·포털의 원근이 실제와 맞아짐 (?fov=45 로 원래 동작)
//    resolution : 설정 화면의 "카메라 화질". auto = 폰 기본(보통 640×480, 가장 가벼움),
//                 hd = 1280×720 (사진이 선명하고 멀리서도 잘 잡히지만 처리량이 늘어남)
//    focus      : 연속 자동초점 요청 (지원하는 폰만)
// ─────────────────────────────────────────────────────────────
const RES = { auto: null, hd: [1280, 720], 480: [640, 480], 720: [1280, 720], 1080: [1920, 1080] };
export const CAMERA_OPTIONS = {
  auto: { label: '표준', hint: '가볍고 빠름' },
  hd:   { label: 'HD',   hint: '선명한 사진' },
};
export const DEFAULT_CAMERA = 'auto';

export function cameraFor(optionId) {
  return {
    fov: num('fov', 65),
    resolution: RES[q.get('res')] ?? RES[optionId] ?? null,
    focus: true,
  };
}

// 녹화 최대 길이(초)
export const MAX_RECORD_SECONDS = 60;
