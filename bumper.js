// Заставка «РОССИЯ 1» (рекламная) — покадровый рендер на canvas.
// Эталон: 29.97 кадр/с, 138 кадров, поле 654×480 (все координаты — в этих единицах).
'use strict';

const FPS = 30000 / 1001;      // 29.97
const FRAMES = 138;            // длительность заставки в кадрах
const BASE_W = 654;            // ширина эталонного кадра 4:3
let W = BASE_W;                // текущая ширина поля (854 для 16:9)
const H = 480;
const SS = 2;                  // суперсэмплинг канвы (чётность важна для экспорта видео)

const FONT_STACK = "'Franklin Gothic DemiC', 'FranklinGothicDemiC', sans-serif";
const CAP_UNITS = 686, UPM = 1000;              // метрики шрифта
const CAP_MAIN = 30;                            // высота прописных надписи РОССИЯ, px
const CAP_REKLAMA = 7;                          // высота прописных надписи РЕКЛАМА, px
const fontPxOf = (cap) => cap * UPM / CAP_UNITS;
const TRACK_MAIN = 3.5;                         // межбуквенный сдвиг при CAP_MAIN=30, px
const PAD_L = 21, PAD_R = 20;                   // поля плашки относительно «чернил» надписи
const RED_W = 69, RED_H = 66, GAP = 6;          // красный блок и зазор между плашками
const PLAQUE_H = 68, PLAQUE_Y = 204;            // синяя плашка
const BASELINE = PLAQUE_Y + 48;                 // базовая линия надписи (222 + 30)
const REKLAMA_BASELINE = 358.5;                 // строка «РЕКЛАМА»
let REKLAMA_CX = W / 2;
const REKLAMA_INK = 58;                         // ширина строки РЕКЛАМА в эталоне, px
const EMBLEM_INK_H = 46;                        // высота чернил эмблемы «1» в эталоне, px

// ── Геометрия компоновки (пересчитывается при смене текста) ──────────────────
const layout = {
  fontPx: fontPxOf(CAP_MAIN),
  tracking: TRACK_MAIN,
  centerX: W / 2,                                // центр композиции логотипа
  blueX: 173, blueW: 228, redX: 407, redY: 204,
  penStart: 0, chars: [],
};

// ── Оффскрин-буферы ──────────────────────────────────────────────────────────
let mainCtx = null;
const logoCanvas = document.createElement('canvas');
const reflCanvas = document.createElement('canvas');
const beamCanvas = document.createElement('canvas');
const emblemCache = new Map();   // dataURL → HTMLImageElement
let currentEmblemSrc = null;
let currentEmblemImage = null;
let currentEmblemBox = null;     // чернила в единицах viewBox {ix0..}
let whiteEmblem = true;

// Инициализация: подключаем основную канву и буферы.
function initEngine(canvas) {
  mainCtx = canvas.getContext('2d');
  sizeCanvases(canvas);
  return mainCtx;
}

// Подгонка размеров всех канв под текущий формат (4:3 / 16:9).
function sizeCanvases(canvas) {
  canvas.width = W * SS;
  canvas.height = H * SS;
  logoCanvas.width = W * SS;
  logoCanvas.height = H * SS;
  reflCanvas.width = W * SS;
  reflCanvas.height = H * SS;
  beamCanvas.width = W * SS;
  beamCanvas.height = H * SS;
}

// Формат кадра: '4:3' (эталон 654×480) или '16:9' (адаптивный 854×480).
function setFormat(fmt) {
  W = fmt === '16:9' ? 854 : BASE_W;
  REKLAMA_CX = W / 2;
  layout.centerX = W / 2;
  if (mainCtx) sizeCanvases(mainCtx.canvas);
  return W;
}

function getFormat() {
  return W > BASE_W ? '16:9' : '4:3';
}

// ── Текст ────────────────────────────────────────────────────────────────────
function setCanvas(ctx) { mainCtx = ctx; }

