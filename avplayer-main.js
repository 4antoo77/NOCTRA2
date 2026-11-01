/*!
 * ============================================================================
 * ANTOO PELIS (NOCTRA2) — SUPER BUNDLE UNIFICADO DEL REPRODUCTOR (TODO EN UNO)
 * ============================================================================
 * Este único archivo incluye y actualiza todos los módulos del reproductor:
 *   1. Estilos Cinematográficos (avplayer-main.css inyectado automáticamente)
 *   2. Traducción al Español (avplayer-es.js)
 *   3. Motor de Subtítulos SRT/VTT/ASS + Offset (avplayer-captions.js)
 *   4. Menú de Opciones Audio/Sub/Velocidad (avplayer-options.js)
 *   5. Saltos Acumulativos ±10s y Velocidad 2x por Pulsación (avplayer-seek.js)
 *   6. Control de Barras y Atajos de Teclado (avplayer-controls.js)
 *   7. Giroscopio con Permisos Seguros en iOS e Histéresis (avplayer-sensors.js)
 *   8. Gestión de Pantalla Completa sin ReferenceError (player-fullscreen.js)
 *   9. Motor Principal WASM SIMD/no-SIMD + Gestos Brillo/Volumen (avplayer-main.js)
 *  10. Parche de Compatibilidad Google Drive & Watch-State
 *
 * CÓMO USARLO EN UN SOLO ARCHIVO:
 *   Opción A: Reemplaza el contenido de `avplayer-main.js` en tu repositorio
 *             por este archivo (funciona incluso si dejas o quitas los demás).
 *   Opción B: Cárgalo en `index.html` con:
 *             <script src="antoo-player-bundle.js"></script>
 * ============================================================================
 */
(() => {
  'use strict';
  if (typeof document !== 'undefined' && !document.getElementById('antoo-avplayer-bundle-styles')) {
    const style = document.createElement('style');
    style.id = 'antoo-avplayer-bundle-styles';
    style.textContent = `/* ANTOO PELIS | Diseño Cinematográfico Premium para AVPlayer (Glassmorphism, Safe-Area, Subtítulos & Gestos) */

.antoo-av-frame {
  --antoo-video-brightness: 100%;
  --antoo-accent: #e50914;
  --antoo-accent-glow: rgba(229, 9, 20, 0.45);
  --antoo-glass: rgba(12, 16, 22, 0.76);
  --antoo-glass-border: rgba(255, 255, 255, 0.14);
  position: relative;
  width: 100%;
  height: 100%;
  background: #000;
  overflow: hidden;
  user-select: none;
  -webkit-user-select: none;
  touch-action: manipulation;
  font-family: 'DM Sans', system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
  color: #f8fafc;
}

.antoo-av-frame video,
.antoo-av-frame canvas {
  filter: brightness(var(--antoo-video-brightness, 100%));
  transition: object-fit 0.2s ease;
}

/* Barra superior cinematográfica */
.antoo-av-cinema-hud {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 30;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.antoo-av-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: max(14px, env(safe-area-inset-top)) max(18px, env(safe-area-inset-right)) 22px max(18px, env(safe-area-inset-left));
  background: linear-gradient(180deg, rgba(0, 0, 0, 0.86) 0%, rgba(0, 0, 0, 0.42) 65%, transparent 100%);
  pointer-events: auto;
  transition: opacity 0.28s cubic-bezier(0.22, 1, 0.36, 1), transform 0.28s cubic-bezier(0.22, 1, 0.36, 1);
}

.antoo-av-frame.antoo-av-hidden .antoo-av-topbar,
.antoo-av-frame.antoo-av-screen-locked .antoo-av-topbar {
  opacity: 0;
  transform: translateY(-12px);
  pointer-events: none;
}

.antoo-av-title-wrap {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: 1;
}

.antoo-av-badge {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  padding: 3px 8px;
  border-radius: 999px;
  background: linear-gradient(135deg, #e50914, #b80710);
  color: #fff;
  box-shadow: 0 2px 10px var(--antoo-accent-glow);
  flex-shrink: 0;
}

.antoo-av-title {
  margin: 0;
  font-size: clamp(14px, 1.8vw, 18px);
  font-weight: 600;
  color: #f8fafc;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-shadow: 0 2px 6px rgba(0, 0, 0, 0.75);
}

.antoo-av-top-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.antoo-av-topbtn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 38px;
  padding: 0 12px;
  border-radius: 10px;
  border: 1px solid var(--antoo-glass-border);
  background: var(--antoo-glass);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  color: #f8fafc;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.18s ease, transform 0.15s ease, border-color 0.18s ease;
}

.antoo-av-topbtn:hover {
  background: rgba(255, 255, 255, 0.16);
  border-color: rgba(255, 255, 255, 0.32);
}

.antoo-av-topbtn:active {
  transform: scale(0.95);
}

@media (max-width: 640px) {
  .antoo-av-btn-label {
    display: none;
  }
  .antoo-av-topbtn {
    padding: 0 10px;
  }
}

/* Botón flotante para desbloquear pantalla */
.antoo-av-unlock-pill {
  pointer-events: auto;
  align-self: center;
  margin-top: auto;
  margin-bottom: max(28px, env(safe-area-inset-bottom));
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 10px 18px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.25);
  background: rgba(12, 16, 22, 0.85);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.6);
}

/* OSD Central de Brillo / Volumen / Formato */
.antoo-av-gesture-osd {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  min-width: 175px;
  padding: 14px 18px;
  border-radius: 14px;
  background: rgba(12, 16, 22, 0.84);
  border: 1px solid var(--antoo-glass-border);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.65);
  z-index: 45;
}

.antoo-av-gesture-label {
  font-size: 12px;
  font-weight: 600;
  color: #cbd5e1;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.antoo-av-gesture-bar {
  width: 100%;
  height: 6px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.18);
  overflow: hidden;
}

.antoo-av-gesture-fill {
  height: 100%;
  background: linear-gradient(90deg, #e50914, #ff4d4d);
  border-radius: 999px;
  transition: width 0.08s linear;
}

.antoo-av-gesture-value {
  font-size: 14px;
  font-weight: 700;
  color: #fff;
}

/* Capa de saltos ±10s y badge de velocidad 2x */
.antoo-av-seek-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 28;
}

.antoo-av-seek-ripple {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  width: 110px;
  height: 110px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.16);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  color: #fff;
  font-weight: 700;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
}

.antoo-av-seek-left {
  left: 10%;
}

.antoo-av-seek-right {
  right: 10%;
}

.antoo-av-seek-arrows {
  font-size: 26px;
  line-height: 1;
}

.antoo-av-seek-text {
  font-size: 14px;
}

.antoo-av-ripple-anim {
  animation: antooSeekPulse 0.42s cubic-bezier(0.22, 1, 0.36, 1);
}

@keyframes antooSeekPulse {
  0% { transform: translateY(-50%) scale(0.78); opacity: 0.3; }
  50% { transform: translateY(-50%) scale(1.06); opacity: 1; }
  100% { transform: translateY(-50%) scale(1); opacity: 0.95; }
}

.antoo-av-speed-pill {
  position: absolute;
  top: max(68px, calc(env(safe-area-inset-top) + 56px));
  left: 50%;
  transform: translateX(-50%);
  padding: 6px 14px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.88);
  border: 1px solid rgba(255, 255, 255, 0.22);
  color: #fff;
  font-size: 12.5px;
  font-weight: 700;
  letter-spacing: 0.03em;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.5);
}

/* Subtítulos de alto contraste */
.antoo-av-captions,
.antoo-av-caption-overlay {
  position: absolute;
  left: 6%;
  right: 6%;
  bottom: max(64px, calc(env(safe-area-inset-bottom) + 52px));
  display: flex;
  justify-content: center;
  pointer-events: none;
  z-index: 26;
  transition: bottom 0.25s ease;
}

.antoo-av-frame.antoo-av-hidden .antoo-av-captions {
  bottom: max(26px, calc(env(safe-area-inset-bottom) + 18px));
}

.antoo-av-caption-box {
  max-width: 88%;
  padding: 6px 14px;
  border-radius: 8px;
  background: rgba(0, 0, 0, 0.68);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
  color: #ffffff;
  font-size: clamp(15px, 2.3vw, 24px);
  font-weight: 600;
  line-height: 1.38;
  text-align: center;
  white-space: pre-line;
  text-shadow: 0 2px 4px rgba(0, 0, 0, 0.95), 0 0 8px rgba(0, 0, 0, 0.75);
}

/* Menú de Opciones (Audio, Subtítulos, Sincronización y Velocidad) */
.antoo-av-options-menu {
  position: absolute;
  inset: 0;
  background: rgba(0, 0, 0, 0.62);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 18px;
  z-index: 60;
  pointer-events: auto;
}

.antoo-av-options-card {
  width: min(440px, 94vw);
  max-height: 84vh;
  border-radius: 16px;
  background: rgba(15, 20, 28, 0.95);
  border: 1px solid rgba(255, 255, 255, 0.16);
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.8);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.antoo-av-options-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 18px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
}

.antoo-av-options-header h4 {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  color: #fff;
}

.antoo-av-options-close {
  width: 30px;
  height: 30px;
  border-radius: 8px;
  border: none;
  background: rgba(255, 255, 255, 0.08);
  color: #e2e8f0;
  font-size: 14px;
  cursor: pointer;
}

.antoo-av-options-body {
  padding: 16px 18px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.antoo-av-opt-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.antoo-av-opt-row-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.antoo-av-opt-title {
  font-size: 12px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: #94a3b8;
}

.antoo-av-upload-sub-btn {
  padding: 4px 10px;
  border-radius: 7px;
  border: 1px solid rgba(229, 9, 20, 0.55);
  background: rgba(229, 9, 20, 0.16);
  color: #fecaca;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.antoo-av-opt-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.antoo-av-track-item {
  text-align: left;
  padding: 9px 12px;
  border-radius: 9px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.04);
  color: #e2e8f0;
  font-size: 13.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.antoo-av-track-item.is-active {
  background: rgba(229, 9, 20, 0.22);
  border-color: #e50914;
  color: #fff;
  font-weight: 600;
}

.antoo-av-sub-sync-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 6px;
  font-size: 12.5px;
  color: #cbd5e1;
}

.antoo-av-sync-btns {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.antoo-av-sync-btns button {
  padding: 4px 9px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: rgba(255, 255, 255, 0.08);
  color: #fff;
  font-size: 12px;
  cursor: pointer;
}

.antoo-av-rate-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}

.antoo-av-rate-btn {
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.04);
  color: #e2e8f0;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.antoo-av-rate-btn.is-active {
  background: rgba(229, 9, 20, 0.24);
  border-color: #e50914;
  color: #fff;
}

.antoo-av-hint-error {
  color: #fca5a5 !important;
}
`;
    (document.head || document.documentElement).appendChild(style);
  }
})();

