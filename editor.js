'use strict';

const element = (id) => document.getElementById(id);
const fps = 25;
const frameCount = 125;
const editorBuildQuery = new URL(document.currentScript.src).search;
const defaults = Object.freeze({
  title: 'РОССИЯ', logo: 'rtr-cyr', customSvg: '',
  blue: '#0054d8', red: '#ce0820', textColor: '#ffffff', markColor: '#ffffff',
  backgroundColor: '#101e38', lightColor: '#437aff', sound: true,
});
const colorKeys = ['blue', 'red', 'textColor', 'markColor', 'backgroundColor', 'lightColor'];
const colorPattern = /^#[0-9a-f]{6}$/i;
const stage = element('stage');
const viewport = element('viewport');
const audio = element('audio');
const background = element('background');
const plaqueCrop = element('plaqueCrop');
const wordmark = element('wordmark');
const projected = [element('projectedA'), element('projectedB')];
const cube = element('cube');
const cubeVolume = element('cubeVolume');
const exporting = new URLSearchParams(location.search).has('export');
let current = {...defaults};
let frame = 0;
let running = false;
let start = 0;
let activeAnimation = 0;

if (exporting) document.documentElement.classList.add('export');
const fontLoading = document.fonts.load('700 29px Russia');
new ResizeObserver(() => {
  stage.style.transform = `scale(${viewport.clientWidth / 960})`;
}).observe(viewport);

// Map the four corners of a 1100 × 1100 face using a planar homography.
function quadMatrix([x0, y0, x1, y1, x2, y2, x3, y3]) {
  const dx1 = x1 - x2;
  const dx2 = x3 - x2;
  const dy1 = y1 - y2;
  const dy2 = y3 - y2;
  const dx3 = x0 - x1 + x2 - x3;
  const dy3 = y0 - y1 + y2 - y3;
  const determinant = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / determinant;
  const h = (dx1 * dy3 - dx3 * dy1) / determinant;
  return [x1-x0+g*x1,y1-y0+g*y1,g,x3-x0+h*x3,y3-y0+h*y3,h,x0,y0];
}

function projectQuad([ax,ay,g,bx,by,h,ox,oy]) {
  const size = 1100;
  return `matrix3d(${[
    ax/size,ay/size,0,g/size,bx/size,by/size,0,h/size,0,0,1,0,ox,oy,0,1,
  ].join(',')})`;
}

const backdropContext = background.getContext('2d', {alpha:false});
const backdropPixels = backdropContext.createImageData(background.width, background.height);
const backdropBasis = backdropLights.map(([cx,cy,sx,sy]) => {
  return Float32Array.from({length:background.width*background.height}, (_, index) => {
    const x = index%background.width/(background.width-1);
    const y = Math.floor(index/background.width)/(background.height-1);
    return Math.exp(-.5*(((x-cx)/sx)**2+((y-cy)/sy)**2));
  });
});
const backdropCache = new Map();
const particleContext = element('particles').getContext('2d');

function drawBackdrop(index) {
  if (!backdropCache.has(index)) {
    const coeffs = backdropTrack[index];
    const buffer = backdropPixels.data;
    for (let i=0; i<buffer.length/4; i++) {
      let r=coeffs[0], g=coeffs[1], b=coeffs[2];
      for (let j=0; j<backdropBasis.length; j++) {
        const weight = backdropBasis[j][i];
        r += weight*coeffs[j*3+3];
        g += weight*coeffs[j*3+4];
        b += weight*coeffs[j*3+5];
      }
      const noise = ((Math.imul(i+1,169787) ^ Math.imul(index+1,917117)) >>> 11)%11/11-.5;
      buffer[i*4] = r+noise;
      buffer[i*4+1] = g+noise;
      buffer[i*4+2] = b+noise;
      buffer[i*4+3] = 255;
    }
    backdropCache.set(index,new ImageData(new Uint8ClampedArray(buffer),background.width,background.height));
  }
  backdropContext.putImageData(backdropCache.get(index),0,0);
}

function drawParticles(index) {
  particleContext.clearRect(0,0,960,540);
  for (const [x,y,radius,alpha] of sparkTrack[index] ?? []) {
    const glow = particleContext.createRadialGradient(x,y,0,x,y,radius);
    glow.addColorStop(0,`rgba(194,215,255,${alpha})`);
    glow.addColorStop(.42,`rgba(117,160,241,${alpha*.49})`);
    glow.addColorStop(1,'rgba(108,155,255,0)');
    particleContext.fillStyle = glow;
    particleContext.fillRect(x-radius,y-radius,radius*2,radius*2);
  }
}

