/**
 * Wi-Fi QR 페이로드 파서 모듈 (ZXing WIFI: URI 스펙 지원)
 * 브라우저(window.WifiQrParser)와 Node.js(CommonJS) 환경 모두에서 동작합니다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.WifiQrParser = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /**
   * 백슬래시로 이스케이프된 Wi-Fi QR 필드 문자열을 복원합니다.
   * 지원 시퀀스: \\, \;, \:, \,, \" (그 외 \x는 x로 복원)
   * @param {string} rawValue
   * @returns {string}
   */
  function unescapeWifiField(rawValue) {
    if (!rawValue) return '';
    let result = '';
    for (let i = 0; i < rawValue.length; i++) {
      const ch = rawValue[i];
      if (ch === '\\' && i + 1 < rawValue.length) {
        i += 1;
        result += rawValue[i];
      } else {
        result += ch;
      }
    }
    return result;
  }

  /**
   * 이스케이프되지 않은 세미콜론(;)을 기준으로 토큰을 분리합니다.
   * @param {string} body
   * @returns {string[]}
   */
  function splitUnescapedSemicolons(body) {
    const tokens = [];
    let current = '';
    let escaped = false;

    for (let i = 0; i < body.length; i++) {
      const ch = body[i];
      if (escaped) {
        current += ch;
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        current += ch;
        escaped = true;
        continue;
      }
      if (ch === ';') {
        if (current.length > 0) {
          tokens.push(current);
          current = '';
        }
        continue;
      }
      current += ch;
    }

    if (current.length > 0) {
      tokens.push(current);
    }
    return tokens;
  }

  /**
   * 보안 방식 코드를 사람이 읽기 쉬운 라벨로 정규화합니다.
   * @param {string} rawType
   * @returns {{ code: string, label: string, isOpen: boolean }}
   */
  function normalizeSecurityType(rawType) {
    const cleaned = (rawType || '').trim();
    const upper = cleaned.toUpperCase();

    if (!cleaned || upper === 'NOPASS' || upper === 'NONE') {
      return { code: 'nopass', label: '암호 없음 (개방형)', isOpen: true };
    }
    if (upper === 'WEP') {
      return { code: 'WEP', label: 'WEP', isOpen: false };
    }
    if (upper === 'SAE') {
      return { code: 'SAE', label: 'WPA3 (SAE)', isOpen: false };
    }
    if (upper === 'WPA' || upper === 'WPA2' || upper === 'WPA3' || upper === 'WPA/WPA2' || upper === 'WPA2/WPA3') {
      return { code: upper, label: upper === 'WPA' ? 'WPA / WPA2' : upper, isOpen: false };
    }
    return { code: cleaned, label: cleaned, isOpen: false };
  }

  /**
   * http/https URL 여부만 안전하게 판별합니다 (XSS 방지).
   * @param {string} text
   * @returns {string | null}
   */
  function extractSafeHttpUrl(text) {
    try {
      const parsed = new URL(text);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.href;
      }
    } catch (_) {
      return null;
    }
    return null;
  }

  /**
   * QR 코드에서 디코딩된 원문 문자열을 파싱합니다.
   * @param {string} rawText
   * @returns {object}
   */
  function parseQrPayload(rawText) {
    const raw = typeof rawText === 'string' ? rawText : '';
    const trimmed = raw.trim();

    if (!trimmed) {
      return {
        isValid: false,
        isWifi: false,
        raw: '',
        error: '빈 QR 데이터입니다.',
      };
    }

    if (!/^WIFI:/i.test(trimmed)) {
      return {
        isValid: true,
        isWifi: false,
        raw: trimmed,
        safeUrl: extractSafeHttpUrl(trimmed),
      };
    }

    const body = trimmed.slice(5); // 'WIFI:' 제거
    const tokens = splitUnescapedSemicolons(body);
    const fields = Object.create(null);

    for (const token of tokens) {
      const colonIdx = token.indexOf(':');
      if (colonIdx <= 0) continue;
      const key = token.slice(0, colonIdx).trim().toUpperCase();
      const rawVal = token.slice(colonIdx + 1);
      fields[key] = unescapeWifiField(rawVal);
    }

    const ssid = fields.S !== undefined ? fields.S : '';
    const password = fields.P !== undefined ? fields.P : '';
    const security = normalizeSecurityType(fields.T);
    const hiddenRaw = (fields.H || '').trim().toLowerCase();
    const hidden = hiddenRaw === 'true' || hiddenRaw === '1';

    // 엔터프라이즈/기타 확장 필드 보존
    const extras = {};
    for (const [k, v] of Object.entries(fields)) {
      if (k !== 'S' && k !== 'P' && k !== 'T' && k !== 'H' && v !== '') {
        extras[k] = v;
      }
    }

    return {
      isValid: true,
      isWifi: true,
      raw: trimmed,
      ssid,
      password,
      security,
      hidden,
      extras,
      hasSsid: ssid.length > 0,
      hasPassword: password.length > 0,
    };
  }

  return {
    unescapeWifiField,
    splitUnescapedSemicolons,
    normalizeSecurityType,
    parseQrPayload,
  };
});
