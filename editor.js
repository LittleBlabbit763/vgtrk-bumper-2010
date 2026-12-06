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

  // Единый аудиоконтекст экспорта: создаётся один раз и живёт дальше,
  // чтобы предпросмотр со звуком не ломался после первого экспорта.
  // monitor — слышимый путь (предпросмотр); на время экспорта он приглушается,
  // а в запись звук идёт напрямую через dst в реальном времени.
  let exportAudio = null;
  function ensureExportAudio() {
    if (exportAudio) return exportAudio;
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const src = ctx.createMediaElementSource(audio);
    const monitor = ctx.createGain();
    const dst = ctx.createMediaStreamDestination();
    src.connect(monitor);
    monitor.connect(ctx.destination);
    src.connect(dst);
    exportAudio = { ctx, dst, monitor };
    return exportAudio;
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

  // ── Экспорт видео (двухпроходный, детерминированный) ────────────────────────
  // Проход 1: все 138 кадров рендерятся заранее и складываются в JPEG-блобы —
  // скорость машины больше не влияет на результат записи.
  // Проход 2: MediaRecorder пишет захватную канву (captureStream(0) +
  // requestFrame) — на каждом слоте f × (1/29.97 c) фиксируется готовый кадр
  // f (декодируется с опережением). Длительность, порядок кадров и звук
  // точные всегда. Предпросмотр во время экспорта не воспроизводится:
  // видимая канва не трогается до конца записи; слышимый путь звука
  // приглушён, а в запись звук идёт синхронно в реальном времени.
  const exportCanvas = document.createElement('canvas');
  let exportRafId = 0;

  function pickMime() {
    const variants = [
      'video/mp4;codecs="avc1.42E01E,mp4a.40.2"',
      'video/mp4',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ];
    for (const v of variants) {
      if (window.MediaRecorder && MediaRecorder.isTypeSupported(v)) return v;
    }
    return '';
  }

  exportBtn.addEventListener('click', async () => {
    if (exporter) return;
    const mime = pickMime();
    if (!mime) { exportStatus.hidden = false; exportStatus.textContent = t('stNoRecorder'); return; }
    stop(); // останавливаем обычное воспроизведение, если шло

    exportCanvas.width = bumper.W * bumper.SS;
    exportCanvas.height = bumper.H * bumper.SS;
    const exportCtx = exportCanvas.getContext('2d');
    const frames = bumper.FRAMES;
    let rec = null;
    let cancelled = false;
    exporter = { rec: null };

    // Кнопка отмены работает и во время рендера кадров, и во время записи.
    cancelExportBtn.onclick = () => {
      cancelled = true;
      if (rec) { try { rec.stop(); } catch (e) { /* пусто */ } }
    };

    // ── Проход 1: рендер всех кадров ──────────────────────────────────────────
    const renderBuf = document.createElement('canvas');
    renderBuf.width = exportCanvas.width;
    renderBuf.height = exportCanvas.height;
    bumper.setCanvas(renderBuf.getContext('2d'));
    const frameBlobs = new Array(frames).fill(null);
    exportStatus.hidden = false;
    exportStatus.textContent = t('stRendering');
    exportProgress.hidden = false;
    progressBar.max = frames * 2;
    progressBar.value = 0;
    const toBlob = (idx) => new Promise((res) => renderBuf.toBlob((b) => { frameBlobs[idx] = b; res(); }, 'image/jpeg', 0.95));
    for (let f = 0; f < frames && !cancelled; f++) {
      bumper.renderFrame(f);
      await toBlob(f);
      progressBar.value = f + 1;
      if ((f & 7) === 7) await new Promise((r) => requestAnimationFrame(r)); // отдать тик интерфейсу
    }
    const stopExport = () => {
      cancelAnimationFrame(exportRafId);
      bumper.setCanvas(bumperCtx());
      exportProgress.hidden = true;
      exporter = null;
      renderCurrent();
    };
    if (cancelled) {
      stopExport();
      exportStatus.hidden = false;
      exportStatus.textContent = t('stExportCancelled');
      return;
    }

    // ── Проход 2: запись ──────────────────────────────────────────────────────
    let stream = exportCanvas.captureStream(0);
    let vtrack = stream.getVideoTracks()[0];
    const canRequest = !!(vtrack && typeof vtrack.requestFrame === 'function');
    if (!canRequest) {
      // Запасной путь (нет requestFrame): автосъёмка с частотой эталона.
      stream.getTracks().forEach((tr) => tr.stop());
      stream = exportCanvas.captureStream(bumper.FPS);
      vtrack = stream.getVideoTracks()[0];
    }

    // Звук записи: с нуля, в реальном времени; слышимый путь приглушён.
    try {
      const ea = ensureExportAudio();
      await ea.ctx.resume();
      ea.monitor.gain.value = 0;
      const at = ea.dst.stream.getAudioTracks()[0];
      if (at) stream.addTrack(at);
    } catch (e) { /* пишем без звука, если аудиоконтекст недоступен */ }

    let recOk = true;
    try {
      rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 });
    } catch (e) {
      recOk = false;
    }
    if (!recOk) {
      stopExport();
      exportStatus.hidden = false;
      exportStatus.textContent = t('stExportFail');
      return;
    }
    const chunks = [];
    rec.ondataavailable = (ev) => { if (ev.data.size) chunks.push(ev.data); };
    const ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';

    const cleanup = () => {
      cancelAnimationFrame(exportRafId);
      try { stream.getTracks().forEach((tr) => tr.stop()); } catch (e) { /* пусто */ }
      try { if (exportAudio) exportAudio.monitor.gain.value = 1; } catch (e) { /* пусто */ }
      for (const bm of bitmaps) { if (bm && bm.close) bm.close(); }
      bumper.setCanvas(bumperCtx());
      exportProgress.hidden = true;
      exporter = null;
      renderCurrent();
    };

    rec.onstop = () => {
      cleanup();
      if (cancelled) { exportStatus.hidden = false; exportStatus.textContent = t('stExportCancelled'); return; }
      const blob = new Blob(chunks, { type: mime.split(';')[0] });
      if (downloadLink.href) URL.revokeObjectURL(downloadLink.href);
      downloadLink.href = URL.createObjectURL(blob);
      downloadLink.download = 'заставка-россия1-2997.' + ext;
      downloadLink.hidden = false;
      exportStatus.hidden = false;
      exportStatus.textContent = t('stExportDone');
      const size = blob.size > 1024 * 1024
        ? (blob.size / 1024 / 1024).toFixed(1) + ' MB'
        : Math.round(blob.size / 1024) + ' KB';
      downloadLink.textContent = `${t('downloadAgain')} (${ext.toUpperCase()}, ${size})`;
    };

    // Обработчик отмены уже назначен на весь экспорт (см. выше).
    exporter = { rec };

    // Декодирование кадров с опережением: к слоту кадра f битмап уже готов.
    const bitmaps = new Array(frames).fill(null);
    let captured = -1;
    let nextToDecode = 0;
    const DECODE_LEAD = 6;
    const pump = () => {
      while (nextToDecode < frames && nextToDecode < captured + 1 + DECODE_LEAD && !bitmaps[nextToDecode]) {
        const i = nextToDecode++;
        createImageBitmap(frameBlobs[i]).then((bm) => { bitmaps[i] = bm; }).catch(() => { /* кадр пропускается */ });
      }
    };

    exportStatus.hidden = true;
    progressBar.value = frames;

    // Кадр 0 декодируем до старта записи, чтобы первый слот был точным.
    try { bitmaps[0] = await createImageBitmap(frameBlobs[0]); nextToDecode = 1; } catch (e) { /* пусто */ }
    pump();

    audio.currentTime = 0;
    try { await audio.play(); } catch (e) { /* видео будет без звука */ }
    rec.start(200);

    const frameDur = 1000 / bumper.FPS;
    const t0 = performance.now(); // начало таймлайна слотов
    const tick = () => {
      if (!exporter || cancelled) return;
      const slot = Math.min(frames - 1, Math.floor((performance.now() - t0) / frameDur));
      if (captured < slot) {
        // Фиксируем кадр слота (или предыдущий, если декод ещё не готов —
        // таймлайн при этом не растягивается).
        const bm = bitmaps[captured + 1];
        if (bm) {
          exportCtx.drawImage(bm, 0, 0);
          if (bm.close) bm.close();
          bitmaps[captured + 1] = null;
        }
        if (canRequest) vtrack.requestFrame();
        captured++;
        progressBar.value = frames + captured + 1;
        pump();
      }
      if (captured >= frames - 1) {
        // Дать рекордеру дописать последний кадр, затем остановить запись.
        setTimeout(() => { try { rec.stop(); } catch (e) { /* пусто */ } }, 150);
        return;
      }
      exportRafId = requestAnimationFrame(tick);
    };
    exportRafId = requestAnimationFrame(tick);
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
