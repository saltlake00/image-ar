# image-ar

폰 카메라로 **이미지를 인식하면 그 위에 3D 모델, 이미지, 영상을 띄우는** 웹 AR입니다.
앱을 설치할 필요 없이 Chrome(갤럭시)이나 Safari(아이폰)에서 주소만 열면 동작합니다.

- 렌더링: [three.js](https://threejs.org) r160
- 이미지 인식: [MindAR](https://github.com/hiukim/mind-ar-js) 1.2.5
- 빌드 도구가 필요 없습니다. 정적 파일만 있으면 됩니다.

## 폴더 구조

```
index.html     AR 페이지 (폰에서 열 주소)
preview.html   PC 미리보기: 카메라 없이 크기와 위치 확인
js/config.js   ★ 타깃과 콘텐츠 설정은 여기서만 수정
js/content.js  모델, 이미지, 영상, 파인 공간(portal), 큐브 오브젝트 생성
js/camera.js   카메라 화각·해상도·초점 보정
js/capture.js  무음 촬영
js/main.js     AR 구동
js/preview.js  미리보기 구동
assets/        직접 쓰는 파일(targets.mind, glb, png, mp4)
```

## 샘플로 바로 해보기

기본 설정은 MindAR 공식 샘플 카드 이미지를 타깃으로 씁니다.

1. 아래 카드 이미지를 모니터에 띄우거나 인쇄합니다.
   https://cdn.jsdelivr.net/gh/hiukim/mind-ar-js@1.2.5/examples/image-tracking/assets/card-example/card.png
2. 폰에서 `index.html` 주소를 열고, **AR 시작**을 누른 뒤 카드를 비춥니다.
3. 주소 뒤에 붙이는 값에 따라 띄우는 콘텐츠가 바뀝니다.
   - `?demo=model`: 3D 모델 (기본값)
   - `?demo=image`: 이미지
   - `?demo=video`: 영상 (소리 있음)
   - `?demo=portal`: 이미지 안쪽이 액자 속 하얀 방처럼 파여 있고, 큐브가 밖으로 떠오름
   - `?demo=box`: 이미지가 상자 뚜껑처럼 열리고, 안에 모델이 들어 있음

> 샘플 `card.mind`는 카드 그림과 90° 돌아간 방향으로 컴파일되어 있어서
> `config.js`의 `TARGET_ROTATION`에 `0: 90`을 넣어 보정해 두었습니다.
> 직접 컴파일한 타깃은 보통 필요 없으니 이 항목을 지우세요.

## 파인 공간(portal) 효과

이미지 면에 **구멍 뚫린 투명 가림판**을 깊이값만 기록하도록 먼저 그리고, 그 아래(이미지 안쪽)에 방을 그립니다.
가림판은 색을 칠하지 않으므로 카메라 화면은 그대로 보이고, 방은 구멍을 통해서만 보입니다.
그래서 폰을 기울이면 실제로 파인 공간을 들여다보는 것처럼 벽이 보였다 가려졌다 합니다.

```js
{
  target: 0, type: 'portal', image: './assets/poster.png', depth: 0.8,
  wallColor: '#f2f2f2',                 // 안쪽 벽 색
  frame: true, frameWidth: 0.04,        // 액자 테두리 (false면 없음)
  lid: false, lidHinge: 'top',          // true면 이미지가 뚜껑처럼 열림
  inside: [                             // 안에 넣을 것 (바닥 중앙 기준)
    { type: 'cubes', count: 26, spread: [0.75, 0.6, 1.15] },
    { type: 'model', src: './assets/x.glb', size: 0.5 },
  ],
}
```

- `image`에는 **타깃 원본 이미지**를 넣습니다. 가로세로 비율을 계산하고 뚜껑 그림으로도 씁니다.
- `inside` 콘텐츠가 이미지 면보다 높이 올라오면 밖으로 튀어나와 보입니다.
- 입체감은 카메라 화각이 맞아야 자연스럽습니다(아래 `fov`).

## 내 콘텐츠로 바꾸기

1. **타깃 컴파일**: MindAR의 Image Target Compiler 페이지에 인식시킬 이미지를 올립니다.
   https://hiukim.github.io/mind-ar-js-doc/tools/compile
   - 여러 장을 한꺼번에 올리면 올린 순서대로 타깃 0, 1, 2…가 됩니다.
   - 받은 `targets.mind` 파일을 `assets/`에 넣습니다.
   - 무늬가 많고 대비가 강한 이미지일수록 잘 인식됩니다. 단색 위주이거나 반복 패턴이 많은 이미지는 피하세요.
2. 모델(glb), 이미지, 영상을 `assets/`에 넣습니다.
3. `js/config.js`에서 `TARGETS_SRC`, `TARGET_IMAGES`, `CONTENTS`를 수정합니다. 예시가 주석으로 들어 있습니다.
4. `preview.html`에서 크기와 위치를 확인한 뒤 폰에서 테스트합니다.

## 실행

### PC에서 (미리보기, 화면 확인용)

```powershell
python -m http.server 8000
```
→ http://localhost:8000/preview.html

PC에 웹캠이 있으면 http://localhost:8000/ 에서 AR도 바로 시험해 볼 수 있습니다.

### 폰에서

폰 카메라는 **HTTPS 주소에서만** 켜집니다. 방법은 둘 중 하나입니다.

- **GitHub Pages (추천)**: 레포를 GitHub에 올리고 Settings → Pages → Branch `main` / root로 설정하면
  `https://<아이디>.github.io/image-ar/` 주소가 생깁니다.
- **같은 와이파이에서 빠르게 테스트**: PC에서 위 서버를 켠 상태로, 폰 Chrome 주소창에 `chrome://flags`를 열고
  *Insecure origins treated as secure* 항목에 `http://<PC의 IP>:8000`을 넣고 Enabled로 바꾼 뒤 재시작합니다.
  PC의 IP는 `ipconfig`로 확인합니다. Windows 방화벽에서 Python 접속을 허용해야 할 수 있습니다.

## 사진 촬영 (무음)

AR 화면 아래의 흰 원 버튼을 누르면 카메라 영상과 AR 콘텐츠를 합친 사진이 만들어집니다.
**저장**, **공유**, 또는 사진을 길게 눌러서 보관할 수 있습니다.

국내 폰은 카메라가 켜진 상태에서 OS 화면 캡처를 하면 촬영음이 강제로 납니다.
이 버튼은 페이지가 직접 이미지를 합성하므로 촬영음이 나지 않습니다.

## 조정 팁

### 트래킹 보정은 주소에서 바로 시험

`config.js`를 고치지 않아도 주소 뒤에 값을 붙여서 폰에서 바로 비교해 볼 수 있습니다.
마음에 드는 값을 찾으면 `config.js`의 기본값으로 옮기세요.

```
https://saltlake00.github.io/image-ar/?cf=0.001&beta=1000      (기본값)
https://saltlake00.github.io/image-ar/?cf=0.0003&beta=3000     (덜 떨리고, 빠르게 따라옴)
```

| 증상 | 해결 |
|---|---|
| 멈춰 있을 때 모델이 떨린다 | `cf`를 낮춤 (0.001 → 0.0003 → 0.0001) |
| 움직이면 늦게 따라온다 | `beta`를 높임 (1000 → 3000 → 10000) |
| 잠깐 가려지면 바로 사라진다 | `miss`를 높임 (기본 5) |
| 인식되자마자 튀어나오는 게 불안정하다 | `warmup`을 높임 (기본 5) |
| 모니터에 띄운 타깃이 잘 안 잡힌다 | 인쇄해서 평평하게 두기, 모니터 반사·모아레 피하기, 밝은 곳에서 |
| 비스듬히 보면 파인 공간·모델이 어색하다 | `fov`(카메라 화각) 조절. 기본 65, MindAR 원래값 45 (`?fov=60`, `?fov=70`) |
| 멀리서 잘 안 잡힌다 / 작은 타깃 | `res`를 올림 (`?res=720`, `?res=1080`). 처리량이 늘어 느려질 수 있음 |
| 콘텐츠가 옆으로 눕고 크기가 안 맞는다 | 타깃이 90° 돌아간 채 컴파일된 경우 → `TARGET_ROTATION`에 90 또는 -90 |

### 트래킹 성능을 올리는 순서

1. **타깃 이미지**가 가장 큰 영향을 줍니다. 무늬가 고르게 많고 대비가 강해야 하며, 컴파일러에서 특징점이
   이미지 전체에 고르게 찍히는지 확인합니다. 무광 종이에 인쇄하고, 너무 작게(10cm 미만) 뽑지 않습니다.
2. **환경**: 밝고 그림자·반사가 없는 곳. 모니터에 띄우면 반사와 화면 무늬(모아레) 때문에 정확도가 떨어집니다.
3. **카메라 화각(`fov`)**: 실제 폰 화각과 맞아야 기울였을 때 3D가 이미지에 붙어 있습니다.
4. **해상도(`res`)**: 멀리서·작게 비출 때만 올리세요. 가까이서 쓰면 기본값이 더 가볍고 빠릅니다.
5. **보정값(`cf`, `beta`)**: 떨림과 지연 사이의 균형. 위 표 참고.
| 모델이 누워 있다 | 해당 항목에 `upright: false` 또는 `rotation` 조정 |
| 영상 소리가 안 난다 | `sound: true` 확인. 반드시 AR 시작 버튼으로 시작해야 함 |
| 로딩이 느리다 | glb는 Draco/텍스처 압축, 영상은 720p 이하·수 MB로 |