// Coordinates in cube space, fixed to each physical side throughout the turn.
const reliefArtwork = {centerU:.511,centerV:.504,width:.936,height:1.006,depth:.016};

// Lens registration of the reflected vector, in the 320 × 180 camera grid.
// Center and size register the image from the refracted inner face. The last
// two values control transmitted contrast and diffusion through the glass.
const throughGlassImage = {
  7:[204.73,83.73,59.69,121.78,.26,7],
  8:[189.24,85.45,65.25,95.73,.34,6],
  9:[177.11,85.78,65.01,80.25,.43,6],
  10:[169.66,85.98,60.08,68.63,.30,8],
  11:[163.5,86.3,50.2,57.35,.19,11],
  12:[155.02,86.39,25.35,50.97,.22,9],
  13:[152.83,86.85,26.67,44.64,.19,11],
};
const artworkCorners = [[0,0],[1,0],[1,1],[0,1]];

function surfaceArtworkMatrix(mesh, centerU, centerV, width, height, depth) {
  return quadMatrix(artworkCorners.flatMap(([u,v])=>mesh.projectSurface(
    centerU+(u-.5)*width,centerV+(v-.5)*height,depth
  ).map(coordinate=>coordinate*3)));
}

function reflectedArtworkMatrix(inner, [x,y,width,height]) {
  const [centerX,centerY] = inner.project(.5,.5);
  const scaleX = width/(inner.project(1,.5)[0]-inner.project(0,.5)[0]);
  const scaleY = height/(inner.project(.5,1)[1]-inner.project(.5,0)[1]);
  return quadMatrix(artworkCorners.flatMap(([u,v])=>{
    const [px,py] = inner.project(u,v);
    return [(x+(px-centerX)*scaleX)*3,(y+(py-centerY)*scaleY)*3];
  }));
}

function drawLetters(index) {
  for (let faceIndex=0; faceIndex<projected.length; faceIndex++) {
    const plane = projected[faceIndex];
    const wrapper = plane.parentElement;
    const face = selectCubeFace(index,faceIndex);
    wrapper.hidden = !face || face.opacity <= 0;
    if (wrapper.hidden) continue;
    wrapper.style.clipPath = face.clipped;
    const reflection = wrapper.querySelector('.optical-image');
    const aperture = reflection.parentElement;
    const inner = face.opticalPlane && cubeScene(index)?.innerFaces.find(surface=>surface.face===face.mesh);
    const refracted = inner && throughGlassImage[index];
    aperture.hidden = !refracted;
    if (refracted) {
      aperture.style.clipPath = `polygon(${face.mesh.corners.map(([x,y])=>`${x/3.2}% ${y/1.8}%`).join(',')})`;
      reflection.style.transform = projectQuad(reflectedArtworkMatrix(inner,refracted));
      reflection.style.opacity = Math.min(1,refracted[4]/face.opacity);
      reflection.style.filter = `blur(${refracted[5]}px)`;
      reflection.classList.toggle('falloff', index>=11);
    }
    plane.style.opacity = refracted ? .028 : 1;
    const artwork = faceIndex===0 && index>=19 ? redArtworkTrack[index-19] : null;
    const planar = index>=firstRevealFrame;
    let matrix;
    let projectRelief;
    if (face.mesh) {
      const {centerU,centerV,width,height,depth} = reliefArtwork;
      const inWorld = (u,v,z) => face.mesh.projectSurface(
        centerU+(u-.5)*width,centerV+(v-.5)*height,z
      ).map(coordinate=>coordinate*3);
      matrix = surfaceArtworkMatrix(face.mesh,centerU,centerV,width,height,depth);
      projectRelief = (u,v,z=0) => inWorld(u,v,depth*(1-z));
      plane.dataset.cubeFace = face.mesh.n.join(',');
    } else {
      matrix = quadMatrix(face.corners);
      delete plane.dataset.cubeFace;
      if (planar && artwork) {
        const [ax,ay,g,bx,by,h,ox,oy] = matrix;
        const [centerX,centerY,scaleX,scaleY] = artwork;
        const x = centerX-scaleX/2;
        const y = centerY-scaleY/2;
        const w = 1+g*x+h*y;
        matrix = [ax*scaleX/w,ay*scaleX/w,g*scaleX/w,bx*scaleY/w,by*scaleY/w,h*scaleY/w,
          (ox+ax*x+bx*y)/w,(oy+ay*x+by*y)/w];
      }
    }
    plane.style.transform = projectQuad(matrix);
    wrapper.style.opacity = face.opacity;
    plane.classList.toggle('near-reflection', index === 7 && faceIndex === 0);
    plane.style.setProperty('--face-tint', `${index === 6 ? 45 : 19*(1-cubeFacing(index))}%`);
    plane.classList.toggle('planar-artwork', Boolean(artwork));
    if (artwork) {
      const phase = Math.min(1,(index-18)/4);
      const [r,g,b] = artwork.slice(4).map(value => Math.round(phase*(value-255)));
      plane.style.setProperty('--artwork-light', `rgb(from var(--mark-color) calc(r + ${r}) calc(g + ${g}) calc(b + ${b}))`);
    }
    wrapper.style.filter = index===11 && faceIndex===1 ? 'blur(1.3px)'
      : artwork ? `blur(${index<29 ? .28 : .22}px)` : '';
    const walls = wrapper.querySelector('.letter-walls');
    walls.style.opacity = refracted ? .025 : 1;
    walls.innerHTML = planar ? '' : reliefShape(matrix,index,faceIndex,projectRelief);
  }
}

