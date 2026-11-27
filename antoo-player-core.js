/* ANTOO PELIS | Núcleo lógico universal del reproductor.
 * Selección inteligente de motor, cadena de respaldo, subtítulos (SRT/VTT/ASS)
 * con desplazamiento temporal y utilidades puras compartidas entre navegadores y pruebas.
 */
((globalScope) => {
  'use strict';

  const ASPECT_MODES = Object.freeze([
    { id: 'contain', label: 'Original (ajustar)', shortLabel: 'Original' },
    { id: 'cover', label: 'Rellenar pantalla (zoom)', shortLabel: 'Rellenar' },
    { id: 'fill', label: 'Estirar a pantalla completa', shortLabel: 'Estirar' },
    { id: '16:9', label: '16:9 panorámico', shortLabel: '16:9' },
    { id: '21:9', label: '21:9 cine', shortLabel: '21:9' },
    { id: '4:3', label: '4:3 clásico', shortLabel: '4:3' }
  ]);

  const SPEED_OPTIONS = Object.freeze([0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]);

  const SLEEP_OPTIONS = Object.freeze([
    { value: 0, label: 'Desactivado' },
    { value: 15, label: '15 minutos' },
    { value: 30, label: '30 minutos' },
    { value: 45, label: '45 minutos' },
    { value: 60, label: '60 minutos' },
    { value: -1, label: 'Al terminar este video' }
  ]);

  const ENGINE_LABELS = Object.freeze({
    auto: 'Automático (recomendado)',
    native: 'Nativo HTML5 (aceleración hardware)',
    movi: 'Movi MKV (multipista)',
    avplayer: 'AVPlayer WASM (códecs avanzados)'
  });

  const SUBTITLE_SIZES = Object.freeze([
    { id: 'sm', label: 'Pequeño' },
    { id: 'md', label: 'Normal' },
    { id: 'lg', label: 'Grande' },
    { id: 'xl', label: 'Extra grande' }
  ]);

  const SUBTITLE_THEMES = Object.freeze([
    { id: 'shadow', label: 'Texto con sombra' },
    { id: 'box', label: 'Fondo semitransparente' },
    { id: 'contrast', label: 'Alto contraste (amarillo)' }
  ]);

  function extractExtension(media) {
    const candidates = [
      media?.filename,
      media?.title,
      media?.path,
      media?.url
    ];
    for (const raw of candidates) {
      if (!raw) continue;
      const clean = String(raw).split(/[?#]/)[0];
      const match = /\.([a-z0-9]{2,5})$/i.exec(clean);
      if (match) return match[1].toLowerCase();
    }
    return '';
  }

  function detectCapabilities(env = {}) {
    const nav = env.navigator || (typeof navigator !== 'undefined' ? navigator : {});
    const ua = String(nav.userAgent || '');
    const maxTouch = Number(nav.maxTouchPoints || 0);
    const isIOS = /iPad|iPhone|iPod/i.test(ua) || (/Macintosh/i.test(ua) && maxTouch > 1);
    const isAndroid = /Android/i.test(ua);
    const isSafari = /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|Edg|FxiOS|Firefox/i.test(ua);
    const isMobile = isIOS || isAndroid || (typeof env.coarsePointer === 'boolean'
      ? env.coarsePointer
      : (typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)')?.matches)));

    let hasWasm = false;
    let hasSimd = false;
    try {
      const WA = env.WebAssembly || (typeof WebAssembly !== 'undefined' ? WebAssembly : null);
      hasWasm = Boolean(WA && typeof WA.validate === 'function');
      if (hasWasm) {
        hasSimd = WA.validate(
          new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])
        );
      }
    } catch {
      hasSimd = false;
    }

    let canPlayMp4 = true;
    let canPlayWebm = !isIOS;
    let canPlayMkvNative = false;
    if (typeof env.canPlayType === 'function') {
      canPlayMp4 = Boolean(env.canPlayType('video/mp4; codecs="avc1.42E01E, mp4a.40.2"'));
      canPlayWebm = Boolean(env.canPlayType('video/webm; codecs="vp9, opus"'));
      canPlayMkvNative = Boolean(env.canPlayType('video/x-matroska'));
    } else if (typeof document !== 'undefined') {
      try {
        const probe = document.createElement('video');
        if (probe && typeof probe.canPlayType === 'function') {
          canPlayMp4 = probe.canPlayType('video/mp4; codecs="avc1.42E01E, mp4a.40.2"') !== '';
          canPlayWebm = probe.canPlayType('video/webm; codecs="vp9, opus"') !== '';
          canPlayMkvNative = probe.canPlayType('video/x-matroska') === 'probably';
        }
      } catch {}
    }

    return {
      isIOS,
      isAndroid,
      isSafari,
      isMobile,
      hasWasm,
      hasSimd,
      canPlayMp4,
      canPlayWebm,
      canPlayMkvNative
    };
  }

  /**
   * Construye la cadena ordenada de motores para un medio y dispositivo concretos.
   * Garantiza siempre al menos un respaldo operativo.
   */
  function chooseEngineOrder(media = {}, preferredEngine = 'auto', capabilities = detectCapabilities()) {
    const ext = extractExtension(media);
    const mime = String(media?.mime || media?.mimeType || '').toLowerCase();
    const isMp4Like = ext === 'mp4' || ext === 'm4v' || ext === 'mov' || mime.includes('mp4') || mime.includes('quicktime');
    const isWebm = ext === 'webm' || mime.includes('webm');
    const isMkvLike = ext === 'mkv' || ext === 'avi' || ext === 'ts' || ext === 'm2ts' || mime.includes('matroska');

    const baseChain = [];
    const pushUnique = (engine) => {
      if (!engine || baseChain.includes(engine)) return;
      if ((engine === 'movi' || engine === 'avplayer') && !capabilities.hasWasm) return;
      baseChain.push(engine);
    };

    if (preferredEngine && preferredEngine !== 'auto' && ['native', 'movi', 'avplayer'].includes(preferredEngine)) {
      pushUnique(preferredEngine);
    }

    if (isMp4Like && capabilities.canPlayMp4) {
      pushUnique('native');
      pushUnique('movi');
      pushUnique('avplayer');
    } else if (isWebm && capabilities.canPlayWebm) {
      pushUnique('native');
      pushUnique('movi');
      pushUnique('avplayer');
    } else if (isMkvLike || !ext) {
      // MKV o contenedor desconocido de Google Drive:
      // Movi Player -> AVPlayer WASM -> Nativo HTML5 como última red de seguridad.
      pushUnique('movi');
      pushUnique('avplayer');
      pushUnique('native');
    } else {
      pushUnique('movi');
      pushUnique('native');
      pushUnique('avplayer');
    }

    if (!baseChain.length) baseChain.push('native');
    return baseChain;
  }

  function nextEngineInChain(chain, currentEngine) {
    if (!Array.isArray(chain) || !chain.length) return null;
    const idx = chain.indexOf(currentEngine);
    if (idx < 0 || idx + 1 >= chain.length) return null;
    return chain[idx + 1];
  }

  function formatTime(totalSeconds) {
    const value = Number(totalSeconds);
    if (!Number.isFinite(value) || value < 0) return '0:00';
    const whole = Math.floor(value);
    const h = Math.floor(whole / 3600);
    const m = Math.floor((whole % 3600) / 60);
    const s = whole % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function clampSeek(targetSec, durationSec) {
    const target = Number(targetSec);
    if (!Number.isFinite(target) || target <= 0) return 0;
    const duration = Number(durationSec);
    if (Number.isFinite(duration) && duration > 2) {
      return Math.min(target, Math.max(0, duration - 1));
    }
    return target;
  }

  function cleanSubtitleText(raw) {
    return String(raw || '')
      .replace(/\{\\[^}]*\}/g, '')
      .replace(/\\[Nn]/g, '\n')
      .replace(/\\h/g, ' ')
      .replace(/<[^>]*>/g, '')
      .replace(/\r/g, '')
      .trim()
      .slice(0, 1500);
  }

  function parseTimestamp(value) {
    const match = String(value || '').trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?$/);
    if (!match) return NaN;
    return Number(match[1] || 0) * 3600
      + Number(match[2]) * 60
      + Number(match[3])
      + Number((match[4] || '0').padEnd(3, '0')) / 1000;
  }

  function parseSrtVtt(body) {
    const text = String(body || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const cues = [];
    const blocks = text.split(/\n\s*\n/);
    for (const block of blocks) {
      const lines = block.trim().split('\n');
      const arrowIdx = lines.findIndex(line => line.includes('-->'));
      if (arrowIdx < 0) continue;
      const match = lines[arrowIdx].match(
        /(\d{1,3}:\d\d(?::\d\d)?[.,]\d{1,3})\s*-->\s*(\d{1,3}:\d\d(?::\d\d)?[.,]\d{1,3})/
      );
      if (!match) continue;
      const start = parseTimestamp(match[1]);
      const end = parseTimestamp(match[2]);
      const cueText = cleanSubtitleText(lines.slice(arrowIdx + 1).join('\n'));
      if (Number.isFinite(start) && Number.isFinite(end) && end > start && cueText) {
        cues.push({ start, end, text: cueText });
      }
    }
    return cues.sort((a, b) => a.start - b.start);
  }

  function parseAss(body) {
    const cues = [];
    let inEvents = false;
    let formats = [];
    for (const rawLine of String(body || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')) {
      const line = rawLine.trim();
      if (/^\[/.test(line)) {
        inEvents = /^\[Events\]/i.test(line);
        continue;
      }
      if (!inEvents) continue;
      if (/^Format\s*:/i.test(line)) {
        formats = line.replace(/^Format\s*:/i, '').split(',').map(x => x.trim().toLowerCase());
        continue;
      }
      if (!/^Dialogue\s*:/i.test(line) || !formats.length) continue;
      const values = line.replace(/^Dialogue\s*:/i, '').split(',');
      const startIdx = formats.indexOf('start');
      const endIdx = formats.indexOf('end');
      const textIdx = formats.indexOf('text');
      if (startIdx < 0 || endIdx < 0 || textIdx < 0 || values.length < formats.length) continue;
      const start = parseTimestamp(values[startIdx]);
      const end = parseTimestamp(values[endIdx]);
      const cueText = cleanSubtitleText(
        values.slice(textIdx, textIdx === formats.length - 1 ? undefined : textIdx + 1).join(',')
      );
      if (Number.isFinite(start) && Number.isFinite(end) && end > start && cueText) {
        cues.push({ start, end, text: cueText });
      }
    }
    return cues.sort((a, b) => a.start - b.start);
  }

  function parseSubtitles(body, filename = '') {
    if (/\.(ass|ssa)$/i.test(String(filename || '')) || /\[Events\]/i.test(String(body || ''))) {
      return parseAss(body);
    }
    return parseSrtVtt(body);
  }

  function getActiveSubtitleText(cues, currentSec, offsetSec = 0) {
    if (!Array.isArray(cues) || !cues.length || !Number.isFinite(currentSec)) return '';
    const adjusted = currentSec - (Number(offsetSec) || 0);
    let lo = 0;
    let hi = cues.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (cues[mid].start <= adjusted) lo = mid + 1;
      else hi = mid;
    }
    const visible = [];
    for (let i = lo - 1; i >= 0 && i >= lo - 6; i--) {
      if (adjusted >= cues[i].start && adjusted < cues[i].end) {
        visible.unshift(cues[i].text);
      }
    }
    return visible.join('\n');
  }

  function computeGestureDelta(startValue, deltaY, viewportHeight, min, max, sensitivity = 1.25) {
    const span = Math.max(120, Number(viewportHeight) || 400);
    const deltaRatio = (-deltaY / span) * sensitivity;
    const next = startValue + deltaRatio * (max - min);
    return Math.max(min, Math.min(max, next));
  }

  function computeAspectStyle(mode, boxW, boxH, mediaW = 0, mediaH = 0) {
    const w = Number(boxW) > 0 ? Number(boxW) : 16;
    const h = Number(boxH) > 0 ? Number(boxH) : 9;
    const boxRatio = w / h;
    const mW = Number(mediaW) || 0;
    const mH = Number(mediaH) || 0;
    const mediaRatio = mW > 0 && mH > 0 ? mW / mH : boxRatio;

    // Rectángulo real que ocupa el video al renderizarse con 'contain' dentro de (w, h)
    const drawW = boxRatio > mediaRatio ? h * mediaRatio : w;
    const drawH = boxRatio > mediaRatio ? h : w / mediaRatio;
    const round4 = (n) => Number(Math.max(0.25, Math.min(3, n)).toFixed(4));

    if (mode === 'fill') {
      return {
        width: '100%',
        height: '100%',
        objectFit: 'fill',
        scale: 1,
        scaleX: round4(w / drawW),
        scaleY: round4(h / drawH)
      };
    }
    if (mode === 'cover') {
      const coverScale = Math.max(w / drawW, h / drawH);
      const almostSame = mW > 0 && mH > 0
        ? Math.abs(boxRatio - mediaRatio) / Math.max(boxRatio, mediaRatio) < 0.08
        : true;
      const uniform = almostSame || coverScale < 1.08 ? 1.24 : round4(coverScale);
      return {
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        scale: almostSame ? 1.24 : 1,
        scaleX: uniform,
        scaleY: uniform
      };
    }
    const targetRatios = { '16:9': 16 / 9, '21:9': 21 / 9, '4:3': 4 / 3 };
    const target = targetRatios[mode];
    if (target) {
      let width = '100%';
      let height = '100%';
      let targetW = w;
      let targetH = h;
      if (boxRatio > target) {
        targetW = h * target;
        width = `${Math.max(10, Math.min(100, (target / boxRatio) * 100)).toFixed(2)}%`;
      } else {
        targetH = w / target;
        height = `${Math.max(10, Math.min(100, (boxRatio / target) * 100)).toFixed(2)}%`;
      }
      return {
        width,
        height,
        objectFit: mode === '21:9' ? 'cover' : 'fill',
        scale: 1,
        scaleX: round4(targetW / drawW),
        scaleY: round4(targetH / drawH)
      };
    }
    return {
      width: '100%',
      height: '100%',
      objectFit: 'contain',
      scale: 1,
      scaleX: 1,
      scaleY: 1
    };
  }

  function computeBoostedVolume(baseVolume, boostPercent, maxGain = 2) {
    const base = Math.max(0, Math.min(1, Number.isFinite(Number(baseVolume)) ? Number(baseVolume) : 1));
    const boost = Math.max(100, Math.min(200, Number(boostPercent) || 100)) / 100;
    return Math.max(0, Math.min(maxGain, base * boost));
  }

  const api = Object.freeze({
    ASPECT_MODES,
    SPEED_OPTIONS,
    SLEEP_OPTIONS,
    ENGINE_LABELS,
    SUBTITLE_SIZES,
    SUBTITLE_THEMES,
    extractExtension,
    detectCapabilities,
    chooseEngineOrder,
    nextEngineInChain,
    formatTime,
    clampSeek,
    cleanSubtitleText,
    parseTimestamp,
    parseSrtVtt,
    parseAss,
    parseSubtitles,
    getActiveSubtitleText,
    computeGestureDelta,
    computeAspectStyle,
    computeBoostedVolume
  });

  if (globalScope) globalScope.antooPlayerCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
