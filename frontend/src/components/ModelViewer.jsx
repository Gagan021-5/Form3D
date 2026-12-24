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
  defaultArPlacement = 'wall',
}) {
  const [viewerReady, setViewerReady] = useState(
    () => typeof customElements !== 'undefined' && Boolean(customElements.get('model-viewer'))
  );
  const [viewerScriptError, setViewerScriptError] = useState(null);
  const [loadProgress, setLoadProgress] = useState(0);
  const [modelLoaded, setModelLoaded] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [canActivateAR, setCanActivateAR] = useState(false);
  const [arPlacement, setArPlacement] = useState(defaultArPlacement);

  const [autoRotate, setAutoRotate] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showARModal, setShowARModal] = useState(false);
  const [arError, setArError] = useState(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const containerRef = useRef(null);
  const viewerRef = useRef(null);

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
      if (status === 'failed') {
        setArError('AR failed to start. Make sure you are on HTTPS with ARCore (Android) or Safari (iPhone).');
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
            setShowARModal(true);
          });
        }
        return;
      } catch {
        // Fall through to platform fallback
      }
  }

// Android fallback: launch Google Scene Viewer intent directly over HTTPS (never show QR on mobile)
if (isAndroid && resolvedModelUrl.startsWith('https://')) {
  const fallback = new URL(window.location.href);
  fallback.searchParams.delete('ar');
  const query = new URLSearchParams({
    file: resolvedModelUrl,
    mode: 'ar_preferred',
    resizable: 'true',
    title: String(productName || '3D model').slice(0, 60),
  });
  window.location.href = `intent://arvr.google.com/scene-viewer/1.0?${query.toString()}#Intent;scheme=https;package=com.google.android.googlequicksearchbox;action=android.intent.action.VIEW;S.browser_fallback_url=${encodeURIComponent(fallback.href)};end;`;
  return;
}

if (isIOS) {
  setArError('To view in your room on iPhone/iPad, open this page in Safari.');
  return;
}

// Desktop only: show QR code modal
setShowARModal(true);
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
      background: 'radial-gradient(circle at 50% 35%, #FFFFFF 0%, #F1F5F9 100%)',
    }}
    className={`relative w-full min-h-[360px] sm:min-h-[440px] rounded-2xl overflow-hidden border border-forma-border card-shadow select-none ${className}`}
  >
    {viewerReady ? (
      <model-viewer
        ref={viewerRef}
        src={resolvedModelUrl}
        alt={productName}
        camera-controls
        enable-pan
        interaction-prompt="none"
        camera-orbit={DEFAULT_ORBIT}
        min-field-of-view="8deg"
        max-field-of-view="75deg"
        interpolation-decay="60"
        environment-image="neutral"
        tone-mapping="commerce"
        exposure="1.05"
        shadow-intensity="0.7"
        shadow-softness="0.9"
        auto-rotate={autoRotate ? '' : undefined}
        auto-rotate-delay="0"
        rotation-per-second="18deg"
        touch-action="pan-y"
        ar={enableAR ? '' : undefined}
        ar-modes="webxr scene-viewer quick-look"
        ar-placement={arPlacement}
        ar-scale="auto"
        xr-environment
        loading="eager"
        reveal="auto"
        style={{
          width: '100%',
          height: '100%',
          minHeight: 'inherit',
          backgroundColor: 'transparent',
          '--poster-color': 'transparent',
        }}
      >
        {/* Native AR slot kept hidden because toolbar triggers activateAR() uniformly */}
        < span slot="ar-button" className="hidden" />
      </model-viewer>
    ) : (
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <Loader2 className="w-8 h-8 text-forma-accent animate-spin mb-2" />
        <p className="text-xs font-medium text-forma-text-secondary">Loading 3D viewer...</p>
      </div>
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

    {/* Top Hint & Wall/Floor AR Target Toggle */}
    <div className="absolute top-3 left-3 right-3 z-10 flex items-center justify-between gap-2 pointer-events-none">
      <span className="text-[10px] sm:text-[11px] font-medium tracking-wide uppercase px-2.5 py-1 rounded-lg bg-white/85 backdrop-blur-sm border border-forma-border text-forma-text-secondary truncate max-w-[70%]">
        3D View &bull; Drag to rotate &bull; Pinch / scroll to zoom
      </span>

      {enableAR && (
        <div className="inline-flex items-center rounded-xl bg-white/90 backdrop-blur-sm border border-forma-border p-0.5 pointer-events-auto shadow-forma-sm">
          <button
            type="button"
            onClick={() => setArPlacement('wall')}
            className={`px-2 py-1 rounded-lg text-[10px] font-semibold transition-colors ${arPlacement === 'wall'
              ? 'bg-forma-text text-white'
              : 'text-forma-text-secondary hover:text-forma-text'
              }`}
            title="Anchor on vertical walls in AR"
          >
            Wall AR
          </button>
          <button
            type="button"
            onClick={() => setArPlacement('floor')}
            className={`px-2 py-1 rounded-lg text-[10px] font-semibold transition-colors ${arPlacement === 'floor'
              ? 'bg-forma-text text-white'
              : 'text-forma-text-secondary hover:text-forma-text'
              }`}
            title="Anchor on floor/table in AR"
          >
            Floor AR
          </button>
        </div>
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
                Place <span className="font-semibold text-forma-text">{productName}</span> in real 3D space on your {arPlacement === 'wall' ? 'wall' : 'floor'} using spatial AR tracking.
              </p>
            </div>

              { canActivateAR || /android|iphone|ipad|ipod/i.test(navigator.userAgent || '') ? (
                <button
                  type="button"
                  onClick={handleViewInRoom}
                  className="w-full py-3 px-4 rounded-xl text-sm font-bold bg-blue-600 text-white hover:bg-blue-700 active:scale-95 transition-all shadow-md flex items-center justify-center gap-2"
                >
                  <Camera className="w-4 h-4" />
                  <span>Start AR in Your Room</span>
                </button>
              ) : (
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
              )}

            <div className="text-[11px] text-forma-text-secondary bg-blue-50 border border-blue-100 p-3 rounded-lg text-left space-y-1">
              <p className="font-semibold text-forma-navy">How it works (like Amazon View in Room):</p>
              <p>&bull; <strong>Android:</strong> Opens Chrome WebXR / Google Scene Viewer (requires ARCore).</p>
              <p>&bull; <strong>iPhone / iPad:</strong> Opens Apple AR Quick Look automatically in Safari.</p>
              <p>&bull; <strong>Desktop:</strong> Scan the QR code with your phone camera.</p>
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
