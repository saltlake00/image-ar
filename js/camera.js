// MindAR 카메라 보정
//  1) 해상도·자동초점: MindAR가 카메라를 열 때 쓰는 getUserMedia 요청에 조건을 덧붙임
//  2) 화각(FOV): MindAR는 화각을 45°로 고정해 두었는데, 컨트롤러가 만들어진 직후
//     (타깃을 불러오기 전) resize() 가 호출되는 시점에 실제에 가까운 값으로 바꿔 넣음.
//     MindAR 1.2.5 내부 구조에 맞춘 처리라, 버전을 올리면 다시 확인해야 함.

export function applyCameraTuning(mindar, { fov, resolution, focus }) {
  const md = navigator.mediaDevices;
  if (md?.getUserMedia && (resolution || focus)) {
    const original = md.getUserMedia.bind(md);
    md.getUserMedia = (constraints) => {
      if (constraints?.video && typeof constraints.video === 'object') {
        const video = { ...constraints.video };
        if (resolution) {
          const [w, h] = resolution;
          video.width = { ideal: w };
          video.height = { ideal: h };
        }
        if (focus) video.advanced = [...(video.advanced ?? []), { focusMode: 'continuous' }];
        constraints = { ...constraints, video };
      }
      return original(constraints);
    };
  }

  if (fov && fov !== 45) {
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