const plaqueLight = element('plaqueLight').getContext('2d');
const plaquePixels = plaqueLight.createImageData(270,84);
const bloomSurface = element('logoBloom');
const bloomContext = bloomSurface.getContext('2d');
const bloomPixels = bloomContext.createImageData(960,37);

function palettesDelta(a,b) {
  const channels = (hex) => hex.slice(1).match(/../g).map(value=>parseInt(value,16));
  return channels(a).map((value,index)=>value-channels(b)[index]);
}

function drawOpticalProfile(target, profiles, rows, step, tint, clearEdge, xCoordinates) {
  const {width,height,data} = target;
  const xScale = (profiles[0].length-1)/(width-1);
  let y0 = 0;
  for (let y=0; y<height; y++) {
    const offset = y*step;
    while (y0<rows.length-2 && rows[y0+1]<offset) y0++;
    const yBlend = Math.max(0,Math.min(1,(offset-rows[y0])/(rows[y0+1]-rows[y0])));
    const top = profiles[y0];
    const bottom = profiles[y0+1];
    for (let x=0; x<width; x++) {
      const pos=xCoordinates ? xCoordinates[x] : x*xScale;
      const level = (y*width+x)*4;
      if (pos < 0 || pos > top.length-1) {
        data[level+3]=0;
        continue;
      }
      const left=Math.min(top.length-2,Math.floor(pos));
      const t=pos-left;
      const material = clearEdge ? 0 : 1-Math.min(...top[left])/255;
      for (let channel=0;channel<3;channel++) {
        const upper=top[left][channel]*(1-t)+top[left+1][channel]*t;
        const lower=bottom[left][channel]*(1-t)+bottom[left+1][channel]*t;
        const component=upper*(1-yBlend)+lower*yBlend;
        const weight = clearEdge ? component/255 : material;
        data[level+channel]=component+tint[channel]*weight;
      }
      data[level+3]=clearEdge ? Math.round(255*Math.min(1,(offset+1)/3,(height-y)/4)) : 255;
    }
  }
}

function drawLogoLights(index) {
  const at = index-firstRevealFrame;
  bloomSurface.hidden = at<0;
  if (at<0) return;
  drawOpticalProfile(plaquePixels,blueLightProfiles[at],blueLightRows,1,palettesDelta(current.blue,defaults.blue),false);
  plaqueLight.putImageData(plaquePixels,0,0);
  const [originalLeft,,originalRed] = revealPose(index,referencePlaqueWidth);
  const [left,,red] = revealPose(index);
  const sourceScale = (bloomProfiles[at][0].length-1)/499.5;
  const xCoordinates = Float32Array.from({length:bloomPixels.width}, (_,x) => {
    const original = x<left ? originalLeft+(x-left)
      : x>=red ? originalRed+(x-red)
      : originalLeft+(x-left)*(originalRed-originalLeft)/(red-left);
    return (original-230)*sourceScale;
  });
  drawOpticalProfile(bloomPixels,bloomProfiles[at],bloomLightRows,2,palettesDelta(current.lightColor,defaults.lightColor),true,xCoordinates);
  bloomContext.putImageData(bloomPixels,0,0);
}

