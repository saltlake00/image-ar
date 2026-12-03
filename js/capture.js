// 무음 촬영: OS 화면 캡처 대신, 카메라 영상 + AR 렌더 결과를 직접 한 장으로 합성
// (OS 캡처가 아니므로 국내 폰의 강제 촬영음이 나지 않음)

/**
 * @param {HTMLElement} container  MindAR 컨테이너 (video + canvas 가 들어 있음)
 * @param {() => void} renderNow   합성 직전에 3D 화면을 한 번 그려주는 함수
 * @returns {Promise<Blob>}
 */
export async function captureFrame(container, renderNow) {
  const video = container.querySelector('video');
  const w = container.clientWidth;
  const h = container.clientHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 3);

  const out = document.createElement('canvas');
  out.width = Math.round(w * dpr);
  out.height = Math.round(h * dpr);
  const ctx = out.getContext('2d');
  ctx.scale(dpr, dpr);

  // 1) 카메라 영상 — MindAR가 화면을 꽉 채우도록 잡아둔 위치·크기 그대로
  if (video && video.videoWidth) {
    const left = parseFloat(video.style.left) || 0;
    const top = parseFloat(video.style.top) || 0;
    const vw = parseFloat(video.style.width) || w;
    const vh = parseFloat(video.style.height) || h;
    ctx.drawImage(video, left, top, vw, vh);
  }

  // 2) 3D 화면 — 렌더 직후 같은 작업 안에서 복사해야 캔버스가 비어 있지 않음
  renderNow();
  for (const canvas of container.querySelectorAll('canvas')) {
    ctx.drawImage(canvas, 0, 0, w, h);
  }

  return new Promise((resolve, reject) =>
    out.toBlob((b) => (b ? resolve(b) : reject(new Error('이미지 생성 실패'))), 'image/jpeg', 0.92));
}

export function fileName() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `AR_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.jpg`;
}
