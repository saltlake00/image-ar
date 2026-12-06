// 타깃 이미지 컴파일 (브라우저 안에서) + 여러 .mind 합치기
// MindAR 의 Compiler 를 그대로 사용. MindAR 1.2.5 기준.
import { Compiler } from 'mindar-image';

const MAX_SIDE = 640;       // 컴파일용 이미지 긴 변. 크게 잡아도 인식률은 거의 같고 시간만 늘어남

function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('이미지를 열 수 없습니다.')); };
    img.src = url;
  });
}

/**
 * 이미지 한 장을 타깃으로 컴파일
 * @param {Blob} blob
 * @param {(percent: number) => void} onProgress  0~100
 * @returns {Promise<{ mind: Uint8Array, thumb: Blob, points: number, features: number }>}
 */
// 컴파일·썸네일에 쓰는 캔버스(긴 변 MAX_SIDE, 흰 바탕)
async function targetCanvas(blob) {
  const img = await loadImage(blob);
  const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * k));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * k));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';                       // 투명 PNG 는 흰 바탕으로
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}
const toThumb = (canvas) => new Promise((resolve, reject) =>
  canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('썸네일 생성 실패'))), 'image/jpeg', 0.88));
function countPoints(target) {
  const points = target?.trackingData?.at(0)?.points?.length ?? 0;       // 추적용 특징점
  const m = target?.matchingData?.at(0);
  const features = (m?.maximaPoints?.length ?? 0) + (m?.minimaPoints?.length ?? 0);   // 인식용 특징점
  return { points, features };
}

export async function compileTarget(blob, onProgress = () => {}) {
  const canvas = await targetCanvas(blob);
  const compiler = new Compiler();
  const data = await compiler.compileImageTargets([canvas], (p) => onProgress(Math.min(100, p)));
  const mind = compiler.exportData();
  return { mind, thumb: await toThumb(canvas), ...countPoints(data.at(0)) };
}

/**
 * 이미 컴파일된 .mind(타깃 하나)를 그대로 쓴다. 카드 묶음을 가져올 때 한 장마다 걸리는 컴파일을 건너뛴다.
 * 타깃이 하나가 아니면 null을 돌려주고, 부른 쪽이 compileTarget으로 다시 만든다.
 * @param {Blob} blob  같은 카드의 이미지 (썸네일용)
 * @param {Uint8Array} mind
 */
export async function importTarget(blob, mind) {
  let list;
  try {
    list = new Compiler().importData(mind);
  } catch {
    return null;
  }
  if (list?.length !== 1) return null;
  const counts = countPoints(list[0]);
  if (!counts.points) return null;
  return { mind, thumb: await toThumb(await targetCanvas(blob)), ...counts };
}

// 특징점 개수로 본 "인식 잘 되는 이미지인가" 어림.
// 기준은 실측값: 잘 잡히는 사진·일러스트는 추적점 20~45 / 인식점 90~500,
// 글자 몇 개뿐인 단색 배경은 추적점 3~4 / 인식점 30 안팎.
// (바둑판 같은 반복 무늬는 점은 많아도 잘 안 잡히는데, 개수로는 걸러지지 않음)
export function rateTarget(points, features) {
  if (points < 10 || features < 50) return { level: 'low', text: '무늬·대비가 부족해서 잘 안 잡힐 수 있어요' };
  if (points < 18 || features < 80) return { level: 'ok', text: '인식은 되지만 무늬가 더 많으면 좋아요' };
  return { level: 'good', text: '인식하기 좋은 이미지예요' };
}

/**
 * 여러 .mind 를 하나로 합침. 타깃 번호는 넘긴 순서대로 이어 붙음.
 * @param {Array<ArrayBuffer|Uint8Array>} buffers
 * @returns {{ buffer: Uint8Array, counts: number[] }}  counts = 각 파일에 들어 있던 타깃 수
 */
export function mergeMinds(buffers) {
  const compiler = new Compiler();
  const all = [];
  const counts = [];
  for (const b of buffers) {
    const list = compiler.importData(b);
    counts.push(list.length);
    all.push(...list);
  }
  compiler.data = all;
  return { buffer: compiler.exportData(), counts };
}
