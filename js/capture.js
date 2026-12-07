// 무음 촬영·녹화: OS 화면 캡처 대신, 카메라 영상 + AR 렌더 결과를 페이지가 직접 합성
// (OS 캡처가 아니므로 국내 폰의 강제 촬영음이 나지 않음)

// 사진·영상 왼쪽 아래에 붙이는 카드 정보 띠. stamp = { tag, title, sub } (없으면 그리지 않음)
const STAMP_FONT = '"Pretendard Variable", Pretendard, system-ui, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
function drawStamp(ctx, w, h, stamp) {
  if (!stamp?.title) return;
  const u = Math.min(w, h) / 390;              // 폰 세로 화면 폭 390px 기준 크기
  const pad = 14 * u, x = 16 * u;
  const lines = [
    stamp.tag && { text: stamp.tag, size: 11.5 * u, weight: 800, holo: true },
    { text: stamp.title, size: 19 * u, weight: 800 },
    stamp.sub && { text: stamp.sub, size: 12.5 * u, weight: 600, color: 'rgba(255,255,255,.75)' },
  ].filter(Boolean);
  let bw = 0;
  for (const l of lines) {
    ctx.font = `${l.weight} ${l.size}px ${STAMP_FONT}`;
    bw = Math.max(bw, ctx.measureText(l.text).width);
  }
  const lh = (l) => l.size * 1.35;
  const bh = lines.reduce((s, l) => s + lh(l), 0) + pad * 1.6;
  bw = Math.min(bw + pad * 2, w - x * 2);
  const y = h - bh - 128 * u;                  // 촬영 버튼 위쪽
  ctx.save();
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, bw, bh, 14 * u); else ctx.rect(x, y, bw, bh);
  ctx.fillStyle = 'rgba(12, 11, 20, .62)';
  ctx.fill();
  const holo = ctx.createLinearGradient(x, y, x + bw, y + bh);
  [['#8ef3ff', 0], ['#b9a7ff', 0.38], ['#ffb1e1', 0.7], ['#ffe7a3', 1]].forEach(([col, at]) => holo.addColorStop(at, col));
  ctx.lineWidth = 1.5 * u;
  ctx.strokeStyle = holo;
  ctx.stroke();
  ctx.textBaseline = 'top';
  let ty = y + pad * 0.8;
  for (const l of lines) {
    ctx.font = `${l.weight} ${l.size}px ${STAMP_FONT}`;
    ctx.fillStyle = l.holo ? holo : l.color ?? '#fff';
    ctx.fillText(l.text, x + pad, ty, bw - pad * 2);
    ty += lh(l);
  }
  ctx.restore();
}

// 카메라 영상과 3D 캔버스를 화면에 보이는 그대로 ctx 에 그림 (좌표 단위 = CSS px)
function composite(ctx, container, w, h, stamp = null) {
  const video = container.querySelector('video');
  if (video && video.videoWidth) {
    // MindAR가 화면을 꽉 채우도록 잡아둔 위치·크기 그대로
    const left = parseFloat(video.style.left) || 0;
    const top = parseFloat(video.style.top) || 0;
    const vw = parseFloat(video.style.width) || w;
    const vh = parseFloat(video.style.height) || h;
    ctx.drawImage(video, left, top, vw, vh);
  }
  for (const canvas of container.querySelectorAll('canvas')) {
    ctx.drawImage(canvas, 0, 0, w, h);
  }
  drawStamp(ctx, w, h, typeof stamp === 'function' ? stamp() : stamp);
}

/**
 * 사진 한 장
 * @param {HTMLElement} container  MindAR 컨테이너 (video + canvas 가 들어 있음)
 * @param {() => void} renderNow   합성 직전에 3D 화면을 한 번 그려주는 함수
 *                                 (렌더 직후 같은 작업 안에서 복사해야 캔버스가 비어 있지 않음)
 * @param {object|(() => object)|null} stamp  왼쪽 아래 카드 정보 띠 { tag, title, sub }
 * @returns {Promise<Blob>}
 */
