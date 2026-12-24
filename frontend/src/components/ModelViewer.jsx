import { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import {
  RotateCcw,
  Play,
  Pause,
  Maximize2,
  Minimize2,
  AlertCircle,
  Download,
  Loader2,
  Camera,
} from 'lucide-react';

const MODEL_VIEWER_CDN = 'https://ajax.googleapis.com/ajax/libs/model-viewer/4.4.0/model-viewer.min.js';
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
  const [canActivateAR, setCanActivateAR] = useState(false);

  const [autoRotate, setAutoRotate] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showARModal, setShowARModal] = useState(false);
  const [arError, setArError] = useState(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [wallPhotoUrl, setWallPhotoUrl] = useState(null);

  const containerRef = useRef(null);
  const viewerRef = useRef(null);
  const wallPhotoInputRef = useRef(null);
  const photoStageRef = useRef(null);
  const photoTransformRef = useRef(null);
  const transformStateRef = useRef({ x: 0, y: 0, scale: 1 });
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
      .catch(() => { });

    return () => {
      script?.removeEventListener('error', onError);
    };
  }, []);

  useEffect(() => {
    setModelLoaded(false);
    setLoadProgress(0);
    setLoadError(null);
    setCanActivateAR(false);
    setArError(null);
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
      setCanActivateAR(Boolean(viewer.canActivateAR));
    };

    const onError = () => {
      setLoadError('Unable to load or parse this 3D model file. Please verify the GLB asset.');
    };

    const onARStatus = (event) => {
      const status = event.detail?.status;
      setCanActivateAR(Boolean(viewer.canActivateAR));
      if (status === 'failed') {
        setArError('AR failed to start. Make sure Chrome has camera permission and Google Play Services for AR is installed.');
      } else if (status === 'session-started') {
        setArError(null);
        setShowARModal(false);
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

  // If opened with ?ar=true (e.g. from QR scan), show 1-tap AR launch prompt
  useEffect(() => {
    if (typeof window === 'undefined' || !resolvedModelUrl || !enableAR) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('ar') === 'true') {
      setShowARModal(true);
    }
  }, [resolvedModelUrl, enableAR]);

  const resetView = useCallback(() => {
    const viewer = viewerRef.current;
    if (viewer) {
      viewer.cameraOrbit = DEFAULT_ORBIT;
      viewer.cameraTarget = 'auto auto auto';
      viewer.fieldOfView = 'auto';
    }
  }, []);

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => { });
    } else {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => { });
    }
  };

  // Must stay synchronous inside click handler so iOS Quick Look & WebXR keep user activation
  const handleViewInRoom = () => {
    const viewer = viewerRef.current;
    const ua = (navigator.userAgent || '').toLowerCase();
    const isAndroid = ua.includes('android');
    const isIOS = /iphone|ipad|ipod/.test(ua);
    setArError(null);

    if (viewer && viewer.canActivateAR) {
      try {
        const result = viewer.activateAR();
        if (result && typeof result.catch === 'function') {
          result.catch(() => {
            setArError('AR session could not start. Check Chrome camera permission and ARCore support.');
          });
        }
        return;
      } catch {
        setArError('AR session could not start on this browser.');
        return;
      }
    }

    if (isAndroid) {
      setShowARModal(true);
      return;
    }

    if (isIOS) {
      setArError('To view in your room on iPhone/iPad, open this page in Safari.');
      return;
    }

    // Desktop only: show QR code modal
    setShowARModal(true);
  };

  useEffect(() => {
    return () => {
      if (wallPhotoUrl) URL.revokeObjectURL(wallPhotoUrl);
    };
  }, [wallPhotoUrl]);

  const handleWallPhotoSelect = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (wallPhotoUrl) URL.revokeObjectURL(wallPhotoUrl);
    setWallPhotoUrl(URL.createObjectURL(file));
    setShowARModal(false);
    transformStateRef.current = { x: 0, y: 0, scale: 1 };
    if (photoTransformRef.current) {
      photoTransformRef.current.style.transform = 'translate3d(0px, 0px, 0) scale(1)';
    }
  };

  const applyPhotoTransform = useCallback((next) => {
    transformStateRef.current = next;
    if (photoTransformRef.current) {
      photoTransformRef.current.style.transform = `translate3d(${next.x}px, ${next.y}px, 0) scale(${next.scale})`;
    }
  }, []);

  const handlePhotoPointerDown = (e) => {
    if (!wallPhotoUrl) return;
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

  const handlePhotoPointerMove = (e) => {
    if (!wallPhotoUrl) return;
    const g = gestureRef.current;
    if (!g.pointers.has(e.pointerId)) return;
    g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (g.pointers.size === 2) {
      const pts = Array.from(g.pointers.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (g.pinchDist && g.pinchDist > 0) {
        const curr = transformStateRef.current;
        applyPhotoTransform({
          ...curr,
          scale: clamp(curr.scale * (dist / g.pinchDist), 0.2, 3.5),
        });
      }
      g.pinchDist = dist;
      return;
    }

    const dx = e.clientX - g.lastX;
    const dy = e.clientY - g.lastY;
    g.lastX = e.clientX;
    g.lastY = e.clientY;
    const curr = transformStateRef.current;
    applyPhotoTransform({
      ...curr,
      x: curr.x + dx,
      y: curr.y + dy,
    });
  };

  const handlePhotoPointerUp = (e) => {
    const g = gestureRef.current;
    if (!g.pointers.has(e.pointerId)) return;
    g.pointers.delete(e.pointerId);
    if (g.pointers.size < 2) g.pinchDist = null;
    if (g.pointers.size === 1) {
      const rem = Array.from(g.pointers.values())[0];
      g.lastX = rem.x;
      g.lastY = rem.y;
    }
  };

const copyPageLink = () => {
  navigator.clipboard?.writeText(window.location.href);
  setCopiedLink(true);
  setTimeout(() => setCopiedLink(false), 2000);
};

if (loadError || viewerScriptError) {
  return (
    <div className={`relative flex flex-col items-center justify-center p-8 bg-forma-muted rounded-xl border border-forma-border min-h-[380px] ${className}`}>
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
        background: wallPhotoUrl
          ? '#0F172A'
          : 'radial-gradient(circle at 50% 35%, #FFFFFF 0%, #F1F5F9 100%)',
      }}
      className={`relative w-full min-h-[360px] sm:min-h-[440px] rounded-2xl overflow-hidden border border-forma-border card-shadow select-none ${className}`}
    >
      <input
        ref={wallPhotoInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={handleWallPhotoSelect}
      />

      {wallPhotoUrl && (
        <img
          src={wallPhotoUrl}
          alt="Your wall preview"
          className="absolute inset-0 w-full h-full object-cover z-0"
        />
      )}

      <div
        ref={photoTransformRef}
        className={
          wallPhotoUrl
            ? 'absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[68vmin] h-[68vmin] z-[2] origin-center will-change-transform'
            : 'relative w-full h-full min-h-[inherit] z-[1]'
        }
      >
        {viewerReady ? (
          <model-viewer
            ref={viewerRef}
            src={resolvedModelUrl}
            alt={productName}
            camera-controls={!wallPhotoUrl ? '' : undefined}
            enable-pan={!wallPhotoUrl ? '' : undefined}
            interaction-prompt="none"
            camera-orbit={DEFAULT_ORBIT}
            min-field-of-view="8deg"
            max-field-of-view="75deg"
            interpolation-decay="60"
            environment-image="neutral"
            tone-mapping="commerce"
            exposure="1.05"
            shadow-intensity={wallPhotoUrl ? '0' : '0.7'}
            shadow-softness="0.9"
            auto-rotate={autoRotate && !wallPhotoUrl ? '' : undefined}
            auto-rotate-delay="0"
            rotation-per-second="18deg"
            touch-action="pan-y"
            ar={enableAR ? '' : undefined}
            ar-modes="webxr quick-look"
            ar-placement="wall"
            ar-scale="auto"
            loading="eager"
            reveal="auto"
            style={{
              width: '100%',
              height: '100%',
              minHeight: 'inherit',
              backgroundColor: 'transparent',
              pointerEvents: wallPhotoUrl ? 'none' : 'auto',
              '--poster-color': 'transparent',
            }}
          >
            {/* Native AR slot kept hidden because toolbar triggers activateAR() uniformly */}
            <span slot="ar-button" className="hidden" />
          </model-viewer>
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <Loader2 className="w-8 h-8 text-forma-accent animate-spin mb-2" />
            <p className="text-xs font-medium text-forma-text-secondary">Loading 3D viewer...</p>
          </div>
        )}
      </div>

      {wallPhotoUrl && (
        <div
          ref={photoStageRef}
          onPointerDown={handlePhotoPointerDown}
          onPointerMove={handlePhotoPointerMove}
          onPointerUp={handlePhotoPointerUp}
          onPointerCancel={handlePhotoPointerUp}
          className="absolute inset-0 z-[5] cursor-move touch-none"
          aria-label="Drag to move on wall photo, pinch to resize"
        />
      )}

    {/* Loading Progress Overlay */}
    {
      viewerReady && !modelLoaded && (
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
      )
    }

    {/* Top Hint */}
    <div className="absolute top-3 left-3 right-3 z-10 flex items-center justify-between gap-2 pointer-events-none">
      {wallPhotoUrl ? (
        <button
          type="button"
          onClick={() => setWallPhotoUrl(null)}
          className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-white/95 backdrop-blur-md border border-forma-border shadow-forma-sm text-forma-text hover:bg-forma-muted pointer-events-auto"
        >
          Exit Wall Photo
        </button>
      ) : (
        <span className="text-[10px] sm:text-[11px] font-medium tracking-wide uppercase px-2.5 py-1 rounded-lg bg-white/85 backdrop-blur-sm border border-forma-border text-forma-text-secondary truncate max-w-[90%]">
          3D View &bull; Drag to rotate &bull; Pinch / scroll to zoom
        </span>
      )}
    </div>

    {/* AR Error Banner */}
    {arError && (
      <div className="absolute top-12 left-1/2 -translate-x-1/2 z-20 max-w-sm w-[calc(100%-2rem)]">
        <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-[11px] font-medium text-red-700 text-center shadow-sm">
          {arError}
        </div>
      </div>
    )}

    {/* Floating Toolbar */}
    <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-20 flex items-center pointer-events-none max-w-[calc(100%-1.5rem)]">
      <div className="flex items-center gap-1 sm:gap-1.5 p-1.5 bg-white/95 backdrop-blur-md rounded-2xl border border-forma-border shadow-forma-md pointer-events-auto">
        {enableAR && (
          <>
            <button
              type="button"
              onClick={handleViewInRoom}
              title="View in Your Room (AR Camera)"
              className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-blue-600 text-white hover:bg-blue-700 active:scale-95 transition-all flex items-center gap-1.5 shadow-md shrink-0"
            >
              <Camera className="w-3.5 h-3.5 text-white" />
              <span>View in Room</span>
            </button>
            <div className="w-[1px] h-5 bg-forma-border mx-0.5 shrink-0" />
          </>
        )}

        <button
          type="button"
          onClick={resetView}
          title="Reset Camera"
          className="p-2 sm:p-1.5 text-forma-text hover:text-forma-accent hover:bg-forma-muted rounded-xl transition-colors shrink-0"
        >
          <RotateCcw className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => setAutoRotate((v) => !v)}
          title={autoRotate ? 'Pause Rotation' : 'Auto Rotate'}
          className={`p-2 sm:p-1.5 rounded-xl transition-colors shrink-0 ${autoRotate
            ? 'text-forma-accent bg-forma-accent/10'
            : 'text-forma-text hover:text-forma-accent hover:bg-forma-muted'
            }`}
        >
          {autoRotate ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={toggleFullscreen}
          title="Toggle Fullscreen"
          className="p-2 sm:p-1.5 text-forma-text hover:text-forma-accent hover:bg-forma-muted rounded-xl transition-colors shrink-0"
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>

        {onDownload && (
          <>
            <div className="w-[1px] h-5 bg-forma-border mx-0.5 shrink-0" />
            <button
              type="button"
              onClick={onDownload}
              title="Download 3D Model"
              className="px-2.5 py-1.5 text-xs font-semibold text-forma-text hover:text-forma-accent hover:bg-forma-muted rounded-xl transition-colors flex items-center gap-1.5 shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Download</span>
            </button>
          </>
        )}
      </div>
    </div >

    {/* Real 6-DoF AR Modal (1-tap launch on mobile + QR code on desktop) */}
    {
      showARModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-forma-navy/50 backdrop-blur-sm select-auto">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-forma-lg border border-forma-border space-y-4 text-center">
            <div className="w-12 h-12 rounded-full bg-forma-accent/10 text-forma-accent mx-auto flex items-center justify-center">
              <Camera className="w-6 h-6" />
            </div>

            <div className="space-y-1">
              <h3 className="text-base font-bold text-forma-text">
                View in Your Room (AR)
              </h3>
              <p className="text-xs text-forma-text-secondary leading-relaxed">
                Place <span className="font-semibold text-forma-text">{productName}</span> in real 3D space on your wall using spatial AR tracking.
              </p>
            </div>

              {canActivateAR ? (
                <button
                  type="button"
                  onClick={handleViewInRoom}
                  className="w-full py-3 px-4 rounded-xl text-sm font-bold bg-blue-600 text-white hover:bg-blue-700 active:scale-95 transition-all shadow-md flex items-center justify-center gap-2"
                >
                  <Camera className="w-4 h-4" />
                  <span>Start AR in Your Room</span>
                </button>
              ) : /android/i.test(navigator.userAgent || '') ? (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => wallPhotoInputRef.current?.click()}
                    className="w-full py-3 px-4 rounded-xl text-sm font-bold bg-blue-600 text-white hover:bg-blue-700 active:scale-95 transition-all shadow-md flex items-center justify-center gap-2"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Preview on Wall Photo</span>
                  </button>
                  <a
                    href="https://play.google.com/store/apps/details?id=com.google.ar.core"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block w-full py-2.5 px-4 rounded-xl text-xs font-semibold border border-forma-border hover:bg-forma-muted text-forma-text transition-colors"
                  >
                    Install Google Play Services for AR (for Live 3D AR)
                  </a>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="p-3 bg-forma-muted rounded-xl border border-forma-border inline-block mx-auto">
                    <img
                      src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(
                        (() => {
                          const u = new URL(window.location.href);
                          u.searchParams.set('ar', 'true');
                          return u.href;
                        })()
                      )}`}
                      alt="Scan QR code for mobile AR"
                      className="w-44 h-44 rounded-lg mx-auto"
                      loading="lazy"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => wallPhotoInputRef.current?.click()}
                    className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold border border-forma-border hover:bg-forma-muted text-forma-text transition-colors"
                  >
                    Or Upload Wall Photo to Preview
                  </button>
                </div>
              )}

            <div className="text-[11px] text-forma-text-secondary bg-blue-50 border border-blue-100 p-3 rounded-lg text-left space-y-1">
              <p className="font-semibold text-forma-navy">Live Room AR Requirements:</p>
              <p>&bull; <strong>Android:</strong> Chrome + <strong>Google Play Services for AR (ARCore)</strong> installed.</p>
              <p>&bull; <strong>iPhone / iPad:</strong> Safari (uses Apple AR Quick Look).</p>
              <p>&bull; <strong>Any device:</strong> Use <strong>Preview on Wall Photo</strong> to snap a wall photo and place it directly.</p>
            </div>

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
      )
    }
  </div >
);
}