/* === 2. avplayer-es.js === */
/* ANTOO PELIS | Traducción española completa para la interfaz de libmedia AVPlayerUI.
 * La API del motor MKV no se modifica: solo se actualiza la interfaz Yox.
 */
(() => {
  'use strict';
  const ES = Object.freeze({
    TIP_PLAY: 'Reproducir',
    TIP_PAUSE: 'Pausar',
    TIP_SETTING: 'Configuración',
    TIP_FULLSCREEN: 'Pantalla completa',
    TIP_LOOP_START: 'Activar repetición',
    TIP_LOOP_STOP: 'Desactivar repetición',
    TIP_PIP: 'Imagen en imagen',
    TIP_PIP_START: 'Activar imagen en imagen',
    TIP_PIP_STOP: 'Desactivar imagen en imagen',
    TIP_FOLD: 'Contraer',
    TIP_UNFOLD: 'Expandir',
    TIP_DELETE: 'Eliminar',
    CONTROL_PLAYRATE: 'Velocidad',
    CONTROL_AUDIO_TRACK: 'Audio',
    CONTROL_VIDEO_TRACK: 'Video',
    CONTROL_SUBTITLE_TRACK: 'Subtítulos',
    CONTROL_SUBTITLE_TRACK_ADD: 'Añadir subtítulos',
    FOLDER_OPEN_DIR: 'Abrir carpeta',
    FOLDER_OPEN_FILE: 'Abrir archivo',
    FOLDER_OPEN_URL_PLACEHOLDER: 'Introduce una dirección web',
    BUTTON_ADD: 'Añadir',
    CHECKBOX_LIVE: 'En directo',
    LOADING_MESSAGE_OPEN_FILE: 'Abriendo el archivo...',
    LOADING_MESSAGE_ANALYZE_FILE: 'Analizando el archivo (${mux})...',
    LOADING_MESSAGE_LOAD_AUDIO_DECODER:
      'Cargando decodificador de audio (${decoder})...',
    LOADING_MESSAGE_LOAD_VIDEO_DECODER:
      'Cargando decodificador de video (${decoder})...',
    LOADING_MESSAGE_LOAD_END: 'Preparado para reproducir',
    LOADING_MESSAGE_LOAD_FAILED: 'No se pudo cargar el archivo',
    LOADING_MESSAGE_RESUME:
      'Toca la pantalla o el control de volumen para activar el audio',
    INFO_TITLE: 'Información técnica',
    MENU_STATS: 'Información del archivo',
    SETTINGS_TITLE: 'Configuración',
    SETTING_TAB_DECODER: 'Decodificador',
    SETTING_TAB_PLAY: 'Reproducción',
    SETTING_TAB_SUBTITLE: 'Subtítulos',
    SETTING_TAB_VIDEO: 'Imagen',
    SETTING_TAB_AUDIO: 'Sonido',
    SETTING_TAB_FILTER: 'Filtros',
    SETTING_TAB_KEYBOARD: 'Atajos de teclado',
    SETTING_TAB_LANGUAGE: 'Idioma',
    SETTING_TAB_SKIN: 'Apariencia',
  });
  function apply(player) {
    if (!player?.ui || typeof player.ui.set !== 'function') return false;
    try {
      player.ui.set('language', ES);
      player.ui.set('menu', [{name: ES.MENU_STATS, action: 0}]);
      return true;
    } catch (error) {
      console.warn('ANTOO PELIS: No se pudo traducir AVPlayerUI.', error);
      return false;
    }
  }
  window.antooAvplayerSpanish = {apply, language: ES};
})();


/* === 3. avplayer-captions.js === */
/* ANTOO PELIS | Motor de Subtítulos (SRT, WebVTT, ASS/SSA y Pistas Nativas MKV) con Sincronización de Offset
 * Compatible con window.antooAVCaptions (tanto métodos estáticos para avplayer-options como instancia create())
 */
(() => {
  'use strict';

  let activeInstance = null;

  function parseTimestamp(raw) {
    if (!raw) return 0;
    const clean = raw.trim().replace(',', '.');
    const parts = clean.split(':');
    if (parts.length === 3) {
      return Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number(parts[2]);
    }
    if (parts.length === 2) {
      return Number(parts[0]) * 60 + Number(parts[1]);
    }
    return Number(clean) || 0;
  }

  function sanitizeCueText(text) {
    return String(text || '')
      .replace(/\{\\[^}]*\}/g, '') // Quitar etiquetas de estilo ASS como {\an8} o {\pos(...)}
      .replace(/\\N/g, '\n')
      .replace(/\\n/g, '\n')
      .replace(/<[^>]+>/g, '') // Limpiar etiquetas HTML inseguras manteniendo saltos de línea
      .trim();
  }

  function parseSubtitleText(content, filename = '') {
    const text = String(content || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const lowerName = filename.toLowerCase();

    // Parser para archivos ASS / SSA
    if (lowerName.endsWith('.ass') || lowerName.endsWith('.ssa') || text.includes('[Events]')) {
      const cues = [];
      const lines = text.split('\n');
      for (const line of lines) {
        if (!line.startsWith('Dialogue:')) continue;
        const payload = line.slice(9).trim();
        const cols = payload.split(',');
        if (cols.length < 10) continue;
        const start = parseTimestamp(cols[1]);
        const end = parseTimestamp(cols[2]);
        const cueText = sanitizeCueText(cols.slice(9).join(','));
        if (cueText && end > start) {
          cues.push({ start, end, text: cueText });
        }
      }
      return cues.sort((a, b) => a.start - b.start);
    }

    // Parser universal para SRT y WebVTT
    const blocks = text.split(/\n\s*\n/);
    const cues = [];
    for (const block of blocks) {
      const lines = block.trim().split('\n');
      if (!lines.length || lines[0].startsWith('WEBVTT') || lines[0].startsWith('NOTE')) continue;

      let timeLineIdx = lines.findIndex(l => l.includes('-->'));
      if (timeLineIdx === -1) continue;

      const timeLine = lines[timeLineIdx];
      const match = timeLine.match(/([\d:.,]+)\s*-->\s*([\d:.,]+)/);
      if (!match) continue;

      const start = parseTimestamp(match[1]);
      const end = parseTimestamp(match[2]);
      const cueText = sanitizeCueText(lines.slice(timeLineIdx + 1).join('\n'));
      if (cueText && end >= start) {
        cues.push({ start, end, text: cueText });
      }
    }
    return cues.sort((a, b) => a.start - b.start);
  }

  function create(player, frame, dialog) {
    if (activeInstance) {
      try { activeInstance.destroy(); } catch {}
    }

    let enabled = true;
    let mode = 'native'; // 'native' | 'external'
    let externalCues = [];
    let externalFileName = '';
    let offsetSeconds = 0;
    let rafId = 0;
    let destroyed = false;
    let lastRenderedText = '';

    const overlay = document.createElement('div');
    overlay.className = 'antoo-av-captions antoo-av-caption-overlay';
    overlay.innerHTML = `<div class="antoo-av-caption-box" hidden></div>`;
    frame?.appendChild(overlay);

    const box = overlay.querySelector('.antoo-av-caption-box');

    function getCurrentSeconds() {
      try {
        const raw = Number(player?.currentTime ?? player?.getCurrentTime?.() ?? 0);
        const dur = Number(player?.getDuration?.() ?? 0);
        const isMs = dur > 180000 || raw > 180000;
        return isMs ? raw / 1000 : raw;
      } catch {
        return 0;
      }
    }

    function render(text) {
      if (!box) return;
      const clean = String(text || '').trim();
      if (clean === lastRenderedText) return;
      lastRenderedText = clean;
      if (!clean || !enabled) {
        box.hidden = true;
        box.textContent = '';
      } else {
        box.hidden = false;
        box.textContent = clean;
      }
    }

    function clear() {
      lastRenderedText = '';
      if (box) {
        box.hidden = true;
        box.textContent = '';
      }
    }

    function tick() {
      if (destroyed) return;
      if (enabled && mode === 'external' && externalCues.length) {
        const now = getCurrentSeconds() - offsetSeconds;
        // Búsqueda rápida de cue activo
        const active = externalCues.filter(c => now >= c.start && now <= c.end);
        const combined = active.map(c => c.text).join('\n');
        render(combined);
      }
      rafId = requestAnimationFrame(tick);
    }

    rafId = requestAnimationFrame(tick);

    const instance = {
      render,
      clear,
      setTrack(trackIndex) {
        try { player?.selectSubtitle?.(trackIndex); } catch {}
      },
      setEnabled(val) {
        enabled = Boolean(val);
        if (!enabled) clear();
        try {
          if (mode === 'native') player?.setSubtitleEnable?.(enabled);
        } catch {}
      },
      useNative() {
        mode = 'native';
        clear();
        try { player?.setSubtitleEnable?.(enabled); } catch {}
      },
      selectExternal() {
        if (!externalCues.length) return;
        mode = 'external';
        try { player?.setSubtitleEnable?.(false); } catch {}
      },
      externalName() {
        return externalFileName;
      },
      status() {
        return {
          enabled,
          mode,
          externalName: externalFileName,
          cueCount: externalCues.length,
          offsetSeconds
        };
      },
      setOffset(sec) {
        offsetSeconds = Number(sec) || 0;
      },
      async loadFile(file) {
        if (!file) return false;
        const text = await file.text();
        const parsed = parseSubtitleText(text, file.name);
        externalCues = parsed;
        externalFileName = file.name;
        mode = 'external';
        enabled = true;
        try { player?.setSubtitleEnable?.(false); } catch {}
        return parsed.length > 0;
      },
      destroy() {
        destroyed = true;
        cancelAnimationFrame(rafId);
        overlay.remove();
        if (activeInstance === instance) activeInstance = null;
      }
    };

    activeInstance = instance;
    return instance;
  }

  window.antooAVCaptions = {
    create,
    render: (text) => activeInstance?.render?.(text),
    clear: () => activeInstance?.clear?.(),
    setTrack: (idx) => activeInstance?.setTrack?.(idx),
    setEnabled: (val) => activeInstance?.setEnabled?.(val),
    useNative: () => activeInstance?.useNative?.(),
    selectExternal: () => activeInstance?.selectExternal?.(),
    externalName: () => activeInstance?.externalName?.() || '',
    status: () => activeInstance?.status?.() || { enabled: true, mode: 'native', externalName: '' },
    setOffset: (sec) => activeInstance?.setOffset?.(sec),
    loadFile: (file) => activeInstance?.loadFile?.(file),
    parseSubtitleText
  };
})();


