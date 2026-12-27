import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadCore() {
  const sandbox = {
    console,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    ArrayBuffer,
    Uint8Array,
    TextDecoder,
    WebAssembly,
    navigator: { userAgent: 'Mozilla/5.0', maxTouchPoints: 0 },
    window: {}
  };
  sandbox.globalThis = sandbox;
  const code = fs.readFileSync(path.join(ROOT, 'antoo-player-core.js'), 'utf8');
  vm.runInNewContext(code, sandbox);
  return sandbox.window.antooPlayerCore;
}

test('antoo-player-core: extractExtension handles filenames, titles, URLs with query params, and missing extensions', () => {
  const core = loadCore();
  assert.equal(core.extractExtension({ filename: 'Pelicula.2026.1080p.MKV' }), 'mkv');
  assert.equal(
    core.extractExtension({ url: 'https://cdn.example.com/stream/video.mp4?token=abc#t=10' }),
    'mp4'
  );
  assert.equal(core.extractExtension({ title: 'Clip.WebM' }), 'webm');
  assert.equal(core.extractExtension({ url: 'https://api.example.com/api/media/gdrive-12345' }), '');
});

test('antoo-player-core: detectCapabilities identifies iOS, Android, Safari, and desktop environments', () => {
  const core = loadCore();
  const iphone = core.detectCapabilities({
    navigator: {
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
      maxTouchPoints: 5
    },
    canPlayType: mime => (mime.includes('mp4') ? 'probably' : '')
  });
  assert.equal(iphone.isIOS, true);
  assert.equal(iphone.isSafari, true);
  assert.equal(iphone.isMobile, true);
  assert.equal(iphone.canPlayMp4, true);
  assert.equal(iphone.canPlayWebm, false);

  const ipadOS = core.detectCapabilities({
    navigator: {
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
      maxTouchPoints: 5
    },
    canPlayType: () => 'probably'
  });
  assert.equal(ipadOS.isIOS, true);
  assert.equal(ipadOS.isMobile, true);

  const android = core.detectCapabilities({
    navigator: {
      userAgent:
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/125.0.0.0 Mobile Safari/537.36',
      maxTouchPoints: 5
    },
    canPlayType: () => 'probably'
  });
  assert.equal(android.isAndroid, true);
  assert.equal(android.isSafari, false);
  assert.equal(android.isMobile, true);
});

test('antoo-player-core: chooseEngineOrder picks optimal engine chain with failover across formats and capabilities', () => {
  const core = loadCore();
  const fullCaps = { hasWasm: true, canPlayMp4: true, canPlayWebm: true, canPlayMkvNative: false };
  const iosCaps = { hasWasm: true, canPlayMp4: true, canPlayWebm: false, canPlayMkvNative: false };
  const noWasmCaps = { hasWasm: false, canPlayMp4: true, canPlayWebm: true, canPlayMkvNative: false };

  // MP4 prefers hardware native first, then movi, then avplayer
  assert.deepEqual(Array.from(core.chooseEngineOrder({ filename: 'movie.mp4' }, 'auto', fullCaps)), [
    'native',
    'movi',
    'avplayer'
  ]);

  // MKV or Drive proxy URL without extension prefers movi -> avplayer -> native
  assert.deepEqual(Array.from(core.chooseEngineOrder({ filename: 'movie.mkv' }, 'auto', fullCaps)), [
    'movi',
    'avplayer',
    'native'
  ]);
  assert.deepEqual(
    Array.from(
      core.chooseEngineOrder({ url: 'https://api.example.com/api/media/gdrive-abc' }, 'auto', fullCaps)
    ),
    ['movi', 'avplayer', 'native']
  );

  // WebM on iOS (no native WebM) falls back to movi -> native -> avplayer
  assert.deepEqual(Array.from(core.chooseEngineOrder({ filename: 'clip.webm' }, 'auto', iosCaps)), [
    'movi',
    'native',
    'avplayer'
  ]);

  // Preferred engine goes first while preserving backup engines
  assert.deepEqual(Array.from(core.chooseEngineOrder({ filename: 'movie.mp4' }, 'avplayer', fullCaps)), [
    'avplayer',
    'native',
    'movi'
  ]);

  // No WASM environment falls back cleanly to native only
  assert.deepEqual(Array.from(core.chooseEngineOrder({ filename: 'movie.mkv' }, 'auto', noWasmCaps)), [
    'native'
  ]);
  assert.deepEqual(Array.from(core.chooseEngineOrder({ filename: 'movie.mkv' }, 'movi', noWasmCaps)), [
    'native'
  ]);
});

