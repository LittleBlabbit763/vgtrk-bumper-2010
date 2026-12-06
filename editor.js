// Логика редактора: воспроизведение, управление, сохранение настроек, экспорт видео.
'use strict';

(() => {
  const $ = (id) => document.getElementById(id);
  const canvas = $('stage');
  const audio = $('audio');
  const playBtn = $('play');
  const replayBtn = $('replay');
  const timeOut = $('time');
  const posSlider = $('position');
  const soundBox = $('sound');
  const titleInput = $('title');
  const logoSelect = $('logo');
  const uploadInput = $('upload');
  const whiteEmblemBox = $('whiteEmblem');
  const colorPlaque = $('colorPlaque');
  const colorBlock = $('colorBlock');
  const formatSelect = $('format');
  const stageLabel = $('stageLabel');
  const exportRes = $('exportRes');
  const exportDur = $('exportDur');
  const exportFps = $('exportFps');
  const reklamaOnBox = $('reklamaOn');
  const reklamaInput = $('reklamaText');
  const resetBtn = $('reset');
  const saveBtn = $('save');
  const openInput = $('open');
  const statusLine = $('status');
  const exportBtn = $('exportVideo');
  const exportProgress = $('exportProgress');
  const progressBar = $('progress');
  const cancelExportBtn = $('cancelExport');
  const exportStatus = $('exportStatus');
  const downloadLink = $('downloadVideo');

  const STORE_KEY = 'russia1-bumper-settings';
  const LANG_KEY = 'russia1-lang';
  let frame = FRAMES - 1;
  let playing = false;
  let playStart = 0;         // performance.now() в момент старта
  let playFrame0 = 0;        // кадр на момент старта
  let rafId = 0;
  let exporter = null;

  const t = (key) => window.i18n.t(key);
  const numFmt = () => (window.i18n.lang === 'en' ? 'en-US' : 'ru-RU');

  // ── Инициализация ──────────────────────────────────────────────────────────
  async function boot() {
    // Язык: сохранённый выбор, по умолчанию — русский (как в оригинальном редакторе).
    let lang = 'ru';
    try { lang = localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'ru'; } catch (e) { /* пусто */ }
    window.i18n.apply(lang);
    wireLanguageSwitch();

    bumper.initEngine(canvas);
    try {
      bumper.setFormat(formatSelect.value === '16:9' ? '16:9' : '4:3');
    } catch (e) { /* пусто */ }
    try {
      document.fonts.load(`${bumper.fontPxOf(bumper.CAP_MAIN)}px 'Franklin Gothic DemiC'`, 'РОССИЯ');
      document.fonts.load(`${bumper.fontPxOf(bumper.CAP_REKLAMA)}px 'Franklin Gothic DemiC'`, 'РЕКЛАМА');
    } catch (e) { /* шрифт подхватится при следующем рендере */ }
    loadState();
    bumper.initReklamaTracking(bumperCtx());
    updateStageUi();
    await applyAll();
    renderCurrent();
    window.__ready = true; // автотесты ждут этот флаг
    // Автовоспроизведение со звуком запрещено браузерами — стартуем по кнопке.
  }

  function bumperCtx() { return canvas.getContext('2d'); }

  // ── Переключатель языка ────────────────────────────────────────────────────
  function wireLanguageSwitch() {
    document.querySelectorAll('.language-switch [data-language]').forEach((btn) => {
      btn.addEventListener('click', () => {
        window.i18n.apply(btn.dataset.language);
        try { localStorage.setItem(LANG_KEY, btn.dataset.language); } catch (e) { /* пусто */ }
        updateStageUi();
      });
    });
  }

  // Подписи, зависящие от формата и языка.
  function updateStageUi() {
    const en = window.i18n.lang === 'en';
    stageLabel.textContent = `${bumper.W} × ${bumper.H} / ${bumper.getFormat()}`;
    exportRes.textContent = `${bumper.W * bumper.SS} × ${bumper.H * bumper.SS}`;
    exportDur.textContent = en ? '4.6 s (138 frames)' : '4,6 с (138 кадров)';
    exportFps.textContent = en ? '29.97 fps' : '29.97 кадр/с';
    playBtn.setAttribute('aria-label', playing ? t('pause') : t('play'));
    timeOut.textContent = (frame / bumper.FPS).toLocaleString(numFmt(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      + (en ? ' s' : ' с');
  }

  // ── Состояние ──────────────────────────────────────────────────────────────
  function currentState() {
    return {
      title: titleInput.value,
      logo: logoSelect.value,
      customSvg: logoSelect.dataset.customSvg || '',
      whiteEmblem: whiteEmblemBox.checked,
      colors: { plaque: colorPlaque.value, block: colorBlock.value },
      format: formatSelect.value,
      reklamaOn: reklamaOnBox.checked,
      reklamaText: reklamaInput.value,
    };
  }

  function saveState() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(currentState())); } catch (e) { /* приватный режим */ }
  }

  function loadState() {
    let s = null;
    try { s = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (e) { s = null; }
    if (!s) return;
    if (typeof s.title === 'string') titleInput.value = s.title;
    if (typeof s.reklamaText === 'string') reklamaInput.value = s.reklamaText;
    if (typeof s.reklamaOn === 'boolean') reklamaOnBox.checked = s.reklamaOn;
    if (typeof s.whiteEmblem === 'boolean') whiteEmblemBox.checked = s.whiteEmblem;
    if (s.format === '16:9' || s.format === '4:3') {
      formatSelect.value = s.format;
      bumper.setFormat(s.format);
    }
    if (s.colors && typeof s.colors.plaque === 'string' && typeof s.colors.block === 'string') {
      colorPlaque.value = s.colors.plaque;
      colorBlock.value = s.colors.block;
      bumper.setPlaqueColors(s.colors.plaque, s.colors.block);
    }
    if (s.customSvg) {
      logoSelect.dataset.customSvg = s.customSvg;
      logoSelect.value = 'custom';
      const opt = logoSelect.querySelector('option[value="custom"]');
      opt.disabled = false;
      opt.textContent = t('emblemCustomDone');
    } else if (s.logo) {
      logoSelect.value = s.logo;
    }
  }

  function status(msg) {
    statusLine.textContent = msg;
    if (msg) setTimeout(() => { if (statusLine.textContent === msg) statusLine.textContent = ''; }, 4000);
  }

  function setCustomOption(text, enabled) {
    const opt = logoSelect.querySelector('option[value="custom"]');
    opt.disabled = !enabled;
    opt.textContent = text;
  }

  // ── Применение состояния к движку ──────────────────────────────────────────
  function applyTextState() {
    bumper.state.title = titleInput.value;
    bumper.state.reklamaOn = reklamaOnBox.checked;
    bumper.state.reklamaText = reklamaInput.value;
    bumper.whiteEmblem = whiteEmblemBox.checked;
    bumper.computeLayout(bumperCtx(), titleInput.value);
    saveState();
  }

  // Полное применение, включая (пере)загрузку эмблемы.
  async function applyAll() {
    applyTextState();
    await bumper.setEmblem(currentEmblemSrc());
    saveState();
  }

  function currentEmblemSrc() {
    if (logoSelect.value === 'custom') return logoSelect.dataset.customSvg || builtinMarks['1'];
    return builtinMarks[logoSelect.value] || builtinMarks['1'];
  }

  function renderCurrent() {
    if (exporter) return; // во время экспорта превью не трогаем
    bumper.renderFrame(frame);
    timeOut.textContent = (frame / bumper.FPS).toLocaleString(numFmt(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      + (window.i18n.lang === 'en' ? ' s' : ' с');
    if (+posSlider.value !== frame) posSlider.value = frame;
  }

  // ── Воспроизведение ────────────────────────────────────────────────────────
  function play(forceSound = false) {
    if (playing) return;
    if (frame >= FRAMES - 1) frame = 0;
    playing = true;
    playStart = performance.now();
    playFrame0 = frame;
    playBtn.setAttribute('aria-pressed', 'true');
    playBtn.setAttribute('aria-label', t('pause'));
    if (soundBox.checked || forceSound) {
      audio.currentTime = Math.min(audio.duration || 99, frame / bumper.FPS);
      audio.play().catch(() => {});
    }
    const tick = (now) => {
      if (!playing) return;
      const f = playFrame0 + Math.floor((now - playStart) / 1000 * bumper.FPS);
      if (f >= FRAMES) {
        frame = FRAMES - 1;
        renderCurrent();
        stop();
        return;
      }
      if (f !== frame) { frame = f; renderCurrent(); }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  }

  function stop() {
    playing = false;
    cancelAnimationFrame(rafId);
    playBtn.setAttribute('aria-pressed', 'false');
    playBtn.setAttribute('aria-label', t('play'));
    audio.pause();
  }

  playBtn.addEventListener('click', () => (playing ? stop() : play()));
  replayBtn.addEventListener('click', () => { stop(); frame = 0; renderCurrent(); if (soundBox.checked) { audio.currentTime = 0; audio.play().catch(() => {}); } play(); });
  posSlider.addEventListener('input', () => { stop(); frame = +posSlider.value; renderCurrent(); });
  soundBox.addEventListener('change', () => { if (!soundBox.checked) audio.pause(); });

  // ── Управление содержимым ──────────────────────────────────────────────────
  titleInput.addEventListener('input', () => {
    applyTextState();
    renderCurrent();
  });
  logoSelect.addEventListener('change', async () => {
    if (logoSelect.value !== 'custom') delete logoSelect.dataset.customSvg;
    await applyAll();
    renderCurrent();
  });
  uploadInput.addEventListener('change', async () => {
    const file = uploadInput.files && uploadInput.files[0];
    if (!file) return;
    const text = await file.text();
    if (!/<svg[\s>]/i.test(text)) { status(t('stNotSvg')); return; }
    logoSelect.dataset.customSvg = text;
    setCustomOption(t('emblemCustomDone'), true);
    logoSelect.value = 'custom';
    await applyAll();
    renderCurrent();
    status(t('stSvgLoaded'));
    uploadInput.value = '';
  });
  whiteEmblemBox.addEventListener('change', () => { applyTextState(); renderCurrent(); });
  reklamaOnBox.addEventListener('change', () => { applyTextState(); renderCurrent(); });
  reklamaInput.addEventListener('input', () => { applyTextState(); renderCurrent(); });
  colorPlaque.addEventListener('input', () => {
    bumper.setPlaqueColors(colorPlaque.value, colorBlock.value);
    renderCurrent();
    saveState();
  });
  colorBlock.addEventListener('input', () => {
    bumper.setPlaqueColors(colorPlaque.value, colorBlock.value);
    renderCurrent();
    saveState();
  });
  formatSelect.addEventListener('change', () => {
    if (exporter) return; // во время экспорта формат менять нельзя
    stop();
    bumper.setFormat(formatSelect.value === '16:9' ? '16:9' : '4:3');
    bumper.computeLayout(bumperCtx(), titleInput.value);
    updateStageUi();
    renderCurrent();
    saveState();
  });

  resetBtn.addEventListener('click', async () => {
    if (exporter) return; // во время экспорта настройки не сбрасываем
    try { localStorage.removeItem(STORE_KEY); } catch (e) { /* пусто */ }
    titleInput.value = 'РОССИЯ';
    reklamaInput.value = 'РЕКЛАМА';
    reklamaOnBox.checked = true;
    whiteEmblemBox.checked = true;
    colorPlaque.value = '#2286eb';
    colorBlock.value = '#c33d39';
    formatSelect.value = '4:3';
    stop();
    bumper.setFormat('4:3');
    bumper.setPlaqueColors('#2286eb', '#c33d39');
    setCustomOption(t('emblemCustom'), false);
    delete logoSelect.dataset.customSvg;
    logoSelect.value = 'rtr-cyr';
    updateStageUi();
    await applyAll();
    renderCurrent();
    status(t('stReset'));
  });

  // ── Настройки: JSON ────────────────────────────────────────────────────────
  saveBtn.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(currentState(), null, 2)], { type: 'application/json' });
    triggerDownload(blob, 'настройки-заставки.json');
    status(t('stSaved'));
  });
  openInput.addEventListener('change', async () => {
    const file = openInput.files && openInput.files[0];
    if (!file) return;
    try {
      const s = JSON.parse(await file.text());
      if (typeof s.title === 'string') titleInput.value = s.title;
      if (typeof s.reklamaText === 'string') reklamaInput.value = s.reklamaText;
      if (typeof s.reklamaOn === 'boolean') reklamaOnBox.checked = s.reklamaOn;
      if (typeof s.whiteEmblem === 'boolean') whiteEmblemBox.checked = s.whiteEmblem;
      if (s.format === '16:9' || s.format === '4:3') {
        formatSelect.value = s.format;
        stop();
        bumper.setFormat(s.format);
        updateStageUi();
      }
      if (s.colors && typeof s.colors.plaque === 'string' && typeof s.colors.block === 'string') {
        colorPlaque.value = s.colors.plaque;
        colorBlock.value = s.colors.block;
        bumper.setPlaqueColors(s.colors.plaque, s.colors.block);
      }
      if (typeof s.logo === 'string' && (builtinMarks[s.logo] || s.logo === 'custom')) {
        if (s.logo === 'custom' && typeof s.customSvg === 'string') {
          logoSelect.dataset.customSvg = s.customSvg;
          setCustomOption(t('emblemCustomDone'), true);
          logoSelect.value = 'custom';
        } else if (s.logo !== 'custom') {
          delete logoSelect.dataset.customSvg;
          logoSelect.value = s.logo;
        }
      }
      await applyAll();
      renderCurrent();
      status(t('stLoaded'));
    } catch (e) {
      status(t('stBadJson'));
    }
    openInput.value = '';
  });

  function triggerDownload(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  // ── Экспорт видео (схема оригинала zhegal/vgtrk-bumper) ─────────────────────
  // Кадры рендерятся в скрытый staging-буфер и кодируются с ЯВНЫМИ метками
  // времени через mediabunny (CanvasSource → VideoEncoder → MP4 fastStart).
  // Звук не кодируется вовсе: заранее закодированные AAC-пакеты из
  // assets/soundtrack.m4a копируются в выходной файл как есть (для WebM —
  // Opus из soundtrack.opus). Поэтому не нужны ни реальное время, ни
  // аудиоустройство, ни «часы» записи: длительность задаётся математикой
  // (кадр × 1/29.97 с), звук есть всегда. Если H.264 в браузере недоступен,
  // тот же рендер кодируется программным WASM-энкодером (h264-mp4-encoder),
  // а его MP4 пересобирается с тем же звуком; крайний случай — VP9/VP8 в WebM.
  const stagingCanvas = document.createElement('canvas');
  const BITRATE = 14_000_000;
  const WEBM_BITRATE = 10_000_000;
  const CANCEL = { cancelled: true }; // маркер отмены, бросается вместо ошибки
  const EXPORT_VERSION = 'v3'; // виден в статусе и в имени файла — чтобы точно знать, что новая сборка

  // Модуль exporter.js мог ещё грузиться — дождаться его (не дольше 8 с).
  function whenMediabunny() {
    if (window.Mediabunny) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const t0 = performance.now();
      const timer = setInterval(() => {
        if (window.Mediabunny) { clearInterval(timer); resolve(); }
        else if (performance.now() - t0 > 8000) { clearInterval(timer); reject(new Error('модуль экспорта не загрузился')); }
      }, 50);
    });
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error('не загрузился ' + src));
      document.head.append(s);
    });
  }

  // Готовый звуковой поток: пакеты AAC (m4a) либо Opus (opus) копируются
  // в выходной файл без перекодирования — звук не зависит ни от аудиосистемы
  // машины, ни от доступности кодировщиков. Сам файл вшит в soundtrack-data.js
  // в base64: ни fetch, ни аудиоустройство не нужны — экспорт со звуком
  // работает даже при открытии страницы как локального файла (file://).
  async function fetchSoundtrack(kind) {
    const MBX = window.Mediabunny;
    const data = window.SOUNDTRACK_DATA && window.SOUNDTRACK_DATA[kind === 'opus' ? 'opus' : 'm4a'];
    if (!data) return null;
    const bin = atob(data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const input = new MBX.Input({ formats: [kind === 'opus' ? MBX.OGG : MBX.MP4], source: new MBX.BufferSource(bytes) });
    try {
      const track = await input.getPrimaryAudioTrack();
      if (!track) return null;
      const codec = await track.getCodec();
      if (codec !== (kind === 'opus' ? 'opus' : 'aac')) return null;
      return { input, track };
    } catch (e) {
      input.dispose();
      throw e;
    }
  }

  // Копирует пакеты готового потока в выходную дорожку. retimed — пере-метить
  // пакеты по индексу кадра (софтверный энкодер пишет свой тайминг).
  async function copyPackets(track, source, isCancelled, retimed, durSec) {
    const decoderConfig = await track.getDecoderConfig();
    let i = 0;
    for await (const packet of new window.Mediabunny.EncodedPacketSink(track).packets()) {
      if (isCancelled()) throw CANCEL;
      if (packet.timestamp >= durSec) break;
      const sample = retimed ? packet.clone({ timestamp: i / bumper.FPS, duration: 1 / bumper.FPS }) : packet;
      await source.add(sample, { decoderConfig });
      i++;
    }
    source.close();
  }

  // Собирает контейнер: видеоисточник + звуковые пакеты; при отмене/ошибке
  // аккуратно гасит Output.
  async function writeVideoFile(format, video, soundtrack, audioCodec, writeVideo, isCancelled) {
    const MBX = window.Mediabunny;
    const target = new MBX.BufferTarget();
    const output = new MBX.Output({ format, target });
    const sound = new MBX.EncodedAudioPacketSource(audioCodec);
    output.addVideoTrack(video, { frameRate: bumper.FPS });
    if (soundtrack) output.addAudioTrack(sound);
    try {
      await output.start();
      if (soundtrack) {
        await copyPackets(soundtrack.track, sound, isCancelled, false, bumper.FRAMES / bumper.FPS);
      }
      await writeVideo();
      video.close();
      await output.finalize();
      return new Blob([target.buffer], { type: format.mimeType });
    } catch (e) {
      if (output.state === 'started' || output.state === 'pending') {
        await output.cancel().catch((cleanupError) => console.warn('Экспорт: очистка', cleanupError));
      }
      throw e;
    }
  }

  // Общий цикл рендера: кадр → записать → прогресс → пауза для интерфейса.
  async function renderFrames(writeFrame, onProgress, isCancelled) {
    const frames = bumper.FRAMES;
    for (let f = 0; f < frames; f++) {
      if (isCancelled()) throw CANCEL;
      bumper.renderFrame(f);
      await writeFrame(f);
      onProgress(f + 1);
      if (f % 4 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  // Программный кодек (WASM): работает даже без VideoEncoder в браузере.
  // HME пишет MP4 с целым frameRate=30, поэтому пакеты видео пере-метятся
  // на точную сетку 29.97 при пересборке с настоящим звуком.
  async function encodeInSoftware(soundtrack, onProgress, isCancelled) {
    const MBX = window.Mediabunny;
    if (!globalThis.HME) await loadScript('vendor/h264-mp4-encoder.web.js');
    const W = bumper.W * bumper.SS;
    const H = bumper.H * bumper.SS;
    const encoder = await globalThis.HME.createH264MP4Encoder();
    let encoded;
    try {
      if (isCancelled()) throw CANCEL;
      Object.assign(encoder, { width: W, height: H, frameRate: 30, kbps: 14_000, speed: 5, groupOfPictures: 30 });
      encoder.initialize();
      const ctx = stagingCanvas.getContext('2d');
      await renderFrames(() => encoder.addFrameRgba(ctx.getImageData(0, 0, W, H).data), onProgress, isCancelled);
      encoder.finalize();
      encoded = encoder.FS.readFile(encoder.outputFilename);
    } finally {
      encoder.delete();
    }
    const input = new MBX.Input({ formats: [MBX.MP4], source: new MBX.BufferSource(encoded) });
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track || (await track.getCodec()) !== 'avc') throw new Error('программный энкодер выдал не avc');
      const video = new MBX.EncodedVideoPacketSource('avc');
      return await writeVideoFile(
        new MBX.Mp4OutputFormat({ fastStart: 'in-memory' }), video, soundtrack, 'aac',
        () => copyPackets(track, video, isCancelled, true, bumper.FRAMES / bumper.FPS), isCancelled,
      );
    } finally {
      input.dispose();
    }
  }

  // WebM: VP9/VP8 + Opus (крайний запасной вариант).
  async function encodeWebm(onProgress, isCancelled) {
    const MBX = window.Mediabunny;
    const config = { width: bumper.W * bumper.SS, height: bumper.H * bumper.SS, frameRate: bumper.FPS, bitrate: WEBM_BITRATE };
    let lastErr = null;
    for (const codec of ['vp9', 'vp8']) {
      if (isCancelled()) throw CANCEL;
      if (!(await MBX.canEncodeVideo(codec, config))) continue;
      let soundtrack = null;
      try { soundtrack = await fetchSoundtrack('opus'); } catch (e) { soundtrack = null; }
      try {
        const video = new MBX.CanvasSource(stagingCanvas, { codec, bitrate: WEBM_BITRATE, keyFrameInterval: 1 });
        const blob = await writeVideoFile(new MBX.WebMOutputFormat(), video, soundtrack, 'opus',
          () => renderFrames((f) => video.add(f / bumper.FPS, 1 / bumper.FPS, { keyFrame: f % 30 === 0 }), onProgress, isCancelled), isCancelled);
        return { blob, ext: 'webm', hasSound: !!soundtrack };
      } catch (e) {
        try { if (soundtrack) soundtrack.input.dispose(); } catch (e2) { /* пусто */ }
        if (e === CANCEL) throw e;
        lastErr = e;
      }
    }
    throw lastErr || new Error('VP9/VP8 недоступны');
  }

  // Выбор пути: H.264 браузера → программный H.264 → VP9/VP8 в WebM.
  async function exportVideo(onProgress, isCancelled) {
    const MBX = window.Mediabunny;
    const W = bumper.W * bumper.SS;
    const H = bumper.H * bumper.SS;
    let soundtrack = null;
    try { soundtrack = await fetchSoundtrack('m4a'); } catch (e) { soundtrack = null; }
    try {
      if (window.VideoEncoder) {
        try {
          if (await MBX.canEncodeVideo('avc', { width: W, height: H, frameRate: bumper.FPS, bitrate: BITRATE })) {
            const video = new MBX.CanvasSource(stagingCanvas, { codec: 'avc', bitrate: BITRATE, keyFrameInterval: 1 });
            const blob = await writeVideoFile(
              new MBX.Mp4OutputFormat({ fastStart: 'in-memory' }), video, soundtrack, 'aac',
              () => renderFrames((f) => video.add(f / bumper.FPS, 1 / bumper.FPS, { keyFrame: true }), onProgress, isCancelled), isCancelled,
            );
            return { blob, ext: 'mp4', hasSound: !!soundtrack };
          }
        } catch (e) {
          if (e === CANCEL) throw e;
          console.warn('Кодек H.264 браузера не удался, переключаюсь на программный:', e);
        }
      }
      if (isCancelled()) throw CANCEL;
      try {
        const blob = await encodeInSoftware(soundtrack, onProgress, isCancelled);
        return { blob, ext: 'mp4', hasSound: !!soundtrack };
      } catch (e) {
        if (e === CANCEL) throw e;
        console.warn('Программный H.264 не удался, переключаюсь на WebM:', e);
      }
      return await encodeWebm(onProgress, isCancelled);
    } finally {
      try { if (soundtrack) soundtrack.input.dispose(); } catch (e) { /* пусто */ }
    }
  }

  exportBtn.addEventListener('click', async () => {
    if (exporter) return;
    stop(); // останавливаем обычное воспроизведение, если шло

    stagingCanvas.width = bumper.W * bumper.SS;
    stagingCanvas.height = bumper.H * bumper.SS;
    const frames = bumper.FRAMES;
    let cancelled = false;
    exporter = { rec: null };

    // Кнопка отмены работает на любом этапе экспорта.
    cancelExportBtn.onclick = () => { cancelled = true; };

    const cleanupAll = () => {
      bumper.setCanvas(bumperCtx());
      exportProgress.hidden = true;
      exporter = null;
      renderCurrent();
    };
    const finishWith = (blob, ext, hasSound) => {
      cleanupAll();
      if (downloadLink.href) URL.revokeObjectURL(downloadLink.href);
      downloadLink.href = URL.createObjectURL(blob);
      downloadLink.download = 'заставка-россия1-2997-' + EXPORT_VERSION + '.' + ext;
      downloadLink.hidden = false;
      exportStatus.hidden = false;
      exportStatus.textContent = (hasSound ? t('stExportDone') : t('stExportDoneNoSound')) + ' · ' + EXPORT_VERSION;
      const size = blob.size > 1024 * 1024
        ? (blob.size / 1024 / 1024).toFixed(1) + ' MB'
        : Math.round(blob.size / 1024) + ' KB';
      downloadLink.textContent = `${t('downloadAgain')} (${ext.toUpperCase()}, ${size})`;
    };
    const showCancelled = () => {
      cleanupAll();
      exportStatus.hidden = false;
      exportStatus.textContent = t('stExportCancelled');
    };

    // Скрытый staging-буфер: в него идёт рендер, видимая канва не трогается.
    const stagingCtx = stagingCanvas.getContext('2d');
    bumper.setCanvas(stagingCtx);
    bumper.renderFrame(0);

    exportStatus.hidden = false;
    exportStatus.textContent = t('stRendering') + ' · ' + EXPORT_VERSION;
    exportProgress.hidden = false;
    progressBar.max = frames;
    progressBar.value = 0;

    try {
      await whenMediabunny();
      const res = await exportVideo((n) => { progressBar.value = n; }, () => cancelled);
      finishWith(res.blob, res.ext, res.hasSound);
    } catch (e) {
      if (e === CANCEL || cancelled) {
        showCancelled();
      } else {
        console.error('Экспорт не удался:', e);
        cleanupAll();
        exportStatus.hidden = false;
        exportStatus.textContent = t('stExportFail');
      }
    }
  });

  // Тестовый доступ: точная установка кадра (используется автотестами).
  window.__seek = (f) => {
    stop();
    frame = Math.max(0, Math.min(bumper.FRAMES - 1, Math.round(f)));
    renderCurrent();
    return frame;
  };

  boot();
})();