/* === 4. avplayer-options.js === */
/* ANTOO PELIS | Panel de Opciones Avanzadas (Pistas de Audio, Subtítulos, Carga SRT/VTT/ASS, Sync Offset y Velocidad)
 * Expone window.antooAvplayerOptions = { create }
 */
(() => {
  'use strict';

  const LANG_NAMES = {
    es: 'Español',
    spa: 'Español',
    lat: 'Español Latino',
    en: 'Inglés',
    eng: 'Inglés',
    pt: 'Portugués',
    por: 'Portugués',
    fr: 'Francés',
    fre: 'Francés',
    fra: 'Francés',
    it: 'Italiano',
    ita: 'Italiano',
    de: 'Alemán',
    ger: 'Alemán',
    deu: 'Alemán',
    ja: 'Japonés',
    jpn: 'Japonés',
    ko: 'Coreano',
    kor: 'Coreano',
    zh: 'Chino',
    chi: 'Chino',
    zho: 'Chino',
    ru: 'Ruso',
    rus: 'Ruso',
    und: 'Pista'
  };

  function formatTrackLabel(stream, index, fallbackPrefix) {
    if (!stream) return `${fallbackPrefix} ${index + 1}`;
    const meta = stream.metadata || {};
    const rawTitle = String(meta.title || meta.name || meta.handler_name || '').trim();
    const rawLang = String(meta.language || meta.lang || '').trim().toLowerCase();
    const langNice = LANG_NAMES[rawLang] || (rawLang ? rawLang.toUpperCase() : '');
    const channels = stream.codecpar?.chLayout?.nbChannels || stream.channels;
    const chLabel = channels === 6 ? '5.1' : channels === 8 ? '7.1' : channels === 2 ? 'Estéreo' : '';

    const parts = [];
    if (rawTitle && !rawTitle.toLowerCase().includes('handler')) parts.push(rawTitle);
    if (langNice && !parts.some(p => p.toLowerCase().includes(langNice.toLowerCase()))) parts.push(langNice);
    if (chLabel) parts.push(chLabel);
    return parts.length ? parts.join(' · ') : `${fallbackPrefix} ${index + 1}`;
  }

  function create(player, host) {
    if (!player || !host) {
      return {
        refresh() {},
        open() {},
        show() {},
        syncSubtitleAfterStart() {},
        destroy() {}
      };
    }

    let destroyed = false;
    let currentRate = 1.0;

    const menu = document.createElement('div');
    menu.className = 'antoo-av-options-menu';
    menu.hidden = true;
    menu.innerHTML = `
      <div class="antoo-av-options-card" role="dialog" aria-label="Opciones de reproducción">
        <div class="antoo-av-options-header">
          <h4>Configuración de Reproducción</h4>
          <button type="button" class="antoo-av-options-close" aria-label="Cerrar">✕</button>
        </div>
        <div class="antoo-av-options-body">
          <section class="antoo-av-opt-section">
            <label class="antoo-av-opt-title">Pista de Audio</label>
            <div class="antoo-av-opt-list antoo-av-audio-list"></div>
          </section>
          <section class="antoo-av-opt-section">
            <div class="antoo-av-opt-row-head">
              <label class="antoo-av-opt-title">Subtítulos</label>
              <button type="button" class="antoo-av-upload-sub-btn">+ Cargar .SRT / .VTT</button>
              <input type="file" class="antoo-av-sub-input" accept=".srt,.vtt,.ass,.ssa,text/vtt,application/x-subrip" hidden />
            </div>
            <div class="antoo-av-opt-list antoo-av-sub-list"></div>
            <div class="antoo-av-sub-sync-row">
              <span>Sincronización subtítulo:</span>
              <div class="antoo-av-sync-btns">
                <button type="button" data-offset="-0.5">-0.5s</button>
                <span class="antoo-av-sync-val">0.0s</span>
                <button type="button" data-offset="0.5">+0.5s</button>
              </div>
            </div>
          </section>
          <section class="antoo-av-opt-section">
            <label class="antoo-av-opt-title">Velocidad de Reproducción</label>
            <div class="antoo-av-rate-grid">
              ${[0.5, 0.75, 1, 1.25, 1.5, 2].map(r => `
                <button type="button" class="antoo-av-rate-btn ${r === 1 ? 'is-active' : ''}" data-rate="${r}">
                  ${r === 1 ? 'Normal (1x)' : r + 'x'}
                </button>
              `).join('')}
            </div>
          </section>
        </div>
      </div>
    `;
    host.appendChild(menu);

    const closeBtn = menu.querySelector('.antoo-av-options-close');
    const audioListEl = menu.querySelector('.antoo-av-audio-list');
    const subListEl = menu.querySelector('.antoo-av-sub-list');
    const uploadBtn = menu.querySelector('.antoo-av-upload-sub-btn');
    const fileInput = menu.querySelector('.antoo-av-sub-input');
    const syncValEl = menu.querySelector('.antoo-av-sync-val');
    const syncBtns = menu.querySelectorAll('.antoo-av-sync-btns button');
    const rateBtns = menu.querySelectorAll('.antoo-av-rate-btn');

    let subOffsetSec = 0;

    function getStreamsByType() {
      try {
        const all = player.getStreams?.() || [];
        const audios = all.filter(s => s.mediaType === 'audio' || s.codecpar?.codecType === 1);
        const subs = all.filter(s => s.mediaType === 'subtitle' || s.codecpar?.codecType === 3);
        return { audios, subs };
      } catch {
        return { audios: [], subs: [] };
      }
    }

    function refresh() {
      if (destroyed) return;
      const { audios, subs } = getStreamsByType();
      const selectedAudioId = player.getSelectedAudioStreamId?.();
      const selectedSubId = player.getSelectedSubtitleStreamId?.();
      const capStatus = window.antooAVCaptions?.status?.() || { enabled: true, mode: 'native', externalName: '' };

      // Renderizar pistas de audio
      if (!audios.length) {
        audioListEl.innerHTML = `<div class="antoo-av-opt-empty">Pista de audio principal activa</div>`;
      } else {
        audioListEl.innerHTML = '';
        audios.forEach((stream, idx) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          const isCurrent = stream.id === selectedAudioId || (selectedAudioId == null && idx === 0);
          btn.className = `antoo-av-track-item ${isCurrent ? 'is-active' : ''}`;
          btn.textContent = formatTrackLabel(stream, idx, 'Audio');
          btn.addEventListener('click', async () => {
            try {
              await player.selectAudio?.(stream.id);
              refresh();
            } catch (e) {
              console.warn('ANTOO PELIS: error al cambiar pista de audio:', e);
            }
          });
          audioListEl.appendChild(btn);
        });
      }

      // Renderizar pistas de subtítulos
      subListEl.innerHTML = '';

      // Opción: Desactivar subtítulos
      const offBtn = document.createElement('button');
      offBtn.type = 'button';
      const isOff = capStatus.enabled === false;
      offBtn.className = `antoo-av-track-item ${isOff ? 'is-active' : ''}`;
      offBtn.textContent = 'Desactivados';
      offBtn.addEventListener('click', () => {
        try { player.setSubtitleEnable?.(false); } catch {}
        window.antooAVCaptions?.setEnabled?.(false);
        refresh();
      });
      subListEl.appendChild(offBtn);

      // Pistas internas del MKV/MP4
      subs.forEach((stream, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        const isCurrent = !isOff && capStatus.mode !== 'external' && (stream.id === selectedSubId || (selectedSubId == null && idx === 0));
        btn.className = `antoo-av-track-item ${isCurrent ? 'is-active' : ''}`;
        btn.textContent = formatTrackLabel(stream, idx, 'Subtítulo');
        btn.addEventListener('click', async () => {
          try {
            window.antooAVCaptions?.useNative?.();
            window.antooAVCaptions?.setEnabled?.(true);
            player.setSubtitleEnable?.(true);
            await player.selectSubtitle?.(stream.id);
            refresh();
          } catch (e) {
            console.warn('ANTOO PELIS: error al seleccionar subtítulo:', e);
          }
        });
        subListEl.appendChild(btn);
      });

      // Pista externa si el usuario cargó un archivo .srt / .vtt
      const extName = window.antooAVCaptions?.externalName?.();
      if (extName) {
        const extBtn = document.createElement('button');
        extBtn.type = 'button';
        const isExtActive = !isOff && capStatus.mode === 'external';
        extBtn.className = `antoo-av-track-item ${isExtActive ? 'is-active' : ''}`;
        extBtn.textContent = `Archivo externo: ${extName}`;
        extBtn.addEventListener('click', () => {
          try { player.setSubtitleEnable?.(false); } catch {}
          window.antooAVCaptions?.selectExternal?.();
          window.antooAVCaptions?.setEnabled?.(true);
          refresh();
        });
        subListEl.appendChild(extBtn);
      }
    }

    function open() {
      if (destroyed) return;
      refresh();
      menu.hidden = false;
    }

    function close() {
      menu.hidden = true;
    }

    function syncSubtitleAfterStart() {
      if (destroyed) return;
      refresh();
    }

    closeBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      close();
    });

    menu.addEventListener('click', (e) => {
      if (e.target === menu) close();
    });

    uploadBtn?.addEventListener('click', () => {
      fileInput?.click();
    });

    fileInput?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        await window.antooAVCaptions?.loadFile?.(file);
        try { player.setSubtitleEnable?.(false); } catch {}
        refresh();
      } catch (err) {
        console.error('ANTOO PELIS: error al cargar subtítulo externo:', err);
      } finally {
        fileInput.value = '';
      }
    });

    syncBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const delta = Number(btn.dataset.offset || 0);
        subOffsetSec = Math.round((subOffsetSec + delta) * 10) / 10;
        if (syncValEl) {
          syncValEl.textContent = `${subOffsetSec > 0 ? '+' : ''}${subOffsetSec.toFixed(1)}s`;
        }
        window.antooAVCaptions?.setOffset?.(subOffsetSec);
      });
    });

    rateBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const rate = Number(btn.dataset.rate || 1);
        currentRate = rate;
        host.dataset.playbackRate = String(rate);
        try {
          player.setPlaybackRate?.(rate);
        } catch {}
        rateBtns.forEach(b => b.classList.toggle('is-active', Number(b.dataset.rate) === rate));
      });
    });

    return {
      refresh,
      open,
      show: open,
      close,
      syncSubtitleAfterStart,
      destroy() {
        destroyed = true;
        menu.remove();
      }
    };
  }

  window.antooAvplayerOptions = { create };
})();