test('antoo-player-core: nextEngineInChain walks failover sequence and ends with null', () => {
  const core = loadCore();
  const chain = ['movi', 'avplayer', 'native'];
  assert.equal(core.nextEngineInChain(chain, 'movi'), 'avplayer');
  assert.equal(core.nextEngineInChain(chain, 'avplayer'), 'native');
  assert.equal(core.nextEngineInChain(chain, 'native'), null);
  assert.equal(core.nextEngineInChain(chain, 'unknown'), null);
});

test('antoo-player-core: formatTime and clampSeek handle edge values safely', () => {
  const core = loadCore();
  assert.equal(core.formatTime(0), '0:00');
  assert.equal(core.formatTime(65), '1:05');
  assert.equal(core.formatTime(3661), '1:01:01');
  assert.equal(core.formatTime(-5), '0:00');
  assert.equal(core.formatTime(NaN), '0:00');

  assert.equal(core.clampSeek(-10, 120), 0);
  assert.equal(core.clampSeek(50, 120), 50);
  assert.equal(core.clampSeek(130, 120), 119);
  assert.equal(core.clampSeek(45, 0), 45);
});

test('antoo-player-core: parseSubtitles supports SRT, WebVTT, ASS and strips formatting tags safely', () => {
  const core = loadCore();

  const srt = `1\n00:00:01,500 --> 00:00:04,250\n<i>Hola</i> mundo\nSegunda línea\n\n2\n00:00:05,000 --> 00:00:08,000\n<script>alert(1)</script>Texto limpio\n`;
  const srtCues = core.parseSubtitles(srt, 'demo.srt');
  assert.equal(srtCues.length, 2);
  assert.equal(srtCues[0].start, 1.5);
  assert.equal(srtCues[0].end, 4.25);
  assert.equal(srtCues[0].text, 'Hola mundo\nSegunda línea');
  assert.equal(srtCues[1].text, 'alert(1)Texto limpio');

  const vtt = `WEBVTT\n\n00:10.000 --> 00:12.500\nCue WebVTT\n`;
  const vttCues = core.parseSubtitles(vtt, 'demo.vtt');
  assert.equal(vttCues.length, 1);
  assert.equal(vttCues[0].start, 10);
  assert.equal(vttCues[0].end, 12.5);
  assert.equal(vttCues[0].text, 'Cue WebVTT');

  const ass = `[Script Info]\nTitle: Demo\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:02.00,0:00:05.50,Default,,0,0,0,,{\\an8}Hola\\Nmundo, con coma\n`;
  const assCues = core.parseSubtitles(ass, 'demo.ass');
  assert.equal(assCues.length, 1);
  assert.equal(assCues[0].start, 2);
  assert.equal(assCues[0].end, 5.5);
  assert.equal(assCues[0].text, 'Hola\nmundo, con coma');
});

test('antoo-player-core: getActiveSubtitleText applies positive and negative sync offsets accurately', () => {
  const core = loadCore();
  const cues = [
    { start: 10, end: 15, text: 'Primera frase' },
    { start: 12, end: 16, text: 'Frase superpuesta' },
    { start: 20, end: 24, text: 'Tercera frase' }
  ];

  assert.equal(core.getActiveSubtitleText(cues, 9.9, 0), '');
  assert.equal(core.getActiveSubtitleText(cues, 10.5, 0), 'Primera frase');
  assert.equal(core.getActiveSubtitleText(cues, 13.0, 0), 'Primera frase\nFrase superpuesta');

  // +1s offset delays subtitle display by 1 second (at t=10.5, adjusted=9.5 -> hidden; at t=11.5, adjusted=10.5 -> visible)
  assert.equal(core.getActiveSubtitleText(cues, 10.5, 1), '');
  assert.equal(core.getActiveSubtitleText(cues, 11.5, 1), 'Primera frase');

  // -1s offset advances subtitle display by 1 second (at t=19.2, adjusted=20.2 -> Tercera frase)
  assert.equal(core.getActiveSubtitleText(cues, 19.2, -1), 'Tercera frase');
});

