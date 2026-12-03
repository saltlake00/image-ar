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
js/content.js  모델, 이미지, 영상 오브젝트 생성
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
| 모델이 누워 있다 | 해당 항목에 `upright: false` 또는 `rotation` 조정 |
| 영상 소리가 안 난다 | `sound: true` 확인. 반드시 AR 시작 버튼으로 시작해야 함 |
| 로딩이 느리다 | glb는 Draco/텍스처 압축, 영상은 720p 이하·수 MB로 |