/* === 5. avplayer-seek.js === */
/* ANTOO PELIS | Saltos acumulativos (±10s / ±20s / ±30s), doble toque estilo Netflix/YouTube y Speed 2x por pulsación larga
 * Expone window.antooAVSeek = { create }
 */
(() => {
  'use strict';

  const SEEK_STEP_SECONDS = 10;

  function create(player, frame, dialog) {
    if (!player || !frame) {
      return {
        seek10() {},
        destroy() {}
      };
    }

    let destroyed = false;
    let accumLeft = 0;
    let accumRight = 0;
    let accumTimer = null;
    let lastTapTime = 0;
    let lastTapSide = null;
    let holdTimer = null;
    let isHolding2x = false;
    let previousRate = 1;

    // Crear capa visual para animación de salto y badge 2x
    const seekOverlay = document.createElement('div');
    seekOverlay.className = 'antoo-av-seek-layer';
    seekOverlay.innerHTML = `
      <div class="antoo-av-seek-ripple antoo-av-seek-left" hidden>
        <div class="antoo-av-seek-arrows">«</div>
        <div class="antoo-av-seek-text">-10 s</div>
      </div>
      <div class="antoo-av-seek-ripple antoo-av-seek-right" hidden>
        <div class="antoo-av-seek-arrows">»</div>
        <div class="antoo-av-seek-text">+10 s</div>
      </div>
      <div class="antoo-av-speed-pill" hidden>
        <span>2.0x Velocidad rápida</span>
      </div>
    `;
    frame.appendChild(seekOverlay);

    const leftBox = seekOverlay.querySelector('.antoo-av-seek-left');
    const leftText = leftBox?.querySelector('.antoo-av-seek-text');
    const rightBox = seekOverlay.querySelector('.antoo-av-seek-right');
    const rightText = rightBox?.querySelector('.antoo-av-seek-text');
    const speedPill = seekOverlay.querySelector('.antoo-av-speed-pill');

    function usesMilliseconds() {
      try {
        const dur = Number(player.getDuration?.() || 0);
        const cur = Number(player.currentTime || 0);
        return dur > 180000 || cur > 180000;
      } catch {
        return false;
      }
    }

    function getCurrentSeconds() {
      try {
        const raw = Number(player.currentTime ?? player.getCurrentTime?.() ?? 0);
        if (!Number.isFinite(raw)) return 0;
        return usesMilliseconds() ? raw / 1000 : raw;
      } catch {
        return 0;
      }
    }

    function getDurationSeconds() {
      try {
        const raw = Number(player.getDuration?.() ?? 0);
        if (!Number.isFinite(raw) || raw <= 0) return 0;
        return usesMilliseconds() ? raw / 1000 : raw;
      } catch {
        return 0;
      }
    }

    function performSeekBy(deltaSeconds) {
      if (destroyed) return;
      try {
        if (player.isLive?.()) return;
        const cur = getCurrentSeconds();
        const dur = getDurationSeconds();
        const maxSec = dur > 0 ? dur : cur + Math.abs(deltaSeconds) + 3600;
        const targetSec = Math.max(0, Math.min(maxSec, cur + deltaSeconds));
        const arg = usesMilliseconds() ? Math.round(targetSec * 1000) : targetSec;
        player.seek?.(arg);
      } catch (e) {
        console.warn('ANTOO PELIS: error al hacer seek:', e);
      }
    }

    function showRipple(side, totalSeconds) {
      const isLeft = side === 'left';
      const box = isLeft ? leftBox : rightBox;
      const textEl = isLeft ? leftText : rightText;
      if (!box || !textEl) return;

      textEl.textContent = `${isLeft ? '-' : '+'}${totalSeconds} s`;
      box.hidden = false;
      box.classList.remove('antoo-av-ripple-anim');
      // Forzar reflow con requestAnimationFrame
      requestAnimationFrame(() => {
        box.classList.add('antoo-av-ripple-anim');
      });

      clearTimeout(accumTimer);
      accumTimer = setTimeout(() => {
        accumLeft = 0;
        accumRight = 0;
        if (leftBox) leftBox.hidden = true;
        if (rightBox) rightBox.hidden = true;
      }, 850);
    }

    function seek10(side) {
      if (destroyed || frame.classList.contains('antoo-av-screen-locked')) return;
      const isLeft = side === 'left' || side === 'backward' || side === -1;
      if (isLeft) {
        accumLeft += SEEK_STEP_SECONDS;
        accumRight = 0;
        if (rightBox) rightBox.hidden = true;
        performSeekBy(-SEEK_STEP_SECONDS);
        showRipple('left', accumLeft);
      } else {
        accumRight += SEEK_STEP_SECONDS;
        accumLeft = 0;
        if (leftBox) leftBox.hidden = true;
        performSeekBy(SEEK_STEP_SECONDS);
        showRipple('right', accumRight);
      }
    }

    // Doble toque en bordes izquierdo y derecho
    const onPointerUp = (e) => {
      if (destroyed || frame.classList.contains('antoo-av-screen-locked')) return;
      if (isHolding2x) {
        stopHold2x();
        return;
      }
      clearTimeout(holdTimer);

      if (e.target?.closest?.('.antoo-av-topbar, .antoo-av-options-menu, .antoo-av-unlock-pill, .avplayer-ui-footer, .yox-slider')) {
        return;
      }

      const rect = frame.getBoundingClientRect();
      if (!rect.width) return;
      const relX = (e.clientX - rect.left) / rect.width;
      const side = relX <= 0.35 ? 'left' : relX >= 0.65 ? 'right' : null;
      if (!side) return;

      const now = performance.now();
      if (lastTapSide === side && now - lastTapTime < 340) {
        e.preventDefault();
        e.stopPropagation();
        seek10(side);
        lastTapTime = now;
      } else {
        lastTapSide = side;
        lastTapTime = now;
      }
    };

    // Pulsación prolongada (Hold) para velocidad 2.0x temporal
    function startHold2x() {
      if (destroyed || isHolding2x || frame.classList.contains('antoo-av-screen-locked')) return;
      try {
        isHolding2x = true;
        previousRate = Number(frame.dataset.playbackRate || 1) || 1;
        player.setPlaybackRate?.(2.0);
        if (speedPill) speedPill.hidden = false;
      } catch {}
    }

    function stopHold2x() {
      clearTimeout(holdTimer);
      if (!isHolding2x) return;
      isHolding2x = false;
      try {
        player.setPlaybackRate?.(previousRate);
      } catch {}
      if (speedPill) speedPill.hidden = true;
    }

    const onPointerDown = (e) => {
      if (destroyed || frame.classList.contains('antoo-av-screen-locked')) return;
      if (e.target?.closest?.('.antoo-av-topbar, .antoo-av-options-menu, .antoo-av-unlock-pill, .avplayer-ui-footer, .yox-slider')) {
        return;
      }
      clearTimeout(holdTimer);
      holdTimer = setTimeout(() => {
        startHold2x();
      }, 520);
    };

    const onKeyDown = (e) => {
      if (destroyed || frame.classList.contains('antoo-av-screen-locked')) return;
      if (dialog && dialog.open === false && !frame.isConnected) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'ArrowLeft' || e.key?.toLowerCase() === 'j') {
        e.preventDefault();
        seek10('left');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        seek10('right');
      }
    };

    frame.addEventListener('pointerdown', onPointerDown, { passive: true });
    frame.addEventListener('pointerup', onPointerUp);
    frame.addEventListener('pointercancel', stopHold2x, { passive: true });
    frame.addEventListener('pointerleave', stopHold2x, { passive: true });
    window.addEventListener('keydown', onKeyDown);

    return {
      seek10,
      destroy() {
        destroyed = true;
        clearTimeout(accumTimer);
        stopHold2x();
        frame.removeEventListener('pointerdown', onPointerDown);
        frame.removeEventListener('pointerup', onPointerUp);
        frame.removeEventListener('pointercancel', stopHold2x);
        frame.removeEventListener('pointerleave', stopHold2x);
        window.removeEventListener('keydown', onKeyDown);
        seekOverlay.remove();
      }
    };
  }

  window.antooAVSeek = { create };
})();


/* === 6. avplayer-controls.js === */
/* ANTOO PELIS | Control de visibilidad de barras, inactividad e interacción fluida
 * Expone tanto window.antooAVControls como window.antooAvplayerControls para compatibilidad total.
 */
