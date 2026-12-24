import { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import {
  RotateCcw,
  Maximize2,
  Minimize2,
  AlertCircle,
  Download,
  Loader2,
  Camera,
  Move,
  Rotate3d,
  X,
  Video,
} from 'lucide-react';

const MODEL_VIEWER_CDN = 'https://ajax.googleapis.com/ajax/libs/model-viewer/4.4.0/model-viewer.min.js';
const MIN_SCALE = 0.2;
const MAX_SCALE = 3.5;
const DEFAULT_ORBIT = '12deg 84deg auto';

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function ModelViewer({
  modelUrl,
  productName = 'Product Model',
  onDownload,
  className = '',
  enableAR = true,
}) {
  const [viewerReady, setViewerReady] = useState(
    () => typeof customElements !== 'undefined' && Boolean(customElements.get('model-viewer'))
  );
  const [viewerScriptError, setViewerScriptError] = useState(null);
  const [loadProgress, setLoadProgress] = useState(0);
  const [modelLoaded, setModelLoaded] = useState(false);
  const [loadError, setLoadError] = useState(null);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [roomMode, setRoomMode] = useState(false); // false = 3D Live View, true = Live Room Camera
  const [roomGestureMode, setRoomGestureMode] = useState('move'); // 'move' (drag+pinch) | 'rotate' (3D orbit)

  // Live Room Camera state
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState(null);
  const [cameraStarting, setCameraStarting] = useState(false);

  // Desktop QR handoff modal
  const [showARModal, setShowARModal] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const containerRef = useRef(null);
  const viewerRef = useRef(null);
  const roomStageRef = useRef(null);
  const roomTransformElRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  // Direct mutable transform for 120fps hand-gesture dragging & pinching
  const transformRef = useRef({ x: 0, y: 0, scale: 1 });
  const gestureRef = useRef({
    pointers: new Map(),
    lastX: 0,
    lastY: 0,
    pinchDist: null,
  });

  const resolvedModelUrl = useMemo(() => {
    if (!modelUrl) return '';
    if (modelUrl.startsWith('http://') || modelUrl.startsWith('https://') || modelUrl.startsWith('blob:')) {
      return modelUrl;
    }
    if (typeof window !== 'undefined') {
      return new URL(modelUrl, window.location.origin).href;
    }
    return modelUrl;
  }, [modelUrl]);

  // Register Google <model-viewer>
  useEffect(() => {
    if (typeof customElements === 'undefined') return;
    if (customElements.get('model-viewer')) {
      setViewerReady(true);
      return;
    }

    let script = document.querySelector(`script[src*="model-viewer"]`);
    if (!script) {
      script = document.createElement('script');
      script.type = 'module';
      script.src = MODEL_VIEWER_CDN;
      document.head.appendChild(script);
    }

    const onError = () => {
      setViewerScriptError('Could not load the 3D viewer engine. Check your internet connection and retry.');
    };
    script.addEventListener('error', onError, { once: true });

    customElements
      .whenDefined('model-viewer')
      .then(() => setViewerReady(true))
      .catch(() => {});

    return () => {
      script?.removeEventListener('error', onError);
    };
  }, []);

  useEffect(() => {
    setModelLoaded(false);
    setLoadProgress(0);
    setLoadError(null);
  }, [resolvedModelUrl]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewerReady || !viewer) return;

    const onProgress = (event) => {
      const progress = event.detail?.totalProgress;
      if (Number.isFinite(progress)) {
        setLoadProgress(clamp(progress, 0, 1));
      }
    };

    const onLoad = () => {
      setModelLoaded(true);
      setLoadProgress(1);
      setLoadError(null);
    };

    const onError = () => {
      setLoadError('Unable to load or parse this 3D model file. Please verify the GLB asset.');
    };

    viewer.addEventListener('progress', onProgress);
    viewer.addEventListener('load', onLoad);
    viewer.addEventListener('error', onError);

    return () => {
      viewer.removeEventListener('progress', onProgress);
      viewer.removeEventListener('load', onLoad);
      viewer.removeEventListener('error', onError);
    };
  }, [viewerReady, resolvedModelUrl]);

  const applyRoomTransform = useCallback((next) => {
    transformRef.current = next;
    if (roomTransformElRef.current) {
      roomTransformElRef.current.style.transform = `translate3d(${next.x}px, ${next.y}px, 0) scale(${next.scale})`;
    }
  }, []);

  const resetAll = useCallback(() => {
    applyRoomTransform({ x: 0, y: 0, scale: 1 });
    const viewer = viewerRef.current;
    if (viewer) {
      viewer.cameraOrbit = DEFAULT_ORBIT;
      viewer.cameraTarget = 'auto auto auto';
      viewer.fieldOfView = 'auto';
    }
  }, [applyRoomTransform]);

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setCameraStarting(false);
  }, []);

  // Manage live room camera feed when roomMode is active
  useEffect(() => {
    if (!roomMode) {
      stopCameraStream();
      applyRoomTransform({ x: 0, y: 0, scale: 1 });
      return;
    }

    let cancelled = false;
    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Live camera is not supported in this browser. Open over HTTPS on mobile.');
        return;
      }

      setCameraStarting(true);
      setCameraError(null);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraActive(true);
      } catch (err) {
        if (!cancelled) {
          setCameraError(
            err?.name === 'NotAllowedError'
              ? 'Camera permission denied. Allow camera access to place the 3D model in your room.'
              : 'Could not access the camera on this device.'
          );
        }
      } finally {
        if (!cancelled) setCameraStarting(false);
      }
    };

    startCamera();
    return () => {
      cancelled = true;
      stopCameraStream();
    };
  }, [roomMode, stopCameraStream, applyRoomTransform]);

  // Direct hand gestures in Room Camera: 1-finger drag moves anywhere, 2-finger pinch expands/shrinks
  const handleRoomPointerDown = (e) => {
    if (!roomMode || roomGestureMode !== 'move') return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const g = gestureRef.current;
    g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    g.lastX = e.clientX;
    g.lastY = e.clientY;

    if (g.pointers.size === 2) {
      const pts = Array.from(g.pointers.values());
      g.pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    }
  };

  const handleRoomPointerMove = (e) => {
    if (!roomMode || roomGestureMode !== 'move') return;
    const g = gestureRef.current;
    if (!g.pointers.has(e.pointerId)) return;

    g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (g.pointers.size === 2) {
      const pts = Array.from(g.pointers.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (g.pinchDist && g.pinchDist > 0) {
        const curr = transformRef.current;
        applyRoomTransform({
          ...curr,
          scale: clamp(curr.scale * (dist / g.pinchDist), MIN_SCALE, MAX_SCALE),
        });
      }
      g.pinchDist = dist;
      return;
    }

    const dx = e.clientX - g.lastX;
    const dy = e.clientY - g.lastY;
    g.lastX = e.clientX;
    g.lastY = e.clientY;

    const curr = transformRef.current;
    const maxOffset = Math.max(window.innerWidth, window.innerHeight);
    applyRoomTransform({
      ...curr,
      x: clamp(curr.x + dx, -maxOffset, maxOffset),
      y: clamp(curr.y + dy, -maxOffset, maxOffset),
    });
  };

  const handleRoomPointerUp = (e) => {
    const g = gestureRef.current;
    if (!g.pointers.has(e.pointerId)) return;
    g.pointers.delete(e.pointerId);
    if (g.pointers.size < 2) g.pinchDist = null;
    if (g.pointers.size === 1) {
      const remaining = Array.from(g.pointers.values())[0];
      g.lastX = remaining.x;
      g.lastY = remaining.y;
    }
  };

  // Mouse wheel expands/shrinks in Room Camera Move mode
  useEffect(() => {
    const el = roomStageRef.current;
    if (!el || !roomMode || roomGestureMode !== 'move') return;

    const onWheel = (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.07 : 0.93;
      const curr = transformRef.current;
      applyRoomTransform({
        ...curr,
        scale: clamp(curr.scale * factor, MIN_SCALE, MAX_SCALE),
      });
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [roomMode, roomGestureMode, applyRoomTransform]);

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  const handleViewInRoom = useCallback(() => {
    const userAgent = (navigator.userAgent || '').toLowerCase();
    const isMobile = /android|iphone|ipad|ipod/.test(userAgent);

    if (isMobile) {
      setRoomMode(true);
      setRoomGestureMode('move');
    } else {
      setShowARModal(true);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !resolvedModelUrl) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('ar') === 'true') {
      const userAgent = (navigator.userAgent || '').toLowerCase();
      if (/android|iphone|ipad|ipod/.test(userAgent)) {
        setRoomMode(true);
        setRoomGestureMode('move');
      } else {
        setShowARModal(true);
      }
    }
  }, [resolvedModelUrl]);

  const copyPageLink = () => {
    navigator.clipboard?.writeText(window.location.href);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  if (loadError || viewerScriptError) {
    return (
      <div className={`relative flex flex-col items-center justify-center p-8 bg-forma-muted rounded-xl border border-forma-border min-h-[420px] ${className}`}>
        <div className="w-12 h-12 rounded-full bg-red-50 flex items-center justify-center text-forma-error mb-4">
          <AlertCircle className="w-6 h-6" />
        </div>
        <h3 className="text-base font-semibold text-forma-text mb-1">Failed to Render 3D Model</h3>
        <p className="text-xs text-forma-text-secondary text-center max-w-md mb-5">
          {loadError || viewerScriptError}
        </p>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setLoadError(null);
              setViewerScriptError(null);
            }}
            className="px-4 py-2 text-xs font-medium text-forma-accent bg-forma-accent/10 hover:bg-forma-accent/20 rounded-lg transition-colors"
          >
            Try Again
          </button>
          {onDownload && (
            <button
              type="button"
              onClick={onDownload}
              className="px-4 py-2 text-xs font-medium text-white bg-forma-accent hover:bg-forma-accent-hover rounded-lg transition-colors flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Download GLB File
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      aria-label={`3D viewer for ${productName}`}
      style={{
        background: roomMode
          ? '#0F172A'
          : 'linear-gradient(180deg, #F8FAFC 0%, #EEF2F7 100%)',
      }}
      className={`relative w-full min-h-[380px] sm:min-h-[460px] rounded-2xl overflow-hidden border border-forma-border card-shadow select-none ${className}`}
    >
      {/* Live Room Camera Feed */}
      {roomMode && (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="absolute inset-0 w-full h-full object-cover z-0"
        />
      )}

      {/* Movable & Resizable 3D Layer */}
      <div
        ref={roomTransformElRef}
        className={
          roomMode
            ? 'absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[72vmin] h-[72vmin] z-[2] origin-center will-change-transform'
            : 'relative w-full h-full min-h-[inherit] z-[1]'
        }
      >
        {viewerReady ? (
          <model-viewer
            ref={viewerRef}
            src={resolvedModelUrl}
            alt={productName}
            camera-controls={!roomMode || roomGestureMode === 'rotate' ? '' : undefined}
            enable-pan={!roomMode ? '' : undefined}
            interaction-prompt="none"
            camera-orbit={DEFAULT_ORBIT}
            interpolation-decay="40"
            environment-image="neutral"
            tone-mapping="commerce"
            exposure="1.05"
            shadow-intensity={roomMode ? '0' : '0.7'}
            shadow-softness="0.9"
            touch-action={!roomMode ? 'pan-y' : roomGestureMode === 'rotate' ? 'none' : 'auto'}
            loading="eager"
            reveal="auto"
            style={{
              width: '100%',
              height: '100%',
              minHeight: 'inherit',
              backgroundColor: 'transparent',
              pointerEvents: roomMode && roomGestureMode === 'move' ? 'none' : 'auto',
              '--poster-color': 'transparent',
            }}
          />
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <Loader2 className="w-8 h-8 text-forma-accent animate-spin mb-2" />
            <p className="text-xs font-medium text-forma-text-secondary">Loading 3D viewer...</p>
          </div>
        )}
      </div>

      {/* Full-stage Hand Gesture Layer in Room Camera Move Mode */}
      {roomMode && roomGestureMode === 'move' && (
        <div
          ref={roomStageRef}
          onPointerDown={handleRoomPointerDown}
          onPointerMove={handleRoomPointerMove}
          onPointerUp={handleRoomPointerUp}
          onPointerCancel={handleRoomPointerUp}
          className="absolute inset-0 z-[5] cursor-move touch-none"
          aria-label="Drag to place on wall, pinch or scroll to resize"
        />
      )}

      {/* Loading Progress Overlay */}
      {viewerReady && !modelLoaded && (
        <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none">
          <div className="flex flex-col items-center justify-center px-6 py-4 bg-white/92 backdrop-blur-md rounded-2xl border border-forma-border shadow-forma-md max-w-xs w-[85%]">
            <Loader2 className="w-7 h-7 text-forma-accent animate-spin mb-2" />
            <p className="text-xs font-semibold text-forma-text">
              Loading 3D model… {Math.round(loadProgress * 100)}%
            </p>
            <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden mt-2">
              <div
                className="h-full bg-forma-accent transition-all duration-150"
                style={{ width: `${Math.round(loadProgress * 100)}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Camera Starting / Error Banner */}
      {roomMode && (cameraStarting || cameraError) && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2 z-20 max-w-sm w-[calc(100%-2rem)]">
          <div className="rounded-xl bg-white/95 backdrop-blur-md border border-forma-border shadow-forma-md px-3.5 py-2.5 text-center space-y-1.5">
            {cameraStarting && (
              <p className="text-xs font-semibold text-forma-text flex items-center justify-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-forma-accent" />
                <span>Opening camera…</span>
              </p>
            )}
            {cameraError && (
              <>
                <p className="text-[11px] font-medium text-forma-error">{cameraError}</p>
                <button
                  type="button"
                  onClick={() => {
                    setCameraError(null);
                    setRoomMode(false);
                  }}
                  className="px-3 py-1 rounded-lg text-[11px] font-semibold bg-forma-muted hover:bg-slate-200 text-forma-text"
                >
                  Back to 3D View
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Top Hint / Room Camera Exit */}
      <div className="absolute top-3 left-3 right-3 z-20 flex items-center justify-between gap-2 pointer-events-none">
        {roomMode ? (
          <button
            type="button"
            onClick={() => setRoomMode(false)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white/95 backdrop-blur-md border border-forma-border shadow-forma-sm text-forma-text hover:bg-forma-muted pointer-events-auto"
          >
            <X className="w-3.5 h-3.5 text-forma-error" />
            <span>Exit Camera</span>
          </button>
        ) : (
          <span className="text-[10px] sm:text-[11px] font-medium tracking-wide uppercase px-2.5 py-1 rounded-lg bg-white/85 backdrop-blur-sm border border-forma-border text-forma-text-secondary truncate max-w-[85%]">
            3D Live View &bull; Drag to rotate &bull; Pinch / scroll to zoom
          </span>
        )}

        {roomMode && cameraActive && (
          <span className="text-[10px] font-semibold px-2.5 py-1 rounded-lg bg-black/60 text-white backdrop-blur-sm">
            {roomGestureMode === 'move'
              ? 'Drag to place • Pinch / scroll to resize'
              : 'Drag to rotate 3D angle'}
          </span>
        )}
      </div>

      {/* Minimal Hand-Gesture Toolbar */}
      <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-20 flex items-center pointer-events-none max-w-[calc(100%-1.5rem)]">
        <div className="flex items-center gap-1 sm:gap-1.5 p-1.5 bg-white/95 backdrop-blur-md rounded-2xl border border-forma-border shadow-forma-md pointer-events-auto">
          {roomMode ? (
            <>
              <button
                type="button"
                onClick={() => setRoomGestureMode('move')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                  roomGestureMode === 'move'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-forma-text hover:bg-forma-muted'
                }`}
              >
                <Move className="w-3.5 h-3.5" />
                <span>Move &amp; Resize</span>
              </button>
              <button
                type="button"
                onClick={() => setRoomGestureMode('rotate')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                  roomGestureMode === 'rotate'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-forma-text hover:bg-forma-muted'
                }`}
              >
                <Rotate3d className="w-3.5 h-3.5" />
                <span>Rotate 3D</span>
              </button>
              <div className="w-[1px] h-5 bg-forma-border mx-0.5" />
            </>
          ) : (
            enableAR && (
              <>
                <button
                  type="button"
                  onClick={handleViewInRoom}
                  title="View in Your Room (AR Camera)"
                  className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-blue-600 text-white hover:bg-blue-700 active:scale-95 transition-all flex items-center gap-1.5 shadow-md"
                >
                  <Camera className="w-3.5 h-3.5 text-white" />
                  <span>View in Room</span>
                </button>
                <div className="w-[1px] h-5 bg-forma-border mx-0.5" />
              </>
            )
          )}

          <button
            type="button"
            onClick={resetAll}
            title="Reset View"
            className="p-2 sm:p-1.5 text-forma-text hover:text-forma-accent hover:bg-forma-muted rounded-xl transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            title="Toggle Fullscreen"
            className="p-2 sm:p-1.5 text-forma-text hover:text-forma-accent hover:bg-forma-muted rounded-xl transition-colors"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          {onDownload && (
            <>
              <div className="w-[1px] h-5 bg-forma-border mx-0.5" />
              <button
                type="button"
                onClick={onDownload}
                title="Download 3D Model"
                className="px-2.5 py-1.5 text-xs font-semibold text-forma-text hover:text-forma-accent hover:bg-forma-muted rounded-xl transition-colors flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Download</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Desktop Room Camera & Mobile QR Modal */}
      {showARModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-forma-navy/50 backdrop-blur-sm select-auto">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-forma-lg border border-forma-border space-y-4 text-center">
            <div className="w-12 h-12 rounded-full bg-forma-accent/10 text-forma-accent mx-auto flex items-center justify-center">
              <Camera className="w-6 h-6" />
            </div>

            <div className="space-y-1">
              <h3 className="text-base font-bold text-forma-text">
                View in Your Room
              </h3>
              <p className="text-xs text-forma-text-secondary leading-relaxed">
                Point your camera at your wall and move, pinch to expand/shrink, and rotate <span className="font-semibold text-forma-text">{productName}</span> by hand.
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                setShowARModal(false);
                setRoomMode(true);
                setRoomGestureMode('move');
              }}
              className="w-full py-2.5 px-3 rounded-xl text-xs font-bold bg-blue-600 text-white hover:bg-blue-700 transition-colors shadow-forma flex items-center justify-center gap-2"
            >
              <Video className="w-4 h-4" />
              <span>Open Live Room Camera</span>
            </button>

            <div className="p-3 bg-forma-muted rounded-xl border border-forma-border inline-block mx-auto">
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(
                  (() => {
                    const u = new URL(window.location.href);
                    u.searchParams.set('ar', 'true');
                    return u.href;
                  })()
                )}`}
                alt="Scan QR code for mobile room camera"
                className="w-40 h-40 rounded-lg mx-auto"
                loading="lazy"
              />
            </div>

            <p className="text-[11px] text-forma-text-secondary">
              Or scan with your phone camera to adjust it on your wall in real time.
            </p>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={copyPageLink}
                className="flex-1 py-2 px-3 rounded-xl text-xs font-semibold border border-forma-border hover:bg-forma-muted text-forma-text transition-colors"
              >
                {copiedLink ? 'Copied Link!' : 'Copy Mobile Link'}
              </button>
              <button
                type="button"
                onClick={() => setShowARModal(false)}
                className="py-2 px-4 rounded-xl text-xs font-semibold bg-forma-accent text-white hover:bg-forma-accent-hover transition-colors shadow-forma"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