test('antoo-player-core: computeGestureDelta clamps brightness and volume smoothly', () => {
  const core = loadCore();
  // Swiping up (negative deltaY) increases value
  const up = core.computeGestureDelta(0.5, -100, 400, 0, 1, 1);
  assert.equal(up, 0.75);
  // Clamps at max
  assert.equal(core.computeGestureDelta(0.9, -300, 400, 0, 1, 1.25), 1);
  // Clamps at min
  assert.equal(core.computeGestureDelta(0.2, 300, 400, 0, 1, 1.25), 0);
});

test('watch-state.js exposes getNext and playNext for Universal Player auto-next episode card', () => {
  const sandbox = {
    console,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Map,
    JSON,
    setInterval: () => 1,
    clearInterval: () => {},
    localStorage: { getItem: () => null, setItem() {} },
    document: {
      getElementById: () => null,
      querySelectorAll: () => [],
      createElement: () => ({ setAttribute() {}, append() {}, style: {} })
    },
    window: { addEventListener() {} }
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'watch-state.js'), 'utf8'), sandbox);
  const ws = sandbox.window.noctraWatchState;
  assert.equal(typeof ws.getNext, 'function');
  assert.equal(typeof ws.playNext, 'function');

  const ep1 = { fileId: 'ep1', title: 'Ep 1' };
  const ep2 = { fileId: 'ep2', title: 'Ep 2', episodeTitle: 'El Regreso' };
  ws.setQueue([ep1, ep2], ep1, 'Mi Serie', '1');
  assert.deepEqual(ws.getNext(), ep2);
  ws.setQueue([ep1, ep2], ep2, 'Mi Serie', '1');
  assert.equal(ws.getNext(), null);
});

test('antoo-player-core: computeAspectStyle handles contain, cover (same-ratio zoom vs different-ratio fill), fill, 16:9, 21:9, and 4:3', () => {
  const core = loadCore();

  assert.deepEqual(
    { ...core.computeAspectStyle('contain', 1280, 720, 1920, 1080) },
    {
      width: '100%',
      height: '100%',
      objectFit: 'contain',
      scale: 1,
      scaleX: 1,
      scaleY: 1
    }
  );

  // Same ratio (16:9 video inside 16:9 stage) applies visible 1.24x zoom for cover
  assert.deepEqual(
    { ...core.computeAspectStyle('cover', 1280, 720, 1920, 1080) },
    {
      width: '100%',
      height: '100%',
      objectFit: 'cover',
      scale: 1.24,
      scaleX: 1.24,
      scaleY: 1.24
    }
  );

  // Different ratio (21:9 cinema video inside 16:9 stage) fills via object-fit: cover and uniform 1.3333x canvas scale
  assert.deepEqual(
    { ...core.computeAspectStyle('cover', 1280, 720, 2560, 1080) },
    {
      width: '100%',
      height: '100%',
      objectFit: 'cover',
      scale: 1,
      scaleX: 1.3333,
      scaleY: 1.3333
    }
  );

  // Stretch fill on 21:9 video inside 16:9 box stretches Y by 1.3333x without cropping X
  assert.deepEqual(
    { ...core.computeAspectStyle('fill', 1280, 720, 2560, 1080) },
    {
      width: '100%',
      height: '100%',
      objectFit: 'fill',
      scale: 1,
      scaleX: 1,
      scaleY: 1.3333
    }
  );

  // 4:3 inside 16:9 box narrows width to 75% at full height (scaleX 0.75, scaleY 1)
  assert.deepEqual(
    { ...core.computeAspectStyle('4:3', 1280, 720, 1920, 1080) },
    {
      width: '75.00%',
      height: '100%',
      objectFit: 'fill',
      scale: 1,
      scaleX: 0.75,
      scaleY: 1
    }
  );

  // 21:9 inside 16:9 box narrows height to ~76.19%
  assert.deepEqual(
    { ...core.computeAspectStyle('21:9', 1280, 720, 1920, 1080) },
    {
      width: '100%',
      height: '76.19%',
      objectFit: 'cover',
      scale: 1,
      scaleX: 1,
      scaleY: 0.7619
    }
  );

  // 16:9 inside ultra-wide 21:9 box keeps 16:9 proportions (scaleX 1, scaleY 1 since drawW is already 16:9)
  assert.deepEqual(
    { ...core.computeAspectStyle('16:9', 2100, 900, 1920, 1080) },
    {
      width: '76.19%',
      height: '100%',
      objectFit: 'fill',
      scale: 1,
      scaleX: 1,
      scaleY: 1
    }
  );
});