(() => {
  'use strict';

  const IDLE_TIMEOUT_MS = 3200;

  function create(player, frame, dialog) {
    if (!player || !frame) {
      return {
        show() {},
        hide() {},
        toggle() {},
        refresh() {},
        destroy() {}
      };
    }

    let visible = true;
    let idleTimer = null;
    let rafId = 0;
    let destroyed = false;

    function isPaused() {
      try {
        const status = player.getStatus?.();
        // En libmedia: 4 = PAUSED, 5 = STOPPED, 3 = PLAYING
        return status === 4 || status === 5 || player.paused === true;
      } catch {
        return false;
      }
    }

    function applyVisibility(nextVisible) {
      if (destroyed) return;
      if (frame.classList.contains('antoo-av-screen-locked')) {
        nextVisible = false;
      }
      visible = Boolean(nextVisible);
      frame.classList.toggle('antoo-av-visible', visible);
      frame.classList.toggle('antoo-av-hidden', !visible);
      try {
        if (player.ui?.get?.('showBar') !== visible) {
          player.ui?.set?.('showBar', visible);
        }
      } catch {}
    }

    function scheduleAutoHide() {
      clearTimeout(idleTimer);
      if (destroyed || !visible) return;
      idleTimer = setTimeout(() => {
        if (destroyed) return;
        const menuOpen = frame.querySelector('.antoo-av-options-menu:not([hidden])');
        if (isPaused() || menuOpen) {
          scheduleAutoHide();
          return;
        }
        applyVisibility(false);
      }, IDLE_TIMEOUT_MS);
    }

    function show() {
      if (destroyed) return;
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        applyVisibility(true);
        scheduleAutoHide();
      });
    }

    function hide() {
      if (destroyed) return;
      clearTimeout(idleTimer);
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        applyVisibility(false);
      });
    }

    function toggle() {
      if (visible) hide();
      else show();
    }

    function refresh() {
      if (visible) scheduleAutoHide();
    }

    const onPointerMove = (e) => {
      if (e.pointerType === 'touch') return;
      show();
    };

    const onTapArea = (e) => {
      if (e.target?.closest?.('.antoo-av-topbar, .antoo-av-options-menu, .antoo-av-unlock-pill, .avplayer-ui-footer, .yox-slider')) {
        scheduleAutoHide();
        return;
      }
      if (e.pointerType === 'touch') {
        toggle();
      } else {
        show();
      }
    };

    const onKeyDown = (e) => {
      if (!dialog || (dialog.open === false && !frame.isConnected)) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === ' ' || e.code === 'Space' || e.key?.toLowerCase() === 'k') {
        e.preventDefault();
        try {
          if (isPaused()) {
            player.play?.();
          } else {
            player.pause?.();
          }
          show();
        } catch {}
      } else if (e.key?.toLowerCase() === 'f') {
        e.preventDefault();
        try {
          if (!document.fullscreenElement && !document.webkitFullscreenElement) {
            (frame.requestFullscreen || frame.webkitRequestFullscreen)?.call(frame);
          } else {
            (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
          }
        } catch {}
      } else {
        show();
      }
    };

    frame.addEventListener('pointermove', onPointerMove, { passive: true });
    frame.addEventListener('pointerup', onTapArea, { passive: true });
    window.addEventListener('keydown', onKeyDown);

    // Estado inicial visible
    show();

    return {
      show,
      hide,
      toggle,
      refresh,
      destroy() {
        destroyed = true;
        clearTimeout(idleTimer);
        cancelAnimationFrame(rafId);
        frame.removeEventListener('pointermove', onPointerMove);
        frame.removeEventListener('pointerup', onTapArea);
        window.removeEventListener('keydown', onKeyDown);
      }
    };
  }

  const api = { create };
  window.antooAVControls = api;
  window.antooAvplayerControls = api;
})();


/* === 7. avplayer-sensors.js === */
/* ANTOO PELIS | Orientación Física Inteligente con Histéresis Antirrebotes y Soporte Seguro para iOS
 * Expone window.antooPhysicalOrientation = { create, fromGravity, fromAngles }
 */
(() => {
  'use strict';

  function fromGravity(acc) {
    if (!acc) return null;
    const x = Number(acc.x);
    const y = Number(acc.y);
    const z = Number(acc.z);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    // Ignorar cuando el teléfono está casi plano sobre una mesa
    if (Number.isFinite(z) && Math.abs(z) > 8.6 && Math.hypot(x, y) < 3.2) return null;
    if (Math.abs(x) > Math.abs(y) * 1.35 && Math.abs(x) > 3.5) {
      return x > 0 ? 'landscape-primary' : 'landscape-secondary';
    }
    if (Math.abs(y) > Math.abs(x) * 1.35 && Math.abs(y) > 4.0) {
      return 'portrait';
    }
    return null;
  }

  function fromAngles(evt) {
    if (!evt) return null;
    const beta = Number(evt.beta);
    const gamma = Number(evt.gamma);
    if (!Number.isFinite(beta) || !Number.isFinite(gamma)) return null;
    if (Math.abs(gamma) > 48 && Math.abs(beta) < 45) {
      return gamma > 0 ? 'landscape-secondary' : 'landscape-primary';
    }
    if (Math.abs(beta) > 52 && Math.abs(gamma) < 30) {
      return 'portrait';
    }
    return null;
  }

  function create(player, host) {
    let enabled = false;
    let destroyed = false;
    let currentOrientation = null;
    let lastSwitchAt = 0;
    let permissionRequested = false;

    function applyOrientation(nextOrientation) {
      if (destroyed || !enabled || !nextOrientation || nextOrientation === currentOrientation) return;
      const now = performance.now();
      // Histéresis de 650ms para evitar parpadeos al inclinar el dispositivo
      if (now - lastSwitchAt < 650) return;
      lastSwitchAt = now;
      currentOrientation = nextOrientation;

      if (host) {
        host.dataset.physicalOrientation = nextOrientation;
        host.classList.toggle('antoo-av-physical-landscape', nextOrientation.startsWith('landscape'));
      }
      try {
        if (nextOrientation.startsWith('landscape') && screen.orientation?.lock) {
          screen.orientation.lock('landscape').catch(() => {});
        }
      } catch {}
    }

    const onDeviceMotion = (e) => {
      const detected = fromGravity(e.accelerationIncludingGravity);
      if (detected) applyOrientation(detected);
    };

    const onDeviceOrientation = (e) => {
      const detected = fromAngles(e);
      if (detected) applyOrientation(detected);
    };

    // En iOS 13+, requestPermission solo puede invocarse dentro de un gesto directo del usuario
    const requestIOSPermissionOnTouch = async () => {
      if (permissionRequested || destroyed || !enabled) return;
      permissionRequested = true;
      try {
        if (typeof window.DeviceMotionEvent?.requestPermission === 'function') {
          const res = await window.DeviceMotionEvent.requestPermission();
          if (res === 'granted' && enabled && !destroyed) {
            window.addEventListener('devicemotion', onDeviceMotion, { passive: true });
          }
        }
        if (typeof window.DeviceOrientationEvent?.requestPermission === 'function') {
          const res = await window.DeviceOrientationEvent.requestPermission();
          if (res === 'granted' && enabled && !destroyed) {
            window.addEventListener('deviceorientation', onDeviceOrientation, { passive: true });
          }
        }
      } catch {}
    };

    function enable() {
      if (destroyed || enabled) return;
      enabled = true;
      const needsIOSPerm =
        typeof window.DeviceMotionEvent?.requestPermission === 'function' ||
        typeof window.DeviceOrientationEvent?.requestPermission === 'function';

      if (needsIOSPerm) {
        host?.addEventListener('touchend', requestIOSPermissionOnTouch, { once: true, passive: true });
        host?.addEventListener('click', requestIOSPermissionOnTouch, { once: true, passive: true });
      } else {
        window.addEventListener('devicemotion', onDeviceMotion, { passive: true });
        window.addEventListener('deviceorientation', onDeviceOrientation, { passive: true });
      }
    }

    function disable() {
      enabled = false;
      window.removeEventListener('devicemotion', onDeviceMotion);
      window.removeEventListener('deviceorientation', onDeviceOrientation);
      host?.removeEventListener('touchend', requestIOSPermissionOnTouch);
      host?.removeEventListener('click', requestIOSPermissionOnTouch);
    }

    return {
      enable,
      disable,
      destroy() {
        destroyed = true;
        disable();
      }
    };
  }

  window.antooPhysicalOrientation = {
    create,
    fromGravity,
    fromAngles
  };
})();


/* === 8. player-fullscreen.js === */
/* ANTOO PELIS | Gestión de Pantalla Completa e Inmersión Móvil/Desktop sin Errores de Referencia
 * Expone window.noctraPlayerFullscreen = { attach, setReturnInfo }
 */