// Компоновка: ширина синей плашки по надписи, красный блок правее, всё по центру.
function computeLayout(ctx, text) {
  const fs = fontPxOf(CAP_MAIN);
  ctx.font = `${fs}px ${FONT_STACK}`;
  const chars = [...text];
  const full = ctx.measureText(text);
  const lsbFirst = chars.length ? full.actualBoundingBoxLeft : 0;
  // Полный размах «чернил» с учётом межбуквенного сдвига.
  const natural = full.actualBoundingBoxRight + full.actualBoundingBoxLeft;
  const inkSpan = chars.length ? natural + TRACK_MAIN * (chars.length - 1) : 0;
  const blueW = Math.max(60, Math.round(PAD_L + inkSpan + PAD_R));
  const total = blueW + GAP + RED_W;
  const blueX = layout.centerX - total / 2;
  layout.fontPx = fs;
  layout.tracking = TRACK_MAIN;
  layout.blueW = blueW;
  layout.blueX = blueX;
  layout.redX = blueX + blueW + GAP;
  layout.chars = chars;
  layout.penStart = blueX + PAD_L + lsbFirst;
  layout.inkSpan = inkSpan;
  plaqueSprites.blue = null; // пересобрать спрайт под новую ширину
  return layout;
}

// Рисует строку по буквам с фиксированным межбуквенным сдвигом.
function drawTracked(ctx, text, x, y, capPx, tracking, extra = {}) {
  const fs = fontPxOf(capPx);
  ctx.font = `${fs}px ${FONT_STACK}`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = extra.fill || '#fff';
  ctx.shadowColor = extra.glow || 'rgba(255,255,255,.55)';
  ctx.shadowBlur = extra.glowBlur ?? 5.5 * SS;
  let pen = x;
  for (const ch of text) {
    ctx.fillText(ch, pen, y);
    pen += ctx.measureText(ch).width + tracking;
  }
  ctx.shadowBlur = 0;
  ctx.shadowColor = 'transparent';
  return pen;
}

// ── Плашки: билинейные градиенты по углам, измеренным в эталоне ──────────────
const plaqueSprites = { blue: null, red: null };

// Решает билинейное поле F(u,v)=A+B·u+C·v+D·uv по четырём пробам внутри плашки
// (пробы сняты в точках (0.013|0.982, 0.059|0.926) относительно её размеров).
function bilinearCorners(pTL, pTR, pBL, pBR) {
  const u1 = 0.013, u2 = 0.982, v1 = 0.059, v2 = 0.926;
  return [0, 1, 2].map((k) => {
    // F = A + B·u + C·v + D·uv для одного канала
    const m11 = pTL[k], m21 = pTR[k], m12 = pBL[k], m22 = pBR[k];
    // (m21-m11): вклад по u на верхней кромке; (m22-m12): на нижней
    const duTop = m21 - m11, duBot = m22 - m12;
    // D·(u2-u1)·(v2-v1) = (m22-m12)-(m21-m11)
    const D = (duBot - duTop) / ((u2 - u1) * (v2 - v1));
    const B = (duTop - D * (u2 - u1) * v1) / (u2 - u1);
    const C = (m12 - m11 - D * u1 * (v2 - v1)) / (v2 - v1);
    const A = m11 - B * u1 - C * v1 - D * u1 * v1;
    return [A, A + B, A + C, A + B + C + D]; // TL, TR, BL, BR углы единичного квадрата
  });
}

// Эталонные углы плашек (билинейное поле по пробам из видео).
const BLUE_CORNERS_BASE = bilinearCorners([26, 126, 255], [67, 167, 255], [4, 58, 197], [40, 85, 234]);
const RED_CORNERS_BASE = bilinearCorners([250, 103, 106], [232, 62, 53], [182, 51, 52], [117, 26, 18]);
// Опорные (средние) цвета: при выборе их пикером поле остаётся эталонным.
const BLUE_REF = [34, 134, 235];
const RED_REF = [195, 61, 57];
let plaqueColors = { plaque: '#2286eb', block: '#c33d39' };
let BLUE_CORNERS = BLUE_CORNERS_BASE;
let RED_CORNERS = RED_CORNERS_BASE;

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// Пересчёт углов плашки под выбранный цвет: сохраняем характер освещения
// эталона, масштабируя каждый канал от опорного цвета к выбранному.
function scaleCorners(base, ref, color) {
  return base.map((channel, k) => {
    const s = Math.min(3, color[k] / Math.max(1, ref[k]));
    return channel.map((v) => Math.max(0, Math.min(255, v * s)));
  });
}