test('antoo-player-core: computeBoostedVolume scales base volume by 100%-200% boost and clamps safely', () => {
  const core = loadCore();
  assert.equal(core.computeBoostedVolume(1, 100, 2), 1);
  assert.equal(core.computeBoostedVolume(1, 180, 2), 1.8);
  assert.equal(core.computeBoostedVolume(1, 200, 2), 2);
  assert.equal(core.computeBoostedVolume(0.5, 200, 2), 1);
  assert.equal(core.computeBoostedVolume(0, 200, 2), 0);
  // Out-of-bounds inputs clamp safely
  assert.equal(core.computeBoostedVolume(1, 350, 2), 2);
  assert.equal(core.computeBoostedVolume(1, 50, 2), 1);
  assert.equal(core.computeBoostedVolume(-0.5, 150, 2), 0);
});

test('antoo-player-core: decodeSubtitleBuffer decodes UTF-8 and Spanish Windows-1252 SRT files cleanly', () => {
  const core = loadCore();
  // Windows-1252 bytes for "¿Acción, España!" (0xBF, A, c, c, i, 0xF3, n, ',', ' ', E, s, p, a, 0xF1, a, '!')
  const win1252 = new Uint8Array([
    0xbf, 0x41, 0x63, 0x63, 0x69, 0xf3, 0x6e, 0x2c, 0x20, 0x45, 0x73, 0x70, 0x61, 0xf1, 0x61, 0x21
  ]);
  assert.equal(core.decodeSubtitleBuffer(win1252), '¿Acción, España!');

  // UTF-8 with accents
  const utf8 = new TextEncoder().encode('¡Hola México & España!');
  assert.equal(core.decodeSubtitleBuffer(utf8), '¡Hola México & España!');
});

test('antoo-player-core: parseSubtitles handles optional ms, cue settings, HTML entities, and MicroDVD .sub', () => {
  const core = loadCore();
  const vtt = `WEBVTT\n\n00:01 --> 00:04 line:80% position:50%\n&iquest;Hola &amp; adi&oacute;s &quot;amigos&quot;\n\n0:00:05.5 --> 0:00:09\nSegunda l&nbsp;nea\n`;
  const cues = core.parseSubtitles(vtt, 'test.vtt');
  assert.equal(cues.length, 2);
  assert.equal(cues[0].start, 1);
  assert.equal(cues[0].end, 4);
  assert.ok(cues[0].text.includes('"amigos"'));
  assert.equal(cues[1].start, 5.5);
  assert.equal(cues[1].end, 9);

  const sub = `{24}{72}Primera línea|Segunda línea\n`;
  const subCues = core.parseSubtitles(sub, 'movie.sub');
  assert.equal(subCues.length, 1);
  assert.equal(subCues[0].text, 'Primera línea\nSegunda línea');
  assert.ok(subCues[0].start > 0.9 && subCues[0].end > 2.9);
});

test('antoo-player-core: computeSubtitleStyleSpec returns consistent sizes, themes, and positions', () => {
  const core = loadCore();
  const xlContrast = core.computeSubtitleStyleSpec('xl', 'contrast', 'high');
  assert.equal(xlContrast.sizeMult, 1.56);
  assert.equal(xlContrast.color, '#FFE866');
  assert.equal(xlContrast.bgAlpha, 0.88);
  assert.equal(xlContrast.moviPaddingBottom, '21%');

  const smOutline = core.computeSubtitleStyleSpec('sm', 'outline', 'raised');
  assert.equal(smOutline.sizeMult, 0.78);
  assert.equal(smOutline.edge, 'outline');
  assert.equal(smOutline.moviPaddingBottom, '13%');
});

