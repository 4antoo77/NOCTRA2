/* ANTOO | Núcleo lógico universal del reproductor.
 * Selección inteligente de motor, cadena de respaldo, subtítulos (SRT/VTT/ASS)
 * con desplazamiento temporal y utilidades puras compartidas entre navegadores y pruebas.
 */
((globalScope) => {
  'use strict';

  const ASPECT_MODES = Object.freeze([
    { id: 'contain', label: 'Original', shortLabel: 'Original' },
    { id: 'cover', label: 'Rellenar la pantalla', shortLabel: 'Rellenar' },
    { id: 'fill', label: 'Estirar', shortLabel: 'Estirar' },
    { id: '16:9', label: '16:9, televisión', shortLabel: '16:9' },
    { id: '21:9', label: '21:9, cine', shortLabel: '21:9' },
    { id: '4:3', label: '4:3, clásico', shortLabel: '4:3' }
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

  // Los tres motores, con el nombre que ve quien usa la página (los técnicos solo salen en la consola).
  const ENGINE_LABELS = Object.freeze({
    auto: 'Automático',
    native: 'Estándar',
    movi: 'Para MKV',
    avplayer: 'Compatible'
  });

  const ENGINE_NOTES = Object.freeze({
    auto: 'Elige el mejor para cada archivo',
    native: 'El del navegador, gasta menos batería',
    movi: 'Permite cambiar audio y subtítulos del archivo',
    avplayer: 'Para archivos que no abren con los demás'
  });

  const SUBTITLE_SIZES = Object.freeze([
    { id: 'sm', label: 'Pequeño' },
    { id: 'md', label: 'Normal' },
    { id: 'lg', label: 'Grande' },
    { id: 'xl', label: 'Extra grande' }
  ]);

  const SUBTITLE_THEMES = Object.freeze([
    { id: 'shadow', label: 'Sombra' },
    { id: 'box', label: 'Fondo' },
    { id: 'outline', label: 'Contorno' },
    { id: 'contrast', label: 'Contraste' }
  ]);

  const SUBTITLE_POSITIONS = Object.freeze([
    { id: 'bottom', label: 'Abajo' },
    { id: 'raised', label: 'Elevado' },
    { id: 'high', label: 'Alto' }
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
    const isTablet = /iPad|Tablet|PlayBook|Silk|Kindle/i.test(ua)
      || (/Macintosh/i.test(ua) && maxTouch > 1)
      || (isAndroid && !/Mobile/i.test(ua));
    const isSafari = /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|Edg|FxiOS|Firefox/i.test(ua);
    const coarse = typeof env.coarsePointer === 'boolean'
      ? env.coarsePointer
      : (typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)')?.matches));
    const isTouchDevice = isIOS || isAndroid || isTablet || maxTouch > 0 || coarse;
    const isMobile = isIOS || isAndroid || isTablet || coarse;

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
      isTablet,
      isTouchDevice,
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
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/\r/g, '')
      .trim()
      .slice(0, 1500);
  }

  function decodeSubtitleBuffer(buffer) {
    if (typeof buffer === 'string') return buffer;
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer || 0);
    if (!bytes.length) return '';
    const TD = typeof TextDecoder === 'function' ? TextDecoder : null;
    if (!TD) {
      let out = '';
      for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
      return out;
    }
    // UTF-16 BOM detection
    if (bytes.length >= 2 && bytes[0] === 0xFF && bytes[1] === 0xFE) {
      try { return new TD('utf-16le').decode(bytes); } catch {}
    }
    if (bytes.length >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) {
      try { return new TD('utf-16be').decode(bytes); } catch {}
    }
    // Strict UTF-8 first; if invalid bytes (e.g. Spanish Windows-1252 / ISO-8859-1 SRT), fallback to windows-1252
    try {
      return new TD('utf-8', { fatal: true }).decode(bytes);
    } catch {
      try { return new TD('windows-1252').decode(bytes); } catch {}
      try { return new TD('iso-8859-1').decode(bytes); } catch {}
      return new TD('utf-8').decode(bytes);
    }
  }

  function parseTimestamp(value) {
    const match = String(value || '').trim().match(/^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?$/);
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
        /(\d{1,3}:\d{1,2}(?::\d{2})?(?:[.,]\d{1,3})?)\s*-->\s*(\d{1,3}:\d{1,2}(?::\d{2})?(?:[.,]\d{1,3})?)/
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

  function parseMicroDvdSub(body, fps = 23.976) {
    const cues = [];
    const rate = Number(fps) > 0 ? Number(fps) : 23.976;
    for (const rawLine of String(body || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')) {
      const m = rawLine.trim().match(/^\{(\d+)\}\{(\d+)\}(.+)$/);
      if (!m) continue;
      const start = Number(m[1]) / rate;
      const end = Number(m[2]) / rate;
      const cueText = cleanSubtitleText(m[3].replace(/\|/g, '\n').replace(/\{[^}]*\}/g, ''));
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
    const name = String(filename || '');
    const content = String(body || '');
    if (/\.(ass|ssa)$/i.test(name) || /\[Events\]/i.test(content)) {
      const assCues = parseAss(content);
      if (assCues.length) return assCues;
    }
    const srtCues = parseSrtVtt(content);
    if (srtCues.length) return srtCues;
    if (/\.sub$/i.test(name) || /^\s*\{\d+\}\{\d+\}/m.test(content)) {
      return parseMicroDvdSub(content);
    }
    return [];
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

  function computeSubtitleStyleSpec(sizeId = 'md', themeId = 'shadow', positionId = 'bottom') {
    const sizeMap = {
      sm: { sizeMult: 0.78, fontSize: 'clamp(13px, 1.8vw, 18px)', previewPx: 12 },
      md: { sizeMult: 1.0, fontSize: 'clamp(16px, 2.3vw, 24px)', previewPx: 14 },
      lg: { sizeMult: 1.28, fontSize: 'clamp(19px, 2.9vw, 31px)', previewPx: 17 },
      xl: { sizeMult: 1.56, fontSize: 'clamp(22px, 3.6vw, 38px)', previewPx: 20 }
    };
    const themeMap = {
      shadow: {
        color: '#FFFFFF',
        bgRgb: '0, 0, 0',
        bgAlpha: 0,
        bgCss: 'transparent',
        edge: 'shadow',
        textShadow: '0 2px 4px #000, 0 0 8px #000, 0 0 14px rgba(0, 0, 0, 0.92)'
      },
      box: {
        color: '#FFFFFF',
        bgRgb: '8, 7, 14',
        bgAlpha: 0.82,
        bgCss: 'rgba(8, 7, 14, 0.82)',
        edge: 'shadow',
        textShadow: '0 1px 2px #000'
      },
      outline: {
        color: '#FFFFFF',
        bgRgb: '0, 0, 0',
        bgAlpha: 0,
        bgCss: 'transparent',
        edge: 'outline',
        textShadow: '-2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000, 2px 2px 0 #000, 0 2px 6px rgba(0, 0, 0, 0.95)'
      },
      contrast: {
        color: '#FFE866',
        bgRgb: '0, 0, 0',
        bgAlpha: 0.88,
        bgCss: 'rgba(0, 0, 0, 0.88)',
        edge: 'outline',
        textShadow: '-1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000'
      }
    };
    const posMap = {
      bottom: { bottomPx: 72, moviPaddingBottom: '6%' },
      raised: { bottomPx: 112, moviPaddingBottom: '13%' },
      high: { bottomPx: 158, moviPaddingBottom: '21%' }
    };
    const sz = sizeMap[sizeId] || sizeMap.md;
    const th = themeMap[themeId] || themeMap.shadow;
    const pos = posMap[positionId] || posMap.bottom;
    return {
      sizeId: sizeMap[sizeId] ? sizeId : 'md',
      themeId: themeMap[themeId] ? themeId : 'shadow',
      positionId: posMap[positionId] ? positionId : 'bottom',
      ...sz,
      ...th,
      ...pos
    };
  }

  // ── Textos en español para los controles ──
  const decimal = (value) => String(Math.round(Number(value) * 100) / 100).replace('.', ',');
  const plain = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

  function formatRate(rate) {
    const value = Number(rate) || 1;
    return value === 1 ? 'Normal' : `${decimal(value)}×`;
  }

  function formatOffset(seconds) {
    const value = Math.round((Number(seconds) || 0) * 100) / 100;
    if (!value) return 'Sin ajuste';
    return `${decimal(Math.abs(value))} s ${value > 0 ? 'más tarde' : 'antes'}`;
  }

  function formatLength(minutes) {
    const total = Math.round(Number(minutes));
    if (!(total > 0)) return '';
    if (total < 60) return `${total} min`;
    return total % 60 ? `${Math.floor(total / 60)} h ${total % 60} min` : `${total / 60} h`;
  }

  function languageName(code, locale = 'es') {
    const clean = String(code || '').trim().toLowerCase();
    if (!clean || /^(und|unk|mul|mis|zxx)$/.test(clean)) return '';
    try {
      const name = new Intl.DisplayNames([locale], { type: 'language', fallback: 'none' }).of(clean);
      if (name) return name.charAt(0).toUpperCase() + name.slice(1);
    } catch {}
    return clean.toUpperCase();
  }

  const AUDIO_CODECS = { ac3: 'Dolby Digital', eac3: 'Dolby Digital Plus', truehd: 'Dolby TrueHD', dts: 'DTS', dca: 'DTS', aac: 'AAC', mp3: 'MP3', opus: 'Opus', flac: 'FLAC', vorbis: 'Vorbis' };
  const CHANNELS = { 1: 'Mono', 2: 'Estéreo', 6: '5.1', 8: '7.1' };

  // «spa» + «Latino» + ac3 + 6 canales → { label: 'Español · Latino', note: 'Dolby Digital · 5.1' }
  function describeTrack(track, index = 0, kind = 'audio') {
    const title = String(track?.title || track?.label || track?.name || '').trim();
    const code = track?.language || track?.lang || '';
    const language = languageName(code);
    const codec = String(track?.codec || '').trim().toLowerCase();
    const sameName = title && [language, languageName(code, 'en'), String(code)].some(name => name && plain(name) === plain(title));
    let label = `${kind === 'audio' ? 'Audio' : 'Subtítulos'} ${index + 1}`;
    if (language && title && !sameName) label = plain(title).includes(plain(language)) ? title : `${language} · ${title}`;
    else if (language || title) label = language || title;
    const note = [];
    if (kind === 'audio') {
      const codecName = Object.entries(AUDIO_CODECS).find(([key]) => codec.replace(/[^a-z0-9]/g, '').startsWith(key));
      const channels = CHANNELS[Number(track?.channels)] || (Number(track?.channels) > 0 ? `${Number(track.channels)} canales` : '');
      if (codecName) note.push(codecName[1]);
      if (channels && !label.includes(channels)) note.push(channels);
    } else {
      if (track?.forced) note.push('Solo diálogos en otro idioma');
      if (isImageSubtitle(track)) note.push('En imagen, sin cambio de estilo');
    }
    return { label, note: note.join(' · ') };
  }

  function isImageSubtitle(track) {
    return track?.subtitleType === 'image' || /pgs|dvd_?sub|vobsub|dvb_?sub/i.test(String(track?.codec || ''));
  }

  // ── Movimiento por el video ──
  // Los saltos seguidos en la misma dirección se suman: tres toques de 10 s son un solo salto de 30 s.
  function accumulateSeek(previous, delta, now, position, duration, windowMs = 700) {
    const direction = delta < 0 ? -1 : 1;
    const chained = Boolean(previous) && previous.direction === direction && now - previous.at < windowMs;
    const base = chained ? previous.base : Number(position) || 0;
    const total = chained ? previous.total + delta : delta;
    return { direction, base, total, at: now, target: clampSeek(base + total, duration) };
  }

  // Segundos que recorre un dedo de lado a lado: de 1 minuto en un corto a 4 en una película larga.
  function swipeSpan(duration) {
    return Math.max(60, Math.min(240, (Number(duration) || 0) * 0.06));
  }

  // Altura de la franja negra que queda bajo la imagen; los subtítulos se apoyan en su borde.
  function computeLetterbox(mode, boxW, boxH, mediaW = 0, mediaH = 0) {
    if (mode === 'cover' || mode === 'fill' || !(boxW > 0) || !(boxH > 0)) return 0;
    const fixed = { '16:9': 16 / 9, '21:9': 21 / 9, '4:3': 4 / 3 }[mode];
    const ratio = fixed || (mediaW > 0 && mediaH > 0 ? mediaW / mediaH : 16 / 9);
    return Math.max(0, Math.round((boxH - Math.min(boxH, boxW / ratio)) / 2));
  }

  const api = Object.freeze({
    ASPECT_MODES,
    SPEED_OPTIONS,
    SLEEP_OPTIONS,
    ENGINE_LABELS,
    ENGINE_NOTES,
    SUBTITLE_SIZES,
    SUBTITLE_THEMES,
    SUBTITLE_POSITIONS,
    extractExtension,
    detectCapabilities,
    chooseEngineOrder,
    nextEngineInChain,
    formatTime,
    clampSeek,
    cleanSubtitleText,
    decodeSubtitleBuffer,
    parseTimestamp,
    parseSrtVtt,
    parseMicroDvdSub,
    parseAss,
    parseSubtitles,
    getActiveSubtitleText,
    computeGestureDelta,
    computeAspectStyle,
    computeBoostedVolume,
    computeSubtitleStyleSpec,
    formatRate,
    formatOffset,
    formatLength,
    languageName,
    describeTrack,
    isImageSubtitle,
    accumulateSeek,
    swipeSpan,
    computeLetterbox
  });

  if (globalScope) globalScope.antooPlayerCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