// Свой цвет синей плашки и красного блока (колор-пикеры).
function setPlaqueColors(plaqueHex, blockHex) {
  const p = hexToRgb(plaqueHex), b = hexToRgb(blockHex);
  if (p) {
    plaqueColors.plaque = plaqueHex;
    BLUE_CORNERS = scaleCorners(BLUE_CORNERS_BASE, BLUE_REF, p);
    plaqueSprites.blue = null;
  }
  if (b) {
    plaqueColors.block = blockHex;
    RED_CORNERS = scaleCorners(RED_CORNERS_BASE, RED_REF, b);
    plaqueSprites.red = null;
  }
  return { ...plaqueColors };
}

function paintBluePlaque(ctx, x, y, w, h) {
  if (!plaqueSprites.blue || plaqueSprites.blue.width !== Math.round(w * SS)) {
    plaqueSprites.blue = makePlaqueSprite(w, h, BLUE_CORNERS, true);
  }
  const c = hexToRgb(plaqueColors.plaque) || BLUE_REF;
  ctx.save();
  ctx.shadowColor = `rgba(${c[0]},${c[1]},${c[2]},.6)`;
  ctx.shadowBlur = 13 * SS;
  ctx.drawImage(plaqueSprites.blue, x, y, w, h);
  ctx.restore();
}

function paintRedPlaque(ctx, x, y, w, h) {
  if (!plaqueSprites.red) {
    plaqueSprites.red = makePlaqueSprite(RED_W, RED_H, RED_CORNERS);
  }
  const c = hexToRgb(plaqueColors.block) || RED_REF;
  ctx.save();
  ctx.shadowColor = `rgba(${c[0]},${c[1]},${c[2]},.5)`;
  ctx.shadowBlur = 11 * SS;
  ctx.drawImage(plaqueSprites.red, x, y, w, h);
  ctx.restore();
}

