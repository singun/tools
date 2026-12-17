# Tools

브라우저에서 서버 통신 없이 바로 동작하는 정적 웹 유틸리티 모음입니다.

- **배포 URL**: https://singun.github.io/tools/
- **Wi-Fi QR 디코더**: https://singun.github.io/tools/qr/

---

## 포함된 도구

### Wi-Fi QR 디코더 (`/qr/`)

카페·매장 등에서 제공하는 Wi-Fi QR 코드를 카메라로 스캔하거나 이미지(HEIC 포함)로 업로드해 네트워크 이름(SSID)과 비밀번호를 추출·복사할 수 있는 100% 클라이언트 사이드 웹 앱입니다.

#### 주요 기능
- **3가지 입력 방식**
  - **카메라 스캔** (`getUserMedia`): 후면 카메라 우선 선택, 다중 카메라 전환, 플래시(torch) 지원 기기 제어, 자동 프레임 리사이즈 및 인식 시 자동 정지
  - **이미지 업로드**: 파일 선택, 드래그 앤 드롭, 클립보드 스크린샷 붙여넣기(`Cmd/Ctrl + V`), 모바일 사진 촬영 지원
  - **원문 직접 입력**: `WIFI:T:...;S:...;P:...;H:...;;` 문자열 직접 파싱 및 예시 불러오기
- **Wi-Fi URI 표준 파싱 (`qr/wifi-parser.js`)**
  - `WIFI:` 스키마 필드(`T`, `S`, `P`, `H` 및 확장 필드) 분리
  - 백슬래시 이스케이프(`\\`, `\;`, `\:`, `\,`, `\"`) 및 비표준 콜론 포함 비밀번호 복원
  - 일반 QR(URL/텍스트) 인식 시 `http:` / `https:` 프로토콜만 안전하게 링크 열기 허용
- **보안 및 편의성**
  - 모든 이미지·카메라·비밀번호 처리는 브라우저 내부에서만 수행 (외부 서버 전송 없음)
  - 비밀번호 기본 마스킹 및 보기/숨기기 토글, 원클릭 복사 버튼 피드백
  - 라이트/다크 테마 전환 (`localStorage` 저장)

---

## 프로젝트 구조

```text
tools/
├── .nojekyll                   # GitHub Pages Jekyll 빌드 비활성화
├── index.html                  # 도구 목록 랜딩 페이지 (/tools/)
├── README.md                   # 프로젝트 및 구현 기록 문서
└── qr/
    ├── index.html              # Wi-Fi QR 디코더 UI
    ├── styles.css              # 라이트/다크 테마 및 반응형 스타일
    ├── app.js                  # 카메라, 이미지/HEIC 처리, UI 상태 제어
    ├── wifi-parser.js          # WIFI: 페이로드 파서 (브라우저/Node 공용)
    └── vendor/
        ├── jsQR.js             # 순수 JS QR 디코더 (v1.4.0)
        └── libheif-bundle.js   # WASM 내장 HEIC/HEIF 디코더 (libheif-js v1.23.7)
```

---

## 주요 기술적 의사결정 및 트러블슈팅

### 1. `BarcodeDetector` 대신 `jsQR` 단일 엔진 선택
- 브라우저 표준 `BarcodeDetector` API는 OS 네이티브 비전 API에 의존하므로 Android/macOS Chrome 등에서는 지원되지만, **iOS/macOS Safari 및 Firefox에서는 기본 지원되지 않습니다.**
- iPhone Safari 환경에서도 동일한 동작을 보장하기 위해 빌드 없는 순수 클라이언트 JS 엔진(`jsQR`)을 로컬 번들링해 사용했습니다. (CDN 장애 및 오프라인/제한된 네트워크 영향 최소화)

### 2. 비-Safari 브라우저의 iPhone `HEIC` 이미지 지원
- MacBook Chrome 등 Chromium 기반 브라우저는 `.heic` / `.heif` 이미지를 기본 `<img>` 태그로 디코딩하지 못합니다.
- 초기에는 구형 `heic2any`를 검토했으나 최신 iOS 촬영 HEIC 컨테이너에서 변환 실패가 발생해 **`libheif-js` v1.23.7 (`libheif-bundle.js`)**로 교체했습니다.
- **지연 로딩(Lazy Loading)**: 일반 PNG/JPG 업로드나 네이티브 HEIC 디코딩이 가능한 Safari에서는 `1.9MB` 번들을 내려받지 않고, 네이티브 `<img>` 로딩이 실패한 HEIC 파일에만 `ensureLibheif()`로 동적 로드해 캔버스 변환 후 디코딩합니다.

### 3. iOS Safari 고해상도 이미지 다운스케일링 및 조명 편차 대응
- 12MP(`3024×4032`) 등 고해상도 사진에서 QR 영역이 작거나 카페 조명이 어두운 경우, 한 번에 작은 캔버스로 축소하면 WebKit(`drawImage`)과 Chrome(Skia)의 보간 품질 차이로 인식률이 달라질 수 있습니다.
- 이를 해결하기 위해 `qr/app.js`에 다음 보완 로직을 적용했습니다:
  - **단계적 0.5배 축소 (`drawStepDownscaled`)**: 목표 크기의 2배 이상인 이미지는 절반씩 단계적으로 축소 (`imageSmoothingQuality = 'high'`)
  - **다중 스케일 + Quiet Zone 패딩**: `[1000, 800, 1200, 640, 1600, 2200]` 스케일과 `24px` 흰색 여백을 적용해 꽉 찬 크롭 이미지도 안정적으로 인식
  - **그레이스케일 대비 보정 재시도 (`boostGrayscaleContrast`)**: 1차 탐색 실패 시 휘도(min-max) 스트레칭 후 재스캔
  - 동일 파일 재선택 시 `change` 이벤트 누락 방지를 위해 `fileInput.value = ''` 초기화

### 4. GitHub Pages 배포 분리 (`singun/tools`)
- GitHub Free 계정에서는 Private 저장소의 GitHub Pages 빌드가 제한되므로, 별도의 Public 저장소 `singun/tools`를 구성해 `https://singun.github.io/tools/qr/` 주소로 배포했습니다.
- 루트에 `.nojekyll`을 배치해 불필요한 Jekyll 빌드 단계를 생략하고 정적 파일을 즉시 서빙합니다.

---

## 로컬 실행 및 검증

### 로컬 정적 서버 실행
카메라 API(`getUserMedia`) 테스트를 위해 `localhost` 또는 `HTTPS` 환경에서 실행해야 합니다.

```bash
git clone https://github.com/singun/tools.git
cd tools
python3 -m http.server 8000 --bind 127.0.0.1
```

브라우저에서 `http://127.0.0.1:8000/qr/` 또는 `http://127.0.0.1:8000/` 접속

### 문법 및 파서 확인
```bash
node --check qr/app.js
node --check qr/wifi-parser.js
```

---

## 브라우저 제약사항 안내
- 웹 브라우저는 보안 샌드박스 정책상 QR을 읽은 뒤 **OS의 Wi-Fi 연결을 직접 자동으로 실행할 수 없습니다.**
- 따라서 본 도구는 QR 코드에서 SSID와 비밀번호를 추출·표시하고, 원클릭 복사로 기기 Wi-Fi 설정에 붙여넣기 위한 보조 유틸리티로 동작합니다.
