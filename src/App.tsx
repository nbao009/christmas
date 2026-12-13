import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type ActiveVideoSession,
  startMp4CanvasRecording,
} from './ar/mp4Recorder';
import { ParticleAREngine } from './ar/ParticleAREngine';
import { FestiveAudio } from './ar/sound';
import {
  SessionGalleryDrawer,
  type SessionMediaItem,
} from './components/SessionGalleryDrawer';
import './App.css';

type CameraState = 'initializing' | 'active' | 'off' | 'denied';

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function revokeItemUrls(item: SessionMediaItem): void {
  URL.revokeObjectURL(item.url);
  if (item.thumbnailUrl !== item.url) {
    URL.revokeObjectURL(item.thumbnailUrl);
  }
}

export function App() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<ParticleAREngine | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioRef = useRef<FestiveAudio | null>(null);
  const videoSessionRef = useRef<ActiveVideoSession | null>(null);
  const videoThumbUrlRef = useRef<string | null>(null);
  const sessionItemsRef = useRef<SessionMediaItem[]>([]);

  const [cameraState, setCameraState] = useState<CameraState>('initializing');
  const [muted, setMuted] = useState(false);
  const [recording, setRecording] = useState(false);
  const [finalizingVideo, setFinalizingVideo] = useState(false);
  const [flashId, setFlashId] = useState(0);
  const [savePulseId, setSavePulseId] = useState(0);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [sessionItems, setSessionItems] = useState<SessionMediaItem[]>([]);

  useEffect(() => {
    sessionItemsRef.current = sessionItems;
  }, [sessionItems]);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    engineRef.current?.resetTracking();
  }, []);

  const startCamera = useCallback(
    async (isAborted?: () => boolean) => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraState('denied');
        return;
      }

      try {
        setCameraState('initializing');
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: 'user',
              width: { ideal: 1280 },
              height: { ideal: 720 },
              frameRate: { ideal: 30, max: 60 },
            },
            audio: false,
          });
        } catch {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: { facingMode: 'user' },
              audio: false,
            });
          } catch {
            stream = await navigator.mediaDevices.getUserMedia({
              video: true,
              audio: false,
            });
          }
        }

        if (isAborted?.()) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        stopStream();
        streamRef.current = stream;

        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => {});
        }

        if (!isAborted?.()) {
          engineRef.current?.setCameraActive(true);
          setCameraState('active');
        }
      } catch {
        if (!isAborted?.()) {
          engineRef.current?.setCameraActive(false);
          setCameraState('denied');
        }
      }
    },
    [stopStream]
  );

  useEffect(() => {
    let aborted = false;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;

    video.setAttribute('playsinline', 'true');
    video.setAttribute('webkit-playsinline', 'true');

    const audio = new FestiveAudio();
    audioRef.current = audio;

    let engine: ParticleAREngine | null = null;
    try {
      engine = new ParticleAREngine(video, canvas, audio);
      engineRef.current = engine;
      engine.start();

      engine.initModels().catch((err) => {
        console.error('Model loading error:', err);
      });
    } catch (err) {
      console.error('Engine initialization error:', err);
    }

    void startCamera(() => aborted);

    return () => {
      aborted = true;
      void videoSessionRef.current?.stop();
      videoSessionRef.current = null;
      if (videoThumbUrlRef.current) {
        URL.revokeObjectURL(videoThumbUrlRef.current);
        videoThumbUrlRef.current = null;
      }
      sessionItemsRef.current.forEach(revokeItemUrls);
      stopStream();
      engine?.dispose();
      engineRef.current = null;
      audio.dispose();
      audioRef.current = null;
    };
  }, [startCamera, stopStream]);

  const handleToggleCamera = () => {
    audioRef.current?.unlock();
    if (cameraState === 'active' || cameraState === 'initializing') {
      stopStream();
      engineRef.current?.setCameraActive(false);
      setCameraState('off');
    } else {
      void startCamera();
    }
  };

  const handleToggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    audioRef.current?.setMuted(nextMuted);
    if (!nextMuted) {
      audioRef.current?.unlock();
    }
  };

  const handleTakePhoto = async () => {
    audioRef.current?.unlock();
    const engine = engineRef.current;
    if (!engine) return;

    setFlashId((n) => n + 1);
    const blob = await engine.capturePhotoBlob();
    if (!blob) return;

    const now = Date.now();
    const url = URL.createObjectURL(blob);
    const item: SessionMediaItem = {
      id: `photo-${now}-${Math.random().toString(36).slice(2, 7)}`,
      kind: 'photo',
      url,
      thumbnailUrl: url,
      blob,
      filename: `webar-photo-${now}.png`,
      createdAt: now,
    };

    setSessionItems((prev) => [item, ...prev]);
    setSavePulseId((n) => n + 1);
  };

  const handleToggleRecording = async () => {
    audioRef.current?.unlock();
    if (finalizingVideo) return;

    if (recording && videoSessionRef.current) {
      setRecording(false);
      setFinalizingVideo(true);
      const session = videoSessionRef.current;
      videoSessionRef.current = null;

      const result = await session.stop();
      setFinalizingVideo(false);

      if (result) {
        const now = Date.now();
        const url = URL.createObjectURL(result.blob);
        const thumbUrl = videoThumbUrlRef.current ?? url;
        videoThumbUrlRef.current = null;

        const item: SessionMediaItem = {
          id: `video-${now}-${Math.random().toString(36).slice(2, 7)}`,
          kind: 'video',
          url,
          thumbnailUrl: thumbUrl,
          blob: result.blob,
          filename: `webar-video-${now}.${result.ext}`,
          createdAt: now,
        };
        setSessionItems((prev) => [item, ...prev]);
        setSavePulseId((n) => n + 1);
      } else if (videoThumbUrlRef.current) {
        URL.revokeObjectURL(videoThumbUrlRef.current);
        videoThumbUrlRef.current = null;
      }
      return;
    }

    const engine = engineRef.current;
    const canvas = engine?.getCanvas() ?? canvasRef.current;
    if (!canvas) return;

    // Capture a clean poster thumbnail for the gallery card
    const thumbBlob = await engine?.capturePhotoBlob();
    videoThumbUrlRef.current = thumbBlob ? URL.createObjectURL(thumbBlob) : null;

    try {
      const session = await startMp4CanvasRecording(canvas);
      videoSessionRef.current = session;
      setRecording(true);
    } catch (err) {
      console.error('Failed to start recording:', err);
      if (videoThumbUrlRef.current) {
        URL.revokeObjectURL(videoThumbUrlRef.current);
        videoThumbUrlRef.current = null;
      }
    }
  };

  const handleDownloadItem = (item: SessionMediaItem) => {
    triggerDownload(item.blob, item.filename);
  };

  const handleDownloadMany = (itemsToSave: SessionMediaItem[]) => {
    itemsToSave.forEach((item, index) => {
      setTimeout(() => {
        triggerDownload(item.blob, item.filename);
      }, index * 180);
    });
  };

  const handleDeleteItem = (id: string) => {
    setSessionItems((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target) revokeItemUrls(target);
      return prev.filter((i) => i.id !== id);
    });
  };

  const latestItem = sessionItems[0] ?? null;

  return (
    <main className="ar-stage" onPointerDown={() => audioRef.current?.unlock()}>
      <video
        ref={videoRef}
        className="ar-video"
        autoPlay
        playsInline
        muted
      />
      <canvas ref={canvasRef} className="ar-canvas" />

      {flashId > 0 && <div key={flashId} className="ar-flash" />}

      <div className="ar-controls">
        <button
          type="button"
          className={`ar-icon-btn ${muted ? 'is-off' : ''}`}
          onClick={handleToggleMute}
          aria-label={muted ? 'Unmute sound' : 'Mute sound'}
        >
          {muted ? (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M11 5L6 9H2v6h4l5 4V5z" />
              <line x1="23" y1="9" x2="17" y2="15" />
              <line x1="17" y1="9" x2="23" y2="15" />
            </svg>
          ) : (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M11 5L6 9H2v6h4l5 4V5z" />
              <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
              <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
            </svg>
          )}
        </button>

        <button
          type="button"
          className={`ar-icon-btn ${cameraState === 'off' ? 'is-off' : ''} ${cameraState === 'denied' ? 'is-error' : ''}`}
          onClick={handleToggleCamera}
          aria-label={cameraState === 'active' ? 'Turn camera off' : 'Turn camera on'}
        >
          {cameraState === 'active' ? (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M23 7l-7 5 7 5V7z" />
              <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
            </svg>
          ) : (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M16 16v1a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2m5.66 0H14a2 2 0 0 1 2 2v3.34l1 1L23 7v10" />
              <line x1="1" y1="1" x2="23" y2="23" />
            </svg>
          )}
        </button>
      </div>

      <div className="ar-capture-bar">
        <button
          type="button"
          className="ar-capture-btn"
          onClick={() => void handleTakePhoto()}
          aria-label="Capture photo"
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
            <circle cx="12" cy="13" r="4" />
          </svg>
        </button>

        <button
          type="button"
          className={`ar-capture-btn ${recording ? 'is-recording' : ''}`}
          onClick={() => void handleToggleRecording()}
          disabled={finalizingVideo}
          aria-label={recording ? 'Stop video recording' : 'Start video recording'}
        >
          {recording && <span className="ar-rec-dot" aria-hidden="true" />}
          {recording ? (
            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
              <rect x="6" y="6" width="12" height="12" rx="2.5" />
            </svg>
          ) : (
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
              <circle cx="12" cy="12" r="9" />
              <circle cx="12" cy="12" r="4.5" fill="#ff4757" stroke="none" />
            </svg>
          )}
        </button>

        <button
          type="button"
          className="ar-capture-btn ar-folder-btn"
          onClick={() => setGalleryOpen(true)}
          aria-label="Open temporary session gallery"
        >
          {savePulseId > 0 && (
            <span key={savePulseId} className="ar-folder-pulse" aria-hidden="true" />
          )}
          {latestItem ? (
            <img
              src={latestItem.thumbnailUrl}
              alt=""
              className="ar-folder-thumb"
            />
          ) : (
            <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
            </svg>
          )}
          {sessionItems.length > 0 && (
            <span className="ar-folder-badge">{sessionItems.length}</span>
          )}
        </button>
      </div>

      <SessionGalleryDrawer
        open={galleryOpen}
        items={sessionItems}
        onClose={() => setGalleryOpen(false)}
        onDownloadItem={handleDownloadItem}
        onDownloadMany={handleDownloadMany}
        onDeleteItem={handleDeleteItem}
      />
    </main>
  );
}

export default App;