function makePlaqueSprite(w, h, corners, centerGlow) {
  const cw = Math.max(2, Math.round(w * SS));
  const ch = Math.max(2, Math.round(h * SS));
  const c = document.createElement('canvas');
  c.width = cw; c.height = ch;
  const g = c.getContext('2d');
  const img = g.createImageData(cw, ch);
  const d = img.data;
  const [[rTL, rTR, rBL, rBR], [gTL, gTR, gBL, gBR], [bTL, bTR, bBL, bBR]] = corners;
  for (let y = 0; y < ch; y++) {
    const v = (y + 0.5) / ch;
    for (let x = 0; x < cw; x++) {
      const u = (x + 0.5) / cw;
      const wTL = (1 - u) * (1 - v), wTR = u * (1 - v), wBL = (1 - u) * v, wBR = u * v;
      const i = (y * cw + x) * 4;
      d[i] = rTL * wTL + rTR * wTR + rBL * wBL + rBR * wBR;
      d[i + 1] = gTL * wTL + gTR * wTR + gBL * wBL + gBR * wBR;
      d[i + 2] = bTL * wTL + bTR * wTR + bBL * wBL + bBR * wBR;
      d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  // Скругление углов (как в эталоне — радиус ~3 px).
  g.globalCompositeOperation = 'destination-in';
  roundRectPath(g, 0, 0, cw, ch, 3 * SS);
  g.fillStyle = '#fff';
  g.fill();
  // Мягкое световое пятно в зоне надписи (блик текста на плашке).
  if (centerGlow) {
    g.globalCompositeOperation = 'source-atop';
    const cg = g.createRadialGradient(cw * 0.5, ch * 0.52, 0, cw * 0.5, ch * 0.52, cw * 0.52);
    cg.addColorStop(0, 'rgba(255,255,255,.16)');
    cg.addColorStop(.6, 'rgba(255,255,255,.07)');
    cg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = cg;
    g.fillRect(0, 0, cw, ch);
  }
  return c;
}

function paintBluePlaque(ctx, x, y, w, h) {
  if (!plaqueSprites.blue || plaqueSprites.blue.width !== Math.round(w * SS)) {
    plaqueSprites.blue = makePlaqueSprite(w, h, BLUE_CORNERS, true);
  }
  ctx.save();
  ctx.shadowColor = 'rgba(28,90,220,.6)';
  ctx.shadowBlur = 13 * SS;
  ctx.drawImage(plaqueSprites.blue, x, y, w, h);
  ctx.restore();
}

function paintRedPlaque(ctx, x, y, w, h) {
  if (!plaqueSprites.red) {
    plaqueSprites.red = makePlaqueSprite(RED_W, RED_H, RED_CORNERS);
  }
  ctx.save();
  ctx.shadowColor = 'rgba(255,55,40,.5)';
  ctx.shadowBlur = 11 * SS;
  ctx.drawImage(plaqueSprites.red, x, y, w, h);
  ctx.restore();
}

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ── Эмблема ──────────────────────────────────────────────────────────────────
function svgDataUrl(src) {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(src);
}

// Загружает SVG-эмблему и измеряет её «чернила» (bbox непрозрачных пикселей).
async function setEmblem(src) {
  // Гарантируем xmlns: без него браузер откажется рисовать SVG как изображение.
  if (/<svg\b(?![^>]*\bxmlns=)/i.test(src)) {
    src = src.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  currentEmblemSrc = src;
  const key = svgDataUrl(src);
  let img = emblemCache.get(key);
  if (!img) {
    img = new Image();
    img.src = key;
    await img.decode();
    emblemCache.set(key, img);
  }
  currentEmblemImage = img;
  // Чернила: рендерим в маленький буфер и ищем bbox альфы.
  const probe = document.createElement('canvas');
  const P = 160;
  probe.width = probe.height = P;
  const pc = probe.getContext('2d', { willReadFrequently: true });
  pc.drawImage(img, 0, 0, P, P);
  const data = pc.getImageData(0, 0, P, P).data;
  let x0 = P, y0 = P, x1 = -1, y1 = -1;
  for (let y = 0; y < P; y++) {
    for (let x = 0; x < P; x++) {
      if (data[(y * P + x) * 4 + 3] > 12) {
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
    }
  }
  const vb = viewBoxOf(src);
  currentEmblemBox = {
    vbW: vb.w, vbH: vb.h,
    ix0: x1 < 0 ? 0 : x0 / P * vb.w,
    iy0: x1 < 0 ? 0 : y0 / P * vb.h,
    ix1: x1 < 0 ? vb.w : (x1 + 1) / P * vb.w,
    iy1: x1 < 0 ? vb.h : (y1 + 1) / P * vb.h,
  };
  return currentEmblemBox;
}

function viewBoxOf(src) {
  const m = /viewBox="([\d.\s+-]+)"/.exec(src);
  const parts = m ? m[1].trim().split(/[\s,]+/).map(Number) : [0, 0, 43.149, 43.149];
  return { x: parts[0], y: parts[1], w: parts[2], h: parts[3] };
}

// Эмблема: белая заливка-силуэт и затухание к низу — как в эталоне
// (у «1» из видео нижняя треть ножки заметно тише).
function emblemBitmap(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const cc = c.getContext('2d');
  cc.drawImage(currentEmblemImage, 0, 0, c.width, c.height);
  if (whiteEmblem) {
    cc.globalCompositeOperation = 'source-in';
    cc.fillStyle = '#fff';
    cc.fillRect(0, 0, c.width, c.height);
  }
  // Затухание к низу: ровный верх до ~половины высоты чернил, затем спад до ~35 %.
  const b = currentEmblemBox;
  const fadeStart = b ? Math.max(0, Math.min(.9, b.iy0 / b.vbH + .48 * (b.iy1 - b.iy0) / b.vbH)) : .5;
  const fadeEnd = b ? Math.max(fadeStart + .05, b.iy1 / b.vbH) : .9;
  const fade = cc.createLinearGradient(0, 0, 0, c.height);
  fade.addColorStop(0, 'rgba(0,0,0,1)');
  fade.addColorStop(fadeStart, 'rgba(0,0,0,1)');
  fade.addColorStop(fadeEnd, 'rgba(0,0,0,.35)');
  fade.addColorStop(1, 'rgba(0,0,0,.35)');
  cc.globalCompositeOperation = 'destination-in';
  cc.fillStyle = fade;
  cc.fillRect(0, 0, c.width, c.height);
  cc.globalCompositeOperation = 'source-over';
  return c;
}

function paintEmblem(ctx, cx, cy, alpha) {
  if (!currentEmblemImage || !currentEmblemBox) return;
  const b = currentEmblemBox;
  const inkW = Math.max(0.01, b.ix1 - b.ix0);
  const inkH = Math.max(0.01, b.iy1 - b.iy0);
  const fit = Math.min(EMBLEM_INK_H / inkH, (RED_W - 12) / inkW);
  const s = fit;
  const drawW = b.vbW * s, drawH = b.vbH * s;
  // Чернила эмблемы центрируем в красном блоке (как в эталоне — чуть выше центра).
  const drawX = cx - (b.ix0 + b.ix1) / 2 * s;
  const drawY = cy - 0.5 - (b.iy0 + b.iy1) / 2 * s;
  const bmp = emblemBitmap(drawW, drawH);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.drawImage(bmp, drawX, drawY, drawW, drawH);
  ctx.restore();
}

// ── Логотип целиком ──────────────────────────────────────────────────────────
function paintLogo(ctx, a) {
  // a = {plaque, text, red} — прозрачности проявления.
  const { blueX, blueW, redX, penStart } = layout;
  if (a.plaque > 0) {
    ctx.save();
    ctx.globalAlpha = a.plaque;
    paintBluePlaque(ctx, blueX, PLAQUE_Y, blueW, PLAQUE_H);
    ctx.restore();
  }
  if (a.text > 0 && layout.chars.length) {
    ctx.save();
    ctx.globalAlpha = a.text;
    drawTracked(ctx, layout.chars.join(''), penStart, BASELINE, CAP_MAIN, TRACK_MAIN);
    ctx.restore();
  }
  if (a.red > 0) {
    ctx.save();
    ctx.globalAlpha = a.red;
    paintRedPlaque(ctx, redX, layout.redY, RED_W, RED_H);
    // Эмблема проявляется вместе с блоком (та же прозрачность materialization).
    paintEmblem(ctx, redX + RED_W / 2, layout.redY + RED_H / 2, a.red);
    ctx.restore();
  }
}

// ── Отражение на «полу» (луч + логотип) ──────────────────────────────────────
function paintReflection(ctx, beamAlpha, logoAlpha) {
  const floorY = PLAQUE_Y + PLAQUE_H + 0.5; // 272.5 — линия «пола»
  const stretch = 1.05;
  const rc = reflCanvas.getContext('2d');
  rc.setTransform(1, 0, 0, 1, 0, 0);
  rc.clearRect(0, 0, reflCanvas.width, reflCanvas.height);

  // Зеркало: dest = floorY + stretch·(floorY − srcY).
  const drawMirrored = (source, alpha, blur) => {
    rc.save();
    rc.scale(SS, SS);
    rc.translate(0, floorY * (1 + stretch));
    rc.scale(1, -stretch);
    rc.filter = `blur(${blur * SS}px)`;
    rc.globalAlpha = alpha;
    rc.drawImage(source, 0, 0, W, H);
    rc.restore();
  };
  rc.filter = 'none';
  if (beamAlpha > 0.004) drawMirrored(beamCanvas, beamAlpha, 9);
  if (logoAlpha > 0.004) {
    drawMirrored(logoCanvas, logoAlpha * 0.62, 11);
    // Широкий мягкий «столб света» под логотипом (длинный хвост отражения).
    const BX = layout.centerX;
    rc.save();
    rc.scale(SS, SS);
    rc.globalAlpha = logoAlpha * 0.15;
    const gg = rc.createRadialGradient(BX, 340, 0, BX, 340, 130);
    gg.addColorStop(0, 'rgba(15,42,115,.55)');
    gg.addColorStop(.55, 'rgba(12,30,90,.22)');
    gg.addColorStop(1, 'rgba(10,25,80,0)');
    rc.fillStyle = gg;
    rc.fillRect(BX - 150, 240, 300, 220);
    rc.restore();
  }

  // Гашение вверх от пола и плавное растворение книзу.
  rc.save();
  rc.setTransform(SS, 0, 0, SS, 0, 0);
  rc.globalCompositeOperation = 'destination-out';
  rc.filter = 'none';
  rc.fillStyle = '#000';
  rc.fillRect(0, 0, W, floorY - 1);
  const g = rc.createLinearGradient(0, floorY, 0, floorY + 150);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(.2, 'rgba(0,0,0,.35)');
  g.addColorStop(.45, 'rgba(0,0,0,.65)');
  g.addColorStop(.75, 'rgba(0,0,0,.9)');
  g.addColorStop(1, 'rgba(0,0,0,1)');
  rc.fillStyle = g;
  rc.fillRect(0, floorY, W, H - floorY);
  rc.restore();

  ctx.save();
  ctx.drawImage(reflCanvas, 0, 0, W * SS, H * SS, 0, 0, W, H);
  ctx.restore();
}

// ── Полоса (линзовая вспышка) ────────────────────────────────────────────────
// Вертикальный профиль полосы в «целевых значениях» пикселей (аддитивно на чёрном),
// расстояния — в единицах half (полуширина на полувысоте из кривой beamHalf).
const BEAM_PROFILE = [
  [0.0, [95, 205, 255], 0.9],
  [0.5, [62, 158, 236], 0.95],
  [1.0, [24, 110, 200], 1.0],
  [1.7, [8, 62, 155], 0.85],
  [2.4, [5, 34, 102], 0.7],
  [3.2, [4, 20, 72], 0.62],
  [4.0, [4, 14, 50], 0.6],
  [5.2, [2, 9, 30], 0.6],
  [6.5, [1, 5, 14], 0.6],
  [8.0, [1, 2, 5], 0.6],
  [10.0, [0, 0, 0], 0.6],
];

function paintBeam(bctx, f) {
  const env = sampleCurve(MOTION.beam, f);
  const coreA = sampleCurve(MOTION.coreGlow, f);
  const half = sampleCurve(MOTION.beamHalf, f);
  const ramp = sampleCurve(MOTION.rightRamp, f);
  const cy = 240;
  const reach = half * 10;
  const DX = W - BASE_W;         // сдвиг композиции для 16:9

  // 1. Полоса: вертикальный профиль; юбка при низкой яркости относительно толще.
  bctx.save();
  bctx.globalCompositeOperation = 'lighter';
  const g = bctx.createLinearGradient(0, cy - reach, 0, cy + reach);
  // Раннее расширение юбки: пока ядро летит, ореол шире, чем в раскрытом состоянии.
  const spread = 1 + 0.45 * Math.max(0, Math.min(1, (20 - f) / 20));
  for (const [t, [r, gg, b], e] of BEAM_PROFILE) {
    const k = Math.pow(env, e);
    const col = `rgba(${Math.round(r * k)},${Math.round(gg * k)},${Math.round(b * k)},1)`;
    const ts = t < 1 ? t : 1 + (t - 1) * spread;
    g.addColorStop(Math.min(1, 0.5 + ts / 20), col);
    if (t > 0) g.addColorStop(Math.max(0, 0.5 - ts / 20), col);
  }
  bctx.fillStyle = g;
  bctx.fillRect(0, cy - reach, W, reach * 2);

  // 1a. Горизонтальная маска: во время пролёта (кадры 1–13) свет держится у ядра.
  const sweep = Math.max(0, Math.min(1, (13 - f) / 6));
  if (sweep > 0.01) {
    const cx = sampleCurve(MOTION.coreX, f) + DX;
    const far = 0.22 + 0.3 * (1 - cx / W);
    const mg = bctx.createLinearGradient(0, 0, W, 0);
    mg.addColorStop(0, `rgba(0,0,0,${far.toFixed(3)})`);
    mg.addColorStop(Math.max(0.001, (cx - 420) / W), `rgba(0,0,0,${far.toFixed(3)})`);
    mg.addColorStop(Math.max(0.002, (cx - 260) / W), 'rgba(0,0,0,.3)');
    mg.addColorStop(Math.max(0.003, (cx - 120) / W), 'rgba(0,0,0,.55)');
    mg.addColorStop(Math.min(0.999, cx / W), 'rgba(0,0,0,1)');
    mg.addColorStop(Math.min(0.998, (cx + 120) / W), 'rgba(0,0,0,.55)');
    mg.addColorStop(Math.min(0.997, (cx + 260) / W), 'rgba(0,0,0,.3)');
    mg.addColorStop(Math.min(0.996, (cx + 420) / W), `rgba(0,0,0,${far.toFixed(3)})`);
    mg.addColorStop(1, `rgba(0,0,0,${(far + 0.12 * ramp).toFixed(3)})`);
    bctx.globalCompositeOperation = 'destination-in';
    bctx.fillStyle = mg;
    bctx.fillRect(0, 0, W, H);
    bctx.globalCompositeOperation = 'lighter';
  }

  // 1b. Широкая синяя « pancake »-гало вокруг ядра (глубокий синий ореол вдали от ядра).
  if (coreA > 0.004) {
    const cx = sampleCurve(MOTION.coreX, f) + DX;
    bctx.save();
    bctx.translate(cx, cy);
    bctx.scale(1, 62 / 420);
    const pa = coreA * 0.62;
    const pg = bctx.createRadialGradient(0, 0, 0, 0, 0, 420);
    pg.addColorStop(0, `rgba(0,55,170,${(pa * .75).toFixed(3)})`);
    pg.addColorStop(.5, `rgba(0,55,170,${(pa * .5).toFixed(3)})`);
    pg.addColorStop(.8, `rgba(0,55,170,${(pa * .25).toFixed(3)})`);
    pg.addColorStop(1, 'rgba(0,55,170,0)');
    bctx.fillStyle = pg;
    bctx.fillRect(-425, -425, 850, 850);
    bctx.restore();
  }

  // 2. Движущееся ядро вспышки (белое в начале, синеет на излёте).
  if (coreA > 0.004) {
    const cx = sampleCurve(MOTION.coreX, f) + DX;
    const whiteF = Math.max(0, Math.min(1, (coreA - 0.35) * 1.5));
    const rad = 55 * (0.5 + 0.5 * Math.min(1, coreA * 1.4));
    bctx.save();
    bctx.translate(cx, cy);
    bctx.scale(1, 0.3);
    const rg = bctx.createRadialGradient(0, 0, 0, 0, 0, rad);
    rg.addColorStop(0, `rgba(255,255,255,${(coreA * whiteF * .9).toFixed(3)})`);
    rg.addColorStop(.4, `rgba(170,235,255,${(coreA * .55).toFixed(3)})`);
    rg.addColorStop(.75, `rgba(100,190,255,${(coreA * .25).toFixed(3)})`);
    rg.addColorStop(1, 'rgba(60,140,255,0)');
    bctx.fillStyle = rg;
    bctx.fillRect(-rad - 10, -rad - 10, (rad + 10) * 2, (rad + 10) * 2);
    // Мягкий хвост за ядром (справа от него) — эллипс без резких кромок.
    bctx.save();
    bctx.translate(cx + 105, cy);
    bctx.scale(1, 0.16);
    const tg = bctx.createRadialGradient(0, 0, 0, 0, 0, 110);
    tg.addColorStop(0, `rgba(120,215,255,${(coreA * .4).toFixed(3)})`);
    tg.addColorStop(1, 'rgba(120,215,255,0)');
    bctx.fillStyle = tg;
    bctx.fillRect(-115, -115, 230, 230);
    bctx.restore();
    bctx.restore();
  }

  // 3. Белое ядро у правого края (разгорается вместе с красным отсветом).
  if (ramp > 0.01 && env > 0.05) {
    bctx.save();
    bctx.translate(580 + DX, 238);
    bctx.scale(1, 0.6);
    const a = env * ramp * .6;
    const bg = bctx.createRadialGradient(0, 0, 0, 0, 0, 105);
    bg.addColorStop(0, `rgba(240,250,255,${a.toFixed(3)})`);
    bg.addColorStop(.5, `rgba(150,210,255,${(a * .5).toFixed(3)})`);
    bg.addColorStop(1, 'rgba(80,140,255,0)');
    bctx.fillStyle = bg;
    bctx.fillRect(-110, -110, 220, 220);
    bctx.restore();
  }

  // 4. Красный отсвет у правого края.
  const rgv = sampleVec(MOTION.redGlow, f);
  if (rgv && rgv[4] > 0.01) {
    const [cx2, cy2, rx2, ry2, ra] = rgv;
    bctx.save();
    bctx.translate(cx2 + DX, cy2);
    bctx.scale(1, ry2 / rx2);
    const rr = bctx.createRadialGradient(0, 0, 0, 0, 0, rx2);
    rr.addColorStop(0, `rgba(255,115,105,${ra.toFixed(3)})`);
    rr.addColorStop(.45, `rgba(255,80,80,${(ra * .5).toFixed(3)})`);
    rr.addColorStop(.75, `rgba(245,60,70,${(ra * .2).toFixed(3)})`);
    rr.addColorStop(1, 'rgba(230,40,55,0)');
    bctx.fillStyle = rr;
    bctx.fillRect(-rx2, -rx2, rx2 * 2, rx2 * 2);
    bctx.restore();
  }
  bctx.restore();
}

// ── РЕКЛАМА ──────────────────────────────────────────────────────────────────
let reklamaTracking = 3.2;

function initReklamaTracking(ctx) {
  const fs = fontPxOf(CAP_REKLAMA);
  ctx.font = `${fs}px ${FONT_STACK}`;
  const m = ctx.measureText('РЕКЛАМА');
  const natural = m.actualBoundingBoxRight + m.actualBoundingBoxLeft;
  reklamaTracking = (REKLAMA_INK - natural) / ('РЕКЛАМА'.length - 1);
}

function paintReklama(ctx, text, alpha) {
  if (alpha <= 0.004 || !text) return;
  ctx.save();
  const fs = fontPxOf(CAP_REKLAMA);
  ctx.font = `${fs}px ${FONT_STACK}`;
  const m = ctx.measureText(text);
  const inkSpan = m.actualBoundingBoxRight + m.actualBoundingBoxLeft + reklamaTracking * ([...text].length - 1);
  const lsb = m.actualBoundingBoxLeft;
  drawTracked(ctx, text, REKLAMA_CX - inkSpan / 2 + lsb, REKLAMA_BASELINE, CAP_REKLAMA, reklamaTracking,
    { fill: 'rgba(200,218,255,.36)', glow: 'rgba(160,190,255,.4)', glowBlur: 1 * SS });
  ctx.restore();
}

// ── Кадр целиком ─────────────────────────────────────────────────────────────
const state = {
  title: 'РОССИЯ',
  reklamaText: 'РЕКЛАМА',
  reklamaOn: true,
};

function renderFrame(f) {
  const ctx = mainCtx;
  ctx.setTransform(SS, 0, 0, SS, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.filter = 'none';
  ctx.fillStyle = '#020202';
  ctx.fillRect(0, 0, W, H);

  // Логотип полной силы — источник для отражения.
  const lc = logoCanvas.getContext('2d');
  lc.setTransform(SS, 0, 0, SS, 0, 0);
  lc.clearRect(0, 0, W, H);
  paintLogo(lc, { plaque: 1, text: 1, red: 1 });

  // Луч рисуем в отдельный буфер: он нужен и на «полу» (отражение).
  const env = sampleCurve(MOTION.beam, f);
  const bc = beamCanvas.getContext('2d');
  bc.setTransform(1, 0, 0, 1, 0, 0);
  bc.clearRect(0, 0, beamCanvas.width, beamCanvas.height);
  bc.setTransform(SS, 0, 0, SS, 0, 0);
  paintBeam(bc, f);
  ctx.drawImage(beamCanvas, 0, 0, W * SS, H * SS, 0, 0, W, H);

  const reflLogo = sampleCurve(MOTION.reflection, f);
  paintReflection(ctx, env * 0.12, reflLogo);

  const a = {
    plaque: sampleCurve(MOTION.plaque, f),
    text: sampleCurve(MOTION.text, f),
    red: sampleCurve(MOTION.red, f),
  };
  paintLogo(ctx, a);

  if (state.reklamaOn) {
    paintReklama(ctx, state.reklamaText, sampleCurve(MOTION.reklama, f));
  }
  ctx.globalAlpha = 1;
}

// ── Публичный API для editor.js ──────────────────────────────────────────────
window.bumper = {
  FPS, FRAMES, H, SS, BASE_W, CAP_MAIN, CAP_REKLAMA, RED_W, RED_H, GAP,
  fontPxOf, initEngine, setCanvas, setEmblem, computeLayout, renderFrame,
  initReklamaTracking, setFormat, getFormat, setPlaqueColors,
  state,
  layout,
  get W() { return W; },
  get currentEmblemBox() { return currentEmblemBox; },
  get reklamaTracking() { return reklamaTracking; },
  get plaqueColors() { return { ...plaqueColors }; },
  get whiteEmblem() { return whiteEmblem; },
  set whiteEmblem(v) { whiteEmblem = v; },
};
