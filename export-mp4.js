import {
  BufferSource, BufferTarget, CanvasSource, EncodedAudioPacketSource,
  EncodedPacketSink, Input, MP4, Mp4OutputFormat, Output, canEncodeVideo,
} from './vendor/mediabunny.min.mjs';

const width = 1920;
const height = 1080;
const fps = 25;
const frameCount = 125;
const duration = frameCount / fps;
const bitrate = 16_000_000;

async function fetchAsset(path, signal) {
  const response = await fetch(new URL(path, import.meta.url), {signal});
  if (!response.ok) throw new Error('Не удалось загрузить ресурсы для MP4.');
  return response;
}

async function captureStyle(signal) {
  const [stylesheet, font] = await Promise.all([
    fetchAsset('style.css', signal).then(response => response.text()),
    fetchAsset('assets/Russia-Bold.ttf', signal).then(response => response.blob()),
  ]);
  const fontUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(font);
  });
  return stylesheet.replace('assets/Russia-Bold.ttf', fontUrl);
}

async function prepareRenderer(iframe, settings, signal) {
  const loaded = new Promise((resolve, reject) => {
    iframe.addEventListener('load', resolve, {once: true, signal});
    signal.addEventListener('abort', () => reject(signal.reason), {once: true});
  });
  document.body.append(iframe);
  await loaded;
  signal.throwIfAborted();
  const renderer = iframe.contentWindow.rtrTemplate;
  if (!renderer) throw new Error('Сцена для экспорта не загрузилась.');
  await renderer.ready;
  await renderer.setSettings(settings);
  return renderer;
}

function createFrameCapture(stage, stylesheet, canvas) {
  const drawing = canvas.getContext('2d', {alpha: false});
  const surfaces = [...stage.querySelectorAll('canvas')];
  const serializer = new XMLSerializer();
  const viewWidth = width / 2;
  const viewHeight = height / 2;

  return async () => {
    // Snapshot the same DOM/SVG layers as the preview, including its canvases.
    const snapshot = stage.cloneNode(true);
    snapshot.style.transform = 'none';
    snapshot.querySelectorAll('canvas').forEach((element, index) => {
      const bitmap = document.createElement('img');
      for (const {name, value} of element.attributes) bitmap.setAttribute(name, value);
      bitmap.src = surfaces[index].toDataURL();
      element.replaceWith(bitmap);
    });
    const style = document.createElement('style');
    style.textContent = stylesheet;
    snapshot.prepend(style);
    const drawingMarkup = serializer.serializeToString(snapshot);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${viewWidth} ${viewHeight}"><foreignObject width="${viewWidth}" height="${viewHeight}">${drawingMarkup}</foreignObject></svg>`;
    const image = new Image();
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    await image.decode();
    drawing.drawImage(image, 0, 0);
  };
}

async function addSoundtrack(track, source, signal) {
  const decoderConfig = await track.getDecoderConfig();
  for await (const packet of new EncodedPacketSink(track).packets()) {
    signal.throwIfAborted();
    if (packet.timestamp >= duration) break;
    await source.add(packet, {decoderConfig});
  }
  source.close();
}

export async function exportMp4(settings, {signal, onProgress}) {
  if (!globalThis.VideoEncoder || !(await canEncodeVideo('avc', {width, height, frameRate: fps, bitrate}))) {
    throw new Error('Для экспорта MP4 откройте конструктор в Chrome с поддержкой H.264.');
  }
  signal.throwIfAborted();

  const iframe = document.createElement('iframe');
  iframe.src = new URL('index.html?export', import.meta.url);
  iframe.className = 'export-frame';
  iframe.title = 'Сцена для экспорта';
  iframe.setAttribute('aria-hidden', 'true');
  iframe.tabIndex = -1;
  const target = new BufferTarget();
  const output = new Output({format: new Mp4OutputFormat({fastStart: 'in-memory'}), target});
  let soundtrack;

  try {
    const assets = await Promise.all([
      prepareRenderer(iframe, settings, signal),
      captureStyle(signal),
      fetchAsset('assets/soundtrack.m4a', signal).then(response => response.arrayBuffer()),
    ]);
    const [renderer, stylesheet, audio] = assets;
    signal.throwIfAborted();

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const captureFrame = createFrameCapture(iframe.contentDocument.getElementById('stage'), stylesheet, canvas);
    const video = new CanvasSource(canvas, {codec: 'avc', bitrate, keyFrameInterval: 1});
    output.addVideoTrack(video, {frameRate: fps});
    soundtrack = new Input({formats: [MP4], source: new BufferSource(audio)});
    const track = await soundtrack.getPrimaryAudioTrack();
    if (!track || await track.getCodec() !== 'aac') throw new Error('Звуковая дорожка для MP4 недоступна.');
    const sound = new EncodedAudioPacketSource('aac');
    output.addAudioTrack(sound);
    await output.start();
    await addSoundtrack(track, sound, signal);

    for (let frame = 0; frame < frameCount; frame++) {
      signal.throwIfAborted();
      renderer.renderFrame(frame);
      await captureFrame();
      await video.add(frame / fps, 1 / fps, {keyFrame: frame % fps === 0});
      onProgress(frame + 1);
      if (frame % 4 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    }
    signal.throwIfAborted();
    video.close();
    await output.finalize();
    signal.throwIfAborted();
    return new Blob([target.buffer], {type: 'video/mp4'});
  } catch (error) {
    if (output.state === 'started' || output.state === 'pending') await output.cancel();
    throw error;
  } finally {
    soundtrack?.dispose();
    iframe.remove();
  }
}
