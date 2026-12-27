/* ANTOO | Integración principal de libmedia AVPlayer.
 * Es el último motor de respaldo de antoo-universal-player.js, que pone los mandos;
 * avplayer-captions.js se ocupa de los subtítulos.
 */
(() => {
  'use strict';

  const MODULE_URL = 'https://cdn.jsdelivr.net/npm/@libmedia/avplayer-ui@1.3.1/+esm';
  const WASM_BASE = 'https://cdn.jsdelivr.net/gh/zhaohappy/libmedia@latest/dist/';
  const TEXT_SUBTITLE_CODECS = new Set([94210, 94212, 94213, 94225, 94226, 94230, 94232]);
  const DECODER_CODECS = Object.freeze({
    27: 'h264',
    173: 'hevc',
    86017: 'mp3',
    86018: 'aac',
    86019: 'ac3',
    86020: 'dca',
    86021: 'vorbis',
    86028: 'flac',
    86056: 'eac3',
    86076: 'opus'
  });

  let cachedConstructor = null;
  let simdSupported = null;
  let session = null;
  let serial = 0;

  function checkSimdSupport() {
    if (simdSupported !== null) return simdSupported;
    try {
      simdSupported = WebAssembly.validate(
        new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])
      );
    } catch {
      simdSupported = false;
    }
    return simdSupported;
  }

  function resolveWasmUrl(type, codecId) {
    const suffix = checkSimdSupport() ? '-simd.wasm' : '.wasm';
    if (type === 'resampler') return WASM_BASE + 'resample/resample' + suffix;
    if (type === 'stretchpitcher') return WASM_BASE + 'stretchpitch/stretchpitch' + suffix;
    if (type !== 'decoder') return undefined;
    const name = DECODER_CODECS[Number(codecId)];
    if (!name) {
      console.warn('ANTOO AVPlayer: decodificador WASM no asignado:', codecId);
      return undefined;
    }
    return WASM_BASE + 'decode/' + name + suffix;
  }

  async function loadConstructor() {
    if (cachedConstructor) return cachedConstructor;
    const mod = await import(MODULE_URL);
    const Constructor = mod.default || mod.AVPlayerUI || mod.AVPlayer;
    if (typeof Constructor !== 'function') {
      throw new Error('No se encontró el constructor de AVPlayerUI.');
    }
    cachedConstructor = Constructor;
    return Constructor;
  }

  function isMobileDevice() {
    return /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || '')
      || (navigator.maxTouchPoints > 1 && window.matchMedia?.('(pointer:coarse)')?.matches);
  }

  function setHint(hint, message) {
    if (!hint) return;
    const value = String(message || '').trim();
    hint.textContent = value;
    if (hint.classList?.contains('hint')) hint.hidden = !value;
  }

  async function stop() {
    serial++;
    const current = session;
    session = null;
    if (!current) return;
    try { window.noctraWatchState?.detach?.(current.player); } catch {}
    try { current.controls?.destroy?.(); } catch {}
    try { current.seek?.destroy?.(); } catch {}
    try { current.captions?.destroy?.(); } catch {}
    try { current.options?.destroy?.(); } catch {}
    try {
      await Promise.resolve(current.player?.stop?.()).catch(() => {});
    } catch {}
    try {
      await Promise.resolve(current.player?.destroy?.()).catch(() => {});
    } catch {}
    if (current.dialog) {
      current.dialog.classList.remove(
        'antoo-avplayer-active',
        'antoo-avplayer-immersive',
        'antoo-avplayer-portrait',
        'antoo-avplayer-landscape'
      );
    }
    document.documentElement.classList.remove('antoo-avplayer-fullscreen');
    if (current.frame) {
      current.frame.classList.remove('antoo-av-controls-hidden', 'antoo-av-captions-mirrored');
      current.frame.replaceChildren();
    }
  }

  // --- Pistas, con los mismos datos que dan los otros motores ---
  function tracks(player, kind) {
    let streams = [];
    try { streams = player?.getStreams?.() || []; } catch {}
    return streams
      .filter((stream) => String(stream.mediaType || '').toLowerCase().includes(kind))
      .map((stream) => {
        const params = stream.codecparProxy || stream.codecpar || {};
        const codecId = Number(params.codecId);
        return {
          id: Number(stream.id),
          title: stream.metadata?.title || stream.metadata?.name || '',
          language: stream.metadata?.language || stream.metadata?.languageString || '',
          codec: DECODER_CODECS[codecId] || '',
          channels: Number(params.chLayout?.nbChannels) || 0,
          width: Number(params.width) || 0,
          height: Number(params.height) || 0,
          // libmedia solo decodifica subtítulos de texto; los de imagen (PGS, DVD) no.
          subtitleType: kind === 'subtitle' && Number.isFinite(codecId) && !TEXT_SUBTITLE_CODECS.has(codecId) ? 'image' : 'text'
        };
      });
  }

  function selectedSubtitle(player) {
    try { return Number(player?.getSelectedSubtitleStreamId?.() ?? -1); } catch { return -1; }
  }

  // id nulo = desactivar. Devuelve false si la pista no se puede mostrar.
  async function selectSubtitle(player, id) {
    if (id == null) {
      window.antooAVCaptions?.setEnabled?.(player, false);
      player.setSubtitleEnable?.(false);
      return true;
    }
    const track = tracks(player, 'subtitle').find((item) => item.id === Number(id));
    if (!track || track.subtitleType === 'image') return false;
    window.antooAVCaptions?.clear?.(player);
    if (selectedSubtitle(player) !== track.id) await player.selectSubtitle?.(track.id);
    if (selectedSubtitle(player) !== track.id) return false;
    // libmedia puede conservar la pista elegida con el decodificador parado: apagarlo y encenderlo lo reinicia.
    player.setSubtitleEnable?.(false);
    player.setSubtitleEnable?.(true);
    window.antooAVCaptions?.useNative?.(player);
    return true;
  }

  // Con controls: false quien llama pone los mandos: aquí quedan la imagen, el sonido y los subtítulos (onCue).
  async function start(params = {}) {
    const { url, frame, dialog, hint, resumeAt = 0, media = null, controls = true, onCue = null } = params;
    if (!url || !frame || !dialog) {
      throw new Error('Faltan parámetros para iniciar AVPlayer.');
    }

    await stop();
    const runId = ++serial;

    setHint(hint, '');
    frame.replaceChildren();
    if (controls) dialog.classList.add('antoo-avplayer-active');

    const Constructor = await loadConstructor();
    if (runId !== serial || !dialog.open) return null;

    const player = new Constructor({
      container: frame,
      enableWorker: globalThis.crossOriginIsolated === true
        && typeof globalThis.SharedArrayBuffer === 'function',
      ui: { hasFolder: false, hasHeader: false, hasFooter: controls },
      audioWorkletBufferLength: isMobileDevice() ? 64 : 32,
      preLoadTime: 6,
      lowLatency: false,
      getWasm: resolveWasmUrl
    });

    if (!controls) player.keyboard?.destroy?.();
    const optionsController = controls ? window.antooAvplayerOptions?.create?.(player, frame) || null : null;
    const seekController = controls ? window.antooAVSeek?.create?.(player, frame, dialog) || null : null;
    const controlsController = controls ? window.antooAVControls?.create?.(player, frame, dialog) || null : null;
    let captionsController = null;

    session = {
      player,
      frame,
      dialog,
      options: optionsController,
      seek: seekController,
      controls: controlsController,
      captions: null
    };

    window.antooAvplayerSpanish?.apply?.(player);

    try {
      await player.load(url);
      if (runId !== serial || !dialog.open) {
        await stop();
        return null;
      }

      if (typeof player.findBestStream === 'function') {
        const originalFindBest = player.findBestStream;
        player.findBestStream = function findBestTextSubtitle(streams, type, ...rest) {
          if (Number(type) !== 3) return originalFindBest.call(this, streams, type, ...rest);
          const ids = new Set(
            (player.getStreams?.() || [])
              .filter(stream =>
                String(stream.mediaType || '').toLowerCase().includes('subtitle')
                && TEXT_SUBTITLE_CODECS.has(Number((stream.codecparProxy || stream.codecpar)?.codecId))
              )
              .map(stream => Number(stream.id))
          );
          const usable = streams.filter(stream => ids.has(Number(stream.id)));
          return usable.length ? originalFindBest.call(this, usable, type, ...rest) : undefined;
        };
      }

      captionsController = window.antooAVCaptions?.create?.(player, frame, dialog, { onText: onCue }) || null;
      if (session && session.player === player) session.captions = captionsController;

      optionsController?.refresh?.();
      await player.play({ audio: true, video: true, subtitle: true });
      if (runId !== serial || !dialog.open) {
        await stop();
        return null;
      }

      optionsController?.syncSubtitleAfterStart?.();

      const targetSec = Number(resumeAt) || 0;
      if (targetSec > 10 && typeof player.seek === 'function') {
        const durationMs = Number(player.getDuration?.() || 0);
        const maxMs = durationMs > 5000 ? Math.max(0, durationMs - 2000) : targetSec * 1000;
        const seekMs = Math.min(Math.round(targetSec * 1000), maxMs);
        if (seekMs > 0) {
          try { await player.seek(BigInt(seekMs)); } catch (err) {
            console.warn('ANTOO AVPlayer: no se pudo reanudar en la posición guardada:', err);
          }
        }
      }

      if (media && window.noctraWatchState?.attach) {
        window.noctraWatchState.attach(player, { media, resumeAt: targetSec, timeScale: 1000 });
      }

      setHint(hint, '');
      return player;
    } catch (error) {
      if (runId === serial) {
        await stop();
        setHint(hint, 'No se pudo iniciar AVPlayer: ' + (error?.message || 'error desconocido'));
      }
      throw error;
    }
  }

  window.antooAVPlayerMain = {
    start,
    stop,
    checkSimdSupport,
    resolveWasmUrl,
    tracks,
    selectedSubtitle,
    selectSubtitle,
    get active() {
      return Boolean(session);
    },
    get currentPlayer() {
      return session?.player || null;
    }
  };
})();
