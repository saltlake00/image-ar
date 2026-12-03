// MindAR 카메라 보정
//  1) 해상도·자동초점: MindAR가 카메라를 열 때 쓰는 getUserMedia 요청에 조건을 덧붙임
//  2) 화각(FOV): MindAR는 화각을 45°로 고정해 두었는데, 컨트롤러가 만들어진 직후
//     (타깃을 불러오기 전) resize() 가 호출되는 시점에 실제에 가까운 값으로 바꿔 넣음.
//     MindAR 1.2.5 내부 구조에 맞춘 처리라, 버전을 올리면 다시 확인해야 함.

let tuning = { resolution: null, focus: false };
let hooked = false;
let lastError = null;

// MindAR 는 카메라 오류를 삼켜 버리므로, 원인을 알려 주기 위해 따로 기억해 둠
export const lastCameraError = () => lastError;

// AR을 시작할 때마다 호출. getUserMedia 는 한 번만 감싸고, 값만 바꿔 씀
export function setCameraTuning({ resolution, focus }) {
  tuning = { resolution, focus };
  const md = navigator.mediaDevices;
  if (hooked || !md?.getUserMedia) return;
  hooked = true;
  const original = md.getUserMedia.bind(md);
  md.getUserMedia = (constraints) => {
    if (constraints?.video && typeof constraints.video === 'object' && (tuning.resolution || tuning.focus)) {
      const video = { ...constraints.video };
      if (tuning.resolution) {
        const [w, h] = tuning.resolution;
        video.width = { ideal: w };
        video.height = { ideal: h };
      }
      if (tuning.focus) video.advanced = [...(video.advanced ?? []), { focusMode: 'continuous' }];
      constraints = { ...constraints, video };
    }
    lastError = null;
    return original(constraints).catch((e) => {
      lastError = e;
      throw e;
    });
  };
}

export function applyFov(mindar, fov) {
  if (!fov || fov === 45) return;
  const originalResize = mindar.resize.bind(mindar);
  let patched = false;
  mindar.resize = () => {
    const ctrl = mindar.controller;
    if (ctrl && !patched && ctrl._glProjectionMatrix) {
      patched = true;
      setControllerFov(ctrl, fov);
    }
    originalResize();
  };
}

function setControllerFov(ctrl, fovLongDeg) {
  const w = ctrl.inputWidth;
  const h = ctrl.inputHeight;
  const f = Math.max(w, h) / 2 / Math.tan((fovLongDeg * Math.PI) / 360);
  ctrl.projectionTransform = [
    [f, 0, w / 2],
    [0, f, h / 2],
    [0, 0, 1],
  ];
  ctrl.projectionMatrix = ctrl._glProjectionMatrix({
    projectionTransform: ctrl.projectionTransform,
    width: w, height: h, near: 10, far: 100000,
  });
}
