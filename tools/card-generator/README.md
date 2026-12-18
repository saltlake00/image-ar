# 키보 카드 생성기

이 폴더는 image-ar 프로젝트에 포함된 로컬 카드 생성기입니다. 원본 그림·배경·속성·태그와 한국어 이름을 연결하고 흰 프레임, 움직이는 광택, 별 장식, 선택 외곽선을 재구성합니다.

## 실행

프로젝트 루트에서 `npm run cards:studio`를 실행하고 `http://127.0.0.1:8141`을 엽니다. 포트가 사용 중이면 `npm run cards:studio -- --port 8142`처럼 바꿉니다.

`npm run cards:build`는 필요한 그림을 내장한 `private/card-generator/카드-재현-공방.html`을 만듭니다. 이 HTML은 서버 없이 브라우저에서 열 수 있습니다. 소스 파일을 수정한 뒤에는 빌드하거나 생성기 서버를 다시 시작합니다.

## 원본 묶음

원본은 Git에서 제외하는 `private/card-generator/data.json`에 둡니다. 새 PC에서는 기존 독립 공방 HTML을 가져옵니다.

```powershell
npm run cards:import -- "E:/가져온 폴더/카드-재현-공방.html"
npm run cards:build
```

생성기는 위키의 파일이나 외부 Python 경로를 사용하지 않습니다. 원본 이미지 파일은 각 PC에 따로 준비합니다. `private/card-generator/`와 `tools/`는 Cloudflare 정적 자산 배포에서 제외됩니다. 기존 계정 전용 카드 묶음의 동작은 그대로입니다.

## 구성

- `index.html`, `app.js`: 편집 화면과 상태 전환, 진영 8장, PNG 저장을 담당합니다.
- `renderer.js`, `effects.js`: 카드 합성과 WebGL 광택을 담당합니다.
- `arpack.js`: 「AR 카드 묶음」. 화면 설정을 양식으로 모델이 있는 키보마다 AR용 PNG(카드 바깥 여백·편성 버튼·선택 외곽선을 뺀 700×1073)와 `.mind`(MindAR 1.2.5, jsDelivr에서 불러옴, 앱과 같은 640px·흰 바탕)를 만듭니다.
- `build.mjs`, `import.mjs`, `serve.mjs`: 데이터 가져오기·독립 HTML 생성·로컬 실행을 담당합니다. `serve.mjs`는 `AZUR_MODELS`의 모델 목록(`/models/catalog.json`)·모델 파일을 내주고, 생성기가 보낸 묶음 파일을 `private/card-generator/ar-pack/`에만 씁니다(PUT, `X-Card-Generator` 머리말 필요, png·mind·json만).
- `pack.mjs`(`npm run cards:pack`, 확인만 `-- --check`): 묶음을 `private/`에 반영하고 옛 파일을 백업합니다.
- `../../test/card-generator.mjs`: 데이터 처리와 로컬 서버의 접근 범위를 검사합니다.

## AR 카드 묶음

1. `npm run cards:studio`로 열고 위 설정(그림·테두리·레벨·코스트·반짝)을 정합니다. 키보마다 이름·속성은 그 키보 것으로 바뀝니다. 이색 원본이 없는 키보는 일반 그림으로 만듭니다.
2. 「AR 묶음 만들기」를 누릅니다. 23장에 약 2분입니다. 인식 데이터를 만드는 동안 탭이 가려지면 멈췄다가 다시 띄우면 이어집니다.
3. `npm run cards:pack`으로 `private/`에 반영하고, 배포는 앱 README 「계정 전용 카드」 순서를 따릅니다.

독립 HTML(`cards:build`)에서는 모델 목록이 없어 묶음을 만들 수 없습니다. 「이 카드만 AR PNG 저장」은 독립 HTML에서도 됩니다.

## 확인 범위

앞선 렌더 검증에서 일반 249개·이색 251개가 통과했습니다. 전체 설정은 258행이며, 원본이 없는 설정은 대체하지 않고 표시합니다. 이색·반짝·별빛 상태에 흰 프레임을 자동 적용하는 조건과 전체 애니메이션은 첨부 화면을 기준으로 재구성한 부분이 있습니다. 게임의 실행 분기·코스트 공식까지 검증한 결과는 아닙니다. 계정의 보유 키보를 읽지 않습니다.

`npm run test:generator`로 프로젝트 통합 검사를 실행합니다(묶음 서버 경로·`cards:pack` 포함). 실물 폰 카메라로 새 카드가 인식되는지는 아직 확인하지 않았습니다.
