// AR 세션: 카드 목록을 받아 MindAR 를 띄우고, 끝낼 때 깨끗이 정리
import * as THREE from 'three';
import { MindARThree } from 'mindar-image-three';
import { BUILTIN } from './config.js';
import { setCameraTuning, applyFov, lastCameraError } from './camera.js';
import { createContent } from './content.js';
import { mergeMinds } from './compile.js';
import { packMind } from './pack.js';
import { startGravity, gravityUp } from './gravity.js';

const DEG = Math.PI / 180;

/**
 * 타깃 파일 준비. 사용자 카드가 없으면 기본 .mind 를 그대로 쓰고,
 * 있으면 기본 .mind 뒤에 사용자 카드의 타깃을 이어 붙여 하나로 만든다.
 * @returns {Promise<{ src: string, targets: number[], revoke(): void }>}  targets = entries 순서대로의 타깃 번호
 */
async function prepareTargets(entries) {
  const user = entries.filter((e) => !e.card.builtin);
  const hasBuiltin = entries.some((e) => e.card.builtin);

  if (!user.length) {
    return { src: BUILTIN.mind, targets: entries.map((e) => e.card.target), revoke() {} };
  }

  const buffers = [];
  let offset = 0;
  if (hasBuiltin) {
    const res = await fetch(BUILTIN.mind);
    if (!res.ok) throw new Error('기본 카드 데이터를 내려받지 못했습니다.');
    buffers.push(await res.arrayBuffer());
  }
  // 계정 전용 카드는 인식 데이터를 서버에서 받아 온다
  buffers.push(...await Promise.all(user.map((e) => (e.card.pack ? packMind(e.card) : e.card.record.mind))));
  const { buffer, counts } = mergeMinds(buffers);
  if (hasBuiltin) offset = counts.at(0);

  let n = 0;
  const targets = entries.map((e) => (e.card.builtin ? e.card.target : offset + n++));
  const src = URL.createObjectURL(new Blob([buffer]));
  return { src, targets, revoke: () => URL.revokeObjectURL(src) };
}

/**
 * @param {object} opt
 * @param {HTMLElement} opt.container
 * @param {Array<{ card: object, contents: object[] }>} opt.entries   카드와 그 카드에 띄울 콘텐츠 설정
 * @param {object} opt.tracking   config.js trackingFor() 결과
 * @param {object} opt.camera     config.js cameraFor() 결과
 * @param {(card: object|null) => void} opt.onTarget   인식된 카드가 바뀔 때 (없으면 null)
 * @param {(text: string) => void} opt.onStage         준비 단계 안내 문구
 * @param {() => void} opt.onCameraChange              카메라 영상 크기가 바뀜(화면 회전) → 세션을 다시 띄워야 함
 */