export async function captureFrame(container, renderNow, stamp = null) {
  const w = container.clientWidth;
  const h = container.clientHeight;
  // 2배까지만: 카메라 영상(보통 640×480~1280×720)보다 크게 뽑아 봐야 선명해지지 않고 저장만 느려짐
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  const out = document.createElement('canvas');
  out.width = Math.round(w * dpr);
  out.height = Math.round(h * dpr);
  const ctx = out.getContext('2d');
  ctx.scale(dpr, dpr);
  renderNow();
  composite(ctx, container, w, h, stamp);

  return new Promise((resolve, reject) =>
    out.toBlob((b) => (b ? resolve(b) : reject(new Error('이미지 생성 실패'))), 'image/jpeg', 0.92));
}

// ── 녹화 ──
const MIME_CANDIDATES = ['video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
function pickMime() {
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) return null;
  return MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m)) ?? null;
}
export const canRecord = () => pickMime() !== null;

// 콘텐츠 영상의 소리를 녹화에 넣기 위한 오디오 연결 (영상 요소마다 한 번만 만들 수 있음)
let audioCtx = null;
const sources = new WeakMap();
function audioTracksFor(elements) {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC || !elements.length) return { tracks: [], release() {} };
  try {
    audioCtx ??= new AC();
    audioCtx.resume?.();
    const dest = audioCtx.createMediaStreamDestination();
    const used = [];
    for (const el of elements) {
      let src = sources.get(el);
      if (!src) {
        src = audioCtx.createMediaElementSource(el);
        src.connect(audioCtx.destination);       // 스피커로도 계속 들리게
        sources.set(el, src);
      }
      src.connect(dest);
      used.push(src);
    }
    return {
      tracks: dest.stream.getAudioTracks(),
      release() { used.forEach((s) => { try { s.disconnect(dest); } catch { /* 이미 끊김 */ } }); },
    };
  } catch (e) {
    console.warn('녹화에 소리를 넣지 못했습니다:', e);
    return { tracks: [], release() {} };
  }
}

/**
 * 녹화기. 만들자마자 녹화가 시작되고, 렌더 루프에서 매 프레임 draw() 를 불러 줘야 함.
 * @param {HTMLElement} container
 * @param {HTMLMediaElement[]} audioElements  소리를 함께 담을 콘텐츠 영상들
 * @returns {{ draw(): void, stop(): Promise<{ blob: Blob, ext: string }> }}
 */
export function startRecording(container, audioElements = [], stamp = null) {
  const mime = pickMime();
  if (!mime) throw new Error('이 브라우저는 녹화를 지원하지 않습니다.');

  const w = container.clientWidth;
  const h = container.clientHeight;
  // 긴 변 1280px 까지만: 그 이상은 폰에서 인코딩이 버거워 AR이 끊김
  const k = Math.min(window.devicePixelRatio || 1, 1280 / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round((w * k) / 2) * 2;     // 인코더는 짝수 크기만 받음
  canvas.height = Math.round((h * k) / 2) * 2;
  const ctx = canvas.getContext('2d');
  ctx.scale(canvas.width / w, canvas.height / h);

  const stream = canvas.captureStream(30);
  const audio = audioTracksFor(audioElements);
  audio.tracks.forEach((t) => stream.addTrack(t));

  const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
  const chunks = [];
  recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  recorder.start();

  return {
    draw() {
      if (recorder.state === 'recording') composite(ctx, container, w, h, stamp);
    },
    stop() {
      return new Promise((resolve, reject) => {
        recorder.onstop = () => {
          audio.release();
          stream.getTracks().forEach((t) => t.stop());
          const type = mime.split(';').at(0);
          const blob = new Blob(chunks, { type });
          if (blob.size) resolve({ blob, ext: type === 'video/mp4' ? 'mp4' : 'webm' });
          else reject(new Error('녹화된 내용이 없습니다.'));
        };
        recorder.onerror = (e) => reject(e.error ?? new Error('녹화 실패'));
        if (recorder.state !== 'inactive') recorder.stop();
        else recorder.onstop();
      });
    },
  };
}

export function fileName(ext = 'jpg') {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `AR_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.${ext}`;
}