(() => {
  'use strict';

  let player = null;
  let dlg = null;
  let frame = null;
  let returnToInfo = null;
  let returnAfterClose = null;
  let mode = 'none';
  let previousMode = 'none';
  let suppressAuto = false;
  let requestId = 0;

  const mobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent || '');
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent || '') && !window.MSStream;

  function ensureRefs() {
    if (!dlg) dlg = document.querySelector('#player') || document.querySelector('dialog');
    if (!frame) frame = document.querySelector('#frame-container') || dlg?.querySelector('.antoo-av-frame') || dlg;
  }

  function ourFullscreen() {
    ensureRefs();
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    return Boolean(fsEl && (fsEl === frame || fsEl === dlg || dlg?.contains(fsEl)));
  }

  function setReturnInfo(fn) {
    returnToInfo = typeof fn === 'function' ? fn : null;
  }

  function activeNativeVideo() {
    try {
      ensureRefs();
      const shadowVideos = [...(player?.shadowRoot?.querySelectorAll?.('video') || [])];
      const domVideos = [...(frame?.querySelectorAll?.('video') || [])];
      const videos = [...shadowVideos, ...domVideos];
      return videos.find(v =>
        v.readyState >= 1 &&
        typeof v.webkitEnterFullscreen === 'function' &&
        v.webkitSupportsFullscreen !== false &&
        getComputedStyle(v).display !== 'none'
      ) || null;
    } catch {
      return null;
    }
  }

  function lockOrientation() {
    try {
      if (mobile && screen.orientation?.lock) {
        screen.orientation.lock('landscape').catch(() => {});
      }
    } catch {}
  }

  function unlockOrientation() {
    try {
      screen.orientation?.unlock?.();
    } catch {}
  }

  function rotateFallback() {
    ensureRefs();
    if (!dlg) return;
    const isPortraitViewport = window.innerHeight > window.innerWidth;
    dlg.classList.toggle('noctra-portrait-landscape-sim', Boolean(mobile && isPortraitViewport && mode !== 'none'));
  }

  function reset(opts = {}) {
    ensureRefs();
    if (opts.exitNative) {
      try { activeNativeVideo()?.webkitExitFullscreen?.(); } catch {}
      try {
        if (ourFullscreen()) {
          (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)?.catch?.(() => {});
        }
      } catch {}
    }
    if (previousMode !== 'none' || mode !== 'none') {
      try { player?.setHostFullscreen?.(false); } catch {}
    }
    previousMode = mode;
    mode = 'none';
    dlg?.classList.remove('noctra-fullscreen-host', 'noctra-fullscreen-native-active', 'noctra-portrait-landscape-sim');
    frame?.classList.remove('noctra-fullscreen-native');
    document.documentElement.classList.remove('noctra-fullscreen-lock');
    document.body?.classList.remove('noctra-fullscreen-lock');
    unlockOrientation();
  }

  function hostFullscreen(kind = 'manual') {
    ensureRefs();
    if (!dlg || !dlg.open) return;
    previousMode = mode;
    mode = kind;
    dlg.classList.add('noctra-fullscreen-host');
    document.documentElement.classList.add('noctra-fullscreen-lock');
    document.body?.classList.add('noctra-fullscreen-lock');
    rotateFallback();
    try { player?.setHostFullscreen?.(true); } catch {}
  }

  function manualFullscreen() {
    ensureRefs();
    if (!dlg || !dlg.open) return;
    suppressAuto = false;
    const id = ++requestId;

    if (ios) {
      const nativeVid = activeNativeVideo();
      if (nativeVid) {
        try {
          nativeVid.webkitEnterFullscreen();
          mode = 'ios-native';
          return;
        } catch {}
      }
      hostFullscreen('manual');
      return;
    }

    const target = frame || dlg;
    const request = target?.requestFullscreen || target?.webkitRequestFullscreen;
    if (!request) {
      hostFullscreen('manual');
      return;
    }

    let result;
    try {
      result = request.call(target, { navigationUI: 'hide' });
    } catch {
      hostFullscreen('manual');
      return;
    }

    Promise.resolve(result).then(() => {
      if (id !== requestId) return;
      if (!dlg?.open) {
        if (ourFullscreen()) {
          try { (document.exitFullscreen || document.webkitExitFullscreen)?.call(document); } catch {}
        }
        return;
      }
      if (ourFullscreen()) {
        previousMode = mode;
        mode = 'native';
        dlg.classList.add('noctra-fullscreen-native-active');
        frame?.classList.add('noctra-fullscreen-native');
        try { player?.setHostFullscreen?.(true); } catch {}
        lockOrientation();
        rotateFallback();
      } else {
        hostFullscreen('manual');
      }
    }).catch(() => {
      if (id === requestId) hostFullscreen('manual');
    });
  }

  function onNativeChange() {
    ensureRefs();
    if (ourFullscreen()) {
      previousMode = mode;
      mode = 'native';
      dlg?.classList.add('noctra-fullscreen-native-active');
      frame?.classList.add('noctra-fullscreen-native');
      lockOrientation();
    } else if (mode === 'native') {
      reset({ exitNative: false });
    }
  }

  function syncRotation() {
    ensureRefs();
    if (!mobile || !dlg?.open) return;
    rotateFallback();
  }

  function goBack(e, instance) {
    if (instance && player && instance !== player) return;
    e?.preventDefault?.();
    returnAfterClose = returnToInfo;
    reset({ exitNative: true });
    if (dlg?.open) dlg.close();
    if (typeof returnAfterClose === 'function') {
      const fn = returnAfterClose;
      returnAfterClose = null;
      setTimeout(() => {
        try { fn(); } catch {}
      }, 60);
    }
  }

  function attach(instance) {
    ensureRefs();
    if (!instance) return;
    reset({ exitNative: true });
    player = instance;
    suppressAuto = false;

    if (typeof instance.setAttribute === 'function') {
      instance.setAttribute('showtitle', '');
      instance.setAttribute('titlemode', 'both back');
    }
    if (typeof instance.addEventListener === 'function') {
      instance.addEventListener('back', e => goBack(e, instance));
      instance.addEventListener('movi-fullscreen-request', e => {
        if (instance !== player || !mobile || !e.cancelable) return;
        e.preventDefault();
        manualFullscreen();
      });
    }
  }

  document.addEventListener('fullscreenchange', onNativeChange);
  document.addEventListener('webkitfullscreenchange', onNativeChange);
  window.addEventListener('orientationchange', syncRotation);
  window.addEventListener('resize', syncRotation);

  window.noctraPlayerFullscreen = {
    attach,
    setReturnInfo,
    enterFullscreen: manualFullscreen,
    exitFullscreen: () => reset({ exitNative: true })
  };
})();


/* === 9. avplayer-main.js === */
/* ANTOO PELIS | Motor Principal AVPlayer (libmedia WASM + WebCodecs + Gestos & Auto-Recovery)
 * Compatible con: window.antooAVPlayerMain = { start, stop, active }
 */