test('antoo-player-core & universal-player: tablet detection works, auto-rotation is disabled, and Movi subtitle switching never blocks with prefetchActiveSubtitleStream', () => {
  const core = loadCore();
  const androidTablet = core.detectCapabilities({
    navigator: {
      userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36',
      maxTouchPoints: 5
    },
    canPlayType: () => 'probably'
  });
  assert.equal(androidTablet.isAndroid, true);
  assert.equal(androidTablet.isTablet, true);
  assert.equal(androidTablet.isTouchDevice, true);

  const playerJs = fs.readFileSync(path.join(ROOT, 'antoo-universal-player.js'), 'utf8');
  const playerCss = fs.readFileSync(path.join(ROOT, 'antoo-universal-player.css'), 'utf8');

  // Auto-rotation removed
  assert.equal(playerJs.includes('screen.orientation.lock'), false);
  assert.equal(playerJs.includes('aup-force-landscape'), false);
  assert.equal(playerCss.includes('aup-force-landscape'), false);

  // Never call Movi's blocking HTTP full-file subtitle scan in executable code
  const playerJsNoComments = playerJs.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.equal(playerJsNoComments.includes('prefetchActiveSubtitleStream('), false);
});

test('universal-player: siguiente episodio con cuenta atrás cancelable, saltar intro y ayuda de atajos', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../antoo-universal-player.js', import.meta.url), 'utf8');
  assert.match(src, /function startNextCountdown/);
  assert.match(src, /Siguiente episodio en \$\{left\} s/);
  assert.match(src, /localStorage\.setItem\('noctra2\.autonext'/);
  assert.match(src, /nextCancelled = true/);
  assert.match(src, /aup-intro-btn/);
  assert.match(src, /aup-help/);
  // Un único final para todos los motores: lo definen aquí y lo llaman los tres sitios que lo detectan.
  assert.equal(src.split('startNextCountdown();').length - 1, 1);
  assert.equal(src.split('handleEnded();').length - 1, 3);
});

test('antoo-player-core: los textos de los controles salen en español', () => {
  const core = loadCore();
  assert.equal(core.formatRate(1), 'Normal');
  assert.equal(core.formatRate(1.25), '1,25×');
  assert.equal(core.formatRate(undefined), 'Normal');
  assert.equal(core.formatOffset(0), 'Sin ajuste');
  assert.equal(core.formatOffset(0.5), '0,5 s más tarde');
  assert.equal(core.formatOffset(-1.25), '1,25 s antes');
  assert.equal(core.formatLength(0), '');
  assert.equal(core.formatLength(45), '45 min');
  assert.equal(core.formatLength(120), '2 h');
  assert.equal(core.formatLength(96), '1 h 36 min');
  assert.equal(core.languageName('spa'), 'Español');
  assert.equal(core.languageName('und'), '');
  assert.equal(core.languageName(''), '');
});

test('antoo-player-core: describeTrack da un nombre claro a cada pista de audio y subtítulos', () => {
  const core = loadCore();
  const plain = (value) => JSON.parse(JSON.stringify(value));
  assert.deepEqual(plain(core.describeTrack({ language: 'spa', title: 'Latino', codec: 'ac3', channels: 6 }, 0, 'audio')), { label: 'Español · Latino', note: 'Dolby Digital · 5.1' });
  assert.deepEqual(plain(core.describeTrack({ language: 'spa', title: 'Español latino', codec: 'A_OPUS', channels: 1 }, 0, 'audio')).label, 'Español latino');
  assert.deepEqual(plain(core.describeTrack({ language: 'eng', title: 'English' }, 1, 'subtitle')), { label: 'Inglés', note: '' });
  assert.deepEqual(plain(core.describeTrack({}, 2, 'audio')), { label: 'Audio 3', note: '' });
  assert.equal(core.isImageSubtitle({ codec: 'hdmv_pgs_subtitle' }), true);
  assert.equal(core.isImageSubtitle({ subtitleType: 'image' }), true);
  assert.equal(core.isImageSubtitle({ codec: 'subrip' }), false);
  assert.match(core.describeTrack({ language: 'spa', codec: 'dvd_subtitle', forced: true }, 0, 'subtitle').note, /otro idioma · En imagen/);
});

