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
  let exportAudio = null;
  function ensureExportAudio() {
    if (exportAudio) return exportAudio;
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const src = ctx.createMediaElementSource(audio);
    const dst = ctx.createMediaStreamDestination();
    src.connect(dst);
    src.connect(ctx.destination);
    exportAudio = { ctx, dst };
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
    stop();
    bumper.setFormat(formatSelect.value === '16:9' ? '16:9' : '4:3');
    bumper.computeLayout(bumperCtx(), titleInput.value);
    updateStageUi();
    renderCurrent();
    saveState();
  });

  resetBtn.addEventListener('click', async () => {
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

  // ── Экспорт видео (MediaRecorder: MP4, при отсутствии — WebM) ───────────────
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
    const stream = canvas.captureStream(bumper.FPS);
    try {
      const ea = ensureExportAudio();
      await ea.ctx.resume();
      const track = ea.dst.stream.getAudioTracks()[0];
      if (track) stream.addTrack(track);
    } catch (e) { /* экспорт без звука, если аудиоконтекст недоступен */ }
    let rec;
    try {
      rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 });
    } catch (e) {
      exportStatus.hidden = false;
      exportStatus.textContent = t('stExportFail');
      return;
    }
    const chunks = [];
    rec.ondataavailable = (ev) => { if (ev.data.size) chunks.push(ev.data); };
    const ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
    let cancelled = false;
    exporter = { rec };

    rec.onstop = () => {
      stop();
      stream.getTracks().forEach((tr) => tr.stop());
      exportProgress.hidden = true;
      exporter = null;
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

    cancelled = false;
    cancelExportBtn.onclick = () => { cancelled = true; try { rec.stop(); } catch (e) { /* пусто */ } };

    // Прогресс привязан к позиции воспроизведения; по концу — остановка записи.
    const progressTimer = setInterval(() => {
      progressBar.value = frame + 1;
      if (!playing) { try { rec.stop(); } catch (e) { /* пусто */ } }
    }, 100);

    const oldStop = rec.stop.bind(rec);
    rec.stop = () => { clearInterval(progressTimer); oldStop(); };

    exportStatus.hidden = true;
    exportProgress.hidden = false;
    progressBar.value = 0;
    stop();
    frame = 0;
    renderCurrent();
    rec.start(200);
    play(true);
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
