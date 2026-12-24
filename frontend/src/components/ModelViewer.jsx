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
  Ruler,
  X,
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

  const [autoRotate, setAutoRotate] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showARModal, setShowARModal] = useState(false);
  const [arStatus, setArStatus] = useState('idle');
  const [copiedLink, setCopiedLink] = useState(false);

  // Real-time Length x Breadth & customer screen perspective state
  const [unit, setUnit] = useState('cm'); // 'cm' | 'in'
  const [showDimensionsPanel, setShowDimensionsPanel] = useState(false);
  const [baseDims, setBaseDims] = useState(null); // { x, y, z } in meters
  const [modelScale, setModelScale] = useState({ x: 1, y: 1, z: 1 });
  const [perspective, setPerspective] = useState({
    distanceM: 0,
    screenW: 0,
    screenH: 0,
    coveragePct: 0,
  });

  const containerRef = useRef(null);
  const viewerRef = useRef(null);
  const baseDimsRef = useRef(null);
  const modelScaleRef = useRef({ x: 1, y: 1, z: 1 });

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
    setArStatus('idle');
    setBaseDims(null);
    baseDimsRef.current = null;
    const resetScale = { x: 1, y: 1, z: 1 };
    setModelScale(resetScale);
    modelScaleRef.current = resetScale;
  }, [resolvedModelUrl]);

  const updatePerspectiveMetrics = useCallback(() => {
    const viewer = viewerRef.current;
    const base = baseDimsRef.current;
    if (!viewer || !base) return;

    try {
      const orbit = viewer.getCameraOrbit();
      const fovDeg = viewer.getFieldOfView() || 35;
      const clientH = Math.max(1, viewer.clientHeight);
      const clientW = Math.max(1, viewer.clientWidth);
      const dist = Math.max(0.05, orbit?.radius || 1);
      const visibleHeightM = 2 * dist * Math.tan((fovDeg * Math.PI) / 360);
      const pxPerMeter = clientH / Math.max(0.01, visibleHeightM);

      const s = modelScaleRef.current;
      const realW = base.x * s.x;
      const realH = base.y * s.y;
      const screenW = Math.round(realW * pxPerMeter);
      const screenH = Math.round(realH * pxPerMeter);
      const coveragePct = Math.min(100, Math.round((screenW / clientW) * 100));

      setPerspective({
        distanceM: dist,
        screenW,
        screenH,
        coveragePct,
      });
    } catch {
      // Ignore if camera metrics are not ready
    }
  }, []);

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
        const dims = viewer.getDimensions();
        if (dims && Number.isFinite(dims.x)) {
          const captured = { x: dims.x, y: dims.y, z: dims.z };
          baseDimsRef.current = captured;
          setBaseDims(captured);
          updatePerspectiveMetrics();
        }
      } catch {
        // Ignore non-fatal dimension read error
      }
    };

    const onCameraChange = () => {
      updatePerspectiveMetrics();
    };

    const onError = () => {
      setLoadError('Unable to load or parse this 3D model file. Please verify the GLB asset.');
    };

    const onARStatus = (event) => {
      const status = event.detail?.status;
      if (status === 'session-started') {
        setArStatus('started');
        setShowARModal(false);
      } else if (status === 'failed') {
        setArStatus('failed');
      } else if (status === 'not-presenting') {
        setArStatus('idle');
      }
    };

    viewer.addEventListener('progress', onProgress);
    viewer.addEventListener('load', onLoad);
    viewer.addEventListener('camera-change', onCameraChange);
    viewer.addEventListener('error', onError);
    viewer.addEventListener('ar-status', onARStatus);

    return () => {
      viewer.removeEventListener('progress', onProgress);
      viewer.removeEventListener('load', onLoad);
      viewer.removeEventListener('camera-change', onCameraChange);
      viewer.removeEventListener('error', onError);
      viewer.removeEventListener('ar-status', onARStatus);
    };
  }, [viewerReady, resolvedModelUrl, updatePerspectiveMetrics]);

  // If opened with ?ar=true (e.g. from QR scan), show 1-tap AR launch prompt
  useEffect(() => {
    if (typeof window === 'undefined' || !resolvedModelUrl || !enableAR) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('ar') === 'true') {
      setShowARModal(true);
    }
  }, [resolvedModelUrl, enableAR]);

  const applyModelScale = useCallback((nextScale) => {
    const clamped = {
      x: clamp(nextScale.x, 0.05, 20),
      y: clamp(nextScale.y, 0.05, 20),
      z: clamp(nextScale.z, 0.05, 20),
    };
    modelScaleRef.current = clamped;
    setModelScale(clamped);
    const viewer = viewerRef.current;
    if (viewer) {
      viewer.scale = `${clamped.x.toFixed(4)} ${clamped.y.toFixed(4)} ${clamped.z.toFixed(4)}`;
      viewer.updateFraming?.();
    }
    updatePerspectiveMetrics();
  }, [updatePerspectiveMetrics]);

  const setTargetLengthBreadth = useCallback((axis, valueInUnit) => {
    const base = baseDimsRef.current;
    if (!base || !Number.isFinite(valueInUnit) || valueInUnit <= 0) return;
    const meters = unit === 'in' ? valueInUnit * 0.0254 : valueInUnit / 100;
    const baseAxis = axis === 'x' ? base.x : base.y;
    if (baseAxis <= 0) return;
    const ratio = meters / baseAxis;
    applyModelScale({
      ...modelScaleRef.current,
      [axis]: ratio,
    });
  }, [unit, applyModelScale]);

  const formatDim = useCallback((meters) => {
    if (!Number.isFinite(meters)) return '—';
    return unit === 'in' ? `${(meters / 0.0254).toFixed(1)}"` : `${(meters * 100).toFixed(1)} cm`;
  }, [unit]);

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
      containerRef.current.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  const handleViewInRoom = () => {
    const viewer = viewerRef.current;
    const isMobile = /android|iphone|ipad|ipod/i.test(navigator.userAgent || '');

    if (isMobile && viewer && typeof viewer.activateAR === 'function') {
      try {
        const result = viewer.activateAR();
        if (result && typeof result.catch === 'function') {
          result.catch(() => {
            setArStatus('failed');
          });
        }
        return;
      } catch {
        setArStatus('failed');
        return;
      }
    }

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
          auto-rotate={autoRotate}
          auto-rotate-delay="0"
          rotation-per-second="18deg"
          touch-action="pan-y"
          ar={enableAR}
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
            '--poster-color': 'transparent',
          }}
        >
          <span slot="ar-button" className="hidden" />
        </model-viewer>
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <Loader2 className="w-8 h-8 text-forma-accent animate-spin mb-2" />
          <p className="text-xs font-medium text-forma-text-secondary">Loading 3D viewer...</p>
        </div>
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

      {/* Top Hint & Real-Time Length x Breadth Badge */}
      <div className="absolute top-3 left-3 right-3 z-10 flex items-center justify-between gap-2 pointer-events-none">
        <span className="text-[10px] sm:text-[11px] font-medium tracking-wide uppercase px-2.5 py-1 rounded-lg bg-white/85 backdrop-blur-sm border border-forma-border text-forma-text-secondary truncate max-w-[60%]">
          3D View &bull; Drag to rotate &bull; Pinch / scroll to zoom
        </span>

        {baseDims && (
          <button
            type="button"
            onClick={() => setUnit((u) => (u === 'cm' ? 'in' : 'cm'))}
            title="Click to switch cm / inches"
            className="pointer-events-auto inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/92 backdrop-blur-md border border-forma-border shadow-forma-sm text-[11px] font-semibold text-forma-text hover:border-forma-accent transition-colors shrink-0"
          >
            <Ruler className="w-3 h-3 text-forma-accent" />
            <span className="font-mono">
              {formatDim(baseDims.x * modelScale.x)} &times; {formatDim(baseDims.y * modelScale.y)}
            </span>
          </button>
        )}
      </div>

      {/* Real-Time Length x Breadth & Customer Screen Perspective Panel */}
      {showDimensionsPanel && baseDims && (
        <div className="absolute top-12 right-3 z-20 w-72 max-w-[calc(100%-1.5rem)] rounded-2xl bg-white/95 backdrop-blur-md border border-forma-border shadow-forma-lg p-3.5 space-y-3 text-xs select-auto">
          <div className="flex items-center justify-between border-b border-forma-border pb-2">
            <span className="font-bold text-forma-text flex items-center gap-1.5">
              <Ruler className="w-3.5 h-3.5 text-forma-accent" />
              <span>Frame Size &amp; Perspective</span>
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setUnit((u) => (u === 'cm' ? 'in' : 'cm'))}
                className="px-2 py-0.5 rounded-md border border-forma-border text-[10px] font-bold uppercase text-forma-accent hover:bg-forma-muted"
              >
                {unit}
              </button>
              <button
                type="button"
                onClick={() => setShowDimensionsPanel(false)}
                className="p-1 rounded-lg text-forma-text-secondary hover:text-forma-text hover:bg-forma-muted"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Live Customer Screen Perspective */}
          <div className="rounded-xl bg-forma-muted/80 border border-forma-border p-2.5 space-y-1.5 text-[11px]">
            <div className="flex justify-between">
              <span className="text-forma-text-secondary">On Screen Size:</span>
              <span className="font-mono font-semibold text-forma-text">
                {perspective.screenW} &times; {perspective.screenH} px ({perspective.coveragePct}% view)
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-forma-text-secondary">Viewing Distance:</span>
              <span className="font-mono font-semibold text-forma-text">
                {perspective.distanceM.toFixed(2)} m ({(perspective.distanceM * 3.28084).toFixed(1)} ft)
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-forma-text-secondary">Relief Depth:</span>
              <span className="font-mono font-semibold text-forma-text">
                {formatDim(baseDims.z * modelScale.z)}
              </span>
            </div>
          </div>

          {/* Adjustable Length (Width) & Breadth (Height) */}
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-[11px] font-semibold text-forma-text-secondary block">
                Length ({unit})
              </span>
              <input
                type="number"
                min="1"
                step="0.5"
                value={Number(
                  (unit === 'in'
                    ? (baseDims.x * modelScale.x) / 0.0254
                    : baseDims.x * modelScale.x * 100
                  ).toFixed(1)
                )}
                onChange={(e) => setTargetLengthBreadth('x', parseFloat(e.target.value))}
                className="w-full px-2.5 py-1.5 rounded-lg border border-forma-border bg-white font-mono text-xs text-forma-text focus:outline-none focus:ring-1 focus:ring-forma-accent"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-semibold text-forma-text-secondary block">
                Breadth ({unit})
              </span>
              <input
                type="number"
                min="1"
                step="0.5"
                value={Number(
                  (unit === 'in'
                    ? (baseDims.y * modelScale.y) / 0.0254
                    : baseDims.y * modelScale.y * 100
                  ).toFixed(1)
                )}
                onChange={(e) => setTargetLengthBreadth('y', parseFloat(e.target.value))}
                className="w-full px-2.5 py-1.5 rounded-lg border border-forma-border bg-white font-mono text-xs text-forma-text focus:outline-none focus:ring-1 focus:ring-forma-accent"
              />
            </label>
          </div>

          <button
            type="button"
            onClick={() => applyModelScale({ x: 1, y: 1, z: 1 })}
            className="w-full py-1.5 px-2 rounded-lg border border-forma-border hover:bg-forma-muted text-[11px] font-semibold text-forma-text"
          >
            Reset Original Size
          </button>
        </div>
      )}

      {/* AR Status / Error Banner */}
      {arStatus === 'failed' && (
        <div className="absolute top-12 left-1/2 -translate-x-1/2 z-20 max-w-sm w-[calc(100%-2rem)]">
          <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-[11px] font-medium text-red-700 text-center shadow-sm">
            AR did not start. Check Chrome camera permission and make sure Google Play Services for AR is installed on your phone.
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
            onClick={() => setShowDimensionsPanel((v) => !v)}
            title="Live Length x Breadth & Screen Perspective"
            className={`p-2 sm:p-1.5 rounded-xl transition-colors shrink-0 ${
              showDimensionsPanel
                ? 'text-forma-accent bg-forma-accent/10'
                : 'text-forma-text hover:text-forma-accent hover:bg-forma-muted'
            }`}
          >
            <Ruler className="w-4 h-4" />
          </button>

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
            className={`p-2 sm:p-1.5 rounded-xl transition-colors shrink-0 ${
              autoRotate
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
      </div>

      {/* AR Modal (1-tap launch on mobile via QR link + QR code on desktop) */}
      {showARModal && (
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

            {/android|iphone|ipad|ipod/i.test(navigator.userAgent || '') ? (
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
              <p className="font-semibold text-forma-navy">AR Requirements:</p>
              <p>&bull; <strong>Android:</strong> Chrome + Google Play Services for AR.</p>
              <p>&bull; <strong>iPhone / iPad:</strong> Safari (Apple AR Quick Look).</p>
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
      )}
    </div>
  );
}