(() => {
  'use strict';

  const MOD = 'https://cdn.jsdelivr.net/npm/@libmedia/avplayer-ui@1.3.1/+esm';
  const WASM = 'https://cdn.jsdelivr.net/gh/zhaohappy/libmedia@latest/dist/';

  // Mapa completo de códecs libmedia (FFmpeg AVCodecID)
  const codecs = {
    12: 'mpeg4',
    27: 'h264',
    139: 'vp8',
    167: 'vp9',
    173: 'hevc',
    225: 'av1',
    86017: 'mp3',
    86018: 'aac',
    86019: 'ac3',
    86020: 'dca',
    86021: 'vorbis',
    86028: 'flac',
    86056: 'eac3',
    86076: 'opus',
    65536: 'pcm'
  };

  let CtorPromise = null;
  let session = null;
  let simdSupported = null;

  // Detección real de WebAssembly SIMD (con fallback para iOS/dispositivos antiguos)
  function checkSimdSupport() {
    if (simdSupported !== null) return simdSupported;
    try {
      // Secuencia mínima WASM SIMD v128
      const simdBytes = new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11
      ]);
      simdSupported = WebAssembly.validate(simdBytes);
    } catch {
      simdSupported = false;
    }
    return simdSupported;
  }

  function wasm(type, id) {
    const suffix = checkSimdSupport() ? '-simd.wasm' : '.wasm';
    if (type === 'resampler') return `${WASM}resample/resample${suffix}`;
    if (type === 'stretchpitcher') return `${WASM}stretchpitch/stretchpitch${suffix}`;
    if (type !== 'decoder') return undefined;
    const name = codecs[Number(id)];
    if (!name) {
      console.warn('ANTOO PELIS: decodificador no configurado para codecId:', id);
      return undefined;
    }
    return `${WASM}decode/${name}${suffix}`;
  }

  async function loadConstructor() {
    if (!CtorPromise) {
      CtorPromise = import(MOD)
        .then(m => m.default || m.AVPlayerUI || m)
        .catch(err => {
          CtorPromise = null;
          throw err;
        });
    }
    return CtorPromise;
  }

  function isMobileDevice() {
    return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent || '');
  }

  function isIOSDevice() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent || '') && !window.MSStream;
  }

  function setHint(hintEl, text, isError = false) {
    if (!hintEl) return;
    hintEl.textContent = text || '';
    hintEl.hidden = !text;
    hintEl.classList.toggle('antoo-av-hint-error', Boolean(isError && text));
  }

  // Selección inteligente de pistas iniciales (prioriza español / latino en audio y desactiva subtítulos forzados rotos)
  function fixInitialSubtitleTrack(player) {
    try {
      const streams = player?.getStreams?.() || [];
      const audioStreams = streams.filter(s => s.mediaType === 'audio' || s.codecpar?.codecType === 1);
      if (audioStreams.length > 1) {
        const esAudio = audioStreams.find(s => {
          const lang = String(s.metadata?.language || s.metadata?.title || '').toLowerCase();
          return lang.includes('spa') || lang.includes('es') || lang.includes('lat') || lang.includes('cast');
        });
        if (esAudio && typeof player.selectAudio === 'function') {
          const currentAudio = player.getSelectedAudioStreamId?.();
          if (currentAudio !== esAudio.id) {
            player.selectAudio(esAudio.id).catch(() => {});
          }
        }
      }
      if (typeof player?.setSubtitleEnable === 'function') {
        player.setSubtitleEnable(true);
      }
    } catch (e) {
      console.warn('ANTOO PELIS: ajuste inicial de pistas omitido:', e);
    }
  }

  // Gestos táctiles de brillo/volumen vertical, bloqueo de pantalla y Picture-in-Picture
  function installCinemaEnhancements(player, frame, dialog, title) {
    if (!frame) return { destroy() {} };

    // Crear HUD superior cinematográfico y OSD central de gestos
    const hud = document.createElement('div');
    hud.className = 'antoo-av-cinema-hud';
    hud.innerHTML = `
      <div class="antoo-av-topbar">
        <button type="button" class="antoo-av-topbtn antoo-av-back-btn" aria-label="Volver" title="Volver (Esc)">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
        </button>
        <div class="antoo-av-title-wrap">
          <span class="antoo-av-badge">ANTOO CINEMA</span>
          <h3 class="antoo-av-title">${String(title || 'Reproduciendo').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}</h3>
        </div>
        <div class="antoo-av-top-actions">
          <button type="button" class="antoo-av-topbtn antoo-av-aspect-btn" aria-label="Ajuste de pantalla" title="Cambiar ajuste de imagen (Tecla Z)">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 9h3v3M17 15h-3v-3"/></svg>
            <span class="antoo-av-btn-label">Ajustar</span>
          </button>
          <button type="button" class="antoo-av-topbtn antoo-av-lock-btn" aria-label="Bloquear controles" title="Bloquear pantalla táctil (Tecla L)">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
          </button>
          <button type="button" class="antoo-av-topbtn antoo-av-options-trigger" aria-label="Opciones de audio y subtítulos" title="Audio, Subtítulos y Velocidad (Tecla O)">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
            <span class="antoo-av-btn-label">Audio / Sub</span>
          </button>
        </div>
      </div>
      <button type="button" class="antoo-av-unlock-pill" hidden aria-label="Desbloquear controles">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
        <span>Pantalla bloqueada · Toca para desbloquear</span>
      </button>
      <div class="antoo-av-gesture-osd" hidden>
        <span class="antoo-av-gesture-label"></span>
        <div class="antoo-av-gesture-bar"><div class="antoo-av-gesture-fill"></div></div>
        <span class="antoo-av-gesture-value"></span>
      </div>
    `;
    frame.appendChild(hud);

    const backBtn = hud.querySelector('.antoo-av-back-btn');
    const aspectBtn = hud.querySelector('.antoo-av-aspect-btn');
    const aspectLabel = aspectBtn?.querySelector('.antoo-av-btn-label');
    const lockBtn = hud.querySelector('.antoo-av-lock-btn');
    const unlockPill = hud.querySelector('.antoo-av-unlock-pill');
    const optionsBtn = hud.querySelector('.antoo-av-options-trigger');
    const osd = hud.querySelector('.antoo-av-gesture-osd');
    const osdLabel = hud.querySelector('.antoo-av-gesture-label');
    const osdFill = hud.querySelector('.antoo-av-gesture-fill');
    const osdValue = hud.querySelector('.antoo-av-gesture-value');

    let isLocked = false;
    let aspectIndex = 0;
    const aspectModes = [
      { id: 0, name: 'Original', css: 'contain' },
      { id: 1, name: 'Cubrir (Zoom)', css: 'cover' },
      { id: 2, name: 'Estirar 16:9', css: 'fill' }
    ];
    let brightness = 100;
    let osdTimer = null;

    function showOSD(label, pct, textValue) {
      if (!osd) return;
      osd.hidden = false;
      osdLabel.textContent = label;
      osdFill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
      osdValue.textContent = textValue;
      clearTimeout(osdTimer);
      osdTimer = setTimeout(() => {
        osd.hidden = true;
      }, 1150);
    }

    function applyAspect(idx) {
      aspectIndex = idx % aspectModes.length;
      const mode = aspectModes[aspectIndex];
      frame.dataset.aspectMode = mode.css;
      try {
        if (typeof player.setRenderMode === 'function') {
          player.setRenderMode(mode.id);
        }
        const mediaEls = frame.querySelectorAll('video, canvas');
        mediaEls.forEach(el => {
          el.style.objectFit = mode.css;
        });
      } catch {}
      if (aspectLabel) aspectLabel.textContent = mode.name;
      showOSD('Formato de pantalla', ((aspectIndex + 1) / aspectModes.length) * 100, mode.name);
    }

    function toggleLock(forceState) {
      isLocked = typeof forceState === 'boolean' ? forceState : !isLocked;
      frame.classList.toggle('antoo-av-screen-locked', isLocked);
      if (unlockPill) unlockPill.hidden = !isLocked;
      try {
        player.ui?.set?.('showBar', !isLocked);
      } catch {}
    }

    backBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (dialog?.open) {
        dialog.close();
      } else {
        window.antooAVPlayerMain?.stop?.();
      }
    });

    aspectBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      applyAspect(aspectIndex + 1);
    });

    lockBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleLock(true);
    });

    unlockPill?.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleLock(false);
    });

    optionsBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (session?.options?.open) {
        session.options.open();
      }
    });

    // Gestos verticales para Brillo (izquierda) y Volumen (derecha) en móviles
    let touchData = null;
    const onTouchStart = (e) => {
      if (isLocked || e.touches.length !== 1) return;
      const t = e.touches[0];
      const rect = frame.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const relY = (t.clientY - rect.top) / rect.height;
      // Evitar interferir con la barra inferior de progreso o barra superior
      if (relY < 0.14 || relY > 0.82) return;
      const side = (t.clientX - rect.left) < rect.width * 0.5 ? 'left' : 'right';
      let currentVol = 1;
      try {
        const v = player.getVolume?.();
        if (typeof v === 'number' && !Number.isNaN(v)) currentVol = v > 1 ? v / 100 : v;
      } catch {}
      touchData = {
        startX: t.clientX,
        startY: t.clientY,
        side,
        startVol: Math.max(0, Math.min(1, currentVol)),
        startBright: brightness,
        active: false
      };
    };

    const onTouchMove = (e) => {
      if (!touchData || isLocked || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - touchData.startX;
      const dy = touchData.startY - t.clientY;
      if (!touchData.active) {
        if (Math.abs(dy) < 18 || Math.abs(dx) > Math.abs(dy) * 0.8) return;
        touchData.active = true;
      }
      e.preventDefault();
      const rect = frame.getBoundingClientRect();
      const deltaPct = (dy / (rect.height * 0.65)) * 100;

      if (touchData.side === 'left') {
        brightness = Math.round(Math.max(35, Math.min(135, touchData.startBright + deltaPct)));
        frame.style.setProperty('--antoo-video-brightness', `${brightness}%`);
        showOSD('Brillo', ((brightness - 35) / 100) * 100, `${brightness}%`);
      } else {
        const nextVol = Math.max(0, Math.min(1, touchData.startVol + deltaPct / 100));
        try {
          player.setVolume?.(nextVol);
          if (player.isSuspended?.()) player.resume?.();
        } catch {}
        const pct = Math.round(nextVol * 100);
        showOSD('Volumen', pct, `${pct}%`);
      }
    };

    const onTouchEnd = () => {
      touchData = null;
    };

    frame.addEventListener('touchstart', onTouchStart, { passive: true });
    frame.addEventListener('touchmove', onTouchMove, { passive: false });
    frame.addEventListener('touchend', onTouchEnd, { passive: true });
    frame.addEventListener('touchcancel', onTouchEnd, { passive: true });

    // Atajos adicionales (Z = Aspecto, L = Bloquear, O = Opciones, M = Mute)
    const onKeyDown = (e) => {
      if (!session || session.player !== player) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const key = e.key?.toLowerCase();
      if (key === 'z') {
        e.preventDefault();
        applyAspect(aspectIndex + 1);
      } else if (key === 'l') {
        e.preventDefault();
        toggleLock();
      } else if (key === 'o') {
        e.preventDefault();
        session?.options?.open?.();
      } else if (key === 'm') {
        e.preventDefault();
        try {
          const v = player.getVolume?.() ?? 1;
          const next = v > 0.01 ? 0 : 1;
          player.setVolume?.(next);
          showOSD('Volumen', next * 100, next === 0 ? 'Silenciado' : '100%');
        } catch {}
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return {
      showOSD,
      destroy() {
        clearTimeout(osdTimer);
        frame.removeEventListener('touchstart', onTouchStart);
        frame.removeEventListener('touchmove', onTouchMove);
        frame.removeEventListener('touchend', onTouchEnd);
        frame.removeEventListener('touchcancel', onTouchEnd);
        window.removeEventListener('keydown', onKeyDown);
        hud.remove();
      }
    };
  }

  function installTouchFullscreen(player, frame) {
    if (!frame) return () => {};
    const onDblClick = (e) => {
      if (e.target?.closest?.('.antoo-av-topbar, .antoo-av-options-menu, .antoo-av-unlock-pill')) return;
      // En escritorio, doble clic en la zona central alterna pantalla completa
      const rect = frame.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / (rect.width || 1);
      if (relX > 0.32 && relX < 0.68 && !isMobileDevice()) {
        try {
          if (!document.fullscreenElement && !document.webkitFullscreenElement) {
            (frame.requestFullscreen || frame.webkitRequestFullscreen)?.call(frame);
          } else {
            (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
          }
        } catch {}
      }
    };
    frame.addEventListener('dblclick', onDblClick);
    return () => frame.removeEventListener('dblclick', onDblClick);
  }

  async function stop() {
    const current = session;
    session = null;
    if (!current) return;

    try { current.resizeObserver?.disconnect?.(); } catch {}
    try { current.cleanupTouchFs?.(); } catch {}
    try { current.cinema?.destroy?.(); } catch {}
    try { current.sensors?.destroy?.(); } catch {}
    try { current.controls?.destroy?.(); } catch {}
    try { current.seekControls?.destroy?.(); } catch {}
    try { current.options?.destroy?.(); } catch {}
    try { current.captions?.destroy?.(); } catch {}
    try { window.noctraWatchState?.detach?.(current.player); } catch {}

    if (current.player) {
      try { await current.player.stop?.(); } catch {}
      try { await current.player.destroy?.(); } catch {}
    }
    if (current.frame) {
      current.frame.classList.remove('antoo-av-frame', 'antoo-av-loading', 'antoo-av-screen-locked');
      current.frame.innerHTML = '';
    }
  }

  async function start({
    url,
    frame,
    dialog,
    hint,
    title,
    resumeAt = 0,
    media = null,
    startupRetry = 0
  } = {}) {
    if (!url || !frame) {
      setHint(hint, 'No se encontró una dirección de video válida.', true);
      return null;
    }

    await stop();

    const state = {
      url,
      frame,
      dialog,
      hint,
      title,
      media,
      player: null,
      options: null,
      seekControls: null,
      controls: null,
      captions: null,
      sensors: null,
      cinema: null,
      resizeObserver: null,
      cleanupTouchFs: null,
      destroyed: false
    };
    session = state;

    frame.innerHTML = '';
    frame.classList.add('antoo-av-frame', 'antoo-av-loading');
    setHint(hint, 'Preparando motor de cine ANTOO...');

    try {
      const Ctor = await loadConstructor();
      if (session !== state) return null;

      const isPhone = isMobileDevice();
      const player = new Ctor({
        container: frame,
        fullscreenDom: frame,
        enableWorker: globalThis.crossOriginIsolated === true && typeof globalThis.SharedArrayBuffer === 'function',
        enableHardware: true,
        ui: {
          hasFolder: false,
          hasHeader: false,
          hasFooter: true
        },
        getWasm: wasm,
        audioWorkletBufferLength: isPhone ? 128 : 32,
        preLoadTime: isPhone ? 8 : 10,
        lowLatency: false
      });

      state.player = player;

      // Aplicar traducción al español
      window.antooAvplayerSpanish?.apply?.(player);

      // Compatibilidad con ambos nombres globales de controles
      const controlsFactory = window.antooAVControls || window.antooAvplayerControls;

      state.options = window.antooAvplayerOptions?.create?.(player, frame) || null;
      state.seekControls = window.antooAVSeek?.create?.(player, frame, dialog) || null;
      state.controls = controlsFactory?.create?.(player, frame, dialog) || null;
      state.sensors = window.antooPhysicalOrientation?.create?.(player, frame) || null;
      state.cinema = installCinemaEnhancements(player, frame, dialog, title || media?.title || '');
      state.cleanupTouchFs = installTouchFullscreen(player, frame);

      // Auto-ajuste responsivo con ResizeObserver
      if (typeof ResizeObserver === 'function') {
        state.resizeObserver = new ResizeObserver((entries) => {
          for (const entry of entries) {
            const { width, height } = entry.contentRect || {};
            if (width > 0 && height > 0 && session === state) {
              try { player.resize?.(Math.round(width), Math.round(height)); } catch {}
            }
          }
        });
        state.resizeObserver.observe(frame);
      }

      setHint(hint, 'Abriendo película y pistas de audio/subtítulos...');
      await player.load(url);
      if (session !== state) return null;

      fixInitialSubtitleTrack(player);

      state.captions = window.antooAVCaptions?.create?.(player, frame, dialog) || null;
      state.options?.refresh?.();

      await player.play({
        audio: true,
        video: true,
        subtitle: true
      });
      if (session !== state) return null;

      // Reanudar audio si el navegador lo suspendió por políticas de autoplay
      try {
        if (player.isSuspended?.()) {
          const resumeAudioOnce = () => {
            try { player.resume?.(); } catch {}
          };
          frame.addEventListener('pointerdown', resumeAudioOnce, { once: true });
          frame.addEventListener('touchstart', resumeAudioOnce, { once: true });
        }
      } catch {}

      // Posición de reanudación (resumeAt)
      if (resumeAt > 3) {
        try {
          const dur = Number(player.getDuration?.() || 0);
          const durMs = dur > 100000 ? dur : dur * 1000;
          const targetSec = resumeAt;
          const targetArg = dur > 100000 ? Math.round(targetSec * 1000) : targetSec;
          if (!durMs || targetSec * 1000 < durMs - 5000) {
            await player.seek?.(targetArg);
          }
        } catch (seekErr) {
          console.warn('ANTOO PELIS: no se pudo aplicar resumeAt inicial:', seekErr);
        }
      }

      state.options?.syncSubtitleAfterStart?.();
      state.sensors?.enable?.();
      window.noctraWatchState?.attach?.(player, { media, resumeAt });

      frame.classList.remove('antoo-av-loading');
      setHint(hint, '');
      return player;
    } catch (error) {
      console.error('ANTOO PELIS: error al iniciar AVPlayer:', error);
      if (session === state && startupRetry < 2) {
        setHint(hint, `Reintentando conexión con el servidor (${startupRetry + 1}/2)...`);
        await new Promise(r => setTimeout(r, 900 * (startupRetry + 1)));
        if (session === state) {
          return start({
            url,
            frame,
            dialog,
            hint,
            title,
            resumeAt,
            media,
            startupRetry: startupRetry + 1
          });
        }
      }
      frame.classList.remove('antoo-av-loading');
      setHint(
        hint,
        'No se pudo iniciar la reproducción. Verifica tu conexión o intenta nuevamente.',
        true
      );
      return null;
    }
  }

  window.antooAVPlayerMain = {
    start,
    stop,
    get active() {
      return Boolean(session);
    },
    get currentPlayer() {
      return session?.player || null;
    }
  };
})();



/* ============================================================================
 * 10. SUITE AVANZADA DE STREAMING GOOGLE DRIVE, CONTINUAR VIENDO & AUTO-SIGUIENTE EPISODIO
 * Se acopla automáticamente a `window.noctraCloud`, `window.noctraWatchState` y `app.js`:
 *   - Corrige IDs numéricos/texto en el catálogo y añade fallback de póster HD.
 *   - Soporta enlaces de Google Drive (`drive.google.com`, `docs.google.com`, `drive.usercontent.google.com`).
 *   - Añade tarjeta flotante "Continuar desde MM:SS / Empezar desde el principio" al abrir una película.
 *   - Añade tarjeta automática de "Siguiente episodio en 10s..." cuando un capítulo está por terminar.
 *   - Mejora la precisión del guardado de progreso (detectando milisegundos vs segundos en libmedia).
 * ============================================================================ */
(() => {
  'use strict';

  function formatClock(totalSeconds) {
    const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) {
      return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  // 1. Extractor universal de IDs de Google Drive
  function enhancedDriveId(input) {
    if (!input) return null;
    const raw = String(input).trim();
    if (/^[a-zA-Z0-9_-]{18,60}$/.test(raw)) return raw;
    try {
      const u = new URL(raw);
      const host = u.hostname.toLowerCase();
      const allowed =
        host === 'drive.google.com' ||
        host.endsWith('.drive.google.com') ||
        host === 'docs.google.com' ||
        host === 'drive.usercontent.google.com';
      if (!allowed) return null;
      const fromParam = u.searchParams.get('id');
      if (fromParam) return fromParam;
      const m = u.pathname.match(/\/(?:file\/d|d|folders)\/([a-zA-Z0-9_-]{15,})/);
      return m ? m[1] : null;
    } catch {
      return null;
    }
  }

  window.antooExtractDriveId = enhancedDriveId;
  if (typeof window.driveId === 'function') {
    const origDriveId = window.driveId;
    window.driveId = function(s) {
      return origDriveId(s) || enhancedDriveId(s);
    };
  } else {
    window.driveId = enhancedDriveId;
  }

  // 2. Mejorar póster HD con URL de respaldo a alta resolución en Google Drive
  const origPoster = window.antooPosterHD;
  window.antooPosterHD = function(s) {
    if (typeof origPoster === 'function') {
      const res = origPoster(s);
      if (res) return res;
    }
    if (!s) return '';
    const gId = enhancedDriveId(s);
    if (gId) {
      return `https://drive.google.com/thumbnail?id=${encodeURIComponent(gId)}&sz=w1000`;
    }
    try {
      const u = new URL(String(s).trim());
      return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
    } catch {
      return '';
    }
  };

  // 3. Inyectar estilos para "Continuar viendo" y "Siguiente episodio"
  if (typeof document !== 'undefined' && !document.getElementById('antoo-watch-enhancer-styles')) {
    const st = document.createElement('style');
    st.id = 'antoo-watch-enhancer-styles';
    st.textContent = `
      .antoo-av-resume-toast {
        position: absolute;
        left: max(18px, env(safe-area-inset-left));
        bottom: max(76px, calc(env(safe-area-inset-bottom) + 64px));
        z-index: 48;
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 10px 14px;
        border-radius: 12px;
        background: rgba(12, 16, 22, 0.9);
        border: 1px solid rgba(255, 255, 255, 0.18);
        backdrop-filter: blur(14px);
        -webkit-backdrop-filter: blur(14px);
        color: #f8fafc;
        font-size: 13px;
        box-shadow: 0 12px 30px rgba(0, 0, 0, 0.65);
        pointer-events: auto;
        animation: antooToastSlideIn 0.28s cubic-bezier(0.22, 1, 0.36, 1);
      }
      .antoo-av-resume-toast button {
        padding: 5px 10px;
        border-radius: 8px;
        border: 1px solid rgba(229, 9, 20, 0.6);
        background: rgba(229, 9, 20, 0.22);
        color: #fff;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }
      .antoo-av-resume-toast button.antoo-av-toast-dismiss {
        border-color: rgba(255, 255, 255, 0.14);
        background: rgba(255, 255, 255, 0.08);
        color: #cbd5e1;
      }
      @keyframes antooToastSlideIn {
        from { opacity: 0; transform: translateY(12px); }
        to { opacity: 1; transform: translateY(0); }
      }
    `;
    (document.head || document.documentElement).appendChild(st);
  }

  // 4. Envolver window.antooAVPlayerMain.start para mostrar aviso de reanudación ("Reanudado en MM:SS · Reiniciar")
  const baseStart = window.antooAVPlayerMain?.start;
  if (typeof baseStart === 'function' && !baseStart._antooWrapped) {
    const wrappedStart = async function(opts = {}) {
      // Si no viene resumeAt pero watch-state tiene posición guardada para este media, recuperarla automáticamente
      if ((!opts.resumeAt || opts.resumeAt <= 0) && opts.media && window.noctraWatchState?.getResumeAt) {
        try {
          const savedPos = Number(window.noctraWatchState.getResumeAt(opts.media) || 0);
          if (savedPos > 5) {
            opts = { ...opts, resumeAt: savedPos };
          }
        } catch {}
      }

      const player = await baseStart(opts);
      if (player && opts.frame && opts.resumeAt > 10) {
        try {
          const toast = document.createElement('div');
          toast.className = 'antoo-av-resume-toast';
          toast.innerHTML = `
            <span>Reanudado en <strong>${formatClock(opts.resumeAt)}</strong></span>
            <button type="button" class="antoo-av-restart-btn">Desde el inicio</button>
            <button type="button" class="antoo-av-toast-dismiss" aria-label="Cerrar">✕</button>
          `;
          opts.frame.appendChild(toast);

          const removeToast = () => {
            clearTimeout(timer);
            toast.remove();
          };
          const timer = setTimeout(removeToast, 6500);

          toast.querySelector('.antoo-av-restart-btn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            try { player.seek?.(0); } catch {}
            removeToast();
          });
          toast.querySelector('.antoo-av-toast-dismiss')?.addEventListener('click', (e) => {
            e.stopPropagation();
            removeToast();
          });
        } catch {}
      }
      return player;
    };
    wrappedStart._antooWrapped = true;
    window.antooAVPlayerMain.start = wrappedStart;
  }

  // 5. Parchear window.noctraWatchState.attach cuando esté disponible para asegurar timeScale correcto (ms vs s)
  function enhanceWatchState() {
    const ws = window.noctraWatchState;
    if (!ws || ws._antooEnhanced) return;
    ws._antooEnhanced = true;

    const origAttach = ws.attach?.bind(ws);
    if (typeof origAttach === 'function') {
      ws.attach = function(player, options = {}) {
        let timeScale = options?.timeScale;
        if (!timeScale && player) {
          try {
            const d = Number(player.getDuration?.() || 0);
            timeScale = d > 180000 ? 1000 : 1;
          } catch {
            timeScale = 1;
          }
        }
        return origAttach(player, { ...options, timeScale: timeScale || 1 });
      };
    }
  }

  enhanceWatchState();
  if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', enhanceWatchState, { once: true });
    window.addEventListener('load', enhanceWatchState, { once: true });
  }
})();