// Optical softness measured at the moving cube edges, in stage pixels.
const rotationBlur = [2.8,3.1,2.7,1.55,1.35,1.35,1.2,.82,.67,.44,.41,.42,.47,.42,.42];

function renderFrame(index) {
  frame = Math.max(0, Math.min(frameCount - 1, Math.round(index)));
  drawBackdrop(frame);
  drawParticles(frame);
  const blur = rotationBlur[frame-firstCameraFrame];
  cubeVolume.style.filter = blur ? `blur(${blur}px)` : '';
  drawCube(cube,frame,current.red===defaults.red);
  drawLetters(frame);
  plaqueCrop.hidden = frame < firstRevealFrame;
  if (!plaqueCrop.hidden) {
    const [left,blueRight,,,typeOffset] = revealPose(frame);
    Object.assign(plaqueCrop.style, {left: `${left}px`, top: '244px', width: `${blueRight-left}px`});
    stage.style.setProperty('--word-offset', `${typeOffset}px`);
  }
  drawLogoLights(frame);
  element('position').value = frame;
  element('time').value = uiSeconds(frame / fps);
}

function checkSvg(source) {
  if (typeof source !== 'string' || !source.trim() || source.length > 400000) {
    throw new InterfaceError('uploadLimit');
  }
  const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
  const root = doc.documentElement;
  if (root.localName !== 'svg' || doc.querySelector('parsererror')) throw new InterfaceError('invalidSvg');
  if (!root.hasAttribute('xmlns')) root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const viewBox = root.getAttribute('viewBox')?.trim().split(/[ ,]+/).map(Number);
  if (!viewBox || viewBox.length !== 4 || viewBox.some((part) => !Number.isFinite(part)) || viewBox[2] <= 0 || viewBox[3] <= 0) {
    const width = Number(root.getAttribute('width')?.replace(/px$/, ''));
    const height = Number(root.getAttribute('height')?.replace(/px$/, ''));
    if (!(width > 0 && height > 0)) throw new InterfaceError('svgSize');
    root.setAttribute('viewBox', `0 0 ${width} ${height}`);
  }
  root.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  root.removeAttribute('width');
  root.removeAttribute('height');
  return new XMLSerializer().serializeToString(root);
}

function validate(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new InterfaceError('invalidSettings');
  const next = {...defaults};
  if (input.title != null) {
    if (typeof input.title !== 'string' || input.title.length > 100) throw new InterfaceError('titleLimit');
    next.title = input.title;
  }
  if (input.logo != null) {
    if (input.logo !== 'custom' && !Object.hasOwn(builtinMarks, input.logo)) throw new InterfaceError('unknownEmblem');
    next.logo = input.logo;
  }
  for (const key of colorKeys) {
    if (input[key] == null) continue;
    if (!colorPattern.test(input[key])) throw new InterfaceError('invalidColor', key);
    next[key] = input[key].toLowerCase();
  }
  if (input.customSvg) next.customSvg = checkSvg(input.customSvg);
  if (next.logo === 'custom' && !next.customSvg) throw new InterfaceError('missingSvg');
  if (typeof input.sound === 'boolean') next.sound = input.sound;
  return next;
}

