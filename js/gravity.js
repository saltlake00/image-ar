// 휴대폰 기울기 센서로 "위쪽" 방향을 카메라 좌표(x 오른쪽, y 위, z 화면 밖)로 알려 준다.
// 카드가 바닥에 누웠는지, 모니터처럼 서 있는지 가리는 데 쓴다.
// 센서가 없거나 막혀 있으면 null → 부르는 쪽이 카메라 위쪽(0,1,0)으로 대신한다.

let up = null;
let started = false;
const iOS = typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function';

function onMotion(e) {
  const g = e.accelerationIncludingGravity;
  if (!g || g.x == null) return;
  // Android는 위쪽(+), iOS는 아래쪽(+)으로 준다
  let x = g.x, y = g.y, z = g.z;
  if (iOS) { x = -x; y = -y; z = -z; }
  // 화면이 돌아가 있으면 기기 축을 화면 축으로 돌린다
  const a = ((screen.orientation?.angle ?? window.orientation ?? 0) * Math.PI) / 180;
  const sx = x * Math.cos(a) + y * Math.sin(a);
  const sy = -x * Math.sin(a) + y * Math.cos(a);
  const len = Math.hypot(sx, sy, z);
  if (len < 3) return;                       // 흔드는 중이면 버린다
  const n = [sx / len, sy / len, z / len];
  up = up ? up.map((v, i) => v * 0.8 + n[i] * 0.2) : n;
}

/** 버튼을 누른 직후(사용자 동작 안)에 부른다. iOS 권한 창이 여기서 뜬다. */
export async function startGravity() {
  if (started || typeof DeviceMotionEvent === 'undefined') return;
  started = true;
  try {
    if (iOS && (await DeviceMotionEvent.requestPermission()) !== 'granted') return;
  } catch { return; }
  window.addEventListener('devicemotion', onMotion);
}

/** 카메라 좌표의 위쪽 단위 벡터 [x,y,z], 모르면 null */
export const gravityUp = () => up;