test('antoo-player-core: los saltos seguidos se suman y nunca salen del video', () => {
  const core = loadCore();
  const first = core.accumulateSeek(null, 10, 1000, 100, 600);
  assert.equal(first.target, 110);
  const second = core.accumulateSeek(first, 10, 1300, 101, 600);
  assert.equal(second.total, 20);
  assert.equal(second.target, 120, 'el segundo toque suma sobre el punto de partida, no sobre lo que ya avanzó');
  assert.equal(core.accumulateSeek(second, -10, 1500, 120, 600).total, -10, 'cambiar de dirección empieza otra cuenta');
  assert.equal(core.accumulateSeek(second, 10, 9000, 128, 600).target, 138, 'pasado un rato, empieza otra cuenta');
  assert.equal(core.accumulateSeek(null, -10, 0, 4, 600).target, 0);
  assert.ok(core.accumulateSeek(null, 10, 0, 598, 600).target <= 600);
  assert.equal(core.swipeSpan(300), 60);
  assert.equal(core.swipeSpan(2400), 144);
  assert.equal(core.swipeSpan(9000), 240);
});

test('antoo-player-core: computeLetterbox mide la franja negra bajo la imagen', () => {
  const core = loadCore();
  assert.equal(core.computeLetterbox('contain', 390, 780, 640, 360), 280);
  assert.equal(core.computeLetterbox('contain', 1280, 720, 1280, 720), 0);
  assert.equal(core.computeLetterbox('contain', 1280, 720, 1920, 800), 93);
  assert.equal(core.computeLetterbox('cover', 390, 780, 640, 360), 0);
  assert.equal(core.computeLetterbox('4:3', 1000, 1000), 125);
  assert.equal(core.computeLetterbox('contain', 0, 0, 640, 360), 0);
});

test('avplayer-main: las pistas de libmedia se entregan con los mismos datos que en los otros motores', async () => {
  const calls = [];
  const sandbox = {
    console, Uint8Array, WebAssembly, Number, String, Boolean, Set, Object, BigInt, Math, Promise,
    navigator: { userAgent: 'Mozilla/5.0', maxTouchPoints: 0 },
    document: { documentElement: { classList: { remove() {} } } },
    window: { antooAVCaptions: { clear() {}, useNative: () => calls.push('texto'), setEnabled: (_p, on) => calls.push(`texto:${on}`) } }
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'avplayer-main.js'), 'utf8'), sandbox);
  const engine = sandbox.window.antooAVPlayerMain;
  let selected = 2;
  const player = {
    getStreams: () => [
      { id: 0, mediaType: 'Video', codecparProxy: { codecId: 27, width: 1920, height: 800 } },
      { id: 1, mediaType: 'Audio', metadata: { language: 'spa', title: 'Latino' }, codecparProxy: { codecId: 86018, chLayout: { nbChannels: 6 } } },
      { id: 2, mediaType: 'Subtitle', metadata: { language: 'spa' }, codecparProxy: { codecId: 94225 } },
      { id: 3, mediaType: 'Subtitle', metadata: { language: 'eng' }, codecparProxy: { codecId: 94214 } }
    ],
    getSelectedSubtitleStreamId: () => selected,
    selectSubtitle: async (id) => { selected = id; },
    setSubtitleEnable: (on) => calls.push(`pista:${on}`)
  };
  const [audio] = engine.tracks(player, 'audio');
  assert.equal(audio.id, 1);
  assert.equal(audio.title, 'Latino');
  assert.equal(audio.language, 'spa');
  assert.equal(audio.channels, 6);
  assert.equal(engine.tracks(player, 'video')[0].width, 1920);
  assert.deepEqual(engine.tracks(player, 'subtitle').map((track) => track.subtitleType).join(), 'text,image');
  assert.equal(await engine.selectSubtitle(player, 3), false, 'los subtítulos en imagen no se pueden mostrar');
  assert.equal(await engine.selectSubtitle(player, 2), true);
  assert.deepEqual(calls.splice(0), ['pista:false', 'pista:true', 'texto']);
  assert.equal(await engine.selectSubtitle(player, null), true);
  assert.deepEqual(calls.splice(0), ['texto:false', 'pista:false']);
});