export async function startSession({
  container, entries, tracking, camera,
  onTarget = () => {}, onStage = () => {}, onCameraChange = () => {},
}) {
  // 1) 콘텐츠를 먼저 만들고 prime() — 사용자 터치 직후여야 소리 있는 영상 재생이 허용됨
  const states = entries.map((e) => ({
    card: e.card,
    items: e.contents.map((cfg) => createContent(cfg)),
    justFound: false,
    outliers: 0,
    pop: 1,
    scale: new THREE.Vector3(1, 1, 1),
  }));
  const contents = states.flatMap((s) => s.items);
  contents.forEach((c) => c.prime());

  let mindar = null;
  let targetsInfo = null;
  const cleanup = () => {
    contents.forEach((c) => { c.onLost(); c.dispose(); });
    if (mindar) {
      mindar.renderer.setAnimationLoop(null);
      try { mindar.stop(); } catch { /* 시작 전에 실패한 경우 */ }
      mindar.video = null;                       // MindAR가 남겨 둔 resize 리스너가 더는 일하지 않게
      mindar.renderer.dispose();
      mindar.renderer.forceContextLoss();
    }
    container.replaceChildren();
    targetsInfo?.revoke();
  };

  try {
    startGravity();                              // 버튼 누른 직후라 iOS 권한 창을 띄울 수 있다
    onStage('카드 준비 중…');
    targetsInfo = await prepareTargets(entries);

    container.replaceChildren();
    setCameraTuning(camera);
    mindar = new MindARThree({
      container,
      imageTargetSrc: targetsInfo.src,
      maxTrack: 1,
      uiLoading: 'no', uiScanning: 'no', uiError: 'no',
      filterMinCF: tracking.filterMinCF,
      filterBeta: tracking.filterBeta,
      warmupTolerance: tracking.warmupTolerance,
      missTolerance: tracking.missTolerance,
    });
    applyFov(mindar, camera.fov);

    const { renderer, scene, camera: cam } = mindar;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));   // 3배율 폰에서 과한 부하 방지
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x666666, 2.5));
    const sun = new THREE.DirectionalLight(0xffffff, 1.5);
    sun.position.set(0.5, 1, 2);
    scene.add(sun);

    // 2) 타깃별 앵커. 콘텐츠는 MindAR 앵커에 직접 붙이지 않고, 앵커 자세를 매 프레임
    //    부드럽게 따라가는 별도 그룹(smooth)에 붙인다 → 인식 주기와 화면 주사율 차이로 끊겨 보이지 않음
    states.forEach((st, i) => {
      st.anchor = mindar.addAnchor(targetsInfo.targets.at(i));
      st.smooth = new THREE.Group();
      st.smooth.visible = false;
      scene.add(st.smooth);
      // holder: 타깃 방향 보정(회전·크기)을 한 곳에서 처리
      st.holder = new THREE.Group();
      st.holder.rotation.z = st.card.rotation * DEG;
      st.smooth.add(st.holder);
      // orient: 카드가 서 있으면(모니터·벽) 모델을 중력 방향으로 세운다. 누워 있으면 그대로
      st.orient = new THREE.Group();
      st.standing = false;
      st.holder.add(st.orient);
      st.items.forEach((c) => (c.fixed ? st.holder : st.orient).add(c.object));

      st.anchor.onTargetFound = () => {
        st.justFound = true;
        st.items.forEach((c) => c.onFound());
        onTarget(st.card);
      };
      st.anchor.onTargetLost = () => {
        st.smooth.visible = false;
        st.items.forEach((c) => c.onLost());
        onTarget(null);
      };
    });

    onStage('카메라 켜는 중…');
    try {
      await startGuarded(mindar);
    } catch (e) {
      console.error(e, lastCameraError());
      throw new Error(startErrorMessage(e));
    }

    // MindAR 좌표의 1 = .mind 에 저장된 이미지의 가로폭. 90° 돌아간 타깃이면
    // 실제 이미지 가로폭은 저장된 세로폭이므로 그 비율만큼 줄여 "가로폭 = 1" 규칙을 맞춤
    const dims = mindar.controller?.markerDimensions;
    states.forEach((st, i) => {
      const d = dims?.at(targetsInfo.targets.at(i));
      if (d && Math.abs(st.card.rotation) % 180 === 90) st.holder.scale.setScalar(d.at(1) / d.at(0));
    });

    // 화면이 돌아가면 카메라 영상의 가로세로가 바뀐다. MindAR는 시작할 때 크기로 고정되므로 알려서 다시 띄우게 함
    const video = mindar.video;
    const size = `${video.videoWidth}x${video.videoHeight}`;
    video.addEventListener('resize', () => {
      if (video.videoWidth && `${video.videoWidth}x${video.videoHeight}` !== size) onCameraChange();
    });

    // 3) 렌더 루프
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const follow = tracking.follow;
    const upCam = new THREE.Vector3();
    const upLocal = new THREE.Vector3();
    const want = new THREE.Quaternion();
    const basis = new THREE.Matrix4();
    const ex = new THREE.Vector3(), ey = new THREE.Vector3(0, 0, -1), ez = new THREE.Vector3();
    // 카드 위 좌표로 본 "위쪽"에 맞춰 orient 목표 회전을 정한다
    const orientFor = (st, qa) => {
      const g = gravityUp();
      if (g) upCam.set(g[0], g[1], g[2]); else upCam.set(0, 1, 0);
      upLocal.copy(upCam).applyQuaternion(qa.clone().invert());    // 앵커(카드) 좌표로
      upLocal.applyAxisAngle(ez.set(0, 0, 1), -st.card.rotation * DEG); // holder 좌표로
      const n = Math.abs(upLocal.z);
      if (st.standing ? n > 0.75 : n < 0.55) st.standing = !st.standing; // 경계에서 깜빡이지 않게
      if (!st.standing) return want.identity();
      // 모델 위(원래 holder Z) → 카드 면 위 방향의 "위", 모델 앞(원래 -Y) → 카드 바깥(+Z)
      ez.set(upLocal.x, upLocal.y, 0).normalize();
      ex.set(ez.y, -ez.x, 0);
      return want.setFromRotationMatrix(basis.makeBasis(ex, ey, ez));
    };
    const clock = new THREE.Clock();
    let afterRender = null;

    const step = (dt) => {
      for (const st of states) {
        if (!st.anchor.group.visible) continue;
        st.anchor.group.matrix.decompose(p, q, s);
        // 한두 프레임만 크게 튀는 값은 버린다 (모니터 반사·흐림에서 잘못 맞춘 자세)
        if (!st.justFound && st.smooth.visible) {
          const jump = p.distanceTo(st.smooth.position) > 0.35 * st.scale.x   // 카드 폭의 35%
            || q.angleTo(st.smooth.quaternion) > 0.5;
          if (jump && ++st.outliers < 4) continue;
        }
        st.outliers = 0;
        orientFor(st, q);
        if (st.justFound) st.orient.quaternion.copy(want);
        else st.orient.quaternion.slerp(want, 1 - Math.exp(-8 * dt));
        if (st.justFound || !follow) {
          st.smooth.position.copy(p);
          st.smooth.quaternion.copy(q);
          st.scale.copy(s);
          if (st.justFound) st.pop = 0;
          st.justFound = false;
        } else {
          const a = 1 - Math.exp(-follow * dt);
          st.smooth.position.lerp(p, a);
          st.smooth.quaternion.slerp(q, a);
          st.scale.lerp(s, a);
        }
        // 인식 순간 살짝 커지며 나타남
        st.pop = Math.min(1, st.pop + dt / 0.3);
        st.smooth.scale.copy(st.scale).multiplyScalar(0.9 + 0.1 * easeOut(st.pop));
        st.smooth.visible = true;
      }
      contents.forEach((c) => c.update(dt));
    };
    const renderNow = () => renderer.render(scene, cam);

    renderer.setAnimationLoop(() => {
      step(Math.min(clock.getDelta(), 0.1));
      renderNow();
      afterRender?.();
    });

    const session = {
      container,
      renderNow,
      /** 소리가 나는 콘텐츠 영상들 (녹화 오디오용) */
      media: contents.flatMap((c) => c.media),
      /** 매 프레임 렌더 직후 호출될 함수 (녹화용). null 로 해제 */
      setAfterRender(fn) { afterRender = fn; },
      pause() { contents.forEach((c) => c.onLost()); },
      stop: cleanup,
    };
    if (new URLSearchParams(location.search).has('debug')) window.__ar = { mindar, scene, camera: cam, renderer, states, THREE };
    return session;
  } catch (e) {
    cleanup();
    throw e;
  }
}