const textMeasure = document.createElement('canvas').getContext('2d');
function fitWordmark() {
  textMeasure.font = '700 29px Russia';
  textMeasure.letterSpacing = '.522px';
  const reference = textMeasure.measureText(defaults.title);
  const metrics = textMeasure.measureText(current.title);
  // Ink bounds of the stock vector in the 135 × 42 plate coordinates.
  const leftPadding = 12.675;
  const rightPadding = 12.674;
  const referenceInk = referencePlaqueWidth-leftPadding-rightPadding;
  const scaleX = referenceInk / Math.max(1,reference.actualBoundingBoxLeft+reference.actualBoundingBoxRight);
  const scaleY = 22.488 / Math.max(1,reference.actualBoundingBoxAscent+reference.actualBoundingBoxDescent);
  const inkWidth = Math.max(0,metrics.actualBoundingBoxLeft+metrics.actualBoundingBoxRight)*scaleX;
  const textBaseline = (29+reference.fontBoundingBoxAscent-reference.fontBoundingBoxDescent)/2;
  const stockInkCenter = textBaseline+(reference.actualBoundingBoxDescent-reference.actualBoundingBoxAscent)/2;
  const verticalOffset = scaleY*(14.5-stockInkCenter);
  plaqueWidth = current.title === defaults.title ? referencePlaqueWidth : leftPadding+inkWidth+rightPadding;
  stage.style.setProperty('--plaque-width', `${plaqueWidth}px`);
  wordmark.style.setProperty('--ink-left', `${leftPadding+metrics.actualBoundingBoxLeft*scaleX}px`);
  wordmark.style.transform = `translateY(calc(-50% + ${verticalOffset}px)) scale(${scaleX}, ${scaleY})`;
}

let preparedMark;
let outlineReady = Promise.resolve();
function updateAppearance() {
  const svg = current.logo === 'custom' ? current.customSvg : builtinMarks[current.logo];
  const uri = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  const image = `url("${uri}")`;
  if (preparedMark !== uri) {
    preparedMark = uri;
    outlineReady = prepareLetterOutline(uri).then(() => drawLetters(frame));
    outlineReady.catch(() => uiStatus('status', 'logoLoadFailed'));
  }
  stage.style.setProperty('--mark-image', image);
  stage.style.setProperty('--mark-color', current.markColor);
  stage.style.setProperty('--blue', current.blue);
  stage.style.setProperty('--red', current.red);
  const isDefaultRed = current.red === defaults.red;
  stage.style.setProperty('--cube-light', isDefaultRed ? '#ef080e' : `color-mix(in srgb,${current.red},#fff 13%)`);
  stage.style.setProperty('--cube-mid', isDefaultRed ? '#ce0714' : current.red);
  stage.style.setProperty('--cube-hot', isDefaultRed ? '#f01213' : `color-mix(in srgb,${current.red},#fff 21%)`);
  stage.style.setProperty('--cube-deep', isDefaultRed ? '#67060c' : `color-mix(in srgb,${current.red},#10040b 62%)`);
  stage.style.setProperty('--text', current.textColor);
  element('backgroundTint').style.background = current.backgroundColor;
  element('backgroundTint').style.opacity = current.backgroundColor === defaults.backgroundColor ? 0 : .82;
  wordmark.textContent = current.title;
  wordmark.parentElement.classList.toggle('has-standard-wordmark', current.title === defaults.title);
  wordmark.style.transform = 'none';
  fitWordmark();
  renderFrame(frame);
  audio.muted = !current.sound;
  element('logo').querySelector('[value=custom]').disabled = !current.customSvg;
  return outlineReady;
}

function setSettings(props) {
  current = validate(props);
  for (const key of ['title', 'logo', ...colorKeys]) element(key).value = current[key];
  element('sound').checked = current.sound;
  return updateAppearance();
}

function stop() {
  running = false;
  cancelAnimationFrame(activeAnimation);
  if (!audio.paused) audio.pause();
  element('play').setAttribute('aria-label', uiText('play'));
  element('play').setAttribute('aria-pressed', 'false');
}

function seek(value) {
  renderFrame(value);
  if (audio.readyState > 0) audio.currentTime = frame / fps;
}

function tick(now) {
  if (!running) return;
  const time = (now-start)/1000;
  if (time >= frameCount / fps) {
    renderFrame(frameCount - 1);
    stop();
    return;
  }
  const nextFrame = Math.floor(time * fps);
  if (nextFrame !== frame) renderFrame(nextFrame);
  activeAnimation = requestAnimationFrame(tick);
}

function play() {
  if (frame === frameCount - 1) seek(0);
  running = true;
  start = performance.now() - frame*1000/fps;
  element('play').setAttribute('aria-label', uiText('pause'));
  element('play').setAttribute('aria-pressed', 'true');
  audio.currentTime = frame/fps;
  audio.play().catch(() => {});
  activeAnimation = requestAnimationFrame(tick);
}

