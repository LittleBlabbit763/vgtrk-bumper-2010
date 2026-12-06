// Локализация интерфейса: RU (по умолчанию) и EN. Переключатель — в шапке.
'use strict';

const I18N_STRINGS = {
  ru: {
    brand: 'ВГТРК · реклама',
    onDevice: 'Обработка на устройстве',
    heading: 'Заставка «РОССИЯ 1»',
    preview: 'Предпросмотр',
    stage: 'Кадр заставки',
    play: 'Воспроизвести',
    pause: 'Пауза',
    replay: 'С начала',
    position: 'Кадр',
    sound: 'Звук',
    soundTitle: 'Звук в предпросмотре',
    contentHeading: 'Содержание',
    reset: 'Сбросить',
    plaqueText: 'Текст синей плашки',
    emblemLabel: 'Векторная эмблема',
    emblemCustom: 'Свой SVG…',
    emblemCustomDone: 'Свой SVG ✓',
    uploadSvg: 'Загрузить свой SVG',
    uploadSvgLabel: 'Загрузить свой SVG',
    whiteEmblem: 'Белая заливка эмблемы (силуэт)',
    colorsHeading: 'Цвета',
    plaqueColor: 'Плашка',
    blockColor: 'Блок эмблемы',
    formatLabel: 'Формат видео',
    format43: '4:3 — оригинальный',
    format169: '16:9 — адаптивный',
    reklamaHeading: 'Надпись «Реклама»',
    showCaption: 'Показывать надпись внизу',
    textLabel: 'Текст',
    settingsHeading: 'Настройки',
    saveSettings: 'Скачать настройки',
    openSettings: 'Открыть настройки',
    openSettingsLabel: 'Открыть настройки',
    exportHeading: 'Экспорт видео',
    resolution: 'Разрешение',
    duration: 'Длительность',
    frames: 'кадров',
    frameRate: 'Частота кадров',
    soundExport: 'из эталона',
    downloadVideo: 'Скачать видео',
    cancel: 'Отменить',
    exportProgress: 'Ход экспорта видео',
    stRendering: 'Рендер кадров…',
    downloadAgain: 'Скачать ещё раз',
    // Статусы
    stReset: 'Настройки сброшены.',
    stSvgLoaded: 'SVG загружен.',
    stNotSvg: 'Это не SVG-файл.',
    stSaved: 'Настройки сохранены в файл.',
    stLoaded: 'Настройки загружены.',
    stBadJson: 'Не удалось разобрать JSON настроек.',
    stExportDone: 'Готово: 138 кадров, 29.97 кадр/с.',
    stExportDoneNoSound: 'Готово: 138 кадров, 29.97 кадр/с, без звука — аудиосистема недоступна.',
    stExportCancelled: 'Экспорт отменён.',
    stNoRecorder: 'Браузер не поддерживает запись видео (MediaRecorder).',
    stExportFail: 'Не удалось записать видео в этом браузере.',
  },
  en: {
    brand: 'VGTRK · ad break',
    onDevice: 'On-device processing',
    heading: 'Russia 1 ident',
    preview: 'Preview',
    stage: 'Ident frame',
    play: 'Play',
    pause: 'Pause',
    replay: 'From the start',
    position: 'Frame',
    sound: 'Sound',
    soundTitle: 'Preview sound',
    contentHeading: 'Content',
    reset: 'Reset',
    plaqueText: 'Blue plaque text',
    emblemLabel: 'Vector emblem',
    emblemCustom: 'Custom SVG…',
    emblemCustomDone: 'Custom SVG ✓',
    uploadSvg: 'Upload your SVG',
    uploadSvgLabel: 'Upload your SVG',
    whiteEmblem: 'White emblem fill (silhouette)',
    colorsHeading: 'Colors',
    plaqueColor: 'Plaque',
    blockColor: 'Emblem block',
    formatLabel: 'Video format',
    format43: '4:3 — original',
    format169: '16:9 — adaptive',
    reklamaHeading: '“Реклама” caption',
    showCaption: 'Show the caption at the bottom',
    textLabel: 'Text',
    settingsHeading: 'Settings',
    saveSettings: 'Save settings',
    openSettings: 'Open settings',
    openSettingsLabel: 'Open settings',
    exportHeading: 'Video export',
    resolution: 'Resolution',
    duration: 'Duration',
    frames: 'frames',
    frameRate: 'Frame rate',
    soundExport: 'from the reference',
    downloadVideo: 'Download video',
    cancel: 'Cancel',
    exportProgress: 'Video export progress',
    stRendering: 'Rendering frames…',
    downloadAgain: 'Download again',
    stReset: 'Settings reset.',
    stSvgLoaded: 'SVG loaded.',
    stNotSvg: 'This is not an SVG file.',
    stSaved: 'Settings saved to a file.',
    stLoaded: 'Settings loaded.',
    stBadJson: 'Could not parse the settings JSON.',
    stExportDone: 'Done: 138 frames, 29.97 fps.',
    stExportDoneNoSound: 'Done: 138 frames, 29.97 fps, no sound — audio system unavailable.',
    stExportCancelled: 'Export cancelled.',
    stNoRecorder: 'This browser does not support video recording (MediaRecorder).',
    stExportFail: 'Could not record video in this browser.',
  },
};

// Текущий язык интерфейса.
const i18n = { lang: 'ru' };

function i18nApply(lang) {
  if (!I18N_STRINGS[lang]) lang = 'ru';
  i18n.lang = lang;
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const value = I18N_STRINGS[lang][el.dataset.i18n];
    if (value != null) el.textContent = value;
  });
  document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    const value = I18N_STRINGS[lang][el.dataset.i18nAria];
    if (value != null) el.setAttribute('aria-label', value);
  });
  document.querySelectorAll('[data-i18n-title]').forEach((el) => {
    const value = I18N_STRINGS[lang][el.dataset.i18nTitle];
    if (value != null) el.setAttribute('title', value);
  });
  // Опция «Свой SVG» в выпадающем списке эмблем.
  const customOpt = document.querySelector('option[value="custom"]');
  if (customOpt) {
    if (!customOpt.disabled) customOpt.textContent = I18N_STRINGS[lang].emblemCustomDone;
    else customOpt.textContent = I18N_STRINGS[lang].emblemCustom;
  }
  // Кнопки переключателя.
  document.querySelectorAll('.language-switch [data-language]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.language === lang));
  });
}

// Перевод по ключу (для динамических строк статусов).
function i18nT(key) {
  return I18N_STRINGS[i18n.lang][key] ?? I18N_STRINGS.ru[key] ?? key;
}

window.i18n = {
  strings: I18N_STRINGS,
  apply: i18nApply,
  t: i18nT,
  get lang() { return i18n.lang; },
};
