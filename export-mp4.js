import {
  BufferSource, BufferTarget, CanvasSource, EncodedAudioPacketSource,
  EncodedPacketSink, EncodedVideoPacketSource, Input, MP4, Mp4OutputFormat, Output, canEncodeVideo,
} from './vendor/mediabunny.min.mjs';

const width = 1920;
const height = 1080;
const fps = 25;
const frameCount = 125;
const duration = frameCount / fps;
const bitrate = 16_000_000;

async function fetchAsset(path, signal) {
  const response = await fetch(new URL(path, import.meta.url), {signal});
  if (!response.ok) throw new InterfaceError('exportAssets');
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
  if (!renderer) throw new InterfaceError('exportSceneFailed');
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

async function copyPackets(track, source, signal) {
  const decoderConfig = await track.getDecoderConfig();
  for await (const packet of new EncodedPacketSink(track).packets()) {
    signal.throwIfAborted();
    if (packet.timestamp >= duration) break;
    await source.add(packet, {decoderConfig});
  }
  source.close();
}

async function writeMp4(video, soundtrack, writeVideo, signal) {
  const target = new BufferTarget();
  const output = new Output({format: new Mp4OutputFormat({fastStart: 'in-memory'}), target});
  const sound = new EncodedAudioPacketSource('aac');
  output.addVideoTrack(video, {frameRate: fps});
  output.addAudioTrack(sound);

  try {
    await output.start();
    await copyPackets(soundtrack, sound, signal);
    await writeVideo();
    signal.throwIfAborted();
    video.close();
    await output.finalize();
    signal.throwIfAborted();
    return new Blob([target.buffer], {type: 'video/mp4'});
  } catch (error) {
    if (output.state === 'started' || output.state === 'pending') {
      await output.cancel().catch(cleanupError => console.warn('MP4 cleanup', cleanupError));
    }
    throw error;
  }
}

async function loadSoftwareEncoder(signal) {
  if (!globalThis.HME) {
    const script = document.createElement('script');
    script.src = new URL('vendor/h264-mp4-encoder.web.js', import.meta.url);
    try {
      await new Promise((resolve, reject) => {
        script.addEventListener('load', resolve, {once: true, signal});
        script.addEventListener('error', () => reject(new InterfaceError('exportAssets')), {once: true, signal});
        signal.addEventListener('abort', () => reject(signal.reason), {once: true});
        document.head.append(script);
      });
    } finally {
      script.remove();
    }
  }
  signal.throwIfAborted();
  return globalThis.HME.createH264MP4Encoder();
}

async function encodeInSoftware(canvas, renderFrames, soundtrack, signal) {
  const encoder = await loadSoftwareEncoder(signal);
  let encodedVideo;
  try {
    signal.throwIfAborted();
    Object.assign(encoder, {width, height, frameRate: fps, kbps: bitrate / 1000, speed: 5, groupOfPictures: fps});
    encoder.initialize();
    const drawing = canvas.getContext('2d');
    await renderFrames(() => encoder.addFrameRgba(drawing.getImageData(0, 0, width, height).data));
    encoder.finalize();
    encodedVideo = encoder.FS.readFile(encoder.outputFilename);
  } finally {
    encoder.delete();
  }

  const input = new Input({formats: [MP4], source: new BufferSource(encodedVideo)});
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || await track.getCodec() !== 'avc') throw new InterfaceError('exportCodec');
    const video = new EncodedVideoPacketSource('avc');
    return await writeMp4(video, soundtrack, () => copyPackets(track, video, signal), signal);
  } finally {
    input.dispose();
  }
}

export async function exportMp4(settings, {signal, onProgress, onFallback}) {
  signal.throwIfAborted();

  const iframe = document.createElement('iframe');
  iframe.src = new URL('index.html?export', import.meta.url);
  iframe.className = 'export-frame';
  iframe.title = uiText('exportScene');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.tabIndex = -1;
  let audioInput;

  try {
    const [renderer, stylesheet, audio] = await Promise.all([
      prepareRenderer(iframe, settings, signal),
      captureStyle(signal),
      fetchAsset('assets/soundtrack.m4a', signal).then(response => response.arrayBuffer()),
    ]);
    signal.throwIfAborted();
    audioInput = new Input({formats: [MP4], source: new BufferSource(audio)});
    const soundtrack = await audioInput.getPrimaryAudioTrack();
    if (!soundtrack || await soundtrack.getCodec() !== 'aac') throw new InterfaceError('exportAudio');

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const captureFrame = createFrameCapture(iframe.contentDocument.getElementById('stage'), stylesheet, canvas);
    const renderFrames = async (writeFrame) => {
      for (let frame = 0; frame < frameCount; frame++) {
        signal.throwIfAborted();
        try {
          renderer.renderFrame(frame);
          await captureFrame();
        } catch (cause) {
          console.error('MP4 frame capture', frame + 1, cause);
          throw new InterfaceError('exportFrameFailed', frame + 1);
        }
        await writeFrame(frame);
        onProgress(frame + 1);
        if (frame % 4 === 0) await new Promise(resolve => setTimeout(resolve, 0));
      }
    };

    try {
      if (globalThis.VideoEncoder && await canEncodeVideo('avc', {width, height, frameRate: fps, bitrate})) {
        const video = new CanvasSource(canvas, {codec: 'avc', bitrate, keyFrameInterval: 1});
        return await writeMp4(video, soundtrack, () => renderFrames(
          frame => video.add(frame / fps, 1 / fps, {keyFrame: frame % fps === 0}),
        ), signal);
      }
    } catch (error) {
      signal.throwIfAborted();
      if (error.interfaceMessage) throw error;
      console.warn('Browser H.264 encoder failed; switching to software encoding', error);
    }
    signal.throwIfAborted();
    onFallback?.();
    try {
      return await encodeInSoftware(canvas, renderFrames, soundtrack, signal);
    } catch (error) {
      signal.throwIfAborted();
      if (error.interfaceMessage) throw error;
      console.error('Software H.264 export', error);
      throw new InterfaceError('exportCodec');
    }
  } finally {
    audioInput?.dispose();
    iframe.remove();
  }
}
