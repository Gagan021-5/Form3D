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
    scaleRef.current = scaleMultiplier;
  }, [scaleMultiplier]);

  // Ensure Google <model-viewer> web component is registered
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
      .catch(() => { });

    return () => {
      script?.removeEventListener('error', onError);
    };
  }, []);

  // Reset state cleanly when modelUrl changes
  useEffect(() => {
    setModelLoaded(false);
    setLoadProgress(0);
    setLoadError(null);
    setScaleMultiplier(1);
    scaleRef.current = 1;
  }, [resolvedModelUrl]);

  // Attach <model-viewer> lifecycle events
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

      try {
        const target = viewer.getCameraTarget();
        if (target && Number.isFinite(target.x)) {
          baseTargetRef.current = { x: target.x, y: target.y, z: target.z };
        }
        const fov = viewer.getFieldOfView();
        if (Number.isFinite(fov) && fov > 0) {
          baseFovRef.current = fov;
        }
        setCanActivateAR(Boolean(viewer.canActivateAR));
      } catch {
        // Ignore non-fatal inspection errors
      }
    };

    const onError = () => {
      setLoadError('Unable to load or parse this 3D model file. Please verify the GLB asset.');
    };

    const onARStatus = (event) => {
      const status = event.detail?.status;
      if (status === 'failed') {
        setArStatusMessage('Native AR could not start on this device. Switched to Live Wall Camera.');
        setViewMode('camera');
      } else if (status === 'session-started') {
        setArStatusMessage(null);
      }
    };

    viewer.addEventListener('progress', onProgress);
    viewer.addEventListener('load', onLoad);
    viewer.addEventListener('error', onError);
    viewer.addEventListener('ar-status', onARStatus);

    return () => {
      viewer.removeEventListener('progress', onProgress);
      viewer.removeEventListener('load', onLoad);
      viewer.removeEventListener('error', onError);
      viewer.removeEventListener('ar-status', onARStatus);
    };
  }, [viewerReady, resolvedModelUrl]);

  // Stop live camera stream helper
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

  // Manage live wall camera stream when viewMode === 'camera'
  // Manage live room camera feed when roomMode is active
  useEffect(() => {
    if (viewMode !== 'camera') {
      if (!roomMode) {
        stopCameraStream();
        applyRoomTransform({ x: 0, y: 0, scale: 1 });
        return;
      }

      let cancelled = false;
      const startCamera = async () => {
        if (!navigator.mediaDevices?.getUserMedia) {
          setCameraError('Live camera preview is not supported in this browser. Use HTTPS on mobile or desktop.');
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
            await videoRef.current.play().catch(() => { });
          }
          setCameraActive(true);
        } catch (err) {
          if (!cancelled) {
            setCameraError(
              err?.name === 'NotAllowedError'
                ? 'Camera permission was denied. Allow camera access in your browser to preview on your wall.'
                : 'Could not access the camera on this device. Try On Wall preview or scan the QR code on your phone.'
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
    }, [viewMode, stopCameraStream]);
}, [roomMode, stopCameraStream, applyRoomTransform]);

// Apply crisp WebGL scaling via field-of-view
const applyScale = useCallback((nextScale) => {
  const clamped = clamp(Math.round(nextScale * 100) / 100, MIN_SCALE, MAX_SCALE);
  scaleRef.current = clamped;
  setScaleMultiplier(clamped);

  const viewer = viewerRef.current;
  if (viewer) {
    const targetFov = clamp(baseFovRef.current / clamped, 8, 85);
    viewer.fieldOfView = `${targetFov.toFixed(2)}deg`;
  }
}, []);

// Shift artwork left/right/up/down in screen space via cameraTarget
const shiftModelByPixels = useCallback((dx, dy) => {
  const viewer = viewerRef.current;
  if (!viewer) return;

  try {
    const orbit = viewer.getCameraOrbit();
    const target = viewer.getCameraTarget();
    const fovDeg = viewer.getFieldOfView() || baseFovRef.current;
    const height = Math.max(1, viewer.clientHeight);
    const worldHeight = 2 * orbit.radius * Math.tan((fovDeg * Math.PI) / 360);
    const unitsPerPx = worldHeight / height;
    const { right, up } = getCameraAxes(orbit);

    const base = baseTargetRef.current;
    const maxOffset = Math.max(1.5, orbit.radius * 1.4);

    const nextX = clamp(
      target.x - (right.x * dx - up.x * dy) * unitsPerPx,
      base.x - maxOffset,
      base.x + maxOffset
    );
    const nextY = clamp(
      target.y - (right.y * dx - up.y * dy) * unitsPerPx,
      base.y - maxOffset,
      base.y + maxOffset
    );
    const nextZ = clamp(
      target.z - (right.z * dx - up.z * dy) * unitsPerPx,
      base.z - maxOffset,
      base.z + maxOffset
    );

    viewer.cameraTarget = `${nextX.toFixed(4)}m ${nextY.toFixed(4)}m ${nextZ.toFixed(4)}m`;
  } catch {
    // Ignore if model is still initializing
  }
}, []);

const nudgeModel = useCallback((dirX, dirY) => {
  const viewer = viewerRef.current;
  if (!viewer) return;
  const stepPx = Math.max(28, Math.round(viewer.clientHeight * 0.06));
  viewer.interpolationDecay = 15;
  shiftModelByPixels(dirX * stepPx, -dirY * stepPx);
}, [shiftModelByPixels]);

const resetPositionAndSize = useCallback(() => {
  const viewer = viewerRef.current;
  if (viewer) {
    viewer.interpolationDecay = 15;
    const base = baseTargetRef.current;
    viewer.cameraTarget = `${base.x}m ${base.y}m ${base.z}m`;
    viewer.fieldOfView = `${baseFovRef.current}deg`;
  }
  scaleRef.current = 1;
  setScaleMultiplier(1);
}, []);

const resetCameraAngle = useCallback(() => {
  const viewer = viewerRef.current;
  if (viewer) {
    viewer.interpolationDecay = 15;
    viewer.cameraOrbit = DEFAULT_ORBIT;
  }
}, []);

// Pointer drag & two-finger pinch when in 'move' mode
const handleMovePointerDown = (e) => {
  if (interactionMode !== 'move') return;
  // Direct hand gestures in Room Camera: 1-finger drag moves anywhere, 2-finger pinch expands/shrinks
  const handleRoomPointerDown = (e) => {
    if (!roomMode || roomGestureMode !== 'move') return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const state = dragRef.current;
    state.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    state.active = true;
    state.lastX = e.clientX;
    state.lastY = e.clientY;
    const g = gestureRef.current;
    g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    g.lastX = e.clientX;
    g.lastY = e.clientY;

    if (viewerRef.current) {
      viewerRef.current.interpolationDecay = 0;
      if (g.pointers.size === 2) {
        const pts = Array.from(g.pointers.values());
        g.pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      }
      if (state.pointers.size === 2) {
        const pts = Array.from(state.pointers.values());
        state.pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      }
    };

    const handleMovePointerMove = (e) => {
      if (interactionMode !== 'move') return;
      const state = dragRef.current;
      if (!state.active || !state.pointers.has(e.pointerId)) return;
      const handleRoomPointerMove = (e) => {
        if (!roomMode || roomGestureMode !== 'move') return;
        const g = gestureRef.current;
        if (!g.pointers.has(e.pointerId)) return;

        state.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (state.pointers.size === 2) {
          const pts = Array.from(state.pointers.values());
          if (g.pointers.size === 2) {
            const pts = Array.from(g.pointers.values());
            const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
            if (state.pinchDist && state.pinchDist > 0) {
              applyScale(scaleRef.current * (dist / state.pinchDist));
              if (g.pinchDist && g.pinchDist > 0) {
                const curr = transformRef.current;
                applyRoomTransform({
                  ...curr,
                  scale: clamp(curr.scale * (dist / g.pinchDist), MIN_SCALE, MAX_SCALE),
                });
              }
              state.pinchDist = dist;
              g.pinchDist = dist;
              return;
            }

            const dx = e.clientX - state.lastX;
            const dy = e.clientY - state.lastY;
            state.lastX = e.clientX;
            state.lastY = e.clientY;
            shiftModelByPixels(dx, dy);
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

          const handleMovePointerUp = (e) => {
            const state = dragRef.current;
            if (!state.pointers.has(e.pointerId)) return;
            state.pointers.delete(e.pointerId);
            if (state.pointers.size < 2) state.pinchDist = null;
            if (state.pointers.size === 1) {
              const remaining = Array.from(state.pointers.values())[0];
              state.lastX = remaining.x;
              state.lastY = remaining.y;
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
                if (state.pointers.size === 0) {
                  state.active = false;
                  if (viewerRef.current) {
                    viewerRef.current.interpolationDecay = 15;
                  }
                }
              };

              // Non-passive wheel zoom/resize in Move mode
              // Mouse wheel expands/shrinks in Room Camera Move mode
              useEffect(() => {
                const el = moveOverlayRef.current;
                if (!el || interactionMode !== 'move' || isLocked) return;
                const el = roomStageRef.current;
                if (!el || !roomMode || roomGestureMode !== 'move') return;

                const onWheel = (e) => {
                  e.preventDefault();
                  const factor = e.deltaY < 0 ? 1.07 : 0.93;
                  applyScale(scaleRef.current * factor);
                  const curr = transformRef.current;
                  applyRoomTransform({
                    ...curr,
                    scale: clamp(curr.scale * factor, MIN_SCALE, MAX_SCALE),
                  });
                };

                el.addEventListener('wheel', onWheel, { passive: false });
                return () => el.removeEventListener('wheel', onWheel);
              }, [interactionMode, isLocked, applyScale]);
            }, [roomMode, roomGestureMode, applyRoomTransform]);

            const toggleFullscreen = () => {
              if (!containerRef.current) return;
              if (!document.fullscreenElement) {
                containerRef.current.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => { });
              } else {
                document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => { });
              }
            };

            // Open rock-solid Live Wall Camera on mobile (no ARCore plane drift) or modal on desktop
            const handleViewInRoom = useCallback(() => {
              const userAgent = (navigator.userAgent || '').toLowerCase();
              const isMobile = /android|iphone|ipad|ipod/.test(userAgent);

              if (isMobile) {
                setIsLocked(false);
                setViewMode('camera');
                setInteractionMode('move');
                setRoomMode(true);
                setRoomGestureMode('move');
              } else {
                setShowARModal(true);
              }
            }, []);

            // Auto-open prompt if ?ar=true is present in URL
            useEffect(() => {
              if (typeof window === 'undefined' || !resolvedModelUrl) return;
              const params = new URLSearchParams(window.location.search);
              if (params.get('ar') === 'true') {
                setShowARModal(true);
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

            const activeWall = WALL_COLORS.find((w) => w.id === wallColorId) || WALL_COLORS[1];

            const stageStyle = useMemo(() => {
              if (viewMode === 'camera') {
                return { background: '#0F172A' };
              }
              if (viewMode === 'wall') {
                return { background: activeWall.bg };
              }
              return { background: 'linear-gradient(180deg, #F8FAFC 0%, #EEF2F7 100%)' };
            }, [viewMode, activeWall]);
          }, [viewMode]);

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
              style={stageStyle}
              className={`relative w-full min-h-[380px] sm:min-h-[460px] rounded-2xl overflow-hidden border border-forma-border card-shadow select-none transition-colors duration-300 ${className}`}
              style={{
                background: roomMode
                  ? '#0F172A'
                  : 'linear-gradient(180deg, #F8FAFC 0%, #EEF2F7 100%)',
              }}
              className={`relative w-full min-h-[380px] sm:min-h-[460px] rounded-2xl overflow-hidden border border-forma-border card-shadow select-none ${className}`}
            >
              {/* Live Room Camera Feed (when Preview on Wall Camera is active) */}
              {/* Live Room Camera Feed (when View in Room Camera is active) */}
              {viewMode === 'camera' && (
                {/* Live Room Camera Feed */ }
      {roomMode && (
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="absolute inset-0 w-full h-full object-cover z-0"
                />
              )}

              {/* Subtle architectural wall lighting & baseboard cue in On Wall mode */}
              {viewMode === 'wall' && (
                <div className="absolute inset-0 pointer-events-none z-0">
                  <div
                    className="absolute inset-0"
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
              background:
                'radial-gradient(circle at 50% 24%, rgba(255,255,255,0.42) 0%, rgba(255,255,255,0) 62%)',
              width: '100%',
              height: '100%',
              minHeight: 'inherit',
              backgroundColor: 'transparent',
              pointerEvents: roomMode && roomGestureMode === 'move' ? 'none' : 'auto',
              '--poster-color': 'transparent',
            }}
          />
          <div className="absolute inset-x-0 bottom-0 h-8 bg-black/10 border-t border-white/25" />
        </div>
      )}
                  ) : (
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <Loader2 className="w-8 h-8 text-forma-accent animate-spin mb-2" />
                    <p className="text-xs font-medium text-forma-text-secondary">Loading 3D viewer...</p>
                  </div>
        )}
                </div>

      {/* Primary Amazon-style Google <model-viewer> Engine */}
              {viewerReady ? (
                <model-viewer
                  ref={viewerRef}
                  src={resolvedModelUrl}
                  alt={productName}
                  camera-controls={isLocked ? undefined : ''}
                  enable-pan={isLocked ? undefined : ''}
                  interaction-prompt="none"
                  camera-orbit={DEFAULT_ORBIT}
                  min-field-of-view="8deg"
                  max-field-of-view="85deg"
                  interpolation-decay="15"
                  environment-image="neutral"
                  tone-mapping="commerce"
                  exposure={String(exposure)}
                  shadow-intensity={viewMode === 'camera' ? '0' : viewMode === 'wall' ? '0.45' : '0.7'}
                  shadow-intensity={viewMode === 'camera' ? '0' : '0.7'}
                  shadow-softness="0.9"
                  auto-rotate={autoRotate && !isLocked ? '' : undefined}
                  auto-rotate-delay="0"
                  rotation-per-second="18deg"
                  touch-action={isLocked ? 'auto' : interactionMode === 'move' ? 'none' : 'pan-y'}
                  ar
                  ar-modes="webxr quick-look"
                  ar-placement={arPlacement}
                  ar-placement="wall"
                  ar-scale="auto"
                  loading="eager"
                  reveal="auto"
                  style={{
                    position: 'relative',
                    zIndex: 1,
                    width: '100%',
                    height: '100%',
                    minHeight: 'inherit',
                    backgroundColor: 'transparent',
                    pointerEvents: isLocked ? 'none' : 'auto',
                    '--poster-color': 'transparent',
                  }}
                >
                  <span slot="ar-button" className="hidden" />
                </model-viewer>
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center z-10">
                  <Loader2 className="w-8 h-8 text-forma-accent animate-spin mb-2" />
                  <p className="text-xs font-medium text-forma-text-secondary">Initializing 3D viewer...</p>
                </div>
              )}

              {/* Transparent Drag/Pinch Capture Layer when Move Artwork Mode is active */}
              {interactionMode === 'move' && !isLocked && (
                {/* Full-stage Hand Gesture Layer in Room Camera Move Mode */ }
      {roomMode && roomGestureMode === 'move' && (
                <div
                  ref={moveOverlayRef}
                  onPointerDown={handleMovePointerDown}
                  onPointerMove={handleMovePointerMove}
                  onPointerUp={handleMovePointerUp}
                  onPointerCancel={handleMovePointerUp}
                  ref={roomStageRef}
                  onPointerDown={handleRoomPointerDown}
                  onPointerMove={handleRoomPointerMove}
                  onPointerUp={handleRoomPointerUp}
                  onPointerCancel={handleRoomPointerUp}
                  className="absolute inset-0 z-[5] cursor-move touch-none"
                  aria-label="Drag to move 3D artwork, pinch or scroll to resize"
                  aria-label="Drag to place on wall, pinch or scroll to resize"
                />
              )}

              {/* Loading Progress Overlay */}
              {viewerReady && !modelLoaded && (
                <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none">
                  <div className="flex flex-col items-center justify-center px-6 py-4 bg-white/92 backdrop-blur-md rounded-2xl border border-forma-border shadow-forma-md max-w-xs w-[85%]">
                    <Loader2 className="w-7 h-7 text-forma-accent animate-spin mb-2" />
                    <p className="text-xs font-semibold text-forma-text">
                      Loading 3D product… {Math.round(loadProgress * 100)}%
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

              {/* Camera Starting / Error Banner in Live Wall Camera mode */}
              {viewMode === 'camera' && (cameraStarting || cameraError || arStatusMessage) && (
                {/* Camera Starting / Error Banner */ }
      {roomMode && (cameraStarting || cameraError) && (
                <div className="absolute top-14 left-1/2 -translate-x-1/2 z-20 max-w-sm w-[calc(100%-2rem)]">
                  <div className="rounded-xl bg-white/95 backdrop-blur-md border border-forma-border shadow-forma-md px-3.5 py-2.5 text-center space-y-1.5">
                    {cameraStarting && (
                      <p className="text-xs font-semibold text-forma-text flex items-center justify-center gap-1.5">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-forma-accent" />
                        <span>Starting rear camera for live wall preview…</span>
                        <span>Opening camera…</span>
                      </p>
                    )}
                    {(cameraError || arStatusMessage) && (
                      { cameraError && (
                        <>
                          <p className="text-[11px] font-medium text-forma-error">
                            {cameraError || arStatusMessage}
                          </p>
                          <p className="text-[11px] font-medium text-forma-error">{cameraError}</p>
                          <button
                            type="button"
                            onClick={() => {
                              setArStatusMessage(null);
                              setCameraError(null);
                              setViewMode('wall');
                              setViewMode('studio');
                              setRoomMode(false);
                            }}
                            className="px-3 py-1 rounded-lg text-[11px] font-semibold bg-forma-muted hover:bg-slate-200 text-forma-text"
                          >
                            Switch to Gallery Wall Mode
                            Back to 3D Live View
                            Back to 3D View
                          </button>
                        </>
                      )}
                  </div>
                </div>
              )}

              {/* Top Bar: Environment Switcher (Studio | On Wall | Live Camera) + Wall Swatches */}
              {/* Top Status / Room Camera Exit Bar */}
              <div className="absolute top-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
                <div className="inline-flex items-center p-1 rounded-xl bg-white/92 backdrop-blur-md border border-forma-border shadow-forma-sm pointer-events-auto">
                  {viewMode === 'camera' ? (
                    {/* Top Hint / Room Camera Exit */ }
                    < div className="absolute top-3 left-3 right-3 z-20 flex items-center justify-between gap-2 pointer-events-none">
                  {roomMode ? (
          <button
            type="button"
            onClick={() => setViewMode('studio')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors flex items-center gap-1 ${
              viewMode === 'studio'
                ? 'bg-forma-text text-white'
                : 'text-forma-text-secondary hover:text-forma-text'
            }`}
            onClick={() => setRoomMode(false)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white/95 backdrop-blur-md border border-forma-border shadow-forma-sm text-forma-text hover:bg-forma-muted pointer-events-auto"
          >
            <Sparkles className="w-3 h-3" />
            <span>3D Studio</span>
            <X className="w-3.5 h-3.5 text-forma-error" />
            <span>Exit Camera</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('wall')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors flex items-center gap-1 ${
              viewMode === 'wall'
                ? 'bg-forma-text text-white'
                : 'text-forma-text-secondary hover:text-forma-text'
            }`}
          >
            <Frame className="w-3 h-3" />
            <span>On Wall</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (viewMode === 'camera') {
                setViewMode('wall');
              } else {
                setViewMode('camera');
                setInteractionMode('move');
              }
              setViewMode('studio');
              setInteractionMode('camera');
            }}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors flex items-center gap-1 ${
              viewMode === 'camera'
                ? 'bg-blue-600 text-white'
                : 'text-forma-text-secondary hover:text-forma-text'
            }`}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-semibold bg-white/95 backdrop-blur-md border border-forma-border shadow-forma-sm text-forma-text hover:bg-forma-muted pointer-events-auto"
          >
            {viewMode === 'camera' ? <VideoOff className="w-3 h-3" /> : <Video className="w-3 h-3" />}
            <span>{viewMode === 'camera' ? 'Stop Camera' : 'Wall Camera'}</span>
            <VideoOff className="w-3.5 h-3.5 text-forma-error" />
            <span>Exit Room Camera</span>
          </button>
        </div>

                {/* Wall Color Swatches when On Wall is selected */}
                {viewMode === 'wall' && (
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/92 backdrop-blur-md border border-forma-border shadow-forma-sm pointer-events-auto">
                    <span className="text-[10px] font-semibold text-forma-text-secondary hidden sm:inline">Wall:</span>
                    {WALL_COLORS.map((wall) => (
                      <button
                        key={wall.id}
                        type="button"
                        title={wall.name}
                        onClick={() => setWallColorId(wall.id)}
                        style={{ background: wall.bg }}
                        className={`w-4 h-4 rounded-full border transition-transform ${wallColorId === wall.id
                            ? 'border-forma-accent scale-125 ring-2 ring-forma-accent/30'
                            : 'border-slate-300 hover:scale-110'
                          }`}
                      />
                    ))}
                  </div>
                ) : (
                <span className="text-[10px] sm:text-[11px] font-medium tracking-wide uppercase px-2.5 py-1 rounded-lg bg-white/85 backdrop-blur-sm border border-forma-border text-forma-text-secondary truncate max-w-[85%]">
                  {isLocked
                    ? '3D Live View • Locked'
                    : interactionMode === 'move'
                      ? 'Move Mode • Drag left/right/up/down • Scroll or pinch to resize'
                      : '3D Live View • Drag to rotate • Right-drag/2-finger to pan • Scroll to zoom'}
                  3D Live View &bull; Drag to rotate &bull; Pinch / scroll to zoom
                </span>
        )}

                {viewMode === 'camera' && cameraActive && (
                  { roomMode && cameraActive && (
                    <span className="text-[10px] font-semibold px-2.5 py-1 rounded-lg bg-black/60 text-white backdrop-blur-sm">
                      {isLocked
                        ? 'Artwork Locked • Tap Lock to adjust'
                          ? 'Locked • Tap Lock to adjust'
                          : interactionMode === 'move'
                            ? 'Drag artwork to position • Pinch to resize'
                            : 'Drag to rotate 3D angle • Pinch to zoom'}
                      ? 'Drag to position • Pinch to resize'
              : 'Drag to rotate 3D • Pinch to zoom'}
                      {roomGestureMode === 'move'
                        ? 'Drag to place • Pinch / scroll to resize'
                        : 'Drag to rotate 3D angle'}
                    </span>
                  )}
              </div>

              {/* Collapsible Size, Position & Lighting Adjustment Panel */}
              {showAdjustPanel && (
                <div className="absolute top-14 right-3 z-30 w-64 max-w-[calc(100%-1.5rem)] rounded-2xl bg-white/95 backdrop-blur-md border border-forma-border shadow-forma-lg p-3.5 space-y-3 text-xs select-auto">
                  <div className="flex items-center justify-between border-b border-forma-border pb-2">
                    <span className="font-bold text-forma-text flex items-center gap-1.5">
                      <SlidersHorizontal className="w-3.5 h-3.5 text-forma-accent" />
                      <span>Adjust 3D Artwork</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAdjustPanel(false)}
                      className="p-1 rounded-lg text-forma-text-secondary hover:text-forma-text hover:bg-forma-muted"
                      title="Close panel"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Expand / Shrink */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-forma-text">Size (Expand / Shrink)</span>
                      <span className="font-mono text-[11px] text-forma-text-secondary">
                        {scaleMultiplier.toFixed(2)}x
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {/* Minimal Hand-Gesture Toolbar */}
                      <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-20 flex items-center pointer-events-none max-w-[calc(100%-1.5rem)]">
                        <div className="flex items-center gap-1 sm:gap-1.5 p-1.5 bg-white/95 backdrop-blur-md rounded-2xl border border-forma-border shadow-forma-md pointer-events-auto">
                          {roomMode ? (
                            <>
                              <button
                                type="button"
                                onClick={() => applyScale(scaleRef.current - 0.15)}
                                title="Shrink artwork"
                                className="p-1.5 rounded-lg border border-forma-border hover:bg-forma-muted text-forma-text"
                              >
                                <ZoomOut className="w-3.5 h-3.5" />
                              </button>
                              <input
                                type="range"
                                min={MIN_SCALE}
                                max={MAX_SCALE}
                                step={0.05}
                                value={scaleMultiplier}
                                onChange={(e) => applyScale(parseFloat(e.target.value))}
                                aria-label="Artwork scale"
                                className="flex-1 accent-forma-accent cursor-pointer"
                              />
                              <button
                                type="button"
                                onClick={() => applyScale(scaleRef.current + 0.15)}
                                title="Expand artwork"
                                className="p-1.5 rounded-lg border border-forma-border hover:bg-forma-muted text-forma-text"
                              >
                                <ZoomIn className="w-3.5 h-3.5" />
                              </button>
                            </div>
                        </div>

                        {/* Directional Move (Left / Right / Up / Down) */}
                        <div className="space-y-1.5">
                          <span className="font-semibold text-forma-text block">Move Left / Right / Up / Down</span>
                          <div className="grid grid-cols-3 gap-1 w-28 mx-auto">
                            <div />
                            <button
                              type="button"
                              onClick={() => nudgeModel(0, 1)}
                              title="Move Up"
                              className="p-1.5 rounded-lg border border-forma-border hover:bg-forma-muted flex items-center justify-center text-forma-text"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <div />
                            <button
                              type="button"
                              onClick={() => nudgeModel(-1, 0)}
                              title="Move Left"
                              className="p-1.5 rounded-lg border border-forma-border hover:bg-forma-muted flex items-center justify-center text-forma-text"
                            >
                              <ArrowLeft className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={resetPositionAndSize}
                              title="Center & Reset Size"
                              className="p-1.5 rounded-lg border border-forma-border hover:bg-forma-muted text-[10px] font-bold text-forma-accent"
                            >
                              0
                            </button>
                            <button
                              type="button"
                              onClick={() => nudgeModel(1, 0)}
                              title="Move Right"
                              className="p-1.5 rounded-lg border border-forma-border hover:bg-forma-muted flex items-center justify-center text-forma-text"
                            >
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                            <div />
                            <button
                              type="button"
                              onClick={() => nudgeModel(0, -1)}
                              title="Move Down"
                              className="p-1.5 rounded-lg border border-forma-border hover:bg-forma-muted flex items-center justify-center text-forma-text"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <div />
                          </div>
                        </div>

                        {/* Lighting Exposure */}
                        <div className="space-y-1 pt-1 border-t border-forma-border">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold text-forma-text">Lighting Brightness</span>
                            <span className="font-mono text-[11px] text-forma-text-secondary">{exposure.toFixed(2)}</span>
                          </div>
                          <input
                            type="range"
                            min={0.6}
                            max={1.6}
                            step={0.05}
                            value={exposure}
                            onChange={(e) => setExposure(parseFloat(e.target.value))}
                            aria-label="Lighting brightness"
                            className="w-full accent-forma-accent cursor-pointer"
                          />
                        </div>

                        {/* AR Surface Target (Wall vs Floor) */}
                        <div className="flex items-center justify-between pt-1 border-t border-forma-border">
                          <span className="text-[11px] font-semibold text-forma-text">AR Surface</span>
                          <div className="inline-flex rounded-lg border border-forma-border p-0.5 bg-forma-muted">
                            <button
                              type="button"
                              onClick={() => setArPlacement('wall')}
                              className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${arPlacement === 'wall' ? 'bg-white text-forma-accent shadow-sm' : 'text-forma-text-secondary'
                onClick={() => setRoomGestureMode('move')}
                              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 ${roomGestureMode === 'move'
                                  ? 'bg-blue-600 text-white shadow-sm'
                                  : 'text-forma-text hover:bg-forma-muted'
                                }`}
                            >
                              Wall
                              <Move className="w-3.5 h-3.5" />
                              <span>Move &amp; Resize</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setArPlacement('floor')}
                              className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${arPlacement === 'floor' ? 'bg-white text-forma-accent shadow-sm' : 'text-forma-text-secondary'
                onClick={() => setRoomGestureMode('rotate')}
                              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 ${roomGestureMode === 'rotate'
                                  ? 'bg-blue-600 text-white shadow-sm'
                                  : 'text-forma-text hover:bg-forma-muted'
                                }`}
                            >
                              Floor
                              <Rotate3d className="w-3.5 h-3.5" />
                              <span>Rotate 3D</span>
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={resetPositionAndSize}
                            className="flex-1 py-1.5 px-2 rounded-lg border border-forma-border hover:bg-forma-muted text-[11px] font-semibold text-forma-text"
                          >
                            Reset Position
                          </button>
                          <button
                            type="button"
                            onClick={resetCameraAngle}
                            className="flex-1 py-1.5 px-2 rounded-lg border border-forma-border hover:bg-forma-muted text-[11px] font-semibold text-forma-text"
                          >
                            Reset Camera
                          </button>
                        </div>
                      </div>
      )}

                      {/* Unified Floating Toolbar Controls */}
                      <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-20 flex items-center pointer-events-none max-w-[calc(100%-1.5rem)]">
                        <div className="flex items-center gap-1 sm:gap-1.5 p-1.5 bg-white/95 backdrop-blur-md rounded-2xl border border-forma-border shadow-forma-md pointer-events-auto overflow-x-auto max-w-full">
                          {enableAR && (
                            <>
                              <button
                                type="button"
                                onClick={handleViewInRoom}
                                title="View in Your Room (AR Camera)"
                                className="px-3 py-1.5 rounded-xl text-xs font-bold bg-blue-600 text-white hover:bg-blue-700 active:scale-95 transition-all flex items-center gap-1.5 shadow-md shrink-0"
                              >
                                <Camera className="w-3.5 h-3.5 text-white" />
                                <span>View on Wall</span>
                                <span>View in Room</span>
                              </button>
                              <div className="w-[1px] h-5 bg-forma-border mx-0.5 shrink-0" />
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

                          {/* Move Artwork vs Orbit Camera Mode Toggle */}
                          <button
                            type="button"
                            onClick={() => {
                              setIsLocked(false);
                              setInteractionMode((m) => (m === 'camera' ? 'move' : 'camera'));
                            }}
                            title={
                              interactionMode === 'move'
                                ? 'Switch to 3D Camera Orbit'
                                : 'Drag to Move Artwork Left/Right/Up/Down'
                            }
                            className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold transition-colors flex items-center gap-1 shrink-0 ${interactionMode === 'move' && !isLocked
                                ? 'text-white bg-forma-accent shadow-sm'
                                : 'text-forma-text hover:text-forma-accent hover:bg-forma-muted'
                              }`}
                            onClick={resetAll}
                            title="Reset View"
                            className="p-2 sm:p-1.5 text-forma-text hover:text-forma-accent hover:bg-forma-muted rounded-xl transition-colors"
                          >
                            <Move className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">{interactionMode === 'move' ? 'Moving Art' : 'Move Art'}</span>
                            <RotateCcw className="w-4 h-4" />
                          </button>

                          {/* Lock Position Toggle */}
                          <button
                            type="button"
                            onClick={() => setIsLocked((v) => !v)}
                            title={isLocked ? 'Unlock 3D Position & Camera' : 'Lock 3D Position (Prevent Accidental Movement)'}
                            className={`px-2 py-1.5 rounded-xl text-xs font-semibold transition-colors flex items-center gap-1 shrink-0 ${isLocked
                                ? 'text-amber-700 bg-amber-100 border border-amber-300'
                                : 'text-forma-text hover:text-forma-accent hover:bg-forma-muted'
                              }`}
                          >
                            {isLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                            <span className="hidden md:inline">{isLocked ? 'Locked' : 'Lock'}</span>
                          </button>

                          {/* Quick Shrink / Expand */}
                          <button
                            type="button"
                            onClick={() => applyScale(scaleRef.current - 0.15)}
                            title="Shrink Artwork"
                            className="p-2 sm:p-1.5 text-forma-text hover:text-forma-accent hover:bg-forma-muted rounded-xl transition-colors shrink-0"
                          >
                            <ZoomOut className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => applyScale(scaleRef.current + 0.15)}
                            title="Expand Artwork"
                            className="p-2 sm:p-1.5 text-forma-text hover:text-forma-accent hover:bg-forma-muted rounded-xl transition-colors shrink-0"
                          >
                            <ZoomIn className="w-4 h-4" />
                          </button>

                          {/* Adjust Panel Toggle */}
                          <button
                            type="button"
                            onClick={() => setShowAdjustPanel((v) => !v)}
                            title="Adjust Size, Position & Wall Lighting"
                            className={`p-2 sm:p-1.5 rounded-xl transition-colors shrink-0 ${showAdjustPanel
                                ? 'text-forma-accent bg-forma-accent/10'
                                : 'text-forma-text hover:text-forma-accent hover:bg-forma-muted'
                              }`}
                          >
                            <SlidersHorizontal className="w-4 h-4" />
                          </button>

                          <div className="w-[1px] h-5 bg-forma-border mx-0.5 shrink-0" />

                          <button
                            type="button"
                            onClick={() => {
                              resetCameraAngle();
                              resetPositionAndSize();
                            }}
                            title="Reset Camera & Position"
                            className="p-2 sm:p-1.5 text-forma-text hover:text-forma-accent hover:bg-forma-muted rounded-xl transition-colors shrink-0"
                          >
                            <RotateCcw className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setAutoRotate((v) => !v)}
                            title={autoRotate ? 'Pause Rotation' : 'Auto Rotate'}
                            className={`p-2 sm:p-1.5 rounded-xl transition-colors shrink-0 ${autoRotate ? 'text-forma-accent bg-forma-accent/10' : 'text-forma-text hover:text-forma-accent hover:bg-forma-muted'
                              }`}
                          >
                            {autoRotate ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                          </button>
                          <button
                            type="button"
                            onClick={toggleFullscreen}
                            title="Toggle Fullscreen"
                            className="p-2 sm:p-1.5 text-forma-text hover:text-forma-accent hover:bg-forma-muted rounded-xl transition-colors shrink-0"
                            className="p-2 sm:p-1.5 text-forma-text hover:text-forma-accent hover:bg-forma-muted rounded-xl transition-colors"
                          >
                            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                          </button>

                          {onDownload && (
                            <>
                              <div className="w-[1px] h-5 bg-forma-border mx-0.5 shrink-0" />
                              <div className="w-[1px] h-5 bg-forma-border mx-0.5" />
                              <button
                                type="button"
                                onClick={onDownload}
                                title="Download 3D Model"
                                className="px-2.5 py-1.5 text-xs font-semibold text-forma-text hover:text-forma-accent hover:bg-forma-muted rounded-xl transition-colors flex items-center gap-1.5 shrink-0"
                                className="px-2.5 py-1.5 text-xs font-semibold text-forma-text hover:text-forma-accent hover:bg-forma-muted rounded-xl transition-colors flex items-center gap-1.5"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span className="hidden md:inline">Download</span>
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Room & Wall AR Handoff Modal */}
                      {/* Room Camera & Mobile Handoff Modal */}
                      {/* Desktop Room Camera & Mobile QR Modal */}
                      {showARModal && (
                        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-forma-navy/50 backdrop-blur-sm select-auto">
                          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-forma-lg border border-forma-border space-y-4 text-center">
                            <div className="w-12 h-12 rounded-full bg-forma-accent/10 text-forma-accent mx-auto flex items-center justify-center">
                              <Frame className="w-6 h-6" />
                              <Camera className="w-6 h-6" />
                            </div>

                            <div className="space-y-1">
                              <h3 className="text-base font-bold text-forma-text">
                                Preview on Your Wall
                                View in Your Room
                              </h3>
                              <p className="text-xs text-forma-text-secondary leading-relaxed">
                                See <span className="font-semibold text-forma-text">{productName}</span> on your actual wall—use the live camera right here or scan on your phone.
                                Preview <span className="font-semibold text-forma-text">{productName}</span> live in your room using your camera, or scan the QR code on your phone.
                                Point your camera at your wall and move, pinch to expand/shrink, and rotate <span className="font-semibold text-forma-text">{productName}</span> by hand.
                              </p>
                            </div>

                            {/* Direct Live Wall Camera Button (works on mobile & laptops with webcam) */}
                            {/* Direct Live Room Camera Button (works on mobile & laptops with webcam) */}
                            <div className="space-y-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setShowARModal(false);
                                  setIsLocked(false);
                                  setViewMode('camera');
                                  setInteractionMode('move');
                                }}
                                className="w-full py-2.5 px-3 rounded-xl text-xs font-bold bg-blue-600 text-white hover:bg-blue-700 transition-colors shadow-forma flex items-center justify-center gap-2"
                              >
                                <Video className="w-4 h-4" />
                                <span>Open Live Wall Camera</span>
                                <span>Open Live Room Camera</span>
                              </button>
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

                              {canActivateAR && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    setShowARModal(false);
                                    try {
                                      await viewerRef.current?.activateAR();
                                    } catch {
                                      setViewMode('camera');
                                    }
                                  }}
                                  className="w-full py-2.5 px-3 rounded-xl text-xs font-semibold bg-forma-navy text-white hover:bg-forma-navy/90 transition-colors shadow-forma flex items-center justify-center gap-2"
                                >
                                  <Camera className="w-4 h-4" />
                                  <span>Launch AR Wall Tracking (WebXR)</span>
                                  <span>Launch AR Tracking (WebXR)</span>
                                </button>
                              )}
                            </div>

                            {/* QR Code Container for mobile handoff */}
                            <div className="p-3 bg-forma-muted rounded-xl border border-forma-border inline-block mx-auto">
                              <img
                                src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(
                                  (() => {
                                    const u = new URL(window.location.href);
                                    u.searchParams.set('ar', 'true');
                                    return u.href;
                                  })()
                                )}`}
                                alt="Scan QR code for mobile wall preview"
                                alt="Scan QR code for mobile room camera"
                                className="w-40 h-40 rounded-lg mx-auto"
                                loading="lazy"
                              />
                            </div>

                            <p className="text-[11px] text-forma-text-secondary">
                              Scan with your phone camera to place, move, and resize this wall artwork in real time.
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