element('play').addEventListener('click', () => {
  if (running) stop();
  else play();
});
element('replay').addEventListener('click', () => {
  stop();
  seek(0);
  play();
});
element('position').addEventListener('input', (event) => {
  stop();
  seek(Number(event.currentTarget.value));
});
for (const key of ['title', 'logo', ...colorKeys]) {
  element(key).addEventListener('input', (event) => {
    current[key] = event.currentTarget.value;
    updateAppearance();
  });
}
element('sound').addEventListener('input', (event) => {
  current.sound = event.currentTarget.checked;
  audio.muted = !current.sound;
});
element('upload').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    if (file.size > 400000) throw new InterfaceError('uploadLimit');
    setSettings({...current, customSvg: await file.text(), logo:'custom'});
    uiStatus('status', 'uploaded', file.name);
  } catch (error) { uiErrorStatus('status', error, 'svgReadFailed'); }
  event.target.value = '';
});
element('save').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(current, null, 2)], {type: 'application/json'});
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'), {href:url, download:uiText('settingsFile')});
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  uiStatus('status', 'settingsSaved');
});
element('open').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  try { setSettings(JSON.parse(await file.text())); uiStatus('status', 'settingsLoaded'); }
  catch (error) { uiErrorStatus('status', error, 'invalidSettings'); }
  event.target.value = '';
});
element('reset').addEventListener('click', () => {
  setSettings(defaults);
  uiStatus('status', 'settingsReset');
});

const exportButton = element('exportVideo');
const exportFormat = element('exportFormat');
const download = element('downloadVideo');
let downloadedFormat;
exportFormat.addEventListener('change', () => {
  element('exportExtension').textContent = exportFormat.selectedOptions[0].textContent;
  download.hidden = downloadedFormat !== exportFormat.value;
});
document.addEventListener('interface-language', () => {
  element('play').setAttribute('aria-label', uiText(running ? 'pause' : 'play'));
  element('time').value = uiSeconds(frame / fps);
  if (downloadedFormat) download.download = `${uiText('exportFile')}.${downloadedFormat}`;
});
let activeExport;
let downloadUrl;
exportButton.addEventListener('click', async () => {
  if (activeExport) return;
  const settings = {...current};
  const format = exportFormat.value;
  const formatLabel = exportFormat.selectedOptions[0].textContent;
  const controller = new AbortController();
  const progress = element('progress');
  const progressRow = element('exportProgress');
  activeExport = controller;
  exportButton.disabled = exportFormat.disabled = true;
  progress.value = 0;
  progressRow.hidden = false;
  uiStatus('exportStatus', 'exportPreparing');

  try {
    if (location.protocol === 'file:') throw new InterfaceError('exportFileProtocol');
    const {exportVideo} = await import('./export-video.js' + editorBuildQuery);
    let software = false;
    const blob = await exportVideo(settings, {
      format,
      signal: controller.signal,
      onFallback: () => {
        software = true;
        progress.value = 0;
        uiStatus('exportStatus', 'exportSoftware');
      },
      onRetry: () => {
        progress.value = 0;
        uiStatus('exportStatus', 'exportRendering');
      },
      onProgress: value => {
        if (value === 1 && !software) uiStatus('exportStatus', 'exportRendering');
        if (value === frameCount) uiStatus('exportStatus', 'exportAssembly', formatLabel);
        progress.value = value;
      },
    });
    if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    downloadUrl = URL.createObjectURL(blob);
    download.href = downloadUrl;
    downloadedFormat = format;
    download.download = `${uiText('exportFile')}.${downloadedFormat}`;
    download.hidden = false;
    download.click();
    uiStatus('exportStatus', 'exportReady', formatLabel);
  } catch (error) {
    if (controller.signal.aborted) uiStatus('exportStatus', 'exportCanceled');
    else {
      console.error('Video export', error);
      uiErrorStatus('exportStatus', error, 'exportFailed');
    }
  } finally {
    activeExport = undefined;
    exportButton.disabled = exportFormat.disabled = false;
    progressRow.hidden = true;
  }
});
element('cancelExport').addEventListener('click', () => activeExport?.abort());
window.addEventListener('pagehide', () => activeExport?.abort());

window.rtrTemplate = {
  ready: fontLoading.then(() => {
    if (!document.fonts.check('700 29px Russia')) throw new InterfaceError('fontFailed');
    return updateAppearance();
  }),
  setSettings,
  renderFrame,
};
element('play').setAttribute('aria-label', uiText('play'));
setSettings(defaults);
renderFrame(exporting ? 0 : frameCount-1);