const easeOut = (x) => 1 - Math.pow(1 - x, 3);

// MindAR 의 start() 는 안쪽에서 오류가 나면 끝나지도 실패하지도 않고 멈춰 버린다.
// 그래서 처리되지 않은 오류와 제한 시간을 함께 지켜보다가, 그런 경우 실패로 돌려준다.
function startGuarded(mindar, timeoutMs = 40000) {
  return new Promise((resolve, reject) => {
    const done = (fn, value) => {
      clearTimeout(timer);
      removeEventListener('unhandledrejection', onRejection);
      fn(value);
    };
    // MindAR 안에서 난 오류만 실패로 본다 (무관한 오류 때문에 멀쩡한 시작을 끊지 않도록)
    const onRejection = (e) => {
      if (/mind-ar|controller-/.test(String(e.reason?.stack ?? ''))) done(reject, e.reason);
    };
    const timer = setTimeout(() => done(reject, new Error('AR 시작 시간 초과')), timeoutMs);
    addEventListener('unhandledrejection', onRejection);
    mindar.start().then(() => done(resolve), (e) => done(reject, e));
  });
}

// 시작 실패 원인을 사용자가 조치할 수 있는 말로
function startErrorMessage(e) {
  if (!window.isSecureContext) return 'HTTPS 주소가 아니라서 카메라를 켤 수 없습니다.';
  if (!navigator.mediaDevices?.getUserMedia) return '이 브라우저는 카메라를 지원하지 않습니다. Chrome이나 Safari에서 열어 주세요.';
  const name = lastCameraError()?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return '카메라 권한이 꺼져 있어요. 주소창의 사이트 설정에서 카메라를 허용한 뒤 다시 시도해 주세요.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return '사용할 수 있는 카메라를 찾지 못했어요.';
  if (name === 'NotReadableError' || name === 'AbortError') return '다른 앱이 카메라를 쓰고 있어요. 그 앱을 닫고 다시 시도해 주세요.';
  if (name) return `카메라를 시작하지 못했습니다. (${name})`;
  return `AR을 시작하지 못했습니다. (${e?.message || e?.name || '알 수 없는 오류'})`;
}
