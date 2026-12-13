import { ArrayBufferTarget, Muxer } from 'mp4-muxer';

export interface RecordedVideoResult {
  blob: Blob;
  ext: 'mp4' | 'webm';
}

export interface ActiveVideoSession {
  stop: () => Promise<RecordedVideoResult | null>;
}

const NATIVE_MP4_MIMES = [
  'video/mp4;codecs=avc1.640033',
  'video/mp4;codecs=avc1.64002a',
  'video/mp4;codecs=avc1.4d002a',
  'video/mp4;codecs=avc1.42E01E',
  'video/mp4;codecs=avc1',
  'video/mp4',
] as const;

const H264_WEBCODECS_PROFILES = [
  'avc1.640033',
  'avc1.64002a',
  'avc1.4d002a',
  'avc1.420028',
  'avc1.42001f',
  'avc1.42E01E',
] as const;

const RECORD_BITRATE = 12_000_000;

function pickNativeMp4Mime(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  for (const mime of NATIVE_MP4_MIMES) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return null;
}

function pickFallbackWebmMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

async function resolveWebCodecsConfig(
  width: number,
  height: number
): Promise<{
  codecString: string;
  muxerCodec: 'avc' | 'vp9';
} | null> {
  if (
    typeof VideoEncoder === 'undefined' ||
    typeof VideoFrame === 'undefined'
  ) {
    return null;
  }

  for (const codecString of H264_WEBCODECS_PROFILES) {
    try {
      const support = await VideoEncoder.isConfigSupported({
        codec: codecString,
        width,
        height,
        bitrate: RECORD_BITRATE,
        framerate: 30,
      });
      if (support.supported) {
        return { codecString, muxerCodec: 'avc' };
      }
    } catch {
      // Try next profile
    }
  }

  try {
    const vp9Support = await VideoEncoder.isConfigSupported({
      codec: 'vp09.00.10.08',
      width,
      height,
      bitrate: RECORD_BITRATE,
      framerate: 30,
    });
    if (vp9Support.supported) {
      return { codecString: 'vp09.00.10.08', muxerCodec: 'vp9' };
    }
  } catch {
    // WebCodecs unavailable
  }

  return null;
}

function startMediaRecorderSession(
  canvas: HTMLCanvasElement,
  mimeType: string,
  ext: 'mp4' | 'webm'
): ActiveVideoSession {
  const stream = canvas.captureStream(30);
  const chunks: Blob[] = [];

  const recorder = mimeType
    ? new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: RECORD_BITRATE,
      })
    : new MediaRecorder(stream, {
        videoBitsPerSecond: RECORD_BITRATE,
      });

  recorder.ondataavailable = (event: BlobEvent) => {
    if (event.data && event.data.size > 0) {
      chunks.push(event.data);
    }
  };

  const stoppedPromise = new Promise<RecordedVideoResult | null>((resolve) => {
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      const type = mimeType || (ext === 'mp4' ? 'video/mp4' : 'video/webm');
      const blob = new Blob(chunks, { type });
      if (blob.size === 0) {
        resolve(null);
        return;
      }
      resolve({ blob, ext });
    };
    recorder.onerror = () => {
      stream.getTracks().forEach((t) => t.stop());
      resolve(null);
    };
  });

  recorder.start(250);

  return {
    stop: async () => {
      if (recorder.state !== 'inactive') {
        recorder.stop();
      }
      return stoppedPromise;
    },
  };
}

/**
 * Starts recording the composited canvas, prioritizing:
 * 1. Native MediaRecorder MP4 (Safari/iOS & supported Chromium)
 * 2. Client-side WebCodecs VideoEncoder + mp4-muxer (H.264/VP9 inside MP4 container)
 * 3. MediaRecorder WebM fallback if neither MP4 path is supported
 */
export async function startMp4CanvasRecording(
  canvas: HTMLCanvasElement
): Promise<ActiveVideoSession> {
  // 1. Native MediaRecorder MP4
  const nativeMp4 = pickNativeMp4Mime();
  if (nativeMp4) {
    return startMediaRecorderSession(canvas, nativeMp4, 'mp4');
  }

  // 2. WebCodecs VideoEncoder + mp4-muxer (even dimensions required for H.264)
  const encW = Math.max(2, canvas.width & ~1);
  const encH = Math.max(2, canvas.height & ~1);
  const codecCfg = await resolveWebCodecsConfig(encW, encH);

  if (codecCfg) {
    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      video: {
        codec: codecCfg.muxerCodec,
        width: encW,
        height: encH,
        frameRate: 30,
      },
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset',
    });

    const encoder = new VideoEncoder({
      output: (chunk, meta) => {
        muxer.addVideoChunk(chunk, meta);
      },
      error: (err) => {
        console.error('WebCodecs VideoEncoder error:', err);
      },
    });

    encoder.configure({
      codec: codecCfg.codecString,
      width: encW,
      height: encH,
      bitrate: RECORD_BITRATE,
      framerate: 30,
    });

    // Optional even-sized scratch canvas if WebGL canvas has odd width/height
    let scratchCanvas: HTMLCanvasElement | null = null;
    let scratchCtx: CanvasRenderingContext2D | null = null;
    if (canvas.width !== encW || canvas.height !== encH) {
      scratchCanvas = document.createElement('canvas');
      scratchCanvas.width = encW;
      scratchCanvas.height = encH;
      scratchCtx = scratchCanvas.getContext('2d');
      if (scratchCtx) {
        scratchCtx.imageSmoothingEnabled = true;
        scratchCtx.imageSmoothingQuality = 'high';
      }
    }

    let running = true;
    let rafId: number | null = null;
    let frameIndex = 0;
    let lastEncodeMs = 0;
    const startPerfMs = performance.now();

    const pump = (nowMs: number) => {
      if (!running) return;
      rafId = requestAnimationFrame(pump);

      if (nowMs - lastEncodeMs < 31) return; // ~30 FPS cap
      if (encoder.encodeQueueSize > 3 || encoder.state !== 'configured') return;

      lastEncodeMs = nowMs;
      const timestampUs = Math.round((nowMs - startPerfMs) * 1000);

      let source: HTMLCanvasElement = canvas;
      if (scratchCanvas && scratchCtx) {
        scratchCtx.drawImage(canvas, 0, 0, encW, encH);
        source = scratchCanvas;
      }

      const frame = new VideoFrame(source, { timestamp: timestampUs });
      try {
        encoder.encode(frame, { keyFrame: frameIndex % 60 === 0 });
        frameIndex++;
      } finally {
        frame.close();
      }
    };

    rafId = requestAnimationFrame(pump);

    return {
      stop: async () => {
        running = false;
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        try {
          if (encoder.state === 'configured') {
            await encoder.flush();
          }
          if (encoder.state !== 'closed') {
            encoder.close();
          }
          muxer.finalize();
          const blob = new Blob([target.buffer], { type: 'video/mp4' });
          if (blob.size === 0) return null;
          return { blob, ext: 'mp4' };
        } catch (err) {
          console.error('Failed to finalize MP4 recording:', err);
          return null;
        }
      },
    };
  }

  // 3. Ultimate fallback if WebCodecs & native MP4 are unavailable
  return startMediaRecorderSession(canvas, pickFallbackWebmMime(), 'webm');
}
