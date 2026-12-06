// Мост между классическим скриптом editor.js и ES-модулем mediabunny.
// Экспортирует только то, что нужно экспорту видео (см. editor.js).
import {
  BufferSource, BufferTarget, CanvasSource, EncodedAudioPacketSource,
  EncodedPacketSink, EncodedVideoPacketSource, Input, MP4, Mp4OutputFormat,
  OGG, Output, WebMOutputFormat, canEncodeVideo,
} from './vendor/mediabunny.min.mjs';

window.Mediabunny = {
  BufferSource, BufferTarget, CanvasSource, EncodedAudioPacketSource,
  EncodedPacketSink, EncodedVideoPacketSource, Input, MP4, Mp4OutputFormat,
  OGG, Output, WebMOutputFormat, canEncodeVideo,
};
