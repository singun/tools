/**
 * Wi-Fi QR 디코더 메인 애플리케이션
 * - 순수 클라이언트 JS(jsQR)로 카메라, 이미지 업로드/붙여넣기, 원문 입력을 모두 처리합니다.
 */
(function () {
  'use strict';

  const { parseQrPayload } = window.WifiQrParser;

  // DOM 요소 참조
  const btnTheme = document.getElementById('btn-theme');
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  const tabButtons = Array.from(document.querySelectorAll('.seg-btn'));
  const tabPanels = {
    camera: document.getElementById('panel-camera'),
    image: document.getElementById('panel-image'),
    raw: document.getElementById('panel-raw'),
  };

  // 카메라 요소
  const cameraStage = document.getElementById('camera-stage');
  const videoEl = document.getElementById('camera-video');
  const cameraOverlay = document.getElementById('camera-overlay');
  const cameraPlaceholder = document.getElementById('camera-placeholder');
  const btnCameraToggle = document.getElementById('btn-camera-toggle');
  const btnTorch = document.getElementById('btn-torch');
  const cameraSelect = document.getElementById('camera-select');
  const cameraErrorEl = document.getElementById('camera-error');

  // 이미지 업로드 요소
  const dropzone = document.getElementById('dropzone');
  const fileInput = document.getElementById('file-input');
  const imagePreviewWrap = document.getElementById('image-preview-wrap');
  const imagePreview = document.getElementById('image-preview');
  const btnClearImage = document.getElementById('btn-clear-image');
  const imageErrorEl = document.getElementById('image-error');

  // 원문 입력 요소
  const rawInput = document.getElementById('raw-input');
  const btnParseRaw = document.getElementById('btn-parse-raw');
  const btnSampleRaw = document.getElementById('btn-sample-raw');

  // 결과 영역 요소
  const resultSection = document.getElementById('result-section');
  const wifiResult = document.getElementById('wifi-result');
  const genericResult = document.getElementById('generic-result');
  const badgeSecurity = document.getElementById('badge-security');
  const badgeHidden = document.getElementById('badge-hidden');
  const valueSsid = document.getElementById('value-ssid');
  const valuePassword = document.getElementById('value-password');
  const extraFieldsRow = document.getElementById('extra-fields-row');
  const valueExtras = document.getElementById('value-extras');
  const btnCopySsid = document.getElementById('btn-copy-ssid');
  const btnTogglePw = document.getElementById('btn-toggle-pw');
  const btnCopyPw = document.getElementById('btn-copy-pw');
  const valueGeneric = document.getElementById('value-generic');
  const btnCopyGeneric = document.getElementById('btn-copy-generic');
  const btnOpenUrl = document.getElementById('btn-open-url');
  const valueRawPayload = document.getElementById('value-raw-payload');
  const btnResetResult = document.getElementById('btn-reset-result');
  const btnResetGeneric = document.getElementById('btn-reset-generic');
  const toastEl = document.getElementById('toast');

  // 런타임 상태
  let activeStream = null;
  let rafId = null;
  let lastScanAt = 0;
  let torchOn = false;
  let currentParsed = null;
  let passwordVisible = false;
  let toastTimer = null;
  let previewObjectUrl = null;

  const offscreenCanvas = document.createElement('canvas');
  const offscreenCtx = offscreenCanvas.getContext('2d', { willReadFrequently: true });
  const stepCanvas = document.createElement('canvas');
  const stepCtx = stepCanvas.getContext('2d', { willReadFrequently: true });
  const toggleCanvas = document.createElement('canvas');
  const toggleCtx = toggleCanvas.getContext('2d', { willReadFrequently: true });

  // -----------------------------
  // 테마 전환 (라이트 / 다크)
  // -----------------------------
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    if (themeMeta) {
      themeMeta.setAttribute('content', theme === 'dark' ? '#0c0e14' : '#f4f5f7');
    }
  }

  try {
    const savedTheme = localStorage.getItem('wifi-qr-theme');
    if (savedTheme === 'dark' || savedTheme === 'light') {
      applyTheme(savedTheme);
    }
  } catch (_) {}

  if (btnTheme) {
    btnTheme.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
      const next = current === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      try {
        localStorage.setItem('wifi-qr-theme', next);
      } catch (_) {}
    });
  }

  // -----------------------------
  // 유틸리티
  // -----------------------------
  function flashCopyButton(btn) {
    if (!btn) return;
    if (!btn.dataset.originalLabel) {
      btn.dataset.originalLabel = btn.textContent;
    }
    btn.classList.add('is-copied');
    btn.textContent = '복사됨 ✓';
    clearTimeout(btn._copyTimer);
    btn._copyTimer = setTimeout(() => {
      btn.classList.remove('is-copied');
      btn.textContent = btn.dataset.originalLabel;
    }, 1400);
  }

  function showToast(message) {
    toastEl.textContent = message;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 2000);
  }

  function showInlineError(el, message, isInfo = false) {
    el.textContent = message;
    el.classList.toggle('is-info', isInfo);
    el.hidden = false;
  }

  function clearInlineError(el) {
    el.textContent = '';
    el.classList.remove('is-info');
    el.hidden = true;
  }

  async function copyText(text, label, triggerBtn) {
    if (!text) return;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const temp = document.createElement('textarea');
        temp.value = text;
        temp.setAttribute('readonly', '');
        temp.style.position = 'fixed';
        temp.style.opacity = '0';
        document.body.appendChild(temp);
        temp.select();
        document.execCommand('copy');
        document.body.removeChild(temp);
      }
      flashCopyButton(triggerBtn);
      showToast(`${label} 복사되었습니다.`);
    } catch (_) {
      showToast('복사에 실패했습니다. 직접 선택해 복사해주세요.');
    }
  }

  function maskPassword(pw) {
    if (!pw) return '(비밀번호 없음)';
    return '•'.repeat(Math.min(Math.max(pw.length, 8), 20));
  }

  function renderPasswordDisplay() {
    if (!currentParsed || !currentParsed.isWifi) return;
    if (!currentParsed.hasPassword) {
      valuePassword.textContent = '(비밀번호 없음)';
      btnTogglePw.hidden = true;
      btnCopyPw.disabled = true;
      return;
    }
    btnTogglePw.hidden = false;
    btnCopyPw.disabled = false;
    valuePassword.textContent = passwordVisible
      ? currentParsed.password
      : maskPassword(currentParsed.password);
    btnTogglePw.textContent = passwordVisible ? '숨기기' : '보기';
    btnTogglePw.setAttribute('aria-pressed', String(passwordVisible));
  }

  function renderResult(rawText) {
    const parsed = parseQrPayload(rawText);
    if (!parsed.isValid) {
      return;
    }

    currentParsed = parsed;
    passwordVisible = false;
    resultSection.hidden = false;
    valueRawPayload.textContent = parsed.raw;

    if (parsed.isWifi) {
      wifiResult.hidden = false;
      genericResult.hidden = true;

      badgeSecurity.textContent = parsed.security.label;
      badgeHidden.hidden = !parsed.hidden;
      valueSsid.textContent = parsed.hasSsid ? parsed.ssid : '(SSID 정보 없음)';
      btnCopySsid.disabled = !parsed.hasSsid;

      renderPasswordDisplay();

      const extraEntries = Object.entries(parsed.extras || {});
      if (extraEntries.length > 0) {
        extraFieldsRow.hidden = false;
        valueExtras.textContent = extraEntries.map(([k, v]) => `${k}: ${v}`).join('  |  ');
      } else {
        extraFieldsRow.hidden = true;
        valueExtras.textContent = '';
      }
    } else {
      wifiResult.hidden = true;
      genericResult.hidden = false;
      valueGeneric.textContent = parsed.raw;

      if (parsed.safeUrl) {
        btnOpenUrl.href = parsed.safeUrl;
        btnOpenUrl.hidden = false;
      } else {
        btnOpenUrl.removeAttribute('href');
        btnOpenUrl.hidden = true;
      }
    }

    resultSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function clearResult() {
    currentParsed = null;
    passwordVisible = false;
    resultSection.hidden = true;
    wifiResult.hidden = true;
    genericResult.hidden = true;
  }

  // -----------------------------
  // 탭 전환
  // -----------------------------
  function switchTab(targetName) {
    if (targetName !== 'camera' && activeStream) {
      stopCamera();
    }
    tabButtons.forEach((btn) => {
      const isTarget = btn.dataset.tab === targetName;
      btn.classList.toggle('active', isTarget);
      btn.setAttribute('aria-selected', String(isTarget));
    });
    Object.entries(tabPanels).forEach(([name, panel]) => {
      const isTarget = name === targetName;
      panel.classList.toggle('active', isTarget);
      panel.hidden = !isTarget;
    });
  }

  tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // -----------------------------
  // 카메라 스캔
  // -----------------------------
  function stopCamera() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (activeStream) {
      activeStream.getTracks().forEach((track) => track.stop());
      activeStream = null;
    }
    videoEl.srcObject = null;
    cameraStage.classList.remove('is-active');
    cameraOverlay.hidden = true;
    cameraPlaceholder.hidden = false;
    btnCameraToggle.textContent = '카메라 켜기';
    torchOn = false;
    btnTorch.hidden = true;
    btnTorch.textContent = '플래시 켜기';
  }

  async function populateCameraDevices() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videos = devices.filter((d) => d.kind === 'videoinput');
      if (videos.length <= 1) {
        cameraSelect.hidden = true;
        return;
      }
      const currentTrack = activeStream && activeStream.getVideoTracks()[0];
      const currentDeviceId = currentTrack ? currentTrack.getSettings().deviceId : '';
      cameraSelect.innerHTML = '';
      videos.forEach((device, idx) => {
        const option = document.createElement('option');
        option.value = device.deviceId;
        option.textContent = device.label || `카메라 ${idx + 1}`;
        if (device.deviceId === currentDeviceId) {
          option.selected = true;
        }
        cameraSelect.appendChild(option);
      });
      cameraSelect.hidden = false;
    } catch (_) {
      cameraSelect.hidden = true;
    }
  }

  function updateTorchControl() {
    if (!activeStream) {
      btnTorch.hidden = true;
      return;
    }
    const track = activeStream.getVideoTracks()[0];
    if (!track || typeof track.getCapabilities !== 'function') {
      btnTorch.hidden = true;
      return;
    }
    const caps = track.getCapabilities();
    btnTorch.hidden = !caps.torch;
  }

  function scanCameraFrame(timestamp) {
    if (!activeStream) return;

    if (videoEl.readyState >= HTMLMediaElement.HAVE_ENOUGH_DATA && timestamp - lastScanAt >= 120) {
      lastScanAt = timestamp;
      const vw = videoEl.videoWidth;
      const vh = videoEl.videoHeight;

      if (vw > 0 && vh > 0) {
        const maxSide = 960;
        const scale = Math.min(1, maxSide / Math.max(vw, vh));
        const w = Math.max(1, Math.round(vw * scale));
        const h = Math.max(1, Math.round(vh * scale));

        offscreenCanvas.width = w;
        offscreenCanvas.height = h;
        offscreenCtx.drawImage(videoEl, 0, 0, w, h);

        const imageData = offscreenCtx.getImageData(0, 0, w, h);
        const code = window.jsQR(imageData.data, w, h, { inversionAttempts: 'attemptBoth' });

        if (code && code.data) {
          if (typeof navigator.vibrate === 'function') {
            navigator.vibrate(60);
          }
          stopCamera();
          renderResult(code.data);
          showToast('QR 코드를 인식했습니다.');
          return;
        }
      }
    }

    rafId = requestAnimationFrame(scanCameraFrame);
  }

  async function startCamera(deviceId) {
    clearInlineError(cameraErrorEl);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const hint = window.isSecureContext
        ? '이 브라우저는 카메라 API를 지원하지 않습니다. "이미지 업로드" 탭을 이용해주세요.'
        : '카메라는 HTTPS 또는 localhost 환경에서만 사용할 수 있습니다. "이미지 업로드" 탭을 이용해주세요.';
      showInlineError(cameraErrorEl, hint);
      return;
    }

    stopCamera();

    const videoConstraints = deviceId
      ? { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
      : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } };

    try {
      activeStream = await navigator.mediaDevices.getUserMedia({
        video: videoConstraints,
        audio: false,
      });
      videoEl.srcObject = activeStream;
      await videoEl.play();

      cameraStage.classList.add('is-active');
      cameraOverlay.hidden = false;
      cameraPlaceholder.hidden = true;
      btnCameraToggle.textContent = '카메라 끄기';

      updateTorchControl();
      await populateCameraDevices();
      lastScanAt = 0;
      rafId = requestAnimationFrame(scanCameraFrame);
    } catch (err) {
      stopCamera();
      let msg = '카메라를 실행할 수 없습니다. "이미지 업로드" 탭을 이용해 주세요.';
      if (err && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
        msg = '카메라 권한이 거부되었습니다. 브라우저 설정에서 카메라 권한을 허용하거나 "이미지 업로드" 탭을 이용해 주세요.';
      } else if (err && err.name === 'NotFoundError') {
        msg = '사용 가능한 카메라를 찾지 못했습니다. "이미지 업로드" 탭을 이용해 주세요.';
      }
      showInlineError(cameraErrorEl, msg);
    }
  }

  btnCameraToggle.addEventListener('click', () => {
    if (activeStream) {
      stopCamera();
    } else {
      startCamera(cameraSelect.hidden ? undefined : cameraSelect.value);
    }
  });

  cameraSelect.addEventListener('change', () => {
    if (activeStream) {
      startCamera(cameraSelect.value);
    }
  });

  btnTorch.addEventListener('click', async () => {
    if (!activeStream) return;
    const track = activeStream.getVideoTracks()[0];
    if (!track) return;
    torchOn = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: torchOn }] });
      btnTorch.textContent = torchOn ? '플래시 끄기' : '플래시 켜기';
    } catch (_) {
      torchOn = false;
      btnTorch.hidden = true;
    }
  });

  // -----------------------------
  // 이미지 업로드 / 드롭 / 붙여넣기 디코딩
  // -----------------------------
  function drawStepDownscaled(img, nw, nh, targetW, targetH, padding) {
    let source = img;
    let curW = nw;
    let curH = nh;

    // iOS Safari WebKit의 단번 축소 시 발생하는 엘리어싱을 막기 위해 2배 이상 큰 경우 절반씩 단계적 축소
    if (curW > targetW * 2 || curH > targetH * 2) {
      while (curW * 0.5 >= targetW && curH * 0.5 >= targetH) {
        const nextW = Math.max(targetW, Math.round(curW * 0.5));
        const nextH = Math.max(targetH, Math.round(curH * 0.5));

        if (source === img) {
          stepCanvas.width = nextW;
          stepCanvas.height = nextH;
          stepCtx.imageSmoothingEnabled = true;
          stepCtx.imageSmoothingQuality = 'high';
          stepCtx.drawImage(source, 0, 0, curW, curH, 0, 0, nextW, nextH);
          source = stepCanvas;
        } else if (source === stepCanvas) {
          toggleCanvas.width = nextW;
          toggleCanvas.height = nextH;
          toggleCtx.imageSmoothingEnabled = true;
          toggleCtx.imageSmoothingQuality = 'high';
          toggleCtx.drawImage(source, 0, 0, curW, curH, 0, 0, nextW, nextH);
          source = toggleCanvas;
        } else {
          stepCanvas.width = nextW;
          stepCanvas.height = nextH;
          stepCtx.imageSmoothingEnabled = true;
          stepCtx.imageSmoothingQuality = 'high';
          stepCtx.drawImage(source, 0, 0, curW, curH, 0, 0, nextW, nextH);
          source = stepCanvas;
        }
        curW = nextW;
        curH = nextH;
      }
    }

    offscreenCanvas.width = targetW + padding * 2;
    offscreenCanvas.height = targetH + padding * 2;
    offscreenCtx.fillStyle = '#ffffff';
    offscreenCtx.fillRect(0, 0, offscreenCanvas.width, offscreenCanvas.height);
    offscreenCtx.imageSmoothingEnabled = true;
    offscreenCtx.imageSmoothingQuality = 'high';
    offscreenCtx.drawImage(source, 0, 0, curW, curH, padding, padding, targetW, targetH);

    return offscreenCtx.getImageData(0, 0, offscreenCanvas.width, offscreenCanvas.height);
  }

  function boostGrayscaleContrast(imageData) {
    const data = new Uint8ClampedArray(imageData.data);
    let minLum = 255;
    let maxLum = 0;

    for (let i = 0; i < data.length; i += 4) {
      const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
      if (lum < minLum) minLum = lum;
      if (lum > maxLum) maxLum = lum;
    }

    const range = Math.max(1, maxLum - minLum);
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      const stretched = Math.max(0, Math.min(255, Math.round(((lum - minLum) / range) * 255)));
      data[i] = stretched;
      data[i + 1] = stretched;
      data[i + 2] = stretched;
    }
    return data;
  }

  function decodeLoadedImage(img) {
    const nw = img.naturalWidth || img.width;
    const nh = img.naturalHeight || img.height;
    if (!nw || !nh) return null;

    // 꽉 찬 크롭 QR도 안정적으로 인식되도록 흰색 여백(quiet zone)을 추가해 여러 스케일로 시도
    const maxDim = Math.max(nw, nh);
    const candidateTargets = [1000, 800, 1200, 640, 1600, 2200];
    if (maxDim <= 2800 && !candidateTargets.includes(maxDim)) {
      candidateTargets.push(maxDim);
    }

    const cachedFrames = [];
    const padding = 24;

    for (const targetMax of candidateTargets) {
      const scale = Math.min(1, targetMax / maxDim);
      const drawW = Math.max(1, Math.round(nw * scale));
      const drawH = Math.max(1, Math.round(nh * scale));

      const imageData = drawStepDownscaled(img, nw, nh, drawW, drawH, padding);
      const code = window.jsQR(imageData.data, imageData.width, imageData.height, {
        inversionAttempts: 'attemptBoth',
      });
      if (code && code.data) {
        return code.data;
      }

      if (targetMax <= 1200) {
        cachedFrames.push(imageData);
      }
    }

    // 어둡거나 붉은 카페 조명 사진 대비 그레이스케일 대비 보정 재시도
    for (const frame of cachedFrames) {
      const boosted = boostGrayscaleContrast(frame);
      const code = window.jsQR(boosted, frame.width, frame.height, {
        inversionAttempts: 'attemptBoth',
      });
      if (code && code.data) {
        return code.data;
      }
    }

    return null;
  }

  let libheifInstancePromise = null;

  function ensureLibheif() {
    if (libheifInstancePromise) {
      return libheifInstancePromise;
    }
    libheifInstancePromise = new Promise((resolve, reject) => {
      const initFromGlobal = () => {
        if (typeof window.libheif === 'function') {
          Promise.resolve(window.libheif()).then(resolve, reject);
        } else {
          libheifInstancePromise = null;
          reject(new Error('libheif not available'));
        }
      };

      if (typeof window.libheif === 'function') {
        initFromGlobal();
        return;
      }

      const script = document.createElement('script');
      script.src = './vendor/libheif-bundle.js';
      script.async = true;
      script.onload = initFromGlobal;
      script.onerror = () => {
        libheifInstancePromise = null;
        reject(new Error('Failed to load libheif-bundle.js'));
      };
      document.head.appendChild(script);
    });
    return libheifInstancePromise;
  }

  async function convertHeicToJpegBlob(file) {
    const heif = await ensureLibheif();
    const buffer = new Uint8Array(await file.arrayBuffer());
    const decoder = new heif.HeifDecoder();
    const images = decoder.decode(buffer);
    if (!images || images.length === 0) {
      throw new Error('No HEIF images found');
    }

    const heifImage = images[0];
    const width = heifImage.get_width();
    const height = heifImage.get_height();

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    const imageData = ctx.createImageData(width, height);

    try {
      await new Promise((resolve, reject) => {
        heifImage.display(imageData, (displayData) => {
          if (!displayData) {
            reject(new Error('HEIF display failed'));
            return;
          }
          resolve(displayData);
        });
      });
    } finally {
      if (typeof heifImage.free === 'function') {
        heifImage.free();
      }
    }

    ctx.putImageData(imageData, 0, 0);

    const jpegBlob = await new Promise((resolve) => {
      canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.92);
    });
    if (!jpegBlob) {
      throw new Error('Canvas toBlob failed');
    }
    return jpegBlob;
  }

  function loadImageFromBlobOrFile(blobOrFile, onLoaded, onFailed, allowDataUrlFallback = true) {
    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
      previewObjectUrl = null;
    }

    const blobUrl = URL.createObjectURL(blobOrFile);
    previewObjectUrl = blobUrl;

    const img = new Image();
    img.onload = () => onLoaded(img, blobUrl);
    img.onerror = () => {
      URL.revokeObjectURL(blobUrl);
      previewObjectUrl = null;

      if (!allowDataUrlFallback) {
        onFailed();
        return;
      }

      // blob: URL 로딩이 제한된 환경 대비 DataURL 폴백 시도
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = typeof reader.result === 'string' ? reader.result : '';
        if (!dataUrl) {
          onFailed();
          return;
        }
        const fallbackImg = new Image();
        fallbackImg.onload = () => onLoaded(fallbackImg, dataUrl);
        fallbackImg.onerror = onFailed;
        fallbackImg.src = dataUrl;
      };
      reader.onerror = onFailed;
      reader.readAsDataURL(blobOrFile);
    };
    img.src = blobUrl;
  }

  function processLoadedImage(img, previewSrc) {
    imagePreview.src = previewSrc;
    imagePreviewWrap.hidden = false;

    const decoded = decodeLoadedImage(img);
    if (decoded) {
      clearInlineError(imageErrorEl);
      renderResult(decoded);
      showToast('이미지에서 QR 코드를 읽었습니다.');
    } else {
      showInlineError(
        imageErrorEl,
        '이미지에서 QR 코드를 찾지 못했습니다. QR 영역이 선명하고 잘리지 않은 이미지를 사용해 보세요.'
      );
    }
  }

  function handleImageFile(file) {
    if (!file) return;

    const lowerName = (file.name || '').toLowerCase();
    const isHeic =
      file.type === 'image/heic' ||
      file.type === 'image/heif' ||
      /\.(heic|heif)$/i.test(lowerName);
    const hasImageExt = /\.(png|jpe?g|webp|gif|bmp|svg|heic|heif)$/i.test(lowerName);

    if (!file.type.startsWith('image/') && !hasImageExt) {
      showInlineError(imageErrorEl, '이미지 파일(PNG, JPG, WebP, HEIC 등)만 업로드할 수 있습니다.');
      return;
    }

    if (file.size === 0) {
      showInlineError(imageErrorEl, '빈 파일(0바이트)입니다. 클라우드에서 원본이 내려받아졌는지 확인해 주세요.');
      return;
    }

    clearInlineError(imageErrorEl);

    loadImageFromBlobOrFile(
      file,
      processLoadedImage,
      async () => {
        if (isHeic) {
          try {
            showInlineError(imageErrorEl, 'HEIC 이미지를 변환하는 중입니다...', true);
            const jpegBlob = await convertHeicToJpegBlob(file);
            loadImageFromBlobOrFile(
              jpegBlob,
              processLoadedImage,
              () => {
                showInlineError(
                  imageErrorEl,
                  'HEIC 변환 후에도 이미지를 불러오지 못했습니다. PNG 또는 JPG로 변환해 다시 시도해 주세요.'
                );
              },
              false
            );
          } catch (_) {
            showInlineError(
              imageErrorEl,
              'HEIC/HEIF 이미지 변환에 실패했습니다. Safari에서 열거나 PNG/JPG로 변환해 올려주세요.'
            );
          }
          return;
        }
        const formatInfo = file.type || lowerName.split('.').pop() || '알 수 없는 형식';
        showInlineError(
          imageErrorEl,
          `이미지를 불러오지 못했습니다 (${formatInfo}). PNG 또는 JPG 파일로 다시 시도해 주세요.`
        );
      },
      !isHeic
    );
  }

  fileInput.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    handleImageFile(file);
    // 동일 이미지 재선택 시에도 change 이벤트가 동작하도록 초기화
    e.target.value = '';
  });

  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('is-dragover');
  });

  dropzone.addEventListener('dragleave', () => {
    dropzone.classList.remove('is-dragover');
  });

  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('is-dragover');
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) {
      handleImageFile(file);
    }
  });

  btnClearImage.addEventListener('click', () => {
    fileInput.value = '';
    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
      previewObjectUrl = null;
    }
    imagePreview.removeAttribute('src');
    imagePreviewWrap.hidden = true;
    clearInlineError(imageErrorEl);
  });

  // 클립보드 이미지 붙여넣기 (스크린샷 바로 붙여넣기)
  window.addEventListener('paste', (e) => {
    if (!e.clipboardData || !e.clipboardData.items) return;
    for (const item of e.clipboardData.items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          switchTab('image');
          handleImageFile(file);
          e.preventDefault();
          break;
        }
      }
    }
  });

  // -----------------------------
  // 원문 입력 및 결과 버튼 이벤트
  // -----------------------------
  btnParseRaw.addEventListener('click', () => {
    const text = rawInput.value.trim();
    if (!text) {
      showToast('QR 원문 문자열을 입력해주세요.');
      return;
    }
    renderResult(text);
  });

  btnSampleRaw.addEventListener('click', () => {
    rawInput.value = 'WIFI:T:WPA;S:Cafe_Roastery_5G;P:coffee\\;2026!;H:false;;';
    renderResult(rawInput.value);
  });

  btnCopySsid.addEventListener('click', () => {
    if (currentParsed && currentParsed.hasSsid) {
      copyText(currentParsed.ssid, '네트워크 이름이', btnCopySsid);
    }
  });

  btnTogglePw.addEventListener('click', () => {
    passwordVisible = !passwordVisible;
    renderPasswordDisplay();
  });

  btnCopyPw.addEventListener('click', () => {
    if (currentParsed && currentParsed.hasPassword) {
      copyText(currentParsed.password, '비밀번호가', btnCopyPw);
    }
  });

  btnCopyGeneric.addEventListener('click', () => {
    if (currentParsed && currentParsed.raw) {
      copyText(currentParsed.raw, '텍스트가', btnCopyGeneric);
    }
  });

  btnResetResult.addEventListener('click', clearResult);
  if (btnResetGeneric) {
    btnResetGeneric.addEventListener('click', clearResult);
  }

  // 페이지 이탈 또는 백그라운드 전환 시 카메라 정리
  window.addEventListener('pagehide', stopCamera);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && activeStream) {
      stopCamera();
    }
  });
})();
